import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  formatReminderTime,
  parseReminderTime,
  type Meridiem,
  type ReminderTimeParts,
} from "@/lib/reminderTime";
import { cn } from "@/lib/utils";

interface ReminderTimePickerProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
}

const HOURS = Array.from({ length: 12 }, (_, i) => (i === 0 ? 12 : i));
const MINUTES = Array.from({ length: 60 }, (_, i) => i);

export function ReminderTimePicker({
  id,
  value,
  onChange,
  enabled,
  onEnabledChange,
}: ReminderTimePickerProps) {
  const parsed = parseReminderTime(value);
  const parts: ReminderTimeParts = parsed ?? {
    hour: 9,
    minute: 0,
    period: "AM",
  };

  function update(patch: Partial<ReminderTimeParts>) {
    onChange(formatReminderTime({ ...parts, ...patch }));
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <Select
          value={parsed ? String(parts.hour) : ""}
          disabled={!enabled}
          onValueChange={(next) => update({ hour: Number(next) })}
        >
          <SelectTrigger id={id} className="min-w-0 flex-1" aria-label="Hour">
            <SelectValue placeholder="Hour" />
          </SelectTrigger>
          <SelectContent position="popper">
            {HOURS.map((hour) => (
              <SelectItem key={hour} value={String(hour)}>
                {String(hour).padStart(2, "0")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-sm text-muted-foreground">:</span>
        <Select
          value={parsed ? String(parts.minute) : ""}
          disabled={!enabled}
          onValueChange={(next) => update({ minute: Number(next) })}
        >
          <SelectTrigger className="min-w-0 flex-1" aria-label="Minute">
            <SelectValue placeholder="Min" />
          </SelectTrigger>
          <SelectContent position="popper">
            {MINUTES.map((minute) => (
              <SelectItem key={minute} value={String(minute)}>
                {String(minute).padStart(2, "0")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={parsed ? parts.period : ""}
          disabled={!enabled}
          onValueChange={(next) => update({ period: next as Meridiem })}
        >
          <SelectTrigger className="w-20 shrink-0" aria-label="AM or PM">
            <SelectValue placeholder="AM/PM" />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem value="AM">AM</SelectItem>
            <SelectItem value="PM">PM</SelectItem>
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="shrink-0"
          disabled={!enabled || !parsed}
          onClick={() => onChange("")}
          aria-label="Clear reminder time"
        >
          <X className="size-4" />
        </Button>
        <button
          type="button"
          role="switch"
          aria-label="Enable reminder"
          aria-checked={enabled}
          onClick={() => onEnabledChange(!enabled)}
          className="ml-1 flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <span className="text-[11px] font-medium text-muted-foreground">
            {enabled ? "On" : "Off"}
          </span>
          <span
            className={cn(
              "relative inline-flex h-5 w-9 items-center rounded-full border border-transparent transition-colors",
              enabled ? "bg-primary" : "bg-muted-foreground/30"
            )}
          >
            <span
              className={cn(
                "pointer-events-none block size-4 rounded-full bg-background shadow-sm transition-transform",
                enabled ? "translate-x-4" : "translate-x-0.5"
              )}
            />
          </span>
        </button>
      </div>
      {enabled && !parsed && (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          Pick hour, minute, and AM/PM to enable the reminder.
        </p>
      )}
    </div>
  );
}
