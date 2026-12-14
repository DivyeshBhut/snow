import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Download, Loader2, RotateCcw, Upload } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import type { Theme } from "@/App";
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
}

const THEME_OPTIONS: { id: Theme; label: string }[] = [
  { id: "system", label: "System" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

function ThemeSegmentedControl({
  value,
  onChange,
}: {
  value: Theme;
  onChange: (theme: Theme) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Theme appearance"
      className="inline-flex h-8 shrink-0 items-center rounded-lg border border-border/70 bg-muted/60 p-0.5"
    >
      {THEME_OPTIONS.map((option) => {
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

export function SettingsPage({ theme, onThemeChange }: SettingsPageProps) {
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
    fetch("/api/health")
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
    typeof window !== "undefined"
      ? window.location.origin
      : "http://localhost:4001";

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
        <div className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border/80 bg-card">
          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-sm font-medium text-foreground">
                Appearance
              </div>
              <div className="text-xs text-muted-foreground">
                Choose system, light, or dark theme.
              </div>
            </div>
            <ThemeSegmentedControl value={theme} onChange={onThemeChange} />
          </div>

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

      <section className="space-y-2">
        <h2 className="px-1 text-xs font-medium tracking-wider text-muted-foreground uppercase">
          Backup &amp; Restore
        </h2>
        <div className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border/80 bg-card">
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
        <div className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border/80 bg-card">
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
              PostgreSQL · utility_db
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
