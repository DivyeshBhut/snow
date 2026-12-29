import { useMemo, useState } from "react";
import {
  Copy,
  FileCode2,
  FileSpreadsheet,
  Printer,
  RotateCcw,
  Snowflake,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  buildReportCsv,
  buildReportData,
  formatMonthLabel,
  formatReportText,
  formatShortDate,
  getAvailableReportMonths,
  groupCompletedByDate,
} from "@/lib/taskReports";
import type { Task } from "@/lib/tasksApi";
import { cn } from "@/lib/utils";

interface TaskReportsViewProps {
  tasks: Task[];
  todayIso: string;
}

async function copyText(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`Copied ${label}`);
  } catch {
    toast.error("Could not access clipboard");
  }
}

function downloadCsvFile(filename: string, csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
  toast.success(`Exported ${filename}`);
}

export function TaskReportsView({ tasks, todayIso }: TaskReportsViewProps) {
  const [selectedPeriod, setSelectedPeriod] = useState<string>(() =>
    todayIso.slice(0, 7)
  );
  const [excludedKeys, setExcludedKeys] = useState<Set<string>>(
    () => new Set()
  );
  const [includeNotes, setIncludeNotes] = useState(false);
  const [introText, setIntroText] = useState("");

  const monthKeys = useMemo(
    () => getAvailableReportMonths(tasks, todayIso),
    [tasks, todayIso]
  );

  const report = useMemo(
    () => buildReportData(tasks, selectedPeriod, todayIso),
    [tasks, selectedPeriod, todayIso]
  );

  const includedTasks = useMemo(
    () => report.tasks.filter((t) => !excludedKeys.has(t.key)),
    [report.tasks, excludedKeys]
  );
  const includedOngoing = useMemo(
    () => report.ongoing.filter((o) => !excludedKeys.has(o.key)),
    [report.ongoing, excludedKeys]
  );
  const includedStepCount = includedOngoing.reduce(
    (sum, o) => sum + o.stepsInPeriod.length,
    0
  );

  const printCompletedGroups = useMemo(
    () => groupCompletedByDate(includedTasks),
    [includedTasks]
  );

  const currentYear = todayIso.slice(0, 4);
  const periodOptions = [
    { id: "week", label: "This Week" },
    ...monthKeys.slice(0, 4).map((mk) => ({
      id: mk,
      label: formatMonthLabel(mk).replace(/ \d{4}$/, (yearPart) =>
        mk.slice(0, 4) === currentYear ? "" : yearPart
      ),
    })),
  ];

  function toggleExclude(key: string) {
    setExcludedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function handleCopyPlain() {
    const text = formatReportText(
      report,
      excludedKeys,
      "plain",
      includeNotes,
      introText
    );
    void copyText(text, "summary");
  }

  function handleCopyMarkdown() {
    const text = formatReportText(
      report,
      excludedKeys,
      "markdown",
      includeNotes,
      introText
    );
    void copyText(text, "Markdown");
  }

  function handleExportCsv() {
    const slug = selectedPeriod === "week" ? "this-week" : selectedPeriod;
    downloadCsvFile(
      `snow-report-${slug}.csv`,
      buildReportCsv(report, excludedKeys, includeNotes)
    );
  }

  const actions = [
    { label: "Copy summary", icon: Copy, onClick: handleCopyPlain },
    { label: "Copy as Markdown", icon: FileCode2, onClick: handleCopyMarkdown },
    { label: "Export CSV", icon: FileSpreadsheet, onClick: handleExportCsv },
    { label: "Print / Save PDF", icon: Printer, onClick: () => window.print() },
  ] as const;

  const generatedLabel = `${formatShortDate(todayIso)}, ${currentYear}`;
  const reportKindLabel =
    selectedPeriod === "week"
      ? "Weekly progress report"
      : "Monthly progress report";

  return (
    <div className="report-print-root mx-auto max-w-[660px] pb-16">
      {/* ─── Print-only layout (approved A2 design) ─── */}
      <div className="hidden text-[#111317] print:block">
        <header className="border-t-[3px] border-[#6b8fd4] bg-[#111317] px-[16mm] pt-10 pb-8 text-white">
          <div className="flex items-center justify-between gap-8">
            <div>
              <h1 className="font-sans text-[34px] leading-none font-semibold tracking-[-0.03em] text-white">
                {report.periodLabel}
              </h1>
              <div className="mt-2.5 font-sans text-[12px] text-white/55 tabular-nums">
                {reportKindLabel} · Generated {generatedLabel}
              </div>
            </div>
            <Snowflake className="size-10 shrink-0 stroke-[1.75] text-[#9eb7e5]" />
          </div>
        </header>

        <div className="px-[16mm] py-[10mm]">
          {introText.trim() && (
            <p className="mb-8 max-w-[92%] font-sans text-[12.5px] leading-[1.65] text-[#3a404c]">
              {introText.trim()}
            </p>
          )}

          {includedTasks.length === 0 && includedOngoing.length === 0 ? (
            <p className="py-10 font-sans text-[13px] text-[#6b7280]">
              No completed tasks or dated steps selected for this period.
            </p>
          ) : (
            <>
              {printCompletedGroups.length > 0 && (
                <section>
                  <div className="mb-2 flex items-baseline justify-between border-b border-[#e2e8f0] pb-2">
                    <h2 className="flex items-center gap-2 font-sans text-[12.5px] font-semibold tracking-[-0.01em] text-[#111317]">
                      <span className="inline-block h-[2px] w-3 rounded-full bg-[#6b8fd4]" />
                      Completed Tasks
                    </h2>
                    <span className="font-sans text-[11px] font-medium text-[#6b7280] tabular-nums">
                      {includedTasks.length}{" "}
                      {includedTasks.length === 1 ? "entry" : "entries"}
                    </span>
                  </div>

                  <div className="divide-y divide-[#eef2f6]">
                    {printCompletedGroups.map((group) => (
                      <div
                        key={group.date}
                        className="grid break-inside-avoid grid-cols-[68px_minmax(0,1fr)] items-baseline gap-4 py-3"
                      >
                        <span className="font-sans text-[11px] font-medium text-[#6b7280] tabular-nums">
                          {formatShortDate(group.date)}
                        </span>
                        <div className="space-y-2">
                          {group.items.map((t) => (
                            <div key={t.key}>
                              <div className="font-sans text-[13px] font-medium text-[#111317]">
                                {t.title}
                              </div>
                              {includeNotes && t.notes && (
                                <div className="mt-0.5 font-sans text-[11.5px] leading-relaxed text-[#6b7280]">
                                  {t.notes}
                                </div>
                              )}
                              {t.stepsDone.length > 0 && (
                                <ul className="mt-1 space-y-0.5 border-l border-[#d8dee8] pl-3 font-sans text-[11.5px] text-[#4b5563]">
                                  {t.stepsDone.map((s) => (
                                    <li key={s}>{s}</li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {includedOngoing.length > 0 && (
                <section className={includedTasks.length > 0 ? "mt-10" : ""}>
                  <div className="mb-3 flex items-baseline justify-between border-b border-[#e2e8f0] pb-2">
                    <h2 className="flex items-center gap-2 font-sans text-[12.5px] font-semibold tracking-[-0.01em] text-[#111317]">
                      <span className="inline-block h-[2px] w-3 rounded-full bg-[#6b8fd4]" />
                      Ongoing Work
                    </h2>
                    <span className="font-sans text-[11px] font-medium text-[#6b7280] tabular-nums">
                      {includedStepCount}{" "}
                      {includedStepCount === 1 ? "step" : "steps"} logged
                    </span>
                  </div>

                  <div className="divide-y divide-[#eef2f6]">
                    {includedOngoing.map((o) => {
                      const pct =
                        o.totalSteps > 0
                          ? Math.round((o.doneTotal / o.totalSteps) * 100)
                          : 0;
                      return (
                        <div key={o.key} className="break-inside-avoid py-3.5">
                          <div className="grid grid-cols-[68px_minmax(0,1fr)_auto] items-center gap-4">
                            <span className="font-sans text-[11px] font-semibold text-[#6b8fd4] tabular-nums">
                              {o.doneTotal} of {o.totalSteps}
                            </span>
                            <span className="font-sans text-[13px] font-semibold text-[#111317]">
                              {o.title}
                            </span>
                            <div className="flex items-center gap-2.5">
                              <span className="h-[3px] w-20 overflow-hidden rounded-full bg-[#e5e9f0]">
                                <span
                                  className="block h-full rounded-full bg-[#6b8fd4]"
                                  style={{ width: `${pct}%` }}
                                />
                              </span>
                              <span className="w-8 text-right font-sans text-[11px] font-medium text-[#6b7280] tabular-nums">
                                {pct}%
                              </span>
                            </div>
                          </div>
                          <div className="mt-2 space-y-1.5">
                            {o.stepsInPeriod.map((s) => (
                              <div
                                key={s.id}
                                className="grid grid-cols-[68px_minmax(0,1fr)] items-baseline gap-4 font-sans text-[12px]"
                              >
                                <span className="font-sans text-[10.5px] font-medium text-[#98a0ad] tabular-nums">
                                  {formatShortDate(s.date)}
                                </span>
                                <span className="border-l border-[#d8dee8] pl-3 text-[#4b5563]">
                                  {s.title}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>

      {/* ─── On-screen layout (A1 Clean Sheet) ─── */}
      <div className="print:hidden">
        <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-[28px] font-semibold tracking-tight text-foreground">
              Reports
            </h1>
            <p className="mt-1 font-sans text-[13px] text-muted-foreground tabular-nums">
              {includedTasks.length} completed
              {includedStepCount > 0 && ` · ${includedStepCount} ongoing steps`}
              {excludedKeys.size > 0 && ` · ${excludedKeys.size} hidden`}
            </p>
          </div>

          <div className="flex items-center gap-1 pt-1">
            {actions.map((action) => {
              const Icon = action.icon;
              return (
                <Tooltip key={action.label}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={action.onClick}
                      aria-label={action.label}
                      className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <Icon className="size-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{action.label}</TooltipContent>
                </Tooltip>
              );
            })}
          </div>
        </div>

        <div className="mb-7 flex flex-wrap items-center justify-between gap-4 border-b border-border/50">
          <div className="flex flex-wrap items-center gap-5">
            {periodOptions.map((opt) => {
              const active = selectedPeriod === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedPeriod(opt.id)}
                  className={cn(
                    "relative -mb-px cursor-pointer pb-2.5 text-[13.5px] transition-colors",
                    active
                      ? "font-medium text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#6b8fd4] dark:after:bg-[#9eb7e5]"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3 pb-2 text-[12px]">
            {excludedKeys.size > 0 && (
              <button
                type="button"
                onClick={() => setExcludedKeys(new Set())}
                className="cursor-pointer text-[#6b8fd4] hover:underline dark:text-[#9eb7e5]"
              >
                Restore {excludedKeys.size}
              </button>
            )}
            <label className="flex cursor-pointer items-center gap-2 text-muted-foreground select-none hover:text-foreground">
              <span className="text-[12px]">Notes</span>
              <button
                type="button"
                role="switch"
                aria-label="Include notes"
                aria-checked={includeNotes}
                onClick={() => setIncludeNotes((prev) => !prev)}
                className={cn(
                  "relative inline-flex h-[18px] w-8 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors focus-visible:ring-2 focus-visible:ring-[#6b8fd4]/50 focus-visible:outline-none",
                  includeNotes
                    ? "bg-[#6b8fd4] dark:bg-[#9eb7e5]"
                    : "bg-muted-foreground/30"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none block size-3.5 rounded-full bg-white shadow-xs transition-transform dark:bg-[#14171d]",
                    includeNotes ? "translate-x-[14px]" : "translate-x-0.5"
                  )}
                />
              </button>
            </label>
          </div>
        </div>

        <input
          value={introText}
          onChange={(e) => setIntroText(e.target.value)}
          placeholder="Optional note before the list (e.g. Here's my summary for this month)…"
          className="mb-8 w-full bg-transparent text-[14px] text-foreground/90 outline-none placeholder:text-muted-foreground/40"
        />

        <div className="space-y-8">
          {report.tasks.length === 0 && report.ongoing.length === 0 ? (
            <p className="py-10 text-sm text-muted-foreground">
              No completed tasks or dated steps in this period.
            </p>
          ) : (
            <>
              {report.tasks.length > 0 && (
                <section>
                  <h2 className="mb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Completed
                  </h2>
                  <div>
                    {report.tasks.map((t) => {
                      const excluded = excludedKeys.has(t.key);
                      return (
                        <div
                          key={t.key}
                          className="group -mx-3 flex items-start justify-between gap-4 rounded-lg border-b border-border/35 px-3 py-3 transition-colors hover:bg-foreground/[0.025]"
                        >
                          <div className="min-w-0 flex-1">
                            <div
                              className={cn(
                                "text-[15px] leading-snug transition-colors",
                                excluded
                                  ? "text-muted-foreground/40 line-through"
                                  : "text-foreground/95"
                              )}
                            >
                              {t.title}
                            </div>
                            {includeNotes && t.notes && !excluded && (
                              <p className="mt-1 line-clamp-2 text-[12.5px] text-muted-foreground">
                                {t.notes}
                              </p>
                            )}
                            {t.stepsDone.length > 0 && !excluded && (
                              <ul className="mt-1.5 space-y-0.5 border-l border-border/60 pl-3 text-[13px] text-muted-foreground">
                                {t.stepsDone.map((s) => (
                                  <li key={s}>{s}</li>
                                ))}
                              </ul>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-2 pt-0.5">
                            <span className="font-sans text-[12px] text-muted-foreground/60 tabular-nums">
                              {formatShortDate(t.date)}
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleExclude(t.key)}
                              title={
                                excluded
                                  ? "Include in report"
                                  : "Hide from report"
                              }
                              aria-label={
                                excluded
                                  ? "Include in report"
                                  : "Hide from report"
                              }
                              className="flex size-5 cursor-pointer items-center justify-center rounded text-muted-foreground/50 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-muted hover:text-foreground"
                            >
                              {excluded ? (
                                <RotateCcw className="size-3" />
                              ) : (
                                <X className="size-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {report.ongoing.length > 0 && (
                <section>
                  <h2 className="mb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Progress on ongoing work
                  </h2>
                  <div>
                    {report.ongoing.map((o) => {
                      const excluded = excludedKeys.has(o.key);
                      return (
                        <div
                          key={o.key}
                          className="group -mx-3 flex items-start justify-between gap-4 rounded-lg border-b border-border/35 px-3 py-3 transition-colors hover:bg-foreground/[0.025]"
                        >
                          <div className="min-w-0 flex-1">
                            <div
                              className={cn(
                                "text-[15px] leading-snug",
                                excluded
                                  ? "text-muted-foreground/40 line-through"
                                  : "text-foreground/95"
                              )}
                            >
                              {o.title}
                            </div>
                            {!excluded && (
                              <ul className="mt-1.5 space-y-0.5 border-l border-border/60 pl-3 text-[13px] text-muted-foreground">
                                {o.stepsInPeriod.map((s) => (
                                  <li
                                    key={s.id}
                                    className="flex items-center justify-between gap-2"
                                  >
                                    <span>{s.title}</span>
                                    <span className="shrink-0 text-[11.5px] opacity-60 tabular-nums">
                                      {formatShortDate(s.date)}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-2 pt-0.5">
                            <span className="font-sans text-[12px] font-medium text-muted-foreground/70 tabular-nums">
                              {o.doneTotal}/{o.totalSteps}
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleExclude(o.key)}
                              title={
                                excluded
                                  ? "Include in report"
                                  : "Hide from report"
                              }
                              aria-label={
                                excluded
                                  ? "Include in report"
                                  : "Hide from report"
                              }
                              className="flex size-5 cursor-pointer items-center justify-center rounded text-muted-foreground/50 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-muted hover:text-foreground"
                            >
                              {excluded ? (
                                <RotateCcw className="size-3" />
                              ) : (
                                <X className="size-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
