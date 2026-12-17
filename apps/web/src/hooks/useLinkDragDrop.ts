import { useState, type DragEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { moveCategory } from "@/lib/groupByCategory";
import type { LinkId } from "@/lib/ids";
import type { Link } from "@/lib/linksApi";
import type { LinkMoveInput } from "./useLinksData";

interface UseLinkDragDropOptions {
  links: Link[];
  categories: string[];
  folderItems: Link[];
  persistMove: (input: LinkMoveInput) => Promise<void>;
  persistFolderOrder: (nextOrder: string[]) => Promise<void>;
}

export function useLinkDragDrop({
  links,
  categories,
  folderItems,
  persistMove,
  persistFolderOrder,
}: UseLinkDragDropOptions) {
  const [draggingId, setDraggingId] = useState<LinkId | null>(null);
  const [draggingFolder, setDraggingFolder] = useState<string | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const [folderDropHint, setFolderDropHint] = useState<{
    category: string;
    edge: "before" | "after";
  } | null>(null);
  const [dropHint, setDropHint] = useState<{
    id: LinkId;
    edge: "before" | "after";
  } | null>(null);

  function handleDragStart(event: DragEvent<HTMLLIElement>, link: Link) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(link.id));
    setDraggingId(link.id);
  }

  function handleDragOverLink(event: DragEvent<HTMLLIElement>, target: Link) {
    if (draggingId === null || draggingId === target.id) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const rect = event.currentTarget.getBoundingClientRect();
    setDropHint({
      id: target.id,
      edge: event.clientY < rect.top + rect.height / 2 ? "before" : "after",
    });
  }

  async function handleDropOnLink(
    event: DragEvent<HTMLLIElement>,
    target: Link
  ) {
    event.preventDefault();
    const linkId = draggingId;
    setDraggingId(null);
    setDropHint(null);
    setDragOverFolder(null);
    if (linkId === null || linkId === target.id) return;

    const rect = event.currentTarget.getBoundingClientRect();
    const edge =
      event.clientY < rect.top + rect.height / 2 ? "before" : "after";
    await persistMove({
      linkId,
      targetId: target.id,
      edge,
      category: target.category,
    });
  }

  function handleFolderDragStart(
    event: DragEvent<HTMLDivElement>,
    category: string
  ) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-utility-folder", category);
    setDraggingFolder(category);
  }

  function handleFolderDragOver(
    event: DragEvent<HTMLDivElement>,
    targetCategory: string
  ) {
    if (draggingFolder !== null) {
      if (draggingFolder === targetCategory) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      const rect = event.currentTarget.getBoundingClientRect();
      setFolderDropHint({
        category: targetCategory,
        edge: event.clientY < rect.top + rect.height / 2 ? "before" : "after",
      });
      return;
    }

    if (draggingId !== null) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      setDragOverFolder(targetCategory);
    }
  }

  function handleFolderDragLeave(category: string) {
    setDragOverFolder(null);
    setFolderDropHint((prev) => (prev?.category === category ? null : prev));
  }

  async function handleDropOnFolder(
    event: DragEvent<HTMLDivElement>,
    category: string
  ) {
    event.preventDefault();
    if (draggingFolder !== null) {
      const source = draggingFolder;
      setDraggingFolder(null);
      setFolderDropHint(null);
      if (source === category) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const edge =
        event.clientY < rect.top + rect.height / 2 ? "before" : "after";
      const nextOrder = moveCategory(categories, source, category, edge);
      await persistFolderOrder(nextOrder);
      return;
    }

    const linkId = draggingId;
    setDraggingId(null);
    setDropHint(null);
    setDragOverFolder(null);
    if (linkId === null) return;

    const moved = links.find((item) => item.id === linkId);
    if (!moved || moved.category === category) return;
    await persistMove({ linkId, targetId: null, edge: "after", category });
    toast.success(`Moved "${moved.title}" to ${category}`);
  }

  function handleFolderDragEnd() {
    setDraggingFolder(null);
    setFolderDropHint(null);
    setDragOverFolder(null);
  }

  function handleLinkDragEnd() {
    setDraggingId(null);
    setDropHint(null);
    setDragOverFolder(null);
  }

  function handleFolderReorderKey(
    event: KeyboardEvent<HTMLSpanElement>,
    category: string
  ) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();

    const index = categories.indexOf(category);
    if (index === -1) return;

    const previous = categories[index - 1];
    const next = categories[index + 1];
    if (event.key === "ArrowUp" && previous) {
      void persistFolderOrder(
        moveCategory(categories, category, previous, "before")
      );
    } else if (event.key === "ArrowDown" && next) {
      void persistFolderOrder(
        moveCategory(categories, category, next, "after")
      );
    }
  }

  function handleReorderKey(event: KeyboardEvent<HTMLSpanElement>, link: Link) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();

    const siblings = folderItems.filter(
      (sibling) => sibling.category === link.category
    );
    const index = siblings.findIndex((sibling) => sibling.id === link.id);
    if (index === -1) return;

    const previous = siblings[index - 1];
    const next = siblings[index + 1];
    if (event.key === "ArrowUp" && previous) {
      void persistMove({
        linkId: link.id,
        targetId: previous.id,
        edge: "before",
        category: link.category,
      });
    } else if (event.key === "ArrowDown" && next) {
      void persistMove({
        linkId: link.id,
        targetId: next.id,
        edge: "after",
        category: link.category,
      });
    }
  }

  return {
    draggingId,
    draggingFolder,
    dragOverFolder,
    folderDropHint,
    dropHint,
    handleDragStart,
    handleDragOverLink,
    handleDropOnLink,
    handleFolderDragStart,
    handleFolderDragOver,
    handleFolderDragLeave,
    handleDropOnFolder,
    handleFolderDragEnd,
    handleLinkDragEnd,
    handleFolderReorderKey,
    handleReorderKey,
  };
}
