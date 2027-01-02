import { contextBridge, ipcRenderer } from "electron";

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
  quitApp: () => Promise<void>;
}

const apiBaseUrl = ipcRenderer.sendSync("api:get-base-url") as string;
const apiAuthToken = ipcRenderer.sendSync("api:get-auth-token") as string;
const appInfo = ipcRenderer.sendSync("app:get-info") as DesktopAppInfo;
const supportsTranslucentSidebar = Boolean(
  ipcRenderer.sendSync("window:supports-translucent")
);

const api: DesktopApi = {
  apiBaseUrl: typeof apiBaseUrl === "string" ? apiBaseUrl : "",
  apiAuthToken: typeof apiAuthToken === "string" ? apiAuthToken : "",
  appInfo: appInfo ?? {
    version: "0.1.0",
    electron: "",
    chrome: "",
    node: "",
    platform: "",
  },
  minimizeWindow: () => ipcRenderer.invoke("window:minimize"),
  toggleMaximizeWindow: () => ipcRenderer.invoke("window:maximize-toggle"),
  closeWindow: () => ipcRenderer.invoke("window:close"),
  isWindowMaximized: () => ipcRenderer.invoke("window:is-maximized"),
  supportsTranslucentSidebar,
  setTranslucentSidebar: (enabled) =>
    ipcRenderer.invoke("window:set-translucent", enabled),
  getDesktopPrefs: () => ipcRenderer.invoke("settings:get-desktop-prefs"),
  setDesktopPrefs: (prefs) =>
    ipcRenderer.invoke("settings:set-desktop-prefs", prefs),
  quitApp: () => ipcRenderer.invoke("window:quit"),
};

contextBridge.exposeInMainWorld("desktopApi", api);
