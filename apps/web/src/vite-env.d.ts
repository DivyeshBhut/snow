/// <reference types="vite/client" />
import "react";

declare module "react" {
  interface CSSProperties {
    "--split"?: string;
  }
}

export interface DesktopPrefs {
  closeToTray: boolean;
  openAtLogin: boolean;
}

export interface DesktopApi {
  apiBaseUrl: string;
  minimizeWindow: () => Promise<void>;
  toggleMaximizeWindow: () => Promise<boolean>;
  closeWindow: () => Promise<void>;
  isWindowMaximized: () => Promise<boolean>;
  supportsTranslucentSidebar: boolean;
  setTranslucentSidebar: (
    enabled: boolean
  ) => Promise<{ ok: boolean; supported: boolean }>;
  getDesktopPrefs: () => Promise<DesktopPrefs>;
  setDesktopPrefs: (prefs: Partial<DesktopPrefs>) => Promise<DesktopPrefs>;
  quitApp: () => Promise<void>;
}

declare global {
  interface Window {
    desktopApi?: DesktopApi;
  }
}
