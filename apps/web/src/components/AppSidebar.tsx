import type { ReactElement } from "react";
import {
  ArrowLeft,
  CheckSquare,
  FileJson,
  Link2,
  PanelLeft,
  Server,
  Settings,
  Snowflake,
} from "lucide-react";
import {
  SETTINGS_SECTIONS,
  SettingsSectionIcon,
  type SettingsSection,
} from "@/components/settingsNavigation";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { HoverTooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export type ActiveMenu = "links" | "servers" | "json-diff" | "todo" | "settings";

interface AppSidebarProps {
  activeMenu: ActiveMenu;
  onSelectMenu: (menu: ActiveMenu) => void;
  settingsSection?: SettingsSection;
  onSelectSettingsSection?: (section: SettingsSection) => void;
  onCloseSettings?: () => void;
  expanded?: boolean;
  onToggleExpand?: () => void;
  mobileOpen?: boolean;
  onMobileOpenChange?: (open: boolean) => void;
}

const TOP_ITEMS: ReadonlyArray<{
  id: ActiveMenu;
  label: string;
  icon: typeof Link2;
}> = [
  { id: "links", label: "Links", icon: Link2 },
  { id: "servers", label: "Servers", icon: Server },
  { id: "json-diff", label: "JSON Diff", icon: FileJson },
  { id: "todo", label: "Task", icon: CheckSquare },
];

function RailTooltip({
  label,
  disabled,
  children,
}: {
  label: string;
  disabled: boolean;
  children: ReactElement;
}) {
  if (disabled) return children;
  return (
    <HoverTooltip label={label} side="right">
      {children}
    </HoverTooltip>
  );
}

function BrandMark() {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <Snowflake className="size-7 shrink-0 text-[#9eb7e5] stroke-[2.2]" />
      <span className="truncate text-sm font-semibold tracking-tight text-white">
        Snow
      </span>
    </div>
  );
}

export function AppSidebar({
  activeMenu,
  onSelectMenu,
  settingsSection = "appearance",
  onSelectSettingsSection,
  onCloseSettings,
  expanded = false,
  onToggleExpand,
  mobileOpen = false,
  onMobileOpenChange,
}: AppSidebarProps) {
  const isSettingsOpen = activeMenu === "settings";
  const hasDesktopApi =
    typeof window !== "undefined" && Boolean(window.desktopApi);
  const visibleSettingsSections = SETTINGS_SECTIONS.filter(
    (item) => !item.desktopOnly || hasDesktopApi
  );

  function selectMobile(menu: ActiveMenu) {
    onSelectMenu(menu);
    onMobileOpenChange?.(false);
  }

  return (
    <>
      {/* Desktop Obsidian Rail (collapsible / expandable) */}
      <aside
        aria-label="Primary navigation"
        className={cn(
          "hidden shrink-0 flex-col justify-between bg-transparent py-5 select-none transition-[width] duration-200 md:flex",
          expanded ? "w-52 px-3" : "w-16 items-center"
        )}
      >
        <div
          className={cn(
            "flex flex-col gap-6",
            expanded ? "w-full" : "items-center"
          )}
        >
          <div
            className={cn(
              "flex h-10 w-full items-center",
              expanded ? "justify-between px-2" : "justify-center"
            )}
          >
            {expanded && <BrandMark />}

            {onToggleExpand && (
              <RailTooltip label="Toggle sidebar (Ctrl+B)" disabled={expanded}>
                <button
                  type="button"
                  onClick={onToggleExpand}
                  aria-label="Toggle sidebar"
                  aria-expanded={expanded}
                  className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/10 hover:text-zinc-100"
                >
                  <PanelLeft className="size-4" />
                </button>
              </RailTooltip>
            )}
          </div>

          <nav
            className={cn(
              "flex flex-col gap-2",
              expanded ? "w-full" : "items-center"
            )}
          >
            {isSettingsOpen ? (
              <>
                {expanded && (
                  <div className="px-3 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Settings
                  </div>
                )}

                {visibleSettingsSections.map((item) => {
                  const isActive = settingsSection === item.id;
                  return (
                    <RailTooltip
                      key={item.id}
                      label={item.label}
                      disabled={expanded}
                    >
                      <button
                        type="button"
                        aria-label={item.label}
                        aria-current={isActive ? "page" : undefined}
                        onClick={() => onSelectSettingsSection?.(item.id)}
                        className={cn(
                          "flex h-10 cursor-pointer items-center rounded-xl transition-all",
                          expanded
                            ? "w-full gap-3 px-3 text-sm font-medium"
                            : "w-10 justify-center",
                          isActive
                            ? "bg-[#9eb7e5] text-[#16181c] shadow-sm"
                            : "text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
                        )}
                      >
                        <SettingsSectionIcon
                          id={item.id}
                          className="size-[18px] shrink-0 stroke-[1.8]"
                        />
                        {expanded && (
                          <span className="truncate">{item.label}</span>
                        )}
                      </button>
                    </RailTooltip>
                  );
                })}
              </>
            ) : (
              TOP_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeMenu === item.id;
                return (
                  <RailTooltip
                    key={item.id}
                    label={item.label}
                    disabled={expanded}
                  >
                    <button
                      type="button"
                      aria-label={item.label}
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => onSelectMenu(item.id)}
                      className={cn(
                        "flex h-10 cursor-pointer items-center rounded-xl transition-all",
                        expanded
                          ? "w-full gap-3 px-3 text-sm font-medium"
                          : "w-10 justify-center",
                        isActive
                          ? "bg-[#9eb7e5] text-[#16181c] shadow-sm"
                          : "text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
                      )}
                    >
                      <Icon className="size-[18px] shrink-0 stroke-[1.8]" />
                      {expanded && (
                        <span className="truncate">{item.label}</span>
                      )}
                    </button>
                  </RailTooltip>
                );
              })
            )}
          </nav>
        </div>

        <div
          className={cn(
            "flex flex-col gap-2",
            expanded ? "w-full border-t border-white/10 pt-3" : "items-center"
          )}
        >
          {isSettingsOpen ? (
            onCloseSettings && (
              <RailTooltip label="Back" disabled={expanded}>
                <button
                  type="button"
                  aria-label="Back"
                  onClick={onCloseSettings}
                  className={cn(
                    "flex h-9 cursor-pointer items-center rounded-xl text-zinc-300 transition-colors hover:bg-white/10 hover:text-zinc-100",
                    expanded
                      ? "w-full gap-3 px-3 text-sm font-medium"
                      : "w-9 justify-center"
                  )}
                >
                  <ArrowLeft className="size-[17px] shrink-0 stroke-[1.8]" />
                  {expanded && <span className="truncate">Back</span>}
                </button>
              </RailTooltip>
            )
          ) : (
            <RailTooltip label="Settings" disabled={expanded}>
              <button
                type="button"
                aria-label="Settings"
                onClick={() => onSelectMenu("settings")}
                className={cn(
                  "flex h-9 cursor-pointer items-center rounded-xl text-zinc-400 transition-colors hover:bg-white/10 hover:text-zinc-100",
                  expanded
                    ? "w-full gap-3 px-3 text-sm font-medium"
                    : "w-9 justify-center"
                )}
              >
                <Settings className="size-[17px] shrink-0 stroke-[1.8]" />
                {expanded && <span className="truncate">Settings</span>}
              </button>
            </RailTooltip>
          )}
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <SheetContent
          side="left"
          className="w-64 border-white/10 bg-[#16181c] p-4 text-zinc-100"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Navigation</SheetTitle>
            <SheetDescription>Switch between workspace tools</SheetDescription>
          </SheetHeader>
          <div className="mb-6 flex items-center px-2 pt-1">
            <BrandMark />
          </div>

          <nav className="flex flex-col gap-1.5">
            {isSettingsOpen ? (
              <>
                <div className="px-3 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Settings
                </div>
                {visibleSettingsSections.map((item) => {
                  const isActive = settingsSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectSettingsSection?.(item.id);
                        onMobileOpenChange?.(false);
                      }}
                      className={cn(
                        "flex h-10 cursor-pointer items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors",
                        isActive
                          ? "bg-[#9eb7e5] text-[#16181c]"
                          : "text-zinc-300 hover:bg-white/10 hover:text-white"
                      )}
                    >
                      <SettingsSectionIcon id={item.id} className="size-4" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </>
            ) : (
              TOP_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeMenu === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectMobile(item.id)}
                    className={cn(
                      "flex h-10 cursor-pointer items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors",
                      isActive
                        ? "bg-[#9eb7e5] text-[#16181c]"
                        : "text-zinc-300 hover:bg-white/10 hover:text-white"
                    )}
                  >
                    <Icon className="size-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })
            )}
          </nav>

          <div className="mt-auto border-t border-white/10 pt-3">
            {isSettingsOpen ? (
              onCloseSettings && (
                <button
                  type="button"
                  onClick={() => {
                    onCloseSettings();
                    onMobileOpenChange?.(false);
                  }}
                  className="flex h-10 w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <ArrowLeft className="size-4" />
                  <span>Back</span>
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={() => selectMobile("settings")}
                className="flex h-10 w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-sm font-medium text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
              >
                <Settings className="size-4" />
                <span>Settings</span>
              </button>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
