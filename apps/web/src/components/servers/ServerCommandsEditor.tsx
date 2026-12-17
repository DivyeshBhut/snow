import type { RefObject, UIEvent } from "react";
import { Textarea } from "@/components/ui/textarea";
import type { Server } from "@/lib/serversApi";

interface ServerCommandsEditorProps {
  server: Server;
  value: string;
  onChange: (value: string) => void;
  saving: boolean;
  readOnly: boolean;
  gutterRef: RefObject<HTMLDivElement | null>;
  lineNumbers: string;
  onSave: (options: {
    server: Server;
    nextCommands: string;
    silent?: boolean;
  }) => Promise<Server | null>;
}

export function ServerCommandsEditor({
  server,
  value,
  onChange,
  saving,
  readOnly,
  gutterRef,
  lineNumbers,
  onSave,
}: ServerCommandsEditorProps) {
  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <div
        ref={gutterRef}
        aria-hidden="true"
        className="flex shrink-0 overflow-hidden select-none py-2 font-mono"
      >
        <div className="w-11 shrink-0 pr-3 pl-3 text-right text-xs leading-[22px] whitespace-pre text-muted-foreground/60 tabular-nums">
          {lineNumbers}
        </div>
      </div>
      <Textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onScroll={(event: UIEvent<HTMLTextAreaElement>) => {
          if (gutterRef.current) {
            gutterRef.current.scrollTop = event.currentTarget.scrollTop;
          }
        }}
        onBlur={() => {
          if (
            value !== server.commands &&
            value.trim() &&
            !saving
          ) {
            void onSave({
              server,
              nextCommands: value,
              silent: true,
            });
          }
        }}
        onKeyDown={(event) => {
          if (
            (event.ctrlKey || event.metaKey) &&
            event.key.toLowerCase() === "s"
          ) {
            event.preventDefault();
            if (!saving) {
              void onSave({
                server,
                nextCommands: value,
              });
            }
          }
        }}
        readOnly={readOnly}
        wrap="off"
        spellCheck={false}
        aria-label={`${server.name} commands`}
        placeholder="Enter SSH commands..."
        className="field-sizing-fixed min-h-0 flex-1 resize-none overflow-auto rounded-none border-0 bg-transparent py-2 pr-4 pl-0 font-mono text-[13px] leading-[22px] whitespace-pre text-foreground shadow-none [font-variant-ligatures:none] focus-visible:ring-0 md:text-[13px] dark:bg-transparent"
      />
    </div>
  );
}
