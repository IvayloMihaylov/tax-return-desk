// The optional AI assistant. It talks to OpenAI or Google Gemini with the person's own API key.
// Keys never go back to the browser. The server builds the context itself, and leaves out
// anything that identifies the person (name, UTR, National Insurance number, date of birth,
// address, employer names and PAYE references).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { Express, Request, Response } from "express";
import { storage } from "./storage";
import { TAX_YEARS, type TaxYear } from "@shared/model";
import { buildSystem } from "@shared/assistant-context";

export type Provider = "openai" | "gemini";
type Depth = "quick" | "thorough";
const PROVIDERS: Provider[] = ["openai", "gemini"];
const NAMES: Record<Provider, string> = { openai: "OpenAI", gemini: "Gemini" };

export interface ModelOption { id: string; label: string; hint?: string }
// Checked against the providers' model pages in December 2026.
const DEFAULT_MODELS: Record<Provider, ModelOption[]> = {
  openai: [
    { id: "gpt-6.2-sol", label: "GPT-6.2 Sol", hint: "Balanced. A good default." },
    { id: "gpt-6.3-astra", label: "GPT-6.3 Astra", hint: "Most capable. Costs the most." },
    { id: "gpt-6.1-terra", label: "GPT-6.1 Terra", hint: "Fast and cheaper." },
    { id: "gpt-6-luna", label: "GPT-6 Luna", hint: "Cheapest." },
  ],
  gemini: [
    { id: "gemini-helium", label: "Gemini Helium", hint: "Fast and efficient. A good default." },
    { id: "gemini-4-neon", label: "Gemini Neon", hint: "Stronger, still quick." },
    { id: "gemini-4-carbon", label: "Gemini Carbon", hint: "Most capable. Costs the most." },
  ],
};

const openaiBase = () => (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
const geminiBase = () => (process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com").replace(/\/+$/, "");
const envKey = (p: Provider) => (p === "openai" ? process.env.OPENAI_API_KEY : process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) || "";

// ---------------------------------------------------------------- saved settings

interface Stored {
  provider: Provider;
  models: Record<Provider, string>;
  depth: Depth;
  shareFigures: boolean;
  keys: Partial<Record<Provider, { v: string; hint: string }>>;
}

interface Secrets { kind: "keychain" | "other"; encrypt(s: string): string; decrypt(s: string): string }
// The Mac app passes in a hook that encrypts with the macOS Keychain. Elsewhere there is none.
// Only call encrypt/decrypt when a key is saved or used: on a Mac, each call can make macOS
// ask the person for permission, and the app waits until they answer.
const secrets = (): Secrets | null => ((globalThis as any).__TRD_SECRETS__ as Secrets | undefined) || null;

const dataDir = path.resolve(process.cwd(), process.env.DATA_DIR || "data");
const fileFor = (visitorId: string) =>
  path.join(dataDir, visitorId === "local" ? "assistant-settings.json" : `assistant-${crypto.createHash("sha256").update(visitorId).digest("hex").slice(0, 40)}.json`);

const validModel = (m: unknown): m is string => typeof m === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:\-]{0,79}$/.test(m);
const defaults = (): Stored => ({
  provider: "openai",
  models: { openai: DEFAULT_MODELS.openai[0].id, gemini: DEFAULT_MODELS.gemini[0].id },
  depth: "quick", shareFigures: false, keys: {},
});

function load(visitorId: string): Stored {
  const d = defaults();
  try {
    const j = JSON.parse(fs.readFileSync(fileFor(visitorId), "utf8"));
    if (PROVIDERS.includes(j.provider)) d.provider = j.provider;
    for (const p of PROVIDERS) {
      if (validModel(j.models?.[p])) d.models[p] = j.models[p];
      const k = j.keys?.[p];
      if (k && typeof k.v === "string" && typeof k.hint === "string") d.keys[p] = { v: k.v, hint: k.hint };
    }
    if (j.depth === "thorough") d.depth = "thorough";
    d.shareFigures = j.shareFigures === true;
  } catch { /* nothing saved yet */ }
  return d;
}

function save(visitorId: string, s: Stored) {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = fileFor(visitorId);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s), { mode: 0o600 }); // readable by this user only
  fs.renameSync(tmp, file);
  try { fs.chmodSync(file, 0o600); } catch { /* not supported on this file system */ }
}

const packKey = (key: string) => {
  const s = secrets();
  const hint = key.slice(-4);
  if (s) { try { return { v: "k1:" + s.encrypt(key), hint }; } catch { /* fall back to a private file */ } }
  return { v: "p1:" + Buffer.from(key, "utf8").toString("base64"), hint };
};

/** Returns the key to use, or "" when there is none or it can no longer be read. */
function keyFor(s: Stored, p: Provider): string {
  const k = s.keys[p];
  if (k) {
    try {
      if (k.v.startsWith("k1:")) { const sec = secrets(); if (sec) return sec.decrypt(k.v.slice(3)); }
      else if (k.v.startsWith("p1:")) return Buffer.from(k.v.slice(3), "base64").toString("utf8");
    } catch { /* unreadable: treat as missing */ }
  }
  return envKey(p);
}

function publicSettings(s: Stored) {
  const keys = Object.fromEntries(PROVIDERS.map((p) => [p, {
    saved: !!s.keys[p], hint: s.keys[p]?.hint || "", fromEnvironment: !s.keys[p] && !!envKey(p),
  }]));
  return {
    provider: s.provider, models: s.models, depth: s.depth, shareFigures: s.shareFigures, keys,
    ready: !!s.keys[s.provider] || !!envKey(s.provider), // the chosen provider has a key
    keyStorage: secrets()?.kind === "keychain" ? "keychain" : "file",
    defaults: DEFAULT_MODELS,
  };
}

// ---------------------------------------------------------------- provider errors

class AiError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

const scrub = (s: string) => s.replace(/\b(sk-|AIza|AQ\.)[A-Za-z0-9_*.\-]{6,}/g, "[key]").replace(/\s+/g, " ").trim().slice(0, 240);

function providerError(p: Provider, status: number, body: string): AiError {
  let msg = "", code = "";
  try {
    const j = JSON.parse(body);
    const e = (Array.isArray(j) ? j[0] : j)?.error;
    if (e) { msg = String(e.message || ""); code = String(e.code || e.status || e.type || ""); }
  } catch { /* not JSON */ }
  const name = NAMES[p];
  const all = `${code} ${msg}`.toLowerCase();
  if (status === 401 || (status === 403 && p === "openai" && !/country|region|territory/.test(all)) || /api key not valid|api_key_invalid|invalid_api_key|incorrect api key|unauthenticated/.test(all))
    return new AiError("bad_key", `${name} did not accept that key. Check it, then paste it again in Settings.`);
  if (/insufficient_quota|insufficient.{0,12}(credit|fund|balance)|billing|credit balance/.test(all))
    return new AiError("no_credit", `Your ${name} account has no credit left. Add credit on the ${name} billing page, then try again.`);
  if (status === 429) return new AiError("rate_limit", `${name} says you have hit a usage limit. Wait a minute and try again, or check your plan.`);
  if (status === 404 || /model.*(not found|does not exist|not supported)|model_not_found/.test(all))
    return new AiError("bad_model", `That model is not available on your ${name} account. Pick another one in Settings.`);
  if (status === 403) return new AiError("forbidden", `${name} refused the request for this key. Check the key's permissions${p === "gemini" ? " and that the Gemini API is enabled for it" : ""}.`);
  if (status >= 500) return new AiError("provider_down", `${name} is having trouble right now. Try again in a moment.`);
  return new AiError("provider", `${name} could not answer that${msg ? `: ${scrub(msg)}` : "."}`);
}

const networkError = (p: Provider, err: any): AiError => {
  if (err instanceof AiError) return err;
  if (err?.name === "TimeoutError") return new AiError("timeout", `${NAMES[p]} took too long to answer. Try again.`);
  return new AiError("network", `Could not reach ${NAMES[p]}. Check your internet connection and try again.`);
};

// ---------------------------------------------------------------- provider calls

export interface ChatMessage { role: "user" | "assistant"; content: string }
interface StreamOpts { provider: Provider; key: string; model: string; depth: Depth; system: string; messages: ChatMessage[]; signal: AbortSignal; onText: (t: string) => void }

/** Reads a text/event-stream body and hands each event's data to `onData`. */
async function readSse(res: globalThis.Response, onData: (data: string) => void) {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const emit = (block: string) => {
    const data = block.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n");
    if (data && data !== "[DONE]") onData(data);
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let m: RegExpExecArray | null;
    while ((m = /\r?\n\r?\n/.exec(buf))) { emit(buf.slice(0, m.index)); buf = buf.slice(m.index + m[0].length); }
  }
  buf += decoder.decode();
  if (buf.trim()) emit(buf);
}

const timeoutWith = (signal: AbortSignal, ms: number) => AbortSignal.any([signal, AbortSignal.timeout(ms)]);

async function streamOpenAI(o: StreamOpts, withReasoning = true): Promise<{ note?: string }> {
  const body: any = {
    model: o.model, instructions: o.system, stream: true, store: false,
    input: o.messages.map((m) => ({ role: m.role, content: m.content })),
  };
  if (withReasoning) body.reasoning = { effort: o.depth === "thorough" ? "high" : "low" };
  let res: globalThis.Response;
  try {
    res = await fetch(`${openaiBase()}/responses`, {
      method: "POST", signal: timeoutWith(o.signal, 180_000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${o.key}` },
      body: JSON.stringify(body),
    });
  } catch (err) { throw networkError("openai", err); }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    // Models without a reasoning setting reject it, so try once more without.
    if (withReasoning && res.status === 400 && /reasoning/i.test(text)) return streamOpenAI(o, false);
    throw providerError("openai", res.status, text);
  }
  let note: string | undefined;
  let failure: AiError | null = null;
  try {
    await readSse(res, (data) => {
      let ev: any;
      try { ev = JSON.parse(data); } catch { return; }
      if (ev.type === "response.output_text.delta" || ev.type === "response.refusal.delta") { if (typeof ev.delta === "string") o.onText(ev.delta); }
      else if (ev.type === "response.incomplete") note = ev.response?.incomplete_details?.reason === "content_filter" ? "The answer was stopped by OpenAI's content filter." : "The answer was cut short.";
      else if (ev.type === "response.failed") failure = providerError("openai", 400, JSON.stringify({ error: ev.response?.error || {} }));
      else if (ev.type === "error") failure = providerError("openai", 400, JSON.stringify({ error: ev.error || ev }));
    });
  } catch (err) { throw networkError("openai", err); }
  if (failure) throw failure;
  return { note };
}

async function streamGemini(o: StreamOpts, withThinking = true): Promise<{ note?: string }> {
  const body: any = {
    system_instruction: { parts: [{ text: o.system }] },
    contents: o.messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
  };
  if (withThinking) body.generationConfig = { thinkingConfig: { thinkingLevel: o.depth === "thorough" ? "high" : "low" } };
  let res: globalThis.Response;
  try {
    res = await fetch(`${geminiBase()}/v1beta/models/${encodeURIComponent(o.model)}:streamGenerateContent?alt=sse`, {
      method: "POST", signal: timeoutWith(o.signal, 180_000),
      headers: { "Content-Type": "application/json", "x-goog-api-key": o.key },
      body: JSON.stringify(body),
    });
  } catch (err) { throw networkError("gemini", err); }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    if (withThinking && res.status === 400 && /thinking/i.test(text)) return streamGemini(o, false);
    throw providerError("gemini", res.status, text);
  }
  let note: string | undefined;
  let failure: AiError | null = null;
  try {
    await readSse(res, (data) => {
      let ev: any;
      try { ev = JSON.parse(data); } catch { return; }
      if (ev.error) { failure = providerError("gemini", Number(ev.error.code) || 400, JSON.stringify({ error: ev.error })); return; }
      if (ev.promptFeedback?.blockReason) { note = "Gemini blocked that question. Try wording it differently."; return; }
      const c = ev.candidates?.[0];
      for (const part of c?.content?.parts || []) if (typeof part.text === "string" && !part.thought) o.onText(part.text);
      if (c?.finishReason === "MAX_TOKENS") note = "The answer was cut short.";
      else if (c?.finishReason && !["STOP", "FINISH_REASON_UNSPECIFIED"].includes(c.finishReason)) note = "Gemini stopped the answer early. Try wording the question differently.";
    });
  } catch (err) { throw networkError("gemini", err); }
  if (failure) throw failure;
  return { note };
}

const SKIP = /image|audio|tts|speech|transcri|realtime|live|embed|moderation|banana|omni|veo|lyria|genie|imagen|whisper|dall|sora|cyber|rosalind|search|codex|computer|instruct|aqa|robotics|learnlm|gemma/i;

/** Asks the provider which chat models this key can use. Also proves the key works. */
async function listModels(p: Provider, key: string): Promise<ModelOption[]> {
  let res: globalThis.Response;
  try {
    res = p === "openai"
      ? await fetch(`${openaiBase()}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) })
      : await fetch(`${geminiBase()}/v1beta/models?pageSize=1000`, { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(20_000) });
  } catch (err) { throw networkError(p, err); }
  const text = await res.text().catch(() => "");
  if (!res.ok) throw providerError(p, res.status, text);
  let j: any = {};
  try { j = JSON.parse(text); } catch { /* treat as an empty list */ }
  const ids: string[] = p === "openai"
    ? (j.data || []).map((m: any) => String(m.id || "")).filter((id: string) => /^(gpt-|o\d)/.test(id))
    : (j.models || []).filter((m: any) => (m.supportedGenerationMethods || []).includes("generateContent")).map((m: any) => String(m.name || "").replace(/^models\//, "")).filter((id: string) => id.startsWith("gemini-"));
  const known = DEFAULT_MODELS[p];
  const extra = ids.filter((id) => validModel(id) && !SKIP.test(id) && !known.some((k) => k.id === id)).sort().reverse().slice(0, 40);
  return [...known, ...extra.map((id) => ({ id, label: id }))];
}

// ---------------------------------------------------------------- routes

const visitor = (req: Request) => String(req.headers["x-visitor-id"] || "local").slice(0, 120);
const recent = new Map<string, number[]>();
const busy = new Map<string, number>();

function cleanMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: ChatMessage[] = [];
  for (const m of raw.slice(-24)) {
    const role = m?.role === "assistant" ? "assistant" : m?.role === "user" ? "user" : null;
    const content = typeof m?.content === "string" ? m.content.trim().slice(0, 8000) : "";
    if (!role || !content) continue;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content += "\n\n" + content; // providers want turns to alternate
    else out.push({ role, content });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

export function registerAiRoutes(app: Express) {
  app.get("/api/ai/settings", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(publicSettings(load(visitor(req))));
  });

  app.put("/api/ai/settings", (req, res) => {
    const b = req.body || {};
    const s = load(visitor(req));
    if (PROVIDERS.includes(b.provider)) s.provider = b.provider;
    for (const p of PROVIDERS) {
      if (validModel(b.models?.[p])) s.models[p] = b.models[p];
      const k = b.keys?.[p];
      if (k === null) delete s.keys[p];
      else if (typeof k === "string" && k.trim()) {
        const key = k.trim();
        if (key.length < 12 || key.length > 400 || !/^[\x21-\x7e]+$/.test(key)) return res.status(400).json({ message: `That does not look like a valid ${NAMES[p]} key. Copy the whole key and paste it again.` });
        s.keys[p] = packKey(key);
      }
    }
    if (b.depth === "quick" || b.depth === "thorough") s.depth = b.depth;
    if (typeof b.shareFigures === "boolean") s.shareFigures = b.shareFigures;
    try { save(visitor(req), s); } catch { return res.status(500).json({ message: "Could not save the assistant settings." }); }
    res.set("Cache-Control", "no-store");
    res.json(publicSettings(s));
  });

  // Lists the models a key can use. A successful answer also proves the key works.
  app.get("/api/ai/models", async (req, res) => {
    const p = String(req.query.provider) as Provider;
    if (!PROVIDERS.includes(p)) return res.status(400).json({ message: "Unknown provider." });
    res.set("Cache-Control", "no-store");
    const key = keyFor(load(visitor(req)), p);
    if (!key) return res.json({ ok: false, code: "no_key", message: `Add your ${NAMES[p]} key first.`, models: DEFAULT_MODELS[p] });
    try { res.json({ ok: true, models: await listModels(p, key) }); }
    catch (err: any) { const e = networkError(p, err); res.json({ ok: false, code: e.code, message: e.message, models: DEFAULT_MODELS[p] }); }
  });

  // Streams the answer as lines of JSON: {"t": text}, then {"done": true} or {"error": message}.
  app.post("/api/ai/chat", async (req, res) => {
    const id = visitor(req);
    const s = load(id);
    const year = String(req.body?.year) as TaxYear;
    if (!TAX_YEARS.includes(year)) return res.status(400).json({ message: "Unknown tax year." });
    const messages = cleanMessages(req.body?.messages);
    if (!messages.length || messages[messages.length - 1].role !== "user") return res.status(400).json({ message: "Type a question first." });
    const p = s.provider;
    const key = keyFor(s, p);
    if (!key) return res.status(400).json({ code: "no_key", message: s.keys[p] ? `Your saved ${NAMES[p]} key can no longer be read. Paste it again in Settings.` : `Add your ${NAMES[p]} key in Settings first.` });

    const now = Date.now();
    const hits = (recent.get(id) || []).filter((t) => now - t < 5 * 60_000);
    if (hits.length >= 40 || (busy.get(id) || 0) >= 2) return res.status(429).json({ code: "slow_down", message: "That is a lot of questions at once. Give it a moment, then try again." });
    hits.push(now); recent.set(id, hits);
    busy.set(id, (busy.get(id) || 0) + 1);

    const abort = new AbortController();
    let finished = false;
    res.on("close", () => { if (!finished) abort.abort(); });
    res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" });
    res.flushHeaders();
    const send = (o: unknown) => { if (!res.writableEnded) res.write(JSON.stringify(o) + "\n"); };
    send({ start: true, provider: p, model: s.models[p] });
    try {
      const system = buildSystem(storage.getState(id).state, year, String(req.body?.page || "/"), s.shareFigures);
      const opts: StreamOpts = { provider: p, key, model: s.models[p], depth: s.depth, system, messages, signal: abort.signal, onText: (t) => send({ t }) };
      const { note } = p === "openai" ? await streamOpenAI(opts) : await streamGemini(opts);
      send({ done: true, note });
    } catch (err: any) {
      if (!abort.signal.aborted) { const e = networkError(p, err); send({ error: e.message, code: e.code }); }
    } finally {
      finished = true;
      busy.set(id, Math.max(0, (busy.get(id) || 1) - 1));
      res.end();
    }
  });
}
