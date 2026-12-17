import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, Link2, Plus, Search, X } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LinkFormDialog } from "@/components/links/LinkFormDialog";
import { LinkListItem } from "@/components/links/LinkListItem";
import { LinksSidebar } from "@/components/links/LinksSidebar";
import { RenameCategoryDialog } from "@/components/links/RenameCategoryDialog";
import { ALL_FOLDERS, PINNED_FOLDER } from "@/components/links/constants";
import { useLinkDragDrop } from "@/hooks/useLinkDragDrop";
import { useLinksData } from "@/hooks/useLinksData";
import type { Link } from "@/lib/linksApi";

interface LinksPageProps {
  headerActionsContainer?: HTMLElement | null;
}

export function LinksPage({ headerActionsContainer }: LinksPageProps) {
  const {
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
  } = useLinksData();

  const drag = useLinkDragDrop({
    links,
    categories,
    folderItems,
    persistMove,
    persistFolderOrder,
  });

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingLink, setEditingLink] = useState<Link | null>(null);
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Link | null>(null);
  const [deleting, setDeleting] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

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

  function openAddDialog() {
    setEditingLink(null);
    setDialogOpen(true);
  }

  function openEditDialog(link: Link) {
    setEditingLink(link);
    setDialogOpen(true);
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      setDeleting(true);
      await deleteLinkItem(deleteTarget);
      toast.success(`Deleted "${deleteTarget.title}"`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete link");
    } finally {
      setDeleting(false);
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
          <LinksSidebar
            linksCount={links.length}
            pinnedCount={pinnedCount}
            groups={groups}
            activeFolder={activeFolder}
            onSelectFolder={setActiveFolder}
            onRenameFolder={setRenameTarget}
            draggingFolder={drag.draggingFolder}
            dragOverFolder={drag.dragOverFolder}
            folderDropHint={drag.folderDropHint}
            onFolderDragStart={drag.handleFolderDragStart}
            onFolderDragOver={drag.handleFolderDragOver}
            onFolderDragLeave={drag.handleFolderDragLeave}
            onFolderDrop={drag.handleDropOnFolder}
            onFolderDragEnd={drag.handleFolderDragEnd}
            onFolderReorderKey={drag.handleFolderReorderKey}
          />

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
                    <LinkListItem
                      key={link.id}
                      link={link}
                      showCategoryBadge={
                        activeFolder === ALL_FOLDERS ||
                        activeFolder === PINNED_FOLDER
                      }
                      copied={copiedId === link.id}
                      dragging={drag.draggingId === link.id}
                      dropHintEdge={
                        drag.dropHint?.id === link.id
                          ? drag.dropHint.edge
                          : null
                      }
                      onDragStart={drag.handleDragStart}
                      onDragOver={drag.handleDragOverLink}
                      onDrop={drag.handleDropOnLink}
                      onDragEnd={drag.handleLinkDragEnd}
                      onReorderKey={drag.handleReorderKey}
                      onTogglePin={(item) => void handleTogglePin(item)}
                      onCopy={handleCopyUrl}
                      onEdit={openEditDialog}
                      onDelete={setDeleteTarget}
                    />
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
