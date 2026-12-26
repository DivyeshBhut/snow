import { Router } from "express";
import { z } from "zod";
import {
  decryptSecret,
  encryptSecret,
  resolveNextPassword,
  toPasswordChange,
} from "../crypto.js";
import { getDb, withTransaction, type ServerRow, type ServerRunRow } from "../db.js";
import {
  parseServerId,
  parseServerRunId,
  type ServerId,
  type ServerRunId,
} from "../ids.js";
import { logError } from "../logger.js";
import { executeSshScript, type RunningSshHandle } from "../sshRunner.js";

const router = Router();

const serverInputSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  host: z
    .string()
    .trim()
    .min(1, "Host is required")
    .max(255)
    .regex(/^[A-Za-z0-9._:[\]-]+$/, "Host contains unsupported characters"),
  port: z.coerce
    .number()
    .int("Port must be a whole number")
    .min(1, "Port must be between 1 and 65535")
    .max(65535, "Port must be between 1 and 65535")
    .default(22),
  username: z
    .string()
    .trim()
    .min(1, "Username is required")
    .max(64)
    .regex(/^[A-Za-z0-9._-]+$/, "Username contains unsupported characters"),
  identityFile: z
    .string()
    .trim()
    .max(500)
    .regex(/^[^\r\n]*$/, "Key path must be a single line")
    .optional()
    .default(""),
  password: z.string().max(1000).optional(),
  clearPassword: z.boolean().optional(),
  commands: z
    .string()
    .trim()
    .min(1, "Commands are required")
    .max(100_000, "Commands are limited to 100,000 characters"),
});

const reorderSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(500),
});

const serverTestSchema = serverInputSchema
  .omit({ name: true, commands: true })
  .extend({
    serverId: z.number().int().positive().optional(),
  });

const SELECT_COLUMNS =
  "id, name, host, port, username, identity_file, (password <> '') AS has_password, position, commands, created_at";

const MAX_OUTPUT_CHARS = 200_000;
const MAX_RUN_HISTORY = 5;

type ServerSummaryRow = Omit<ServerRow, "password"> & {
  has_password: boolean;
};

let activeRun: {
  serverId: ServerId;
  runId: ServerRunId;
  startedAt: string;
  getOutput: () => string;
  abort: () => void;
} | null = null;
let runStarting = false;
let abortOnStart = false;

export function abortActiveRun(): void {
  if (activeRun) {
    activeRun.abort();
  } else if (runStarting) {
    abortOnStart = true;
  }
}

function appendCappedOutput(current: string, chunk: string): string {
  const combined = current + chunk;
  return combined.length <= MAX_OUTPUT_CHARS
    ? combined
    : combined.slice(-MAX_OUTPUT_CHARS);
}

function formatServerRun(row: Omit<ServerRunRow, "output"> & { output: string | null }) {
  const status =
    row.status === "running" && activeRun?.runId !== row.id
      ? "stopped"
      : row.status;
  return {
    id: row.id,
    serverId: row.server_id,
    status,
    exitCode: row.exit_code,
    output: row.output,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

function formatServer(row: ServerSummaryRow) {
  return {
    id: row.id,
    name: row.name,
    host: row.host,
    port: row.port,
    username: row.username,
    identityFile: row.identity_file,
    hasPassword: Boolean(row.has_password),
    commands: row.commands,
    createdAt: row.created_at,
  };
}

router.get("/", (_req, res) => {
  try {
    const rows = getDb()
      .prepare(
        `SELECT ${SELECT_COLUMNS} FROM servers ORDER BY position ASC, id ASC`
      )
      .all() as unknown as ServerSummaryRow[];
    res.json(rows.map(formatServer));
  } catch (err) {
    logError("servers_list_failed", err);
    res.status(500).json({ error: "Failed to fetch servers" });
  }
});

router.post("/", (req, res) => {
  const parsed = serverInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid server payload",
    });
    return;
  }

  const { name, host, port, username, identityFile, password, commands } =
    parsed.data;
  const savedPassword = password ? encryptSecret(password) : "";
  try {
    const row = getDb()
      .prepare(
        `INSERT INTO servers (name, host, port, username, identity_file, password, position, commands)
         VALUES (?, ?, ?, ?, ?, ?, COALESCE((SELECT MAX(position) + 1 FROM servers), 0), ?)
         RETURNING ${SELECT_COLUMNS}`
      )
      .get(
        name,
        host,
        port,
        username,
        identityFile,
        savedPassword,
        commands
      ) as unknown as ServerSummaryRow | undefined;
    if (!row) {
      res.status(500).json({ error: "Failed to save server" });
      return;
    }
    res.status(201).json(formatServer(row));
  } catch (err) {
    logError("server_create_failed", err, { host, username });
    res.status(500).json({ error: "Failed to save server" });
  }
});

router.patch("/reorder", (req, res) => {
  const parsed = reorderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid reorder payload",
    });
    return;
  }

  const ids = [...new Set(parsed.data.ids)];

  try {
    withTransaction((db) => {
      const updateStmt = db.prepare(
        "UPDATE servers SET position = ? WHERE id = ?"
      );
      for (let index = 0; index < ids.length; index += 1) {
        const id = ids[index];
        if (id !== undefined) {
          updateStmt.run(index, id);
        }
      }
    });
    res.status(204).send();
  } catch (err) {
    logError("servers_reorder_failed", err, { count: ids.length });
    res.status(500).json({ error: "Failed to save server order" });
  }
});

router.post("/test", async (req, res) => {
  const parsed = serverTestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid connection settings",
    });
    return;
  }

  const { serverId, host, port, username, identityFile, password, clearPassword } =
    parsed.data;

  let resolvedPassword = password || undefined;
  if (!resolvedPassword && serverId && !clearPassword) {
    try {
      const row = getDb()
        .prepare("SELECT password FROM servers WHERE id = ?")
        .get(serverId) as { password: string } | undefined;
      const encrypted = row?.password;
      if (encrypted) {
        resolvedPassword = decryptSecret(encrypted);
      }
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? `Could not load saved password: ${err.message}`
            : "Could not load saved password",
      });
      return;
    }
  }

  const startedAt = Date.now();
  let stdout = "";
  let stderr = "";

  const { done } = executeSshScript({
    host,
    port,
    username,
    identityFile,
    password: resolvedPassword,
    script: "echo UTILITY_CONNECTION_OK\n",
    timeoutMs: 15_000,
    onChunk: (type, data) => {
      if (type === "stdout") stdout += data;
      else stderr += data;
    },
  });

  const result = await done;
  const latencyMs = Date.now() - startedAt;
  const ok =
    !result.timedOut &&
    !result.error &&
    result.code === 0 &&
    stdout.includes("UTILITY_CONNECTION_OK");

  if (ok) {
    res.json({
      ok: true,
      latencyMs,
      message: `Connected to ${username}@${host}:${port} (${latencyMs} ms)`,
    });
    return;
  }

  const detail = result.timedOut
    ? "Connection timed out after 15 seconds"
    : result.error ||
      stderr.trim().split(/\r?\n/)[0] ||
      `SSH exited with code ${result.code ?? -1}`;

  res.json({
    ok: false,
    latencyMs,
    message: detail,
  });
});

router.get("/active-run", (_req, res) => {
  if (!activeRun) {
    res.json(null);
    return;
  }
  res.json({
    serverId: activeRun.serverId,
    runId: activeRun.runId,
    startedAt: activeRun.startedAt,
    output: activeRun.getOutput(),
  });
});

router.get("/:id/runs", (req, res) => {
  const id = parseServerId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid server ID" });
    return;
  }

  try {
    const rows = getDb()
      .prepare(
        `SELECT id, server_id, status, exit_code,
                CASE WHEN ROW_NUMBER() OVER (ORDER BY id DESC) = 1 THEN output ELSE NULL END AS output,
                started_at, finished_at
         FROM server_runs
         WHERE server_id = ?
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(id, MAX_RUN_HISTORY) as unknown as Array<
      Omit<ServerRunRow, "output"> & { output: string | null }
    >;
    res.json(rows.map(formatServerRun));
  } catch (err) {
    logError("server_runs_list_failed", err, { serverId: id });
    res.status(500).json({ error: "Failed to load run history" });
  }
});

router.get("/:id/runs/:runId", (req, res) => {
  const id = parseServerId(req.params.id);
  const runId = parseServerRunId(req.params.runId);
  if (!id || !runId) {
    res.status(400).json({ error: "Invalid server or run ID" });
    return;
  }

  try {
    const row = getDb()
      .prepare(
        `SELECT id, server_id, status, exit_code, output, started_at, finished_at
         FROM server_runs
         WHERE id = ? AND server_id = ?`
      )
      .get(runId, id) as unknown as ServerRunRow | undefined;
    if (!row) {
      res.status(404).json({ error: "Run not found" });
      return;
    }
    res.json(formatServerRun(row));
  } catch (err) {
    logError("server_run_get_failed", err, { serverId: id, runId });
    res.status(500).json({ error: "Failed to load run output" });
  }
});

router.delete("/:id/runs", (req, res) => {
  const id = parseServerId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid server ID" });
    return;
  }
  if (activeRun?.serverId === id) {
    res.status(409).json({ error: "Cannot clear history while a run is active" });
    return;
  }

  try {
    getDb().prepare("DELETE FROM server_runs WHERE server_id = ?").run(id);
    res.status(204).send();
  } catch (err) {
    logError("server_runs_clear_failed", err, { serverId: id });
    res.status(500).json({ error: "Failed to clear run history" });
  }
});

router.post("/:id/stop", (req, res) => {
  const id = parseServerId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid server ID" });
    return;
  }
  if (!activeRun || activeRun.serverId !== id) {
    res.status(404).json({ error: "No active run for this server" });
    return;
  }

  activeRun.abort();
  res.json({ status: "stopping", runId: activeRun.runId });
});

router.post("/:id/duplicate", (req, res) => {
  const id = parseServerId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid server ID" });
    return;
  }

  try {
    const row = getDb()
      .prepare(
        `INSERT INTO servers (name, host, port, username, identity_file, password, position, commands)
         SELECT substr(name || ' (Copy)', 1, 80), host, port, username, identity_file, password,
                COALESCE((SELECT MAX(position) + 1 FROM servers), 0), commands
         FROM servers
         WHERE id = ?
         RETURNING ${SELECT_COLUMNS}`
      )
      .get(id) as unknown as ServerSummaryRow | undefined;
    if (!row) {
      res.status(404).json({ error: "Server not found" });
      return;
    }
    res.status(201).json(formatServer(row));
  } catch (err) {
    logError("server_duplicate_failed", err, { serverId: id });
    res.status(500).json({ error: "Failed to duplicate server" });
  }
});

router.put("/:id", (req, res) => {
  const id = parseServerId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid server ID" });
    return;
  }

  const parsed = serverInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid server payload",
    });
    return;
  }

  const {
    name,
    host,
    port,
    username,
    identityFile,
    password,
    clearPassword,
    commands,
  } = parsed.data;
  const nextPassword = resolveNextPassword(
    toPasswordChange({ password, clearPassword })
  );

  try {
    const row = getDb()
      .prepare(
        `UPDATE servers
         SET name = ?, host = ?, port = ?, username = ?,
             identity_file = ?, password = COALESCE(?, password), commands = ?
         WHERE id = ?
         RETURNING ${SELECT_COLUMNS}`
      )
      .get(
        name,
        host,
        port,
        username,
        identityFile,
        nextPassword,
        commands,
        id
      ) as unknown as ServerSummaryRow | undefined;
    if (!row) {
      res.status(404).json({ error: "Server not found" });
      return;
    }
    res.json(formatServer(row));
  } catch (err) {
    logError("server_update_failed", err, { serverId: id });
    res.status(500).json({ error: "Failed to update server" });
  }
});

router.delete("/:id", (req, res) => {
  const id = parseServerId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid server ID" });
    return;
  }

  try {
    const result = getDb()
      .prepare("DELETE FROM servers WHERE id = ?")
      .run(id);
    if (result.changes === 0) {
      res.status(404).json({ error: "Server not found" });
      return;
    }
    res.status(204).send();
  } catch (err) {
    logError("server_delete_failed", err, { serverId: id });
    res.status(500).json({ error: "Failed to delete server" });
  }
});

router.post("/:id/run", async (req, res) => {
  const id = parseServerId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid server ID" });
    return;
  }
  if (activeRun !== null || runStarting) {
    res.status(409).json({ error: "Another run is already in progress" });
    return;
  }
  runStarting = true;
  abortOnStart = false;
  let reserved = true;

  function releaseReservation() {
    if (!reserved) return;
    reserved = false;
    runStarting = false;
    abortOnStart = false;
  }

  let finished = false;
  let capturedOutput = "";
  let runHandle: RunningSshHandle | null = null;
  let clientClosed = false;

  function handleClientClose() {
    if (finished || res.writableEnded) return;
    clientClosed = true;
    runHandle?.abort();
  }
  res.on("close", handleClientClose);

  let server: ServerRow | undefined;
  let runId: ServerRunId;
  let startedAt: string;
  try {
    const db = getDb();
    server = db
      .prepare(
        "SELECT id, name, host, port, username, identity_file, password, position, commands, created_at FROM servers WHERE id = ?"
      )
      .get(id) as unknown as ServerRow | undefined;
    if (!server) {
      releaseReservation();
      res.status(404).json({ error: "Server not found" });
      return;
    }

    const insertedRun = db
      .prepare(
        "INSERT INTO server_runs (server_id, status, output) VALUES (?, 'running', '') RETURNING id, started_at"
      )
      .get(id) as { id: ServerRunId; started_at: string } | undefined;
    if (!insertedRun) {
      releaseReservation();
      res.status(500).json({ error: "Failed to start server run" });
      return;
    }
    runId = insertedRun.id;
    startedAt = insertedRun.started_at;
  } catch (err) {
    releaseReservation();
    logError("server_run_lookup_failed", err, { serverId: id });
    res.status(500).json({ error: "Failed to start server run" });
    return;
  }

  if (clientClosed) {
    releaseReservation();
    finished = true;
    try {
      getDb()
        .prepare(
          "UPDATE server_runs SET status = 'stopped', exit_code = -1, output = '', finished_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?"
        )
        .run(runId);
    } catch {
      // ignore cleanup error
    }
    return;
  }

  res.status(200);
  res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  function emit(event: object) {
    if (finished || res.writableEnded || res.destroyed) return;
    res.write(`${JSON.stringify(event)}\n`);
  }

  function recordOutput(text: string) {
    capturedOutput = appendCappedOutput(capturedOutput, text);
  }

  let savedPassword: string | undefined;
  if (server.password) {
    try {
      savedPassword = decryptSecret(server.password);
    } catch (err) {
      releaseReservation();
      const message =
        err instanceof Error
          ? `Could not decrypt saved password: ${err.message}`
          : "Could not decrypt saved password";
      recordOutput(`\n${message}\n`);
      emit({ type: "error", message });
      emit({ type: "exit", code: -1, signal: null });
      finished = true;
      res.end();
      try {
        getDb()
          .prepare(
            "UPDATE server_runs SET status = 'failed', exit_code = -1, output = ?, finished_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?"
          )
          .run(capturedOutput, runId);
      } catch {
        // ignore cleanup error
      }
      return;
    }
  }

  const timeoutMs =
    Number(process.env.SSH_RUN_TIMEOUT_MS) || 30 * 60 * 1000;
  const scriptBody = `set -e\n${server.commands.replace(/\r\n?/g, "\n").trim()}\n`;

  const handle = executeSshScript({
    host: server.host,
    port: server.port,
    username: server.username,
    identityFile: server.identity_file,
    password: savedPassword,
    script: scriptBody,
    timeoutMs,
    onChunk: (type, data) => {
      recordOutput(data);
      emit({ type, data });
    },
  });
  runHandle = handle;

  activeRun = {
    serverId: id,
    runId,
    startedAt,
    getOutput: () => capturedOutput,
    abort: handle.abort,
  };
  const shouldAbort = abortOnStart || clientClosed;
  releaseReservation();
  if (shouldAbort) {
    handle.abort();
  }

  const result = await handle.done;
  if (activeRun?.runId === runId) {
    activeRun = null;
  }

  if (result.aborted) {
    const message = clientClosed
      ? "Run stopped because the client disconnected"
      : "Run stopped by user";
    recordOutput(`\n${message}\n`);
    emit({ type: "error", message });
  } else if (result.timedOut) {
    const message = `Run stopped after ${Math.round(timeoutMs / 60_000)} minutes`;
    recordOutput(`\n${message}\n`);
    emit({ type: "error", message });
  } else if (result.error) {
    recordOutput(`\n${result.error}\n`);
    emit({ type: "error", message: result.error });
  }

  const finalCode = result.aborted || result.timedOut ? -1 : (result.code ?? -1);
  const finalStatus = result.aborted
    ? "stopped"
    : !result.timedOut && !result.error && finalCode === 0
      ? "success"
      : "failed";

  emit({ type: "exit", code: finalCode, signal: result.signal ?? null });
  finished = true;
  res.end();

  try {
    const db = getDb();
    db.prepare(
      `UPDATE server_runs
       SET status = ?, exit_code = ?, output = ?, finished_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`
    ).run(finalStatus, finalCode, capturedOutput, runId);
    db.prepare(
      `DELETE FROM server_runs
       WHERE server_id = ?
         AND id NOT IN (
           SELECT id FROM server_runs
           WHERE server_id = ?
           ORDER BY id DESC
           LIMIT ?
         )`
    ).run(id, id, MAX_RUN_HISTORY);
  } catch (err) {
    logError("server_run_save_failed", err, { serverId: id, runId });
  }
});

export default router;
