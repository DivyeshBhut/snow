import fs from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import { closeDb, getDb, initDb } from "./db.js";
import { logError, logInfo } from "./logger.js";
import backupRouter from "./routes/backup.js";
import { createFixturesRouter, type FetchLike } from "./routes/fixtures.js";
import linksRouter from "./routes/links.js";
import serversRouter, { abortActiveRun } from "./routes/servers.js";
import todosRouter from "./routes/todos.js";

export interface StartApiServerOptions {
  host?: string;
  port?: number;
  dbPath?: string;
  encryptionKeyFile?: string;
  serveWebDir?: string;
  fetcher?: FetchLike;
}

export interface ApiServerHandle {
  port: number;
  close: () => Promise<void>;
}

export async function startApiServer(
  options: StartApiServerOptions = {}
): Promise<ApiServerHandle> {
  if (options.encryptionKeyFile) {
    process.env.ENCRYPTION_KEY_FILE = options.encryptionKeyFile;
  }

  initDb(options.dbPath);

  const app = express();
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
        // Electron file:// windows send Origin: null or omit Origin
        if (!origin || origin === "null" || allowedOrigins.includes("*")) {
          callback(null, true);
          return;
        }
        callback(null, allowedOrigins.includes(origin));
      },
    })
  );
  app.use(express.json({ limit: "30mb" }));

  app.get("/api/health", (_req, res) => {
    try {
      getDb().prepare("SELECT 1").get();
      res.json({ status: "ok", database: "connected" });
    } catch {
      res.status(503).json({ status: "error", database: "unavailable" });
    }
  });

  app.use("/api/links", linksRouter);
  app.use("/api/servers", serversRouter);
  app.use("/api/backup", backupRouter);
  app.use("/api/fixtures", createFixturesRouter(options.fetcher));
  app.use("/api/todos", todosRouter);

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
        abortActiveRun();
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
