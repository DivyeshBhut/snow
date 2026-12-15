import assert from "node:assert/strict";
import test from "node:test";
import {
  formatTerminalOutput,
  parseTerminalSegments,
} from "../../apps/web/src/lib/terminalOutput";

test("strips ANSI color, cursor, and title sequences", () => {
  const raw =
    "\x1b]0;root@host\x07\x1b[?2004h\x1b[0;32m● nginx.service\x1b[0m\r\n\x1b[1;31mError:\x1b[0m failed\x1b[K\x07";
  assert.equal(formatTerminalOutput(raw), "● nginx.service\nError: failed");
});

test("resolves carriage return overwrites and backspaces cleanly", () => {
  const raw =
    "Downloading 10%\rDownloading 50%\rDownloading 100%\r\nStep 1: -\b\b/\bDone\r\n";
  assert.equal(
    formatTerminalOutput(raw),
    "Downloading 100%\nStep 1:Done\n"
  );
});

test("strips stray non-printable control characters", () => {
  const raw = "hello\x00\x01\x1b(B\x7f world\n";
  assert.equal(formatTerminalOutput(raw), "hello world\n");
});

test("parses ANSI SGR colors and highlights log tokens cleanly", () => {
  const raw =
    "\x1b[32mactive (running)\x1b[0m\n2026-12-15 22:00:00 ERROR host 192.168.10.11:22";
  const segments = parseTerminalSegments(raw);
  assert.equal(segments.map((s) => s.text).join(""), "active (running)\n2026-12-15 22:00:00 ERROR host 192.168.10.11:22");
  assert.equal(segments[0]?.className, "text-emerald-400");
  assert.ok(segments.some((s) => s.text === "2026-12-15 22:00:00" && s.className === "text-zinc-500"));
  assert.ok(segments.some((s) => s.text === "ERROR" && s.className?.includes("text-red-400")));
  assert.ok(segments.some((s) => s.text === "192.168.10.11:22" && s.className === "text-cyan-300"));
});
