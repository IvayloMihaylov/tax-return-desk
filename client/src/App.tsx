import { useEffect, useMemo, useState } from "react";
import { Switch, Route, Router, Link, useLocation } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { filterBoxes } from "@/lib/search";
import { Skeleton } from "@/components/ui/skeleton";
import { Check, CloudOff, Loader2, Moon, Search, Sparkles, Sun } from "lucide-react";
import { AppStateProvider, useApp } from "@/lib/state";
import { AssistantProvider, useAssistant } from "@/lib/assistant";
import { AssistantPanel } from "@/components/assistant-panel";
import { TAX_YEARS, EXAMPLE_NAME, emptyState, type TaxYear } from "@shared/model";
import { RATES } from "@shared/tax";
import { cn } from "@/lib/utils";
import NotFound from "@/pages/not-found";
import Overview from "@/pages/overview";
import Income from "@/pages/income";
import Expenses from "@/pages/expenses";
import Trades from "@/pages/trades";
import Sipp from "@/pages/sipp";
import Boxes from "@/pages/boxes";

const NAV: { href: string; label: string; short?: string }[] = [
  { href: "/", label: "Overview" },
  { href: "/income", label: "Income" },
  { href: "/expenses", label: "Expenses" },
  { href: "/trades", label: "Trades" },
  { href: "/sipp", label: "SIPP planner", short: "SIPP" },
  { href: "/boxes", label: "Return boxes", short: "Boxes" },
];

function SaveBadge() {
  const { saveStatus } = useApp();
  if (saveStatus === "idle") return null;
  return (
    <span data-testid="status-save" className="hidden items-center gap-1.5 text-sm text-muted-foreground sm:inline-flex" aria-live="polite">
      {saveStatus === "saving" && <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving</>}
      {saveStatus === "saved" && <><Check className="h-3.5 w-3.5" /> Saved</>}
      {(saveStatus === "error" || saveStatus === "conflict") && <><CloudOff className="h-3.5 w-3.5 text-destructive" /> Not saved</>}
    </span>
  );
}

function BoxSearch({ open, setOpen }: { open: boolean; setOpen: (o: boolean) => void }) {
  const { ret, year } = useApp();
  const [, navigate] = useLocation();
  const [q, setQ] = useState("");
  useEffect(() => { if (open) setQ(""); }, [open]);
  const groups = useMemo(() => {
    const m = new Map<string, typeof ret.entries>();
    const list = filterBoxes(ret.entries, q).filter((e) => q.trim() || e.value !== null);
    for (const e of list) {
      const k = `${e.form} · ${e.formTitle}`;
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(e);
    }
    return Array.from(m.entries());
  }, [ret, q]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="overflow-hidden p-0 shadow-lg sm:max-w-xl">
        <DialogTitle className="sr-only">Search return boxes</DialogTitle>
        <DialogDescription className="sr-only">Type a word or box number to see where a figure goes and its value.</DialogDescription>
        <Command shouldFilter={false} className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group]]:px-2 [&_[cmdk-input]]:h-12">
          <CommandInput value={q} onValueChange={setQ} data-testid="input-global-search" placeholder={`Search the ${year} return: dividends, box 26, pension`} />
          <CommandList className="max-h-[60vh]">
            {groups.length === 0 && <div className="px-4 py-8 text-center text-sm text-muted-foreground" data-testid="text-search-empty">No box matches that. Try a plainer word, like “interest” or “pay”.</div>}
            {groups.map(([name, list]) => (
              <CommandGroup key={name} heading={name}>
                {list.map((e) => (
                  <CommandItem key={e.id} value={e.id} onSelect={() => { setOpen(false); navigate(`/boxes/${encodeURIComponent(e.id)}`); }} className="flex items-start gap-3 py-2.5" data-testid={`search-result-${e.id}`}>
                    <span className="mt-0.5 w-24 shrink-0 font-mono text-xs text-muted-foreground">{e.page} · {e.box}</span>
                    <span className="min-w-0 flex-1 text-sm leading-snug">{e.label}</span>
                    <span className={cn("tnum shrink-0 text-sm font-semibold", e.value === null && "font-normal text-muted-foreground")}>{e.display}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

function Shell() {
  const { year, setYear, loading, loadError, retryLoad, state, replaceAll, saveStatus, loadLatest } = useApp();
  const isExample = state.profile.name === EXAMPLE_NAME;
  const [location] = useLocation();
  const assistant = useAssistant();
  const [searchOpen, setSearchOpen] = useState(false);
  const [dark, setDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => { document.documentElement.classList.toggle("dark", dark); }, [dark]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement)?.tagName);
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) { e.preventDefault(); setSearchOpen(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const active = (href: string) => (href === "/" ? location === "/" : location.startsWith(href));

  return (
    <div className={cn("min-h-dvh bg-background", assistant.open && "xl:pr-[26rem]")}>
      <a href="#/" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }} className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground">Skip to content</a>
      <header className="z-40 border-b bg-background/95 backdrop-blur md:sticky md:top-0">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <Link href="/" className="mr-auto flex items-baseline gap-2" data-testid="link-home">
            <span className="text-lg font-bold tracking-tight">Tax Return Desk</span>
            <span className={cn("hidden text-sm text-muted-foreground md:inline", assistant.open && "xl:hidden 2xl:inline")}>UK Self Assessment</span>
          </Link>
          <SaveBadge />
          <Button variant="outline" className="h-11 gap-2 text-muted-foreground sm:w-56 sm:justify-start" onClick={() => setSearchOpen(true)} data-testid="button-open-search" aria-label="Search return boxes">
            <Search className="h-4 w-4" />
            <span className="hidden sm:inline">Find a box or value</span>
            <kbd className="ml-auto hidden rounded border bg-muted px-1.5 font-mono text-xs sm:inline">/</kbd>
          </Button>
          <Button variant="outline" className="h-11 gap-2 px-3" onClick={() => assistant.setOpen(!assistant.open)} data-testid="button-assistant" aria-label="Assistant" aria-expanded={assistant.open}>
            <Sparkles className="h-4 w-4 text-primary" />
            <span className={cn("hidden lg:inline", assistant.open && "xl:hidden 2xl:inline")}>Assistant</span>
          </Button>
          <Select value={year} onValueChange={(v) => setYear(v as TaxYear)}>
            <SelectTrigger className="h-11 w-[9.5rem]" data-testid="select-tax-year" aria-label="Tax year"><SelectValue /></SelectTrigger>
            <SelectContent>
              {TAX_YEARS.map((y) => (<SelectItem key={y} value={y} data-testid={`option-year-${y}`}>Tax year {y}</SelectItem>))}
            </SelectContent>
          </Select>
          <Button variant="ghost" size="icon" className="h-11 w-11" onClick={() => setDark((d) => !d)} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} data-testid="button-theme">
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
        </div>
        <nav aria-label="Sections" className="mx-auto max-w-6xl overflow-x-auto px-4 sm:px-6">
          <ul className="flex gap-1">
            {NAV.map((n) => (
              <li key={n.href}>
                <Link
                  href={n.href}
                  data-testid={`nav-${n.label.toLowerCase().replace(/\s+/g, "-")}`}
                  aria-current={active(n.href) ? "page" : undefined}
                  className={cn(
                    "flex h-11 items-center whitespace-nowrap border-b-2 px-3 text-sm font-medium",
                    active(n.href) ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {n.short ? <><span className="sm:hidden">{n.short}</span><span className="hidden sm:inline">{n.label}</span></> : n.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 py-6 outline-none sm:px-6 sm:py-8">
        <p className="mb-5 text-sm text-muted-foreground" data-testid="text-year-label">Tax year {year} · {RATES[year].label}</p>
        {saveStatus === "conflict" && (
          <div className="mb-5 flex flex-col gap-3 rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm sm:flex-row sm:items-center" role="alert" data-testid="banner-conflict">
            <p className="min-w-0 flex-1"><strong>These figures were changed on another device.</strong> Your last change here was not saved. Load the latest version, then make the change again.</p>
            <Button className="h-11 shrink-0 self-start sm:self-auto" onClick={() => { void loadLatest(); }} data-testid="button-load-latest">Load the latest</Button>
          </div>
        )}
        {!loading && isExample && (
          <div className="mb-5 flex flex-col gap-3 rounded-md border bg-accent px-4 py-3 text-sm text-accent-foreground sm:flex-row sm:items-center" role="status" data-testid="banner-example">
            <p className="min-w-0 flex-1"><strong>These are example figures, not yours.</strong> Look around, then clear them to enter your own.</p>
            <Button variant="outline" className="h-11 shrink-0 self-start bg-background sm:self-auto" onClick={() => replaceAll(emptyState())} data-testid="button-clear-example">Clear example</Button>
          </div>
        )}
        {loadError ? (
          <div className="rounded-lg border bg-card p-6" role="alert" data-testid="alert-load-error">
            <h1 className="text-lg font-semibold">Could not load your saved figures</h1>
            <p className="mt-1 text-base text-muted-foreground">The app could not reach its storage. Nothing has been lost. Try again in a moment.</p>
            <Button className="mt-4 h-11" onClick={retryLoad}>Try again</Button>
          </div>
        ) : loading ? (
          <div className="space-y-4" aria-busy="true">
            <Skeleton className="h-40 w-full" />
            <div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-56" /><Skeleton className="h-56" /></div>
          </div>
        ) : (
          <Switch>
            <Route path="/" component={Overview} />
            <Route path="/income" component={Income} />
            <Route path="/expenses" component={Expenses} />
            <Route path="/trades" component={Trades} />
            <Route path="/sipp" component={Sipp} />
            <Route path="/boxes" component={Boxes} />
            <Route path="/boxes/:id" component={Boxes} />
            <Route component={NotFound} />
          </Switch>
        )}
      </main>
      <footer className="mx-auto max-w-6xl px-4 pb-10 pt-4 text-sm text-muted-foreground sm:px-6">
        <p className="max-w-3xl">An estimate for England, Wales and Northern Ireland, built on HMRC’s published 2025–26 forms and GOV.UK rates. It does not cover self-employment, property income, student loans or Scottish rates. HMRC’s own calculation is the final figure.</p>
      </footer>
      <BoxSearch open={searchOpen} setOpen={setSearchOpen} />
      <AssistantPanel />
    </div>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AppStateProvider>
          <Router hook={useHashLocation}>
            <AssistantProvider>
              <Shell />
            </AssistantProvider>
          </Router>
        </AppStateProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
