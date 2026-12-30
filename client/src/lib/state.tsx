import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { apiUrl } from "@/lib/api";
import { emptyState, normaliseState, type AppState, type TaxYear, type YearData } from "@shared/model";
import { computeCgt, summariseYear, type CgtResult, type YearGains } from "@shared/cgt";
import { computeTax, RATES, type TaxResult } from "@shared/tax";
import { buildReturn, type ReturnData } from "@shared/boxes";

type SaveStatus = "idle" | "saving" | "saved" | "error" | "conflict";

interface Ctx {
  loading: boolean;
  loadError: boolean;
  retryLoad: () => void;
  state: AppState;
  year: TaxYear;
  setYear: (y: TaxYear) => void;
  yearData: YearData;
  update: (fn: (draft: AppState) => void) => void;
  updateYear: (patch: Partial<YearData>) => void;
  replaceAll: (s: AppState) => void;
  saveStatus: SaveStatus;
  flush: () => Promise<void>;
  /** Throws away unsaved changes on this device and loads what is saved. Used after a conflict. */
  loadLatest: () => Promise<void>;
  cgt: CgtResult;
  gains: YearGains;
  tax: TaxResult;
  ret: ReturnData;
  yearClosed: boolean;
  isEmpty: boolean;
}

const StateContext = createContext<Ctx | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const { data, isLoading, isError, refetch } = useQuery<{ state: AppState; updatedAt: string | null }>({ queryKey: ["/api/state"] });
  const [state, setState] = useState<AppState>(emptyState());
  const [year, setYear] = useState<TaxYear>("2025-26");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const loaded = useRef(false);
  const latest = useRef(state);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);

  const stamp = useRef<string | null>(null); // when the copy we started from was saved
  const saving = useRef<Promise<void> | null>(null);
  const conflict = useRef(false);

  useEffect(() => {
    if (data && !loaded.current) {
      loaded.current = true;
      const s = normaliseState(data.state);
      latest.current = s;
      stamp.current = data.updatedAt;
      setState(s);
    }
  }, [data]);

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    while (saving.current) await saving.current; // one save at a time, in order
    if (!dirty.current || conflict.current) return;
    const job = (async () => {
      dirty.current = false;
      setSaveStatus("saving");
      try {
        // "base" lets the server refuse the save if another device has saved since we loaded.
        const res = await apiRequest("PUT", `/api/state${stamp.current ? `?base=${encodeURIComponent(stamp.current)}` : ""}`, latest.current);
        const body = await res.json().catch(() => null);
        if (body && typeof body.updatedAt === "string") stamp.current = body.updatedAt;
        setSaveStatus(dirty.current ? "saving" : "saved");
      } catch (err) {
        dirty.current = true;
        if (err instanceof Error && err.message.startsWith("409")) { conflict.current = true; setSaveStatus("conflict"); }
        else setSaveStatus("error");
      }
    })();
    saving.current = job;
    try { await job; } finally { if (saving.current === job) saving.current = null; }
  }, []);

  const pull = useCallback(async (force: boolean) => {
    if (!loaded.current || saving.current || (!force && (dirty.current || conflict.current))) return;
    try {
      const res = await fetch(apiUrl("/api/state"), { cache: "no-store" });
      if (!res.ok) return;
      const fresh = (await res.json()) as { state: AppState; updatedAt: string | null };
      if (!force && (dirty.current || fresh.updatedAt === stamp.current)) return;
      const s = normaliseState(fresh.state);
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      latest.current = s; stamp.current = fresh.updatedAt; dirty.current = false; conflict.current = false;
      setState(s);
      setSaveStatus("idle");
    } catch { /* offline: keep what we have */ }
  }, []);
  const loadLatest = useCallback(() => pull(true), [pull]);

  // Coming back to this tab: pick up anything saved from another device in the meantime.
  useEffect(() => {
    let last = 0;
    const check = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 4000) return;
      last = Date.now();
      void pull(false);
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => { document.removeEventListener("visibilitychange", check); window.removeEventListener("focus", check); };
  }, [pull]);

  const commit = useCallback((next: AppState) => {
    latest.current = next;
    setState(next);
    dirty.current = true;
    setSaveStatus("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush(); }, 700);
  }, [flush]);

  const update = useCallback((fn: (draft: AppState) => void) => {
    const draft: AppState = JSON.parse(JSON.stringify(latest.current));
    fn(draft);
    commit(draft);
  }, [commit]);

  const updateYear = useCallback((patch: Partial<YearData>) => {
    update((d) => { d.years[year] = { ...d.years[year], ...patch }; });
  }, [update, year]);

  const replaceAll = useCallback((s: AppState) => commit(normaliseState(s)), [commit]);

  const cgt = useMemo(() => computeCgt(state.trades), [state.trades]);
  const gains = useMemo(() => summariseYear(cgt, year), [cgt, year]);
  const tax = useMemo(() => computeTax(year, state.years[year], gains), [state.years, year, gains]);
  const ret = useMemo(() => buildReturn(state, year), [state, year]);
  const yearClosed = new Date().toISOString().slice(0, 10) > RATES[year].yearEnd;
  const isEmpty = state.trades.length === 0 && Object.values(state.years).every((y) => y.employments.length === 0 && y.interestUk === 0 && y.dividendsUk === 0 && y.dividendsForeign === 0 && y.pensionNetPaid === 0);

  const value: Ctx = {
    loading: isLoading || (!loaded.current && !isError), loadError: isError && !loaded.current, retryLoad: () => { void refetch(); }, state, year, setYear, yearData: state.years[year], update, updateYear,
    replaceAll, saveStatus, flush, loadLatest, cgt, gains, tax, ret, yearClosed, isEmpty,
  };
  return <StateContext.Provider value={value}>{children}</StateContext.Provider>;
}

export function useApp(): Ctx {
  const c = useContext(StateContext);
  if (!c) throw new Error("useApp must be used inside AppStateProvider");
  return c;
}

/** Start a file download. With the built-in server the file comes from the server (blob downloads are blocked in the preview frame). */
export function downloadFrom(path: string): Promise<void> {
  if (import.meta.env.VITE_BACKEND === "php") {
    return import("@/lib/exports").then((m) => m.exportInBrowser(path));
  }
  const a = document.createElement("a");
  a.href = apiUrl(path);
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  document.body.appendChild(a);
  a.click();
  a.remove();
  return Promise.resolve();
}

export const fmtDateShort = (iso: string) => {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${String(y).slice(2)}`;
};

export const fmtDate = (iso: string) => {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};
