export type JsonDiffEntry =
  | { path: string; kind: "added"; after: unknown }
  | { path: string; kind: "removed"; before: unknown }
  | { path: string; kind: "changed"; before: unknown; after: unknown };

export type JsonDiffKind = JsonDiffEntry["kind"];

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

export function alignJsonOrder(reference: unknown, target: unknown): unknown {
  if (Array.isArray(reference) && Array.isArray(target)) {
    return target.map((value, index) =>
      index < reference.length ? alignJsonOrder(reference[index], value) : value
    );
  }
  if (isPlainObject(reference) && isPlainObject(target)) {
    const ordered: Record<string, unknown> = {};
    const has = (record: Record<string, unknown>, key: string) =>
      Object.prototype.hasOwnProperty.call(record, key);
    const set = (key: string, value: unknown) => {
      Object.defineProperty(ordered, key, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    };
    for (const key of Object.keys(reference)) {
      if (has(target, key)) {
        set(key, alignJsonOrder(reference[key], target[key]));
      }
    }
    for (const key of Object.keys(target)) {
      if (!has(reference, key)) {
        set(key, target[key]);
      }
    }
    return ordered;
  }
  return target;
}

export type LineDiffKind = "equal" | "changed" | "removed" | "added";

export interface LineDiffRow {
  kind: LineDiffKind;
  left: number | null;
  right: number | null;
}

export const MAX_LINE_DIFF_LINES = 25_000;
const MAX_LCS_CELLS = 6_250_000;

// A comma moves to the previous line when an item is inserted or removed.
// Ignore it so unchanged values still match.
function lineKey(line: string): string {
  return line.replace(/,\s*$/, "");
}

function pushPairedRange(
  rows: LineDiffRow[],
  leftStart: number,
  leftEnd: number,
  rightStart: number,
  rightEnd: number
) {
  const leftLen = leftEnd - leftStart;
  const rightLen = rightEnd - rightStart;
  const count = Math.max(leftLen, rightLen);
  for (let k = 0; k < count; k += 1) {
    const l = k < leftLen ? leftStart + k : null;
    const r = k < rightLen ? rightStart + k : null;
    if (l !== null && r !== null) {
      rows.push({ kind: "changed", left: l, right: r });
    } else if (l !== null) {
      rows.push({ kind: "removed", left: l, right: null });
    } else if (r !== null) {
      rows.push({ kind: "added", left: null, right: r });
    }
  }
}

function diffLcsRange(
  leftKeys: string[],
  rightKeys: string[],
  leftStart: number,
  leftEnd: number,
  rightStart: number,
  rightEnd: number,
  rows: LineDiffRow[]
) {
  const m = leftEnd - leftStart;
  const n = rightEnd - rightStart;
  const width = n + 1;
  const table = new Uint32Array((m + 1) * width);

  for (let i = m - 1; i >= 0; i -= 1) {
    const lKey = leftKeys[leftStart + i];
    const rowOffset = i * width;
    const nextRowOffset = (i + 1) * width;
    for (let j = n - 1; j >= 0; j -= 1) {
      table[rowOffset + j] =
        lKey === rightKeys[rightStart + j]
          ? (table[nextRowOffset + j + 1] ?? 0) + 1
          : Math.max(
              table[nextRowOffset + j] ?? 0,
              table[rowOffset + j + 1] ?? 0
            );
    }
  }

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
  while (i < m || j < n) {
    if (i < m && j < n && leftKeys[leftStart + i] === rightKeys[rightStart + j]) {
      flushRuns();
      rows.push({ kind: "equal", left: leftStart + i, right: rightStart + j });
      i += 1;
      j += 1;
    } else if (
      j >= n ||
      (i < m &&
        (table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0))
    ) {
      removedRun.push(leftStart + i);
      i += 1;
    } else {
      addedRun.push(rightStart + j);
      j += 1;
    }
  }
  flushRuns();
}

function findUniqueAnchors(
  leftKeys: string[],
  rightKeys: string[],
  leftStart: number,
  leftEnd: number,
  rightStart: number,
  rightEnd: number
): Array<[number, number]> {
  const leftCounts = new Map<string, number>();
  const leftPos = new Map<string, number>();
  for (let i = leftStart; i < leftEnd; i += 1) {
    const key = leftKeys[i];
    if (key === undefined) continue;
    leftCounts.set(key, (leftCounts.get(key) ?? 0) + 1);
    leftPos.set(key, i);
  }

  const rightCounts = new Map<string, number>();
  const rightPos = new Map<string, number>();
  for (let j = rightStart; j < rightEnd; j += 1) {
    const key = rightKeys[j];
    if (key === undefined) continue;
    rightCounts.set(key, (rightCounts.get(key) ?? 0) + 1);
    rightPos.set(key, j);
  }

  const pairs: Array<[number, number]> = [];
  for (let i = leftStart; i < leftEnd; i += 1) {
    const key = leftKeys[i];
    if (key === undefined) continue;
    const leftIndex = leftPos.get(key);
    const rightIndex = rightPos.get(key);
    if (
      leftCounts.get(key) === 1 &&
      rightCounts.get(key) === 1 &&
      leftIndex !== undefined &&
      rightIndex !== undefined
    ) {
      pairs.push([leftIndex, rightIndex]);
    }
  }
  if (pairs.length <= 1) return pairs;

  // Longest increasing subsequence on right indices keeps anchor ordering valid.
  const tails: number[] = [];
  const prev = new Int32Array(pairs.length).fill(-1);
  for (let i = 0; i < pairs.length; i += 1) {
    const pair = pairs[i];
    if (!pair) continue;
    const r = pair[1];
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const tailIndex = tails[mid];
      const tailPair = tailIndex !== undefined ? pairs[tailIndex] : undefined;
      if (tailPair && tailPair[1] < r) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1] ?? -1;
    tails[lo] = i;
  }

  const lis: Array<[number, number]> = [];
  let idx = tails[tails.length - 1] ?? -1;
  while (idx !== -1) {
    const pair = pairs[idx];
    if (pair) lis.push(pair);
    idx = prev[idx] ?? -1;
  }
  lis.reverse();
  return lis;
}

function diffRange(
  leftKeys: string[],
  rightKeys: string[],
  leftStart: number,
  leftEnd: number,
  rightStart: number,
  rightEnd: number,
  rows: LineDiffRow[]
) {
  let lStart = leftStart;
  let rStart = rightStart;
  let lEnd = leftEnd;
  let rEnd = rightEnd;

  while (lStart < lEnd && rStart < rEnd && leftKeys[lStart] === rightKeys[rStart]) {
    rows.push({ kind: "equal", left: lStart, right: rStart });
    lStart += 1;
    rStart += 1;
  }

  const suffix: LineDiffRow[] = [];
  while (
    lEnd > lStart &&
    rEnd > rStart &&
    leftKeys[lEnd - 1] === rightKeys[rEnd - 1]
  ) {
    lEnd -= 1;
    rEnd -= 1;
    suffix.push({ kind: "equal", left: lEnd, right: rEnd });
  }

  const midLeft = lEnd - lStart;
  const midRight = rEnd - rStart;
  if (midLeft === 0 || midRight === 0) {
    pushPairedRange(rows, lStart, lEnd, rStart, rEnd);
  } else if (midLeft * midRight <= MAX_LCS_CELLS) {
    diffLcsRange(leftKeys, rightKeys, lStart, lEnd, rStart, rEnd, rows);
  } else {
    const anchors = findUniqueAnchors(
      leftKeys,
      rightKeys,
      lStart,
      lEnd,
      rStart,
      rEnd
    );
    if (anchors.length === 0) {
      pushPairedRange(rows, lStart, lEnd, rStart, rEnd);
    } else {
      let curL = lStart;
      let curR = rStart;
      for (const [anchorL, anchorR] of anchors) {
        if (curL < anchorL || curR < anchorR) {
          diffRange(leftKeys, rightKeys, curL, anchorL, curR, anchorR, rows);
        }
        rows.push({ kind: "equal", left: anchorL, right: anchorR });
        curL = anchorL + 1;
        curR = anchorR + 1;
      }
      if (curL < lEnd || curR < rEnd) {
        diffRange(leftKeys, rightKeys, curL, lEnd, curR, rEnd, rows);
      }
    }
  }

  for (let k = suffix.length - 1; k >= 0; k -= 1) {
    const row = suffix[k];
    if (row) rows.push(row);
  }
}

export function diffLines(
  left: string[],
  right: string[]
): LineDiffRow[] | null {
  if (left.length > MAX_LINE_DIFF_LINES || right.length > MAX_LINE_DIFF_LINES) {
    return null;
  }

  const leftKeys = left.map(lineKey);
  const rightKeys = right.map(lineKey);
  const rows: LineDiffRow[] = [];
  diffRange(leftKeys, rightKeys, 0, left.length, 0, right.length, rows);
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
  return (JSON.stringify(value, null, 2) ?? "null").split("\n");
}

export function diffJsonLines(
  before: unknown,
  after: unknown
): SideBySideRow[] | null {
  const leftLines = valueToLines(before);
  const rightLines = valueToLines(alignJsonOrder(before, after));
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
