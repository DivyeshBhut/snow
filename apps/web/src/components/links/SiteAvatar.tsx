import { useEffect, useState } from "react";
import { cn, formatHostname } from "@/lib/utils";
import { getFaviconUrl } from "./urlUtils";

export function SiteAvatar({ url, title }: { url: string; title: string }) {
  const [failed, setFailed] = useState(false);
  const favicon = getFaviconUrl(url);
  const initials = (title.trim() || formatHostname(url))
    .slice(0, 2)
    .toUpperCase();

  useEffect(() => {
    setFailed(false);
  }, [url]);

  const showFavicon = Boolean(favicon && !failed);

  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/60 text-[11px] font-medium",
        showFavicon
          ? "bg-white dark:border-white/15 dark:bg-zinc-100"
          : "bg-muted/60 text-muted-foreground"
      )}
    >
      {showFavicon && favicon ? (
        <img
          src={favicon}
          alt=""
          onError={() => setFailed(true)}
          className="size-4.5 rounded-[3px] object-contain"
        />
      ) : (
        initials
      )}
    </span>
  );
}
