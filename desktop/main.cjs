// Tax Return Desk for macOS. Starts the app's own local server inside this process and
// shows it in a window. Nothing here talks to any hosting service.
const { app, BrowserWindow, Menu, shell, dialog, session, safeStorage } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const net = require("node:net");
const http = require("node:http");

app.setName("Tax Return Desk");
if (!app.requestSingleInstanceLock()) app.quit();

const dataDir = path.join(app.getPath("userData"), "data"); // ~/Library/Application Support/Tax Return Desk/data
let win = null;
let origin = "";

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

function waitForServer(url, tries = 100) {
  return new Promise((resolve, reject) => {
    const attempt = (n) => {
      const req = http.get(url, (res) => { res.resume(); resolve(); });
      req.on("error", () => (n <= 0 ? reject(new Error("The app's local server did not start.")) : setTimeout(() => attempt(n - 1), 100)));
    };
    attempt(tries);
  });
}

async function startServer() {
  fs.mkdirSync(dataDir, { recursive: true });
  const port = await freePort();
  process.env.NODE_ENV = "production";
  process.env.HOST = "127.0.0.1";
  process.env.PORT = String(port);
  process.env.LOCAL_ONLY = "1";
  process.env.DATA_DIR = dataDir;
  process.chdir(__dirname); // the HMRC forms are found relative to the app's own files
  // Lets the assistant lock its API keys with the macOS Keychain instead of saving them as plain text.
  // These are only called when a key is saved or used, never at start-up, because macOS may ask
  // for permission to open the Keychain and the app waits for the answer.
  globalThis.__TRD_SECRETS__ = {
    kind: process.platform === "darwin" ? "keychain" : "other",
    encrypt: (text) => safeStorage.encryptString(text).toString("base64"),
    decrypt: (b64) => safeStorage.decryptString(Buffer.from(b64, "base64")),
  };
  require("./dist/index.cjs");
  origin = `http://127.0.0.1:${port}`;
  await waitForServer(`${origin}/api/state`);
}

const isOurs = (url) => url.startsWith(origin + "/") || url === origin;

function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 900, minWidth: 380, minHeight: 560,
    title: "Tax Return Desk",
    backgroundColor: "#f7f5ef",
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.once("ready-to-show", () => win.show());
  win.on("closed", () => { win = null; });

  // Downloads (PDF, CSV, backup) open a Save dialog. Outside links open in your browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isOurs(url)) { if (url.includes("/api/export/")) win.webContents.downloadURL(url); }
    else if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!isOurs(url)) { e.preventDefault(); if (/^https?:\/\//.test(url)) shell.openExternal(url); }
  });
  win.loadURL(origin + "/");
}

function buildMenu() {
  const template = [
    { label: "Tax Return Desk", submenu: [
      { role: "about" }, { type: "separator" },
      { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" },
      { role: "quit" },
    ] },
    { label: "File", submenu: [
      { label: "Show Saved Figures in Finder", click: () => shell.openPath(dataDir) },
      { type: "separator" }, { role: "close" },
    ] },
    { role: "editMenu" },
    { label: "View", submenu: [
      { role: "reload" }, { type: "separator" },
      { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" },
      { role: "togglefullscreen" },
    ] },
    { role: "windowMenu" },
    { role: "help", submenu: [
      { label: "HMRC Self Assessment", click: () => shell.openExternal("https://www.gov.uk/self-assessment-tax-returns") },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on("window-all-closed", () => app.quit());

app.whenReady().then(async () => {
  try {
    await startServer();
  } catch (err) {
    dialog.showErrorBox("Tax Return Desk could not start", String(err && err.message ? err.message : err));
    app.quit();
    return;
  }
  session.defaultSession.on("will-download", (_e, item) => {
    item.setSaveDialogOptions({ defaultPath: path.join(app.getPath("downloads"), item.getFilename()) });
  });
  buildMenu();
  createWindow();
  app.on("activate", () => { if (!win) createWindow(); });
});
