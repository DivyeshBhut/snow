import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  net,
  safeStorage,
  screen,
  shell,
  Tray,
} from "electron";
import crypto from "node:crypto";
import fsSync from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Windows Acrylic blur (`backgroundMaterial: "acrylic"`) only works reliably on
 * Windows 11 22H2 (build 22621+) and falls back to flat grey on Windows 10 / older builds.
 */
function supportsWindowTranslucency(): boolean {
  if (process.platform === "darwin") return true;
  if (process.platform === "win32") {
    const parts = os.release().split(".");
    const build = Number(parts[2] ?? "0");
    return Number.isFinite(build) && build >= 22621;
  }
  return false;
}

const TRANSLUCENT_SIDEBAR_SUPPORTED = supportsWindowTranslucency();
const HEX_KEY_RE = /^[0-9a-f]{64}$/i;

interface StoredWindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  isMaximized: boolean;
}

interface DesktopPrefs {
  closeToTray: boolean;
  openAtLogin: boolean;
}

interface ApiServerHandle {
  port: number;
  close: () => Promise<void>;
}

let mainWindow: BrowserWindow | null = null;
let quickCaptureWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let apiHandle: ApiServerHandle | null = null;
let apiBaseUrl = "";
const apiAuthToken = crypto.randomBytes(32).toString("hex");
let saveBoundsTimer: NodeJS.Timeout | null = null;
let desktopPrefs: DesktopPrefs = { closeToTray: true, openAtLogin: false };

const TRAY_ICON_DATA_URL =
  "data:image/svg+xml;base64," +
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="#181a1f"/><g transform="translate(8,8)" fill="none" stroke="#9eb7e5" stroke-width="1.3" stroke-linecap="round"><line x1="0" y1="-5" x2="0" y2="5"/><line x1="-4.33" y1="-2.5" x2="4.33" y2="2.5"/><line x1="-4.33" y1="2.5" x2="4.33" y2="-2.5"/></g></svg>'
  ).toString("base64");

function getWindowStatePath(): string {
  return path.join(app.getPath("userData"), "window-state.json");
}

function getDesktopPrefsPath(): string {
  return path.join(app.getPath("userData"), "desktop-prefs.json");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseDesktopPrefs(
  raw: unknown,
  fallback: DesktopPrefs
): DesktopPrefs {
  if (!isRecord(raw)) return fallback;
  return {
    closeToTray:
      typeof raw.closeToTray === "boolean"
        ? raw.closeToTray
        : fallback.closeToTray,
    openAtLogin:
      typeof raw.openAtLogin === "boolean"
        ? raw.openAtLogin
        : fallback.openAtLogin,
  };
}

function loadDesktopPrefs(): void {
  try {
    const raw = fsSync.readFileSync(getDesktopPrefsPath(), "utf8");
    const parsed: unknown = JSON.parse(raw);
    desktopPrefs = parseDesktopPrefs(parsed, desktopPrefs);
  } catch {
    // Missing or invalid prefs file: keep defaults
  }
}

function saveDesktopPrefs(): void {
  try {
    fsSync.mkdirSync(app.getPath("userData"), { recursive: true });
    fsSync.writeFileSync(
      getDesktopPrefsPath(),
      JSON.stringify(desktopPrefs, null, 2),
      "utf8"
    );
  } catch {
    // Best-effort persistence
  }
}

/**
 * Stores the workspace encryption key using OS-backed Electron safeStorage.
 * Automatically migrates any legacy plaintext `.encryption-key` file into
 * `encryption-key.enc` and deletes the plaintext copy.
 */
function loadOrCreateEncryptionKeyHex(userDataDir: string): string | undefined {
  if (!safeStorage.isEncryptionAvailable()) {
    return undefined;
  }

  const encryptedPath = path.join(userDataDir, "encryption-key.enc");
  const legacyPath = path.join(userDataDir, ".encryption-key");

  if (fsSync.existsSync(encryptedPath)) {
    try {
      const cipher = fsSync.readFileSync(encryptedPath);
      const decrypted = safeStorage.decryptString(cipher).trim();
      if (HEX_KEY_RE.test(decrypted)) {
        return decrypted;
      }
    } catch {
      // Fall through to legacy migration or regeneration
    }
  }

  let keyHex: string | null = null;
  if (fsSync.existsSync(legacyPath)) {
    try {
      const raw = fsSync.readFileSync(legacyPath, "utf8").trim();
      if (HEX_KEY_RE.test(raw)) {
        keyHex = raw;
      }
    } catch {
      // Ignore unreadable legacy file
    }
  }

  if (!keyHex) {
    keyHex = crypto.randomBytes(32).toString("hex");
  }

  try {
    const encrypted = safeStorage.encryptString(keyHex);
    fsSync.writeFileSync(encryptedPath, encrypted, { mode: 0o600 });
    if (fsSync.existsSync(legacyPath)) {
      fsSync.unlinkSync(legacyPath);
    }
  } catch {
    // Best effort: still return keyHex in memory
  }

  return keyHex;
}

function loadWindowState(): StoredWindowState | null {
  try {
    const raw = fsSync.readFileSync(getWindowStatePath(), "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    if (
      typeof parsed.width !== "number" ||
      typeof parsed.height !== "number" ||
      parsed.width <= 0 ||
      parsed.height <= 0
    ) {
      return null;
    }
    const isMaximized = Boolean(parsed.isMaximized);
    if (typeof parsed.x !== "number" || typeof parsed.y !== "number") {
      return { width: parsed.width, height: parsed.height, isMaximized };
    }
    const x = parsed.x;
    const y = parsed.y;
    const width = parsed.width;
    const height = parsed.height;
    const visible = screen.getAllDisplays().some((display) => {
      const area = display.workArea;
      const overlapWidth =
        Math.min(x + width, area.x + area.width) - Math.max(x, area.x);
      const overlapHeight =
        Math.min(y + height, area.y + area.height) - Math.max(y, area.y);
      return overlapWidth >= 80 && overlapHeight >= 40;
    });
    return {
      width,
      height,
      ...(visible ? { x, y } : {}),
      isMaximized,
    };
  } catch {
    return null;
  }
}

function saveWindowStateNow(): void {
  if (saveBoundsTimer) {
    clearTimeout(saveBoundsTimer);
    saveBoundsTimer = null;
  }
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const bounds = mainWindow.getNormalBounds();
  const state: StoredWindowState = {
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    isMaximized: mainWindow.isMaximized(),
  };
  try {
    fsSync.mkdirSync(app.getPath("userData"), { recursive: true });
    fsSync.writeFileSync(
      getWindowStatePath(),
      JSON.stringify(state, null, 2),
      "utf8"
    );
  } catch {
    // Best-effort persistence
  }
}

function scheduleWindowStateSave(): void {
  if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
  saveBoundsTimer = setTimeout(saveWindowStateNow, 300);
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    if (apiBaseUrl) {
      loadAppContent();
    }
  }
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function getWindowIconPath(): string | null {
  const candidates = app.isPackaged
    ? [path.join(process.resourcesPath, "icon.png")]
    : [path.resolve(__dirname, "../resources/icon.png")];
  for (const candidate of candidates) {
    if (fsSync.existsSync(candidate)) return candidate;
  }
  return null;
}

function createTray(): void {
  if (tray) return;
  const iconPath = getWindowIconPath();
  const icon = iconPath
    ? nativeImage.createFromPath(iconPath)
    : nativeImage.createFromDataURL(TRAY_ICON_DATA_URL);
  tray = new Tray(icon);
  tray.setToolTip("Snow");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Open Snow", click: () => showMainWindow() },
      { label: "Quick Capture (Ctrl+Shift+Space)", click: () => toggleQuickCapture() },
      { type: "separator" },
      {
        label: "Quit",
        click: () => {
          isQuitting = true;
          saveWindowStateNow();
          app.quit();
        },
      },
    ])
  );
  tray.on("click", () => showMainWindow());
  tray.on("double-click", () => showMainWindow());
}

async function startLocalApi(): Promise<void> {
  const apiEntry = path.resolve(__dirname, "../apps/api/dist/index.js");
  const importEsm = new Function(
    "specifier",
    "return import(specifier)"
  ) as (specifier: string) => Promise<unknown>;
  const mod = (await importEsm(pathToFileURL(apiEntry).href)) as {
    startApiServer: (opts: {
      host: string;
      port: number;
      dbPath: string;
      encryptionKeyFile?: string;
      encryptionKeyHex?: string;
      authToken: string;
      serveWebDir?: string;
      fetcher?: (input: string | URL, init?: RequestInit) => Promise<Response>;
    }) => Promise<ApiServerHandle>;
  };

  const userDataDir = app.getPath("userData");
  fsSync.mkdirSync(userDataDir, { recursive: true });

  const snowDbPath = path.join(userDataDir, "snow.db");
  const legacyDbPath = path.join(userDataDir, "utility.db");
  if (!fsSync.existsSync(snowDbPath) && fsSync.existsSync(legacyDbPath)) {
    for (const suffix of ["", "-wal", "-shm"]) {
      const src = `${legacyDbPath}${suffix}`;
      const dest = `${snowDbPath}${suffix}`;
      if (fsSync.existsSync(src)) {
        fsSync.renameSync(src, dest);
      }
    }
  }

  const encryptionKeyHex = loadOrCreateEncryptionKeyHex(userDataDir);
  const serveWebDir = app.isPackaged
    ? path.resolve(__dirname, "../apps/web/dist")
    : undefined;

  apiHandle = await mod.startApiServer({
    host: "127.0.0.1",
    port: 0,
    dbPath: snowDbPath,
    ...(encryptionKeyHex
      ? { encryptionKeyHex }
      : { encryptionKeyFile: path.join(userDataDir, ".encryption-key") }),
    authToken: apiAuthToken,
    ...(serveWebDir ? { serveWebDir } : {}),
    // Use Chromium's network stack so corporate proxies and Windows root CAs work.
    fetcher: (input, init) =>
      net.fetch(typeof input === "string" ? input : input.toString(), init),
  });
  apiBaseUrl = `http://127.0.0.1:${apiHandle.port}`;
}

function getQuickCaptureUrl(): string {
  const base = process.env.VITE_DEV_SERVER_URL
    ? process.env.VITE_DEV_SERVER_URL
    : !app.isPackaged
      ? "http://localhost:5173"
      : apiBaseUrl;
  const separator = base.includes("?") ? "&" : "?";
  return `${base}${separator}mode=quick-capture`;
}

function createQuickCaptureWindow(): BrowserWindow {
  if (quickCaptureWindow && !quickCaptureWindow.isDestroyed()) {
    return quickCaptureWindow;
  }

  quickCaptureWindow = new BrowserWindow({
    width: 560,
    height: 140,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    fullscreenable: false,
    show: false,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  quickCaptureWindow.on("blur", () => {
    if (quickCaptureWindow && !quickCaptureWindow.isDestroyed()) {
      quickCaptureWindow.hide();
    }
  });
  quickCaptureWindow.on("closed", () => {
    quickCaptureWindow = null;
  });

  void quickCaptureWindow.loadURL(getQuickCaptureUrl());
  return quickCaptureWindow;
}

function toggleQuickCapture(): void {
  const win = createQuickCaptureWindow();
  if (win.isVisible()) {
    win.hide();
    return;
  }
  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);
  const { x, y, width, height } = display.workArea;
  const popupWidth = 560;
  const targetX = Math.round(x + (width - popupWidth) / 2);
  const targetY = Math.round(y + Math.min(height * 0.2, 180));
  win.setPosition(targetX, targetY);
  win.show();
  win.focus();
}

function loadAppContent(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (process.env.VITE_DEV_SERVER_URL) {
    void mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else if (!app.isPackaged) {
    void mainWindow.loadURL("http://localhost:5173");
  } else if (apiBaseUrl) {
    // Serve packaged UI from the local loopback API so requests are same-origin (never Origin: null).
    void mainWindow.loadURL(apiBaseUrl);
  }
}

function createWindow(): void {
  const savedState = loadWindowState();
  const iconPath = getWindowIconPath();
  mainWindow = new BrowserWindow({
    width: savedState?.width ?? 1280,
    height: savedState?.height ?? 820,
    minWidth: 920,
    minHeight: 620,
    ...(iconPath ? { icon: iconPath } : {}),
    ...(savedState?.x !== undefined && savedState.y !== undefined
      ? { x: savedState.x, y: savedState.y }
      : {}),
    title: "Snow",
    frame: false,
    autoHideMenuBar: true,
    show: true,
    backgroundColor: TRANSLUCENT_SIDEBAR_SUPPORTED ? "#00000000" : "#111317",
    ...(process.platform === "win32" && TRANSLUCENT_SIDEBAR_SUPPORTED
      ? { backgroundMaterial: "acrylic" }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (savedState?.isMaximized) {
    mainWindow.maximize();
  }

  mainWindow.on("resize", scheduleWindowStateSave);
  mainWindow.on("move", scheduleWindowStateSave);
  mainWindow.on("close", (event) => {
    saveWindowStateNow();
    if (!isQuitting && desktopPrefs.closeToTray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  mainWindow.webContents.on("preload-error", (_event, preloadPath, err) => {
    console.error("Preload failed:", preloadPath, err);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });
}

ipcMain.on("api:get-base-url", (event) => {
  event.returnValue = apiBaseUrl;
});

ipcMain.on("api:get-auth-token", (event) => {
  event.returnValue = apiAuthToken;
});

ipcMain.on("app:get-info", (event) => {
  event.returnValue = {
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
  };
});

ipcMain.on("window:supports-translucent", (event) => {
  event.returnValue = TRANSLUCENT_SIDEBAR_SUPPORTED;
});

ipcMain.handle("window:minimize", () => {
  mainWindow?.minimize();
});

ipcMain.handle("window:maximize-toggle", () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow.maximize();
  }
  return mainWindow.isMaximized();
});

ipcMain.handle("window:close", () => {
  mainWindow?.close();
});

ipcMain.handle("window:is-maximized", () => mainWindow?.isMaximized() ?? false);

ipcMain.handle("window:set-translucent", (_event, rawEnabled: unknown) => {
  const enabled = Boolean(rawEnabled);
  if (!mainWindow) return { ok: false, supported: TRANSLUCENT_SIDEBAR_SUPPORTED };
  if (!TRANSLUCENT_SIDEBAR_SUPPORTED) {
    return { ok: true, supported: false };
  }
  try {
    if (process.platform === "win32") {
      mainWindow.setBackgroundColor("#00000000");
      mainWindow.setBackgroundMaterial(enabled ? "acrylic" : "none");
    } else if (process.platform === "darwin") {
      mainWindow.setVibrancy(enabled ? "sidebar" : null);
    }
  } catch {
    // Platform or OS build may not support material changes
  }
  return { ok: true, supported: true };
});

ipcMain.handle("settings:get-desktop-prefs", () => desktopPrefs);

ipcMain.handle("settings:set-desktop-prefs", (_event, rawPrefs: unknown) => {
  desktopPrefs = parseDesktopPrefs(rawPrefs, desktopPrefs);
  try {
    app.setLoginItemSettings({ openAtLogin: desktopPrefs.openAtLogin });
  } catch {
    // Unsupported in unpackaged dev runs
  }
  saveDesktopPrefs();
  return desktopPrefs;
});

ipcMain.handle("quick-capture:hide", () => {
  if (quickCaptureWindow && !quickCaptureWindow.isDestroyed()) {
    quickCaptureWindow.hide();
  }
});

ipcMain.handle("quick-capture:saved", (_event, kind: unknown) => {
  const safeKind = kind === "link" ? "link" : "task";
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("quick-capture:saved", safeKind);
  }
});

ipcMain.handle("window:quit", () => {
  isQuitting = true;
  saveWindowStateNow();
  app.quit();
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    showMainWindow();
  });

  void app.whenReady().then(async () => {
    if (process.platform === "win32") {
      app.setAppUserModelId("com.snow.desktop");
    }
    loadDesktopPrefs();
    // Show the window frame immediately before the local API finishes initializing.
    createWindow();
    createTray();
    await startLocalApi();
    loadAppContent();

    try {
      globalShortcut.register("CommandOrControl+Shift+Space", () => {
        toggleQuickCapture();
      });
    } catch {
      // Ignore shortcut conflict
    }

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
        loadAppContent();
      } else {
        showMainWindow();
      }
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin" && !desktopPrefs.closeToTray) {
      app.quit();
    }
  });

  app.on("before-quit", (event) => {
    isQuitting = true;
    globalShortcut.unregisterAll();
    if (apiHandle) {
      const handle = apiHandle;
      apiHandle = null;
      event.preventDefault();
      void handle.close().finally(() => {
        app.quit();
      });
    }
  });
}
