import { useEffect, useState } from "react";
import { Copy, Minus, Square, X } from "lucide-react";

export function WindowControls() {
  const api = typeof window !== "undefined" ? window.desktopApi : undefined;
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (!api) return;
    let active = true;
    const sync = () => {
      void api.isWindowMaximized().then((value) => {
        if (active) setIsMaximized(value);
      });
    };
    sync();
    window.addEventListener("resize", sync);
    return () => {
      active = false;
      window.removeEventListener("resize", sync);
    };
  }, [api]);

  if (!api) return null;

  const buttonClass =
    "flex size-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground";

  return (
    <div className="app-no-drag flex items-center gap-0.5 pl-1">
      <button
        type="button"
        aria-label="Minimize window"
        title="Minimize"
        className={buttonClass}
        onClick={() => void api.minimizeWindow()}
      >
        <Minus className="size-3.5" />
      </button>
      <button
        type="button"
        aria-label={isMaximized ? "Restore window" : "Maximize window"}
        title={isMaximized ? "Restore" : "Maximize"}
        className={buttonClass}
        onClick={() => {
          void api.toggleMaximizeWindow().then(setIsMaximized);
        }}
      >
        {isMaximized ? (
          <Copy className="size-3" />
        ) : (
          <Square className="size-3" />
        )}
      </button>
      <button
        type="button"
        aria-label="Close window"
        title="Close"
        className="flex size-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive hover:text-destructive-foreground"
        onClick={() => void api.closeWindow()}
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
