import { useEffect, useMemo, useState } from "react";
import type { DragEvent, KeyboardEvent } from "react";
import { toast } from "sonner";
import { formatSshTarget } from "@/components/servers/serverRunUtils";
import { isServerId, type ServerId } from "@/lib/ids";
import { moveServer, type DropEdge } from "@/lib/moveServer";
import {
  deleteServer,
  duplicateServer,
  listServers,
  reorderServers,
  testServerConnection,
  updateServer,
  type Server,
} from "@/lib/serversApi";
import {
  readStoredNumber,
  writeStoredValue,
} from "@/lib/storage";

export function useServersData() {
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
  const [draggingServerId, setDraggingServerId] = useState<ServerId | null>(
    null
  );
  const [serverDropHint, setServerDropHint] = useState<{
    id: ServerId;
    edge: DropEdge;
  } | null>(null);

  const [commandsDraft, setCommandsDraft] = useState("");
  const [savingCommands, setSavingCommands] = useState(false);

  async function fetchServers() {
    try {
      setLoading(true);
      const list = await listServers();
      setServers(list);
      setSelectedId((prev) =>
        prev !== null && list.some((s) => s.id === prev)
          ? prev
          : (list[0]?.id ?? null)
      );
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

  const activeServer = useMemo(
    () =>
      servers.find((server) => server.id === selectedId) ?? servers[0] ?? null,
    [servers, selectedId]
  );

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
    event: DragEvent<HTMLDivElement>,
    serverId: ServerId
  ) {
    event.dataTransfer.setData("text/plain", String(serverId));
    event.dataTransfer.effectAllowed = "move";
    setDraggingServerId(serverId);
  }

  function handleServerDragOver(
    event: DragEvent<HTMLDivElement>,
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

  function handleServerDragLeave(targetId: ServerId) {
    setServerDropHint((prev) => (prev?.id === targetId ? null : prev));
  }

  async function handleServerDrop(
    event: DragEvent<HTMLDivElement>,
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

  function handleServerDragEnd() {
    setDraggingServerId(null);
    setServerDropHint(null);
  }

  function handleServerReorderKey(
    event: KeyboardEvent<HTMLSpanElement>,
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

  return {
    servers,
    loading,
    selectedId,
    setSelectedId,
    activeServer,
    dialogOpen,
    setDialogOpen,
    editingServer,
    openAddDialog,
    openEditDialog,
    handleSaved,
    deleteTarget,
    setDeleteTarget,
    deleting,
    handleDelete,
    duplicating,
    testingId,
    handleCopySsh,
    handleDuplicate,
    handleTestSavedServer,
    draggingServerId,
    serverDropHint,
    handleServerDragStart,
    handleServerDragOver,
    handleServerDragLeave,
    handleServerDrop,
    handleServerDragEnd,
    handleServerReorderKey,
    commandsDraft,
    setCommandsDraft,
    savingCommands,
    commandsDirty,
    commandLineNumbers,
    saveInlineCommands,
  };
}
