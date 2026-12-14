import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Download, Loader2, Moon, RotateCcw, Sun, Upload } from "lucide-react";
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
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-foreground">
          Settings
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Workspace preferences and system status.
        </p>
      </div>

      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle className="text-base">Appearance</CardTitle>
          <CardDescription>
            Choose how Utility looks. Your preference is saved locally.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onThemeChange("light")}
              aria-pressed={theme === "light"}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 rounded-xl border px-4 py-3 text-left text-sm font-medium transition-colors",
                theme === "light"
                  ? "border-primary bg-primary/5 text-foreground"
                  : "border-border text-muted-foreground hover:bg-muted/50 hover:text-foreground"
              )}
            >
              <Sun className="size-4 shrink-0" />
              Light
            </button>
            <button
              type="button"
              onClick={() => onThemeChange("dark")}
              aria-pressed={theme === "dark"}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 rounded-xl border px-4 py-3 text-left text-sm font-medium transition-colors",
                theme === "dark"
                  ? "border-primary bg-primary/5 text-foreground"
                  : "border-border text-muted-foreground hover:bg-muted/50 hover:text-foreground"
              )}
            >
              <Moon className="size-4 shrink-0" />
              Dark
            </button>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-3">
            <div>
              <p className="text-sm font-medium text-foreground">
                Panel layout
              </p>
              <p className="text-xs text-muted-foreground">
                Restore default split sizes, expanded panes, and selections.
              </p>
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
        </CardContent>
      </Card>

      <Card className="max-w-xl">
        <CardHeader>
          <div className="flex items-center justify-between gap-3">
            <CardTitle className="text-base">System</CardTitle>
            <Badge
              variant="outline"
              className={
                databaseStatus === "connected"
                  ? "border-[#82CB97] bg-[#E1F3E6] text-[#05972E] dark:border-[#05972E]/50 dark:bg-[#05972E]/20 dark:text-[#6EE795]"
                  : databaseStatus === "unavailable"
                    ? "border-destructive/40 bg-destructive/10 text-destructive"
                    : "text-muted-foreground"
              }
            >
              {databaseStatus === "checking"
                ? "Checking..."
                : databaseStatus === "connected"
                  ? "Database connected"
                  : "Database unavailable"}
            </Badge>
          </div>
          <CardDescription>
            API and database run from the local workspace.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">API</span>
            <span className="font-mono text-[12.5px] text-foreground">
              http://localhost:4001
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">Database</span>
            <span className="font-mono text-[12.5px] text-foreground">
              PostgreSQL · utility_db
            </span>
          </div>
        </CardContent>
      </Card>

      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle className="text-base">Backup &amp; Restore</CardTitle>
          <CardDescription>
            Export or restore your Links, folder order, and Server configs.
            Saved SSH passwords are excluded for security.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="sr-only"
            onChange={(event) => void handleFileSelected(event)}
          />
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
            {exporting ? "Exporting..." : "Export backup"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
            className="gap-1.5"
          >
            <Upload className="size-3.5" />
            Import backup
          </Button>
        </CardContent>
      </Card>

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
