import { contextBridge, ipcRenderer } from "electron";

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
  setTranslucentSidebar: (enabled: boolean) => Promise<{ ok: boolean }>;
  getDesktopPrefs: () => Promise<DesktopPrefs>;
  setDesktopPrefs: (prefs: Partial<DesktopPrefs>) => Promise<DesktopPrefs>;
  showNotification: (title: string, body: string) => Promise<boolean>;
  quitApp: () => Promise<void>;
}

const apiBaseUrl = ipcRenderer.sendSync("api:get-base-url") as string;

const api: DesktopApi = {
  apiBaseUrl: typeof apiBaseUrl === "string" ? apiBaseUrl : "",
  minimizeWindow: () => ipcRenderer.invoke("window:minimize"),
  toggleMaximizeWindow: () => ipcRenderer.invoke("window:maximize-toggle"),
  closeWindow: () => ipcRenderer.invoke("window:close"),
  isWindowMaximized: () => ipcRenderer.invoke("window:is-maximized"),
  setTranslucentSidebar: (enabled) =>
    ipcRenderer.invoke("window:set-translucent", enabled),
  getDesktopPrefs: () => ipcRenderer.invoke("settings:get-desktop-prefs"),
  setDesktopPrefs: (prefs) =>
    ipcRenderer.invoke("settings:set-desktop-prefs", prefs),
  showNotification: (title, body) =>
    ipcRenderer.invoke("notifications:show", { title, body }),
  quitApp: () => ipcRenderer.invoke("window:quit"),
};

contextBridge.exposeInMainWorld("desktopApi", api);
