import { useEffect, useState } from "react";
import { Plus, Server as ServerIcon } from "lucide-react";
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
import { WindowControls } from "@/components/WindowControls";
import { ServerCommandsEditor } from "@/components/servers/ServerCommandsEditor";
import { ServerDetailHeader } from "@/components/servers/ServerDetailHeader";
import { ServerFormDialog } from "@/components/servers/ServerFormDialog";
import { ServerOutputPanel } from "@/components/servers/ServerOutputPanel";
import { ServersSidebar } from "@/components/servers/ServersSidebar";
import {
  MAX_SPLIT_PERCENT,
  MIN_SPLIT_PERCENT,
} from "@/components/servers/serverRunUtils";
import { useServerRuns } from "@/hooks/useServerRuns";
import { useServersData } from "@/hooks/useServersData";
import { useServersPanes } from "@/hooks/useServersPanes";
import type { Server } from "@/lib/serversApi";
import { cn } from "@/lib/utils";

export function ServersPage() {
  const data = useServersData();
  const activeServer = data.activeServer;
  const runs = useServerRuns(activeServer);
  const panes = useServersPanes({
    activeServerId: activeServer?.id,
    selectedHistoryId: runs.selectedHistoryId,
    displayedOutput: runs.displayedRun?.output,
  });
  const [runTarget, setRunTarget] = useState<Server | null>(null);

  useEffect(() => {
    if (!data.loading) {
      runs.pruneToServerIds(data.servers.map((server) => server.id));
    }
  }, [data.loading, data.servers]);

  function startRun(server: Server) {
    panes.setCollapsedPane((prev) => (prev === "terminal" ? null : prev));
    panes.handleOutputReset();
    void runs.handleRun(server);
  }

  return (
    <div className="flex min-h-full flex-col lg:h-full">
      {data.loading ? (
        <div className="flex flex-1 flex-col">
          <div className="app-drag hidden h-14 shrink-0 items-center justify-between border-b border-border/60 bg-background px-6 md:flex">
            <span className="text-base font-semibold tracking-tight text-foreground">
              Servers
            </span>
            <WindowControls />
          </div>
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
            Loading servers...
          </div>
        </div>
      ) : data.servers.length === 0 ? (
        <div className="flex flex-1 flex-col">
          <div className="app-drag hidden h-14 shrink-0 items-center justify-between border-b border-border/60 bg-background px-6 md:flex">
            <span className="text-base font-semibold tracking-tight text-foreground">
              Servers
            </span>
            <WindowControls />
          </div>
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
              onClick={data.openAddDialog}
            >
              <Plus className="size-3.5" />
              Add server
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <ServersSidebar
            servers={data.servers}
            activeServerId={activeServer?.id ?? null}
            draggingServerId={data.draggingServerId}
            serverDropHint={data.serverDropHint}
            onSelectServer={data.setSelectedId}
            onAddServer={data.openAddDialog}
            onServerDragStart={data.handleServerDragStart}
            onServerDragOver={data.handleServerDragOver}
            onServerDragLeave={data.handleServerDragLeave}
            onServerDrop={data.handleServerDrop}
            onServerDragEnd={data.handleServerDragEnd}
            onServerReorderKey={data.handleServerReorderKey}
          />

          {activeServer && (
            <div className="flex min-w-0 flex-1 flex-col bg-background">
              <ServerDetailHeader
                server={activeServer}
                displayedRun={runs.displayedRun}
                commandsDirty={data.commandsDirty}
                savingCommands={data.savingCommands}
                isRunning={runs.activeRun?.status === "running"}
                isAnyRunning={runs.isAnyRunning}
                stopping={runs.stoppingId === activeServer.id}
                testing={data.testingId === activeServer.id}
                duplicating={data.duplicating}
                commandsCollapsed={panes.collapsedPane === "commands"}
                onSaveCommands={() =>
                  void data.saveInlineCommands({
                    server: activeServer,
                    nextCommands: data.commandsDraft,
                  })
                }
                onStop={() => void runs.handleStop(activeServer)}
                onRun={() => setRunTarget(activeServer)}
                onTest={() => void data.handleTestSavedServer(activeServer)}
                onCopySsh={() => data.handleCopySsh(activeServer)}
                onEdit={() => data.openEditDialog(activeServer)}
                onDuplicate={() => void data.handleDuplicate(activeServer)}
                onDelete={() => data.setDeleteTarget(activeServer)}
                onToggleCommandsCollapse={() =>
                  panes.setCollapsedPane((prev) =>
                    prev === "commands" ? null : "commands"
                  )
                }
              />

              <div
                ref={panes.splitContainerRef}
                style={{ "--split": `${panes.splitPercent}%` }}
                className="flex min-h-0 flex-1 flex-col"
              >
                <div
                  className={cn(
                    "flex flex-col",
                    panes.collapsedPane === "commands"
                      ? "shrink-0 border-b border-border/70"
                      : panes.collapsedPane === "terminal"
                        ? "min-h-44 flex-1 lg:min-h-0"
                        : "min-h-44 lg:h-[calc(var(--split)-3px)] lg:min-h-0 lg:shrink-0 lg:grow-0"
                  )}
                >
                  {panes.collapsedPane !== "commands" && (
                    <ServerCommandsEditor
                      server={activeServer}
                      value={data.commandsDraft}
                      onChange={data.setCommandsDraft}
                      saving={data.savingCommands}
                      readOnly={runs.activeRun?.status === "running"}
                      gutterRef={panes.commandGutterRef}
                      lineNumbers={data.commandLineNumbers}
                      onSave={data.saveInlineCommands}
                    />
                  )}
                </div>

                {panes.collapsedPane === null && (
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
                      aria-valuenow={Math.round(panes.splitPercent)}
                      tabIndex={0}
                      onPointerDown={panes.handleDividerPointerDown}
                      onDoubleClick={() => panes.setSplitPercent(50)}
                      onKeyDown={panes.handleDividerKeyDown}
                      className={cn(
                        "hidden h-1.5 shrink-0 cursor-row-resize border-y border-border/70 bg-muted/40 transition-colors hover:bg-muted/80 focus-visible:bg-primary/20 focus-visible:outline-none lg:block",
                        panes.resizing && "bg-primary/20"
                      )}
                    />
                  </>
                )}

                <ServerOutputPanel
                  activeServerId={activeServer.id}
                  displayedRun={runs.displayedRun}
                  activeRun={runs.activeRun}
                  activeHistory={runs.activeHistory}
                  selectedHistoryRun={runs.selectedHistoryRun}
                  loadingRunId={runs.loadingRunId}
                  formattedOutput={runs.formattedOutput}
                  terminalSegments={runs.terminalSegments}
                  collapsed={panes.collapsedPane === "terminal"}
                  outputRef={panes.outputRef}
                  onOutputScroll={panes.handleOutputScroll}
                  onSelectHistoryRun={(serverId, item) =>
                    void runs.handleSelectHistoryRun(serverId, item)
                  }
                  onClear={(serverId) => void runs.handleClearOutput(serverId)}
                  onToggleCollapse={() =>
                    panes.setCollapsedPane((prev) =>
                      prev === "terminal" ? null : "terminal"
                    )
                  }
                />
              </div>
            </div>
          )}
        </div>
      )}

      <ServerFormDialog
        open={data.dialogOpen}
        server={data.editingServer}
        onOpenChange={data.setDialogOpen}
        onSaved={data.handleSaved}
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
              and runs all saved commands with{" "}
              <span className="font-mono text-foreground">set -e</span>{" "}
              prepended, so the first failing command stops the run. It may
              change or delete data on that server.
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
                    data.commandsDraft !== target.commands
                      ? await data.saveInlineCommands({
                          server: target,
                          nextCommands: data.commandsDraft,
                          silent: true,
                        })
                      : target;
                  if (ready) startRun(ready);
                })();
              }}
            >
              Run commands
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={data.deleteTarget !== null}
        onOpenChange={(open) => !open && data.setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete server</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete{" "}
              <span className="font-semibold text-foreground">
                {data.deleteTarget?.name}
              </span>
              ? This removes the saved host and commands. Nothing is changed on
              the server itself.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={data.deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void data.handleDelete()}
              disabled={data.deleting}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {data.deleting ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
