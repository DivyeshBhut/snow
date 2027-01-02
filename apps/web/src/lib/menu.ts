import type { ActiveMenu } from "@/components/AppSidebar";

const MENUS: readonly ActiveMenu[] = ["links", "json-diff", "todo", "worklog", "settings"];

export function isActiveMenu(
  value: string | null | undefined
): value is ActiveMenu {
  return value != null && (MENUS as readonly string[]).includes(value);
}

export function parseMenuHash(hash: string): ActiveMenu | null {
  const raw = hash.replace(/^#/, "");
  return isActiveMenu(raw) ? raw : null;
}
