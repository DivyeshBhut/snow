import { useEffect, useState } from "react";
import { Flame, Pencil, Plus, Trash2 } from "lucide-react";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ReminderTimePicker } from "@/components/ui/reminder-time-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatDuration, parseDurationMinutes } from "@/lib/duration";
import { parseReminderTime } from "@/lib/reminderTime";
import {
  createTodoTemplate,
  deleteTodoTemplate,
  getTodoSettings,
  listTodoTemplates,
  updateTodoSettings,
  updateTodoTemplate,
  type TodoPriority,
  type TodoSettings,
  type TodoTemplate,
  type UpdateTodoSettingsInput,
} from "@/lib/todosApi";
import { cn } from "@/lib/utils";

const DAY_PILLS = [
  { id: 0, short: "S", label: "Sun" },
  { id: 1, short: "M", label: "Mon" },
  { id: 2, short: "T", label: "Tue" },
  { id: 3, short: "W", label: "Wed" },
  { id: 4, short: "T", label: "Thu" },
  { id: 5, short: "F", label: "Fri" },
  { id: 6, short: "S", label: "Sat" },
] as const;

const PRIORITY_RING: Record<TodoPriority, string> = {
  high: "border-rose-500",
  medium: "border-amber-500",
  low: "border-[#6b8fd4] dark:border-[#9eb7e5]",
};

function formatSchedule(days: number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  if (sorted.length === 7) return "Every day";
  if (
    sorted.length === 5 &&
    sorted.every((d, i) => d === i + 1)
  ) {
    return "Weekdays";
  }
  if (sorted.length === 2 && sorted[0] === 0 && sorted[1] === 6) {
    return "Weekends";
  }
  return sorted
    .map((d) => DAY_PILLS[d]?.label ?? "")
    .filter(Boolean)
    .join(", ");
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        checked ? "bg-primary" : "bg-muted-foreground/30"
      )}
    >
      <span
        className={cn(
          "pointer-events-none block size-4 rounded-full bg-background shadow-sm transition-transform",
          checked ? "translate-x-4" : "translate-x-0.5"
        )}
      />
    </button>
  );
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex h-8 shrink-0 items-center rounded-lg border border-border/70 bg-muted/60 p-0.5"
    >
      {options.map((option) => {
        const active = value === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.id)}
            className={cn(
              "h-7 cursor-pointer rounded-md px-3 text-xs font-medium transition-colors",
              active
                ? "bg-background text-foreground shadow-2xs ring-1 ring-border/60"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function TodoSettingsSection() {
  const [settings, setSettings] = useState<TodoSettings>({
    autoRollover: false,
    defaultView: "board",
    weekStart: "monday",
    hideWeekends: false,
    dailyCapacityMin: null,
    defaultPriority: "medium",
    defaultEstimateMin: null,
    notificationsEnabled: true,
  });
  const [templates, setTemplates] = useState<TodoTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [capacityDraft, setCapacityDraft] = useState("");
  const [defaultEstDraft, setDefaultEstDraft] = useState("");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<TodoTemplate | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TodoPriority>("medium");
  const [estimateDraft, setEstimateDraft] = useState("");
  const [reminderTime, setReminderTime] = useState("");
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [days, setDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<TodoTemplate | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([getTodoSettings(), listTodoTemplates()])
      .then(([loadedSettings, loadedTemplates]) => {
        if (!active) return;
        setSettings(loadedSettings);
        setCapacityDraft(
          loadedSettings.dailyCapacityMin
            ? formatDuration(loadedSettings.dailyCapacityMin)
            : ""
        );
        setDefaultEstDraft(
          loadedSettings.defaultEstimateMin
            ? formatDuration(loadedSettings.defaultEstimateMin)
            : ""
        );
        setTemplates(loadedTemplates);
      })
      .catch(() => {
        if (active) toast.error("Failed to load Todo settings");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function patchSettings(patch: UpdateTodoSettingsInput) {
    const prev = settings;
    setSettings((s) => ({ ...s, ...patch }));
    try {
      const saved = await updateTodoSettings(patch);
      setSettings(saved);
    } catch {
      setSettings(prev);
      toast.error("Failed to save Todo setting");
    }
  }

  function saveCapacity() {
    const trimmed = capacityDraft.trim();
    const parsed = trimmed ? parseDurationMinutes(trimmed) : null;
    if (trimmed && parsed === null) {
      toast.error("Use a duration like 6h or 4h 30m");
      return;
    }
    void patchSettings({ dailyCapacityMin: parsed });
    setCapacityDraft(parsed ? formatDuration(parsed) : "");
  }

  function saveDefaultEstimate() {
    const trimmed = defaultEstDraft.trim();
    const parsed = trimmed ? parseDurationMinutes(trimmed) : null;
    if (trimmed && parsed === null) {
      toast.error("Use a duration like 15m or 1h 30m");
      return;
    }
    void patchSettings({ defaultEstimateMin: parsed });
    setDefaultEstDraft(parsed ? formatDuration(parsed) : "");
  }

  function openAdd() {
    setEditing(null);
    setTitle("");
    setDescription("");
    setPriority(settings.defaultPriority);
    setEstimateDraft(
      settings.defaultEstimateMin
        ? formatDuration(settings.defaultEstimateMin)
        : ""
    );
    setReminderTime("");
    setReminderEnabled(false);
    setDays([0, 1, 2, 3, 4, 5, 6]);
    setDialogOpen(true);
  }

  function openEdit(tpl: TodoTemplate) {
    setEditing(tpl);
    setTitle(tpl.title);
    setDescription(tpl.description);
    setPriority(tpl.priority);
    setEstimateDraft(tpl.estimateMin ? formatDuration(tpl.estimateMin) : "");
    setReminderTime(tpl.reminderTime ?? "");
    setReminderEnabled(tpl.reminderEnabled ?? Boolean(tpl.reminderTime));
    setDays(tpl.days);
    setDialogOpen(true);
  }

  function toggleDay(dayId: number) {
    setDays((prev) => {
      if (prev.includes(dayId)) {
        return prev.length === 1 ? prev : prev.filter((d) => d !== dayId);
      }
      return [...prev, dayId].sort((a, b) => a - b);
    });
  }

  async function handleSaveTemplate() {
    const cleanTitle = title.trim();
    if (!cleanTitle || saving || days.length === 0) return;
    if (reminderEnabled && !parseReminderTime(reminderTime)) {
      toast.error("Pick a reminder time or turn the reminder off");
      return;
    }
    const estimateMin = parseDurationMinutes(estimateDraft);
    setSaving(true);
    try {
      if (editing) {
        const updated = await updateTodoTemplate(editing.id, {
          title: cleanTitle,
          description,
          priority,
          estimateMin,
          days,
          reminderTime: reminderTime || null,
          reminderEnabled,
        });
        setTemplates((prev) =>
          prev.map((t) => (t.id === editing.id ? updated : t))
        );
      } else {
        const created = await createTodoTemplate({
          title: cleanTitle,
          description,
          priority,
          estimateMin,
          days,
          enabled: true,
          reminderTime: reminderTime || null,
          reminderEnabled,
        });
        setTemplates((prev) => [...prev, created]);
      }
      setDialogOpen(false);
      setEditing(null);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to save daily task"
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleTemplate(tpl: TodoTemplate) {
    const next = !tpl.enabled;
    setTemplates((prev) =>
      prev.map((t) => (t.id === tpl.id ? { ...t, enabled: next } : t))
    );
    try {
      const updated = await updateTodoTemplate(tpl.id, { enabled: next });
      setTemplates((prev) => prev.map((t) => (t.id === tpl.id ? updated : t)));
    } catch {
      setTemplates((prev) =>
        prev.map((t) => (t.id === tpl.id ? { ...t, enabled: tpl.enabled } : t))
      );
      toast.error("Failed to update daily task");
    }
  }

  async function handleDeleteTemplate(tpl: TodoTemplate) {
    setTemplates((prev) => prev.filter((t) => t.id !== tpl.id));
    try {
      await deleteTodoTemplate(tpl.id);
    } catch {
      setTemplates((prev) => [...prev, tpl]);
      toast.error("Failed to delete daily task");
    }
  }

  async function sendTestNotification() {
    const title = "Snow test notification";
    const body = "Task notifications are working.";
    try {
      if (window.desktopApi) {
        const sent = await window.desktopApi.showNotification(title, body);
        if (sent) toast.success("Test notification sent");
        else toast.error("Notifications are not supported on this system");
        return;
      }
      if (typeof Notification === "undefined") {
        toast.error("Notifications are not supported here");
        return;
      }
      let permission = Notification.permission;
      if (permission === "default") {
        permission = await Notification.requestPermission();
      }
      if (permission !== "granted") {
        toast.error("Notification permission denied");
        return;
      }
      new Notification(title, { body });
      toast.success("Test notification sent");
    } catch {
      toast.error("Failed to show test notification");
    }
  }

  if (loading) {
    return (
      <div className="rounded-xl border border-border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
        Loading Todo settings...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Daily Recurring Tasks */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-[13px] font-semibold text-muted-foreground">
            Daily Tasks
          </h3>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={openAdd}
            className="h-7 cursor-pointer gap-1 px-2.5 text-xs"
          >
            <Plus className="size-3.5" />
            Add daily task
          </Button>
        </div>

        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {templates.length === 0 ? (
            <div className="px-4 py-6 text-center">
              <p className="text-sm text-muted-foreground">
                No repeating daily tasks yet.
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground/75">
                Tasks you add here are created automatically each scheduled day.
              </p>
            </div>
          ) : (
            templates.map((tpl) => (
              <div
                key={tpl.id}
                className={cn(
                  "flex items-center justify-between gap-3 px-4 py-3",
                  !tpl.enabled && "opacity-55"
                )}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={cn(
                      "size-2.5 shrink-0 rounded-full border-[2px] bg-transparent",
                      PRIORITY_RING[tpl.priority]
                    )}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-foreground">
                        {tpl.title}
                      </span>
                      {tpl.streak > 0 && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-amber-600 dark:text-amber-400">
                          <Flame className="size-2.5" />
                          {tpl.streak}d
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {formatSchedule(tpl.days)}
                      {tpl.estimateMin
                        ? ` · ${formatDuration(tpl.estimateMin)}`
                        : ""}
                      {tpl.reminderTime && tpl.reminderEnabled
                        ? ` · Reminder ${tpl.reminderTime}`
                        : ""}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Toggle
                    label={`Enable ${tpl.title}`}
                    checked={tpl.enabled}
                    onChange={() => void handleToggleTemplate(tpl)}
                  />
                  <button
                    type="button"
                    aria-label={`Edit ${tpl.title}`}
                    onClick={() => openEdit(tpl)}
                    className="flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Pencil className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${tpl.title}`}
                    onClick={() => setDeleteTarget(tpl)}
                    className="flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-500"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Behavior & Defaults */}
      <section className="flex flex-col gap-2">
        <h3 className="px-1 text-[13px] font-semibold text-muted-foreground">
          Workflow
        </h3>
        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-sm font-medium text-foreground">
                Default view
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Choose which view opens when you visit Todo.
              </div>
            </div>
            <Segmented
              label="Default Todo view"
              options={[
                { id: "board", label: "Board" },
                { id: "calendar", label: "Calendar" },
              ]}
              value={settings.defaultView}
              onChange={(defaultView) => void patchSettings({ defaultView })}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-sm font-medium text-foreground">
                Week starts on
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                First day shown in the Calendar Ledger week.
              </div>
            </div>
            <Segmented
              label="Week starts on"
              options={[
                { id: "monday", label: "Monday" },
                { id: "sunday", label: "Sunday" },
              ]}
              value={settings.weekStart}
              onChange={(weekStart) => void patchSettings({ weekStart })}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-sm font-medium text-foreground">
                Hide weekends
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Show Monday through Friday only in Calendar view.
              </div>
            </div>
            <Toggle
              label="Hide weekends"
              checked={settings.hideWeekends}
              onChange={(hideWeekends) => void patchSettings({ hideWeekends })}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-foreground">
                Task notifications
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Show a Windows notification when a task with a reminder time is
                due. Works while Snow is open or in the tray.
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void sendTestNotification()}
                className="h-7 px-2.5 text-xs"
              >
                Test
              </Button>
              <Toggle
                label="Task notifications"
                checked={settings.notificationsEnabled}
                onChange={(notificationsEnabled) =>
                  void patchSettings({ notificationsEnabled })
                }
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-sm font-medium text-foreground">
                Auto-rollover unfinished tasks
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Automatically move past incomplete tasks into Today on launch.
              </div>
            </div>
            <Toggle
              label="Auto-rollover unfinished tasks"
              checked={settings.autoRollover}
              onChange={(autoRollover) => void patchSettings({ autoRollover })}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-sm font-medium text-foreground">
                Daily time target
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Warn when a day exceeds this total (e.g. 6h or 4h 30m).
              </div>
            </div>
            <Input
              value={capacityDraft}
              onChange={(e) => setCapacityDraft(e.target.value)}
              onBlur={saveCapacity}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveCapacity();
              }}
              placeholder="e.g. 6h"
              className="h-8 w-28 text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-sm font-medium text-foreground">
                Default priority
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Pre-selected priority when adding a new task.
              </div>
            </div>
            <Select
              value={settings.defaultPriority}
              onValueChange={(value) =>
                void patchSettings({ defaultPriority: value as TodoPriority })
              }
            >
              <SelectTrigger size="sm" className="w-32 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                {(["high", "medium", "low"] as const).map((p) => (
                  <SelectItem key={p} value={p} className="text-xs capitalize">
                    <span
                      className={cn(
                        "size-2 rounded-full border-[2px] bg-transparent",
                        PRIORITY_RING[p]
                      )}
                    />
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-sm font-medium text-foreground">
                Default estimate
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Pre-filled duration for new tasks (e.g. 15m or 30m).
              </div>
            </div>
            <Input
              value={defaultEstDraft}
              onChange={(e) => setDefaultEstDraft(e.target.value)}
              onBlur={saveDefaultEstimate}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveDefaultEstimate();
              }}
              placeholder="e.g. 30m"
              className="h-8 w-28 text-xs"
            />
          </div>
        </div>
      </section>

      {/* Add / Edit Template Dialog */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditing(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editing ? "Edit Daily Task" : "Add Daily Task"}
            </DialogTitle>
            <DialogDescription>
              Automatically added to your Todo list on the selected days.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="tpl-title">Title</Label>
              <Input
                id="tpl-title"
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Check staging error logs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tpl-desc">Notes</Label>
              <Textarea
                id="tpl-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional notes..."
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="tpl-priority">Priority</Label>
                <Select
                  value={priority}
                  onValueChange={(v) => setPriority(v as TodoPriority)}
                >
                  <SelectTrigger id="tpl-priority" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    {(["high", "medium", "low"] as const).map((p) => (
                      <SelectItem key={p} value={p} className="capitalize">
                        <span
                          className={cn(
                            "size-2.5 rounded-full border-[2px] bg-transparent",
                            PRIORITY_RING[p]
                          )}
                        />
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tpl-estimate">Estimate</Label>
                <Input
                  id="tpl-estimate"
                  value={estimateDraft}
                  onChange={(e) => setEstimateDraft(e.target.value)}
                  placeholder="15m or 1h 30m"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tpl-reminder">Reminder time</Label>
              <ReminderTimePicker
                id="tpl-reminder"
                value={reminderTime}
                onChange={setReminderTime}
                enabled={reminderEnabled}
                onEnabledChange={setReminderEnabled}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Repeat on</Label>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setDays([0, 1, 2, 3, 4, 5, 6])}
                    className="cursor-pointer rounded px-1.5 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    Every day
                  </button>
                  <button
                    type="button"
                    onClick={() => setDays([1, 2, 3, 4, 5])}
                    className="cursor-pointer rounded px-1.5 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    Weekdays
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {DAY_PILLS.map((day) => {
                  const active = days.includes(day.id);
                  return (
                    <button
                      key={day.id}
                      type="button"
                      title={day.label}
                      onClick={() => toggleDay(day.id)}
                      className={cn(
                        "h-8 cursor-pointer rounded-md text-xs font-semibold transition-colors",
                        active
                          ? "bg-[#9eb7e5] text-[#16181c]"
                          : "bg-muted text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {day.short}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={
                saving ||
                !title.trim() ||
                (reminderEnabled && !parseReminderTime(reminderTime))
              }
              onClick={() => void handleSaveTemplate()}
            >
              {editing ? "Save" : "Add daily task"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Template Confirmation */}
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete daily task?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? `"${deleteTarget.title}" will stop repeating on future days. Existing tasks already created on your board will remain.`
                : "This template will stop repeating on future days."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-rose-600 text-white hover:bg-rose-700"
              onClick={() => {
                if (!deleteTarget) return;
                const target = deleteTarget;
                setDeleteTarget(null);
                void handleDeleteTemplate(target);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
