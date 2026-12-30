import {
  Copy,
  CopyPlus,
  Loader2,
  MoreHorizontal,
  Pencil,
  Play,
  PlugZap,
  Server as ServerIcon,
  Square,
  Terminal,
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
import { WindowControls } from "@/components/WindowControls";
import type { Server } from "@/lib/serversApi";
import { getRunBadgePresentation, type DisplayedRun } from "./serverRunUtils";

interface ServerDetailHeaderProps {
  server: Server;
  displayedRun?: DisplayedRun;
  isRunning: boolean;
  isAnyRunning: boolean;
  stopping: boolean;
  testing: boolean;
  duplicating: boolean;
  onStop: () => void;
  onRun: () => void;
  onTest: () => void;
  onCopySsh: () => void;
  onOpenCommands: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

export function ServerDetailHeader({
  server,
  displayedRun,
  isRunning,
  isAnyRunning,
  stopping,
  testing,
  duplicating,
  onStop,
  onRun,
  onTest,
  onCopySsh,
  onOpenCommands,
  onEdit,
  onDuplicate,
  onDelete,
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

      <div className="app-no-drag flex shrink-0 items-center gap-2">
        {isRunning ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 gap-1.5 rounded-lg border-rose-500/35 bg-rose-500/15 px-3.5 text-[12.5px] font-medium text-rose-600 shadow-none hover:bg-rose-500/20 hover:text-rose-600 dark:text-rose-300 dark:hover:text-rose-200"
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
            variant="outline"
            className="h-8 gap-1.5 rounded-lg border-border/80 bg-muted/35 px-3.5 text-[12.5px] font-medium text-foreground shadow-none hover:bg-foreground/[0.06]"
            onClick={onRun}
            disabled={isAnyRunning}
          >
            <Play className="size-3 fill-current text-[#6b8fd4] dark:text-[#9eb7e5]" />
            Run
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="Server actions"
              className="size-8 rounded-lg border-border/80 bg-muted/35 text-muted-foreground shadow-none hover:bg-foreground/[0.06] hover:text-foreground"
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
            <DropdownMenuItem onClick={onOpenCommands}>
              <Terminal className="size-3.5" />
              Commands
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
        <div className="hidden md:flex">
          <WindowControls />
        </div>
      </div>
    </div>
  );
}
