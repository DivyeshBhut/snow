import { lazy, Suspense, useEffect, useState } from "react";
import { AppSidebar, type ActiveMenu } from "@/components/AppSidebar";
import { CommandPalette } from "@/components/CommandPalette";
import { Separator } from "@/components/ui/separator";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { readStoredString, writeStoredValue } from "@/lib/storage";
import { cn } from "@/lib/utils";

const JsonDiffPage = lazy(() =>
  import("@/components/JsonDiffPage").then((m) => ({
    default: m.JsonDiffPage,
  }))
);
const LinksPage = lazy(() =>
  import("@/components/LinksPage").then((m) => ({ default: m.LinksPage }))
);
const ServersPage = lazy(() =>
  import("@/components/ServersPage").then((m) => ({
    default: m.ServersPage,
  }))
);
const SettingsPage = lazy(() =>
  import("@/components/SettingsPage").then((m) => ({
    default: m.SettingsPage,
  }))
);

export type Theme = "system" | "light" | "dark";

const PAGE_TITLES: Record<ActiveMenu, string> = {
  links: "Links",
  servers: "Servers",
  "json-diff": "JSON Diff",
  settings: "Settings",
};

function getInitialTheme(): Theme {
  if (typeof window === "undefined") return "system";
  const saved = localStorage.getItem("theme");
  if (saved === "system" || saved === "dark" || saved === "light") return saved;
  return "system";
}

function parseMenuHash(hash: string): ActiveMenu | null {
  const raw = hash.replace(/^#/, "");
  if (
    raw === "links" ||
    raw === "servers" ||
    raw === "json-diff" ||
    raw === "settings"
  ) {
    return raw;
  }
  return null;
}

function getInitialMenu(): ActiveMenu {
  if (typeof window === "undefined") return "links";
  const fromHash = parseMenuHash(window.location.hash);
  if (fromHash) return fromHash;
  const saved = readStoredString("utility.activeMenu");
  if (
    saved === "links" ||
    saved === "servers" ||
    saved === "json-diff" ||
    saved === "settings"
  ) {
    return saved;
  }
  return "links";
}

export function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [activeMenu, setActiveMenu] = useState<ActiveMenu>(getInitialMenu);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [headerActionsEl, setHeaderActionsEl] =
    useState<HTMLDivElement | null>(null);

  useEffect(() => {
    writeStoredValue("utility.activeMenu", activeMenu);
    if (typeof window !== "undefined") {
      const nextHash = `#${activeMenu}`;
      if (window.location.hash !== nextHash) {
        window.history.replaceState(null, "", nextHash);
      }
    }
  }, [activeMenu]);

  useEffect(() => {
    function handleHashChange() {
      const next = parseMenuHash(window.location.hash);
      if (next) setActiveMenu(next);
    }
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: dark)");

    function applyTheme() {
      const dark = theme === "dark" || (theme === "system" && media.matches);
      root.classList.toggle("dark", dark);
    }

    applyTheme();
    localStorage.setItem("theme", theme);

    if (theme !== "system") return;
    media.addEventListener("change", applyTheme);
    return () => media.removeEventListener("change", applyTheme);
  }, [theme]);

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  return (
    <TooltipProvider>
      <SidebarProvider>
        <AppSidebar activeMenu={activeMenu} onSelectMenu={setActiveMenu} />
        <SidebarInset className="h-svh overflow-hidden bg-background md:peer-data-[variant=inset]:m-0 md:peer-data-[variant=inset]:mt-2 md:peer-data-[variant=inset]:h-[calc(100svh-0.5rem)] md:peer-data-[variant=inset]:rounded-none md:peer-data-[variant=inset]:rounded-tl-[20px] md:peer-data-[variant=inset]:border-t md:peer-data-[variant=inset]:border-l md:peer-data-[variant=inset]:border-border md:peer-data-[variant=inset]:shadow-none md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-0">
          <header
            className={cn(
              "flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border/70 bg-background px-6",
              activeMenu === "servers" && "md:hidden"
            )}
          >
            <div className="flex h-full min-w-0 flex-1 items-center gap-2">
              <SidebarTrigger className="-ml-2 md:hidden" />
              <Separator orientation="vertical" className="mr-2 h-4 md:hidden" />
              <nav
                aria-label="Breadcrumb"
                className="flex items-center gap-1.5 text-sm leading-none font-medium"
              >
                <span className="text-foreground">
                  {PAGE_TITLES[activeMenu]}
                </span>
              </nav>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <div
                ref={setHeaderActionsEl}
                className="flex items-center gap-2 empty:hidden"
              />
            </div>
          </header>

          <main
            className={cn(
              "min-h-0 flex-1",
              activeMenu === "json-diff" ||
                activeMenu === "links" ||
                activeMenu === "servers"
                ? "overflow-y-auto p-0 lg:overflow-hidden"
                : "overflow-y-auto p-6"
            )}
          >
            <Suspense
              fallback={
                <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
                  Loading...
                </div>
              }
            >
              {activeMenu === "links" ? (
                <LinksPage headerActionsContainer={headerActionsEl} />
              ) : activeMenu === "servers" ? (
                <ServersPage />
              ) : activeMenu === "json-diff" ? (
                <JsonDiffPage headerActionsContainer={headerActionsEl} />
              ) : (
                <SettingsPage theme={theme} onThemeChange={setTheme} />
              )}
            </Suspense>
          </main>
        </SidebarInset>
      </SidebarProvider>
      <Toaster theme={theme} position="top-center" />
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        theme={theme}
        onSelectMenu={setActiveMenu}
        onSelectTheme={setTheme}
      />
    </TooltipProvider>
  );
}

export default App;
