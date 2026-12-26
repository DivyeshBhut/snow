import {
  Copy,
  CopyPlus,
  Loader2,
  MoreHorizontal,
  PanelTop,
  Pencil,
  Play,
  PlugZap,
  Server as ServerIcon,
  Square,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { HoverTooltip } from "@/components/ui/tooltip";
import { WindowControls } from "@/components/WindowControls";
import type { Server } from "@/lib/serversApi";
import { getRunBadgePresentation, type DisplayedRun } from "./serverRunUtils";

interface ServerDetailHeaderProps {
  server: Server;
  displayedRun?: DisplayedRun;
  commandsDirty: boolean;
  savingCommands: boolean;
  isRunning: boolean;
  isAnyRunning: boolean;
  stopping: boolean;
  testing: boolean;
  duplicating: boolean;
  commandsCollapsed: boolean;
  onSaveCommands: () => void;
  onStop: () => void;
  onRun: () => void;
  onTest: () => void;
  onCopySsh: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onToggleCommandsCollapse: () => void;
}

export function ServerDetailHeader({
  server,
  displayedRun,
  commandsDirty,
  savingCommands,
  isRunning,
  isAnyRunning,
  stopping,
  testing,
  duplicating,
  commandsCollapsed,
  onSaveCommands,
  onStop,
  onRun,
  onTest,
  onCopySsh,
  onEdit,
  onDuplicate,
  onDelete,
  onToggleCommandsCollapse,
}: ServerDetailHeaderProps) {
  return (
    <div className="app-drag flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border/60 bg-background px-5">
      <div className="flex min-w-0 items-center gap-2.5">
        <ServerIcon className="size-4 shrink-0 text-muted-foreground" />
        <h2 className="truncate text-sm font-semibold text-foreground">
          {server.name}
        </h2>
        <span className="hidden truncate rounded-full bg-muted/70 px-2.5 py-0.5 font-mono text-[11px] text-muted-foreground sm:inline-flex">
          {server.username}@{server.host}:{server.port}
        </span>
        {displayedRun &&
          displayedRun.status !== "running" &&
          (() => {
            const badge = getRunBadgePresentation(displayedRun.status);
            return <Badge variant={badge.variant}>{badge.label}</Badge>;
          })()}
      </div>

      <div className="app-no-drag flex shrink-0 items-center gap-1.5">
        {commandsDirty && !isRunning && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={savingCommands}
            onClick={onSaveCommands}
          >
            {savingCommands ? "Saving..." : "Save"}
          </Button>
        )}
        {isRunning ? (
          <Button
            type="button"
            size="sm"
            variant="destructive"
            className="gap-1.5"
            onClick={onStop}
            disabled={stopping}
          >
            {stopping ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Square className="size-3 fill-current" />
            )}
            {stopping ? "Stopping..." : "Stop"}
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            className="gap-1.5"
            onClick={onRun}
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
            <DropdownMenuItem disabled={testing} onClick={onTest}>
              <PlugZap className="size-3.5" />
              {testing ? "Testing connection..." : "Test connection"}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onCopySsh}>
              <Copy className="size-3.5" />
              Copy SSH command
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onEdit}>
              <Pencil className="size-3.5" />
              Edit server
            </DropdownMenuItem>
            <DropdownMenuItem disabled={duplicating} onClick={onDuplicate}>
              <CopyPlus className="size-3.5" />
              Duplicate server
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={onDelete}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="size-3.5" />
              Delete server
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <HoverTooltip
          label={
            commandsCollapsed ? "Expand Commands" : "Collapse Commands"
          }
          side="bottom"
        >
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="size-7 text-muted-foreground"
            onClick={onToggleCommandsCollapse}
            aria-label={
              commandsCollapsed ? "Expand Commands" : "Collapse Commands"
            }
            aria-expanded={!commandsCollapsed}
          >
            <PanelTop className="size-3.5" />
          </Button>
        </HoverTooltip>
        <div className="hidden md:flex">
          <WindowControls />
        </div>
      </div>
    </div>
  );
}
