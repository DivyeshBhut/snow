import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  addCustomJiraIssue,
  deleteJiraIssue,
  getJiraSettings,
  listJiraIssues,
  setJiraIssuePinned,
  syncJiraIssues,
  type JiraIssue,
} from "@/lib/worklogsApi";

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/;

interface JiraGroup {
  parentKey: string;
  parentSummary: string;
  children: JiraIssue[];
}

interface JiraBoardViewProps {
  onAddTaskFromIssue: (issue: JiraIssue) => void;
  onCountChange?: (count: number) => void;
}

export function JiraBoardView({
  onAddTaskFromIssue,
  onCountChange,
}: JiraBoardViewProps) {
  const [issues, setIssues] = useState<JiraIssue[]>([]);
  const [jiraBaseUrl, setJiraBaseUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [draftKey, setDraftKey] = useState("");
  const [draftTitle, setDraftTitle] = useState("");
  const [collapsedParents, setCollapsedParents] = useState<Set<string>>(
    () => new Set()
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listJiraIssues();
      setIssues(list);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load Jira issues");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let active = true;
    getJiraSettings()
      .then((s) => {
        if (active && s.baseUrl) {
          setJiraBaseUrl(s.baseUrl.replace(/\/+$/, ""));
        }
      })
      .catch(() => {
        // Non-fatal
      });
    return () => {
      active = false;
    };
  }, []);

  function openInJira(key: string) {
    if (!jiraBaseUrl) {
      toast.error("Set your Jira URL in Settings → Jira to open issues.");
      return;
    }
    window.open(
      `${jiraBaseUrl}/browse/${encodeURIComponent(key)}`,
      "_blank",
      "noopener,noreferrer"
    );
  }

  useEffect(() => {
    if (!loading) {
      onCountChange?.(issues.length);
    }
  }, [issues.length, loading, onCountChange]);

  async function handleSync() {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await syncJiraIssues();
      setIssues(res.issues);
      toast.success(
        `Synced ${res.syncedCount} assigned Jira issue${res.syncedCount === 1 ? "" : "s"}`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to sync Jira issues");
    } finally {
      setSyncing(false);
    }
  }

  async function handleAddCustom(e: FormEvent) {
    e.preventDefault();
    const key = draftKey.trim().toUpperCase();
    if (!ISSUE_KEY_RE.test(key)) {
      toast.error("Enter a valid Jira key like SNOW-142");
      return;
    }
    try {
      const saved = await addCustomJiraIssue({
        key,
        summary: draftTitle.trim(),
        pinned: true,
      });
      setIssues((prev) => [saved, ...prev.filter((i) => i.key !== saved.key)]);
      setDraftKey("");
      setDraftTitle("");
      setShowAdd(false);
      toast.success(`Added ${saved.key}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save Jira key");
    }
  }

  async function handleTogglePin(item: JiraIssue) {
    const nextPinned = !item.pinned;
    setIssues((prev) =>
      prev.map((i) => (i.key === item.key ? { ...i, pinned: nextPinned } : i))
    );
    try {
      await setJiraIssuePinned(item.key, nextPinned);
    } catch {
      setIssues((prev) =>
        prev.map((i) => (i.key === item.key ? { ...i, pinned: item.pinned } : i))
      );
    }
  }

  async function handleDelete(item: JiraIssue) {
    try {
      await deleteJiraIssue(item.key);
      setIssues((prev) => prev.filter((i) => i.key !== item.key));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove Jira issue");
    }
  }

  function toggleParent(parentKey: string) {
    setCollapsedParents((prev) => {
      const next = new Set(prev);
      if (next.has(parentKey)) next.delete(parentKey);
      else next.add(parentKey);
      return next;
    });
  }

  // Group subtasks under their parent key; keep all top-level Jiras cleanly aligned
  const byKey = new Map<string, JiraIssue>();
  for (const issue of issues) byKey.set(issue.key, issue);

  const groupsMap = new Map<string, JiraGroup>();
  const standalone: JiraIssue[] = [];

  for (const issue of issues) {
    if (issue.parentKey) {
      const existing = groupsMap.get(issue.parentKey);
      const parentSummary =
        issue.parentSummary ||
        byKey.get(issue.parentKey)?.summary ||
        "Parent issue";
      if (existing) {
        existing.children.push(issue);
      } else {
        groupsMap.set(issue.parentKey, {
          parentKey: issue.parentKey,
          parentSummary,
          children: [issue],
        });
      }
    }
  }

  for (const issue of issues) {
    if (!issue.parentKey && !groupsMap.has(issue.key)) {
      standalone.push(issue);
    }
  }

  const groups = [...groupsMap.values()];

  return (
    <div className="w-full">
      {/* J1 — Paper Ledger Header */}
      <header className="mb-7 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] leading-tight font-semibold tracking-tight text-foreground">
            Jira
          </h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {issues.length} assigned &amp; pinned issue{issues.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAdd((p) => !p)}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-input bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            <Plus className="size-3.5" />
            Add key
          </button>
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSync()}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-[#6b8fd4] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#5a7fc4] disabled:opacity-50 dark:bg-[#9eb7e5] dark:text-[#14171d] dark:hover:bg-[#b1c6ec]"
          >
            <RefreshCw className={cn("size-3.5", syncing && "animate-spin")} />
            {syncing ? "Syncing…" : "Sync"}
          </button>
        </div>
      </header>

      {/* Collapsible Inline Add Form */}
      {showAdd && (
        <form
          onSubmit={(e) => void handleAddCustom(e)}
          className="mb-5 flex flex-wrap items-center gap-2 border-b border-border/50 pb-4"
        >
          <input
            autoFocus
            value={draftKey}
            onChange={(e) => setDraftKey(e.target.value.toUpperCase())}
            placeholder="SNOW-142"
            aria-label="Custom Jira key"
            className="h-8 w-28 rounded-lg bg-foreground/[0.04] px-2.5 font-sans text-xs font-semibold uppercase tracking-tight text-foreground tabular-nums outline-none placeholder:font-normal placeholder:normal-case placeholder:text-muted-foreground/55 focus:ring-1 focus:ring-[#6b8fd4] dark:bg-white/[0.05] dark:focus:ring-[#9eb7e5]"
          />
          <input
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            placeholder="Title (optional)…"
            aria-label="Custom Jira title"
            className="h-8 min-w-[180px] flex-1 rounded-lg bg-foreground/[0.04] px-2.5 text-xs text-foreground outline-none placeholder:text-muted-foreground/55 focus:ring-1 focus:ring-[#6b8fd4] dark:bg-white/[0.05] dark:focus:ring-[#9eb7e5]"
          />
          <button
            type="submit"
            className="h-8 shrink-0 cursor-pointer rounded-lg bg-foreground px-3 text-xs font-medium text-background transition-opacity hover:opacity-90"
          >
            Save
          </button>
          <button
            type="button"
            aria-label="Cancel add key"
            onClick={() => setShowAdd(false)}
            className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
          >
            <X className="size-3.5" />
          </button>
        </form>
      )}

      {loading ? (
        <p className="py-10 text-xs text-muted-foreground">Loading…</p>
      ) : issues.length === 0 ? (
        <div className="flex flex-col items-start gap-2 py-10">
          <p className="text-sm text-muted-foreground">No Jira issues yet.</p>
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSync()}
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#4f72b5] hover:underline dark:text-[#9eb7e5]"
          >
            <RefreshCw className={cn("size-3.5", syncing && "animate-spin")} />
            Sync assigned issues from Jira
          </button>
        </div>
      ) : (
        <div className="divide-y divide-border/35">
          {/* Aligned top-level Jira rows */}
          {standalone.map((item) => (
            <div
              key={item.key}
              className="group -mx-3 flex items-center gap-4 rounded-xl px-3 py-3.5 transition-colors hover:bg-foreground/[0.028] dark:hover:bg-white/[0.03]"
            >
              <span className="inline-flex w-[116px] shrink-0 items-center gap-2">
                <span className="size-3.5 shrink-0" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => openInJira(item.key)}
                  title={jiraBaseUrl ? `Open ${item.key} in Jira` : "Set Jira URL in Settings"}
                  className="inline-flex cursor-pointer items-center gap-1 font-sans text-[13px] font-semibold tracking-tight text-[#4f72b5] tabular-nums hover:underline dark:text-[#9eb7e5]"
                >
                  <span>{item.key}</span>
                  <ExternalLink className="size-2.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-70" />
                </button>
              </span>
              <span className="min-w-0 flex-1 truncate text-[14px] text-foreground">
                {item.summary || (
                  <span className="text-muted-foreground/55">—</span>
                )}
              </span>
              <span className="hidden w-[96px] shrink-0 truncate text-right text-[12px] text-muted-foreground/75 sm:inline">
                {item.statusName || "—"}
              </span>
              <RowActions
                item={item}
                onPin={handleTogglePin}
                onAdd={onAddTaskFromIssue}
                onDelete={handleDelete}
              />
            </div>
          ))}

          {/* Parent groups with indented subtasks */}
          {groups.map((group) => {
            const isClosed = collapsedParents.has(group.parentKey);
            return (
              <div key={group.parentKey} className="py-2">
                <div
                  onClick={() => toggleParent(group.parentKey)}
                  className="group -mx-3 flex w-[calc(100%+1.5rem)] cursor-pointer items-center gap-4 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-foreground/[0.028] dark:hover:bg-white/[0.03]"
                >
                  <span className="inline-flex w-[116px] shrink-0 items-center gap-2">
                    {isClosed ? (
                      <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openInJira(group.parentKey);
                      }}
                      title={
                        jiraBaseUrl
                          ? `Open ${group.parentKey} in Jira`
                          : "Set Jira URL in Settings"
                      }
                      className="inline-flex cursor-pointer items-center gap-1 font-sans text-[13px] font-semibold tracking-tight text-foreground/85 tabular-nums hover:underline"
                    >
                      <span>{group.parentKey}</span>
                      <ExternalLink className="size-2.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-70" />
                    </button>
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-foreground/90">
                    {group.parentSummary}
                  </span>
                  <span className="hidden w-[96px] shrink-0 text-right text-[11.5px] text-muted-foreground/65 tabular-nums sm:inline">
                    {group.children.length} subtask
                    {group.children.length === 1 ? "" : "s"}
                  </span>
                  <span className="w-[88px] shrink-0" />
                </div>

                {!isClosed && (
                  <div className="mt-0.5 ml-[19px] divide-y divide-border/30 border-l border-border/50 pl-4">
                    {group.children.map((item) => (
                      <div
                        key={item.key}
                        className="group -mx-2 flex items-center gap-4 rounded-xl px-2 py-3 transition-colors hover:bg-foreground/[0.028] dark:hover:bg-white/[0.03]"
                      >
                        <button
                          type="button"
                          onClick={() => openInJira(item.key)}
                          title={
                            jiraBaseUrl
                              ? `Open ${item.key} in Jira`
                              : "Set Jira URL in Settings"
                          }
                          className="inline-flex w-[92px] shrink-0 cursor-pointer items-center gap-1 font-sans text-[13px] font-semibold tracking-tight text-[#4f72b5] tabular-nums hover:underline dark:text-[#9eb7e5]"
                        >
                          <span>{item.key}</span>
                          <ExternalLink className="size-2.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-70" />
                        </button>
                        <span className="min-w-0 flex-1 truncate text-[13.5px] text-foreground/90">
                          {item.summary || (
                            <span className="text-muted-foreground/55">—</span>
                          )}
                        </span>
                        <span className="hidden w-[96px] shrink-0 truncate text-right text-[11.5px] text-muted-foreground/70 sm:inline">
                          {item.statusName || "—"}
                        </span>
                        <RowActions
                          item={item}
                          onPin={handleTogglePin}
                          onAdd={onAddTaskFromIssue}
                          onDelete={handleDelete}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function RowActions({
  item,
  onPin,
  onAdd,
  onDelete,
}: {
  item: JiraIssue;
  onPin: (item: JiraIssue) => void;
  onAdd: (item: JiraIssue) => void;
  onDelete: (item: JiraIssue) => void;
}) {
  return (
    <div className="flex w-[88px] shrink-0 items-center justify-end gap-0.5">
      <button
        type="button"
        title="Add task to Today"
        aria-label={`Add ${item.key} to Today`}
        onClick={() => onAdd(item)}
        className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-muted-foreground/65 opacity-0 transition-all group-hover:opacity-100 hover:bg-[#6b8fd4]/12 hover:text-[#4f72b5] dark:hover:text-[#9eb7e5]"
      >
        <Plus className="size-3.5" />
      </button>
      <button
        type="button"
        aria-label={item.pinned ? "Unpin issue" : "Pin issue"}
        onClick={() => onPin(item)}
        className={cn(
          "flex size-7 cursor-pointer items-center justify-center rounded-lg transition-all",
          item.pinned
            ? "text-amber-500 opacity-100"
            : "text-muted-foreground/45 opacity-0 group-hover:opacity-100 hover:text-amber-500"
        )}
      >
        <Star
          className="size-3.5"
          fill={item.pinned ? "currentColor" : "none"}
        />
      </button>
      <button
        type="button"
        aria-label={`Remove ${item.key}`}
        onClick={() => onDelete(item)}
        className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-muted-foreground/45 opacity-0 transition-all group-hover:opacity-100 hover:bg-destructive/10 hover:text-destructive"
      >
        <Trash2 className="size-3.5" />
      </button>
    </div>
  );
}
