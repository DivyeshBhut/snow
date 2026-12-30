import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, Check, ChevronDown, Folder, Plus } from "lucide-react";
import { toast } from "sonner";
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
import {
  createLink,
  updateLink,
  type Link,
  type LinkInput,
} from "@/lib/linksApi";
import { cn, formatHostname } from "@/lib/utils";
import { normalizeUrlInput, normalizeUrlKey } from "./urlUtils";

interface LinkFormDialogProps {
  open: boolean;
  link: Link | null;
  defaultCategory: string;
  categories: string[];
  existingLinks: Link[];
  onOpenChange: (open: boolean) => void;
  onSaved: (link: Link, isEdit: boolean) => void;
}

export function LinkFormDialog({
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
  const [folderMenuOpen, setFolderMenuOpen] = useState(false);
  const [folderFilterActive, setFolderFilterActive] = useState(false);
  const folderContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setValues(
      link
        ? { title: link.title, url: link.url, category: link.category }
        : { title: "", url: "", category: defaultCategory || "General" }
    );
    setFolderMenuOpen(false);
    setFolderFilterActive(false);
  }, [open, link, defaultCategory]);

  useEffect(() => {
    if (!folderMenuOpen) return;
    function onPointerDown(event: MouseEvent) {
      if (
        folderContainerRef.current &&
        event.target instanceof Node &&
        !folderContainerRef.current.contains(event.target)
      ) {
        setFolderMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [folderMenuOpen]);

  const folderOptions = useMemo(() => {
    const unique = new Set<string>(["General", ...categories]);
    const list = Array.from(unique).filter((c) => c.trim().length > 0);
    if (!folderFilterActive) return list;
    const q = values.category.trim().toLowerCase();
    if (!q) return list;
    return list.filter((c) => c.toLowerCase().includes(q));
  }, [categories, values.category, folderFilterActive]);

  const trimmedFolder = values.category.trim();
  const isNewFolder =
    trimmedFolder.length > 0 &&
    !["General", ...categories].some(
      (c) => c.toLowerCase() === trimmedFolder.toLowerCase()
    );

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
            <div ref={folderContainerRef} className="relative">
              <Input
                id="link-category"
                value={values.category}
                onFocus={() => {
                  setFolderMenuOpen(true);
                  setFolderFilterActive(false);
                }}
                onChange={(event) => {
                  setField("category", event.target.value);
                  setFolderMenuOpen(true);
                  setFolderFilterActive(true);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && folderMenuOpen) {
                    event.preventDefault();
                    event.stopPropagation();
                    setFolderMenuOpen(false);
                  }
                }}
                placeholder="General"
                autoComplete="off"
                className="pr-9"
              />
              <button
                type="button"
                aria-label="Toggle folder list"
                onClick={() => {
                  setFolderMenuOpen((prev) => !prev);
                  setFolderFilterActive(false);
                }}
                className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <ChevronDown
                  className={cn(
                    "size-4 transition-transform duration-150",
                    folderMenuOpen && "rotate-180"
                  )}
                />
              </button>

              {folderMenuOpen && (
                <div
                  role="listbox"
                  aria-label="Existing folders"
                  className="absolute top-[calc(100%+4px)] right-0 left-0 z-50 max-h-52 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
                >
                  {folderOptions.map((category) => {
                    const selected =
                      trimmedFolder.toLowerCase() === category.toLowerCase();
                    return (
                      <button
                        key={category}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => {
                          setField("category", category);
                          setFolderMenuOpen(false);
                          setFolderFilterActive(false);
                        }}
                        className={cn(
                          "flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-accent hover:text-accent-foreground",
                          selected && "bg-accent/60 font-medium"
                        )}
                      >
                        <Folder className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate">
                          {category}
                        </span>
                        {selected && (
                          <Check className="size-3.5 shrink-0 text-[#6b8fd4] dark:text-[#9eb7e5]" />
                        )}
                      </button>
                    );
                  })}

                  {isNewFolder && (
                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        setField("category", trimmedFolder);
                        setFolderMenuOpen(false);
                        setFolderFilterActive(false);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-[#4f72b5] transition-colors hover:bg-accent dark:text-[#9eb7e5]"
                    >
                      <Plus className="size-3.5 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">
                        Create &ldquo;{trimmedFolder}&rdquo;
                      </span>
                    </button>
                  )}

                  {folderOptions.length === 0 && !isNewFolder && (
                    <div className="px-2.5 py-2 text-xs text-muted-foreground">
                      No matching folders
                    </div>
                  )}
                </div>
              )}
            </div>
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
