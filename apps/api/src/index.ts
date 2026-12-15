import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { initDb, pool } from "./db.js";
import { logError, logInfo } from "./logger.js";
import backupRouter from "./routes/backup.js";
import linksRouter from "./routes/links.js";
import serversRouter from "./routes/servers.js";

dotenv.config();

const app = express();
const port = Number(process.env.PORT || process.env.API_PORT) || 4000;

const allowedOrigins = (
  process.env.CORS_ORIGIN ||
  "http://localhost:5173,http://127.0.0.1:5173"
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({ origin: allowedOrigins.includes("*") ? true : allowedOrigins }));
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", database: "connected" });
  } catch {
    res.status(503).json({ status: "error", database: "unavailable" });
  }
});

app.use("/api/links", linksRouter);
app.use("/api/servers", serversRouter);
app.use("/api/backup", backupRouter);

const shouldServeWeb =
  process.env.NODE_ENV === "production" || process.env.SERVE_WEB === "true";

if (shouldServeWeb) {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const webDistDir = process.env.WEB_DIST_DIR
    ? path.resolve(process.env.WEB_DIST_DIR)
    : path.resolve(currentDir, "../../web/dist");
  const indexHtml = path.join(webDistDir, "index.html");

  if (fs.existsSync(indexHtml)) {
    app.use(express.static(webDistDir));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api")) {
        next();
        return;
      }
      res.sendFile(indexHtml);
    });
  }
}

async function initDbWithRetry(attempts = 10, delayMs = 2000) {
  for (let i = 1; i <= attempts; i += 1) {
    try {
      await initDb();
      return;
    } catch (err) {
      if (i === attempts) throw err;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

async function start() {
  await initDbWithRetry();
  const host = process.env.API_HOST || "127.0.0.1";
  app.listen(port, host, () => {
    logInfo("server_started", { host, port });
  });
}

start().catch((err) => {
  logError("server_start_failed", err);
  process.exit(1);
});
