import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Hash, Plus, RefreshCw, Search, Star, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  addCustomJiraIssue,
  listJiraIssues,
  setJiraIssuePinned,
  syncJiraIssues,
  type JiraIssue,
} from "@/lib/worklogsApi";

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/;
const MENU_WIDTH = 290;
const MENU_MAX_HEIGHT = 280;

interface JiraKeyPickerProps {
  value: string;
  onChange: (nextKey: string) => void;
  disabled?: boolean;
  variant?: "pill" | "input";
  placeholder?: string;
}

interface MenuPos {
  top: number;
  left: number;
  openUp: boolean;
}

export function JiraKeyPicker({
  value,
  onChange,
  disabled = false,
  variant = "pill",
  placeholder = "Jira key",
}: JiraKeyPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [issues, setIssues] = useState<JiraIssue[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [menuPos, setMenuPos] = useState<MenuPos | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < MENU_MAX_HEIGHT && rect.top > spaceBelow;
    const left = Math.max(
      8,
      Math.min(rect.left, window.innerWidth - MENU_WIDTH - 8)
    );
    const top = openUp ? rect.top - 6 : rect.bottom + 6;
    setMenuPos({ top, left, openUp });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    let active = true;
    setLoading(true);
    listJiraIssues()
      .then((list) => {
        if (active) setIssues(list);
      })
      .catch(() => {
        // Silent — user can still type a custom key
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    const timer = window.setTimeout(() => searchRef.current?.focus(), 0);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEscape, true);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEscape, true);
    };
  }, [open]);

  const normalizedQuery = query.trim().toUpperCase();
  const q = query.trim().toLowerCase();
  const filtered = q
    ? issues.filter(
        (item) =>
          item.key.toLowerCase().includes(q) ||
          item.summary.toLowerCase().includes(q)
      )
    : issues;

  const canCreateCustom =
    ISSUE_KEY_RE.test(normalizedQuery) &&
    !issues.some((i) => i.key === normalizedQuery);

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

  async function handleUseCustom(key: string) {
    onChange(key);
    setQuery("");
    setOpen(false);
    try {
      const saved = await addCustomJiraIssue({ key, pinned: true });
      setIssues((prev) => {
        const rest = prev.filter((i) => i.key !== saved.key);
        return [saved, ...rest];
      });
    } catch {
      // Selection still applied locally
    }
  }

  async function handleTogglePin(e: React.MouseEvent, item: JiraIssue) {
    e.stopPropagation();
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

  const menu =
    open && menuPos
      ? createPortal(
          <div
            ref={menuRef}
            data-jira-picker-menu="true"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              left: `${menuPos.left}px`,
              top: `${menuPos.top}px`,
              width: `${MENU_WIDTH}px`,
              transform: menuPos.openUp ? "translateY(-100%)" : undefined,
            }}
            className="pointer-events-auto z-[9999] overflow-hidden rounded-xl border border-border bg-popover shadow-2xl"
          >
            <div className="flex items-center gap-1.5 border-b border-border/60 px-2.5 py-2">
              <Search className="size-3.5 shrink-0 text-muted-foreground/60" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && canCreateCustom) {
                    e.preventDefault();
                    void handleUseCustom(normalizedQuery);
                  }
                }}
                placeholder="Search or type SNOW-142…"
                className="min-w-0 flex-1 bg-transparent font-sans text-xs text-foreground outline-none placeholder:text-muted-foreground/55"
              />
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleSync()}
                title="Sync assigned Jira issues"
                aria-label="Sync assigned Jira issues"
                className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
              >
                <RefreshCw className={cn("size-3.5", syncing && "animate-spin")} />
              </button>
            </div>

            <div className="max-h-56 overflow-y-auto p-1">
              {canCreateCustom && (
                <button
                  type="button"
                  onClick={() => void handleUseCustom(normalizedQuery)}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#4f72b5] transition-colors hover:bg-[#6b8fd4]/10 dark:text-[#9eb7e5]"
                >
                  <Plus className="size-3.5 shrink-0" />
                  <span>
                    Use &amp; pin{" "}
                    <strong className="font-semibold">{normalizedQuery}</strong>
                  </span>
                </button>
              )}

              {value && (
                <button
                  type="button"
                  onClick={() => {
                    onChange("");
                    setOpen(false);
                  }}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <X className="size-3.5 shrink-0" />
                  <span>Clear key</span>
                </button>
              )}

              {loading && issues.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-muted-foreground">
                  Loading issues…
                </div>
              ) : filtered.length === 0 && !canCreateCustom ? (
                issues.length === 0 ? (
                  <div className="flex flex-col items-center gap-2.5 px-4 py-5 text-center">
                    <p className="text-xs text-muted-foreground">
                      No Jira issues saved yet.
                    </p>
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={() => void handleSync()}
                      className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg bg-[#6b8fd4]/14 px-3 text-xs font-medium text-[#4f72b5] transition-colors hover:bg-[#6b8fd4]/22 disabled:opacity-50 dark:bg-[#9eb7e5]/14 dark:text-[#9eb7e5] dark:hover:bg-[#9eb7e5]/22"
                    >
                      <RefreshCw
                        className={cn("size-3", syncing && "animate-spin")}
                      />
                      {syncing ? "Syncing…" : "Sync from Jira"}
                    </button>
                  </div>
                ) : (
                  <div className="px-3 py-4 text-center text-xs text-muted-foreground">
                    No matching issues.
                  </div>
                )
              ) : (
                filtered.map((item) => {
                  const selected = item.key === value;
                  return (
                    <div
                      key={item.key}
                      onClick={() => {
                        onChange(item.key);
                        setQuery("");
                        setOpen(false);
                      }}
                      className={cn(
                        "group flex cursor-pointer items-start gap-2 rounded-lg px-2.5 py-2 transition-colors",
                        selected
                          ? "bg-[#6b8fd4]/12 dark:bg-[#9eb7e5]/14"
                          : "hover:bg-muted/70"
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-sans text-xs font-semibold tracking-tight text-[#4f72b5] tabular-nums dark:text-[#9eb7e5]">
                            {item.key}
                          </span>
                          {item.statusName && (
                            <span className="truncate text-[10.5px] text-muted-foreground/70">
                              {item.statusName}
                            </span>
                          )}
                        </div>
                        {item.summary && (
                          <div className="mt-0.5 truncate text-[11.5px] text-foreground/85">
                            {item.summary}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label={item.pinned ? "Unpin issue" : "Pin issue"}
                        onClick={(e) => void handleTogglePin(e, item)}
                        className={cn(
                          "mt-0.5 flex size-5 shrink-0 cursor-pointer items-center justify-center rounded transition-opacity",
                          item.pinned
                            ? "text-amber-500 opacity-100"
                            : "text-muted-foreground/50 opacity-0 group-hover:opacity-100 hover:text-amber-500"
                        )}
                      >
                        <Star
                          className="size-3.5"
                          fill={item.pinned ? "currentColor" : "none"}
                        />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div onClick={(e) => e.stopPropagation()} className="relative">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Select Jira issue key"
        aria-expanded={open}
        className={cn(
          "flex cursor-pointer items-center justify-between gap-2 transition-all disabled:cursor-not-allowed disabled:opacity-60",
          variant === "pill"
            ? "h-8 min-w-[126px] rounded-lg bg-foreground/[0.035] px-3 ring-1 ring-border/45 hover:bg-foreground/[0.055] hover:ring-border/75 dark:bg-white/[0.045] dark:hover:bg-white/[0.07]"
            : "h-9 w-full rounded-md border border-input bg-transparent px-3 shadow-xs hover:bg-accent/40",
          open && "bg-background ring-1 ring-[#6b8fd4]/70 dark:ring-[#9eb7e5]/60"
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          {variant === "pill" && (
            <Hash className="size-3.5 shrink-0 text-muted-foreground/60" />
          )}
          <span
            className={cn(
              "truncate font-sans text-[13px] tabular-nums",
              value
                ? "font-semibold uppercase tracking-tight text-[#4f72b5] dark:text-[#9eb7e5]"
                : "font-normal text-muted-foreground/60"
            )}
          >
            {value || placeholder}
          </span>
        </span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground/55" />
      </button>
      {menu}
    </div>
  );
}
