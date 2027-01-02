import { lazy, Suspense, useEffect, useState } from "react";
import { ChevronRight, Menu } from "lucide-react";
import { AppSidebar, type ActiveMenu } from "@/components/AppSidebar";
import { CommandPalette } from "@/components/CommandPalette";
import {
  SETTINGS_SECTION_META,
  type SettingsSection,
} from "@/components/settingsNavigation";
import { WindowControls } from "@/components/WindowControls";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { isActiveMenu, parseMenuHash } from "@/lib/menu";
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
const SettingsPage = lazy(() =>
  import("@/components/SettingsPage").then((m) => ({
    default: m.SettingsPage,
  }))
);
const TaskPage = lazy(() =>
  import("@/components/TaskPage").then((m) => ({
    default: m.TaskPage,
  }))
);
const WorklogPage = lazy(() =>
  import("@/components/WorklogPage").then((m) => ({
    default: m.WorklogPage,
  }))
);

export type Theme = "system" | "light" | "dark";
export type MotionLevel = "low" | "high";
export type UiSize = "compact" | "default" | "large";

const PAGE_TITLES: Record<ActiveMenu, string> = {
  links: "Links",
  "json-diff": "JSON Diff",
  todo: "Task",
  worklog: "Worklog",
  settings: "Settings",
};

function isTheme(value: string | null): value is Theme {
  return value === "system" || value === "dark" || value === "light";
}

function isMotionLevel(value: string | null): value is MotionLevel {
  return value === "low" || value === "high";
}

function isUiSize(value: string | null): value is UiSize {
  return value === "compact" || value === "default" || value === "large";
}

function getInitialTheme(): Theme {
  if (typeof window === "undefined") return "system";
  const saved = readStoredString("theme");
  return isTheme(saved) ? saved : "system";
}

function getInitialMotion(): MotionLevel {
  if (typeof window === "undefined") return "high";
  const saved = readStoredString("utility.motion");
  return isMotionLevel(saved) ? saved : "high";
}

function getInitialUiSize(): UiSize {
  if (typeof window === "undefined") return "default";
  const saved = readStoredString("utility.uiSize");
  return isUiSize(saved) ? saved : "default";
}

function getInitialTranslucentSidebar(): boolean {
  if (typeof window === "undefined") return true;
  const saved = readStoredString("utility.translucentSidebar");
  return saved === null ? true : saved === "true";
}

function getInitialMenu(): ActiveMenu {
  if (typeof window === "undefined") return "links";
  const fromHash = parseMenuHash(window.location.hash);
  if (fromHash) return fromHash;
  const saved = readStoredString("utility.activeMenu");
  return isActiveMenu(saved) ? saved : "links";
}

export function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [motion, setMotion] = useState<MotionLevel>(getInitialMotion);
  const [uiSize, setUiSize] = useState<UiSize>(getInitialUiSize);
  const [translucentSidebar, setTranslucentSidebar] = useState<boolean>(
    getInitialTranslucentSidebar
  );
  const [activeMenu, setActiveMenu] = useState<ActiveMenu>(getInitialMenu);
  const [previousMenu, setPreviousMenu] = useState<Exclude<ActiveMenu, "settings">>(
    () => {
      const initial = getInitialMenu();
      return initial === "settings" ? "links" : initial;
    }
  );
  const [settingsSection, setSettingsSection] =
    useState<SettingsSection>("appearance");
  const [paletteOpen, setPaletteOpen] = useState(false);

  function selectMenu(next: ActiveMenu) {
    if (next === "settings" && activeMenu !== "settings") {
      setPreviousMenu(activeMenu);
    } else if (next !== "settings") {
      setPreviousMenu(next);
    }
    setActiveMenu(next);
  }
  const [sidebarExpanded, setSidebarExpanded] = useState(
    () => readStoredString("utility.sidebar.expanded") === "true"
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [headerActionsEl, setHeaderActionsEl] =
    useState<HTMLDivElement | null>(null);

  useEffect(() => {
    writeStoredValue("utility.sidebar.expanded", String(sidebarExpanded));
  }, [sidebarExpanded]);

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
    writeStoredValue("theme", theme);

    if (theme !== "system") return;
    media.addEventListener("change", applyTheme);
    return () => media.removeEventListener("change", applyTheme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.motion = motion;
    writeStoredValue("utility.motion", motion);
  }, [motion]);

  useEffect(() => {
    document.documentElement.dataset.uiSize = uiSize;
    writeStoredValue("utility.uiSize", uiSize);
  }, [uiSize]);

  useEffect(() => {
    const supported = window.desktopApi?.supportsTranslucentSidebar ?? false;
    const effective = supported && translucentSidebar;
    document.documentElement.classList.toggle("translucent-sidebar", effective);
    writeStoredValue("utility.translucentSidebar", String(translucentSidebar));
    void window.desktopApi?.setTranslucentSidebar(effective);
  }, [translucentSidebar]);

  useEffect(() => {
    const unsubscribe = window.desktopApi?.onQuickCaptureSaved?.((kind) => {
      window.dispatchEvent(new Event("snow:data-imported"));
      window.dispatchEvent(
        new CustomEvent("snow:quick-capture-saved", { detail: kind })
      );
    });
    return () => {
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === "k") {
          event.preventDefault();
          setPaletteOpen((prev) => !prev);
        } else if (key === "b") {
          event.preventDefault();
          setSidebarExpanded((prev) => !prev);
        }
      }
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  return (
    <TooltipProvider>
      <div className="flex h-svh w-full overflow-hidden bg-[var(--window)] md:p-1.5 md:pl-0">
        <AppSidebar
          activeMenu={activeMenu}
          onSelectMenu={selectMenu}
          settingsSection={settingsSection}
          onSelectSettingsSection={setSettingsSection}
          onCloseSettings={() => setActiveMenu(previousMenu)}
          expanded={sidebarExpanded}
          onToggleExpand={() => setSidebarExpanded((prev) => !prev)}
          mobileOpen={mobileNavOpen}
          onMobileOpenChange={setMobileNavOpen}
        />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-background md:rounded-xl md:ring-1 md:ring-black/5 dark:md:ring-white/10">
          <header
            className={cn(
              "app-drag flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border/60 bg-background px-5 sm:px-6",
              (activeMenu === "todo" || activeMenu === "worklog") && "hidden"
            )}
          >
            <div className="flex h-full min-w-0 flex-1 items-center gap-2.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open navigation"
                className="app-no-drag -ml-2 size-8 md:hidden"
              >
                <Menu className="size-4" />
              </Button>
              <Separator orientation="vertical" className="mr-1 h-4 md:hidden" />
              <nav
                aria-label="Breadcrumb"
                className="flex shrink-0 items-center gap-1.5 text-base leading-none font-semibold tracking-tight whitespace-nowrap"
              >
                {activeMenu === "settings" ? (
                  <>
                    <span className="text-muted-foreground font-medium">
                      Settings
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                    <span className="text-foreground">
                      {SETTINGS_SECTION_META[settingsSection].label}
                    </span>
                  </>
                ) : (
                  <span className="text-foreground">
                    {PAGE_TITLES[activeMenu]}
                  </span>
                )}
              </nav>
            </div>

            <div className="app-no-drag flex shrink-0 items-center gap-2">
              <div
                ref={setHeaderActionsEl}
                className="flex items-center gap-2 empty:hidden"
              />
              <WindowControls />
            </div>
          </header>

          <main
            className={cn(
              "min-h-0 flex-1",
              activeMenu === "json-diff" ||
                activeMenu === "links" ||
                activeMenu === "todo" ||
                activeMenu === "worklog"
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
              {activeMenu === "todo" ? (
                <TaskPage onOpenMobileNav={() => setMobileNavOpen(true)} />
              ) : activeMenu === "worklog" ? (
                <WorklogPage
                  onOpenMobileNav={() => setMobileNavOpen(true)}
                  onOpenJiraSettings={() => {
                    setSettingsSection("jira");
                    selectMenu("settings");
                  }}
                />
              ) : activeMenu === "links" ? (
                <LinksPage headerActionsContainer={headerActionsEl} />
              ) : activeMenu === "json-diff" ? (
                <JsonDiffPage headerActionsContainer={headerActionsEl} />
              ) : (
                <SettingsPage
                  section={settingsSection}
                  theme={theme}
                  onThemeChange={setTheme}
                  motion={motion}
                  onMotionChange={setMotion}
                  uiSize={uiSize}
                  onUiSizeChange={setUiSize}
                  translucentSidebar={translucentSidebar}
                  onTranslucentSidebarChange={setTranslucentSidebar}
                />
              )}
            </Suspense>
          </main>
        </div>
      </div>
      <Toaster theme={theme} position="bottom-center" />
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        theme={theme}
        onSelectMenu={selectMenu}
        onSelectTheme={setTheme}
      />
    </TooltipProvider>
  );
}

export default App;
