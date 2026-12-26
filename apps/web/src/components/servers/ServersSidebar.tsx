import type { DragEvent, KeyboardEvent } from "react";
import { GripVertical, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HoverTooltip } from "@/components/ui/tooltip";
import type { ServerId } from "@/lib/ids";
import type { DropEdge } from "@/lib/moveServer";
import type { Server } from "@/lib/serversApi";
import { cn } from "@/lib/utils";

interface ServersSidebarProps {
  servers: Server[];
  activeServerId: ServerId | null;
  draggingServerId: ServerId | null;
  serverDropHint: { id: ServerId; edge: DropEdge } | null;
  onSelectServer: (id: ServerId) => void;
  onAddServer: () => void;
  onServerDragStart: (event: DragEvent<HTMLDivElement>, serverId: ServerId) => void;
  onServerDragOver: (event: DragEvent<HTMLDivElement>, targetId: ServerId) => void;
  onServerDragLeave: (targetId: ServerId) => void;
  onServerDrop: (event: DragEvent<HTMLDivElement>, targetId: ServerId) => void;
  onServerDragEnd: () => void;
  onServerReorderKey: (
    event: KeyboardEvent<HTMLSpanElement>,
    serverId: ServerId
  ) => void;
}

export function ServersSidebar({
  servers,
  activeServerId,
  draggingServerId,
  serverDropHint,
  onSelectServer,
  onAddServer,
  onServerDragStart,
  onServerDragOver,
  onServerDragLeave,
  onServerDrop,
  onServerDragEnd,
  onServerReorderKey,
}: ServersSidebarProps) {
  return (
    <aside className="flex shrink-0 flex-col border-b border-border/60 bg-muted/25 lg:w-72 lg:border-r lg:border-b-0">
      <div className="app-drag flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-5">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            Servers
          </span>
          <Badge
            variant="secondary"
            className="size-[22px] rounded-full p-0 text-[11px] tabular-nums"
          >
            {servers.length}
          </Badge>
        </div>
        <HoverTooltip label="Add server" side="bottom">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onAddServer}
            aria-label="Add server"
            className="app-no-drag size-7 text-muted-foreground hover:text-foreground"
          >
            <Plus className="size-4" />
          </Button>
        </HoverTooltip>
      </div>

      <div className="flex gap-1.5 overflow-x-auto p-2.5 lg:flex-1 lg:flex-col lg:overflow-y-auto">
        {servers.map((server) => {
          const isActive = activeServerId === server.id;
          const dropEdge =
            serverDropHint?.id === server.id ? serverDropHint.edge : null;
          return (
            <div
              key={server.id}
              draggable
              onDragStart={(event) => onServerDragStart(event, server.id)}
              onDragOver={(event) => onServerDragOver(event, server.id)}
              onDragLeave={() => onServerDragLeave(server.id)}
              onDrop={(event) => onServerDrop(event, server.id)}
              onDragEnd={onServerDragEnd}
              className={cn(
                "group flex shrink-0 items-center gap-1 rounded-xl pl-1.5 transition-all",
                isActive
                  ? "bg-[#eef3fb] shadow-2xs ring-1 ring-[#9eb7e5]/75 dark:bg-[#9eb7e5]/15 dark:ring-[#9eb7e5]/45"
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
                onKeyDown={(event) => onServerReorderKey(event, server.id)}
                className="flex shrink-0 cursor-grab items-center rounded-sm text-muted-foreground/45 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing"
              >
                <GripVertical className="size-3.5" />
              </span>
              <button
                type="button"
                onClick={() => onSelectServer(server.id)}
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
  );
}
