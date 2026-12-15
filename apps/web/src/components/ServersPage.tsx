import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type UIEvent as ReactUIEvent,
} from "react";
import {
  Check,
  ChevronDown,
  Copy,
  CopyPlus,
  Eraser,
  Eye,
  EyeOff,
  GripVertical,
  History,
  Loader2,
  MoreHorizontal,
  PanelBottom,
  PanelTop,
  Pencil,
  Play,
  PlugZap,
  Plus,
  Server as ServerIcon,
  Square,
  Terminal,
  Trash2,
} from "lucide-react";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { HoverTooltip } from "@/components/ui/tooltip";
import { isServerId, type ServerId, type ServerRunId } from "@/lib/ids";
import { moveServer, type DropEdge } from "@/lib/moveServer";
import {
  clearServerRuns,
  createServer,
  deleteServer,
  duplicateServer,
  getActiveServerRun,
  getServerRun,
  listServerRuns,
  listServers,
  reorderServers,
  runServer,
  stopServerRun,
  testServerConnection,
  updateServer,
  type Server,
  type ServerInput,
  type ServerRun,
  type ServerRunStatus,
} from "@/lib/serversApi";
import {
  readStoredNumber,
  readStoredString,
  writeStoredValue,
} from "@/lib/storage";
import { cn } from "@/lib/utils";
import {
  formatTerminalOutput,
  parseTerminalSegments,
} from "@/lib/terminalOutput";

const MAX_OUTPUT_CHARS = 200_000;
const MIN_SPLIT_PERCENT = 20;
const MAX_SPLIT_PERCENT = 80;

function clampSplit(percent: number): number {
  return Math.min(MAX_SPLIT_PERCENT, Math.max(MIN_SPLIT_PERCENT, percent));
}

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

function appendOutput(current: string, chunk: string): string {
  const next = current + chunk;
  if (next.length <= MAX_OUTPUT_CHARS) return next;
  return `... earlier output truncated ...\n${next.slice(-MAX_OUTPUT_CHARS)}`;
}

function formatSshTarget(server: Server): string {
  const portFlag = server.port !== 22 ? ` -p ${server.port}` : "";
  const keyFlag = server.identityFile ? ` -i ${server.identityFile}` : "";
  return `ssh${keyFlag}${portFlag} ${server.username}@${server.host}`;
}

type RunState =
  | { serverId: ServerId; status: "running"; output: string }
  | {
      serverId: ServerId;
      status: Exclude<ServerRunStatus, "running">;
      output: string;
      code?: number;
    };

type DisplayedRun =
  | { status: "running"; output: string; startedAt?: string }
  | {
      status: Exclude<ServerRunStatus, "running">;
      output: string;
      code?: number;
      startedAt?: string;
    };

function toDisplayedRun(run: ServerRun): DisplayedRun {
  const output = run.output ?? "";
  const code = run.exitCode ?? undefined;
  const startedAt = run.startedAt;
  if (run.status === "running") {
    return { status: "running", output, startedAt };
  }
  return { status: run.status, output, code, startedAt };
}

function getRunStatusDotClass(status?: ServerRunStatus): string {
  if (!status) return "border-muted-foreground/45";
  switch (status) {
    case "running":
      return "animate-pulse border-amber-500";
    case "success":
      return "border-emerald-500";
    case "stopped":
      return "border-amber-500/80";
    case "failed":
      return "border-red-500";
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

function getRunBadgePresentation(
  status: Exclude<ServerRunStatus, "running">
): { variant: "secondary" | "outline" | "destructive"; label: string } {
  switch (status) {
    case "success":
      return { variant: "secondary", label: "Success" };
    case "stopped":
      return { variant: "outline", label: "Stopped" };
    case "failed":
      return { variant: "destructive", label: "Failed" };
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

function getRunFooterPresentation(run: DisplayedRun): {
  colorClass: string;
  label: string;
} {
  switch (run.status) {
    case "running":
      return { colorClass: "text-amber-400", label: "Running" };
    case "success":
      return { colorClass: "text-emerald-400", label: "Completed" };
    case "stopped":
      return { colorClass: "text-amber-400", label: "Stopped" };
    case "failed":
      return {
        colorClass: "text-red-400",
        label: `Failed${run.code !== undefined ? ` (exit ${run.code})` : ""}`,
      };
    default: {
      const _exhaustive: never = run;
      return _exhaustive;
    }
  }
}

function formatRunTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function StatusDot({ status }: { status?: ServerRunStatus }) {
  return (
    <span
      className={cn(
        "size-3.5 shrink-0 rounded-full border-2 bg-transparent",
        getRunStatusDotClass(status)
      )}
    />
  );
}

interface ServerFormDialogProps {
  open: boolean;
  server: Server | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (server: Server, isEdit: boolean) => void;
}

function ServerFormDialog({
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
            Commands run top to bottom in one bash session and stop on the
            first error.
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

export function ServersPage() {
  const [servers, setServers] = useState<Server[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<ServerId | null>(() => {
    const saved = readStoredNumber("utility.servers.selectedId");
    return isServerId(saved) ? saved : null;
  });

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingServer, setEditingServer] = useState<Server | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Server | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [testingId, setTestingId] = useState<ServerId | null>(null);
  const [stoppingId, setStoppingId] = useState<ServerId | null>(null);
  const [runTarget, setRunTarget] = useState<Server | null>(null);
  const [runs, setRuns] = useState<Record<number, RunState>>({});
  const [historyByServer, setHistoryByServer] = useState<
    Record<number, ServerRun[]>
  >({});
  const [selectedRunIdByServer, setSelectedRunIdByServer] = useState<
    Record<number, ServerRunId | null>
  >({});
  const [loadingRunId, setLoadingRunId] = useState<ServerRunId | null>(null);
  const [showAllRuns, setShowAllRuns] = useState(false);
  const stopRequestedRef = useRef<Set<ServerId>>(new Set());
  const [splitPercent, setSplitPercent] = useState<number>(() => {
    const saved = readStoredNumber("utility.servers.split");
    return saved !== null ? clampSplit(saved) : 50;
  });
  const [resizing, setResizing] = useState(false);
  const [collapsedPane, setCollapsedPane] = useState<
    "commands" | "terminal" | null
  >(() => {
    const saved = readStoredString("utility.servers.collapsed");
    return saved === "commands" || saved === "terminal" ? saved : null;
  });
  const [draggingServerId, setDraggingServerId] = useState<ServerId | null>(
    null
  );
  const [serverDropHint, setServerDropHint] = useState<{
    id: ServerId;
    edge: DropEdge;
  } | null>(null);

  const splitContainerRef = useRef<HTMLDivElement>(null);
  const commandGutterRef = useRef<HTMLDivElement>(null);
  const outputRef = useRef<HTMLPreElement>(null);
  const stickToBottomRef = useRef(true);
  const streamingServerIdRef = useRef<ServerId | null>(null);

  async function fetchServers() {
    try {
      setLoading(true);
      const [list, active] = await Promise.all([
        listServers(),
        getActiveServerRun().catch(() => null),
      ]);
      setServers(list);
      setSelectedId((prev) =>
        prev !== null && list.some((s) => s.id === prev)
          ? prev
          : (list[0]?.id ?? null)
      );
      if (active && streamingServerIdRef.current !== active.serverId) {
        setRuns((prev) => ({
          ...prev,
          [active.serverId]: {
            serverId: active.serverId,
            output: active.output,
            status: "running",
          },
        }));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load servers");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void fetchServers();
  }, []);

  useEffect(() => {
    function handleSelectServer(event: Event) {
      if (event instanceof CustomEvent && isServerId(event.detail)) {
        setSelectedId(event.detail);
      }
    }
    window.addEventListener("utility:select-server", handleSelectServer);
    return () =>
      window.removeEventListener("utility:select-server", handleSelectServer);
  }, []);

  useEffect(() => {
    if (!loading) {
      writeStoredValue(
        "utility.servers.selectedId",
        selectedId !== null ? String(selectedId) : null
      );
    }
  }, [loading, selectedId]);

  useEffect(() => {
    writeStoredValue("utility.servers.split", String(splitPercent));
  }, [splitPercent]);

  useEffect(() => {
    writeStoredValue("utility.servers.collapsed", collapsedPane);
  }, [collapsedPane]);

  const activeServer = useMemo(
    () =>
      servers.find((server) => server.id === selectedId) ?? servers[0] ?? null,
    [servers, selectedId]
  );

  const [commandsDraft, setCommandsDraft] = useState("");
  const [savingCommands, setSavingCommands] = useState(false);

  useEffect(() => {
    setCommandsDraft(activeServer?.commands ?? "");
  }, [activeServer?.id, activeServer?.commands]);

  const commandsDirty = activeServer
    ? commandsDraft !== activeServer.commands
    : false;

  const commandLineCount = useMemo(() => {
    let count = 1;
    let index = -1;
    while ((index = commandsDraft.indexOf("\n", index + 1)) !== -1) {
      count += 1;
    }
    return count;
  }, [commandsDraft]);

  const commandLineNumbers = useMemo(() => {
    const lines: string[] = [];
    for (let i = 1; i <= commandLineCount; i += 1) lines.push(String(i));
    return lines.join("\n");
  }, [commandLineCount]);

  async function saveInlineCommands({
    server,
    nextCommands,
    silent = false,
  }: {
    server: Server;
    nextCommands: string;
    silent?: boolean;
  }): Promise<Server | null> {
    if (!nextCommands.trim()) {
      toast.error("Commands cannot be empty");
      setCommandsDraft(server.commands);
      return null;
    }
    if (nextCommands === server.commands) return server;
    try {
      setSavingCommands(true);
      const updated = await updateServer(server.id, {
        name: server.name,
        host: server.host,
        port: server.port,
        username: server.username,
        identityFile: server.identityFile,
        commands: nextCommands,
      });
      setServers((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setCommandsDraft(updated.commands);
      if (!silent) toast.success("Saved commands");
      return updated;
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to save commands"
      );
      return null;
    } finally {
      setSavingCommands(false);
    }
  }

  const activeRun = activeServer ? runs[activeServer.id] : undefined;
  const activeHistory = activeServer
    ? (historyByServer[activeServer.id] ?? [])
    : [];
  const selectedHistoryId = activeServer
    ? (selectedRunIdByServer[activeServer.id] ?? null)
    : null;
  const selectedHistoryRun = useMemo(() => {
    if (activeHistory.length === 0) return undefined;
    if (selectedHistoryId !== null) {
      return (
        activeHistory.find((item) => item.id === selectedHistoryId) ??
        activeHistory[0]
      );
    }
    return activeHistory[0];
  }, [activeHistory, selectedHistoryId]);

  const displayedRun: DisplayedRun | undefined = activeRun
    ? activeRun
    : selectedHistoryRun
      ? toDisplayedRun(selectedHistoryRun)
      : undefined;

  const formattedOutput = useMemo(
    () => (displayedRun?.output ? formatTerminalOutput(displayedRun.output) : ""),
    [displayedRun?.output]
  );

  const terminalSegments = useMemo(
    () => (displayedRun?.output ? parseTerminalSegments(displayedRun.output) : []),
    [displayedRun?.output]
  );

  async function handleSelectHistoryRun(serverId: ServerId, item: ServerRun) {
    setRuns((prev) => {
      const next = { ...prev };
      delete next[serverId];
      return next;
    });
    setSelectedRunIdByServer((prev) => ({ ...prev, [serverId]: item.id }));

    if (item.output !== null) return;
    try {
      setLoadingRunId(item.id);
      const full = await getServerRun(serverId, item.id);
      setHistoryByServer((prev) => ({
        ...prev,
        [serverId]: (prev[serverId] ?? []).map((entry) =>
          entry.id === full.id ? full : entry
        ),
      }));
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to load run output"
      );
    } finally {
      setLoadingRunId((prev) => (prev === item.id ? null : prev));
    }
  }

  async function refreshServerHistory(serverId: ServerId) {
    try {
      const list = await listServerRuns(serverId);
      setHistoryByServer((prev) => ({ ...prev, [serverId]: list }));
    } catch {
      // Ignore background history fetch failures
    }
  }

  useEffect(() => {
    const serverId = activeServer?.id;
    if (!serverId) return;
    let cancelled = false;
    listServerRuns(serverId)
      .then((list) => {
        if (!cancelled) {
          setHistoryByServer((prev) => ({ ...prev, [serverId]: list }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeServer?.id]);

  const reattachedServerId =
    streamingServerIdRef.current !== null
      ? null
      : (Object.values(runs).find((item) => item.status === "running")
          ?.serverId ?? null);

  useEffect(() => {
    if (reattachedServerId === null) return;
    const timer = window.setInterval(async () => {
      try {
        const active = await getActiveServerRun();
        if (active && active.serverId === reattachedServerId) {
          setRuns((prev) => ({
            ...prev,
            [active.serverId]: {
              serverId: active.serverId,
              output: active.output,
              status: "running",
            },
          }));
        } else {
          setRuns((prev) => {
            const next = { ...prev };
            delete next[reattachedServerId];
            return next;
          });
          void refreshServerHistory(reattachedServerId);
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [reattachedServerId]);

  useEffect(() => {
    stickToBottomRef.current = true;
  }, [activeServer?.id, selectedHistoryId]);

  useEffect(() => {
    const el = outputRef.current;
    if (el && stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [displayedRun?.output]);

  function handleOutputScroll() {
    const el = outputRef.current;
    if (!el) return;
    stickToBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  }

  useEffect(() => {
    if (!resizing) return;

    const previousCursor = document.body.style.cursor;
    const previousSelect = document.body.style.userSelect;
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";

    function handlePointerMove(event: PointerEvent) {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.height <= 0) return;
      setSplitPercent(
        clampSplit(((event.clientY - rect.top) / rect.height) * 100)
      );
    }

    function stopResizing() {
      setResizing(false);
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", stopResizing);
    window.addEventListener("pointercancel", stopResizing);
    return () => {
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousSelect;
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", stopResizing);
      window.removeEventListener("pointercancel", stopResizing);
    };
  }, [resizing]);

  function handleDividerPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    setResizing(true);
  }

  function handleDividerKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSplitPercent((prev) => clampSplit(prev - 2));
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setSplitPercent((prev) => clampSplit(prev + 2));
    }
  }

  const isAnyRunning = Object.values(runs).some(
    (item) => item.status === "running"
  );

  function openAddDialog() {
    setEditingServer(null);
    setDialogOpen(true);
  }

  function openEditDialog(server: Server) {
    setEditingServer(server);
    setDialogOpen(true);
  }

  function handleSaved(saved: Server, isEdit: boolean) {
    setServers((prev) =>
      isEdit
        ? prev.map((server) => (server.id === saved.id ? saved : server))
        : [...prev, saved]
    );
    setSelectedId(saved.id);
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      setDeleting(true);
      await deleteServer(deleteTarget.id);
      setServers((prev) => {
        const next = prev.filter((server) => server.id !== deleteTarget.id);
        if (selectedId === deleteTarget.id) {
          setSelectedId(next[0]?.id ?? null);
        }
        return next;
      });
      setRuns((prev) => {
        const next = { ...prev };
        delete next[deleteTarget.id];
        return next;
      });
      toast.success(`Deleted "${deleteTarget.name}"`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete server");
    } finally {
      setDeleting(false);
    }
  }

  function handleCopySsh(server: Server) {
    void navigator.clipboard?.writeText(formatSshTarget(server));
    toast.success("Copied SSH command");
  }

  async function handleDuplicate(server: Server) {
    if (duplicating) return;
    try {
      setDuplicating(true);
      const created = await duplicateServer(server.id);
      setServers((prev) => [...prev, created]);
      setSelectedId(created.id);
      toast.success(`Duplicated "${server.name}"`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to duplicate server"
      );
    } finally {
      setDuplicating(false);
    }
  }

  async function persistServerOrder(nextServers: Server[], previous: Server[]) {
    setServers(nextServers);
    try {
      await reorderServers(nextServers.map((server) => server.id));
    } catch (err) {
      setServers(previous);
      toast.error(
        err instanceof Error ? err.message : "Failed to reorder servers"
      );
    }
  }

  function handleServerDragStart(
    event: ReactDragEvent<HTMLDivElement>,
    serverId: ServerId
  ) {
    event.dataTransfer.setData("text/plain", String(serverId));
    event.dataTransfer.effectAllowed = "move";
    setDraggingServerId(serverId);
  }

  function handleServerDragOver(
    event: ReactDragEvent<HTMLDivElement>,
    targetId: ServerId
  ) {
    if (draggingServerId === null || draggingServerId === targetId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const rect = event.currentTarget.getBoundingClientRect();
    const edge: DropEdge =
      event.clientY - rect.top > rect.height / 2 ? "after" : "before";
    setServerDropHint((prev) =>
      prev?.id === targetId && prev.edge === edge ? prev : { id: targetId, edge }
    );
  }

  async function handleServerDrop(
    event: ReactDragEvent<HTMLDivElement>,
    targetId: ServerId
  ) {
    event.preventDefault();
    const draggedId =
      draggingServerId ?? Number(event.dataTransfer.getData("text/plain"));
    const edge = serverDropHint?.edge ?? "before";
    setDraggingServerId(null);
    setServerDropHint(null);
    if (!isServerId(draggedId) || draggedId === targetId) return;
    const next = moveServer(servers, draggedId, targetId, edge);
    if (next !== servers) {
      await persistServerOrder(next, servers);
    }
  }

  function handleServerReorderKey(
    event: ReactKeyboardEvent<HTMLSpanElement>,
    serverId: ServerId
  ) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const index = servers.findIndex((server) => server.id === serverId);
    if (index === -1) return;
    const targetIndex = event.key === "ArrowUp" ? index - 1 : index + 1;
    const target = servers[targetIndex];
    if (!target) return;
    const edge: DropEdge = event.key === "ArrowUp" ? "before" : "after";
    const next = moveServer(servers, serverId, target.id, edge);
    if (next !== servers) {
      void persistServerOrder(next, servers);
    }
  }

  async function handleTestSavedServer(server: Server) {
    if (testingId !== null) return;
    try {
      setTestingId(server.id);
      const res = await testServerConnection({
        serverId: server.id,
        host: server.host,
        port: server.port,
        username: server.username,
        identityFile: server.identityFile,
      });
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to test connection"
      );
    } finally {
      setTestingId(null);
    }
  }

  async function handleStop(server: Server) {
    if (stoppingId === server.id) return;
    try {
      setStoppingId(server.id);
      stopRequestedRef.current.add(server.id);
      await stopServerRun(server.id);
      toast.info(`Stopping commands on ${server.name}...`);
    } catch (err) {
      stopRequestedRef.current.delete(server.id);
      toast.error(err instanceof Error ? err.message : "Failed to stop run");
    } finally {
      setStoppingId(null);
    }
  }

  async function handleClearOutput(serverId: ServerId) {
    setRuns((prev) => {
      const next = { ...prev };
      delete next[serverId];
      return next;
    });
    setSelectedRunIdByServer((prev) => {
      const next = { ...prev };
      delete next[serverId];
      return next;
    });
    setHistoryByServer((prev) => ({ ...prev, [serverId]: [] }));
    try {
      await clearServerRuns(serverId);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to clear run history"
      );
    }
  }

  async function handleRun(server: Server) {
    setCollapsedPane((prev) => (prev === "terminal" ? null : prev));
    stickToBottomRef.current = true;
    stopRequestedRef.current.delete(server.id);
    streamingServerIdRef.current = server.id;
    setSelectedRunIdByServer((prev) => ({ ...prev, [server.id]: null }));
    setRuns((prev) => ({
      ...prev,
      [server.id]: { serverId: server.id, output: "", status: "running" },
    }));
    let exitCode: number | null = null;
    let pendingOutput = "";
    let flushFrame: number | null = null;

    function flushPendingOutput() {
      if (flushFrame !== null) {
        cancelAnimationFrame(flushFrame);
        flushFrame = null;
      }
      if (!pendingOutput) return;
      const chunk = pendingOutput;
      pendingOutput = "";
      setRuns((prev) => {
        const current = prev[server.id];
        if (!current) return prev;
        return {
          ...prev,
          [server.id]: {
            ...current,
            output: appendOutput(current.output, chunk),
          },
        };
      });
    }

    function queueOutput(chunk: string) {
      pendingOutput =
        pendingOutput.length + chunk.length <= MAX_OUTPUT_CHARS
          ? pendingOutput + chunk
          : appendOutput(pendingOutput, chunk);
      if (flushFrame === null) {
        flushFrame = requestAnimationFrame(flushPendingOutput);
      }
    }

    try {
      await runServer(server.id, (event) => {
        if (event.type === "stdout" || event.type === "stderr") {
          queueOutput(event.data);
        } else if (event.type === "error") {
          queueOutput(`\n${event.message}\n`);
          flushPendingOutput();
        } else if (event.type === "exit") {
          exitCode = event.code;
        }
      });

      flushPendingOutput();
      const wasStopped = stopRequestedRef.current.delete(server.id);
      const succeeded = !wasStopped && exitCode === 0;
      const finalStatus: ServerRunStatus = wasStopped
        ? "stopped"
        : succeeded
          ? "success"
          : "failed";
      setRuns((prev) => {
        const current = prev[server.id];
        if (!current) return prev;
        return {
          ...prev,
          [server.id]: {
            ...current,
            status: finalStatus,
            code: exitCode ?? undefined,
          },
        };
      });
      if (wasStopped) {
        toast.info(`Stopped commands on ${server.name}`);
      } else if (succeeded) {
        toast.success(`Commands finished on ${server.name}`);
      } else {
        toast.error(
          `Commands failed on ${server.name}${
            exitCode !== null ? ` (exit ${exitCode})` : ""
          }`
        );
      }
      void refreshServerHistory(server.id);
    } catch (err) {
      flushPendingOutput();
      stopRequestedRef.current.delete(server.id);
      const message = err instanceof Error ? err.message : "Run failed";
      setRuns((prev) => {
        const current = prev[server.id];
        if (!current) return prev;
        return {
          ...prev,
          [server.id]: {
            ...current,
            status: "failed",
            output: appendOutput(current.output, `\n${message}\n`),
          },
        };
      });
      toast.error(message);
      void refreshServerHistory(server.id);
    } finally {
      if (flushFrame !== null) {
        cancelAnimationFrame(flushFrame);
      }
      if (streamingServerIdRef.current === server.id) {
        streamingServerIdRef.current = null;
      }
    }
  }

  return (
    <div className="flex min-h-full flex-col lg:h-full">
      {loading ? (
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          Loading servers...
        </div>
      ) : servers.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <div className="flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground">
            <ServerIcon className="size-5" />
          </div>
          <div>
            <p className="text-sm font-medium text-foreground">
              No servers saved yet
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Add a server and the commands to run on it.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            className="gap-1.5"
            onClick={openAddDialog}
          >
            <Plus className="size-3.5" />
            Add server
          </Button>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <aside className="flex shrink-0 flex-col border-b border-border/70 bg-muted/20 lg:w-72 lg:border-r lg:border-b-0">
            <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/70 px-5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  Servers
                </span>
                <Badge
                  variant="secondary"
                  className="size-[22px] p-0 text-[11px] tabular-nums"
                >
                  {servers.length}
                </Badge>
              </div>
              <HoverTooltip label="Add server" side="bottom">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={openAddDialog}
                  aria-label="Add server"
                  className="size-7 text-muted-foreground hover:text-foreground"
                >
                  <Plus className="size-4" />
                </Button>
              </HoverTooltip>
            </div>

            <div className="flex gap-1 overflow-x-auto p-2 lg:flex-1 lg:flex-col lg:overflow-y-auto">
              {servers.map((server) => {
                const isActive = activeServer?.id === server.id;
                const dropEdge =
                  serverDropHint?.id === server.id ? serverDropHint.edge : null;
                return (
                  <div
                    key={server.id}
                    draggable
                    onDragStart={(event) =>
                      handleServerDragStart(event, server.id)
                    }
                    onDragOver={(event) =>
                      handleServerDragOver(event, server.id)
                    }
                    onDragLeave={() => {
                      setServerDropHint((prev) =>
                        prev?.id === server.id ? null : prev
                      );
                    }}
                    onDrop={(event) => void handleServerDrop(event, server.id)}
                    onDragEnd={() => {
                      setDraggingServerId(null);
                      setServerDropHint(null);
                    }}
                    className={cn(
                      "group flex shrink-0 items-center gap-1 rounded-lg pl-1.5 transition-colors",
                      isActive
                        ? "bg-background shadow-2xs ring-1 ring-border/70"
                        : "hover:bg-muted/60",
                      draggingServerId === server.id && "opacity-40",
                      dropEdge === "before" &&
                        "shadow-[inset_0_2px_0_var(--primary)]",
                      dropEdge === "after" &&
                        "shadow-[inset_0_-2px_0_var(--primary)]"
                    )}
                  >
                    <span
                      tabIndex={0}
                      aria-label={`Reorder ${server.name}. Use the arrow keys to move it.`}
                      onKeyDown={(event) =>
                        handleServerReorderKey(event, server.id)
                      }
                      className="flex shrink-0 cursor-grab items-center rounded-sm text-muted-foreground/45 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing"
                    >
                      <GripVertical className="size-3.5" />
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedId(server.id)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center py-2.5 pr-3 pl-1 text-left"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-foreground">
                          {server.name}
                        </div>
                        <div className="truncate font-mono text-[11px] text-muted-foreground">
                          {server.username}@{server.host}:{server.port}
                        </div>
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          </aside>

          {activeServer && (
            <div className="flex min-w-0 flex-1 flex-col bg-background">
              <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border/70 bg-background px-5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <ServerIcon className="size-4 shrink-0 text-muted-foreground" />
                  <h2 className="truncate text-sm font-semibold text-foreground">
                    {activeServer.name}
                  </h2>
                  {displayedRun &&
                    displayedRun.status !== "running" &&
                    (() => {
                      const badge = getRunBadgePresentation(displayedRun.status);
                      return <Badge variant={badge.variant}>{badge.label}</Badge>;
                    })()}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {commandsDirty && activeRun?.status !== "running" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={savingCommands}
                      onClick={() =>
                        void saveInlineCommands({
                          server: activeServer,
                          nextCommands: commandsDraft,
                        })
                      }
                    >
                      {savingCommands ? "Saving..." : "Save"}
                    </Button>
                  )}
                  {activeRun?.status === "running" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      className="gap-1.5"
                      onClick={() => void handleStop(activeServer)}
                      disabled={stoppingId === activeServer.id}
                    >
                      {stoppingId === activeServer.id ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Square className="size-3 fill-current" />
                      )}
                      {stoppingId === activeServer.id ? "Stopping..." : "Stop"}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => setRunTarget(activeServer)}
                      disabled={isAnyRunning}
                    >
                      <Play className="size-3.5" />
                      Run
                    </Button>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Server actions"
                        className="text-muted-foreground hover:text-foreground"
                      >
                        <MoreHorizontal className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      <DropdownMenuItem
                        disabled={testingId === activeServer.id}
                        onClick={() => void handleTestSavedServer(activeServer)}
                      >
                        <PlugZap className="size-3.5" />
                        {testingId === activeServer.id
                          ? "Testing connection..."
                          : "Test connection"}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => handleCopySsh(activeServer)}
                      >
                        <Copy className="size-3.5" />
                        Copy SSH command
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => openEditDialog(activeServer)}
                      >
                        <Pencil className="size-3.5" />
                        Edit server
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={duplicating}
                        onClick={() => void handleDuplicate(activeServer)}
                      >
                        <CopyPlus className="size-3.5" />
                        Duplicate server
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => setDeleteTarget(activeServer)}
                        className="text-destructive focus:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                        Delete server
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <HoverTooltip
                    label={
                      collapsedPane === "commands"
                        ? "Expand Commands"
                        : "Collapse Commands"
                    }
                    side="bottom"
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="size-7 text-muted-foreground"
                      onClick={() =>
                        setCollapsedPane((prev) =>
                          prev === "commands" ? null : "commands"
                        )
                      }
                      aria-label={
                        collapsedPane === "commands"
                          ? "Expand Commands"
                          : "Collapse Commands"
                      }
                      aria-expanded={collapsedPane !== "commands"}
                    >
                      <PanelTop className="size-3.5" />
                    </Button>
                  </HoverTooltip>
                </div>
              </div>

              <div
                ref={splitContainerRef}
                style={{ "--split": `${splitPercent}%` }}
                className="flex min-h-0 flex-1 flex-col"
              >
                <div
                  className={cn(
                    "flex flex-col",
                    collapsedPane === "commands"
                      ? "shrink-0 border-b border-border/70"
                      : collapsedPane === "terminal"
                        ? "min-h-44 flex-1 lg:min-h-0"
                        : "min-h-44 lg:h-[calc(var(--split)-3px)] lg:min-h-0 lg:shrink-0 lg:grow-0"
                  )}
                >
                  {collapsedPane !== "commands" && (
                    <div className="flex min-h-0 flex-1 overflow-hidden">
                      <div
                        ref={commandGutterRef}
                        aria-hidden="true"
                        className="flex shrink-0 overflow-hidden select-none py-2 font-mono"
                      >
                        <div className="w-11 shrink-0 pr-3 pl-3 text-right text-xs leading-[22px] whitespace-pre text-muted-foreground/60 tabular-nums">
                          {commandLineNumbers}
                        </div>
                      </div>
                      <Textarea
                        value={commandsDraft}
                        onChange={(event) => setCommandsDraft(event.target.value)}
                        onScroll={(event: ReactUIEvent<HTMLTextAreaElement>) => {
                          if (commandGutterRef.current) {
                            commandGutterRef.current.scrollTop =
                              event.currentTarget.scrollTop;
                          }
                        }}
                        onBlur={() => {
                          if (
                            activeServer &&
                            commandsDraft !== activeServer.commands &&
                            commandsDraft.trim() &&
                            !savingCommands
                          ) {
                            void saveInlineCommands({
                              server: activeServer,
                              nextCommands: commandsDraft,
                              silent: true,
                            });
                          }
                        }}
                        onKeyDown={(event) => {
                          if (
                            (event.ctrlKey || event.metaKey) &&
                            event.key.toLowerCase() === "s"
                          ) {
                            event.preventDefault();
                            if (activeServer && !savingCommands) {
                              void saveInlineCommands({
                                server: activeServer,
                                nextCommands: commandsDraft,
                              });
                            }
                          }
                        }}
                        readOnly={activeRun?.status === "running"}
                        wrap="off"
                        spellCheck={false}
                        aria-label={`${activeServer.name} commands`}
                        placeholder="Enter SSH commands..."
                        className="field-sizing-fixed min-h-0 flex-1 resize-none overflow-auto rounded-none border-0 bg-transparent py-2 pr-4 pl-0 font-mono text-[13px] leading-[22px] whitespace-pre text-foreground shadow-none [font-variant-ligatures:none] focus-visible:ring-0 md:text-[13px] dark:bg-transparent"
                      />
                    </div>
                  )}
                </div>

                {collapsedPane === null && (
                  <>
                    <div
                      aria-hidden="true"
                      className="h-1.5 shrink-0 border-y border-border/70 bg-muted/40 lg:hidden"
                    />
                    <div
                      role="separator"
                      aria-orientation="horizontal"
                      aria-label="Resize Commands and Terminal Output panels"
                      aria-valuemin={MIN_SPLIT_PERCENT}
                      aria-valuemax={MAX_SPLIT_PERCENT}
                      aria-valuenow={Math.round(splitPercent)}
                      tabIndex={0}
                      onPointerDown={handleDividerPointerDown}
                      onDoubleClick={() => setSplitPercent(50)}
                      onKeyDown={handleDividerKeyDown}
                      className={cn(
                        "hidden h-1.5 shrink-0 cursor-row-resize border-y border-border/70 bg-muted/40 transition-colors hover:bg-muted/80 focus-visible:bg-primary/20 focus-visible:outline-none lg:block",
                        resizing && "bg-primary/20"
                      )}
                    />
                  </>
                )}

                <div
                  className={cn(
                    "flex flex-col bg-zinc-950 text-zinc-100",
                    collapsedPane === "terminal"
                      ? "shrink-0 border-t border-border/70"
                      : "min-h-52 flex-1 lg:min-h-0"
                  )}
                >
                  <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-white/10 px-5 text-xs text-zinc-400">
                    <span className="flex items-center gap-2">
                      <Terminal className="size-3.5 shrink-0" />
                      <span>Terminal Output</span>
                      {activeHistory.length > 0 &&
                        activeRun?.status !== "running" && (
                          <DropdownMenu
                            onOpenChange={(open) => {
                              if (!open) setShowAllRuns(false);
                            }}
                          >
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                aria-label="Run history"
                                className="inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2 text-[11px] text-zinc-300 transition-colors hover:bg-white/10 hover:text-zinc-100 focus-visible:ring-1 focus-visible:ring-white/30 focus-visible:outline-none"
                              >
                                <History className="size-3 text-zinc-400" />
                                <span>
                                  {selectedHistoryRun?.id === activeHistory[0]?.id
                                    ? "Latest"
                                    : selectedHistoryRun
                                      ? formatRunTimestamp(
                                          selectedHistoryRun.startedAt
                                        )
                                      : "History"}
                                </span>
                                {activeHistory.length > 1 && (
                                  <span className="rounded bg-white/10 px-1 text-[10px] text-zinc-400 tabular-nums">
                                    {activeHistory.length}
                                  </span>
                                )}
                                <ChevronDown className="size-3 text-zinc-400" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                              align="start"
                              className="w-64 border-white/15 bg-zinc-900 p-1 text-zinc-200"
                            >
                              {(showAllRuns
                                ? activeHistory
                                : activeHistory.slice(0, 3)
                              ).map((item, idx) => {
                                const isCurrent =
                                  selectedHistoryRun?.id === item.id;
                                const statusLabel =
                                  item.status === "success"
                                    ? "Completed"
                                    : item.status === "stopped"
                                      ? "Stopped"
                                      : item.status === "running"
                                        ? "Running"
                                        : item.exitCode !== null
                                          ? `Failed (${item.exitCode})`
                                          : "Failed";
                                return (
                                  <DropdownMenuItem
                                    key={item.id}
                                    onClick={() =>
                                      void handleSelectHistoryRun(
                                        activeServer.id,
                                        item
                                      )
                                    }
                                    className={cn(
                                      "flex cursor-pointer items-center justify-between gap-2 px-2.5 py-2 text-xs text-zinc-200 focus:bg-white/10 focus:text-white",
                                      isCurrent && "bg-white/10 font-medium"
                                    )}
                                  >
                                    <div className="flex min-w-0 items-center gap-2">
                                      <StatusDot status={item.status} />
                                      <span className="truncate">
                                        {statusLabel}
                                      </span>
                                      {idx === 0 && (
                                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                                          Latest
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-zinc-400">
                                      <span>
                                        {formatRunTimestamp(item.startedAt)}
                                      </span>
                                      {isCurrent && (
                                        <Check className="size-3.5 text-zinc-100" />
                                      )}
                                    </div>
                                  </DropdownMenuItem>
                                );
                              })}
                              {!showAllRuns && activeHistory.length > 3 && (
                                <>
                                  <DropdownMenuSeparator className="bg-white/10" />
                                  <DropdownMenuItem
                                    onSelect={(event) => {
                                      event.preventDefault();
                                      setShowAllRuns(true);
                                    }}
                                    className="cursor-pointer justify-center py-1.5 text-[11px] text-zinc-400 focus:bg-white/10 focus:text-zinc-200"
                                  >
                                    Show {activeHistory.length - 3} more
                                  </DropdownMenuItem>
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                    </span>
                    <div className="flex items-center gap-2">
                      {displayedRun &&
                        (() => {
                          const presentation =
                            getRunFooterPresentation(displayedRun);
                          return (
                            <span className={presentation.colorClass}>
                              {presentation.label}
                            </span>
                          );
                        })()}
                      {formattedOutput && collapsedPane !== "terminal" && (
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(formattedOutput);
                            toast.success("Copied terminal output");
                          }}
                          className="inline-flex cursor-pointer items-center gap-1 text-zinc-400 hover:text-zinc-200"
                        >
                          <Copy className="size-3" />
                          Copy
                        </button>
                      )}
                      {displayedRun &&
                        displayedRun.status !== "running" &&
                        collapsedPane !== "terminal" && (
                          <button
                            type="button"
                            onClick={() => void handleClearOutput(activeServer.id)}
                            className="inline-flex cursor-pointer items-center gap-1 text-zinc-400 hover:text-zinc-200"
                          >
                            <Eraser className="size-3" />
                            Clear
                          </button>
                        )}
                      <HoverTooltip
                        label={
                          collapsedPane === "terminal"
                            ? "Expand Terminal Output"
                            : "Collapse Terminal Output"
                        }
                        side="top"
                      >
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="size-7 text-zinc-400 hover:bg-white/10 hover:text-zinc-100 dark:hover:bg-white/10"
                          onClick={() =>
                            setCollapsedPane((prev) =>
                              prev === "terminal" ? null : "terminal"
                            )
                          }
                          aria-label={
                            collapsedPane === "terminal"
                              ? "Expand Terminal Output"
                              : "Collapse Terminal Output"
                          }
                          aria-expanded={collapsedPane !== "terminal"}
                        >
                          <PanelBottom className="size-3.5" />
                        </Button>
                      </HoverTooltip>
                    </div>
                  </div>
                  {collapsedPane !== "terminal" && (
                    <pre
                      ref={outputRef}
                      onScroll={handleOutputScroll}
                      className="min-h-0 flex-1 overflow-auto px-5 py-3 font-mono text-[13px] leading-relaxed break-words whitespace-pre-wrap [font-variant-ligatures:none]"
                    >
                      {loadingRunId !== null &&
                      loadingRunId === selectedHistoryRun?.id &&
                      !activeRun
                        ? "Loading output..."
                        : displayedRun
                          ? terminalSegments.length > 0
                            ? terminalSegments.map((segment, index) =>
                                segment.className ? (
                                  <span key={index} className={segment.className}>
                                    {segment.text}
                                  </span>
                                ) : (
                                  segment.text
                                )
                              )
                            : displayedRun.status === "running"
                              ? "Connecting..."
                              : "No output."
                          : "Click Run to execute these commands and stream output here."}
                    </pre>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <ServerFormDialog
        open={dialogOpen}
        server={editingServer}
        onOpenChange={setDialogOpen}
        onSaved={handleSaved}
      />

      <AlertDialog
        open={runTarget !== null}
        onOpenChange={(open) => !open && setRunTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Run commands on {runTarget?.name}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This connects to{" "}
              <span className="font-mono text-foreground">
                {runTarget?.username}@{runTarget?.host}
              </span>{" "}
              and runs all saved commands. It may change or delete data on that
              server.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = runTarget;
                setRunTarget(null);
                if (!target) return;
                void (async () => {
                  const ready =
                    target.id === activeServer?.id &&
                    commandsDraft !== target.commands
                      ? await saveInlineCommands({
                          server: target,
                          nextCommands: commandsDraft,
                          silent: true,
                        })
                      : target;
                  if (ready) void handleRun(ready);
                })();
              }}
            >
              Run commands
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete server</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete{" "}
              <span className="font-semibold text-foreground">
                {deleteTarget?.name}
              </span>
              ? This removes the saved host and commands. Nothing is changed on
              the server itself.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDelete()}
              disabled={deleting}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {deleting ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
