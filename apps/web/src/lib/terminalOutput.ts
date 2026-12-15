const ANSI_OSC_REGEX = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const ANSI_DCS_REGEX = /\x1b[PX^_][\s\S]*?\x1b\\/g;
const ANSI_CSI_ALL_REGEX = /[\x1b\x9b]\[[0-?]*[ -/]*[@-~]/g;
const ANSI_CSI_NON_SGR_REGEX = /[\x1b\x9b]\[[0-?]*[ -/]*[@-ln-~]/g;
const ANSI_SGR_TOKEN_REGEX = /\x1b\[([0-9;]*)m/g;
const ANSI_ESC_REGEX = /\x1b(?:[@-Z\\-_]|[()*+./][A-Za-z0-9])/g;
const CONTROL_CHARS_REGEX = /[\x00-\x07\x0b\x0c\x0e-\x1f\x7f-\x9f]/g;
const CONTROL_CHARS_EXCEPT_ESC_REGEX =
  /[\x00-\x07\x0b\x0c\x0e-\x1a\x1c-\x1f\x7f-\x9f]/g;

const LOG_TOKEN_REGEX =
  /(\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?\b|^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\b|\b(?:ERROR|FATAL|CRITICAL|CRIT|PANIC|FAILED|FAILURE)\b|\b(?:Exception|timed out|permission denied|connection refused|command not found)\b|\b(?:WARN|WARNING|DEPRECATED)\b|\b(?:SUCCESS|SUCCESSFUL|PASSED|HEALTHY|COMPLETED|READY|OK)\b|active \(running\)|\[(?:INFO|DEBUG|TRACE)\]|\b\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?\b)/gm;

const ANSI_FG_CLASS: Record<number, string> = {
  30: "text-zinc-500",
  31: "text-red-400",
  32: "text-emerald-400",
  33: "text-amber-300",
  34: "text-blue-400",
  35: "text-purple-400",
  36: "text-cyan-400",
  37: "text-zinc-200",
  90: "text-zinc-400",
  91: "text-red-400",
  92: "text-emerald-400",
  93: "text-amber-300",
  94: "text-blue-400",
  95: "text-purple-400",
  96: "text-cyan-300",
  97: "text-white",
};

export interface TerminalSegment {
  text: string;
  className?: string;
}

interface SgrStyle {
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  fg?: string;
}

function resolveBackspaces(text: string): string {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (ch === "\b") {
      if (out.length > 0 && out[out.length - 1] !== "\n") {
        out.pop();
      }
    } else {
      out.push(ch);
    }
  }
  return out.join("");
}

function resolveCarriageReturns(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      if (!line.includes("\r")) return line;
      const trimmed = line.replace(/\r+$/, "");
      if (!trimmed.includes("\r")) return trimmed;
      const parts = trimmed.split("\r");
      return parts[parts.length - 1] ?? "";
    })
    .join("\n");
}

function cleanPreservingSgr(raw: string): string {
  let cleaned = raw
    .replace(/\r\n/g, "\n")
    .replace(ANSI_OSC_REGEX, "")
    .replace(ANSI_DCS_REGEX, "")
    .replace(ANSI_CSI_NON_SGR_REGEX, "")
    .replace(ANSI_ESC_REGEX, "")
    .replace(CONTROL_CHARS_EXCEPT_ESC_REGEX, "");

  if (cleaned.includes("\b")) {
    cleaned = resolveBackspaces(cleaned);
  }
  if (cleaned.includes("\r")) {
    cleaned = resolveCarriageReturns(cleaned);
  }
  return cleaned;
}

/**
 * Strip terminal escape codes, control glyphs, and CR/BS overwrite artifacts so
 * SSH command output renders as clean, readable plain text in the browser.
 */
export function formatTerminalOutput(raw: string): string {
  if (!raw) return "";

  let cleaned = raw
    .replace(/\r\n/g, "\n")
    .replace(ANSI_OSC_REGEX, "")
    .replace(ANSI_DCS_REGEX, "")
    .replace(ANSI_CSI_ALL_REGEX, "")
    .replace(ANSI_ESC_REGEX, "")
    .replace(CONTROL_CHARS_REGEX, "");

  if (cleaned.includes("\b")) {
    cleaned = resolveBackspaces(cleaned);
  }
  if (cleaned.includes("\r")) {
    cleaned = resolveCarriageReturns(cleaned);
  }

  return cleaned;
}

function applySgrCodes(style: SgrStyle, rawCodes: string) {
  const codes =
    rawCodes === ""
      ? [0]
      : rawCodes.split(";").map((part) => (part === "" ? 0 : Number(part)));

  for (let i = 0; i < codes.length; i += 1) {
    const code = codes[i]!;
    if (Number.isNaN(code)) continue;
    if (code === 0) {
      style.bold = false;
      style.dim = false;
      style.italic = false;
      style.underline = false;
      style.fg = undefined;
    } else if (code === 1) {
      style.bold = true;
    } else if (code === 2) {
      style.dim = true;
    } else if (code === 3) {
      style.italic = true;
    } else if (code === 4) {
      style.underline = true;
    } else if (code === 22) {
      style.bold = false;
      style.dim = false;
    } else if (code === 23) {
      style.italic = false;
    } else if (code === 24) {
      style.underline = false;
    } else if (code === 39) {
      style.fg = undefined;
    } else if (code in ANSI_FG_CLASS) {
      style.fg = ANSI_FG_CLASS[code];
    } else if (code === 38 || code === 48) {
      const mode = codes[i + 1];
      if (mode === 5) i += 2;
      else if (mode === 2) i += 4;
    }
  }
}

function styleToClass(style: SgrStyle): string | undefined {
  const parts: string[] = [];
  if (style.fg) parts.push(style.fg);
  if (style.bold) parts.push("font-semibold");
  if (style.dim) parts.push("opacity-65");
  if (style.italic) parts.push("italic");
  if (style.underline) parts.push("underline");
  return parts.length > 0 ? parts.join(" ") : undefined;
}

function classifyLogToken(token: string): string {
  if (
    token === "ERROR" ||
    token === "FATAL" ||
    token === "CRITICAL" ||
    token === "CRIT" ||
    token === "PANIC" ||
    token === "FAILED" ||
    token === "FAILURE" ||
    token === "Exception" ||
    token === "timed out" ||
    token === "permission denied" ||
    token === "connection refused" ||
    token === "command not found"
  ) {
    return "text-red-400 font-medium";
  }
  if (token === "WARN" || token === "WARNING" || token === "DEPRECATED") {
    return "text-amber-300 font-medium";
  }
  if (
    token === "OK" ||
    token === "SUCCESS" ||
    token === "SUCCESSFUL" ||
    token === "PASSED" ||
    token === "HEALTHY" ||
    token === "COMPLETED" ||
    token === "READY" ||
    token === "active (running)"
  ) {
    return "text-emerald-400 font-medium";
  }
  if (token === "[INFO]" || token === "[DEBUG]" || token === "[TRACE]") {
    return "text-sky-400";
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?$/.test(token)) {
    return "text-cyan-300";
  }
  return "text-zinc-500";
}

const MAX_KEYWORD_HIGHLIGHT_TAIL = 80_000;

function pushHighlightedPlain(
  out: TerminalSegment[],
  text: string,
  baseClass: string | undefined
) {
  if (!text) return;

  let scanText = text;
  if (text.length > MAX_KEYWORD_HIGHLIGHT_TAIL) {
    const splitAt = text.indexOf("\n", text.length - MAX_KEYWORD_HIGHLIGHT_TAIL);
    const cutoff = splitAt === -1 ? text.length - MAX_KEYWORD_HIGHLIGHT_TAIL : splitAt + 1;
    out.push({ text: text.slice(0, cutoff), className: baseClass });
    scanText = text.slice(cutoff);
  }

  LOG_TOKEN_REGEX.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = LOG_TOKEN_REGEX.exec(scanText)) !== null) {
    if (match.index > lastIndex) {
      out.push({
        text: scanText.slice(lastIndex, match.index),
        className: baseClass,
      });
    }
    const token = match[0];
    const tokenClass = classifyLogToken(token);
    out.push({
      text: token,
      className: baseClass ? `${baseClass} ${tokenClass}` : tokenClass,
    });
    lastIndex = match.index + token.length;
  }

  if (lastIndex < scanText.length) {
    out.push({
      text: lastIndex === 0 ? scanText : scanText.slice(lastIndex),
      className: baseClass,
    });
  }
}

/**
 * Parse SSH output into styled segments supporting both ANSI SGR colors and
 * keyword highlighting on uncolored log segments.
 */
export function parseTerminalSegments(raw: string): TerminalSegment[] {
  if (!raw) return [];

  const cleaned = cleanPreservingSgr(raw);
  const segments: TerminalSegment[] = [];
  const style: SgrStyle = {
    bold: false,
    dim: false,
    italic: false,
    underline: false,
  };

  let lastIndex = 0;
  ANSI_SGR_TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = ANSI_SGR_TOKEN_REGEX.exec(cleaned)) !== null) {
    if (match.index > lastIndex) {
      const chunk = cleaned
        .slice(lastIndex, match.index)
        .replace(CONTROL_CHARS_REGEX, "");
      const cls = styleToClass(style);
      if (style.fg) {
        if (chunk) segments.push({ text: chunk, className: cls });
      } else {
        pushHighlightedPlain(segments, chunk, cls);
      }
    }
    applySgrCodes(style, match[1] ?? "");
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < cleaned.length) {
    const chunk = (
      lastIndex === 0 ? cleaned : cleaned.slice(lastIndex)
    ).replace(CONTROL_CHARS_REGEX, "");
    const cls = styleToClass(style);
    if (style.fg) {
      if (chunk) segments.push({ text: chunk, className: cls });
    } else {
      pushHighlightedPlain(segments, chunk, cls);
    }
  }

  return segments;
}
