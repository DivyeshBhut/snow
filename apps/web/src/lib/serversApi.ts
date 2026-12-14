import { z } from "zod";
import {
  readApiErrorMessage,
  requestJson,
  requestVoid,
} from "@/lib/http";
import { splitLines } from "@/lib/ndjson";

export const serverSchema = z.object({
  id: z.number(),
  name: z.string(),
  host: z.string(),
  port: z.number(),
  username: z.string(),
  identityFile: z.string(),
  hasPassword: z.boolean().optional().default(false),
  commands: z.string(),
  createdAt: z.string(),
});

export type Server = z.infer<typeof serverSchema>;

const serverListSchema = z.array(serverSchema);

export interface ServerInput {
  name: string;
  host: string;
  port: number;
  username: string;
  identityFile: string;
  password?: string;
  clearPassword?: boolean;
  commands: string;
}

export function listServers(): Promise<Server[]> {
  return requestJson(
    "/api/servers",
    serverListSchema,
    undefined,
    "Failed to load servers"
  );
}

export function createServer(input: ServerInput): Promise<Server> {
  return requestJson(
    "/api/servers",
    serverSchema,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    "Failed to save server"
  );
}

export function updateServer(
  id: number,
  input: ServerInput
): Promise<Server> {
  return requestJson(
    `/api/servers/${id}`,
    serverSchema,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    "Failed to update server"
  );
}

export function deleteServer(id: number): Promise<void> {
  return requestVoid(
    `/api/servers/${id}`,
    { method: "DELETE" },
    "Failed to delete server"
  );
}

export function reorderServers(ids: number[]): Promise<void> {
  return requestVoid(
    "/api/servers/reorder",
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    },
    "Failed to reorder servers"
  );
}

export type ServerRunStatus = "running" | "success" | "failed" | "stopped";

export const serverRunSchema = z.object({
  id: z.number(),
  serverId: z.number(),
  status: z.enum(["running", "success", "failed", "stopped"]),
  exitCode: z.number().nullable(),
  output: z.string().nullable(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
});

export type ServerRun = z.infer<typeof serverRunSchema>;

const serverRunListSchema = z.array(serverRunSchema);

export const serverTestResultSchema = z.object({
  ok: z.boolean(),
  latencyMs: z.number(),
  message: z.string(),
});

export type ServerTestResult = z.infer<typeof serverTestResultSchema>;

export interface ServerTestInput {
  serverId?: number;
  host: string;
  port: number;
  username: string;
  identityFile: string;
  password?: string;
  clearPassword?: boolean;
}

export function duplicateServer(id: number): Promise<Server> {
  return requestJson(
    `/api/servers/${id}/duplicate`,
    serverSchema,
    { method: "POST" },
    "Failed to duplicate server"
  );
}

export function testServerConnection(
  input: ServerTestInput
): Promise<ServerTestResult> {
  return requestJson(
    "/api/servers/test",
    serverTestResultSchema,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    "Failed to test server connection"
  );
}

export function listServerRuns(id: number): Promise<ServerRun[]> {
  return requestJson(
    `/api/servers/${id}/runs`,
    serverRunListSchema,
    undefined,
    "Failed to load run history"
  );
}

export function getServerRun(id: number, runId: number): Promise<ServerRun> {
  return requestJson(
    `/api/servers/${id}/runs/${runId}`,
    serverRunSchema,
    undefined,
    "Failed to load run output"
  );
}

export function clearServerRuns(id: number): Promise<void> {
  return requestVoid(
    `/api/servers/${id}/runs`,
    { method: "DELETE" },
    "Failed to clear run history"
  );
}

export const activeServerRunSchema = z
  .object({
    serverId: z.number(),
    runId: z.number(),
    startedAt: z.string(),
    output: z.string(),
  })
  .nullable();

export type ActiveServerRun = z.infer<typeof activeServerRunSchema>;

export function getActiveServerRun(): Promise<ActiveServerRun> {
  return requestJson(
    "/api/servers/active-run",
    activeServerRunSchema,
    undefined,
    "Failed to check active run"
  );
}

export function stopServerRun(id: number): Promise<void> {
  return requestVoid(
    `/api/servers/${id}/stop`,
    { method: "POST" },
    "Failed to stop server run"
  );
}

export type RunEvent =
  | { type: "stdout" | "stderr"; data: string }
  | { type: "exit"; code: number; signal: string | null }
  | { type: "error"; message: string };

export async function runServer(
  id: number,
  onEvent: (event: RunEvent) => void
): Promise<void> {
  const res = await fetch(`/api/servers/${id}/run`, { method: "POST" });
  if (!res.ok) {
    throw new Error(await readApiErrorMessage(res, "Failed to start run"));
  }
  if (!res.body) {
    throw new Error("Live output is not supported in this browser");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { lines, rest } = splitLines(buffer);
    buffer = rest;
    for (const line of lines) {
      onEvent(JSON.parse(line) as RunEvent);
    }
  }

  buffer += decoder.decode();
  for (const line of splitLines(buffer).lines) {
    onEvent(JSON.parse(line) as RunEvent);
  }
}
