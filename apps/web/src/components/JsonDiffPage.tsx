import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type UIEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeftRight,
  Braces,
  ChevronDown,
  ChevronUp,
  Copy,
  Eraser,
  FileJson,
  GitCompare,
  Loader2,
  PanelLeft,
  PanelRight,
  Pencil,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { JsonDiffFixtureBar } from "@/components/JsonDiffFixtureBar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { HoverTooltip } from "@/components/ui/tooltip";
import {
  diffJson,
  diffJsonLines,
  MAX_LINE_DIFF_LINES,
  type JsonDiffEntry,
  type JsonDiffKind,
  type SideBySideRow,
} from "@/lib/jsonDiff";
import {
  readStoredNumber,
  readStoredString,
  writeStoredValue,
} from "@/lib/storage";
import { cn } from "@/lib/utils";

const KIND_BADGE_CLASS: Record<JsonDiffKind, string> = {
  added:
    "border-[#82CB97] bg-[#E1F3E6] text-[#05972E] dark:border-[#05972E]/50 dark:bg-[#05972E]/20 dark:text-[#6EE795]",
  removed: "border-destructive/40 bg-destructive/10 text-destructive",
  changed:
    "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
};

type DiffSide = "left" | "right";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}

async function loadJsonInput(raw: string): Promise<unknown> {
  const value = raw.trim();
  if (!value) throw new Error("Enter JSON or a URL first.");

  if (/^https?:\/\/\S+$/i.test(value)) {
    let response: Response;
    try {
      response = await fetch(value);
    } catch {
      throw new Error(
        "Could not load URL. The server may block browser requests (CORS)."
      );
    }
    if (!response.ok) {
      throw new Error(`Could not load URL (HTTP ${response.status}).`);
    }
    try {
      const parsed: unknown = JSON.parse(await response.text());
      return parsed;
    } catch {
      throw new Error("The URL did not return valid JSON.");
    }
  }

  try {
    const parsed: unknown = JSON.parse(value);
    return parsed;
  } catch (error) {
    throw new Error(errorMessage(error));
  }
}

function countKinds(entries: JsonDiffEntry[]): Record<JsonDiffKind, number> {
  const counts: Record<JsonDiffKind, number> = {
    added: 0,
    removed: 0,
    changed: 0,
  };
  for (const entry of entries) counts[entry.kind] += 1;
  return counts;
}

const DIFF_ROW_HEIGHT = 22;
const DIFF_OVERSCAN = 28;
const DIFF_SCROLL_BUCKET = DIFF_ROW_HEIGHT * 8;

function countLines(text: string): number {
  let count = 1;
  let index = -1;
  while ((index = text.indexOf("\n", index + 1)) !== -1) {
    count += 1;
  }
  return count;
}

interface DiffView {
  side: DiffSide;
  rows: SideBySideRow[] | null;
  maxCols: number;
  counts: Record<JsonDiffKind, number>;
  activeHunkRange: [number, number] | null;
  scrollRef: RefObject<HTMLDivElement | null>;
  onScroll: (event: UIEvent<HTMLDivElement>) => void;
}

interface JsonInputPanelProps {
  side: DiffSide;
  label: string;
  value: string;
  onChange: (value: string) => void;
  diff: DiffView | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  className?: string;
}

function JsonInputPanel({
  side,
  label,
  value,
  onChange,
  diff,
  collapsed,
  onToggleCollapse,
  className,
}: JsonInputPanelProps) {
  const id = `json-${label.toLowerCase()}`;
  const CollapseIcon = side === "left" ? PanelLeft : PanelRight;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingScrollRef = useRef<{
    top: number;
    left: number;
    toTop: boolean;
    toLeft: boolean;
  } | null>(null);

  const lineCount = countLines(value);
  const lineNumbers = useMemo(() => {
    const lines: string[] = [];
    for (let i = 1; i <= lineCount; i += 1) lines.push(String(i));
    return lines.join("\n");
  }, [lineCount]);

  const [diffViewport, setDiffViewport] = useState({ top: 0, height: 800 });

  useLayoutEffect(() => {
    const container = diff?.scrollRef.current;
    if (!container || !diff?.rows) return;
    const syncViewport = () => {
      setDiffViewport({
        top: container.scrollTop,
        height: container.clientHeight || 800,
      });
    };
    syncViewport();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(syncViewport);
    observer.observe(container);
    return () => observer.disconnect();
  }, [diff?.scrollRef, diff?.rows]);

  function handleDiffScroll(event: UIEvent<HTMLDivElement>) {
    diff?.onScroll(event);
    const { scrollTop, clientHeight } = event.currentTarget;
    setDiffViewport((prev) => {
      const prevBucket = Math.floor(prev.top / DIFF_SCROLL_BUCKET);
      const nextBucket = Math.floor(scrollTop / DIFF_SCROLL_BUCKET);
      if (prevBucket === nextBucket && prev.height === clientHeight) {
        return prev;
      }
      return { top: scrollTop, height: clientHeight || prev.height };
    });
  }

  useLayoutEffect(() => {
    const pending = pendingScrollRef.current;
    const el = textareaRef.current;
    if (!pending || !el) return;
    pendingScrollRef.current = null;

    const apply = () => {
      if (pending.toTop) {
        el.setSelectionRange(0, 0);
        el.scrollTop = pending.top;
      }
      if (pending.toLeft) {
        el.scrollLeft = pending.left;
      }
      if (gutterRef.current) {
        gutterRef.current.scrollTop = el.scrollTop;
      }
    };

    apply();
    requestAnimationFrame(apply);
  }, [value]);

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const el = event.currentTarget;
    const pasted = event.clipboardData?.getData("text") ?? "";
    if (!pasted) return;
    const replacingAll =
      el.selectionStart === 0 && el.selectionEnd === el.value.length;
    const keepLeft =
      replacingAll ||
      el.scrollLeft === 0 ||
      pasted.length > 80 ||
      pasted.includes("\n");
    pendingScrollRef.current = {
      top: replacingAll ? 0 : el.scrollTop,
      left: keepLeft ? 0 : el.scrollLeft,
      toTop: replacingAll,
      toLeft: keepLeft,
    };
  }

  function handleEditorScroll(event: UIEvent<HTMLTextAreaElement>) {
    if (gutterRef.current) {
      gutterRef.current.scrollTop = event.currentTarget.scrollTop;
    }
  }

  function handleFormat() {
    try {
      onChange(JSON.stringify(JSON.parse(value), null, 2));
    } catch {
      toast.error(`${label}: Invalid JSON. Fix the syntax before formatting.`);
    }
  }

  function handleCopyPanel() {
    if (diff?.rows) {
      const text = diff.rows
        .map((row) => row[diff.side]?.text)
        .filter((line): line is string => line !== undefined)
        .join("\n");
      void navigator.clipboard?.writeText(text);
      toast.success(`Copied ${label} JSON`);
      return;
    }
    if (!value) return;
    void navigator.clipboard?.writeText(value);
    toast.success(`Copied ${label}`);
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    try {
      onChange(await file.text());
    } catch {
      toast.error(`${label}: Could not read that file.`);
    }
  }

  if (collapsed) {
    return (
      <section
        className={cn(
          "flex shrink-0 flex-col bg-muted/25 lg:w-11",
          side === "left"
            ? "border-b border-border/70 lg:border-r lg:border-b-0"
            : "border-t border-border/70 lg:border-t-0 lg:border-l"
        )}
      >
        <div className="flex h-11 shrink-0 items-center justify-between gap-2 px-5 lg:justify-center lg:border-b lg:border-border/60 lg:px-0">
          <div className="flex items-center gap-2 lg:hidden">
            <span className="flex size-5 items-center justify-center rounded bg-muted text-muted-foreground">
              <FileJson className="size-3.5" />
            </span>
            <h2 className="text-sm font-medium text-foreground">{label}</h2>
          </div>
          <HoverTooltip label={`Expand ${label}`} side="bottom">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onToggleCollapse}
              aria-label={`Expand ${label}`}
              aria-expanded={false}
            >
              <CollapseIcon className="size-3.5" />
            </Button>
          </HoverTooltip>
        </div>
        <div className="hidden flex-1 items-start justify-center py-4 lg:flex">
          <span
            className={cn(
              "select-none text-xs font-medium text-muted-foreground [writing-mode:vertical-rl]",
              side === "left" && "rotate-180"
            )}
          >
            {label}
          </span>
        </div>
      </section>
    );
  }

  return (
    <section
      className={cn(
        "flex min-h-[360px] flex-col bg-background lg:min-h-0",
        className
      )}
    >
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-muted/25 px-5">
        <div className="flex items-center gap-2">
          <span className="flex size-5 items-center justify-center rounded bg-muted text-muted-foreground">
            <FileJson className="size-3.5" />
          </span>
          <h2 className="text-sm font-medium text-foreground">{label}</h2>
        </div>
        <div className="flex items-center gap-1.5">
          {diff ? (
            <>
              <DiffSummary side={diff.side} counts={diff.counts} />
              {diff.rows && (
                <HoverTooltip label={`Copy ${label} JSON`} side="bottom">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={handleCopyPanel}
                    aria-label={`Copy ${label} JSON`}
                  >
                    <Copy className="size-3.5" />
                  </Button>
                </HoverTooltip>
              )}
            </>
          ) : (
            <div className="flex items-center gap-0.5">
              <input
                ref={fileInputRef}
                id={`${id}-file`}
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={handleFile}
              />
              <HoverTooltip label={`Upload ${label} JSON file`} side="bottom">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label={`Upload ${label} JSON file`}
                >
                  <Upload className="size-3.5" />
                </Button>
              </HoverTooltip>
              <HoverTooltip label={`Format ${label} JSON`} side="bottom">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={handleFormat}
                  aria-label={`Format ${label} JSON`}
                >
                  <Braces className="size-3.5" />
                </Button>
              </HoverTooltip>
              {value && (
                <HoverTooltip label={`Copy ${label}`} side="bottom">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={handleCopyPanel}
                    aria-label={`Copy ${label}`}
                  >
                    <Copy className="size-3.5" />
                  </Button>
                </HoverTooltip>
              )}
              <HoverTooltip label={`Clear ${label}`} side="bottom">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => onChange("")}
                  aria-label={`Clear ${label}`}
                >
                  <X className="size-3.5" />
                </Button>
              </HoverTooltip>
            </div>
          )}
          <HoverTooltip label={`Collapse ${label}`} side="bottom">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onToggleCollapse}
              aria-label={`Collapse ${label}`}
              aria-expanded={true}
            >
              <CollapseIcon className="size-3.5" />
            </Button>
          </HoverTooltip>
        </div>
      </div>

      {diff ? (
        <div
          ref={diff.scrollRef}
          onScroll={handleDiffScroll}
          tabIndex={0}
          aria-label={`${label} differences`}
          className="json-diff-scrollbar min-h-0 flex-1 overflow-auto font-mono text-[13px] [font-variant-ligatures:none]"
        >
          {diff.rows === null ? (
            <p className="px-5 py-12 text-center text-sm text-muted-foreground">
              Too large to highlight inline (
              {MAX_LINE_DIFF_LINES.toLocaleString()} lines max).
            </p>
          ) : (
            (() => {
              const total = diff.rows.length;
              const startIndex = Math.max(
                0,
                Math.floor(diffViewport.top / DIFF_ROW_HEIGHT) - DIFF_OVERSCAN
              );
              const endIndex = Math.min(
                total,
                Math.ceil(
                  (diffViewport.top + diffViewport.height) / DIFF_ROW_HEIGHT
                ) + DIFF_OVERSCAN
              );
              return (
                <div
                  style={{
                    height: total * DIFF_ROW_HEIGHT + 8,
                    paddingTop: 4 + startIndex * DIFF_ROW_HEIGHT,
                    minWidth:
                      diff.maxCols > 0
                        ? `calc(${diff.maxCols}ch + 5rem)`
                        : undefined,
                  }}
                >
                  {diff.rows.slice(startIndex, endIndex).map((row, offset) => {
                    const index = startIndex + offset;
                    return (
                      <DiffLine
                        key={index}
                        row={row}
                        side={diff.side}
                        isFocused={
                          diff.activeHunkRange !== null &&
                          index >= diff.activeHunkRange[0] &&
                          index <= diff.activeHunkRange[1]
                        }
                      />
                    );
                  })}
                </div>
              );
            })()
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div
            ref={gutterRef}
            aria-hidden="true"
            className="flex shrink-0 overflow-hidden select-none pt-1 pb-4 font-mono"
          >
            <div
              className={cn(
                "shrink-0 pr-2 text-right text-xs leading-[22px] whitespace-pre text-muted-foreground/70 tabular-nums",
                lineCount >= 10_000 ? "w-12" : "w-10"
              )}
            >
              {lineNumbers}
            </div>
            <div className="w-4 shrink-0" />
          </div>
          <Textarea
            ref={textareaRef}
            id={id}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onPaste={handlePaste}
            onScroll={handleEditorScroll}
            wrap="off"
            placeholder="Paste JSON here, or enter a URL to a JSON document"
            spellCheck={false}
            aria-label={`${label} JSON`}
            className="json-diff-scrollbar field-sizing-fixed min-h-0 flex-1 resize-none overflow-auto rounded-none border-0 bg-transparent py-1 pr-5 pl-0 font-mono text-[13px] leading-[22px] whitespace-pre shadow-none [font-variant-ligatures:none] focus-visible:ring-0 md:text-[13px] dark:bg-transparent"
          />
        </div>
      )}
    </section>
  );
}

function CountBadge({ kind, count }: { kind: JsonDiffKind; count: number }) {
  if (count === 0) return null;
  return (
    <Badge
      variant="outline"
      className={cn("tabular-nums", KIND_BADGE_CLASS[kind])}
    >
      {count} {kind}
    </Badge>
  );
}

function DiffSummary({
  side,
  counts,
}: {
  side: DiffSide;
  counts: Record<JsonDiffKind, number>;
}) {
  const kinds: JsonDiffKind[] =
    side === "left" ? ["removed", "changed"] : ["added", "changed"];
  const visible = kinds.filter((kind) => counts[kind] > 0);

  if (visible.length === 0) {
    return (
      <Badge
        variant="outline"
        className="border-[#82CB97] bg-[#E1F3E6] text-[#05972E] dark:border-[#05972E]/50 dark:bg-[#05972E]/20 dark:text-[#6EE795]"
      >
        Identical
      </Badge>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {visible.map((kind) => (
        <CountBadge key={kind} kind={kind} count={counts[kind]} />
      ))}
    </div>
  );
}

function DiffLineText({
  row,
  side,
  text,
}: {
  row: SideBySideRow;
  side: DiffSide;
  text: string;
}) {
  if (!row.inline) return <>{text}</>;

  const changed = side === "left" ? row.inline.before : row.inline.after;

  return (
    <>
      {row.inline.prefix}
      {changed && (
        <span
          className={cn(
            "rounded-[2px]",
            side === "left"
              ? "bg-red-500/30 dark:bg-red-500/40"
              : "bg-emerald-500/30 dark:bg-emerald-500/40"
          )}
        >
          {changed}
        </span>
      )}
      {row.inline.suffix}
    </>
  );
}

function DiffLine({
  row,
  side,
  isFocused,
}: {
  row: SideBySideRow;
  side: DiffSide;
  isFocused: boolean;
}) {
  const cell = side === "left" ? row.left : row.right;
  const removed =
    side === "left" &&
    cell !== null &&
    (row.kind === "removed" || row.kind === "changed");
  const added =
    side === "right" &&
    cell !== null &&
    (row.kind === "added" || row.kind === "changed");

  return (
    <div
      className={cn(
        "flex h-[22px] items-start",
        cell === null && "bg-muted/25",
        removed &&
          (row.kind === "removed" ? "bg-red-500/10" : "bg-red-500/[0.055]"),
        added &&
          (row.kind === "added"
            ? "bg-emerald-500/10"
            : "bg-emerald-500/[0.055]"),
        isFocused && "shadow-[inset_2px_0_0_var(--primary)]"
      )}
    >
      <span className="w-10 shrink-0 select-none pr-2 text-right text-xs leading-[22px] text-muted-foreground/70 tabular-nums">
        {cell?.number ?? ""}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "w-4 shrink-0 select-none text-center text-xs leading-[22px]",
          removed && "text-red-600 dark:text-red-400",
          added && "text-emerald-600 dark:text-emerald-400"
        )}
      >
        {removed ? "-" : added ? "+" : ""}
      </span>
      <span className="whitespace-pre leading-[22px] text-foreground">
        {cell ? <DiffLineText row={row} side={side} text={cell.text} /> : " "}
      </span>
    </div>
  );
}

interface DiffResultState {
  counts: Record<JsonDiffKind, number>;
  rows: SideBySideRow[] | null;
}

interface JsonDiffPageProps {
  headerActionsContainer?: HTMLElement | null;
}

const MIN_SPLIT_PERCENT = 20;
const MAX_SPLIT_PERCENT = 80;

function clampSplit(percent: number): number {
  return Math.min(MAX_SPLIT_PERCENT, Math.max(MIN_SPLIT_PERCENT, percent));
}

export function JsonDiffPage({ headerActionsContainer }: JsonDiffPageProps) {
  const [original, setOriginal] = useState("");
  const [modified, setModified] = useState("");
  const [result, setResult] = useState<DiffResultState | null>(null);
  const [activeHunkIndex, setActiveHunkIndex] = useState<number>(0);
  const [comparing, setComparing] = useState(false);
  const [splitPercent, setSplitPercent] = useState<number>(() => {
    const saved = readStoredNumber("utility.jsonDiff.split");
    return saved !== null ? clampSplit(saved) : 50;
  });
  const [resizing, setResizing] = useState(false);
  const [collapsedSide, setCollapsedSide] = useState<DiffSide | null>(() => {
    const saved = readStoredString("utility.jsonDiff.collapsed");
    return saved === "left" || saved === "right" ? saved : null;
  });

  useEffect(() => {
    writeStoredValue("utility.jsonDiff.split", String(splitPercent));
  }, [splitPercent]);

  useEffect(() => {
    writeStoredValue("utility.jsonDiff.collapsed", collapsedSide);
  }, [collapsedSide]);

  const splitContainerRef = useRef<HTMLDivElement>(null);
  const leftScrollRef = useRef<HTMLDivElement>(null);
  const rightScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!resizing) return;

    const previousCursor = document.body.style.cursor;
    const previousSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    function handlePointerMove(event: PointerEvent) {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      setSplitPercent(
        clampSplit(((event.clientX - rect.left) / rect.width) * 100)
      );
    }

    function stopResizing() {
      setResizing(false);
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", stopResizing);
    window.addEventListener("pointercancel", stopResizing);
    return () => {
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousSelect;
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", stopResizing);
      window.removeEventListener("pointercancel", stopResizing);
    };
  }, [resizing]);

  function handleDividerPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    setResizing(true);
  }

  function handleDividerKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setSplitPercent((prev) => clampSplit(prev - 2));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setSplitPercent((prev) => clampSplit(prev + 2));
    }
  }

  function changeOriginal(value: string) {
    setOriginal(value);
    setResult(null);
  }

  function changeModified(value: string) {
    setModified(value);
    setResult(null);
  }

  function syncScroll(
    event: UIEvent<HTMLDivElement>,
    target: RefObject<HTMLDivElement | null>
  ) {
    const node = target.current;
    if (!node) return;
    if (node.scrollTop !== event.currentTarget.scrollTop) {
      node.scrollTop = event.currentTarget.scrollTop;
    }
    if (node.scrollLeft !== event.currentTarget.scrollLeft) {
      node.scrollLeft = event.currentTarget.scrollLeft;
    }
  }

  async function comparePair(leftRaw: string, rightRaw: string) {
    setComparing(true);

    const [originalResult, modifiedResult] = await Promise.allSettled([
      loadJsonInput(leftRaw),
      loadJsonInput(rightRaw),
    ]);

    if (originalResult.status === "rejected") {
      toast.error(`Original: ${errorMessage(originalResult.reason)}`);
    }
    if (modifiedResult.status === "rejected") {
      toast.error(`Modified: ${errorMessage(modifiedResult.reason)}`);
    }

    if (
      originalResult.status === "rejected" ||
      modifiedResult.status === "rejected"
    ) {
      setResult(null);
      setComparing(false);
      return;
    }

    const differences = diffJson(originalResult.value, modifiedResult.value);
    setResult({
      counts: countKinds(differences),
      rows: diffJsonLines(originalResult.value, modifiedResult.value),
    });
    setActiveHunkIndex(0);
    setComparing(false);
    if (differences.length === 0) {
      toast.success("No differences found");
    }
  }

  const { leftMaxCols, rightMaxCols } = useMemo(() => {
    if (!result?.rows) return { leftMaxCols: 0, rightMaxCols: 0 };
    let leftMax = 0;
    let rightMax = 0;
    for (const row of result.rows) {
      if (row.left && row.left.text.length > leftMax) {
        leftMax = row.left.text.length;
      }
      if (row.right && row.right.text.length > rightMax) {
        rightMax = row.right.text.length;
      }
    }
    return { leftMaxCols: leftMax, rightMaxCols: rightMax };
  }, [result]);

  const diffHunkRanges = useMemo<[number, number][]>(() => {
    if (!result?.rows) return [];
    const ranges: [number, number][] = [];
    let start = -1;
    for (let i = 0; i < result.rows.length; i += 1) {
      const row = result.rows[i];
      const isDiff = row !== undefined && row.kind !== "equal";
      if (isDiff && start === -1) {
        start = i;
      } else if (!isDiff && start !== -1) {
        ranges.push([start, i - 1]);
        start = -1;
      }
    }
    if (start !== -1) ranges.push([start, result.rows.length - 1]);
    return ranges;
  }, [result]);

  const activeHunkRange =
    diffHunkRanges.length > 0
      ? (diffHunkRanges[activeHunkIndex] ?? null)
      : null;

  function jumpToHunk(direction: -1 | 1) {
    if (diffHunkRanges.length === 0) return;
    const nextIndex =
      (activeHunkIndex + direction + diffHunkRanges.length) %
      diffHunkRanges.length;
    setActiveHunkIndex(nextIndex);
    const range = diffHunkRanges[nextIndex];
    if (!range) return;
    const container = leftScrollRef.current ?? rightScrollRef.current;
    const viewportHeight = container?.clientHeight ?? 0;
    const top = Math.max(0, 4 + range[0] * 22 - Math.round(viewportHeight / 3));
    if (leftScrollRef.current) leftScrollRef.current.scrollTop = top;
    if (rightScrollRef.current) rightScrollRef.current.scrollTop = top;
  }

  const shortcutHandlersRef = useRef({
    compare: () => {},
    jump: (_direction: -1 | 1) => {},
    comparing: false,
    hasHunks: false,
  });

  useEffect(() => {
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (document.querySelector('[role="dialog"]')) return;

      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        if (!shortcutHandlersRef.current.comparing) {
          shortcutHandlersRef.current.compare();
        }
        return;
      }

      if (!shortcutHandlersRef.current.hasHunks) return;

      if (event.key === "F7" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        shortcutHandlersRef.current.jump(event.shiftKey ? -1 : 1);
        return;
      }

      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target =
        event.target instanceof HTMLElement ? event.target : null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      const key = event.key.toLowerCase();
      if (key === "n") {
        event.preventDefault();
        shortcutHandlersRef.current.jump(1);
      } else if (key === "p") {
        event.preventDefault();
        shortcutHandlersRef.current.jump(-1);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  function handleCompare() {
    return comparePair(original, modified);
  }

  shortcutHandlersRef.current = {
    compare: () => void handleCompare(),
    jump: jumpToHunk,
    comparing,
    hasHunks: diffHunkRanges.length > 0,
  };

  function handleSwapSides() {
    const nextOriginal = modified;
    const nextModified = original;
    setOriginal(nextOriginal);
    setModified(nextModified);
    if (result) {
      void comparePair(nextOriginal, nextModified);
    }
  }

  const hasContent = Boolean(original || modified || result);

  function handleClearAll() {
    setOriginal("");
    setModified("");
    setResult(null);
  }

  const actions = (
    <>
      {hasContent && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="gap-1.5 text-muted-foreground hover:text-foreground"
          onClick={handleClearAll}
        >
          <Eraser className="size-3.5" />
          Clear
        </Button>
      )}
      {(original || modified) && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="gap-1.5 text-muted-foreground hover:text-foreground"
          onClick={handleSwapSides}
          disabled={comparing}
        >
          <ArrowLeftRight className="size-3.5" />
          Swap
        </Button>
      )}
      {diffHunkRanges.length > 0 && (
        <div
          role="group"
          aria-label="Navigate changes"
          className="inline-flex h-8 items-center divide-x divide-border overflow-hidden rounded-lg border border-input bg-background shadow-2xs"
        >
          <span className="flex h-full items-center gap-1 px-2.5 text-xs text-muted-foreground select-none tabular-nums">
            <span className="font-medium text-foreground">
              {activeHunkIndex + 1}
            </span>
            <span className="opacity-50">/</span>
            <span>{diffHunkRanges.length}</span>
          </span>
          <HoverTooltip label="Previous change (P / Shift+F7)" side="bottom">
            <button
              type="button"
              onClick={() => jumpToHunk(-1)}
              aria-label="Previous change"
              className="flex h-full w-7 cursor-pointer items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:bg-muted focus-visible:outline-none"
            >
              <ChevronUp className="size-3.5" />
            </button>
          </HoverTooltip>
          <HoverTooltip label="Next change (N / F7)" side="bottom">
            <button
              type="button"
              onClick={() => jumpToHunk(1)}
              aria-label="Next change"
              className="flex h-full w-7 cursor-pointer items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:bg-muted focus-visible:outline-none"
            >
              <ChevronDown className="size-3.5" />
            </button>
          </HoverTooltip>
        </div>
      )}
      {result && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={() => setResult(null)}
        >
          <Pencil className="size-3.5" />
          Edit
        </Button>
      )}
      <JsonDiffFixtureBar
        onCompared={({ expectedText, actualText, fileName }) => {
          setOriginal(expectedText);
          setModified(actualText);
          setCollapsedSide(null);
          toast.info(`Loaded ${fileName}`);
          void comparePair(expectedText, actualText);
        }}
      />
      <Button
        type="button"
        size="sm"
        onClick={() => void handleCompare()}
        disabled={comparing}
        className="gap-1.5"
      >
        {comparing ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <GitCompare className="size-3.5" />
        )}
        {comparing ? "Comparing..." : "Compare"}
      </Button>
    </>
  );

  return (
    <div className="flex min-h-full flex-col lg:h-full">
      {headerActionsContainer ? (
        createPortal(actions, headerActionsContainer)
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-2 border-b border-border/60 px-5 py-2.5">
          {actions}
        </div>
      )}

      <div
        ref={splitContainerRef}
        style={{ "--split": `${splitPercent}%` }}
        className="flex min-h-0 flex-1 flex-col bg-background lg:flex-row lg:pb-2"
      >
        <JsonInputPanel
          side="left"
          label="Original"
          value={original}
          onChange={changeOriginal}
          collapsed={collapsedSide === "left"}
          onToggleCollapse={() =>
            setCollapsedSide((prev) => (prev === "left" ? null : "left"))
          }
          className={
            collapsedSide === "right"
              ? "lg:min-w-0 lg:flex-1"
              : "lg:w-[calc(var(--split)-3px)] lg:shrink-0"
          }
          diff={
            result
              ? {
                  side: "left",
                  rows: result.rows,
                  maxCols: leftMaxCols,
                  counts: result.counts,
                  activeHunkRange,
                  scrollRef: leftScrollRef,
                  onScroll: (event) => syncScroll(event, rightScrollRef),
                }
              : null
          }
        />
        {collapsedSide === null && (
          <>
            <div
              aria-hidden="true"
              className="h-1.5 shrink-0 border-y border-border/70 bg-muted/40 lg:hidden"
            />
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize Original and Modified panels"
              aria-valuemin={MIN_SPLIT_PERCENT}
              aria-valuemax={MAX_SPLIT_PERCENT}
              aria-valuenow={Math.round(splitPercent)}
              tabIndex={0}
              onPointerDown={handleDividerPointerDown}
              onDoubleClick={() => setSplitPercent(50)}
              onKeyDown={handleDividerKeyDown}
              className={cn(
                "hidden w-1.5 shrink-0 cursor-col-resize border-x border-border/70 bg-muted/40 transition-colors hover:bg-muted/80 focus-visible:bg-primary/20 focus-visible:outline-none lg:block",
                resizing && "bg-primary/20"
              )}
            />
          </>
        )}
        <JsonInputPanel
          side="right"
          label="Modified"
          value={modified}
          onChange={changeModified}
          collapsed={collapsedSide === "right"}
          onToggleCollapse={() =>
            setCollapsedSide((prev) => (prev === "right" ? null : "right"))
          }
          className="lg:min-w-0 lg:flex-1"
          diff={
            result
              ? {
                  side: "right",
                  rows: result.rows,
                  maxCols: rightMaxCols,
                  counts: result.counts,
                  activeHunkRange,
                  scrollRef: rightScrollRef,
                  onScroll: (event) => syncScroll(event, leftScrollRef),
                }
              : null
          }
        />
      </div>
    </div>
  );
}
