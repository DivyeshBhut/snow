import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, KeyboardEvent as ReactKeyboardEvent } from "react";
import { clampSplit } from "@/components/servers/serverRunUtils";
import type { ServerId, ServerRunId } from "@/lib/ids";
import { readStoredNumber, readStoredString, writeStoredValue } from "@/lib/storage";

interface UseServersPanesOptions {
  activeServerId: ServerId | null | undefined;
  selectedHistoryId: ServerRunId | null;
  displayedOutput: string | undefined;
}

export function useServersPanes({
  activeServerId,
  selectedHistoryId,
  displayedOutput,
}: UseServersPanesOptions) {
  const [splitPercent, setSplitPercent] = useState<number>(() => {
    const saved = readStoredNumber("utility.servers.split");
    return saved !== null ? clampSplit(saved) : 50;
  });
  const [resizing, setResizing] = useState(false);
  const [collapsedPane, setCollapsedPane] = useState<
    "commands" | "terminal" | null
  >(() => {
    const saved = readStoredString("utility.servers.collapsed");
    return saved === "commands" || saved === "terminal" ? saved : null;
  });

  const splitContainerRef = useRef<HTMLDivElement>(null);
  const commandGutterRef = useRef<HTMLDivElement>(null);
  const outputRef = useRef<HTMLPreElement>(null);
  const stickToBottomRef = useRef(true);

  useEffect(() => {
    writeStoredValue("utility.servers.split", String(splitPercent));
  }, [splitPercent]);

  useEffect(() => {
    writeStoredValue("utility.servers.collapsed", collapsedPane);
  }, [collapsedPane]);

  useEffect(() => {
    stickToBottomRef.current = true;
  }, [activeServerId, selectedHistoryId]);

  useEffect(() => {
    const el = outputRef.current;
    if (el && stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [displayedOutput]);

  function handleOutputScroll() {
    const el = outputRef.current;
    if (!el) return;
    stickToBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  }

  useEffect(() => {
    if (!resizing) return;

    const previousCursor = document.body.style.cursor;
    const previousSelect = document.body.style.userSelect;
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";

    function handlePointerMove(event: PointerEvent) {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.height <= 0) return;
      setSplitPercent(
        clampSplit(((event.clientY - rect.top) / rect.height) * 100)
      );
    }

    function stopResizing() {
      setResizing(false);
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", stopResizing);
    window.addEventListener("pointercancel", stopResizing);
    return () => {
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousSelect;
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", stopResizing);
      window.removeEventListener("pointercancel", stopResizing);
    };
  }, [resizing]);

  function handleDividerPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    setResizing(true);
  }

  function handleDividerKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSplitPercent((prev) => clampSplit(prev - 2));
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setSplitPercent((prev) => clampSplit(prev + 2));
    }
  }

  return {
    splitPercent,
    setSplitPercent,
    resizing,
    collapsedPane,
    setCollapsedPane,
    splitContainerRef,
    commandGutterRef,
    outputRef,
    stickToBottomRef,
    handleOutputReset: () => {
      stickToBottomRef.current = true;
    },
    handleOutputScroll,
    handleDividerPointerDown,
    handleDividerKeyDown,
  };
}
