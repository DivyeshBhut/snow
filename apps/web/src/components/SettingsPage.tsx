import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Download, Loader2, LogOut, RotateCcw, Upload } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import type { MotionLevel, Theme, UiSize } from "@/App";
import { FixtureProfilesSettings } from "@/components/FixtureProfilesSettings";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  backupDataSchema,
  exportBackup,
  importBackup,
  type BackupData,
} from "@/lib/backupApi";
import { apiUrl } from "@/lib/http";
import { clearLayoutStorage } from "@/lib/storage";
import { cn } from "@/lib/utils";

const healthSchema = z.object({
  status: z.string(),
  database: z.string().optional(),
});

type DatabaseStatus = "checking" | "connected" | "unavailable";

interface SettingsPageProps {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
  motion: MotionLevel;
  onMotionChange: (motion: MotionLevel) => void;
  uiSize: UiSize;
  onUiSizeChange: (size: UiSize) => void;
  translucentSidebar: boolean;
  onTranslucentSidebarChange: (enabled: boolean) => void;
}

const THEME_OPTIONS: { id: Theme; label: string }[] = [
  { id: "system", label: "System" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

const MOTION_OPTIONS: { id: MotionLevel; label: string }[] = [
  { id: "high", label: "Smooth" },
  { id: "low", label: "Reduced" },
];

const UI_SIZE_OPTIONS: { id: UiSize; label: string }[] = [
  { id: "compact", label: "Compact" },
  { id: "default", label: "Default" },
  { id: "large", label: "Large" },
];

function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex h-8 shrink-0 items-center rounded-lg border border-border/70 bg-muted/60 p-0.5"
    >
      {options.map((option) => {
        const active = value === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.id)}
            className={cn(
              "h-7 cursor-pointer rounded-md px-3 text-xs font-medium transition-colors",
              active
                ? "bg-background text-foreground shadow-2xs ring-1 ring-border/60"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function ToggleSwitch({
  id,
  label,
  checked,
  onCheckedChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        checked ? "bg-primary" : "bg-muted-foreground/30"
      )}
    >
      <span
        className={cn(
          "pointer-events-none block size-4 rounded-full bg-background shadow-sm transition-transform",
          checked ? "translate-x-4" : "translate-x-0.5"
        )}
      />
    </button>
  );
}

function DatabaseStatusBadge({ status }: { status: DatabaseStatus }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "gap-1.5 text-xs",
        status === "connected" &&
          "border-[#82CB97] bg-[#E1F3E6] text-[#05972E] dark:border-[#05972E]/50 dark:bg-[#05972E]/20 dark:text-[#6EE795]",
        status === "unavailable" &&
          "border-destructive/40 bg-destructive/10 text-destructive",
        status === "checking" && "text-muted-foreground"
      )}
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          status === "connected" && "bg-[#05972E] dark:bg-[#6EE795]",
          status === "unavailable" && "bg-destructive",
          status === "checking" && "animate-pulse bg-muted-foreground"
        )}
      />
      {status === "checking"
        ? "Checking"
        : status === "connected"
          ? "Connected"
          : "Unavailable"}
    </Badge>
  );
}

export function SettingsPage({
  theme,
  onThemeChange,
  motion,
  onMotionChange,
  uiSize,
  onUiSizeChange,
  translucentSidebar,
  onTranslucentSidebarChange,
}: SettingsPageProps) {
  const desktopApi =
    typeof window !== "undefined" ? window.desktopApi : undefined;
  const [desktopPrefs, setDesktopPrefs] = useState({
    closeToTray: true,
    openAtLogin: false,
  });

  useEffect(() => {
    if (!desktopApi) return;
    let active = true;
    void desktopApi.getDesktopPrefs().then((prefs) => {
      if (active) setDesktopPrefs(prefs);
    });
    return () => {
      active = false;
    };
  }, [desktopApi]);

  async function updateDesktopPrefs(
    patch: Partial<{ closeToTray: boolean; openAtLogin: boolean }>
  ) {
    if (!desktopApi) return;
    setDesktopPrefs((prev) => ({ ...prev, ...patch }));
    try {
      const saved = await desktopApi.setDesktopPrefs(patch);
      setDesktopPrefs(saved);
    } catch {
      toast.error("Failed to save desktop preferences");
    }
  }
  const [databaseStatus, setDatabaseStatus] =
    useState<DatabaseStatus>("checking");
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [pendingBackup, setPendingBackup] = useState<BackupData | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleExport() {
    if (exporting) return;
    try {
      setExporting(true);
      const data = await exportBackup();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `utility-backup-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      toast.success(
        `Exported ${data.links.length} links and ${data.servers.length} servers`
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to export backup"
      );
    } finally {
      setExporting(false);
    }
  }

  async function handleFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    try {
      const parsed = backupDataSchema.parse(JSON.parse(await file.text()));
      setPendingBackup(parsed);
    } catch {
      toast.error("Invalid backup JSON file");
    }
  }

  async function confirmImport(mode: "merge" | "replace") {
    if (!pendingBackup || importing) return;
    try {
      setImporting(true);
      const res = await importBackup(pendingBackup, mode);
      setPendingBackup(null);
      toast.success(
        `Imported ${res.importedLinks} links and ${res.importedServers} servers`
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to import backup"
      );
    } finally {
      setImporting(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    fetch(apiUrl("/api/health"))
      .then(async (res) => healthSchema.parse(await res.json()))
      .then((health) => {
        if (!cancelled) {
          setDatabaseStatus(
            health.database === "connected" ? "connected" : "unavailable"
          );
        }
      })
      .catch(() => {
        if (!cancelled) setDatabaseStatus("unavailable");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const endpointOrigin =
    desktopApi?.apiBaseUrl ||
    (typeof window !== "undefined"
      ? window.location.origin
      : "http://127.0.0.1");

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-foreground">
          Settings
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Workspace preferences, data backups, and system health.
        </p>
      </div>

      <section className="space-y-2">
        <h2 className="px-1 text-xs font-medium tracking-wider text-muted-foreground uppercase">
          Workspace
        </h2>
        <div className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-sm font-medium text-foreground">
                Appearance
              </div>
              <div className="text-xs text-muted-foreground">
                Choose system, light, or dark theme.
              </div>
            </div>
            <SegmentedControl
              label="Theme appearance"
              options={THEME_OPTIONS}
              value={theme}
              onChange={onThemeChange}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-sm font-medium text-foreground">
                Animations
              </div>
              <div className="text-xs text-muted-foreground">
                Control UI transitions and motion effects.
              </div>
            </div>
            <SegmentedControl
              label="Motion level"
              options={MOTION_OPTIONS}
              value={motion}
              onChange={onMotionChange}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-sm font-medium text-foreground">
                UI Size
              </div>
              <div className="text-xs text-muted-foreground">
                Adjust overall interface density and scale.
              </div>
            </div>
            <SegmentedControl
              label="UI size"
              options={UI_SIZE_OPTIONS}
              value={uiSize}
              onChange={onUiSizeChange}
            />
          </div>

          {desktopApi && (
            <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
              <div>
                <div className="text-sm font-medium text-foreground">
                  Translucent Sidebar
                </div>
                <div className="text-xs text-muted-foreground">
                  Apply Windows Acrylic blur behind the navigation rail.
                </div>
              </div>
              <ToggleSwitch
                id="translucent-sidebar"
                label="Translucent Sidebar"
                checked={translucentSidebar}
                onCheckedChange={onTranslucentSidebarChange}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-sm font-medium text-foreground">
                Panel layout
              </div>
              <div className="text-xs text-muted-foreground">
                Restore default split sizes, expanded panes, and selections.
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0 gap-1.5"
              onClick={() => {
                clearLayoutStorage();
                toast.success("Panel layout reset to defaults");
              }}
            >
              <RotateCcw className="size-3.5" />
              Reset layout
            </Button>
          </div>
        </div>
      </section>

      {desktopApi && (
        <section className="space-y-2">
          <h2 className="px-1 text-xs font-medium tracking-wider text-muted-foreground uppercase">
            Desktop
          </h2>
          <div className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
              <div>
                <div className="text-sm font-medium text-foreground">
                  Close to system tray
                </div>
                <div className="text-xs text-muted-foreground">
                  Keep Utility running in the tray when you close the window.
                </div>
              </div>
              <ToggleSwitch
                id="close-to-tray"
                label="Close to system tray"
                checked={desktopPrefs.closeToTray}
                onCheckedChange={(checked) =>
                  void updateDesktopPrefs({ closeToTray: checked })
                }
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
              <div>
                <div className="text-sm font-medium text-foreground">
                  Open at login
                </div>
                <div className="text-xs text-muted-foreground">
                  Launch Utility automatically when you sign in.
                </div>
              </div>
              <ToggleSwitch
                id="open-at-login"
                label="Open at login"
                checked={desktopPrefs.openAtLogin}
                onCheckedChange={(checked) =>
                  void updateDesktopPrefs({ openAtLogin: checked })
                }
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
              <div>
                <div className="text-sm font-medium text-foreground">
                  Quit application
                </div>
                <div className="text-xs text-muted-foreground">
                  Fully exit Utility and stop its background tray process.
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0 gap-1.5"
                onClick={() => void desktopApi.quitApp()}
              >
                <LogOut className="size-3.5" />
                Quit Utility
              </Button>
            </div>
          </div>
        </section>
      )}

      <FixtureProfilesSettings />

      <section className="space-y-2">
        <h2 className="px-1 text-xs font-medium tracking-wider text-muted-foreground uppercase">
          Backup &amp; Restore
        </h2>
        <div className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-sm font-medium text-foreground">
                Export workspace
              </div>
              <div className="text-xs text-muted-foreground">
                Download Links, folder order, and Server configs (passwords
                excluded).
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleExport()}
              disabled={exporting}
              className="gap-1.5"
            >
              {exporting ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Download className="size-3.5" />
              )}
              {exporting ? "Exporting..." : "Export JSON"}
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-sm font-medium text-foreground">
                Import backup
              </div>
              <div className="text-xs text-muted-foreground">
                Merge new entries or replace your current workspace from JSON.
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={importing}
              className="gap-1.5"
            >
              <Upload className="size-3.5" />
              Import JSON
            </Button>
          </div>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="px-1 text-xs font-medium tracking-wider text-muted-foreground uppercase">
          System
        </h2>
        <div className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-2xs">
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <span className="text-sm font-medium text-foreground">
              Database status
            </span>
            <DatabaseStatusBadge status={databaseStatus} />
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <span className="text-sm text-muted-foreground">Endpoint</span>
            <span className="font-mono text-xs text-foreground">
              {endpointOrigin}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <span className="text-sm text-muted-foreground">Storage</span>
            <span className="font-mono text-xs text-foreground">
              SQLite · utility.db
            </span>
          </div>
        </div>
      </section>

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="sr-only"
        onChange={(event) => void handleFileSelected(event)}
      />

      <AlertDialog
        open={pendingBackup !== null}
        onOpenChange={(open) => !open && !importing && setPendingBackup(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Import backup</AlertDialogTitle>
            <AlertDialogDescription>
              Found{" "}
              <span className="font-semibold text-foreground">
                {pendingBackup?.links.length ?? 0} links
              </span>{" "}
              and{" "}
              <span className="font-semibold text-foreground">
                {pendingBackup?.servers.length ?? 0} servers
              </span>
              . Choose whether to merge new items into your workspace or replace
              everything.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-wrap gap-2">
            <AlertDialogCancel disabled={importing}>Cancel</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={importing}
              onClick={() => void confirmImport("replace")}
            >
              {importing ? "Importing..." : "Replace all"}
            </Button>
            <Button
              type="button"
              disabled={importing}
              onClick={() => void confirmImport("merge")}
            >
              {importing ? "Importing..." : "Merge new"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
