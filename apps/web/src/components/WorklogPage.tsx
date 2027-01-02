import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Menu,
  Pencil,
  RefreshCw,
  Send,
  Settings,
} from "lucide-react";
import { toast } from "sonner";
import { JiraKeyPicker } from "@/components/JiraKeyPicker";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { WindowControls } from "@/components/WindowControls";
import { cn } from "@/lib/utils";
import {
  getJiraSettings,
  getWorklogMonthSummary,
  listWorklogsByDate,
  pushWorklogs,
  updateWorklog,
  type JiraSettings,
  type Worklog,
  type WorklogDaySummary,
} from "@/lib/worklogsApi";
import {
  buildMonthGrid,
  formatDayHeader,
  formatDuration,
  getWeekBounds,
  parseDurationToSeconds,
  parseIsoDate,
  todayIso,
  toYearMonth,
} from "@/lib/worklogUtils";

interface WorklogPageProps {
  onOpenMobileNav?: () => void;
  onOpenJiraSettings?: () => void;
}

const WEEKDAY_LABELS = ["S", "M", "T", "W", "T", "F", "S"] as const;
const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/;

function isEntryReady(entry: Worklog): boolean {
  return ISSUE_KEY_RE.test(entry.issueKey.trim().toUpperCase()) && entry.seconds >= 60;
}

function StatusRingCheck({
  isPushed,
  isFailed,
  disabled,
  checked,
  label,
  onClick,
}: {
  isPushed: boolean;
  isFailed: boolean;
  disabled: boolean;
  checked: boolean;
  label: string;
  onClick: () => void;
}) {
  if (isPushed) {
    return (
      <span
        aria-label="Pushed to Jira"
        className="flex size-[19px] items-center justify-center text-emerald-600/85 dark:text-emerald-400/85"
      >
        <CheckCircle2 className="size-[18px]" strokeWidth={1.9} />
      </span>
    );
  }
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={label}
      title={disabled ? "Add Jira key and time before pushing" : label}
      onClick={onClick}
      className={cn(
        "flex size-[19px] items-center justify-center rounded-full border-[1.6px] transition-all",
        disabled
          ? "cursor-not-allowed border-dashed border-muted-foreground/25"
          : checked
            ? isFailed
              ? "cursor-pointer border-destructive"
              : "cursor-pointer border-[#6b8fd4] dark:border-[#9eb7e5]"
            : "cursor-pointer border-dashed border-muted-foreground/45 hover:border-solid hover:border-[#6b8fd4] dark:hover:border-[#9eb7e5]"
      )}
    >
      {checked && !disabled && (
        <span
          className={cn(
            "size-2.5 rounded-full",
            isFailed ? "bg-destructive" : "bg-[#6b8fd4] dark:bg-[#9eb7e5]"
          )}
        />
      )}
    </button>
  );
}

export function WorklogPage({
  onOpenMobileNav,
  onOpenJiraSettings,
}: WorklogPageProps) {
  const today = useMemo(() => todayIso(), []);
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [viewMonth, setViewMonth] = useState<{ year: number; month: number }>(() => {
    const dt = parseIsoDate(today);
    return { year: dt.getFullYear(), month: dt.getMonth() };
  });
  const [entries, setEntries] = useState<Worklog[]>([]);
  const [summaries, setSummaries] = useState<Map<string, WorklogDaySummary>>(
    () => new Map()
  );
  const [jiraSettings, setJiraSettings] = useState<JiraSettings | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const [loadingDay, setLoadingDay] = useState(true);

  // Edit modal (fill Jira key / time / description before pushing)
  const [editingEntry, setEditingEntry] = useState<Worklog | null>(null);
  const [draftKey, setDraftKey] = useState("");
  const [draftTime, setDraftTime] = useState("");
  const [draftComment, setDraftComment] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [savingForm, setSavingForm] = useState(false);

  // Push review modal
  const [reviewOpen, setReviewOpen] = useState(false);
  const [pushing, setPushing] = useState(false);

  const monthRows = useMemo(
    () => buildMonthGrid(viewMonth.year, viewMonth.month),
    [viewMonth.year, viewMonth.month]
  );

  const monthLabel = useMemo(() => {
    return new Date(viewMonth.year, viewMonth.month, 1).toLocaleDateString(
      undefined,
      { month: "long", year: "numeric" }
    );
  }, [viewMonth.year, viewMonth.month]);

  const weekBounds = useMemo(() => getWeekBounds(selectedDate), [selectedDate]);

  const fetchSummariesForMonths = useCallback(async (months: string[]) => {
    const unique = [...new Set(months)];
    try {
      const results = await Promise.all(
        unique.map((m) => getWorklogMonthSummary(m))
      );
      setSummaries((prev) => {
        const next = new Map(prev);
        for (const m of unique) {
          for (const key of next.keys()) {
            if (key.startsWith(`${m}-`)) next.delete(key);
          }
        }
        for (const list of results) {
          for (const item of list) {
            next.set(item.workDate, item);
          }
        }
        return next;
      });
    } catch {
      // Non-fatal: day list still loads
    }
  }, []);

  const loadDay = useCallback(async (iso: string, autoSelectReady = true) => {
    setLoadingDay(true);
    try {
      const list = await listWorklogsByDate(iso);
      setEntries(list);
      if (autoSelectReady) {
        setSelectedIds(
          new Set(
            list
              .filter((e) => e.status !== "pushed" && isEntryReady(e))
              .map((e) => e.id)
          )
        );
      } else {
        setSelectedIds((prev) => {
          const valid = new Set(
            list
              .filter((e) => e.status !== "pushed" && isEntryReady(e))
              .map((e) => e.id)
          );
          const next = new Set<number>();
          for (const id of prev) {
            if (valid.has(id)) next.add(id);
          }
          return next;
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load worklogs");
    } finally {
      setLoadingDay(false);
    }
  }, []);

  useEffect(() => {
    void loadDay(selectedDate, true);
  }, [selectedDate, loadDay]);

  useEffect(() => {
    const currentMonth = `${viewMonth.year}-${String(viewMonth.month + 1).padStart(2, "0")}`;
    void fetchSummariesForMonths([currentMonth, ...weekBounds.months]);
  }, [viewMonth.year, viewMonth.month, weekBounds.months, fetchSummariesForMonths]);

  useEffect(() => {
    let active = true;
    getJiraSettings()
      .then((s) => {
        if (active) setJiraSettings(s);
      })
      .catch(() => {
        // Ignore until user pushes
      });
    return () => {
      active = false;
    };
  }, []);

  const dayMeta = useMemo(
    () => formatDayHeader(selectedDate, today),
    [selectedDate, today]
  );

  const dayTotalSec = useMemo(
    () => entries.reduce((sum, e) => sum + e.seconds, 0),
    [entries]
  );

  const weekTotalSec = useMemo(() => {
    let sum = 0;
    for (const [iso, info] of summaries.entries()) {
      if (iso >= weekBounds.from && iso <= weekBounds.to) {
        sum += info.totalSeconds;
      }
    }
    return sum;
  }, [summaries, weekBounds.from, weekBounds.to]);

  const selectedTargets = useMemo(
    () =>
      entries.filter(
        (e) => e.status !== "pushed" && isEntryReady(e) && selectedIds.has(e.id)
      ),
    [entries, selectedIds]
  );

  const selectedTotalSec = useMemo(
    () => selectedTargets.reduce((sum, e) => sum + e.seconds, 0),
    [selectedTargets]
  );

  const jiraConfigured = Boolean(
    jiraSettings?.baseUrl && jiraSettings?.email && jiraSettings?.hasToken
  );

  function refreshActiveMonths(extraDate?: string) {
    const currentMonth = `${viewMonth.year}-${String(viewMonth.month + 1).padStart(2, "0")}`;
    const months = [currentMonth, ...weekBounds.months];
    if (extraDate) months.push(extraDate.slice(0, 7));
    void fetchSummariesForMonths(months);
  }

  function shiftMonth(delta: number) {
    setViewMonth((prev) => {
      const dt = new Date(prev.year, prev.month + delta, 1);
      return { year: dt.getFullYear(), month: dt.getMonth() };
    });
  }

  function selectDate(iso: string) {
    setSelectedDate(iso);
    const dt = parseIsoDate(iso);
    setViewMonth({ year: dt.getFullYear(), month: dt.getMonth() });
  }

  function openEditModal(entry: Worklog) {
    setEditingEntry(entry);
    setDraftKey(entry.issueKey);
    setDraftTime(entry.seconds > 0 ? formatDuration(entry.seconds) : "");
    setDraftComment(entry.comment);
    setFormError(null);
  }

  async function handleSubmitEdit(event: FormEvent) {
    event.preventDefault();
    if (!editingEntry || savingForm) return;
    const issueKey = draftKey.trim().toUpperCase();
    if (issueKey && !ISSUE_KEY_RE.test(issueKey)) {
      setFormError("Enter a valid Jira key like SNOW-142.");
      return;
    }
    const trimmedTime = draftTime.trim();
    const seconds = trimmedTime ? parseDurationToSeconds(trimmedTime) : 0;
    if (trimmedTime && seconds === null) {
      setFormError("Enter a duration like 1h 30m, 45m, or 1.5h.");
      return;
    }

    setFormError(null);
    setSavingForm(true);
    try {
      const updated = await updateWorklog(editingEntry.id, {
        issueKey,
        seconds: seconds ?? 0,
        comment: draftComment.trim(),
      });
      if (updated.workDate === selectedDate) {
        setEntries((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
        if (isEntryReady(updated)) {
          setSelectedIds((prev) => new Set([...prev, updated.id]));
        } else {
          setSelectedIds((prev) => {
            const next = new Set(prev);
            next.delete(updated.id);
            return next;
          });
        }
      } else {
        setEntries((prev) => prev.filter((item) => item.id !== updated.id));
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(updated.id);
          return next;
        });
      }
      refreshActiveMonths(updated.workDate);
      setEditingEntry(null);
      toast.success("Worklog updated");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to update worklog");
    } finally {
      setSavingForm(false);
    }
  }

  function toggleSelect(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleConfirmPush() {
    if (selectedTargets.length === 0 || pushing) return;
    setPushing(true);
    const ids = selectedTargets.map((t) => t.id);
    setEntries((prev) =>
      prev.map((item) =>
        ids.includes(item.id)
          ? { ...item, status: "pushing", error: null }
          : item
      )
    );
    try {
      const outcome = await pushWorklogs(ids);
      const pushedCount = outcome.results.filter((r) => r.status === "pushed").length;
      const failedCount = outcome.results.filter((r) => r.status === "failed").length;

      await loadDay(selectedDate, false);
      refreshActiveMonths(selectedDate);
      setReviewOpen(false);

      if (outcome.stoppedEarly) {
        toast.error(outcome.authError || "Push stopped due to Jira authentication error.");
      } else if (failedCount > 0 && pushedCount > 0) {
        toast.warning(`Pushed ${pushedCount}, ${failedCount} failed.`);
      } else if (failedCount > 0) {
        toast.error(`Failed to push ${failedCount} worklog${failedCount === 1 ? "" : "s"}.`);
      } else {
        toast.success(`Pushed ${pushedCount} worklog${pushedCount === 1 ? "" : "s"} to Jira.`);
      }
    } catch (err) {
      await loadDay(selectedDate, false);
      toast.error(err instanceof Error ? err.message : "Failed to push worklogs");
    } finally {
      setPushing(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden">
      {/* C1 — Soft Square Heatmap Sidebar */}
      <aside className="hidden w-[272px] shrink-0 flex-col border-r border-border/40 bg-muted/15 px-4 py-6 sm:flex">
        <div className="mb-4 flex items-center justify-between px-1">
          <span className="text-[14px] font-semibold tracking-tight text-foreground">
            {monthLabel}
          </span>
          <div className="flex items-center gap-0.5">
            {(selectedDate !== today ||
              toYearMonth(new Date(viewMonth.year, viewMonth.month, 1)) !==
                today.slice(0, 7)) && (
              <button
                type="button"
                onClick={() => selectDate(today)}
                className="mr-1 cursor-pointer rounded-md px-1.5 py-0.5 text-[10.5px] font-medium text-[#4f72b5] hover:bg-[#6b8fd4]/10 dark:text-[#9eb7e5]"
              >
                Today
              </button>
            )}
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => shiftMonth(-1)}
              className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-foreground/65 transition-colors hover:bg-foreground/[0.08] hover:text-foreground"
            >
              <ChevronLeft className="size-4 stroke-[2]" />
            </button>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => shiftMonth(1)}
              className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-foreground/65 transition-colors hover:bg-foreground/[0.08] hover:text-foreground"
            >
              <ChevronRight className="size-4 stroke-[2]" />
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAY_LABELS.map((lbl, idx) => (
              <span
                key={idx}
                className="py-1 font-sans text-[10.5px] font-medium text-muted-foreground/65"
              >
                {lbl}
              </span>
            ))}
          </div>
          {monthRows.map((week, rIdx) => (
            <div key={rIdx} className="grid grid-cols-7 gap-1">
              {week.map((cell) => {
                const info = summaries.get(cell.iso);
                const active = cell.iso === selectedDate;
                const isToday = cell.iso === today;
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    title={
                      info
                        ? `${cell.iso} · ${info.totalSeconds > 0 ? formatDuration(info.totalSeconds) : `${info.count} task${info.count === 1 ? "" : "s"}`}`
                        : cell.iso
                    }
                    onClick={() => selectDate(cell.iso)}
                    className={cn(
                      "mx-auto flex size-[30px] cursor-pointer items-center justify-center rounded-[8px] font-sans text-[12px] transition-colors tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-[#6b8fd4]/40",
                      active
                        ? "bg-[#6b8fd4] font-semibold text-white shadow-2xs dark:bg-[#9eb7e5] dark:text-[#14171d]"
                        : info?.hasFailed
                          ? "bg-destructive/12 font-medium text-destructive hover:bg-destructive/20"
                          : info?.hasDraft
                            ? "bg-[#6b8fd4]/14 font-medium text-[#4f72b5] hover:bg-[#6b8fd4]/22 dark:bg-[#9eb7e5]/14 dark:text-[#9eb7e5]"
                            : info
                              ? "bg-emerald-500/12 font-medium text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400"
                              : isToday
                                ? "font-semibold text-foreground ring-1 ring-border"
                                : cell.outside
                                  ? "text-muted-foreground/45 hover:bg-foreground/[0.05]"
                                  : "text-foreground/80 hover:bg-foreground/[0.05]"
                    )}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="mt-5 space-y-1.5 border-t border-border/40 px-1 pt-4 font-sans text-[12px] tabular-nums">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">{dayMeta.shortLabel}</span>
            <span>
              <span className="font-medium text-foreground">
                {formatDuration(dayTotalSec)}
              </span>
              <span className="text-muted-foreground/70"> / 8h</span>
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Week</span>
            <span>
              <span className="font-medium text-foreground">
                {formatDuration(weekTotalSec)}
              </span>
              <span className="text-muted-foreground/70"> / 40h</span>
            </span>
          </div>
        </div>
      </aside>

      {/* Task-style open borderless canvas */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="app-drag flex h-11 shrink-0 items-center justify-between px-4">
          <div className="app-no-drag flex items-center gap-2 sm:hidden">
            {onOpenMobileNav && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onOpenMobileNav}
                aria-label="Open navigation"
                className="size-8"
              >
                <Menu className="size-4" />
              </Button>
            )}
          </div>
          <div className="hidden sm:block" />
          <div className="app-no-drag">
            <WindowControls />
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-8 py-6 pb-20 sm:px-14">
          <div className="mx-auto max-w-[660px]">
            <div className="mb-8 flex items-end justify-between gap-4">
              <div className="flex items-end gap-4">
                <span className="font-sans text-[48px] leading-none font-semibold tracking-[-0.03em] text-[#6b8fd4] tabular-nums dark:text-[#9eb7e5]">
                  {dayMeta.day}
                </span>
                <div className="pb-1">
                  <h1 className="text-[20px] leading-tight font-semibold tracking-tight text-foreground">
                    {dayMeta.title}
                  </h1>
                  <p className="text-[13px] text-muted-foreground">
                    {dayMeta.full}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={selectedTargets.length === 0 || pushing}
                onClick={() => setReviewOpen(true)}
                className="mb-1 inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-[#6b8fd4] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#5a7fc4] disabled:opacity-40 dark:bg-[#9eb7e5] dark:text-[#14171d] dark:hover:bg-[#b1c6ec]"
              >
                <Send className="size-3.5" />
                Push
              </button>
            </div>

            {loadingDay ? (
              <div className="py-12 text-xs text-muted-foreground">Loading...</div>
            ) : entries.length === 0 ? (
              <div className="flex flex-col items-start gap-1.5 py-10">
                <p className="text-sm text-muted-foreground">
                  No completed tasks for {dayMeta.shortLabel.toLowerCase()}.
                </p>
                <p className="text-xs text-muted-foreground/75">
                  Complete a task in the Task tab and it will appear here ready to push.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border/35">
                {entries.map((entry) => {
                  const isPushed = entry.status === "pushed";
                  const ready = isEntryReady(entry);
                  const checked = !isPushed && ready && selectedIds.has(entry.id);
                  return (
                    <div
                      key={entry.id}
                      className="group -mx-3 flex items-start gap-3.5 rounded-xl px-3 py-3.5 transition-colors hover:bg-foreground/[0.028] dark:hover:bg-white/[0.03]"
                    >
                      <div className="flex h-[22px] shrink-0 items-center">
                        <StatusRingCheck
                          isPushed={isPushed}
                          isFailed={entry.status === "failed"}
                          disabled={!isPushed && !ready}
                          checked={checked}
                          label={`Select ${entry.issueKey || entry.taskTitle}`}
                          onClick={() => toggleSelect(entry.id)}
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div
                          className={cn(
                            "text-[15px] leading-[22px] tracking-[-0.005em]",
                            isPushed
                              ? "text-muted-foreground/65"
                              : "text-foreground/95"
                          )}
                        >
                          {entry.comment || entry.taskTitle}
                        </div>
                        {entry.status === "pushing" && (
                          <div className="mt-1.5 inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#4f72b5] dark:text-[#9eb7e5]">
                            <RefreshCw className="size-3 animate-spin" />
                            Pushing to Jira…
                          </div>
                        )}
                        {entry.error && (
                          <p className="mt-1.5 flex items-center gap-1.5 text-[12px] leading-snug text-destructive">
                            <AlertCircle className="size-3.5 shrink-0" />
                            <span>{entry.error}</span>
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {entry.issueKey ? (
                          <span
                            className={cn(
                              "inline-flex h-[26px] items-center rounded-md bg-foreground/[0.035] px-2 font-sans text-[11.5px] font-semibold uppercase tracking-tight tabular-nums dark:bg-white/[0.045]",
                              isPushed
                                ? "text-muted-foreground/65"
                                : "text-[#4f72b5] dark:text-[#9eb7e5]"
                            )}
                          >
                            {entry.issueKey}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openEditModal(entry)}
                            className="inline-flex h-[26px] cursor-pointer items-center rounded-md border border-dashed border-border/80 px-2 text-[11.5px] font-medium text-muted-foreground/80 transition-colors hover:border-[#6b8fd4]/60 hover:text-[#4f72b5] dark:hover:border-[#9eb7e5]/60 dark:hover:text-[#9eb7e5]"
                          >
                            Add key
                          </button>
                        )}

                        {entry.seconds > 0 ? (
                          <span
                            className={cn(
                              "inline-flex h-[26px] items-center rounded-md bg-foreground/[0.035] px-2 font-sans text-[11.5px] font-semibold tabular-nums dark:bg-white/[0.045]",
                              isPushed
                                ? "text-muted-foreground/65"
                                : "text-foreground/90"
                            )}
                          >
                            {formatDuration(entry.seconds)}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openEditModal(entry)}
                            className="inline-flex h-[26px] cursor-pointer items-center rounded-md border border-dashed border-border/80 px-2 text-[11.5px] font-medium text-muted-foreground/80 transition-colors hover:border-[#6b8fd4]/60 hover:text-[#4f72b5] dark:hover:border-[#9eb7e5]/60 dark:hover:text-[#9eb7e5]"
                          >
                            Add time
                          </button>
                        )}

                        <span className="flex size-7 shrink-0 items-center justify-center">
                          {!isPushed && (
                            <button
                              type="button"
                              aria-label={`Edit ${entry.issueKey || entry.taskTitle}`}
                              onClick={() => openEditModal(entry)}
                              className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-muted-foreground/65 opacity-0 transition-all group-hover:opacity-100 hover:bg-foreground/[0.07] hover:text-foreground focus-visible:opacity-100"
                            >
                              <Pencil className="size-[14px] stroke-[1.8]" />
                            </button>
                          )}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Edit Worklog Details Modal */}
      <Dialog
        open={editingEntry !== null}
        onOpenChange={(open) => {
          if (!open) setEditingEntry(null);
        }}
      >
        <DialogContent className="max-w-md gap-4 p-5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">
              Edit worklog details
            </DialogTitle>
            <DialogDescription className="text-xs">
              {editingEntry?.taskTitle}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitEdit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="block font-medium text-muted-foreground">
                <span className="mb-1 block">Issue key</span>
                <JiraKeyPicker
                  value={draftKey}
                  variant="input"
                  placeholder="SNOW-142"
                  onChange={setDraftKey}
                />
              </div>
              <label className="block font-medium text-muted-foreground">
                Time
                <Input
                  value={draftTime}
                  onChange={(e) => setDraftTime(e.target.value)}
                  placeholder="1h 30m"
                  className="mt-1 h-9 font-sans text-sm tabular-nums"
                />
              </label>
            </div>
            <label className="block text-xs font-medium text-muted-foreground">
              Description
              <textarea
                rows={2}
                value={draftComment}
                onChange={(e) => setDraftComment(e.target.value)}
                placeholder="Sent as Jira worklog comment"
                className="mt-1 block w-full resize-none rounded-lg border border-input bg-background p-2.5 text-sm text-foreground outline-none focus:border-[#6b8fd4]"
              />
            </label>
            {formError && (
              <p className="flex items-center gap-1.5 text-xs text-destructive">
                <AlertCircle className="size-3.5 shrink-0" />
                {formError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditingEntry(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={savingForm}
                className="bg-[#6b8fd4] text-white hover:bg-[#5a7fc4] dark:bg-[#9eb7e5] dark:text-[#14171d] dark:hover:bg-[#b1c6ec]"
              >
                Save changes
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Minimal Push Confirmation Modal */}
      <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
        <DialogContent className="max-w-sm gap-4 p-5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold text-foreground">
              Push {selectedTargets.length} worklog
              {selectedTargets.length === 1 ? "" : "s"} to Jira?
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Total:{" "}
              <span className="font-sans font-semibold text-foreground tabular-nums">
                {formatDuration(selectedTotalSec)}
              </span>
            </DialogDescription>
          </DialogHeader>

          {!jiraConfigured && (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
              <span>Jira isn’t configured yet.</span>
              {onOpenJiraSettings && (
                <button
                  type="button"
                  onClick={() => {
                    setReviewOpen(false);
                    onOpenJiraSettings();
                  }}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 font-medium underline underline-offset-2"
                >
                  <Settings className="size-3" />
                  Settings
                </button>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setReviewOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={pushing || !jiraConfigured}
              onClick={() => void handleConfirmPush()}
              className="gap-1.5 bg-[#6b8fd4] text-white hover:bg-[#5a7fc4] dark:bg-[#9eb7e5] dark:text-[#14171d] dark:hover:bg-[#b1c6ec]"
            >
              {pushing ? (
                <RefreshCw className="size-3.5 animate-spin" />
              ) : (
                <Check className="size-3.5" />
              )}
              {pushing ? "Pushing…" : "Push"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
