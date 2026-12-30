import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { Server } from "@/lib/serversApi";

interface ServerCommandsDialogProps {
  open: boolean;
  server: Server | null;
  saving: boolean;
  readOnly: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (options: {
    server: Server;
    nextCommands: string;
  }) => Promise<Server | null>;
}

export function ServerCommandsDialog({
  open,
  server,
  saving,
  readOnly,
  onOpenChange,
  onSave,
}: ServerCommandsDialogProps) {
  const [value, setValue] = useState("");

  useEffect(() => {
    if (open && server) {
      setValue(server.commands);
    }
  }, [open, server]);

  if (!server) return null;

  const lineCount = Math.max(1, value.split("\n").length);
  const lineNumbers = Array.from({ length: lineCount }, (_, i) => i + 1).join(
    "\n"
  );
  const isDirty = value !== server.commands;

  async function submit() {
    if (!server || readOnly || saving || !value.trim()) return;
    const saved = await onSave({ server, nextCommands: value });
    if (saved) onOpenChange(false);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void submit();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Commands — {server.name}</DialogTitle>
          <DialogDescription>
            Saved commands executed sequentially when you click Run.
            {readOnly ? " Stop the active run before editing." : ""}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex max-h-[50vh] min-h-[168px] overflow-hidden rounded-lg border border-input bg-muted/20">
            <div
              aria-hidden="true"
              className="w-10 shrink-0 select-none overflow-hidden py-2.5 pr-2.5 text-right font-mono text-xs leading-[22px] whitespace-pre text-muted-foreground/55 tabular-nums"
            >
              {lineNumbers}
            </div>
            <Textarea
              autoFocus
              value={value}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={(event) => {
                if (
                  (event.ctrlKey || event.metaKey) &&
                  event.key.toLowerCase() === "s"
                ) {
                  event.preventDefault();
                  void submit();
                }
              }}
              readOnly={readOnly}
              wrap="off"
              spellCheck={false}
              aria-label={`${server.name} commands`}
              placeholder="Enter SSH commands (one per line)..."
              className="field-sizing-fixed min-h-[168px] flex-1 resize-none overflow-auto rounded-none border-0 bg-transparent py-2.5 pr-3 pl-0 font-mono text-[13px] leading-[22px] whitespace-pre text-foreground shadow-none [font-variant-ligatures:none] focus-visible:ring-0 md:text-[13px] dark:bg-transparent"
            />
          </div>

          <DialogFooter className="flex-wrap items-center justify-between gap-2 sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={readOnly || saving || value.length === 0}
              onClick={() => setValue("")}
              className="text-muted-foreground hover:text-destructive"
            >
              Clear
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={saving}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={readOnly || saving || !value.trim() || !isDirty}
              >
                {saving ? "Saving..." : "Save commands"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
