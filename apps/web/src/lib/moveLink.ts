export interface ReorderableLink {
  id: number;
  category: string;
}

export function moveLink<T extends ReorderableLink>(
  links: T[],
  linkId: number,
  targetId: number | null,
  edge: "before" | "after",
  category: string
): T[] {
  const dragged = links.find((link) => link.id === linkId);
  if (!dragged || dragged.id === targetId) return links;

  const next = links.filter((link) => link.id !== linkId);
  const moved = { ...dragged, category };

  if (targetId === null) {
    let insertAt = next.length;
    for (let index = next.length - 1; index >= 0; index -= 1) {
      if (next[index]?.category === category) {
        insertAt = index + 1;
        break;
      }
    }
    next.splice(insertAt, 0, moved);
    return next;
  }

  const targetIndex = next.findIndex((link) => link.id === targetId);
  if (targetIndex === -1) return links;
  next.splice(edge === "before" ? targetIndex : targetIndex + 1, 0, moved);
  return next;
}
