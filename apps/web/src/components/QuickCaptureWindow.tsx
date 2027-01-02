import { useEffect, useRef, useState, type FormEvent } from "react";
import { CheckSquare, Link2 } from "lucide-react";
import { createLink } from "@/lib/linksApi";
import { createTask } from "@/lib/tasksApi";
import { cn } from "@/lib/utils";
import { todayIso } from "@/lib/worklogUtils";

type Mode = "task" | "link";

function deriveTitleFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.replace(/^www\./, "") || rawUrl;
  } catch {
    return rawUrl;
  }
}

export function QuickCaptureWindow() {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<Mode>("task");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const trimmed = text.trim();
  const looksLikeUrl = /^https?:\/\//i.test(trimmed);
  const effectiveMode: Mode = looksLikeUrl ? "link" : mode;

  useEffect(() => {
    // Transparent outer window background so only the pill renders
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";

    const savedTheme = localStorage.getItem("theme");
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      const dark =
        savedTheme === "dark" || (savedTheme !== "light" && media.matches);
      document.documentElement.classList.toggle("dark", dark);
    };
    applyTheme();
    media.addEventListener("change", applyTheme);

    const onFocus = () => {
      setError(null);
      inputRef.current?.focus();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setText("");
        setError(null);
        void window.desktopApi?.hideQuickCapture();
      }
    };

    window.addEventListener("focus", onFocus);
    window.addEventListener("keydown", onKeyDown);
    inputRef.current?.focus();
    return () => {
      media.removeEventListener("change", applyTheme);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!trimmed || saving) return;
    setSaving(true);
    setError(null);

    try {
      if (effectiveMode === "link") {
        const url = /^https?:\/\//i.test(trimmed)
          ? trimmed
          : `https://${trimmed}`;
        await createLink({
          title: deriveTitleFromUrl(url),
          url,
          category: "General",
        });
        await window.desktopApi?.quickCaptureSaved("link");
      } else {
        await createTask({
          title: trimmed,
          dueLabel: todayIso(),
          status: "todo",
        });
        await window.desktopApi?.quickCaptureSaved("task");
      }
      setText("");
      setMode("task");
      await window.desktopApi?.hideQuickCapture();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex h-svh w-full items-start justify-center bg-transparent p-5">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full overflow-hidden rounded-2xl border border-black/12 bg-background shadow-[0_8px_18px_rgba(0,0,0,0.2)] dark:border-white/15 dark:bg-[#191d24]"
      >
        <div className="flex items-center gap-3 px-4 py-3.5">
          <span
            className={cn(
              "flex size-8 shrink-0 items-center justify-center rounded-xl transition-colors",
              effectiveMode === "link"
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                : "bg-[#6b8fd4]/15 text-[#4f72b5] dark:bg-[#9eb7e5]/15 dark:text-[#9eb7e5]"
            )}
          >
            {effectiveMode === "link" ? (
              <Link2 className="size-4" />
            ) : (
              <CheckSquare className="size-4" />
            )}
          </span>
          <input
            ref={inputRef}
            autoFocus
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (error) setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Tab") {
                e.preventDefault();
                setMode((m) => (m === "task" ? "link" : "task"));
              }
            }}
            placeholder={
              mode === "link"
                ? "Paste URL to save…"
                : "Capture a task or paste a link…"
            }
            className="min-w-0 flex-1 bg-transparent text-[15.5px] font-medium text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground/55"
          />
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setMode((m) => (m === "task" ? "link" : "task"))}
            className="shrink-0 cursor-pointer rounded-md bg-foreground/[0.06] px-2 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground dark:bg-white/[0.07]"
          >
            {effectiveMode === "link" ? "Link" : "Task"}
          </button>
        </div>

        {error && (
          <div className="border-t border-border/50 px-4 py-2 text-[11px] font-medium text-destructive">
            {error}
          </div>
        )}
      </form>
    </div>
  );
}
