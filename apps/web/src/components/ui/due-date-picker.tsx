import { useMemo, useState } from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

interface DueDatePickerProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
}

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;
const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseIsoDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const parsed = new Date(year, month, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month ||
    parsed.getDate() !== day
  ) {
    return null;
  }
  return parsed;
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

export function formatDueLabel(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "No due date";
  const parsed = parseIsoDate(trimmed);
  if (!parsed) return trimmed;

  const now = new Date();
  const todayIso = toIsoDate(now);
  const tomorrowIso = toIsoDate(addDays(now, 1));
  if (trimmed === todayIso) return "Today";
  if (trimmed === tomorrowIso) return "Tomorrow";

  const sameYear = parsed.getFullYear() === now.getFullYear();
  return parsed.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

export function DueDatePicker({ id, value, onChange }: DueDatePickerProps) {
  const [open, setOpen] = useState(false);

  const today = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);
  const todayIso = toIsoDate(today);
  const tomorrowIso = toIsoDate(addDays(today, 1));
  const years = useMemo(() => {
    const base = today.getFullYear();
    return Array.from({ length: 16 }, (_, i) => base - 5 + i);
  }, [today]);

  const selectedIso = useMemo(() => {
    if (value === "Today") return todayIso;
    if (value === "Tomorrow") return tomorrowIso;
    return parseIsoDate(value) ? value : "";
  }, [value, todayIso, tomorrowIso]);

  const [viewDate, setViewDate] = useState<Date>(() => {
    const parsed = parseIsoDate(selectedIso);
    return parsed
      ? new Date(parsed.getFullYear(), parsed.getMonth(), 1)
      : new Date(today.getFullYear(), today.getMonth(), 1);
  });

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen) {
      const parsed = parseIsoDate(selectedIso);
      setViewDate(
        parsed
          ? new Date(parsed.getFullYear(), parsed.getMonth(), 1)
          : new Date(today.getFullYear(), today.getMonth(), 1)
      );
    }
  }

  function pickIso(iso: string) {
    onChange(iso);
    setOpen(false);
  }

  const calendarCells = useMemo(() => {
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];

    const prevMonthDays = new Date(year, month, 0).getDate();
    for (let i = firstWeekday - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, prevMonthDays - i);
      cells.push({ iso: toIsoDate(d), day: d.getDate(), inMonth: false });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(year, month, day);
      cells.push({ iso: toIsoDate(d), day, inMonth: true });
    }
    const remaining = (7 - (cells.length % 7)) % 7;
    for (let day = 1; day <= remaining; day++) {
      const d = new Date(year, month + 1, day);
      cells.push({ iso: toIsoDate(d), day, inMonth: false });
    }
    return cells;
  }, [viewDate]);

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={handleOpenChange}>
      <PopoverPrimitive.Trigger asChild>
        <button
          id={id}
          type="button"
          className="flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 text-sm text-foreground shadow-xs transition-[color,box-shadow] outline-none hover:bg-accent/40 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30 dark:hover:bg-input/50"
        >
          <span className="truncate">{formatDueLabel(value)}</span>
          <CalendarIcon className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={6}
          className="z-[60] w-64 rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-xl outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95"
        >
          {/* Month & Year Header */}
          <div className="mb-2 flex items-center justify-between gap-1 select-none">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() =>
                setViewDate(
                  (d) => new Date(d.getFullYear(), d.getMonth() - 1, 1)
                )
              }
              className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ChevronLeft className="size-4" />
            </button>

            <div className="flex min-w-0 flex-1 items-center justify-center gap-1">
              <Select
                value={String(viewDate.getMonth())}
                onValueChange={(value) =>
                  setViewDate(
                    (d) => new Date(d.getFullYear(), Number(value), 1)
                  )
                }
              >
                <SelectTrigger
                  size="sm"
                  aria-label="Select month"
                  className="h-7 w-auto gap-1 border-transparent bg-transparent px-2 text-xs font-semibold shadow-none hover:bg-muted dark:bg-transparent dark:hover:bg-muted"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent
                  position="popper"
                  className="z-[70] min-w-[5.5rem]"
                >
                  {SHORT_MONTHS.map((label, idx) => (
                    <SelectItem
                      key={label}
                      value={String(idx)}
                      className="text-xs"
                    >
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={String(viewDate.getFullYear())}
                onValueChange={(value) =>
                  setViewDate((d) => new Date(Number(value), d.getMonth(), 1))
                }
              >
                <SelectTrigger
                  size="sm"
                  aria-label="Select year"
                  className="h-7 w-auto gap-1 border-transparent bg-transparent px-2 text-xs font-semibold tabular-nums shadow-none hover:bg-muted dark:bg-transparent dark:hover:bg-muted"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent
                  position="popper"
                  className="z-[70] max-h-56 min-w-[5rem]"
                >
                  {years.map((year) => (
                    <SelectItem
                      key={year}
                      value={String(year)}
                      className="text-xs tabular-nums"
                    >
                      {year}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <button
              type="button"
              aria-label="Next month"
              onClick={() =>
                setViewDate(
                  (d) => new Date(d.getFullYear(), d.getMonth() + 1, 1)
                )
              }
              className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>

          {/* Weekday Labels */}
          <div className="mb-1 grid grid-cols-7 text-center">
            {WEEKDAYS.map((day) => (
              <span
                key={day}
                className="py-1 text-[10px] font-medium text-muted-foreground"
              >
                {day}
              </span>
            ))}
          </div>

          {/* Day Grid */}
          <div className="grid grid-cols-7 gap-0.5">
            {calendarCells.map((cell) => {
              const isSelected = cell.iso === selectedIso;
              const isToday = cell.iso === todayIso;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => pickIso(cell.iso)}
                  className={cn(
                    "flex h-8 cursor-pointer items-center justify-center rounded-md text-xs transition-colors tabular-nums",
                    isSelected
                      ? "bg-[#9eb7e5] font-semibold text-[#16181c]"
                      : isToday
                        ? "font-semibold text-[#4a6eb0] ring-1 ring-[#9eb7e5]/60 hover:bg-accent dark:text-[#9eb7e5]"
                        : cell.inMonth
                          ? "text-foreground hover:bg-accent"
                          : "text-muted-foreground/40 hover:bg-accent/50"
                  )}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
