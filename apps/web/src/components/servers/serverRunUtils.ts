import type { ServerId } from "@/lib/ids";
import type { Server, ServerRun, ServerRunStatus } from "@/lib/serversApi";

export const MAX_OUTPUT_CHARS = 200_000;
export const MIN_SPLIT_PERCENT = 20;
export const MAX_SPLIT_PERCENT = 80;

export function clampSplit(percent: number): number {
  return Math.min(MAX_SPLIT_PERCENT, Math.max(MIN_SPLIT_PERCENT, percent));
}

export function appendOutput(current: string, chunk: string): string {
  const next = current + chunk;
  if (next.length <= MAX_OUTPUT_CHARS) return next;
  return `... earlier output truncated ...\n${next.slice(-MAX_OUTPUT_CHARS)}`;
}

export function formatSshTarget(server: Server): string {
  const portFlag = server.port !== 22 ? ` -p ${server.port}` : "";
  const keyFlag = server.identityFile ? ` -i ${server.identityFile}` : "";
  return `ssh${keyFlag}${portFlag} ${server.username}@${server.host}`;
}

export type RunState =
  | { serverId: ServerId; status: "running"; output: string }
  | {
      serverId: ServerId;
      status: Exclude<ServerRunStatus, "running">;
      output: string;
      code?: number;
    };

export type DisplayedRun =
  | { status: "running"; output: string; startedAt?: string }
  | {
      status: Exclude<ServerRunStatus, "running">;
      output: string;
      code?: number;
      startedAt?: string;
    };

export function toDisplayedRun(run: ServerRun): DisplayedRun {
  const output = run.output ?? "";
  const code = run.exitCode ?? undefined;
  const startedAt = run.startedAt;
  if (run.status === "running") {
    return { status: "running", output, startedAt };
  }
  return { status: run.status, output, code, startedAt };
}

export function getRunStatusDotClass(status?: ServerRunStatus): string {
  if (!status) return "border-muted-foreground/45";
  switch (status) {
    case "running":
      return "animate-pulse border-amber-500";
    case "success":
      return "border-emerald-500";
    case "stopped":
      return "border-amber-500/80";
    case "failed":
      return "border-red-500";
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

export function getRunBadgePresentation(
  status: Exclude<ServerRunStatus, "running">
): { variant: "secondary" | "outline" | "destructive"; label: string } {
  switch (status) {
    case "success":
      return { variant: "secondary", label: "Success" };
    case "stopped":
      return { variant: "outline", label: "Stopped" };
    case "failed":
      return { variant: "destructive", label: "Failed" };
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

export function getRunFooterPresentation(run: DisplayedRun): {
  colorClass: string;
  label: string;
} {
  switch (run.status) {
    case "running":
      return { colorClass: "text-amber-400", label: "Running" };
    case "success":
      return { colorClass: "text-emerald-400", label: "Completed" };
    case "stopped":
      return { colorClass: "text-amber-400", label: "Stopped" };
    case "failed":
      return {
        colorClass: "text-red-400",
        label: `Failed${run.code !== undefined ? ` (exit ${run.code})` : ""}`,
      };
    default: {
      const _exhaustive: never = run;
      return _exhaustive;
    }
  }
}

export function formatRunTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
