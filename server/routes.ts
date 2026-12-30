import type { Express, Request } from "express";
import type { Server } from "node:http";
import { storage } from "./storage";
import { normaliseState, TAX_YEARS, type TaxYear } from "@shared/model";
import { returnCsv } from "@shared/boxes";
import { buildAll, buildComputations, buildSa100, buildSa102, buildSa108 } from "./pdf";
import { registerAiRoutes } from "./ai";

// The hosting proxy adds X-Visitor-Id, so each browser only ever sees its own figures.
const FX_SOURCE = "European Central Bank daily reference rates";
const fxCache = new Map<string, { at: number; rates: Record<string, Record<string, number>> }>();
const visitor = (req: Request) => String(req.headers["x-visitor-id"] || "local").slice(0, 120);

export async function registerRoutes(httpServer: Server, app: Express): Promise<Server> {
  registerAiRoutes(app);

  app.get("/api/state", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(storage.getState(visitor(req)));
  });

  app.put("/api/state", (req, res) => {
    if (!req.body || typeof req.body !== "object" || !req.body.years) {
      return res.status(400).json({ message: "That does not look like a saved return." });
    }
    // Opened on two devices? Refuse a save that started from an older copy, so nothing is silently overwritten.
    const base = typeof req.query.base === "string" ? req.query.base : "";
    const current = storage.getState(visitor(req)).updatedAt;
    if (base && current && base !== current) return res.status(409).json({ message: "These figures were changed on another device.", updatedAt: current });
    const updatedAt = storage.saveState(visitor(req), normaliseState(req.body));
    res.json({ updatedAt });
  });

  app.get("/api/export/backup", (req, res) => {
    const { state } = storage.getState(visitor(req));
    res.set("Content-Type", "application/json");
    res.set("Content-Disposition", 'attachment; filename="tax-return-backup.json"');
    res.send(JSON.stringify(state, null, 2));
  });

  app.get("/api/export/csv", (req, res) => {
    const year = String(req.query.year) as TaxYear;
    if (!TAX_YEARS.includes(year)) return res.status(400).json({ message: "Unknown tax year." });
    const { state } = storage.getState(visitor(req));
    res.set("Content-Type", "text/csv; charset=utf-8");
    res.set("Content-Disposition", `attachment; filename="return-boxes-${year}.csv"`);
    res.send(returnCsv(state, year));
  });

  app.get("/api/export/pdf", async (req, res) => {
    try {
      const year = String(req.query.year) as TaxYear;
      const doc = String(req.query.doc || "all");
      if (year !== "2025-26") return res.status(400).json({ message: "HMRC has only published the paper forms for 2025-26 so far." });
      const { state } = storage.getState(visitor(req));
      const builders: Record<string, () => Promise<any>> = {
        sa100: () => buildSa100(state, year), sa102: () => buildSa102(state, year),
        sa108: () => buildSa108(state, year), computations: () => buildComputations(state, year),
        all: () => buildAll(state, year),
      };
      if (!builders[doc]) return res.status(400).json({ message: "Unknown document." });
      const pdf = await builders[doc]();
      if (!pdf) return res.status(404).json({ message: "Nothing to put on that form yet." });
      const bytes = await pdf.save();
      res.set("Content-Type", "application/pdf");
      res.set("Content-Disposition", `attachment; filename="${doc === "all" ? "tax-return" : doc}-${year}.pdf"`);
      res.send(Buffer.from(bytes));
    } catch (err: any) {
      console.error(err);
      res.status(500).json({ message: "Could not build the PDF." });
    }
  });

  // Daily exchange rates (currency units per £1) for converting imported trades.
  app.get("/api/fx", async (req, res) => {
    const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
    const currencies = String(req.query.currencies || "").toUpperCase().split(",").filter((c) => /^[A-Z]{3}$/.test(c) && c !== "GBP").slice(0, 6);
    if (!currencies.length || !isDate(req.query.from) || !isDate(req.query.to)) return res.status(400).json({ message: "Give currencies, from and to." });
    const today = new Date().toISOString().slice(0, 10);
    const start = new Date(req.query.from + "T00:00:00Z");
    start.setUTCDate(start.getUTCDate() - 10); // room to fall back over weekends and holidays
    const from = start.toISOString().slice(0, 10) < "1999-01-04" ? "1999-01-04" : start.toISOString().slice(0, 10);
    const to = req.query.to > today ? today : req.query.to;
    if (from > to) return res.json({ rates: {}, source: FX_SOURCE });
    const key = `${currencies.join(",")}|${from}|${to}`;
    const hit = fxCache.get(key);
    if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return res.json({ rates: hit.rates, source: FX_SOURCE });
    try {
      const r = await fetch(`https://api.frankfurter.dev/v2/rates?from=${from}&to=${to}&base=GBP&quotes=${currencies.join(",")}&providers=ecb`, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`rates service answered ${r.status}`);
      const list = (await r.json()) as { date: string; quote: string; rate: number }[];
      const rates: Record<string, Record<string, number>> = {};
      for (const row of list) if (row && row.date && row.rate > 0) (rates[row.date] ||= {})[row.quote] = row.rate;
      if (fxCache.size > 50) fxCache.clear();
      fxCache.set(key, { at: Date.now(), rates });
      res.json({ rates, source: FX_SOURCE });
    } catch (err: any) {
      console.error("fx lookup failed", err?.message);
      res.status(502).json({ message: "Could not fetch exchange rates just now." });
    }
  });

  return httpServer;
}
