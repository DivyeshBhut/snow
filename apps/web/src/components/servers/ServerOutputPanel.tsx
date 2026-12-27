import { useEffect, useState, type RefObject } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  Eraser,
  History,
  PanelBottom,
  Terminal,
} from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { HoverTooltip } from "@/components/ui/tooltip";
import type { ServerId, ServerRunId } from "@/lib/ids";
import type { ServerRun } from "@/lib/serversApi";
import type { TerminalSegment } from "@/lib/terminalOutput";
import { cn } from "@/lib/utils";
import {
  formatRunTimestamp,
  getRunFooterPresentation,
  getRunStatusDotClass,
  type DisplayedRun,
  type RunState,
} from "./serverRunUtils";

function StatusDot({ status }: { status?: ServerRun["status"] }) {
  return (
    <span
      className={cn(
        "size-3.5 shrink-0 rounded-full border-2 bg-transparent",
        getRunStatusDotClass(status)
      )}
    />
  );
}

interface ServerOutputPanelProps {
  activeServerId: ServerId;
  displayedRun?: DisplayedRun;
  activeRun?: RunState;
  activeHistory: ServerRun[];
  selectedHistoryRun?: ServerRun;
  loadingRunId: ServerRunId | null;
  formattedOutput: string;
  terminalSegments: TerminalSegment[];
  collapsed: boolean;
  outputRef: RefObject<HTMLPreElement | null>;
  onOutputScroll: () => void;
  onSelectHistoryRun: (serverId: ServerId, item: ServerRun) => void;
  onClear: (serverId: ServerId) => void;
  onToggleCollapse: () => void;
}

export function ServerOutputPanel({
  activeServerId,
  displayedRun,
  activeRun,
  activeHistory,
  selectedHistoryRun,
  loadingRunId,
  formattedOutput,
  terminalSegments,
  collapsed,
  outputRef,
  onOutputScroll,
  onSelectHistoryRun,
  onClear,
  onToggleCollapse,
}: ServerOutputPanelProps) {
  const [showAllRuns, setShowAllRuns] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  useEffect(() => {
    setShowAllRuns(false);
    setClearConfirmOpen(false);
  }, [activeServerId]);

  return (
    <div
      className={cn(
        "flex flex-col bg-[#16181c] text-zinc-100",
        collapsed
          ? "shrink-0 border-t border-border/60"
          : "min-h-52 flex-1 lg:min-h-0"
      )}
    >
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-white/10 px-5 text-xs text-zinc-400">
        <span className="flex items-center gap-2">
          <Terminal className="size-3.5 shrink-0" />
          <span>Terminal Output</span>
          {activeHistory.length > 0 && activeRun?.status !== "running" && (
            <DropdownMenu
              onOpenChange={(open) => {
                if (!open) setShowAllRuns(false);
              }}
            >
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Run history"
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2 text-[11px] text-zinc-300 transition-colors hover:bg-white/10 hover:text-zinc-100 focus-visible:ring-1 focus-visible:ring-white/30 focus-visible:outline-none"
                >
                  <History className="size-3 text-zinc-400" />
                  <span>
                    {selectedHistoryRun?.id === activeHistory[0]?.id
                      ? "Latest"
                      : selectedHistoryRun
                        ? formatRunTimestamp(selectedHistoryRun.startedAt)
                        : "History"}
                  </span>
                  {activeHistory.length > 1 && (
                    <span className="rounded bg-white/10 px-1 text-[10px] text-zinc-400 tabular-nums">
                      {activeHistory.length}
                    </span>
                  )}
                  <ChevronDown className="size-3 text-zinc-400" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="w-64 border-white/15 bg-zinc-900 p-1 text-zinc-200"
              >
                {(showAllRuns ? activeHistory : activeHistory.slice(0, 3)).map(
                  (item, idx) => {
                    const isCurrent = selectedHistoryRun?.id === item.id;
                    const statusLabel =
                      item.status === "success"
                        ? "Completed"
                        : item.status === "stopped"
                          ? "Stopped"
                          : item.status === "running"
                            ? "Running"
                            : item.exitCode !== null
                              ? `Failed (${item.exitCode})`
                              : "Failed";
                    return (
                      <DropdownMenuItem
                        key={item.id}
                        onClick={() => onSelectHistoryRun(activeServerId, item)}
                        className={cn(
                          "flex cursor-pointer items-center justify-between gap-2 px-2.5 py-2 text-xs text-zinc-200 focus:bg-white/10 focus:text-white",
                          isCurrent && "bg-white/10 font-medium"
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <StatusDot status={item.status} />
                          <span className="truncate">{statusLabel}</span>
                          {idx === 0 && (
                            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                              Latest
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-zinc-400">
                          <span>{formatRunTimestamp(item.startedAt)}</span>
                          {isCurrent && (
                            <Check className="size-3.5 text-zinc-100" />
                          )}
                        </div>
                      </DropdownMenuItem>
                    );
                  }
                )}
                {!showAllRuns && activeHistory.length > 3 && (
                  <>
                    <DropdownMenuSeparator className="bg-white/10" />
                    <DropdownMenuItem
                      onSelect={(event) => {
                        event.preventDefault();
                        setShowAllRuns(true);
                      }}
                      className="cursor-pointer justify-center py-1.5 text-[11px] text-zinc-400 focus:bg-white/10 focus:text-zinc-200"
                    >
                      Show {activeHistory.length - 3} more
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </span>
        <div className="flex items-center gap-2">
          {displayedRun &&
            (() => {
              const presentation = getRunFooterPresentation(displayedRun);
              return (
                <span className={presentation.colorClass}>
                  {presentation.label}
                </span>
              );
            })()}
          {formattedOutput && !collapsed && (
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(formattedOutput);
                toast.success("Copied terminal output");
              }}
              className="inline-flex cursor-pointer items-center gap-1 text-zinc-400 hover:text-zinc-200"
            >
              <Copy className="size-3" />
              Copy
            </button>
          )}
          {displayedRun &&
            displayedRun.status !== "running" &&
            !collapsed && (
              <button
                type="button"
                onClick={() => setClearConfirmOpen(true)}
                className="inline-flex cursor-pointer items-center gap-1 text-zinc-400 hover:text-zinc-200"
              >
                <Eraser className="size-3" />
                Clear
              </button>
            )}
          <HoverTooltip
            label={collapsed ? "Expand Terminal Output" : "Collapse Terminal Output"}
            side="top"
          >
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-7 text-zinc-400 hover:bg-white/10 hover:text-zinc-100 dark:hover:bg-white/10"
              onClick={onToggleCollapse}
              aria-label={
                collapsed ? "Expand Terminal Output" : "Collapse Terminal Output"
              }
              aria-expanded={!collapsed}
            >
              <PanelBottom className="size-3.5" />
            </Button>
          </HoverTooltip>
        </div>
      </div>
      {!collapsed && (
        <pre
          ref={outputRef}
          onScroll={onOutputScroll}
          className="min-h-0 flex-1 overflow-auto px-5 py-3 font-mono text-[13px] leading-relaxed break-words whitespace-pre-wrap [font-variant-ligatures:none]"
        >
          {loadingRunId !== null &&
          loadingRunId === selectedHistoryRun?.id &&
          !activeRun
            ? "Loading output..."
            : displayedRun
              ? terminalSegments.length > 0
                ? terminalSegments.map((segment, index) =>
                    segment.className ? (
                      <span key={index} className={segment.className}>
                        {segment.text}
                      </span>
                    ) : (
                      segment.text
                    )
                  )
                : displayedRun.status === "running"
                  ? "Connecting..."
                  : "No output."
              : "Click Run to execute these commands and stream output here."}
        </pre>
      )}

      <AlertDialog
        open={clearConfirmOpen}
        onOpenChange={setClearConfirmOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear terminal history?</AlertDialogTitle>
            <AlertDialogDescription>
              All saved run history for this server will be permanently
              removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-rose-600 text-white hover:bg-rose-700"
              onClick={() => onClear(activeServerId)}
            >
              Clear
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
