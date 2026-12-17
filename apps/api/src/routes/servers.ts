import { Router } from "express";
import { z } from "zod";
import {
  decryptSecret,
  encryptSecret,
  resolveNextPassword,
  toPasswordChange,
} from "../crypto.js";
import { pool, type ServerRow, type ServerRunRow } from "../db.js";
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

router.get("/", async (_req, res) => {
  try {
    const result = await pool.query<ServerSummaryRow>(
      `SELECT ${SELECT_COLUMNS} FROM servers ORDER BY position ASC, id ASC`
    );
    res.json(result.rows.map(formatServer));
  } catch (err) {
    logError("servers_list_failed", err);
    res.status(500).json({ error: "Failed to fetch servers" });
  }
});

router.post("/", async (req, res) => {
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
    const result = await pool.query<ServerSummaryRow>(
      `INSERT INTO servers (name, host, port, username, identity_file, password, position, commands)
       VALUES ($1, $2, $3, $4, $5, $6, COALESCE((SELECT MAX(position) + 1 FROM servers), 0), $7)
       RETURNING ${SELECT_COLUMNS}`,
      [name, host, port, username, identityFile, savedPassword, commands]
    );
    const row = result.rows[0];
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

router.patch("/reorder", async (req, res) => {
  const parsed = reorderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || "Invalid reorder payload",
    });
    return;
  }

  const ids = [...new Set(parsed.data.ids)];
  const positions = ids.map((_, index) => index);
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE servers AS server
       SET position = updates.position
       FROM (
         SELECT unnest($1::int[]) AS id,
                unnest($2::int[]) AS position
       ) AS updates
       WHERE server.id = updates.id`,
      [ids, positions]
    );
    await client.query("COMMIT");
    res.status(204).send();
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    logError("servers_reorder_failed", err, { count: ids.length });
    res.status(500).json({ error: "Failed to save server order" });
  } finally {
    client.release();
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
      const result = await pool.query<{ password: string }>(
        "SELECT password FROM servers WHERE id = $1",
        [serverId]
      );
      const encrypted = result.rows[0]?.password;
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

router.get("/:id/runs", async (req, res) => {
  const id = parseServerId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid server ID" });
    return;
  }

  try {
    const result = await pool.query<
      Omit<ServerRunRow, "output"> & { output: string | null }
    >(
      `SELECT id, server_id, status, exit_code,
              CASE WHEN ROW_NUMBER() OVER (ORDER BY id DESC) = 1 THEN output ELSE NULL END AS output,
              started_at, finished_at
       FROM server_runs
       WHERE server_id = $1
       ORDER BY id DESC
       LIMIT $2`,
      [id, MAX_RUN_HISTORY]
    );
    res.json(result.rows.map(formatServerRun));
  } catch (err) {
    logError("server_runs_list_failed", err, { serverId: id });
    res.status(500).json({ error: "Failed to load run history" });
  }
});

router.get("/:id/runs/:runId", async (req, res) => {
  const id = parseServerId(req.params.id);
  const runId = parseServerRunId(req.params.runId);
  if (!id || !runId) {
    res.status(400).json({ error: "Invalid server or run ID" });
    return;
  }

  try {
    const result = await pool.query<ServerRunRow>(
      `SELECT id, server_id, status, exit_code, output, started_at, finished_at
       FROM server_runs
       WHERE id = $1 AND server_id = $2`,
      [runId, id]
    );
    const row = result.rows[0];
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

router.delete("/:id/runs", async (req, res) => {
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
    await pool.query("DELETE FROM server_runs WHERE server_id = $1", [id]);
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

router.post("/:id/duplicate", async (req, res) => {
  const id = parseServerId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid server ID" });
    return;
  }

  try {
    const result = await pool.query<ServerSummaryRow>(
      `INSERT INTO servers (name, host, port, username, identity_file, password, position, commands)
       SELECT LEFT(name || ' (Copy)', 80), host, port, username, identity_file, password,
              COALESCE((SELECT MAX(position) + 1 FROM servers), 0), commands
       FROM servers
       WHERE id = $1
       RETURNING ${SELECT_COLUMNS}`,
      [id]
    );
    const row = result.rows[0];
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

router.put("/:id", async (req, res) => {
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
    const result = await pool.query<ServerSummaryRow>(
      `UPDATE servers
       SET name = $1, host = $2, port = $3, username = $4,
           identity_file = $5, password = COALESCE($6, password), commands = $7
       WHERE id = $8
       RETURNING ${SELECT_COLUMNS}`,
      [name, host, port, username, identityFile, nextPassword, commands, id]
    );
    const row = result.rows[0];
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

router.delete("/:id", async (req, res) => {
  const id = parseServerId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid server ID" });
    return;
  }

  try {
    const result = await pool.query("DELETE FROM servers WHERE id = $1", [id]);
    if (result.rowCount === 0) {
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
    const result = await pool.query<ServerRow>(
      "SELECT id, name, host, port, username, identity_file, password, position, commands, created_at FROM servers WHERE id = $1",
      [id]
    );
    server = result.rows[0];
    if (!server) {
      releaseReservation();
      res.status(404).json({ error: "Server not found" });
      return;
    }

    const runInsert = await pool.query<{
      id: ServerRunId;
      started_at: string;
    }>(
      "INSERT INTO server_runs (server_id, status, output) VALUES ($1, 'running', '') RETURNING id, started_at",
      [id]
    );
    const insertedRun = runInsert.rows[0];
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
    await pool
      .query(
        "UPDATE server_runs SET status = 'stopped', exit_code = -1, output = '', finished_at = NOW() WHERE id = $1",
        [runId]
      )
      .catch(() => {});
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
      await pool
        .query(
          "UPDATE server_runs SET status = 'failed', exit_code = -1, output = $1, finished_at = NOW() WHERE id = $2",
          [capturedOutput, runId]
        )
        .catch(() => {});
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
    await pool.query(
      `UPDATE server_runs
       SET status = $1, exit_code = $2, output = $3, finished_at = NOW()
       WHERE id = $4`,
      [finalStatus, finalCode, capturedOutput, runId]
    );
    await pool.query(
      `DELETE FROM server_runs
       WHERE server_id = $1
         AND id NOT IN (
           SELECT id FROM server_runs
           WHERE server_id = $1
           ORDER BY id DESC
           LIMIT $2
         )`,
      [id, MAX_RUN_HISTORY]
    );
  } catch (err) {
    logError("server_run_save_failed", err, { serverId: id, runId });
  }
});

export default router;
