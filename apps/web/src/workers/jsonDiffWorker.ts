import {
  diffJson,
  diffJsonLines,
  type JsonDiffEntry,
  type JsonDiffKind,
  type SideBySideRow,
} from "@/lib/jsonDiff";

export interface DiffWorkerRequest {
  id: number;
  leftRaw: string;
  rightRaw: string;
}

export type DiffWorkerResponse =
  | {
      id: number;
      ok: true;
      counts: Record<JsonDiffKind, number>;
      rows: SideBySideRow[] | null;
      differenceCount: number;
    }
  | {
      id: number;
      ok: false;
      leftError?: string;
      rightError?: string;
    };

function countKinds(entries: JsonDiffEntry[]): Record<JsonDiffKind, number> {
  const counts: Record<JsonDiffKind, number> = {
    added: 0,
    removed: 0,
    changed: 0,
  };
  for (const entry of entries) counts[entry.kind] += 1;
  return counts;
}

function parseSide(raw: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Enter JSON or a URL first." };
  }
  try {
    return { ok: true, value: JSON.parse(trimmed) as unknown };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid JSON",
    };
  }
}

self.onmessage = (event: MessageEvent<DiffWorkerRequest>) => {
  const { id, leftRaw, rightRaw } = event.data;
  const left = parseSide(leftRaw);
  const right = parseSide(rightRaw);

  if (!left.ok || !right.ok) {
    const response: DiffWorkerResponse = {
      id,
      ok: false,
      ...(left.ok ? {} : { leftError: left.error }),
      ...(right.ok ? {} : { rightError: right.error }),
    };
    self.postMessage(response);
    return;
  }

  const differences = diffJson(left.value, right.value);
  const response: DiffWorkerResponse = {
    id,
    ok: true,
    counts: countKinds(differences),
    rows: diffJsonLines(left.value, right.value),
    differenceCount: differences.length,
  };
  self.postMessage(response);
};
