import type { DragEvent, KeyboardEvent } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  GripVertical,
  Pencil,
  Star,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HoverTooltip } from "@/components/ui/tooltip";
import type { Link } from "@/lib/linksApi";
import { cn } from "@/lib/utils";
import { SiteAvatar } from "./SiteAvatar";

interface LinkListItemProps {
  link: Link;
  showCategoryBadge: boolean;
  copied: boolean;
  dragging: boolean;
  dropHintEdge: "before" | "after" | null;
  onDragStart: (event: DragEvent<HTMLLIElement>, link: Link) => void;
  onDragOver: (event: DragEvent<HTMLLIElement>, link: Link) => void;
  onDrop: (event: DragEvent<HTMLLIElement>, link: Link) => void;
  onDragEnd: () => void;
  onReorderKey: (event: KeyboardEvent<HTMLSpanElement>, link: Link) => void;
  onTogglePin: (link: Link) => void;
  onCopy: (link: Link) => void;
  onEdit: (link: Link) => void;
  onDelete: (link: Link) => void;
}

export function LinkListItem({
  link,
  showCategoryBadge,
  copied,
  dragging,
  dropHintEdge,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onReorderKey,
  onTogglePin,
  onCopy,
  onEdit,
  onDelete,
}: LinkListItemProps) {
  return (
    <li
      draggable
      onDragStart={(event) => onDragStart(event, link)}
      onDragOver={(event) => onDragOver(event, link)}
      onDrop={(event) => onDrop(event, link)}
      onDragEnd={onDragEnd}
      className={cn(
        "group flex items-center gap-2.5 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-muted/50",
        dragging && "opacity-40",
        dropHintEdge === "before" &&
          "shadow-[inset_0_2px_0_var(--primary)]",
        dropHintEdge === "after" &&
          "shadow-[inset_0_-2px_0_var(--primary)]"
      )}
    >
      <span
        tabIndex={0}
        aria-label={`Reorder ${link.title}. Use the arrow keys to move it.`}
        onKeyDown={(event) => onReorderKey(event, link)}
        className="flex shrink-0 cursor-grab items-center rounded-sm text-muted-foreground/45 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing"
      >
        <GripVertical className="size-3.5" />
      </span>

      <SiteAvatar url={link.url} title={link.title} />

      <a
        href={link.url}
        target="_blank"
        rel="noreferrer"
        className="min-w-0 flex-1 focus-visible:outline-none"
      >
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium text-foreground">
            {link.title}
          </span>
          {showCategoryBadge && (
            <Badge
              variant="secondary"
              className="shrink-0 rounded-md bg-sky-50 px-2 py-0 text-[10px] font-medium text-sky-700 dark:bg-sky-500/15 dark:text-sky-300"
            >
              {link.category}
            </Badge>
          )}
          <ExternalLink className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
        </div>
        <p className="truncate text-xs text-muted-foreground">{link.url}</p>
      </a>

      <div className="flex shrink-0 items-center gap-1">
        <HoverTooltip
          label={link.pinned ? "Unpin link" : "Pin link"}
          side="top"
        >
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => onTogglePin(link)}
            aria-label={link.pinned ? `Unpin ${link.title}` : `Pin ${link.title}`}
            aria-pressed={link.pinned}
            className={cn(
              "transition-opacity",
              link.pinned
                ? "text-amber-500 opacity-100 hover:text-amber-600"
                : "text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-amber-500 focus-visible:opacity-100"
            )}
          >
            <Star
              className={cn("size-3.5", link.pinned && "fill-amber-400")}
            />
          </Button>
        </HoverTooltip>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onCopy(link)}
          className={cn(
            "h-7 gap-1 px-2 text-xs transition-opacity",
            copied
              ? "opacity-100"
              : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          )}
        >
          {copied ? (
            <Check className="size-3 text-emerald-600" />
          ) : (
            <Copy className="size-3" />
          )}
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-primary focus-visible:opacity-100"
          onClick={() => onEdit(link)}
          aria-label={`Edit ${link.title}`}
        >
          <Pencil className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100"
          onClick={() => onDelete(link)}
          aria-label={`Delete ${link.title}`}
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>
    </li>
  );
}
