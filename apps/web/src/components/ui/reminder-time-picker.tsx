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

interface ReminderTimePickerProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
}

const HOURS = Array.from({ length: 12 }, (_, i) => (i === 0 ? 12 : i));
const MINUTES = Array.from({ length: 60 }, (_, i) => i);

export function ReminderTimePicker({
  id,
  value,
  onChange,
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
    <div className="flex items-center gap-1.5">
      <Select
        value={parsed ? String(parts.hour) : ""}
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
        onValueChange={(next) => {
          if (next === "AM" || next === "PM") update({ period: next });
        }}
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
        disabled={!parsed}
        onClick={() => onChange("")}
        aria-label="Clear reminder time"
      >
        <X className="size-4" />
      </Button>
    </div>
  );
}
