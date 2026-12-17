import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, Loader2, PlugZap } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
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
  createServer,
  testServerConnection,
  updateServer,
  type Server,
  type ServerInput,
} from "@/lib/serversApi";
import { cn } from "@/lib/utils";

interface ServerFormState {
  name: string;
  host: string;
  port: string;
  username: string;
  password: string;
  clearPassword: boolean;
  identityFile: string;
  commands: string;
}

const EMPTY_SERVER_FORM: ServerFormState = {
  name: "",
  host: "",
  port: "22",
  username: "",
  password: "",
  clearPassword: false,
  identityFile: "",
  commands: "",
};

interface ServerFormDialogProps {
  open: boolean;
  server: Server | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (server: Server, isEdit: boolean) => void;
}

export function ServerFormDialog({
  open,
  server,
  onOpenChange,
  onSaved,
}: ServerFormDialogProps) {
  const [values, setValues] = useState<ServerFormState>(EMPTY_SERVER_FORM);
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setShowPassword(false);
    setTestResult(null);
    setValues(
      server
        ? {
            name: server.name,
            host: server.host,
            port: String(server.port),
            username: server.username,
            password: "",
            clearPassword: false,
            identityFile: server.identityFile,
            commands: server.commands,
          }
        : EMPTY_SERVER_FORM
    );
  }, [open, server]);

  function setField<K extends keyof ServerFormState>(
    key: K,
    value: ServerFormState[K]
  ) {
    setTestResult(null);
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  async function handleTestConnection() {
    const port = Number(values.port);
    if (!values.host.trim()) {
      toast.error("Host is required");
      return;
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      toast.error("Port must be between 1 and 65535");
      return;
    }
    if (!values.username.trim()) {
      toast.error("Username is required");
      return;
    }

    try {
      setTesting(true);
      setTestResult(null);
      const res = await testServerConnection({
        serverId: server?.id,
        host: values.host.trim(),
        port,
        username: values.username.trim(),
        identityFile: values.identityFile.trim(),
        ...(values.clearPassword
          ? { clearPassword: true }
          : values.password.length > 0
            ? { password: values.password }
            : {}),
      });
      setTestResult({ ok: res.ok, message: res.message });
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to test connection";
      setTestResult({ ok: false, message: msg });
      toast.error(msg);
    } finally {
      setTesting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const port = Number(values.port);
    if (!values.name.trim()) {
      toast.error("Name is required");
      return;
    }
    if (!values.host.trim()) {
      toast.error("Host is required");
      return;
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      toast.error("Port must be between 1 and 65535");
      return;
    }
    if (!values.username.trim()) {
      toast.error("Username is required");
      return;
    }
    if (!values.commands.trim()) {
      toast.error("Commands are required");
      return;
    }

    try {
      setSaving(true);
      const input: ServerInput = {
        name: values.name.trim(),
        host: values.host.trim(),
        port,
        username: values.username.trim(),
        identityFile: values.identityFile.trim(),
        ...(values.clearPassword
          ? { clearPassword: true }
          : values.password.length > 0
            ? { password: values.password }
            : {}),
        commands: values.commands.trim(),
      };
      const saved = server
        ? await updateServer(server.id, input)
        : await createServer(input);
      toast.success(server ? "Server updated" : "Server added");
      onSaved(saved, Boolean(server));
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save server");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="shrink-0 px-6 pt-6 pb-4">
          <DialogTitle>{server ? "Edit server" : "Add server"}</DialogTitle>
          <DialogDescription>
            Commands run top to bottom in one bash session.{" "}
            <span className="font-mono">set -e</span> is prepended, so the
            first failing command stops the run.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="server-name">Name</Label>
              <Input
                id="server-name"
                value={values.name}
                onChange={(event) => setField("name", event.target.value)}
                placeholder="e.g. QA"
                autoFocus
                required
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
              <div className="space-y-1.5">
                <Label htmlFor="server-host">Host</Label>
                <Input
                  id="server-host"
                  value={values.host}
                  onChange={(event) => setField("host", event.target.value)}
                  placeholder="server.example.com"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="server-port">Port</Label>
                <Input
                  id="server-port"
                  type="number"
                  min={1}
                  max={65535}
                  value={values.port}
                  onChange={(event) => setField("port", event.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="server-username">Username</Label>
              <Input
                id="server-username"
                value={values.username}
                onChange={(event) => setField("username", event.target.value)}
                placeholder="deploy"
                required
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Label htmlFor="server-password">Password</Label>
                  {server?.hasPassword && !values.clearPassword && (
                    <Badge variant="secondary" className="text-[10px]">
                      Saved
                    </Badge>
                  )}
                </div>
                {server?.hasPassword && (
                  <button
                    type="button"
                    onClick={() => {
                      setValues((prev) => ({
                        ...prev,
                        password: "",
                        clearPassword: !prev.clearPassword,
                      }));
                    }}
                    className="cursor-pointer text-xs text-muted-foreground hover:text-foreground"
                  >
                    {values.clearPassword ? "Keep saved password" : "Clear saved"}
                  </button>
                )}
              </div>
              <div className="relative">
                <Input
                  id="server-password"
                  type={showPassword ? "text" : "password"}
                  value={values.password}
                  disabled={values.clearPassword}
                  autoComplete="new-password"
                  onChange={(event) => {
                    const next = event.target.value;
                    setValues((prev) => ({
                      ...prev,
                      password: next,
                      clearPassword: false,
                    }));
                  }}
                  placeholder={
                    values.clearPassword
                      ? "Saved password will be removed on save"
                      : server?.hasPassword
                        ? "Leave empty to keep saved password, or enter new"
                        : "Optional (use password login instead of SSH key)"
                  }
                  className="pr-9"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  disabled={values.clearPassword}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground disabled:opacity-40"
                >
                  {showPassword ? (
                    <EyeOff className="size-4" />
                  ) : (
                    <Eye className="size-4" />
                  )}
                </button>
              </div>
              <p className="text-xs text-muted-foreground">
                Save once to run SSH commands with password authentication, or
                leave empty to use an SSH key.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="server-key">Private key path</Label>
              <Input
                id="server-key"
                value={values.identityFile}
                onChange={(event) => setField("identityFile", event.target.value)}
                placeholder="~/.ssh/id_ed25519 (optional)"
              />
              <p className="text-xs text-muted-foreground">
                Leave empty to use your OpenSSH agent or default keys. Connect
                once with ssh so the host key is trusted.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="server-commands">Commands</Label>
              <Textarea
                id="server-commands"
                value={values.commands}
                onChange={(event) => setField("commands", event.target.value)}
                placeholder={"cd /opt/app\n./restore-db.sh qa"}
                rows={10}
                className="max-h-72 min-h-40 font-mono text-xs"
                required
              />
              <p className="text-xs text-muted-foreground">
                Runs with <span className="font-mono">set -e</span> prepended:
                the first failing command stops the run.
              </p>
            </div>
          </div>

          {testResult && (
            <div
              className={cn(
                "mx-6 mt-3 rounded-lg border px-3 py-2 text-xs",
                testResult.ok
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-destructive/40 bg-destructive/10 text-destructive"
              )}
            >
              {testResult.message}
            </div>
          )}

          <DialogFooter className="shrink-0 flex-wrap gap-2 px-6 pt-4 pb-6">
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleTestConnection()}
              disabled={saving || testing}
              className="gap-1.5 sm:mr-auto"
            >
              {testing ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <PlugZap className="size-3.5" />
              )}
              {testing ? "Testing..." : "Test connection"}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving || testing}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving || testing}>
              {saving ? "Saving..." : server ? "Save changes" : "Add server"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
