import { useLayoutEffect, useRef } from "react";
import { CheckCircle2 } from "lucide-react";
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
      {checked ? (
        <span
          className={cn(
            "flex items-center justify-center text-emerald-600/85 transition-transform duration-150 group-active/check:scale-90 dark:text-emerald-400/85",
            small ? "size-[18px]" : "size-[21px]"
          )}
        >
          <CheckCircle2
            className={small ? "size-[17px]" : "size-[20px]"}
            strokeWidth={1.9}
          />
        </span>
      ) : (
        <span
          className={cn(
            "flex items-center justify-center rounded-full border-[1.6px] border-dashed border-muted-foreground/45 transition-all duration-150 group-hover/check:border-solid group-hover/check:border-[#6b8fd4] group-active/check:scale-90 dark:group-hover/check:border-[#9eb7e5]",
            small ? "size-[17px]" : "size-[19px]"
          )}
        />
      )}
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
