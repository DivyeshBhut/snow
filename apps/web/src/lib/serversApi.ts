import { z } from "zod";
import {
  apiUrl,
  readApiErrorMessage,
  requestJson,
  requestVoid,
} from "@/lib/http";
import {
  serverIdSchema,
  serverRunIdSchema,
  type ServerId,
  type ServerRunId,
} from "@/lib/ids";
import { splitLines } from "@/lib/ndjson";
import { parseRunEvent, type RunEvent } from "@/lib/serverRunEvents";

export const serverSchema = z.object({
  id: serverIdSchema,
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

export const serverInputSchema = z.object({
  name: z.string(),
  host: z.string(),
  port: z.number(),
  username: z.string(),
  identityFile: z.string(),
  password: z.string().optional(),
  clearPassword: z.boolean().optional(),
  commands: z.string(),
});

export type ServerInput = z.infer<typeof serverInputSchema>;

export function listServers(): Promise<Server[]> {
  return requestJson({
    url: "/api/servers",
    schema: serverListSchema,
    fallbackError: "Failed to load servers",
  });
}

export function createServer(input: ServerInput): Promise<Server> {
  return requestJson({
    url: "/api/servers",
    schema: serverSchema,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    fallbackError: "Failed to save server",
  });
}

export function updateServer(
  id: ServerId,
  input: ServerInput
): Promise<Server> {
  return requestJson({
    url: `/api/servers/${id}`,
    schema: serverSchema,
    init: {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    fallbackError: "Failed to update server",
  });
}

export function deleteServer(id: ServerId): Promise<void> {
  return requestVoid({
    url: `/api/servers/${id}`,
    init: { method: "DELETE" },
    fallbackError: "Failed to delete server",
  });
}

export function reorderServers(ids: ServerId[]): Promise<void> {
  return requestVoid({
    url: "/api/servers/reorder",
    init: {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    },
    fallbackError: "Failed to reorder servers",
  });
}

export const serverRunStatusSchema = z.enum([
  "running",
  "success",
  "failed",
  "stopped",
]);

export type ServerRunStatus = z.infer<typeof serverRunStatusSchema>;

export const serverRunSchema = z.object({
  id: serverRunIdSchema,
  serverId: serverIdSchema,
  status: serverRunStatusSchema,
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

export const serverTestInputSchema = z.object({
  serverId: serverIdSchema.optional(),
  host: z.string(),
  port: z.number(),
  username: z.string(),
  identityFile: z.string(),
  password: z.string().optional(),
  clearPassword: z.boolean().optional(),
});

export type ServerTestInput = z.infer<typeof serverTestInputSchema>;

export function duplicateServer(id: ServerId): Promise<Server> {
  return requestJson({
    url: `/api/servers/${id}/duplicate`,
    schema: serverSchema,
    init: { method: "POST" },
    fallbackError: "Failed to duplicate server",
  });
}

export function testServerConnection(
  input: ServerTestInput
): Promise<ServerTestResult> {
  return requestJson({
    url: "/api/servers/test",
    schema: serverTestResultSchema,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    fallbackError: "Failed to test server connection",
  });
}

export function listServerRuns(id: ServerId): Promise<ServerRun[]> {
  return requestJson({
    url: `/api/servers/${id}/runs`,
    schema: serverRunListSchema,
    fallbackError: "Failed to load run history",
  });
}

export function getServerRun(
  id: ServerId,
  runId: ServerRunId
): Promise<ServerRun> {
  return requestJson({
    url: `/api/servers/${id}/runs/${runId}`,
    schema: serverRunSchema,
    fallbackError: "Failed to load run output",
  });
}

export function clearServerRuns(id: ServerId): Promise<void> {
  return requestVoid({
    url: `/api/servers/${id}/runs`,
    init: { method: "DELETE" },
    fallbackError: "Failed to clear run history",
  });
}

export const activeServerRunSchema = z
  .object({
    serverId: serverIdSchema,
    runId: serverRunIdSchema,
    startedAt: z.string(),
    output: z.string(),
  })
  .nullable();

export type ActiveServerRun = z.infer<typeof activeServerRunSchema>;

export function getActiveServerRun(): Promise<ActiveServerRun> {
  return requestJson({
    url: "/api/servers/active-run",
    schema: activeServerRunSchema,
    fallbackError: "Failed to check active run",
  });
}

export function stopServerRun(id: ServerId): Promise<void> {
  return requestVoid({
    url: `/api/servers/${id}/stop`,
    init: { method: "POST" },
    fallbackError: "Failed to stop server run",
  });
}

export { runEventSchema, type RunEvent } from "@/lib/serverRunEvents";

export async function runServer(
  id: ServerId,
  onEvent: (event: RunEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch(apiUrl(`/api/servers/${id}/run`), {
    method: "POST",
    signal,
  });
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
      onEvent(parseRunEvent(line));
    }
  }

  buffer += decoder.decode();
  for (const line of splitLines(buffer).lines) {
    onEvent(parseRunEvent(line));
  }
}
