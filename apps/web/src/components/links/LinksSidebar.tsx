import type { DragEvent, KeyboardEvent } from "react";
import {
  Folder,
  FolderOpen,
  Globe,
  GripVertical,
  Pencil,
  Star,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { HoverTooltip } from "@/components/ui/tooltip";
import type { CategoryGroup } from "@/lib/groupByCategory";
import type { Link } from "@/lib/linksApi";
import { cn } from "@/lib/utils";
import { ALL_FOLDERS, PINNED_FOLDER } from "./constants";

interface LinksSidebarProps {
  linksCount: number;
  pinnedCount: number;
  groups: CategoryGroup<Link>[];
  activeFolder: string;
  onSelectFolder: (folder: string) => void;
  onRenameFolder: (category: string) => void;
  draggingFolder: string | null;
  dragOverFolder: string | null;
  folderDropHint: { category: string; edge: "before" | "after" } | null;
  onFolderDragStart: (event: DragEvent<HTMLDivElement>, category: string) => void;
  onFolderDragOver: (event: DragEvent<HTMLDivElement>, category: string) => void;
  onFolderDragLeave: (category: string) => void;
  onFolderDrop: (event: DragEvent<HTMLDivElement>, category: string) => void;
  onFolderDragEnd: () => void;
  onFolderReorderKey: (
    event: KeyboardEvent<HTMLSpanElement>,
    category: string
  ) => void;
}

export function LinksSidebar({
  linksCount,
  pinnedCount,
  groups,
  activeFolder,
  onSelectFolder,
  onRenameFolder,
  draggingFolder,
  dragOverFolder,
  folderDropHint,
  onFolderDragStart,
  onFolderDragOver,
  onFolderDragLeave,
  onFolderDrop,
  onFolderDragEnd,
  onFolderReorderKey,
}: LinksSidebarProps) {
  return (
    <aside className="flex shrink-0 flex-col border-b border-border/60 bg-muted/25 lg:w-64 lg:border-r lg:border-b-0">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-border/60 px-4">
        <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          Folders
        </span>
      </div>

      <nav
        aria-label="Link folders"
        className="flex gap-1.5 overflow-x-auto p-2.5 lg:flex-1 lg:flex-col lg:overflow-y-auto"
      >
        <button
          type="button"
          onClick={() => onSelectFolder(ALL_FOLDERS)}
          className={cn(
            "flex shrink-0 cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition-all",
            activeFolder === ALL_FOLDERS
              ? "bg-[#eef3fb] font-medium text-foreground ring-1 ring-[#9eb7e5]/75 dark:bg-[#9eb7e5]/15 dark:ring-[#9eb7e5]/45"
              : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
          )}
        >
          <span className="flex items-center gap-2">
            <Globe className="size-4 shrink-0" />
            <span>All links</span>
          </span>
          <Badge
            variant="secondary"
            className="size-[22px] p-0 text-[11px] tabular-nums"
          >
            {linksCount}
          </Badge>
        </button>

        {pinnedCount > 0 && (
          <button
            type="button"
            onClick={() => onSelectFolder(PINNED_FOLDER)}
            className={cn(
              "flex shrink-0 cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition-all",
              activeFolder === PINNED_FOLDER
                ? "bg-[#eef3fb] font-medium text-foreground ring-1 ring-[#9eb7e5]/75 dark:bg-[#9eb7e5]/15 dark:ring-[#9eb7e5]/45"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            )}
          >
            <span className="flex items-center gap-2">
              <Star className="size-4 shrink-0 fill-amber-400 text-amber-500" />
              <span>Pinned</span>
            </span>
            <Badge
              variant="secondary"
              className="size-[22px] p-0 text-[11px] tabular-nums"
            >
              {pinnedCount}
            </Badge>
          </button>
        )}

        {groups.map((group) => {
          const isActive = activeFolder === group.category;
          const isDropTarget = dragOverFolder === group.category;

          return (
            <div
              key={group.category}
              draggable
              onDragStart={(event) => onFolderDragStart(event, group.category)}
              onDragOver={(event) => onFolderDragOver(event, group.category)}
              onDragLeave={() => onFolderDragLeave(group.category)}
              onDrop={(event) => onFolderDrop(event, group.category)}
              onDragEnd={onFolderDragEnd}
              className={cn(
                "group flex shrink-0 items-center gap-1 rounded-lg pl-1.5 transition-colors",
                isActive
                  ? "bg-background font-medium text-foreground shadow-2xs ring-1 ring-border/70"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                draggingFolder === group.category && "opacity-40",
                isDropTarget && "bg-primary/5 ring-2 ring-primary",
                folderDropHint?.category === group.category &&
                  (folderDropHint.edge === "before"
                    ? "shadow-[inset_0_2px_0_var(--primary)]"
                    : "shadow-[inset_0_-2px_0_var(--primary)]")
              )}
            >
              <span
                tabIndex={0}
                aria-label={`Reorder ${group.category} folder. Use the arrow keys to move it.`}
                onKeyDown={(event) => onFolderReorderKey(event, group.category)}
                className="flex shrink-0 cursor-grab items-center rounded-sm text-muted-foreground/45 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing"
              >
                <GripVertical className="size-3.5" />
              </span>
              <button
                type="button"
                onClick={() => onSelectFolder(group.category)}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-2 pr-2 pl-1 text-left text-sm"
              >
                {isActive ? (
                  <FolderOpen className="size-4 shrink-0 text-primary" />
                ) : (
                  <Folder className="size-4 shrink-0" />
                )}
                <span className="truncate">{group.category}</span>
              </button>
              <HoverTooltip label={`Rename ${group.category}`} side="top">
                <button
                  type="button"
                  onClick={() => onRenameFolder(group.category)}
                  aria-label={`Rename ${group.category} folder`}
                  className="mr-0.5 hidden size-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground group-hover:flex focus-visible:flex hover:bg-muted hover:text-foreground"
                >
                  <Pencil className="size-3" />
                </button>
              </HoverTooltip>
              <span className="pr-2.5 text-xs text-muted-foreground tabular-nums">
                {group.items.length}
              </span>
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
