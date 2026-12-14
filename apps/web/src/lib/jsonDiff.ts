export type JsonDiffKind = "added" | "removed" | "changed";

export interface JsonDiffEntry {
  path: string;
  kind: JsonDiffKind;
  before?: unknown;
  after?: unknown;
}

const IDENTIFIER_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function valuesEqual(before: unknown, after: unknown): boolean {
  if (Object.is(before, after)) return true;
  if (Array.isArray(before) && Array.isArray(after)) {
    return (
      before.length === after.length &&
      before.every((value, index) => valuesEqual(value, after[index]))
    );
  }
  if (isPlainObject(before) && isPlainObject(after)) {
    const beforeKeys = Object.keys(before);
    const afterKeys = Object.keys(after);
    return (
      beforeKeys.length === afterKeys.length &&
      beforeKeys.every(
        (key) =>
          Object.prototype.hasOwnProperty.call(after, key) &&
          valuesEqual(before[key], after[key])
      )
    );
  }
  return false;
}

function joinPath(parent: string, key: string | number): string {
  if (typeof key === "number") return `${parent}[${key}]`;
  return IDENTIFIER_PATTERN.test(key)
    ? `${parent}.${key}`
    : `${parent}[${JSON.stringify(key)}]`;
}

export function diffJson(
  before: unknown,
  after: unknown,
  path = "$"
): JsonDiffEntry[] {
  if (isPlainObject(before) && isPlainObject(after)) {
    const entries: JsonDiffEntry[] = [];
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const key of keys) {
      const childPath = joinPath(path, key);
      const hasBefore = Object.prototype.hasOwnProperty.call(before, key);
      const hasAfter = Object.prototype.hasOwnProperty.call(after, key);
      if (!hasAfter) {
        entries.push({ path: childPath, kind: "removed", before: before[key] });
      } else if (!hasBefore) {
        entries.push({ path: childPath, kind: "added", after: after[key] });
      } else {
        entries.push(...diffJson(before[key], after[key], childPath));
      }
    }
    return entries;
  }

  // shortcut: arrays compare by index, not identity. Upgrade to LCS if reorders get noisy.
  if (Array.isArray(before) && Array.isArray(after)) {
    const entries: JsonDiffEntry[] = [];
    const length = Math.max(before.length, after.length);
    for (let index = 0; index < length; index += 1) {
      const childPath = joinPath(path, index);
      if (index >= after.length) {
        entries.push({
          path: childPath,
          kind: "removed",
          before: before[index],
        });
      } else if (index >= before.length) {
        entries.push({ path: childPath, kind: "added", after: after[index] });
      } else {
        entries.push(...diffJson(before[index], after[index], childPath));
      }
    }
    return entries;
  }

  if (valuesEqual(before, after)) return [];
  return [{ path, kind: "changed", before, after }];
}

export function canonicalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalizeJson);
  if (isPlainObject(value)) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = canonicalizeJson(value[key]);
    }
    return sorted;
  }
  return value;
}

export type LineDiffKind = "equal" | "changed" | "removed" | "added";

export interface LineDiffRow {
  kind: LineDiffKind;
  left: number | null;
  right: number | null;
}

// shortcut: side-by-side view is capped to keep the LCS table small. Upgrade to a
// streaming/Myers diff if huge documents need full highlighting.
export const MAX_LINE_DIFF_LINES = 2500;

// A comma moves to the previous line when an item is inserted or removed.
// Ignore it so unchanged values still match.
function lineKey(line: string): string {
  return line.replace(/,\s*$/, "");
}

export function diffLines(
  left: string[],
  right: string[]
): LineDiffRow[] | null {
  if (left.length > MAX_LINE_DIFF_LINES || right.length > MAX_LINE_DIFF_LINES) {
    return null;
  }

  const width = right.length + 1;
  const table = new Uint32Array((left.length + 1) * width);

  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        lineKey(left[i] ?? "") === lineKey(right[j] ?? "")
          ? table[(i + 1) * width + j + 1]! + 1
          : Math.max(
              table[(i + 1) * width + j]!,
              table[i * width + j + 1]!
            );
    }
  }

  const rows: LineDiffRow[] = [];
  let removedRun: number[] = [];
  let addedRun: number[] = [];

  function flushRuns() {
    const length = Math.max(removedRun.length, addedRun.length);
    for (let index = 0; index < length; index += 1) {
      const leftIndex = removedRun[index] ?? null;
      const rightIndex = addedRun[index] ?? null;
      if (leftIndex !== null && rightIndex !== null) {
        rows.push({ kind: "changed", left: leftIndex, right: rightIndex });
      } else if (leftIndex !== null) {
        rows.push({ kind: "removed", left: leftIndex, right: null });
      } else if (rightIndex !== null) {
        rows.push({ kind: "added", left: null, right: rightIndex });
      }
    }
    removedRun = [];
    addedRun = [];
  }

  let i = 0;
  let j = 0;
  while (i < left.length || j < right.length) {
    if (
      i < left.length &&
      j < right.length &&
      lineKey(left[i] ?? "") === lineKey(right[j] ?? "")
    ) {
      flushRuns();
      rows.push({ kind: "equal", left: i, right: j });
      i += 1;
      j += 1;
    } else if (
      j >= right.length ||
      (i < left.length &&
        table[(i + 1) * width + j]! >= table[i * width + j + 1]!)
    ) {
      removedRun.push(i);
      i += 1;
    } else {
      addedRun.push(j);
      j += 1;
    }
  }
  flushRuns();

  return rows;
}

export interface InlineDiff {
  prefix: string;
  before: string;
  after: string;
  suffix: string;
}

export function inlineDiff(left: string, right: string): InlineDiff {
  const limit = Math.min(left.length, right.length);
  let start = 0;
  while (start < limit && left[start] === right[start]) start += 1;
  let end = 0;
  while (
    end < limit - start &&
    left[left.length - 1 - end] === right[right.length - 1 - end]
  ) {
    end += 1;
  }
  return {
    prefix: left.slice(0, start),
    before: left.slice(start, left.length - end),
    after: right.slice(start, right.length - end),
    suffix: left.slice(left.length - end),
  };
}

export interface SideBySideLine {
  number: number;
  text: string;
}

export interface SideBySideRow {
  kind: LineDiffKind;
  left: SideBySideLine | null;
  right: SideBySideLine | null;
  inline: InlineDiff | null;
}

function valueToLines(value: unknown): string[] {
  return (JSON.stringify(canonicalizeJson(value), null, 2) ?? "null").split(
    "\n"
  );
}

export function diffJsonLines(
  before: unknown,
  after: unknown
): SideBySideRow[] | null {
  const leftLines = valueToLines(before);
  const rightLines = valueToLines(after);
  const rows = diffLines(leftLines, rightLines);
  if (!rows) return null;

  return rows.map((row) => {
    const left =
      row.left === null
        ? null
        : { number: row.left + 1, text: leftLines[row.left] ?? "" };
    const right =
      row.right === null
        ? null
        : { number: row.right + 1, text: rightLines[row.right] ?? "" };

    return {
      kind: row.kind,
      left,
      right,
      inline:
        row.kind === "changed" && left && right
          ? inlineDiff(left.text, right.text)
          : null,
    };
  });
}
