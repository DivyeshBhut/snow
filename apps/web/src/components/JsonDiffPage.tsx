import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type UIEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  Eraser,
  GitCompare,
  Loader2,
  Pencil,
} from "lucide-react";
import { toast } from "sonner";
import { JsonDiffFixtureBar } from "@/components/JsonDiffFixtureBar";
import type { DiffSide } from "@/components/json-diff/DiffLine";
import { JsonInputPanel } from "@/components/json-diff/JsonInputPanel";
import { Button } from "@/components/ui/button";
import { HoverTooltip } from "@/components/ui/tooltip";
import {
  diffJson,
  diffJsonLines,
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
import type {
  DiffWorkerRequest,
  DiffWorkerResponse,
} from "@/workers/jsonDiffWorker";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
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

async function resolveInputText(raw: string): Promise<string> {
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
    return await response.text();
  }

  return value;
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

  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const leftScrollRef = useRef<HTMLDivElement>(null);
  const rightScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof Worker === "undefined") return;
    const worker = new Worker(
      new URL("../workers/jsonDiffWorker.ts", import.meta.url),
      { type: "module" }
    );
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<DiffWorkerResponse>) => {
      const msg = event.data;
      if (msg.id !== requestIdRef.current) return;
      if (!msg.ok) {
        if (msg.leftError) toast.error(`Original: ${msg.leftError}`);
        if (msg.rightError) toast.error(`Modified: ${msg.rightError}`);
        setResult(null);
        setComparing(false);
        return;
      }
      setResult({ counts: msg.counts, rows: msg.rows });
      setActiveHunkIndex(0);
      setComparing(false);
      if (msg.differenceCount === 0) {
        toast.success("No differences found");
      }
    };

    worker.onerror = () => {
      setComparing(false);
      toast.error("Failed to compare JSON in background worker");
    };

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    writeStoredValue("utility.jsonDiff.split", String(splitPercent));
  }, [splitPercent]);

  useEffect(() => {
    writeStoredValue("utility.jsonDiff.collapsed", collapsedSide);
  }, [collapsedSide]);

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
    requestIdRef.current += 1;
    setOriginal(value);
    setResult(null);
    setComparing(false);
  }

  function changeModified(value: string) {
    requestIdRef.current += 1;
    setModified(value);
    setResult(null);
    setComparing(false);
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
    const id = ++requestIdRef.current;
    setComparing(true);

    const [leftRes, rightRes] = await Promise.allSettled([
      resolveInputText(leftRaw),
      resolveInputText(rightRaw),
    ]);

    if (id !== requestIdRef.current) return;

    if (leftRes.status === "rejected") {
      toast.error(`Original: ${errorMessage(leftRes.reason)}`);
    }
    if (rightRes.status === "rejected") {
      toast.error(`Modified: ${errorMessage(rightRes.reason)}`);
    }

    if (leftRes.status === "rejected" || rightRes.status === "rejected") {
      setResult(null);
      setComparing(false);
      return;
    }

    const worker = workerRef.current;
    if (worker) {
      const payload: DiffWorkerRequest = {
        id,
        leftRaw: leftRes.value,
        rightRaw: rightRes.value,
      };
      worker.postMessage(payload);
      return;
    }

    // Fallback when Web Workers are unavailable
    try {
      const leftVal: unknown = JSON.parse(leftRes.value);
      const rightVal: unknown = JSON.parse(rightRes.value);
      const differences = diffJson(leftVal, rightVal);
      setResult({
        counts: countKinds(differences),
        rows: diffJsonLines(leftVal, rightVal),
      });
      setActiveHunkIndex(0);
      if (differences.length === 0) toast.success("No differences found");
    } catch (err) {
      toast.error(errorMessage(err));
      setResult(null);
    } finally {
      setComparing(false);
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

      if (
        event.key === "F7" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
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

  useEffect(() => {
    shortcutHandlersRef.current = {
      compare: () => void comparePair(original, modified),
      jump: jumpToHunk,
      comparing,
      hasHunks: diffHunkRanges.length > 0,
    };
  });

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
    requestIdRef.current += 1;
    setOriginal("");
    setModified("");
    setResult(null);
    setComparing(false);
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
                }
              : null
          }
          diffScrollRef={leftScrollRef}
          onDiffScroll={(event) => syncScroll(event, rightScrollRef)}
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
                }
              : null
          }
          diffScrollRef={rightScrollRef}
          onDiffScroll={(event) => syncScroll(event, leftScrollRef)}
        />
      </div>
    </div>
  );
}
