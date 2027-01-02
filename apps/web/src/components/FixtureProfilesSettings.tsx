import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { Loader2, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  createFixtureProfile,
  deleteFixtureProfile,
  listFixtureProfiles,
  updateFixtureProfile,
  uploadFixtureZip,
  type FixtureProfile,
} from "@/lib/fixturesApi";
import { cn } from "@/lib/utils";

const REQUEST_ID_PLACEHOLDER_RE = /\{\{?\s*request[_-]?id\s*\}?\}/gi;

function previewUrlTemplate(template: string): {
  preview: string;
  hasPlaceholder: boolean;
} {
  const trimmed = template.trim();
  const hasPlaceholder = new RegExp(REQUEST_ID_PLACEHOLDER_RE.source, "i").test(
    trimmed
  );
  return {
    preview: trimmed.replace(REQUEST_ID_PLACEHOLDER_RE, "REQ-123"),
    hasPlaceholder,
  };
}

function formatHeadersText(headers: Record<string, string>): string {
  return Object.entries(headers)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
}

function parseHeadersText(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(":");
    if (colon <= 0) continue;
    const key = trimmed.slice(0, colon).trim();
    const value = trimmed.slice(colon + 1).trim();
    if (key) out[key] = value;
  }
  return out;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

export function FixtureProfilesSettings() {
  const [profiles, setProfiles] = useState<FixtureProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<FixtureProfile | null>(
    null
  );
  const [formName, setFormName] = useState("");
  const [formMethod, setFormMethod] = useState<"GET" | "POST">("GET");
  const [formUrl, setFormUrl] = useState("");
  const [formBody, setFormBody] = useState('{"requestId":"{{requestId}}"}');
  const [formHeaders, setFormHeaders] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<FixtureProfile | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [uploadingProfileId, setUploadingProfileId] = useState<number | null>(
    null
  );
  const uploadTargetIdRef = useRef<number | null>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    listFixtureProfiles()
      .then((list) => {
        if (active) setProfiles(list);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const dialogTitle = useMemo(
    () => (editingProfile ? "Edit feature endpoint" : "Add feature endpoint"),
    [editingProfile]
  );

  function openCreate() {
    setEditingProfile(null);
    setFormName("");
    setFormMethod("GET");
    setFormUrl("");
    setFormBody('{"requestId":"{{requestId}}"}');
    setFormHeaders("");
    setDialogOpen(true);
  }

  function openEdit(profile: FixtureProfile) {
    setEditingProfile(profile);
    setFormName(profile.name);
    setFormMethod(profile.method);
    setFormUrl(profile.urlTemplate);
    setFormBody(profile.bodyTemplate);
    setFormHeaders(formatHeadersText(profile.headers));
    setDialogOpen(true);
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    try {
      setSaving(true);
      const payload = {
        name: formName,
        method: formMethod,
        urlTemplate: formUrl,
        headers: parseHeadersText(formHeaders),
        bodyTemplate: formBody,
      };
      if (editingProfile) {
        const updated = await updateFixtureProfile(editingProfile.id, payload);
        setProfiles((prev) =>
          prev.map((p) => (p.id === updated.id ? updated : p))
        );
        window.dispatchEvent(new Event("utility:fixtures-updated"));
        toast.success(`Updated "${updated.name}"`);
      } else {
        const created = await createFixtureProfile(payload);
        setProfiles((prev) => [...prev, created]);
        window.dispatchEvent(new Event("utility:fixtures-updated"));
        toast.success(`Added "${created.name}"`);
      }
      setDialogOpen(false);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to save feature"
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(profile: FixtureProfile) {
    try {
      setDeleting(true);
      await deleteFixtureProfile(profile.id);
      setProfiles((prev) => prev.filter((p) => p.id !== profile.id));
      window.dispatchEvent(new Event("utility:fixtures-updated"));
      toast.success(`Deleted "${profile.name}"`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to delete feature"
      );
    } finally {
      setDeleting(false);
    }
  }

  function triggerZipUpload(profileId: number) {
    uploadTargetIdRef.current = profileId;
    zipInputRef.current?.click();
  }

  async function handleZipSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    const profileId = uploadTargetIdRef.current;
    if (!file || !profileId) return;
    try {
      setUploadingProfileId(profileId);
      const base64 = await readFileAsBase64(file);
      const result = await uploadFixtureZip({
        profileId,
        fileName: file.name,
        base64,
      });
      setProfiles((prev) =>
        prev.map((p) =>
          p.id === profileId ? { ...p, fixtureCount: result.importedCount } : p
        )
      );
      window.dispatchEvent(new Event("utility:fixtures-updated"));
      toast.success(
        `Indexed ${result.importedCount} ${result.importedCount === 1 ? "testcase" : "testcases"} from ${file.name}`
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to extract ZIP fixtures"
      );
    } finally {
      setUploadingProfileId(null);
    }
  }

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
          Testcase Compare Endpoints
        </h2>
        {profiles.length > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={openCreate}
            className="h-7 gap-1 px-2.5 text-xs"
          >
            <Plus className="size-3.5" />
            Add feature
          </Button>
        )}
      </div>

      <input
        ref={zipInputRef}
        type="file"
        accept=".zip,application/zip"
        onChange={handleZipSelected}
        className="hidden"
      />

      <div className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-2xs">
        {loading ? (
          <div className="px-4 py-4 text-xs text-muted-foreground">
            Loading feature endpoints...
          </div>
        ) : profiles.length === 0 ? (
          <div className="flex items-center justify-between gap-6 px-4 py-4">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-foreground">
                No Playwright features configured
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Add an endpoint template and upload your expected{" "}
                <code className="font-mono">.txt</code>/
                <code className="font-mono">.json</code> ZIP to search &amp;
                compare testcases from JSON Diff.
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={openCreate}
              className="shrink-0 gap-1.5"
            >
              <Plus className="size-3.5" />
              Add feature
            </Button>
          </div>
        ) : (
          profiles.map((profile) => {
            const uploading = uploadingProfileId === profile.id;
            return (
              <div
                key={profile.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-foreground">
                      {profile.name}
                    </span>
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                      {profile.method}
                    </span>
                    <span className="rounded-full bg-muted/70 px-2 py-0.5 text-[11px] text-muted-foreground tabular-nums">
                      {profile.fixtureCount} files
                    </span>
                  </div>
                  <div className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                    {profile.urlTemplate}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={uploading}
                    onClick={() => triggerZipUpload(profile.id)}
                    className="h-7 gap-1.5 px-2.5 text-xs"
                  >
                    {uploading ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Upload className="size-3.5" />
                    )}
                    {uploading
                      ? "Extracting..."
                      : profile.fixtureCount > 0
                        ? "Update .zip"
                        : "Upload .zip"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    title="Edit feature"
                    onClick={() => openEdit(profile)}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    title="Delete feature"
                    onClick={() => setDeleteTarget(profile)}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{dialogTitle}</DialogTitle>
            <DialogDescription>
              Configure the endpoint URL and optional headers for this feature.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="settings-fixture-name">Feature name</Label>
                <Input
                  id="settings-fixture-name"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. CKYC Verification"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Method</Label>
                <div className="flex h-9 rounded-md border border-input bg-muted/40 p-0.5">
                  {(["GET", "POST"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setFormMethod(m)}
                      className={cn(
                        "flex-1 cursor-pointer rounded-sm text-xs font-medium transition-colors",
                        formMethod === m
                          ? "bg-background text-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="settings-fixture-url">
                Endpoint URL{" "}
                <span className="font-normal text-muted-foreground">
                  (use {"{{requestId}}"})
                </span>
              </Label>
              <Input
                id="settings-fixture-url"
                value={formUrl}
                onChange={(e) => setFormUrl(e.target.value)}
                placeholder="https://api.example.com/result/{{requestId}}"
                className="font-mono text-xs"
                required
              />
              {formUrl.trim() && (() => {
                const { preview, hasPlaceholder } = previewUrlTemplate(formUrl);
                return hasPlaceholder ? (
                  <p className="truncate font-mono text-[11px] text-muted-foreground">
                    Preview: {preview}
                  </p>
                ) : formMethod === "GET" ? (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400">
                    No <code>{"{{requestId}}"}</code> placeholder found — every
                    fetch will hit this exact URL.
                  </p>
                ) : null;
              })()}
            </div>

            {formMethod === "POST" && (
              <div className="space-y-1.5">
                <Label htmlFor="settings-fixture-body">POST JSON Body</Label>
                <Textarea
                  id="settings-fixture-body"
                  value={formBody}
                  onChange={(e) => setFormBody(e.target.value)}
                  rows={2}
                  className="font-mono text-xs"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="settings-fixture-headers">
                Optional Headers{" "}
                <span className="font-normal text-muted-foreground">
                  (one Key: Value per line)
                </span>
              </Label>
              <Textarea
                id="settings-fixture-headers"
                value={formHeaders}
                onChange={(e) => setFormHeaders(e.target.value)}
                placeholder={"Authorization: Bearer ...\nx-api-key: ..."}
                rows={2}
                className="font-mono text-xs"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && !deleting && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete feature?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? `"${deleteTarget.name}"${deleteTarget.fixtureCount > 0 ? ` and its ${deleteTarget.fixtureCount} indexed ${deleteTarget.fixtureCount === 1 ? "testcase" : "testcases"}` : ""} will be permanently removed.`
                : "This feature will be permanently removed."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              className="bg-rose-600 text-white hover:bg-rose-700"
              onClick={() => {
                if (!deleteTarget) return;
                void handleDelete(deleteTarget);
              }}
            >
              {deleting ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
