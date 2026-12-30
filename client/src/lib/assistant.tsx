import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useApp } from "@/lib/state";
import { apiUrl, BACKEND } from "@/lib/api";
import { buildSystem } from "@shared/assistant-context";

export type Provider = "openai" | "gemini";
export const PROVIDER_NAME: Record<Provider, string> = { openai: "OpenAI", gemini: "Google Gemini" };
export interface ModelOption { id: string; label: string; hint?: string }
export interface AiSettings {
  provider: Provider;
  models: Record<Provider, string>;
  depth: "quick" | "thorough";
  shareFigures: boolean;
  keys: Record<Provider, { saved: boolean; hint: string; fromEnvironment: boolean }>;
  ready: boolean;
  keyStorage: "keychain" | "file" | "nas";
  defaults: Record<Provider, ModelOption[]>;
}
export interface SettingsPatch {
  provider?: Provider;
  models?: Partial<Record<Provider, string>>;
  depth?: "quick" | "thorough";
  shareFigures?: boolean;
  keys?: Partial<Record<Provider, string | null>>;
}
export interface Msg {
  id: string;
  role: "user" | "assistant";
  content: string;
  pending?: boolean;
  error?: string;
  errorCode?: string;
  note?: string;
}

interface Ctx {
  open: boolean;
  setOpen: (o: boolean) => void;
  view: "chat" | "settings";
  setView: (v: "chat" | "settings") => void;
  settings: AiSettings | undefined;
  settingsError: boolean;
  saveSettings: (patch: SettingsPatch) => Promise<AiSettings>;
  messages: Msg[];
  busy: boolean;
  draft: string;
  setDraft: (s: string) => void;
  /** Opens the assistant and asks. If no key is set up yet, it opens Settings and keeps the question ready. */
  ask: (text: string) => void;
  stop: () => void;
  clear: () => void;
  retry: () => void;
  page: string;
}

const AssistantContext = createContext<Ctx | null>(null);
const SETTINGS_KEY = ["/api/ai/settings"];
let seq = 0;
const newId = () => `m${Date.now().toString(36)}${seq++}`;

/** Turns a failed request into the plain message the server sent. */
export function messageOf(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : "";
  const body = raw.replace(/^\d{3}:\s*/, "");
  try { const j = JSON.parse(body); if (j && typeof j.message === "string") return j.message; } catch { /* not JSON */ }
  return fallback;
}

export function AssistantProvider({ children }: { children: ReactNode }) {
  const { flush, year, state } = useApp();
  const stateNow = useRef(state);
  stateNow.current = state;
  const [location] = useLocation();
  const page = "/" + (location.split("/")[1] || "");
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"chat" | "settings">("chat");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const live = useRef<Msg[]>([]);
  const controller = useRef<AbortController | null>(null);
  const { data: settings, isError: settingsError } = useQuery<AiSettings>({ queryKey: SETTINGS_KEY });
  const shareNow = useRef(false);
  shareNow.current = !!settings?.shareFigures;

  const put = useCallback((next: Msg[]) => { live.current = next; setMessages(next); }, []);
  const patchLast = useCallback((patch: Partial<Msg>) => {
    const list = live.current.slice();
    const i = list.length - 1;
    if (i >= 0 && list[i].role === "assistant") { list[i] = { ...list[i], ...patch }; put(list); }
  }, [put]);

  const run = useCallback(async (history: Msg[]) => {
    put([...history, { id: newId(), role: "assistant", content: "", pending: true }]);
    setBusy(true);
    const ac = new AbortController();
    controller.current = ac;
    let text = "";
    let finished = false;
    try {
      await flush(); // the assistant reads the saved figures, so save any typing first
      // A plain web folder has no tax engine on its server side, so the browser prepares the briefing.
      const system = BACKEND === "php" ? buildSystem(stateNow.current, year, page, shareNow.current) : undefined;
      const res = await fetch(apiUrl("/api/ai/chat"), {
        method: "POST", signal: ac.signal, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ year, page, system, messages: history.filter((m) => m.content).map((m) => ({ role: m.role, content: m.content })) }),
      });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({} as any));
        patchLast({ pending: false, error: j.message || "The assistant could not answer. Try again.", errorCode: j.code });
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      const handle = (line: string) => {
        if (!line.trim()) return;
        let ev: any;
        try { ev = JSON.parse(line); } catch { return; }
        if (typeof ev.t === "string") { text += ev.t; patchLast({ content: text }); }
        else if (ev.error) { finished = true; patchLast({ pending: false, error: String(ev.error), errorCode: ev.code }); }
        else if (ev.done) { finished = true; patchLast({ pending: false, note: ev.note || (text ? undefined : "No answer came back. Try asking again.") }); }
      };
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() || "";
        lines.forEach(handle);
      }
      handle(buf);
      if (!finished) patchLast({ pending: false, error: "The answer stopped before it finished. Try again." });
    } catch {
      if (ac.signal.aborted) patchLast({ pending: false, note: text ? "Stopped." : "Stopped before an answer arrived." });
      else patchLast({ pending: false, error: "Could not reach the assistant. Check your connection and try again." });
    } finally {
      if (controller.current === ac) controller.current = null;
      setBusy(false);
    }
  }, [flush, year, page, put, patchLast]);

  const ask = useCallback((raw: string) => {
    const text = raw.trim();
    setOpen(true);
    if (!text) return;
    if (!settings?.ready) { setDraft(text); setView("settings"); return; }
    if (controller.current) return; // one answer at a time
    setView("chat");
    setDraft("");
    const history = live.current.filter((m) => !(m.role === "assistant" && !m.content)); // drop failed, empty answers
    void run([...history, { id: newId(), role: "user", content: text }]);
  }, [settings?.ready, run]);

  const stop = useCallback(() => { controller.current?.abort(); }, []);
  const clear = useCallback(() => { controller.current?.abort(); put([]); }, [put]);
  const retry = useCallback(() => {
    if (controller.current) return;
    const list = live.current.slice();
    while (list.length && list[list.length - 1].role === "assistant") list.pop();
    if (list.length) void run(list);
  }, [run]);

  const saveSettings = useCallback(async (patch: SettingsPatch) => {
    const res = await apiRequest("PUT", "/api/ai/settings", patch);
    const next = (await res.json()) as AiSettings;
    queryClient.setQueryData(SETTINGS_KEY, next);
    return next;
  }, []);

  const value = useMemo<Ctx>(() => ({
    open, setOpen, view, setView, settings, settingsError, saveSettings, messages, busy, draft, setDraft, ask, stop, clear, retry, page,
  }), [open, view, settings, settingsError, saveSettings, messages, busy, draft, ask, stop, clear, retry, page]);
  return <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>;
}

export function useAssistant(): Ctx {
  const c = useContext(AssistantContext);
  if (!c) throw new Error("useAssistant must be used inside AssistantProvider");
  return c;
}

/** Starter questions that fit the page the person is on. */
export const SUGGESTIONS: Record<string, string[]> = {
  "/": ["Review my return and give me tips", "Explain my tax bill step by step", "What do I pay, and when?"],
  "/income": ["What goes where from my P60 and P11D?", "How is my company car taxed?", "Do I need to declare my interest and dividends?"],
  "/expenses": ["Which work expenses can I claim?", "What proof should I keep for each claim?", "Can I claim for working from home?"],
  "/trades": ["Explain how my capital gain was worked out", "How do the same-day and 30-day rules work?", "Can I use losses to cut my bill?"],
  "/sipp": ["How much should I pay into my SIPP, and why?", "Explain pension tax relief using my figures", "What is carry forward, and can I use it?"],
  "/boxes": ["Walk me through filing online, one section at a time", "Which pages of the return do I need?", "What should I double-check before I submit?"],
};

export const reviewPrompt = (year: string) =>
  `Review my ${year} return. Give me up to 5 tips, most important first: reliefs or allowances I may be missing, anything that looks odd or incomplete, and what to do before I submit.`;
