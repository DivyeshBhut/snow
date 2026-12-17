import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  MAX_OUTPUT_CHARS,
  appendOutput,
  toDisplayedRun,
  type RunState,
} from "@/components/servers/serverRunUtils";
import type { ServerId, ServerRunId } from "@/lib/ids";
import {
  clearServerRuns,
  getActiveServerRun,
  getServerRun,
  listServerRuns,
  runServer,
  stopServerRun,
  type Server,
  type ServerRun,
  type ServerRunStatus,
} from "@/lib/serversApi";
import {
  formatTerminalOutput,
  parseTerminalSegments,
} from "@/lib/terminalOutput";

export function useServerRuns(activeServer: Server | null) {
  const [runs, setRuns] = useState<Record<number, RunState>>({});
  const [historyByServer, setHistoryByServer] = useState<
    Record<number, ServerRun[]>
  >({});
  const [selectedRunIdByServer, setSelectedRunIdByServer] = useState<
    Record<number, ServerRunId | null>
  >({});
  const [loadingRunId, setLoadingRunId] = useState<ServerRunId | null>(null);
  const [stoppingId, setStoppingId] = useState<ServerId | null>(null);
  const stopRequestedRef = useRef<Set<ServerId>>(new Set());
  const streamingServerIdRef = useRef<ServerId | null>(null);
  const activeStreamAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    getActiveServerRun()
      .then((active) => {
        if (
          !cancelled &&
          active &&
          streamingServerIdRef.current !== active.serverId
        ) {
          setRuns((prev) => ({
            ...prev,
            [active.serverId]: {
              serverId: active.serverId,
              output: active.output,
              status: "running",
            },
          }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      activeStreamAbortRef.current?.abort();
    };
  }, []);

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

  const displayedRun = activeRun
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

  const isAnyRunning = Object.values(runs).some(
    (item) => item.status === "running"
  );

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
    setHistoryByServer((prev) => ({ ...prev, [serverId]: [] }));
    setSelectedRunIdByServer((prev) => {
      const next = { ...prev };
      delete next[serverId];
      return next;
    });
    try {
      await clearServerRuns(serverId);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to clear run history"
      );
    }
  }

  async function handleRun(server: Server) {
    stopRequestedRef.current.delete(server.id);
    streamingServerIdRef.current = server.id;
    setSelectedRunIdByServer((prev) => ({ ...prev, [server.id]: null }));
    setRuns((prev) => ({
      ...prev,
      [server.id]: { serverId: server.id, output: "", status: "running" },
    }));
    const controller = new AbortController();
    activeStreamAbortRef.current?.abort();
    activeStreamAbortRef.current = controller;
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
      await runServer(
        server.id,
        (event) => {
          if (event.type === "stdout" || event.type === "stderr") {
            queueOutput(event.data);
          } else if (event.type === "error") {
            queueOutput(`\n${event.message}\n`);
            flushPendingOutput();
          } else if (event.type === "exit") {
            exitCode = event.code;
          }
        },
        controller.signal
      );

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
      if (controller.signal.aborted) return;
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
      if (activeStreamAbortRef.current === controller) {
        activeStreamAbortRef.current = null;
      }
    }
  }

  function pruneToServerIds(ids: ServerId[]) {
    const valid = new Set<number>(ids);
    setRuns((prev) => {
      const keys = Object.keys(prev).map(Number);
      if (keys.every((id) => valid.has(id))) return prev;
      const next = { ...prev };
      for (const key of keys) {
        if (!valid.has(key)) delete next[key];
      }
      return next;
    });
    setHistoryByServer((prev) => {
      const keys = Object.keys(prev).map(Number);
      if (keys.every((id) => valid.has(id))) return prev;
      const next = { ...prev };
      for (const key of keys) {
        if (!valid.has(key)) delete next[key];
      }
      return next;
    });
    setSelectedRunIdByServer((prev) => {
      const keys = Object.keys(prev).map(Number);
      if (keys.every((id) => valid.has(id))) return prev;
      const next = { ...prev };
      for (const key of keys) {
        if (!valid.has(key)) delete next[key];
      }
      return next;
    });
  }

  return {
    activeRun,
    activeHistory,
    selectedHistoryId,
    selectedHistoryRun,
    displayedRun,
    formattedOutput,
    terminalSegments,
    loadingRunId,
    stoppingId,
    isAnyRunning,
    handleRun,
    handleStop,
    handleClearOutput,
    handleSelectHistoryRun,
    pruneToServerIds,
  };
}
