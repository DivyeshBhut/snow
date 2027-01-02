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

export interface DesktopAppInfo {
  version: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
}

export interface DesktopApi {
  apiBaseUrl: string;
  apiAuthToken: string;
  appInfo: DesktopAppInfo;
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
  hideQuickCapture: () => Promise<void>;
  quickCaptureSaved: (kind: "task" | "link") => Promise<void>;
  onQuickCaptureSaved: (callback: (kind: "task" | "link") => void) => () => void;
  quitApp: () => Promise<void>;
}

declare global {
  interface Window {
    desktopApi?: DesktopApi;
  }
}
