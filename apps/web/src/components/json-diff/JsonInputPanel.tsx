import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type RefObject,
  type UIEvent,
} from "react";
import {
  Braces,
  Copy,
  FileJson,
  PanelLeft,
  PanelRight,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  DiffLine,
  DiffSummary,
  type DiffSide,
} from "@/components/json-diff/DiffLine";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { HoverTooltip } from "@/components/ui/tooltip";
import {
  MAX_LINE_DIFF_LINES,
  type JsonDiffKind,
  type SideBySideRow,
} from "@/lib/jsonDiff";
import { cn } from "@/lib/utils";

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

export interface DiffView {
  side: DiffSide;
  rows: SideBySideRow[] | null;
  maxCols: number;
  counts: Record<JsonDiffKind, number>;
  activeHunkRange: [number, number] | null;
}

interface JsonInputPanelProps {
  side: DiffSide;
  label: string;
  value: string;
  onChange: (value: string) => void;
  diff: DiffView | null;
  diffScrollRef?: RefObject<HTMLDivElement | null>;
  onDiffScroll?: (event: UIEvent<HTMLDivElement>) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  className?: string;
}

export function JsonInputPanel({
  side,
  label,
  value,
  onChange,
  diff,
  diffScrollRef,
  onDiffScroll,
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
    const container = diffScrollRef?.current;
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
  }, [diffScrollRef, diff?.rows]);

  function handleDiffScroll(event: UIEvent<HTMLDivElement>) {
    onDiffScroll?.(event);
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
      toast.error(`${label}: Invalid JSON. Fix syntax before formatting.`);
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
          ref={diffScrollRef}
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
