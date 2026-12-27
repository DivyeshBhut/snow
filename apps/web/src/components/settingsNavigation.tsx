import {
  CheckSquare,
  DatabaseBackup,
  FolderArchive,
  Info,
  Keyboard,
  Monitor,
  Palette,
} from "lucide-react";

export type SettingsSection =
  | "appearance"
  | "desktop"
  | "todo"
  | "compare"
  | "backup"
  | "shortcuts"
  | "system";

export interface SettingsSectionMeta {
  id: SettingsSection;
  label: string;
  description: string;
  desktopOnly?: boolean;
}

export const SETTINGS_SECTIONS: ReadonlyArray<SettingsSectionMeta> = [
  {
    id: "appearance",
    label: "Appearance",
    description: "Choose theme, motion, density, and sidebar style across Snow.",
  },
  {
    id: "desktop",
    label: "Desktop",
    description: "Control tray behavior, startup, and desktop app lifecycle.",
    desktopOnly: true,
  },
  {
    id: "todo",
    label: "Todo",
    description:
      "Manage repeating daily tasks, rollover, calendar defaults, and daily time targets.",
  },
  {
    id: "compare",
    label: "Testcase Compare",
    description:
      "Configure Playwright fixture archives and endpoint templates for JSON Diff.",
  },
  {
    id: "backup",
    label: "Backup & Data",
    description: "Export or restore your workspace data as JSON.",
  },
  {
    id: "shortcuts",
    label: "Shortcuts",
    description: "Keyboard shortcuts available across Snow.",
  },
  {
    id: "system",
    label: "System",
    description: "Database health, local endpoint, and app information.",
  },
];

export const SETTINGS_SECTION_META: Record<SettingsSection, SettingsSectionMeta> =
  {
    appearance: SETTINGS_SECTIONS[0]!,
    desktop: SETTINGS_SECTIONS[1]!,
    todo: SETTINGS_SECTIONS[2]!,
    compare: SETTINGS_SECTIONS[3]!,
    backup: SETTINGS_SECTIONS[4]!,
    shortcuts: SETTINGS_SECTIONS[5]!,
    system: SETTINGS_SECTIONS[6]!,
  };

export function SettingsSectionIcon({
  id,
  className = "size-[17px]",
}: {
  id: SettingsSection;
  className?: string;
}) {
  switch (id) {
    case "appearance":
      return <Palette className={className} />;
    case "desktop":
      return <Monitor className={className} />;
    case "todo":
      return <CheckSquare className={className} />;
    case "compare":
      return <FolderArchive className={className} />;
    case "backup":
      return <DatabaseBackup className={className} />;
    case "shortcuts":
      return <Keyboard className={className} />;
    case "system":
      return <Info className={className} />;
  }
}
