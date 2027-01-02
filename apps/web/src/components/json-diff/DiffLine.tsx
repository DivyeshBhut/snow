import { Badge } from "@/components/ui/badge";
import type { JsonDiffKind, SideBySideRow } from "@/lib/jsonDiff";
import { cn } from "@/lib/utils";

export type DiffSide = "left" | "right";

const KIND_BADGE_CLASS: Record<JsonDiffKind, string> = {
  added:
    "border-[#82CB97] bg-[#E1F3E6] text-[#05972E] dark:border-[#05972E]/50 dark:bg-[#05972E]/20 dark:text-[#6EE795]",
  removed: "border-destructive/40 bg-destructive/10 text-destructive",
  changed:
    "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
};

function CountBadge({ kind, count }: { kind: JsonDiffKind; count: number }) {
  if (count === 0) return null;
  return (
    <Badge
      variant="outline"
      className={cn("tabular-nums", KIND_BADGE_CLASS[kind])}
    >
      {count} {kind}
    </Badge>
  );
}

export function DiffSummary({
  side,
  counts,
}: {
  side: DiffSide;
  counts: Record<JsonDiffKind, number>;
}) {
  const kinds: JsonDiffKind[] =
    side === "left" ? ["removed", "changed"] : ["added", "changed"];
  const visible = kinds.filter((kind) => counts[kind] > 0);

  if (visible.length === 0) {
    return (
      <Badge
        variant="outline"
        className="border-[#82CB97] bg-[#E1F3E6] text-[#05972E] dark:border-[#05972E]/50 dark:bg-[#05972E]/20 dark:text-[#6EE795]"
      >
        Identical
      </Badge>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {visible.map((kind) => (
        <CountBadge key={kind} kind={kind} count={counts[kind]} />
      ))}
    </div>
  );
}

function DiffLineText({
  row,
  side,
  text,
}: {
  row: SideBySideRow;
  side: DiffSide;
  text: string;
}) {
  if (!row.inline) return <>{text}</>;

  const changed = side === "left" ? row.inline.before : row.inline.after;

  return (
    <>
      {row.inline.prefix}
      {changed && (
        <span
          className={cn(
            "rounded-[2px]",
            side === "left"
              ? "bg-red-500/30 dark:bg-red-500/40"
              : "bg-emerald-500/30 dark:bg-emerald-500/40"
          )}
        >
          {changed}
        </span>
      )}
      {row.inline.suffix}
    </>
  );
}

export function DiffLine({
  row,
  side,
  isFocused,
}: {
  row: SideBySideRow;
  side: DiffSide;
  isFocused: boolean;
}) {
  const cell = side === "left" ? row.left : row.right;
  const removed =
    side === "left" &&
    cell !== null &&
    (row.kind === "removed" || row.kind === "changed");
  const added =
    side === "right" &&
    cell !== null &&
    (row.kind === "added" || row.kind === "changed");

  return (
    <div
      className={cn(
        "flex h-[22px] items-start",
        cell === null && "bg-muted/25",
        removed &&
          (row.kind === "removed" ? "bg-red-500/10" : "bg-red-500/[0.055]"),
        added &&
          (row.kind === "added"
            ? "bg-emerald-500/10"
            : "bg-emerald-500/[0.055]"),
        isFocused && "shadow-[inset_2px_0_0_var(--primary)]"
      )}
    >
      <span className="w-10 shrink-0 select-none pr-2 text-right text-xs leading-[22px] text-muted-foreground/70 tabular-nums">
        {cell?.number ?? ""}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "w-4 shrink-0 select-none text-center text-xs leading-[22px]",
          removed && "text-red-600 dark:text-red-400",
          added && "text-emerald-600 dark:text-emerald-400"
        )}
      >
        {removed ? "-" : added ? "+" : ""}
      </span>
      <span className="whitespace-pre leading-[22px] text-foreground">
        {cell ? <DiffLineText row={row} side={side} text={cell.text} /> : " "}
      </span>
    </div>
  );
}
