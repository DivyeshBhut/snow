import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Folder,
  FolderOpen,
  Globe,
  GripVertical,
  Link2,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { HoverTooltip } from "@/components/ui/tooltip";
import { groupByCategory, moveCategory } from "@/lib/groupByCategory";
import { type LinkId } from "@/lib/ids";
import {
  createLink,
  deleteLink,
  listLinkCategories,
  listLinks,
  renameLinkCategory,
  reorderLinkCategories,
  reorderLinks,
  toggleLinkPin,
  updateLink,
  type Link,
  type LinkInput,
} from "@/lib/linksApi";
import { moveLink } from "@/lib/moveLink";
import { readStoredString, writeStoredValue } from "@/lib/storage";
import { cn, formatHostname } from "@/lib/utils";

const ALL_FOLDERS = "__ALL__";
const PINNED_FOLDER = "__PINNED__";

function normalizeUrlKey(raw: string): string {
  const normalized = normalizeUrlInput(raw);
  if (!normalized) return "";
  try {
    const parsed = new URL(normalized);
    const pathname = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin.toLowerCase()}${pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return normalized.toLowerCase().replace(/\/+$/, "");
  }
}

function normalizeUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function getFaviconUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(parsed.hostname)}&sz=64`;
  } catch {
    return null;
  }
}

function SiteAvatar({ url, title }: { url: string; title: string }) {
  const [failed, setFailed] = useState(false);
  const favicon = getFaviconUrl(url);
  const initials = (title.trim() || formatHostname(url))
    .slice(0, 2)
    .toUpperCase();

  useEffect(() => {
    setFailed(false);
  }, [url]);

  const showFavicon = Boolean(favicon && !failed);

  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/60 text-[11px] font-medium",
        showFavicon
          ? "bg-white dark:border-white/15 dark:bg-zinc-100"
          : "bg-muted/60 text-muted-foreground"
      )}
    >
      {showFavicon && favicon ? (
        <img
          src={favicon}
          alt=""
          onError={() => setFailed(true)}
          className="size-4.5 rounded-[3px] object-contain"
        />
      ) : (
        initials
      )}
    </span>
  );
}

interface LinkFormDialogProps {
  open: boolean;
  link: Link | null;
  defaultCategory: string;
  categories: string[];
  existingLinks: Link[];
  onOpenChange: (open: boolean) => void;
  onSaved: (link: Link, isEdit: boolean) => void;
}

function LinkFormDialog({
  open,
  link,
  defaultCategory,
  categories,
  existingLinks,
  onOpenChange,
  onSaved,
}: LinkFormDialogProps) {
  const [values, setValues] = useState<LinkInput>({
    title: "",
    url: "",
    category: defaultCategory,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setValues(
      link
        ? { title: link.title, url: link.url, category: link.category }
        : { title: "", url: "", category: defaultCategory || "General" }
    );
  }, [open, link, defaultCategory]);

  function setField<K extends keyof LinkInput>(key: K, value: LinkInput[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  const duplicateMatch = useMemo(() => {
    const key = normalizeUrlKey(values.url);
    if (!key) return null;
    return (
      existingLinks.find(
        (item) => item.id !== link?.id && normalizeUrlKey(item.url) === key
      ) ?? null
    );
  }, [existingLinks, link?.id, values.url]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedUrl = normalizeUrlInput(values.url);
    const title = values.title.trim() || formatHostname(normalizedUrl);
    if (!title) {
      toast.error("Title is required");
      return;
    }

    try {
      setSaving(true);
      const input: LinkInput = {
        title,
        url: normalizedUrl,
        category: values.category.trim() || "General",
      };
      const saved = link
        ? await updateLink(link.id, input)
        : await createLink(input);
      toast.success(link ? "Link updated" : "Link added");
      onSaved(saved, Boolean(link));
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save link");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{link ? "Edit link" : "Add link"}</DialogTitle>
          <DialogDescription>
            {link
              ? "Update this saved link or move it to another folder."
              : "Save a link and organize it inside a folder."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="link-title">Title</Label>
            <Input
              id="link-title"
              value={values.title}
              onChange={(event) => setField("title", event.target.value)}
              placeholder="e.g. Project dashboard"
              autoFocus
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="link-url">URL</Label>
            <Input
              id="link-url"
              type="url"
              value={values.url}
              onChange={(event) => setField("url", event.target.value)}
              placeholder="https://"
              required
            />
            {duplicateMatch && (
              <p className="flex items-start gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-700 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>
                  Already saved as{" "}
                  <span className="font-medium">{duplicateMatch.title}</span> in{" "}
                  <span className="font-medium">{duplicateMatch.category}</span>.
                </span>
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="link-category">Folder</Label>
            <Input
              id="link-category"
              list="link-category-options"
              value={values.category}
              onChange={(event) => setField("category", event.target.value)}
              placeholder="General"
            />
            <datalist id="link-category-options">
              {categories.map((category) => (
                <option key={category} value={category} />
              ))}
            </datalist>
            <p className="text-xs text-muted-foreground">
              Pick an existing folder or type a new one.
            </p>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : link ? "Save changes" : "Add link"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface RenameCategoryDialogProps {
  category: string | null;
  onOpenChange: (open: boolean) => void;
  onRenamed: (from: string, to: string) => void;
}

function RenameCategoryDialog({
  category,
  onOpenChange,
  onRenamed,
}: RenameCategoryDialogProps) {
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (category !== null) setValue(category);
  }, [category]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (category === null) return;

    const next = value.trim();
    if (!next) {
      toast.error("Folder name is required");
      return;
    }
    if (next === category) {
      onOpenChange(false);
      return;
    }

    try {
      setSaving(true);
      await renameLinkCategory(category, next);
      toast.success("Folder renamed");
      onRenamed(category, next);
      onOpenChange(false);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to rename folder"
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={category !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Rename folder</DialogTitle>
          <DialogDescription>
            Every link in this folder moves to the new folder name.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="category-name">Folder name</Label>
            <Input
              id="category-name"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              autoFocus
              required
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface LinksPageProps {
  headerActionsContainer?: HTMLElement | null;
}

export function LinksPage({ headerActionsContainer }: LinksPageProps) {
  const [links, setLinks] = useState<Link[]>([]);
  const [categoryOrder, setCategoryOrder] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeFolder, setActiveFolder] = useState<string>(
    () => readStoredString("utility.links.activeFolder") ?? ALL_FOLDERS
  );
  const [query, setQuery] = useState("");
  const [copiedId, setCopiedId] = useState<LinkId | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingLink, setEditingLink] = useState<Link | null>(null);
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Link | null>(null);
  const [deleting, setDeleting] = useState(false);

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

  const searchRef = useRef<HTMLInputElement>(null);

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

  useEffect(() => {
    function handleSlashKey(event: globalThis.KeyboardEvent) {
      if (
        event.key === "/" &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement) &&
        !(event.target instanceof HTMLSelectElement)
      ) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener("keydown", handleSlashKey);
    return () => window.removeEventListener("keydown", handleSlashKey);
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

  function openAddDialog() {
    setEditingLink(null);
    setDialogOpen(true);
  }

  function openEditDialog(link: Link) {
    setEditingLink(link);
    setDialogOpen(true);
  }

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
      toast.success(nextPinned ? `Pinned "${link.title}"` : `Unpinned "${link.title}"`);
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

  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      setDeleting(true);
      await deleteLink(deleteTarget.id);
      setLinks((prev) => prev.filter((link) => link.id !== deleteTarget.id));
      toast.success(`Deleted "${deleteTarget.title}"`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete link");
    } finally {
      setDeleting(false);
    }
  }

  async function persistMove({
    linkId,
    targetId,
    edge,
    category,
  }: {
    linkId: LinkId;
    targetId: LinkId | null;
    edge: "before" | "after";
    category: string;
  }) {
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

  function handleDragStart(event: DragEvent<HTMLLIElement>, link: Link) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(link.id));
    setDraggingId(link.id);
  }

  function handleDragOverLink(
    event: DragEvent<HTMLLIElement>,
    target: Link
  ) {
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

  function handleReorderKey(
    event: KeyboardEvent<HTMLSpanElement>,
    link: Link
  ) {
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

  function openLinksInNewTabs({
    items,
    label,
  }: {
    items: readonly Link[];
    label?: string;
  }) {
    if (items.length === 0) return;
    let blocked = 0;
    for (const item of items) {
      // Omit "noopener" from windowFeatures so browsers return a WindowProxy
      // when allowed (and null only when blocked), then sever opener manually.
      const win = window.open(item.url, "_blank");
      if (!win) {
        blocked += 1;
      } else {
        try {
          win.opener = null;
        } catch {
          // ignore cross-origin restrictions
        }
      }
    }

    if (blocked > 0) {
      toast.warning(
        `Opened ${items.length - blocked} of ${items.length} tabs. Allow pop-ups for this site to open all links at once.`
      );
      return;
    }

    toast.success(
      label
        ? `Opened ${items.length} ${items.length === 1 ? "link" : "links"} from ${label}`
        : `Opened ${items.length} ${items.length === 1 ? "link" : "links"}`
    );
  }

  const navbarControls = (
    <div className="flex items-center gap-2">
      <div className="relative hidden sm:block">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={searchRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search links... ( / )"
          aria-label="Search links"
          className="h-8 w-52 rounded-lg pr-7 pl-8 text-xs md:w-60"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Clear search"
            className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
      <Button
        type="button"
        size="sm"
        className="gap-1.5"
        onClick={openAddDialog}
      >
        <Plus className="size-3.5" />
        Add link
      </Button>
    </div>
  );

  return (
    <div className="flex min-h-full flex-col lg:h-full">
      {headerActionsContainer ? (
        createPortal(navbarControls, headerActionsContainer)
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-2 border-b border-border/60 px-5 py-2.5">
          {navbarControls}
        </div>
      )}

      {loading ? (
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          Loading links...
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <aside className="flex shrink-0 flex-col border-b border-border/70 bg-muted/20 lg:w-64 lg:border-r lg:border-b-0">
            <div className="flex h-11 shrink-0 items-center justify-between border-b border-border/60 px-4">
              <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Folders
              </span>
            </div>

            <nav
              aria-label="Link folders"
              className="flex gap-1 overflow-x-auto p-2 lg:flex-1 lg:flex-col lg:overflow-y-auto"
            >
              <button
                type="button"
                onClick={() => setActiveFolder(ALL_FOLDERS)}
                className={cn(
                  "flex shrink-0 cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors",
                  activeFolder === ALL_FOLDERS
                    ? "bg-background font-medium text-foreground shadow-2xs ring-1 ring-border/70"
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
                  {links.length}
                </Badge>
              </button>

              {pinnedCount > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveFolder(PINNED_FOLDER)}
                  className={cn(
                    "flex shrink-0 cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors",
                    activeFolder === PINNED_FOLDER
                      ? "bg-background font-medium text-foreground shadow-2xs ring-1 ring-border/70"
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
                    onDragStart={(event) =>
                      handleFolderDragStart(event, group.category)
                    }
                    onDragOver={(event) =>
                      handleFolderDragOver(event, group.category)
                    }
                    onDragLeave={() => {
                      setDragOverFolder(null);
                      setFolderDropHint((prev) =>
                        prev?.category === group.category ? null : prev
                      );
                    }}
                    onDrop={(event) =>
                      void handleDropOnFolder(event, group.category)
                    }
                    onDragEnd={() => {
                      setDraggingFolder(null);
                      setFolderDropHint(null);
                      setDragOverFolder(null);
                    }}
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
                      onKeyDown={(event) =>
                        handleFolderReorderKey(event, group.category)
                      }
                      className="flex shrink-0 cursor-grab items-center rounded-sm text-muted-foreground/45 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing"
                    >
                      <GripVertical className="size-3.5" />
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveFolder(group.category)}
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
                        onClick={() => setRenameTarget(group.category)}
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

          <section className="flex min-w-0 flex-1 flex-col bg-background">
            <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border/60 bg-muted/25 px-5">
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="truncate text-sm font-medium text-foreground">
                  {activeFolder === ALL_FOLDERS
                    ? "All links"
                    : activeFolder === PINNED_FOLDER
                      ? "Pinned"
                      : activeFolder}
                </h2>
              </div>

              <div className="flex items-center gap-2">
                {query && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setQuery("")}
                    className="h-7 px-2 text-xs text-muted-foreground"
                  >
                    Clear search
                  </Button>
                )}
                {folderItems.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      openLinksInNewTabs({
                        items: folderItems,
                        label:
                          activeFolder === ALL_FOLDERS
                            ? undefined
                            : activeFolder,
                      })
                    }
                    className="h-7 gap-1.5 px-2.5 text-xs"
                  >
                    <ExternalLink className="size-3" />
                    Open all
                  </Button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-2">
              {folderItems.length === 0 ? (
                <div className="flex h-full min-h-48 flex-col items-center justify-center gap-3 text-center">
                  <div className="flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                    <Link2 className="size-5" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      {links.length === 0
                        ? "No links saved yet"
                        : "No matching links"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {links.length === 0
                        ? "Click Add link to save your first bookmark."
                        : "Try clearing your search or picking another folder."}
                    </p>
                  </div>
                </div>
              ) : (
                <ul className="divide-y divide-border/50">
                  {folderItems.map((link) => (
                    <li
                      key={link.id}
                      draggable
                      onDragStart={(event) => handleDragStart(event, link)}
                      onDragOver={(event) => handleDragOverLink(event, link)}
                      onDrop={(event) => void handleDropOnLink(event, link)}
                      onDragEnd={() => {
                        setDraggingId(null);
                        setDropHint(null);
                        setDragOverFolder(null);
                      }}
                      className={cn(
                        "group flex items-center gap-2.5 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted/40",
                        draggingId === link.id && "opacity-40",
                        dropHint?.id === link.id &&
                          (dropHint.edge === "before"
                            ? "shadow-[inset_0_2px_0_var(--primary)]"
                            : "shadow-[inset_0_-2px_0_var(--primary)]")
                      )}
                    >
                      <span
                        tabIndex={0}
                        aria-label={`Reorder ${link.title}. Use the arrow keys to move it.`}
                        onKeyDown={(event) => handleReorderKey(event, link)}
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
                          {(activeFolder === ALL_FOLDERS ||
                            activeFolder === PINNED_FOLDER) && (
                            <Badge
                              variant="secondary"
                              className="shrink-0 text-[10px] font-normal"
                            >
                              {link.category}
                            </Badge>
                          )}
                          <ExternalLink className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                        </div>
                        <p className="truncate text-xs text-muted-foreground">
                          {link.url}
                        </p>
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
                            onClick={() => void handleTogglePin(link)}
                            aria-label={
                              link.pinned
                                ? `Unpin ${link.title}`
                                : `Pin ${link.title}`
                            }
                            aria-pressed={link.pinned}
                            className={cn(
                              "transition-opacity",
                              link.pinned
                                ? "text-amber-500 opacity-100 hover:text-amber-600"
                                : "text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-amber-500 focus-visible:opacity-100"
                            )}
                          >
                            <Star
                              className={cn(
                                "size-3.5",
                                link.pinned && "fill-amber-400"
                              )}
                            />
                          </Button>
                        </HoverTooltip>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleCopyUrl(link)}
                          className={cn(
                            "h-7 gap-1 px-2 text-xs transition-opacity",
                            copiedId === link.id
                              ? "opacity-100"
                              : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                          )}
                        >
                          {copiedId === link.id ? (
                            <Check className="size-3 text-emerald-600" />
                          ) : (
                            <Copy className="size-3" />
                          )}
                          {copiedId === link.id ? "Copied" : "Copy"}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-primary focus-visible:opacity-100"
                          onClick={() => openEditDialog(link)}
                          aria-label={`Edit ${link.title}`}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100"
                          onClick={() => setDeleteTarget(link)}
                          aria-label={`Delete ${link.title}`}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      )}

      <LinkFormDialog
        open={dialogOpen}
        link={editingLink}
        defaultCategory={currentFolderForCreate}
        categories={categories}
        existingLinks={links}
        onOpenChange={setDialogOpen}
        onSaved={handleSaved}
      />

      <RenameCategoryDialog
        category={renameTarget}
        onOpenChange={(open) => !open && setRenameTarget(null)}
        onRenamed={handleCategoryRenamed}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete link</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete{" "}
              <span className="font-semibold text-foreground">
                {deleteTarget?.title}
              </span>
              ? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleting}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {deleting ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
