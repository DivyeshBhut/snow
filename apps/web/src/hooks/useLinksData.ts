import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ALL_FOLDERS, PINNED_FOLDER } from "@/components/links/constants";
import { groupByCategory } from "@/lib/groupByCategory";
import type { LinkId } from "@/lib/ids";
import {
  deleteLink,
  listLinkCategories,
  listLinks,
  reorderLinkCategories,
  reorderLinks,
  toggleLinkPin,
  type Link,
} from "@/lib/linksApi";
import { moveLink } from "@/lib/moveLink";
import { readStoredString, writeStoredValue } from "@/lib/storage";
import { formatHostname } from "@/lib/utils";

export interface LinkMoveInput {
  linkId: LinkId;
  targetId: LinkId | null;
  edge: "before" | "after";
  category: string;
}

export function useLinksData() {
  const [links, setLinks] = useState<Link[]>([]);
  const [categoryOrder, setCategoryOrder] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeFolder, setActiveFolder] = useState<string>(
    () => readStoredString("utility.links.activeFolder") ?? ALL_FOLDERS
  );
  const [query, setQuery] = useState("");
  const [copiedId, setCopiedId] = useState<LinkId | null>(null);

  async function fetchLinks() {
    try {
      setLoading(true);
      const [loadedLinks, loadedCategories] = await Promise.all([
        listLinks(),
        listLinkCategories().catch((): string[] => []),
      ]);
      setLinks(loadedLinks);
      setCategoryOrder(loadedCategories);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load links");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void fetchLinks();
  }, []);

  const groups = useMemo(
    () => groupByCategory(links, categoryOrder),
    [links, categoryOrder]
  );
  const categories = useMemo(
    () => groups.map((group) => group.category),
    [groups]
  );

  useEffect(() => {
    function handleSelectFolder(event: Event) {
      if (
        event instanceof CustomEvent &&
        typeof event.detail === "string" &&
        event.detail
      ) {
        setActiveFolder(event.detail);
      }
    }
    window.addEventListener("utility:select-folder", handleSelectFolder);
    return () =>
      window.removeEventListener("utility:select-folder", handleSelectFolder);
  }, []);

  const pinnedCount = useMemo(
    () => links.filter((link) => link.pinned).length,
    [links]
  );

  useEffect(() => {
    if (loading) return;
    if (activeFolder === PINNED_FOLDER && pinnedCount === 0) {
      setActiveFolder(ALL_FOLDERS);
      return;
    }
    if (
      activeFolder !== ALL_FOLDERS &&
      activeFolder !== PINNED_FOLDER &&
      !categories.includes(activeFolder)
    ) {
      setActiveFolder(ALL_FOLDERS);
    }
  }, [loading, activeFolder, categories, pinnedCount]);

  useEffect(() => {
    writeStoredValue(
      "utility.links.activeFolder",
      activeFolder === ALL_FOLDERS ? null : activeFolder
    );
  }, [activeFolder]);

  const folderItems = useMemo(() => {
    const scoped =
      activeFolder === ALL_FOLDERS
        ? links
        : activeFolder === PINNED_FOLDER
          ? links.filter((link) => link.pinned)
          : links.filter(
              (link) => (link.category.trim() || "General") === activeFolder
            );
    const q = query.trim().toLowerCase();
    const filtered = !q
      ? scoped
      : scoped.filter(
          (link) =>
            link.title.toLowerCase().includes(q) ||
            link.url.toLowerCase().includes(q) ||
            link.category.toLowerCase().includes(q)
        );
    return [...filtered].sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [links, activeFolder, query]);

  const currentFolderForCreate =
    activeFolder === ALL_FOLDERS || activeFolder === PINNED_FOLDER
      ? "General"
      : activeFolder;

  function handleSaved(saved: Link, isEdit: boolean) {
    setLinks((prev) =>
      isEdit
        ? prev.map((link) => (link.id === saved.id ? saved : link))
        : [saved, ...prev]
    );
  }

  function handleCategoryRenamed(from: string, to: string) {
    setLinks((prev) =>
      prev.map((link) =>
        link.category === from ? { ...link, category: to } : link
      )
    );
    setCategoryOrder((prev) =>
      prev.map((category) => (category === from ? to : category))
    );
    if (activeFolder === from) {
      setActiveFolder(to);
    }
  }

  function handleCopyUrl(link: Link) {
    void navigator.clipboard?.writeText(link.url);
    setCopiedId(link.id);
    toast.success(`Copied ${formatHostname(link.url)}`);
    window.setTimeout(() => {
      setCopiedId((current) => (current === link.id ? null : current));
    }, 1500);
  }

  async function handleTogglePin(link: Link) {
    const nextPinned = !link.pinned;
    setLinks((prev) =>
      prev.map((item) =>
        item.id === link.id ? { ...item, pinned: nextPinned } : item
      )
    );
    try {
      const updated = await toggleLinkPin(link.id, nextPinned);
      setLinks((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      toast.success(
        nextPinned ? `Pinned "${link.title}"` : `Unpinned "${link.title}"`
      );
    } catch (err) {
      setLinks((prev) =>
        prev.map((item) =>
          item.id === link.id ? { ...item, pinned: link.pinned } : item
        )
      );
      toast.error(
        err instanceof Error ? err.message : "Failed to update pin state"
      );
    }
  }

  async function deleteLinkItem(link: Link) {
    await deleteLink(link.id);
    setLinks((prev) => prev.filter((item) => item.id !== link.id));
  }

  async function persistMove({
    linkId,
    targetId,
    edge,
    category,
  }: LinkMoveInput) {
    const previous = links;
    const next = moveLink(links, linkId, targetId, edge, category);
    if (next === previous) return;

    setLinks(next);
    try {
      await reorderLinks(
        next.map((link) => ({ id: link.id, category: link.category }))
      );
    } catch (err) {
      setLinks(previous);
      toast.error(
        err instanceof Error ? err.message : "Failed to save link order"
      );
    }
  }

  async function persistFolderOrder(nextOrder: string[]) {
    const previous = categoryOrder;
    setCategoryOrder(nextOrder);
    try {
      await reorderLinkCategories(nextOrder);
    } catch (err) {
      setCategoryOrder(previous);
      toast.error(
        err instanceof Error ? err.message : "Failed to save folder order"
      );
    }
  }

  return {
    links,
    loading,
    activeFolder,
    setActiveFolder,
    query,
    setQuery,
    copiedId,
    groups,
    categories,
    pinnedCount,
    folderItems,
    currentFolderForCreate,
    handleSaved,
    handleCategoryRenamed,
    handleCopyUrl,
    handleTogglePin,
    deleteLinkItem,
    persistMove,
    persistFolderOrder,
  };
}
