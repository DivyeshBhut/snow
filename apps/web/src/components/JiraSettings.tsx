import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  getJiraSettings,
  saveJiraSettings,
  testJiraConnection,
  type JiraTestResult,
} from "@/lib/worklogsApi";

export function JiraSettings() {
  const [baseUrl, setBaseUrl] = useState("");
  const [email, setEmail] = useState("");
  const [apiToken, setApiToken] = useState("");
  const [hasToken, setHasToken] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<JiraTestResult | null>(null);

  useEffect(() => {
    let active = true;
    getJiraSettings()
      .then((settings) => {
        if (!active) return;
        setBaseUrl(settings.baseUrl);
        setEmail(settings.email);
        setHasToken(settings.hasToken);
      })
      .catch(() => {
        if (active) toast.error("Failed to load Jira settings");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setTestResult(null);
    try {
      const saved = await saveJiraSettings({
        baseUrl: baseUrl.trim(),
        email: email.trim(),
        apiToken: apiToken.trim() || undefined,
      });
      setBaseUrl(saved.baseUrl);
      setEmail(saved.email);
      setHasToken(saved.hasToken);
      setApiToken("");
      toast.success("Jira settings saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save Jira settings");
    } finally {
      setSaving(false);
    }
  }

  async function handleClearToken() {
    if (saving) return;
    setSaving(true);
    setTestResult(null);
    try {
      const saved = await saveJiraSettings({
        baseUrl: baseUrl.trim(),
        email: email.trim(),
        clearToken: true,
      });
      setHasToken(saved.hasToken);
      setApiToken("");
      toast.success("Saved API token removed");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove API token");
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    if (testing) return;
    setTesting(true);
    setTestResult(null);
    try {
      const result = await testJiraConnection({
        baseUrl: baseUrl.trim() || undefined,
        email: email.trim() || undefined,
        apiToken: apiToken.trim() || undefined,
      });
      setTestResult(result);
    } catch (err) {
      setTestResult({
        ok: false,
        status: 0,
        error: err instanceof Error ? err.message : "Connection test failed",
      });
    } finally {
      setTesting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Loading Jira settings...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
        Jira Connection
      </div>

      <form
        onSubmit={handleSave}
        className="divide-y divide-border/60 rounded-xl border border-border/70 bg-card"
      >
        <div className="space-y-4 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5 text-xs font-medium text-muted-foreground">
              Jira base URL
              <Input
                type="url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://company.atlassian.net"
                className="h-9 text-sm text-foreground"
              />
            </label>
            <label className="block space-y-1.5 text-xs font-medium text-muted-foreground">
              Email
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="h-9 text-sm text-foreground"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="jira-api-token"
                className="text-xs font-medium text-muted-foreground"
              >
                API token
              </label>
              {hasToken && (
                <button
                  type="button"
                  onClick={() => void handleClearToken()}
                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-destructive"
                >
                  <Trash2 className="size-3" />
                  Clear saved token
                </button>
              )}
            </div>
            <Input
              id="jira-api-token"
              type="password"
              autoComplete="new-password"
              value={apiToken}
              onChange={(e) => setApiToken(e.target.value)}
              placeholder={
                hasToken ? "•••••••••••••••• (saved — leave blank to keep)" : "Paste Jira API token"
              }
              className="h-9 text-sm text-foreground"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="min-w-0 text-xs">
            {testResult?.ok && (
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="size-3.5 shrink-0" />
                Connected
                {testResult.displayName ? ` as ${testResult.displayName}` : ""}
              </span>
            )}
            {testResult && !testResult.ok && (
              <span className="inline-flex items-center gap-1.5 text-destructive">
                <AlertCircle className="size-3.5 shrink-0" />
                <span className="truncate">{testResult.error || "Connection failed"}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={testing || (!baseUrl.trim() && !hasToken)}
              onClick={() => void handleTest()}
            >
              {testing && <Loader2 className="size-3.5 animate-spin" />}
              Test connection
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              {saving && <Loader2 className="size-3.5 animate-spin" />}
              Save
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
