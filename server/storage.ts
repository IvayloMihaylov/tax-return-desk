// Saves each visitor's return as a small JSON file. No database engine is needed,
// so the app runs on any recent Node.js version without compiling anything.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { normaliseState, emptyState, type AppState } from "@shared/model";

const dataDir = path.resolve(process.cwd(), process.env.DATA_DIR || "data");
fs.mkdirSync(dataDir, { recursive: true });

// A copy running on your own computer has one visitor, "local", saved as my-return.json.
const fileFor = (visitorId: string) =>
  path.join(dataDir, visitorId === "local" ? "my-return.json" : `${crypto.createHash("sha256").update(visitorId).digest("hex").slice(0, 40)}.json`);

export interface IStorage {
  getState(visitorId: string): { state: AppState; updatedAt: string | null };
  saveState(visitorId: string, state: AppState): string;
}

export class FileStorage implements IStorage {
  getState(visitorId: string) {
    try {
      const saved = JSON.parse(fs.readFileSync(fileFor(visitorId), "utf8"));
      return { state: normaliseState(saved.state), updatedAt: typeof saved.updatedAt === "string" ? saved.updatedAt : null };
    } catch {
      return { state: emptyState(), updatedAt: null }; // nothing saved yet, or the file is unreadable
    }
  }

  saveState(visitorId: string, state: AppState) {
    const updatedAt = new Date().toISOString();
    const file = fileFor(visitorId);
    const tmp = `${file}.${process.pid}.tmp`;
    // Write to a temporary file first, then swap it in, so a crash never leaves half a file.
    fs.writeFileSync(tmp, JSON.stringify({ updatedAt, state: normaliseState(state) }));
    fs.renameSync(tmp, file);
    return updatedAt;
  }
}

export const storage = new FileStorage();
