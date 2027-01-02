import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import {
  Copy,
  Download,
  Loader2,
  LogOut,
  RotateCcw,
  Snowflake,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import type { MotionLevel, Theme, UiSize } from "@/App";
import { FixtureProfilesSettings } from "@/components/FixtureProfilesSettings";
import { JiraSettings } from "@/components/JiraSettings";
import {
  SETTINGS_SECTION_META,
  type SettingsSection,
} from "@/components/settingsNavigation";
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
import { apiFetch, requestJson } from "@/lib/http";
import { clearLayoutStorage } from "@/lib/storage";
import { cn } from "@/lib/utils";

const healthSchema = z.object({
  status: z.string(),
  database: z.string().optional(),
});

const systemInfoSchema = z.object({
  dbPath: z.string(),
  dbSizeBytes: z.number(),
  schemaVersion: z.number(),
  counts: z.object({
    links: z.number(),
    tasks: z.number(),
    openTasks: z.number(),
    fixtureProfiles: z.number(),
  }),
});

type SystemInfo = z.infer<typeof systemInfoSchema>;
type DatabaseStatus = "checking" | "connected" | "unavailable";

interface SettingsPageProps {
  section: SettingsSection;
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

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatBackupDate(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function SettingsGroup({
  caption,
  children,
}: {
  caption?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      {caption && (
        <h3 className="px-1 text-[13px] font-semibold text-muted-foreground">
          {caption}
        </h3>
      )}
      <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {children}
      </div>
    </section>
  );
}

function SettingsRow({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-6 px-4 py-3.5">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-foreground">{title}</div>
        {description && (
          <div className="mt-0.5 text-xs text-muted-foreground">
            {description}
          </div>
        )}
      </div>
      {children && <div className="shrink-0">{children}</div>}
    </div>
  );
}

function SectionHeader({ section }: { section: SettingsSection }) {
  const meta = SETTINGS_SECTION_META[section];
  return (
    <div>
      <h2 className="text-lg font-semibold tracking-tight text-foreground">
        {meta.label}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{meta.description}</p>
    </div>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-sans text-[11px] font-medium text-muted-foreground">
      {children}
    </kbd>
  );
}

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
  disabled = false,
  onCheckedChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onCheckedChange(!checked);
      }}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-45",
        checked && !disabled ? "bg-primary" : "bg-muted-foreground/30"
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
  section,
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
  const appInfo = desktopApi?.appInfo;
  const [desktopPrefs, setDesktopPrefs] = useState({
    closeToTray: true,
    openAtLogin: false,
  });
  const [databaseStatus, setDatabaseStatus] =
    useState<DatabaseStatus>("checking");
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [pendingBackup, setPendingBackup] = useState<BackupData | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  function loadSystemStatus() {
    let cancelled = false;
    apiFetch("/api/health")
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

    requestJson({
      url: "/api/system",
      schema: systemInfoSchema,
      fallbackError: "Failed to load system info",
    })
      .then((info) => {
        if (!cancelled) setSystemInfo(info);
      })
      .catch(() => {
        // Non-fatal: basic health status still renders
      });

    return () => {
      cancelled = true;
    };
  }

  useEffect(() => {
    return loadSystemStatus();
  }, []);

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
      anchor.download = `snow-backup-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      toast.success(
        `Exported ${data.links.length} links, ${data.todos?.length ?? 0} tasks, and ${data.fixtureProfiles?.length ?? 0} testcase profiles`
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

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(await file.text());
    } catch {
      toast.error("Selected file is not valid JSON");
      return;
    }

    const parsed = backupDataSchema.safeParse(rawJson);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = issue?.path?.length ? ` (${issue.path.join(".")})` : "";
      toast.error(`${issue?.message ?? "Invalid backup format"}${field}`);
      return;
    }
    setPendingBackup(parsed.data);
  }

  async function confirmImport(mode: "merge" | "replace") {
    if (!pendingBackup || importing) return;
    try {
      setImporting(true);
      const res = await importBackup(pendingBackup, mode);
      setPendingBackup(null);
      window.dispatchEvent(new CustomEvent("snow:data-imported"));
      loadSystemStatus();
      const legacyNote =
        res.skippedLegacyServers > 0
          ? ` (${res.skippedLegacyServers} legacy server entries skipped)`
          : "";
      toast.success(
        `Restored ${res.importedLinks} links, ${res.importedTodos} tasks, and ${res.importedFixtureProfiles} profiles${legacyNote}`
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to import backup"
      );
    } finally {
      setImporting(false);
    }
  }

  function handleCopyDiagnostics() {
    const lines = [
      `Snow v${appInfo?.version ?? "0.1.0"}`,
      `Database: ${databaseStatus}`,
      systemInfo ? `Schema: v${systemInfo.schemaVersion}` : null,
      systemInfo ? `DB Path: ${systemInfo.dbPath}` : null,
      systemInfo ? `DB Size: ${formatBytes(systemInfo.dbSizeBytes)}` : null,
      systemInfo
        ? `Counts: ${systemInfo.counts.links} links, ${systemInfo.counts.tasks} tasks (${systemInfo.counts.openTasks} open), ${systemInfo.counts.fixtureProfiles} profiles`
        : null,
      appInfo?.electron ? `Electron: ${appInfo.electron}` : null,
      appInfo?.chrome ? `Chrome: ${appInfo.chrome}` : null,
      appInfo?.node ? `Node: ${appInfo.node}` : null,
      appInfo?.platform ? `Platform: ${appInfo.platform}` : null,
    ].filter((line): line is string => line !== null);
    void navigator.clipboard?.writeText(lines.join("\n"));
    toast.success("Copied diagnostics");
  }

  const endpointOrigin =
    desktopApi?.apiBaseUrl ||
    (typeof window !== "undefined"
      ? window.location.origin
      : "http://127.0.0.1");
  const pendingExportDate = formatBackupDate(pendingBackup?.exportedAt);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <SectionHeader section={section} />

      {section === "appearance" && (
        <SettingsGroup caption="Workspace">
          <SettingsRow
            title="Theme"
            description="Choose system, light, or dark appearance."
          >
            <SegmentedControl
              label="Theme appearance"
              options={THEME_OPTIONS}
              value={theme}
              onChange={onThemeChange}
            />
          </SettingsRow>

          <SettingsRow
            title="Animations"
            description="Control UI transitions and motion effects."
          >
            <SegmentedControl
              label="Motion level"
              options={MOTION_OPTIONS}
              value={motion}
              onChange={onMotionChange}
            />
          </SettingsRow>

          <SettingsRow
            title="UI Size"
            description="Adjust overall interface density and scale."
          >
            <SegmentedControl
              label="UI size"
              options={UI_SIZE_OPTIONS}
              value={uiSize}
              onChange={onUiSizeChange}
            />
          </SettingsRow>

          {desktopApi && (
            <SettingsRow
              title="Translucent Sidebar"
              description={
                desktopApi.supportsTranslucentSidebar
                  ? "Apply Windows Acrylic blur behind the navigation rail."
                  : "Using solid dark fallback — Acrylic blur requires Windows 11 (22H2+) or macOS."
              }
            >
              <ToggleSwitch
                id="translucent-sidebar"
                label="Translucent Sidebar"
                checked={
                  desktopApi.supportsTranslucentSidebar && translucentSidebar
                }
                disabled={!desktopApi.supportsTranslucentSidebar}
                onCheckedChange={onTranslucentSidebarChange}
              />
            </SettingsRow>
          )}

          <SettingsRow
            title="Panel layout"
            description="Restore default split sizes, expanded panes, and selections."
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => {
                clearLayoutStorage();
                toast.success("Panel layout reset to defaults");
              }}
            >
              <RotateCcw className="size-3.5" />
              Reset layout
            </Button>
          </SettingsRow>
        </SettingsGroup>
      )}

      {section === "desktop" && desktopApi && (
        <SettingsGroup caption="Window & Tray">
          <SettingsRow
            title="Close to system tray"
            description="Keep Snow running in the tray when you close the window."
          >
            <ToggleSwitch
              id="close-to-tray"
              label="Close to system tray"
              checked={desktopPrefs.closeToTray}
              onCheckedChange={(checked) =>
                void updateDesktopPrefs({ closeToTray: checked })
              }
            />
          </SettingsRow>

          <SettingsRow
            title="Open at login"
            description="Launch Snow automatically when you sign in."
          >
            <ToggleSwitch
              id="open-at-login"
              label="Open at login"
              checked={desktopPrefs.openAtLogin}
              onCheckedChange={(checked) =>
                void updateDesktopPrefs({ openAtLogin: checked })
              }
            />
          </SettingsRow>

          <SettingsRow
            title="Quit application"
            description="Fully exit Snow and stop its background tray process."
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => void desktopApi.quitApp()}
            >
              <LogOut className="size-3.5" />
              Quit Snow
            </Button>
          </SettingsRow>
        </SettingsGroup>
      )}

      {section === "compare" && <FixtureProfilesSettings />}

      {section === "jira" && <JiraSettings />}

      {section === "backup" && (
        <SettingsGroup caption="JSON Backup & Restore">
          {systemInfo && (
            <SettingsRow
              title="Current workspace"
              description={`${systemInfo.counts.links} links · ${systemInfo.counts.tasks} tasks (${systemInfo.counts.openTasks} open) · ${systemInfo.counts.fixtureProfiles} testcase profiles`}
            >
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {formatBytes(systemInfo.dbSizeBytes)}
              </span>
            </SettingsRow>
          )}

          <SettingsRow
            title="Export workspace"
            description="Download Links, folders, Tasks (with steps & dates), and Testcase Compare profiles. API headers are excluded for security."
          >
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
          </SettingsRow>

          <SettingsRow
            title="Restore from backup"
            description="Merge new entries or replace everything inside a single safe database transaction."
          >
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
          </SettingsRow>
        </SettingsGroup>
      )}

      {section === "shortcuts" && (
        <SettingsGroup caption="Global">
          <SettingsRow
            title="Command palette"
            description="Quickly jump to pages, links, folders, or switch theme."
          >
            <div className="flex items-center gap-1">
              <Kbd>Ctrl</Kbd>
              <Kbd>K</Kbd>
            </div>
          </SettingsRow>

          <SettingsRow
            title="Toggle sidebar"
            description="Expand or collapse the navigation rail."
          >
            <div className="flex items-center gap-1">
              <Kbd>Ctrl</Kbd>
              <Kbd>B</Kbd>
            </div>
          </SettingsRow>
        </SettingsGroup>
      )}

      {section === "system" && (
        <>
          <SettingsGroup caption="About">
            <SettingsRow
              title={
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-[#16181c] text-[#9eb7e5]">
                    <Snowflake className="size-4.5 stroke-[2.2]" />
                  </span>
                  <div>
                    <div className="text-sm font-semibold text-foreground">
                      Snow
                    </div>
                    <div className="text-xs font-normal text-muted-foreground">
                      Local-first workspace for links, JSON diffs, and daily tasks.
                    </div>
                  </div>
                </div>
              }
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={handleCopyDiagnostics}
              >
                <Copy className="size-3.5" />
                Copy info
              </Button>
            </SettingsRow>
            <SettingsRow title="Version">
              <span className="font-mono text-xs font-medium text-foreground tabular-nums">
                v{appInfo?.version ?? "0.1.0"}
              </span>
            </SettingsRow>
            <SettingsRow
              title="Security"
              description="Session-authenticated loopback API, sandboxed renderer, OS-backed key storage."
            >
              <Badge variant="outline" className="text-xs font-medium">
                Local-only
              </Badge>
            </SettingsRow>
          </SettingsGroup>

          <SettingsGroup caption="Diagnostics">
            <SettingsRow title="Database status">
              <DatabaseStatusBadge status={databaseStatus} />
            </SettingsRow>
            {systemInfo && (
              <>
                <SettingsRow
                  title="Database file"
                  description={
                    <span className="break-all font-mono text-[11px]">
                      {systemInfo.dbPath}
                    </span>
                  }
                >
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {formatBytes(systemInfo.dbSizeBytes)}
                  </span>
                </SettingsRow>
                <SettingsRow title="Schema version">
                  <span className="font-mono text-xs text-foreground tabular-nums">
                    v{systemInfo.schemaVersion}
                  </span>
                </SettingsRow>
              </>
            )}
            <SettingsRow title="Local API endpoint">
              <span className="font-mono text-xs text-foreground">
                {endpointOrigin}
              </span>
            </SettingsRow>
            {appInfo?.electron && (
              <SettingsRow title="Runtime">
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  Electron {appInfo.electron} · Node {appInfo.node}
                </span>
              </SettingsRow>
            )}
          </SettingsGroup>
        </>
      )}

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
            <AlertDialogTitle>Restore backup</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  Found{" "}
                  <span className="font-semibold text-foreground">
                    {pendingBackup?.links.length ?? 0} links
                  </span>
                  ,{" "}
                  <span className="font-semibold text-foreground">
                    {pendingBackup?.todos?.length ?? 0} tasks
                  </span>
                  , and{" "}
                  <span className="font-semibold text-foreground">
                    {pendingBackup?.fixtureProfiles?.length ?? 0} testcase profiles
                  </span>
                  {pendingExportDate ? ` exported ${pendingExportDate}.` : "."}
                </p>
                {(pendingBackup?.servers?.length ?? 0) > 0 && (
                  <p className="text-xs">
                    Note: {pendingBackup?.servers?.length} legacy server entries
                    will be skipped because SSH servers were removed from Snow.
                  </p>
                )}
                <p className="text-xs">
                  Merge keeps your existing items and skips duplicates. Replace
                  clears current data first inside one transaction.
                </p>
              </div>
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
              {importing ? "Restoring..." : "Replace all"}
            </Button>
            <Button
              type="button"
              disabled={importing}
              onClick={() => void confirmImport("merge")}
            >
              {importing ? "Restoring..." : "Merge new"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
