#!/usr/bin/env node
// Runs Tax Return Desk on this computer only, with no outside services involved.
// Usage:  node standalone.mjs        (or: npm run standalone)
// Options: PORT=4180 to change the port, NO_OPEN=1 to stop the browser opening.
import { existsSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
process.chdir(root); // your saved figures and the HMRC forms are found relative to this folder

const major = Number(process.versions.node.split(".")[0]);
if (major < 20) { console.error(`Node.js 20 or newer is needed. You have ${process.versions.node}.`); process.exit(1); }

// These steps run the first time, and again whenever the built files are missing.
const built = () => existsSync("dist/index.cjs") && existsSync("dist/public/index.html");
if (!built()) {
  const npm = (args, what) => {
    console.log(`${what} (this can take a minute)`);
    const r = spawnSync("npm", args, { stdio: "inherit", shell: true });
    if (r.status !== 0) { console.error(`That step failed. Run "npm ${args.join(" ")}" to see why.`); process.exit(1); }
  };
  if (!existsSync("node_modules")) npm(["install", "--no-audit", "--no-fund"], "Installing the build tools");
  npm(["run", "build"], "Building the app");
}

process.env.NODE_ENV = "production";
process.env.HOST ||= "127.0.0.1"; // this computer only; nothing else on your network can reach it
process.env.PORT ||= "4173";
process.env.LOCAL_ONLY ||= "1";
const url = `http://localhost:${process.env.PORT}`;

process.on("uncaughtException", (err) => {
  if (err && err.code === "EADDRINUSE") console.error(`Port ${process.env.PORT} is already in use. Is the app already running? Otherwise pick another port, for example:  PORT=4180 node standalone.mjs`);
  else console.error(err);
  process.exit(1);
});

createRequire(import.meta.url)("./dist/index.cjs");

setTimeout(() => {
  console.log(`\nTax Return Desk is running at ${url}\nYour figures are saved in the data folder here. Press Ctrl+C to stop.\n`);
  if (process.env.NO_OPEN) return;
  const [cmd, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  try { spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref(); } catch { /* open the address by hand */ }
}, 1200);
