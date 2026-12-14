import type { Server } from "./serversApi";

export type DropEdge = "before" | "after";

/** Return a reordered copy with `draggedId` placed immediately before or after `targetId`. */
export function moveServer(
  servers: Server[],
  draggedId: number,
  targetId: number,
  edge: DropEdge
): Server[] {
  if (draggedId === targetId) return servers;
  const from = servers.findIndex((server) => server.id === draggedId);
  const to = servers.findIndex((server) => server.id === targetId);
  if (from === -1 || to === -1) return servers;

  const next = [...servers];
  const [moved] = next.splice(from, 1);
  if (!moved) return servers;
  const adjustedTarget = from < to ? to - 1 : to;
  const insertAt = edge === "after" ? adjustedTarget + 1 : adjustedTarget;
  next.splice(insertAt, 0, moved);
  return next;
}
