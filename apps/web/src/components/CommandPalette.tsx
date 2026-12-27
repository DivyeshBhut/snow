import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckSquare,
  ExternalLink,
  FileJson,
  Folder,
  Link2,
  Moon,
  Search,
  Server as ServerIcon,
  Settings,
  Sun,
} from "lucide-react";
import type { Theme } from "@/App";
import type { ActiveMenu } from "@/components/AppSidebar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { listLinks, type Link } from "@/lib/linksApi";
import { listServers, type Server } from "@/lib/serversApi";
import { writeStoredValue } from "@/lib/storage";
import { cn, formatHostname } from "@/lib/utils";

interface CommandItem {
  id: string;
  group: "Pages" | "Servers" | "Folders" | "Links" | "Preferences";
  label: string;
  subtitle?: string;
  keywords: string;
  icon: typeof Link2;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  theme: Theme;
  onSelectMenu: (menu: ActiveMenu) => void;
  onSelectTheme: (theme: Theme) => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  theme,
  onSelectMenu,
  onSelectTheme,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [links, setLinks] = useState<Link[]>([]);
  const [servers, setServers] = useState<Server[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    let cancelled = false;
    setLoading(true);
    Promise.allSettled([listLinks(), listServers()])
      .then(([linksRes, serversRes]) => {
        if (cancelled) return;
        if (linksRes.status === "fulfilled") setLinks(linksRes.value);
        if (serversRes.status === "fulfilled") setServers(serversRes.value);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const closeAndRun = (fn: () => void) => {
      onOpenChange(false);
      fn();
    };

    const pageItems: CommandItem[] = [
      {
        id: "page-links",
        group: "Pages",
        label: "Go to Links",
        keywords: "links bookmarks urls folders",
        icon: Link2,
        onSelect: () => closeAndRun(() => onSelectMenu("links")),
      },
      {
        id: "page-servers",
        group: "Pages",
        label: "Go to Servers",
        keywords: "servers ssh commands terminal",
        icon: ServerIcon,
        onSelect: () => closeAndRun(() => onSelectMenu("servers")),
      },
      {
        id: "page-json-diff",
        group: "Pages",
        label: "Go to JSON Diff",
        keywords: "json diff compare format",
        icon: FileJson,
        onSelect: () => closeAndRun(() => onSelectMenu("json-diff")),
      },
      {
        id: "page-todo",
        group: "Pages",
        label: "Go to Todo",
        keywords: "todo tasks kanban board daily focus",
        icon: CheckSquare,
        onSelect: () => closeAndRun(() => onSelectMenu("todo")),
      },
      {
        id: "page-settings",
        group: "Pages",
        label: "Go to Settings",
        keywords: "settings theme backup export import database",
        icon: Settings,
        onSelect: () => closeAndRun(() => onSelectMenu("settings")),
      },
    ];

    const resolvedDark =
      theme === "dark" ||
      (theme === "system" &&
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);

    const prefItems: CommandItem[] = [
      {
        id: "pref-theme",
        group: "Preferences",
        label: resolvedDark ? "Switch to Light theme" : "Switch to Dark theme",
        keywords: "theme appearance dark light system mode",
        icon: resolvedDark ? Sun : Moon,
        onSelect: () =>
          closeAndRun(() => onSelectTheme(resolvedDark ? "light" : "dark")),
      },
    ];

    const serverItems: CommandItem[] = servers.map((server) => ({
      id: `server-${server.id}`,
      group: "Servers",
      label: server.name,
      subtitle: `${server.username}@${server.host}:${server.port}`,
      keywords: `server ${server.name} ${server.host} ${server.username}`,
      icon: ServerIcon,
      onSelect: () =>
        closeAndRun(() => {
          writeStoredValue("utility.servers.selectedId", String(server.id));
          window.dispatchEvent(
            new CustomEvent("utility:select-server", { detail: server.id })
          );
          onSelectMenu("servers");
        }),
    }));

    const seenFolders = new Set<string>();
    const folderItems: CommandItem[] = [];
    for (const link of links) {
      const folder = link.category.trim() || "General";
      if (seenFolders.has(folder)) continue;
      seenFolders.add(folder);
      folderItems.push({
        id: `folder-${folder}`,
        group: "Folders",
        label: folder,
        subtitle: "Open folder in Links",
        keywords: `folder category ${folder}`,
        icon: Folder,
        onSelect: () =>
          closeAndRun(() => {
            writeStoredValue("utility.links.activeFolder", folder);
            window.dispatchEvent(
              new CustomEvent("utility:select-folder", { detail: folder })
            );
            onSelectMenu("links");
          }),
      });
    }

    const linkItems: CommandItem[] = links.map((link) => ({
      id: `link-${link.id}`,
      group: "Links",
      label: link.title,
      subtitle: `${link.category.trim() || "General"} · ${formatHostname(link.url)}`,
      keywords: `link ${link.title} ${link.url} ${link.category}`,
      icon: ExternalLink,
      onSelect: () =>
        closeAndRun(() => {
          window.open(link.url, "_blank", "noopener,noreferrer");
        }),
    }));

    return [
      ...serverItems,
      ...folderItems,
      ...linkItems,
      ...pageItems,
      ...prefItems,
    ];
  }, [links, servers, theme, onOpenChange, onSelectMenu, onSelectTheme]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 20);
    return items
      .filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          (item.subtitle?.toLowerCase().includes(q) ?? false) ||
          item.keywords.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    itemRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (filtered.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filtered.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      filtered[activeIndex]?.onSelect();
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="top-[20%] max-w-lg translate-y-0 gap-0 overflow-hidden rounded-2xl p-0"
      >
        <DialogTitle className="sr-only">Quick Switcher</DialogTitle>
        <DialogDescription className="sr-only">
          Jump to pages, servers, link folders, or open saved links.
        </DialogDescription>
        <div className="flex items-center gap-2.5 border-b border-border/70 px-4 py-3">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Jump to server, link, folder, or page..."
            aria-label="Search commands"
            className="h-7 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Close quick switcher"
            className="hidden cursor-pointer items-center justify-center rounded-full border border-border bg-background/80 px-2 py-0.5 font-mono text-[10px] font-medium tracking-wide text-muted-foreground shadow-2xs transition-colors hover:bg-accent hover:text-foreground sm:inline-flex dark:bg-card/80"
          >
            ESC
          </button>
        </div>
        <div className="max-h-80 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-muted-foreground">
              {loading ? "Loading..." : "No matching links, servers, or pages."}
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.onSelect}
                  className={cn(
                    "flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
                    active
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground hover:bg-accent/50"
                  )}
                >
                  <Icon className="size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{item.label}</div>
                    {item.subtitle && (
                      <div className="truncate text-xs text-muted-foreground">
                        {item.subtitle}
                      </div>
                    )}
                  </div>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {item.group}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
