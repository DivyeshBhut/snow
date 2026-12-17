import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertTriangle } from "lucide-react";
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
import { formatHostname } from "@/lib/utils";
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
