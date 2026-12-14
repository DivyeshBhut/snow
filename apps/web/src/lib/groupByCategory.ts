export interface CategoryGroup<T> {
  category: string;
  items: T[];
}

export function groupByCategory<T extends { category: string }>(
  items: T[],
  order?: readonly string[]
): CategoryGroup<T>[] {
  const groups = new Map<string, T[]>();

  for (const item of items) {
    const category = item.category.trim() || "General";
    const group = groups.get(category);
    if (group) group.push(item);
    else groups.set(category, [item]);
  }

  const orderIndex = new Map<string, number>();
  if (order) {
    order.forEach((name, index) => {
      if (!orderIndex.has(name)) orderIndex.set(name, index);
    });
  }

  return [...groups.entries()]
    .sort(([a], [b]) => {
      const aIndex = orderIndex.get(a);
      const bIndex = orderIndex.get(b);
      if (aIndex !== undefined && bIndex !== undefined) return aIndex - bIndex;
      if (aIndex !== undefined) return -1;
      if (bIndex !== undefined) return 1;
      return a.localeCompare(b);
    })
    .map(([category, items]) => ({ category, items }));
}

export function moveCategory(
  categories: readonly string[],
  source: string,
  target: string,
  edge: "before" | "after"
): string[] {
  if (source === target) return [...categories];
  const sourceIndex = categories.indexOf(source);
  const targetIndex = categories.indexOf(target);
  if (sourceIndex === -1 || targetIndex === -1) return [...categories];

  const remaining = categories.filter((category) => category !== source);
  const nextTargetIndex = remaining.indexOf(target);
  const insertAt = edge === "before" ? nextTargetIndex : nextTargetIndex + 1;

  return [
    ...remaining.slice(0, insertAt),
    source,
    ...remaining.slice(insertAt),
  ];
}
