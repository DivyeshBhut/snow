import { useLayoutEffect, useRef } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export function PaperCheck({
  checked,
  onClick,
  label,
  small = false,
}: {
  checked: boolean;
  onClick: () => void;
  label: string;
  small?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="group/check -m-1.5 flex shrink-0 cursor-pointer items-center justify-center rounded-full p-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6b8fd4]/40"
    >
      <span
        className={cn(
          "flex items-center justify-center rounded-full border-[1.6px] transition-all duration-150 group-active/check:scale-90",
          small ? "size-[18px]" : "size-[21px]",
          checked
            ? "border-[#6b8fd4] bg-[#6b8fd4] text-white dark:border-[#9eb7e5] dark:bg-[#9eb7e5] dark:text-[#14171d]"
            : "border-muted-foreground/45 group-hover/check:border-[#6b8fd4] group-hover/check:bg-[#6b8fd4]/10 dark:group-hover/check:border-[#9eb7e5] dark:group-hover/check:bg-[#9eb7e5]/10"
        )}
      >
        {checked && (
          <Check className={small ? "size-3" : "size-3.5"} strokeWidth={2.75} />
        )}
      </span>
    </button>
  );
}

export function AutoTextarea({
  value,
  isOpen,
  onChange,
  placeholder,
}: {
  value: string;
  isOpen: boolean;
  onChange: (next: string) => void;
  placeholder: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !isOpen) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value, isOpen]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="block w-full resize-none overflow-hidden bg-transparent pb-2 text-[13.5px] leading-snug text-muted-foreground outline-none placeholder:text-muted-foreground/45"
    />
  );
}
