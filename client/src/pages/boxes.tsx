import { useEffect, useMemo, useRef, useState } from "react";
import { useRoute } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Check, CircleHelp, Copy, Download, FileText, Loader2, Search, X } from "lucide-react";
import { useApp, downloadFrom, fmtDate } from "@/lib/state";
import { emptyState, normaliseState } from "@shared/model";
import { RATES } from "@shared/tax";
import type { BoxEntry } from "@shared/boxes";
import { cn, copyText } from "@/lib/utils";
import { useAssistant } from "@/lib/assistant";
import { BACKEND } from "@/lib/api";
import { filterBoxes } from "@/lib/search";

const FORMS = ["SA100", "SA102", "SA106", "SA108", "SA110"] as const;

function EntryRow({ e, highlight }: { e: BoxEntry; highlight: boolean }) {
  const [copied, setCopied] = useState(false);
  const { ask } = useAssistant();
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => { if (highlight) ref.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [highlight]);
  const raw = e.kind === "money" && typeof e.value === "number" ? String(e.value) : e.value === null ? "" : String(e.value);
  return (
    <li ref={ref} data-testid={`box-${e.id}`} className={cn("grid grid-cols-[4.5rem_1fr] gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[5rem_1fr_auto] sm:px-6", highlight && "bg-accent")}>
      <div className="font-mono text-sm font-semibold leading-6">{e.box.length > 6 ? <span className="text-xs">{e.box}</span> : e.box}</div>
      <div className="min-w-0">
        <p className="text-sm leading-6">{e.label}</p>
        {e.note && <p className="mt-0.5 text-sm text-muted-foreground">{e.note}</p>}
        <p className="mt-0.5 text-xs text-muted-foreground">From: {e.from}{e.online ? ` · Online: ${e.online}` : ""}</p>
      </div>
      <div className="col-start-2 flex items-center gap-2 sm:col-start-3 sm:justify-end">
        <span data-testid={`value-${e.id}`} className={cn("tnum text-base font-semibold", e.value === null && "text-sm font-normal text-muted-foreground")}>{e.display}</span>
        {e.value !== null && raw && e.kind !== "x" && (
          <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" aria-label={`Copy value for box ${e.box}`} data-testid={`button-copy-${e.id}`}
            onClick={async () => { if (await copyText(raw)) { setCopied(true); setTimeout(() => setCopied(false), 1500); } }}>
            {copied ? <Check className="h-4 w-4 text-primary" /> : <Copy className="h-4 w-4" />}
          </Button>
        )}
        <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0 text-muted-foreground" aria-label={`Ask the assistant to explain box ${e.box}`} title="Explain this box" data-testid={`button-explain-${e.id}`}
          onClick={() => ask(`Explain box ${e.box} on ${e.form} page ${e.page}: "${e.label}". What goes in it, where my figure comes from, and the common mistakes.`)}>
          <CircleHelp className="h-4 w-4" />
        </Button>
      </div>
    </li>
  );
}

function BackupTools() {
  const { replaceAll, flush } = useApp();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" className="h-11" onClick={async () => { await flush(); downloadFrom("/api/export/backup"); }} data-testid="button-backup"><Download className="h-4 w-4" /> Backup file</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild><Button variant="outline" className="h-11" data-testid="button-restore">Restore</Button></DialogTrigger>
        <DialogContent>
          <DialogHeader><DialogTitle>Restore from a backup</DialogTitle><DialogDescription>Open your backup file in a text editor, copy everything, and paste it here. This replaces the figures currently in the app.</DialogDescription></DialogHeader>
          <Textarea rows={8} className="font-mono text-xs" value={text} onChange={(e) => { setText(e.target.value); setError(""); }} aria-label="Backup contents" data-testid="textarea-restore" />
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter><Button className="h-11" data-testid="button-confirm-restore" onClick={() => {
            try { const j = JSON.parse(text); if (!j.years) throw new Error(); replaceAll(normaliseState(j)); setOpen(false); setText(""); }
            catch { setError("That is not a backup from this app. Check you copied the whole file."); }
          }}>Restore figures</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog>
        <AlertDialogTrigger asChild><Button variant="ghost" className="h-11 text-muted-foreground" data-testid="button-clear">Clear everything</Button></AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Clear all figures and trades?</AlertDialogTitle><AlertDialogDescription>This removes everything for both tax years. Download a backup first if you might want it back.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel className="h-11">Keep my figures</AlertDialogCancel><AlertDialogAction className="h-11" onClick={() => replaceAll(emptyState())} data-testid="button-confirm-clear">Clear everything</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default function Boxes() {
  const { ret, year, flush, gains, yearData } = useApp();
  const [, params] = useRoute("/boxes/:id");
  const focusId = params?.id ? decodeURIComponent(params.id) : null;
  const [q, setQ] = useState("");
  const [form, setForm] = useState<string>("all");
  const [showBlank, setShowBlank] = useState(false);
  useEffect(() => { if (focusId) { setQ(""); setForm("all"); setShowBlank(true); } }, [focusId]);

  const filtered = useMemo(() => {
    const has = q.trim().length > 0;
    return filterBoxes(ret.entries, q).filter((e) => {
      if (form !== "all" && e.form !== form) return false;
      if (!showBlank && !has && e.value === null && e.display === "Leave blank") return false;
      return true;
    });
  }, [ret.entries, q, form, showBlank]);

  const grouped = useMemo(() => {
    const out: { key: string; form: string; title: string; page: string; section: string; items: BoxEntry[] }[] = [];
    for (const e of filtered) {
      const key = `${e.form}|${e.page}|${e.section}`;
      let g = out.find((x) => x.key === key);
      if (!g) { g = { key, form: e.form, title: e.formTitle, page: e.page, section: e.section, items: [] }; out.push(g); }
      g.items.push(e);
    }
    return out;
  }, [filtered]);

  const counts = useMemo(() => Object.fromEntries(FORMS.map((f) => [f, ret.entries.filter((e) => e.form === f && e.value !== null).length])), [ret.entries]);
  const pdfReady = year === "2025-26";
  const paperPassed = new Date().toISOString().slice(0, 10) > RATES[year].filingPaper;
  const [dlNote, setDlNote] = useState<{ busy: boolean; text: string } | null>(null);
  const dl = async (path: string) => {
    await flush();
    if (BACKEND === "php") setDlNote({ busy: true, text: "Preparing your file…" });
    try { await downloadFrom(path); setDlNote(null); }
    catch { setDlNote({ busy: false, text: "That file could not be made. Check this device can still reach the app, then try again." }); }
  };
  const dlStatus = dlNote && (
    <p role="status" className={`flex items-center gap-2 text-sm ${dlNote.busy ? "text-muted-foreground" : "text-destructive"}`} data-testid="text-download-status">
      {dlNote.busy && <Loader2 className="h-4 w-4 animate-spin" />}{dlNote.text}
    </p>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="min-w-0 space-y-4">
        <h1 className="text-xl font-semibold">Return boxes</h1>
        <p className="max-w-2xl text-base text-muted-foreground">Every figure, next to the box it belongs in. Box numbers match HMRC’s {pdfReady ? "2025–26 paper forms (version 12/25)" : "2025–26 forms. The 2026–27 forms come out in April 2027 and numbers may shift"}.</p>

        <div className="z-30 -mx-4 space-y-3 border-b bg-background/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 md:sticky md:top-[113px]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: dividends, box 26, pension, TR 4…" className="h-12 pl-9 pr-11 text-base" data-testid="input-box-search" aria-label="Search return boxes" />
            {q && <Button variant="ghost" size="icon" className="absolute right-0.5 top-0.5 h-11 w-11" onClick={() => setQ("")} aria-label="Clear search"><X className="h-4 w-4" /></Button>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {["all", ...FORMS].map((f) => (
              <Button key={f} size="sm" variant={form === f ? "default" : "outline"} className="h-9" onClick={() => setForm(f)} data-testid={`filter-${f}`} aria-pressed={form === f}>
                {f === "all" ? "All forms" : f}{f !== "all" && <span className="ml-1 tnum opacity-70">{counts[f]}</span>}
              </Button>
            ))}
            <div className="ml-auto flex min-h-9 items-center gap-2">
              <Switch id="show-blank" checked={showBlank} onCheckedChange={setShowBlank} data-testid="switch-show-blank" />
              <Label htmlFor="show-blank" className="text-sm">Show blank boxes</Label>
            </div>
          </div>
        </div>

        {grouped.length === 0 ? (
          <Card><CardContent className="flex flex-col items-start gap-2 p-6">
            <Search className="h-8 w-8 text-muted-foreground" aria-hidden />
            <p className="text-base font-semibold">{q ? `Nothing matches “${q}”` : "No figures to enter yet"}</p>
            <p className="text-sm text-muted-foreground">{q ? "Try a plainer word such as “interest”, “pay” or “gains”, or switch on blank boxes." : "Add your income or trades and the boxes appear here."}</p>
            {q && <Button variant="outline" className="mt-2 h-11" onClick={() => { setQ(""); setShowBlank(true); setForm("all"); }}>Show every box</Button>}
          </CardContent></Card>
        ) : (
          <div className="space-y-4" data-testid="list-boxes">
            {grouped.map((g) => (
              <Card key={g.key} className="overflow-hidden">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b bg-muted/50 px-4 py-2.5 sm:px-6">
                  <span className="font-mono text-xs font-semibold">{g.form} · {g.page}</span>
                  <h2 className="text-sm font-semibold">{g.section}</h2>
                  <span className="ml-auto text-xs text-muted-foreground">{g.title}</span>
                </div>
                <ul className="divide-y">{g.items.map((e) => <EntryRow key={e.id} e={e} highlight={e.id === focusId} />)}</ul>
              </Card>
            ))}
          </div>
        )}
      </div>

      <aside className="space-y-6 lg:sticky lg:top-32 lg:self-start">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Filled-in HMRC forms</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {pdfReady ? (
              <>
                <p className="text-sm text-muted-foreground">Your figures printed onto HMRC’s official 2025–26 PDFs.</p>
                <Button className="h-11 w-full" onClick={() => dl(`/api/export/pdf?year=${year}&doc=all`)} data-testid="button-pdf-all"><Download className="h-4 w-4" /> Whole return (PDF)</Button>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" className="h-11" onClick={() => dl(`/api/export/pdf?year=${year}&doc=sa100`)} data-testid="button-pdf-sa100"><FileText className="h-4 w-4" /> SA100</Button>
                  <Button variant="outline" className="h-11" disabled={yearData.employments.length === 0} onClick={() => dl(`/api/export/pdf?year=${year}&doc=sa102`)} data-testid="button-pdf-sa102"><FileText className="h-4 w-4" /> SA102</Button>
                  <Button variant="outline" className="h-11" disabled={!ret.needsCgPages} onClick={() => dl(`/api/export/pdf?year=${year}&doc=sa108`)} data-testid="button-pdf-sa108"><FileText className="h-4 w-4" /> SA108</Button>
                  <Button variant="outline" className="h-11" disabled={gains.count === 0} onClick={() => dl(`/api/export/pdf?year=${year}&doc=computations`)} data-testid="button-pdf-computations"><FileText className="h-4 w-4" /> Workings</Button>
                </div>
                {dlStatus}
                {paperPassed && <p className="rounded-md border bg-muted/50 p-3 text-sm" data-testid="text-paper-passed"><strong>The paper deadline was {fmtDate(RATES[year].filingPaper)}.</strong> File online by {fmtDate(RATES[year].filingOnline)} and use these PDFs as your copy-from sheet. The online return asks for the same figures.</p>}
                {ret.needsForeignPages && <p className="text-sm text-muted-foreground">The Foreign pages (SA106) are not printed. Copy those figures from the list.</p>}
                <p className="text-sm text-muted-foreground">Sign and date page TR 8 by hand. Check every page before sending.</p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground" data-testid="text-pdf-unavailable">HMRC publishes the {year} forms in April 2027, so there is nothing to print on yet. Use the box list as a running total for now.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Keep a copy</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <Button variant="outline" className="h-11 w-full" onClick={() => dl(`/api/export/csv?year=${year}`)} data-testid="button-csv"><Download className="h-4 w-4" /> Box list (spreadsheet)</Button>
            {!pdfReady && dlStatus}
            <p className="text-sm text-muted-foreground">{BACKEND === "php" ? "Your figures are saved on your NAS, so every device on your home network opens the same return. A backup file is still worth keeping somewhere else." : "Your figures are saved for this browser only. A backup file lets you move them or keep them safe."}</p>
            <BackupTools />
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}
