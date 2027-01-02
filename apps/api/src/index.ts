import crypto from "node:crypto";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type RequestHandler } from "express";
import cors from "cors";
import { setEncryptionKeyHex } from "./crypto.js";
import { closeDb, getDb, getDbPath, initDb } from "./db.js";
import { logError, logInfo } from "./logger.js";
import backupRouter from "./routes/backup.js";
import { createFixturesRouter, type FetchLike } from "./routes/fixtures.js";
import { createJiraRouter } from "./routes/jira.js";
import linksRouter from "./routes/links.js";
import todosRouter from "./routes/todos.js";
import { createWorklogsRouter } from "./routes/worklogs.js";

export interface StartApiServerOptions {
  host?: string;
  port?: number;
  dbPath?: string;
  encryptionKeyFile?: string;
  encryptionKeyHex?: string;
  authToken?: string;
  serveWebDir?: string;
  fetcher?: FetchLike;
}

export interface ApiServerHandle {
  port: number;
  close: () => Promise<void>;
}

const AUTH_HEADER = "x-snow-token";

function tokensMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createApiAuthMiddleware(authToken: string): RequestHandler {
  return (req, res, next) => {
    if (!authToken || req.path === "/health" || req.method === "OPTIONS") {
      next();
      return;
    }
    const provided = req.get(AUTH_HEADER);
    if (!provided || !tokensMatch(provided, authToken)) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    next();
  };
}

export async function startApiServer(
  options: StartApiServerOptions = {}
): Promise<ApiServerHandle> {
  if (options.encryptionKeyHex) {
    setEncryptionKeyHex(options.encryptionKeyHex);
  } else if (options.encryptionKeyFile) {
    process.env.ENCRYPTION_KEY_FILE = options.encryptionKeyFile;
  }

  const activeDbPath = options.dbPath ?? getDbPath();
  initDb(activeDbPath);

  const authToken = options.authToken ?? process.env.API_AUTH_TOKEN?.trim() ?? "";

  const app = express();
  app.disable("x-powered-by");

  const allowedOrigins = (
    process.env.CORS_ORIGIN ||
    "http://localhost:5173,http://127.0.0.1:5173"
  )
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        // Never accept Origin: null from sandboxed or file:// webpages.
        // Packaged Electron serves the UI directly from this local origin (same-origin).
        if (!origin) {
          callback(null, true);
          return;
        }
        if (origin === "null") {
          callback(null, false);
          return;
        }
        callback(null, allowedOrigins.includes(origin));
      },
      allowedHeaders: ["Content-Type", "X-Snow-Token"],
    })
  );
  app.use(express.json({ limit: "30mb" }));

  // Reject unauthenticated /api requests (except public /api/health probe)
  app.use("/api", createApiAuthMiddleware(authToken));

  app.get("/api/health", (_req, res) => {
    try {
      getDb().prepare("SELECT 1").get();
      res.json({ status: "ok", database: "connected" });
    } catch {
      res.status(503).json({ status: "error", database: "unavailable" });
    }
  });

  app.get("/api/system", (_req, res) => {
    try {
      const db = getDb();
      const schemaRow = db
        .prepare("SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations")
        .get() as { version: number } | undefined;
      const linksRow = db.prepare("SELECT COUNT(*) AS count FROM links").get() as
        | { count: number }
        | undefined;
      const tasksRow = db.prepare("SELECT COUNT(*) AS count FROM todos").get() as
        | { count: number }
        | undefined;
      const openTasksRow = db
        .prepare("SELECT COUNT(*) AS count FROM todos WHERE status != 'done'")
        .get() as { count: number } | undefined;
      const profilesRow = db
        .prepare("SELECT COUNT(*) AS count FROM fixture_profiles")
        .get() as { count: number } | undefined;

      let dbSizeBytes = 0;
      if (activeDbPath !== ":memory:") {
        try {
          dbSizeBytes = fs.statSync(activeDbPath).size;
        } catch {
          dbSizeBytes = 0;
        }
      }

      res.json({
        dbPath: activeDbPath,
        dbSizeBytes,
        schemaVersion: Number(schemaRow?.version ?? 0),
        counts: {
          links: Number(linksRow?.count ?? 0),
          tasks: Number(tasksRow?.count ?? 0),
          openTasks: Number(openTasksRow?.count ?? 0),
          fixtureProfiles: Number(profilesRow?.count ?? 0),
        },
      });
    } catch (err) {
      logError("system_info_failed", err);
      res.status(500).json({ error: "Failed to load system info" });
    }
  });

  app.use("/api/links", linksRouter);
  app.use("/api/backup", backupRouter);
  app.use("/api/fixtures", createFixturesRouter(options.fetcher));
  app.use("/api/todos", todosRouter);
  app.use("/api/jira", createJiraRouter(options.fetcher));
  app.use("/api/worklogs", createWorklogsRouter(options.fetcher));

  if (options.serveWebDir) {
    const indexHtml = path.join(options.serveWebDir, "index.html");
    if (fs.existsSync(indexHtml)) {
      app.use(express.static(options.serveWebDir));
      app.get("*", (req, res, next) => {
        if (req.path.startsWith("/api")) {
          next();
          return;
        }
        res.sendFile(indexHtml);
      });
    }
  }

  const host = options.host ?? (process.env.API_HOST || "127.0.0.1");
  const requestedPort =
    options.port ?? (Number(process.env.PORT || process.env.API_PORT) || 4000);

  const server = app.listen(requestedPort, host);
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });

  const address = server.address() as AddressInfo | null;
  const boundPort = address?.port ?? requestedPort;
  if (!allowedOrigins.includes(`http://127.0.0.1:${boundPort}`)) {
    allowedOrigins.push(`http://127.0.0.1:${boundPort}`);
  }
  logInfo("server_started", { host, port: boundPort });

  let closed = false;
  return {
    port: boundPort,
    close: () =>
      new Promise<void>((resolve) => {
        if (closed) {
          resolve();
          return;
        }
        closed = true;
        server.closeAllConnections?.();
        server.close((err) => {
          try {
            closeDb();
          } catch (dbErr) {
            logError("db_close_failed", dbErr);
          }
          if (err) {
            logError("server_close_failed", err);
          }
          resolve();
        });
      }),
  };
}

const isEntryPoint =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntryPoint) {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const shouldServeWeb =
    process.env.NODE_ENV === "production" || process.env.SERVE_WEB === "true";
  const serveWebDir = shouldServeWeb
    ? process.env.WEB_DIST_DIR
      ? path.resolve(process.env.WEB_DIST_DIR)
      : path.resolve(currentDir, "../../web/dist")
    : undefined;

  startApiServer({ serveWebDir })
    .then((handle) => {
      let shuttingDown = false;
      const shutdown = (signal: string) => {
        if (shuttingDown) return;
        shuttingDown = true;
        logInfo("server_shutdown", { signal });
        void handle.close().then(() => {
          logInfo("server_stopped", { signal });
          process.exit(0);
        });
      };
      process.on("SIGINT", () => shutdown("SIGINT"));
      process.on("SIGTERM", () => shutdown("SIGTERM"));
    })
    .catch((err) => {
      logError("server_startup_failed", err);
      process.exit(1);
    });
}
