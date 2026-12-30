import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, ArrowUp, Check, CircleAlert, Copy, ExternalLink, Loader2, RotateCcw, Settings, Sparkles, Square, SquarePen, X } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { useApp } from "@/lib/state";
import { apiUrl } from "@/lib/api";
import { PROVIDER_NAME, SUGGESTIONS, messageOf, useAssistant, type AiSettings, type ModelOption, type Msg, type Provider } from "@/lib/assistant";
import { cn, copyText } from "@/lib/utils";

const PROVIDERS: Provider[] = ["openai", "gemini"];
const KEY_LINK: Record<Provider, { url: string; label: string; placeholder: string }> = {
  openai: { url: "https://platform.openai.com/api-keys", label: "Get an OpenAI key", placeholder: "sk-…" },
  gemini: { url: "https://aistudio.google.com/apikey", label: "Get a Gemini key", placeholder: "Paste your Gemini key" },
};
const BLURB: Record<Provider, string> = { openai: "The maker of ChatGPT.", gemini: "Google's AI models." };

interface ModelsAnswer { ok: boolean; message?: string; code?: string; models: ModelOption[] }
const fetchModels = async (p: Provider): Promise<ModelsAnswer> => {
  const res = await fetch(apiUrl(`/api/ai/models?provider=${p}`), { cache: "no-store" });
  if (!res.ok) throw new Error("models");
  return res.json();
};

function StepHeading({ n, children }: { n: number; children: string }) {
  return <h3 className="flex items-baseline gap-2 text-sm font-semibold"><span className="font-mono text-xs text-muted-foreground">{n}</span>{children}</h3>;
}

function SettingsView({ settings }: { settings: AiSettings }) {
  const { saveSettings, setView, draft } = useAssistant();
  const [first] = useState(!settings.ready); // stays true for the whole first-time setup
  const [provider, setProvider] = useState<Provider>(settings.provider);
  const [keyText, setKeyText] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [models, setModels] = useState(settings.models);
  const [depth, setDepth] = useState(settings.depth);
  const [share, setShare] = useState(first ? true : settings.shareFigures);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [checked, setChecked] = useState<{ ok: boolean; text: string } | null>(null);

  const k = settings.keys[provider];
  const hasKey = k.saved || k.fromEnvironment;
  const showInput = !hasKey || replacing;
  const { data: list } = useQuery({ queryKey: ["ai-models", provider, k.saved, k.hint], queryFn: () => fetchModels(provider), enabled: hasKey, staleTime: 5 * 60_000 });
  const options = (() => {
    const base = list?.models?.length ? list.models : settings.defaults[provider];
    return base.some((m) => m.id === models[provider]) ? base : [{ id: models[provider], label: models[provider] }, ...base];
  })();
  const hint = options.find((m) => m.id === models[provider])?.hint;
  const name = PROVIDER_NAME[provider];

  useEffect(() => { setKeyText(""); setReplacing(false); setError(""); setChecked(null); }, [provider]);

  const save = async () => {
    setError(""); setChecked(null);
    const typed = keyText.trim();
    if (!hasKey && !typed) { setError(`Paste your ${name} key first.`); document.getElementById("ai-key")?.focus(); return; }
    setSaving(true);
    setView("settings"); // stay here until the key has been checked
    try {
      await saveSettings({ provider, models, depth, shareFigures: share, keys: typed ? { [provider]: typed } : undefined });
      setKeyText(""); setReplacing(false);
      const test = await fetchModels(provider);
      if (test.ok) { setChecked({ ok: true, text: `Connected to ${name}.` }); setView("chat"); }
      else { setView("settings"); setChecked({ ok: false, text: test.message || `Could not check the ${name} key.` }); }
    } catch (err) {
      setError(messageOf(err, "Could not save. Try again."));
    } finally { setSaving(false); }
  };

  const removeKey = async () => {
    setError(""); setChecked(null);
    try { await saveSettings({ keys: { [provider]: null } }); setKeyText(""); setReplacing(false); }
    catch (err) { setError(messageOf(err, "Could not remove the key.")); }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 py-4" data-testid="view-ai-settings">
        {first && (
          <div className="space-y-1">
            <h2 className="text-base font-semibold">Set up the assistant</h2>
            <p className="text-sm text-muted-foreground">It answers questions about your return using OpenAI or Google Gemini. You bring your own key. It takes about two minutes.</p>
            {draft && <p className="text-sm text-muted-foreground">Your question is kept and waiting for you.</p>}
          </div>
        )}

        <section className="space-y-2.5">
          <StepHeading n={1}>Choose who answers</StepHeading>
          <div role="radiogroup" aria-label="AI provider" className="grid grid-cols-2 gap-2">
            {PROVIDERS.map((p) => (
              <button key={p} type="button" role="radio" aria-checked={provider === p} onClick={() => setProvider(p)} data-testid={`radio-provider-${p}`}
                className={cn("min-h-11 rounded-md border px-3 py-2.5 text-left hover-elevate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", provider === p ? "border-primary bg-accent text-accent-foreground" : "bg-card")}>
                <span className="flex items-center gap-1.5 text-sm font-semibold">{PROVIDER_NAME[p]}{settings.keys[p].saved && <Check className="h-3.5 w-3.5 text-primary" aria-label="key saved" />}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{BLURB[p]}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="space-y-2.5">
          <StepHeading n={2}>{`Add your ${name} key`}</StepHeading>
          {hasKey && !replacing && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border bg-card px-3 py-2" data-testid="text-key-saved">
              <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden />
              <p className="min-w-0 flex-1 text-sm">{k.saved ? <>Key saved, ending <span className="font-mono">{k.hint}</span></> : "Using the key set on this computer"}</p>
              <Button variant="ghost" size="sm" className="h-9" onClick={() => setReplacing(true)} data-testid="button-replace-key">Replace</Button>
              {k.saved && <Button variant="ghost" size="sm" className="h-9 text-muted-foreground" onClick={removeKey} data-testid="button-remove-key">Remove</Button>}
            </div>
          )}
          {showInput && (
            <div className="space-y-1.5">
              <Label htmlFor="ai-key" className="text-sm">API key</Label>
              <Input id="ai-key" type="password" autoComplete="off" spellCheck={false} value={keyText} onChange={(e) => { setKeyText(e.target.value); setError(""); }} placeholder={KEY_LINK[provider].placeholder} className="h-11 font-mono text-sm" data-testid="input-ai-key" aria-describedby="ai-key-help" />
              {replacing && <Button variant="ghost" size="sm" className="h-9 px-2 text-muted-foreground" onClick={() => { setReplacing(false); setKeyText(""); }}>Keep the saved key</Button>}
            </div>
          )}
          <div id="ai-key-help" className="space-y-1.5 text-sm text-muted-foreground">
            <p><a href={KEY_LINK[provider].url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-2" data-testid="link-get-key">{KEY_LINK[provider].label}<ExternalLink className="h-3.5 w-3.5" aria-hidden /></a></p>
            <p>{settings.keyStorage === "keychain" ? "Your key stays on this Mac, locked with your Mac's Keychain." : settings.keyStorage === "nas" ? "Your key is saved in this app's folder on your NAS, so every device can use the assistant. It is never sent back to a browser." : "Your key is saved with this app's data and is never shown again."} It is only sent to {name}. {name} may charge your account for each question.</p>
          </div>
        </section>

        <section className="space-y-2.5">
          <StepHeading n={3}>Pick a model</StepHeading>
          <Select value={models[provider]} onValueChange={(v) => setModels({ ...models, [provider]: v })}>
            <SelectTrigger className="h-11" aria-label="Model" data-testid="select-ai-model"><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-72">
              {options.map((m) => <SelectItem key={m.id} value={m.id} data-testid={`option-model-${m.id}`}>{m.label}</SelectItem>)}
            </SelectContent>
          </Select>
          {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
          <div role="radiogroup" aria-label="Answer style" className="grid grid-cols-2 gap-2">
            {([["quick", "Quick", "Faster answers."], ["thorough", "Thorough", "Thinks longer first."]] as const).map(([id, title, sub]) => (
              <button key={id} type="button" role="radio" aria-checked={depth === id} onClick={() => setDepth(id)} data-testid={`radio-depth-${id}`}
                className={cn("min-h-11 rounded-md border px-3 py-2 text-left hover-elevate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", depth === id ? "border-primary bg-accent text-accent-foreground" : "bg-card")}>
                <span className="block text-sm font-semibold">{title}</span>
                <span className="block text-xs text-muted-foreground">{sub}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="space-y-2.5">
          <StepHeading n={4}>Decide what it can see</StepHeading>
          <div className="flex items-start gap-3 rounded-md border bg-card px-3 py-3">
            <Switch id="ai-share" checked={share} onCheckedChange={setShare} className="mt-0.5" data-testid="switch-ai-share" />
            <div className="min-w-0 space-y-1">
              <Label htmlFor="ai-share" className="text-sm font-semibold">Include my figures</Label>
              <p className="text-sm text-muted-foreground">{share ? `On: ${name} receives your totals, box values and a summary of your trades, so answers fit your return.` : "Off: it gives general guidance only and cannot see your numbers."}</p>
              <p className="text-sm text-muted-foreground">Never sent: your name, UTR, National Insurance number, date of birth, employer names.</p>
            </div>
          </div>
        </section>
      </div>

      <div className="space-y-2 border-t px-4 py-3">
        {error && <p role="alert" className="flex items-start gap-2 text-sm text-destructive" data-testid="text-ai-settings-error"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{error}</p>}
        {checked && !checked.ok && <p role="alert" className="flex items-start gap-2 text-sm text-destructive" data-testid="text-ai-check"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span>Saved, but the check failed. {checked.text}</span></p>}
        <div className="flex gap-2">
          <Button className="h-11 flex-1" onClick={save} disabled={saving} data-testid="button-save-ai">
            {saving ? <><Loader2 className="h-4 w-4 animate-spin" /> Checking the key</> : first ? "Save and start" : "Save"}
          </Button>
          {settings.ready && !first && <Button variant="outline" className="h-11" onClick={() => setView("chat")} data-testid="button-ai-back">Back to chat</Button>}
        </div>
      </div>
    </div>
  );
}

function Answer({ m, last }: { m: Msg; last: boolean }) {
  const { retry, setView, busy } = useAssistant();
  const [copied, setCopied] = useState(false);
  const keyTrouble = ["no_key", "bad_key", "bad_model", "no_credit", "forbidden"].includes(m.errorCode || "");
  return (
    <div className="space-y-2" data-testid="msg-assistant">
      {m.content && <div className="text-base leading-7"><Markdown text={m.content} /></div>}
      {m.pending && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="status-ai-thinking">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />{m.content ? "Writing" : "Thinking"}
        </p>
      )}
      {m.note && <p className="text-sm text-muted-foreground" data-testid="text-ai-note">{m.note}</p>}
      {m.error && (
        <div role="alert" className="space-y-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2.5" data-testid="alert-ai-error">
          <p className="flex items-start gap-2 text-sm"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden /><span>{m.error}</span></p>
          {last && (
            <div className="flex flex-wrap gap-2">
              {keyTrouble && <Button size="sm" className="h-9" onClick={() => setView("settings")} data-testid="button-ai-fix">Open Settings</Button>}
              <Button size="sm" variant="outline" className="h-9 bg-background" onClick={retry} disabled={busy} data-testid="button-ai-retry"><RotateCcw className="h-3.5 w-3.5" /> Try again</Button>
            </div>
          )}
        </div>
      )}
      {!m.pending && m.content && (
        <Button variant="ghost" size="sm" className="-ml-2 h-9 gap-1.5 px-2 text-muted-foreground" data-testid="button-copy-answer"
          onClick={async () => { if (await copyText(m.content)) { setCopied(true); setTimeout(() => setCopied(false), 1500); } }}>
          {copied ? <><Check className="h-3.5 w-3.5 text-primary" /> Copied</> : <><Copy className="h-3.5 w-3.5" /> Copy</>}
        </Button>
      )}
    </div>
  );
}

function ChatView({ settings }: { settings: AiSettings }) {
  const { messages, busy, ask, stop, draft, setDraft, page } = useAssistant();
  const { year } = useApp();
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);
  const send = () => { if (!busy && draft.trim()) { stick.current = true; ask(draft); } };
  const suggestions = SUGGESTIONS[page] || SUGGESTIONS["/"];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 py-4" data-testid="list-ai-messages"
        onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
        {messages.length === 0 ? (
          <div className="space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold">Ask about your {year} return</h2>
              <p className="text-sm text-muted-foreground">{settings.shareFigures ? "It can see your figures, so you can ask about your own numbers." : "It cannot see your figures, so answers are general. Change this in Settings."}</p>
            </div>
            <ul className="space-y-2">
              {suggestions.map((s) => (
                <li key={s}><button type="button" onClick={() => ask(s)} data-testid="button-ai-suggestion" className="flex min-h-11 w-full items-center rounded-md border bg-card px-3 py-2 text-left text-sm hover-elevate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{s}</button></li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="space-y-5">
            {messages.map((m, i) => m.role === "user"
              ? <p key={m.id} className="ml-auto w-fit max-w-[88%] whitespace-pre-wrap break-words rounded-lg bg-muted px-3 py-2 text-sm leading-6" data-testid="msg-user">{m.content}</p>
              : <Answer key={m.id} m={m} last={i === messages.length - 1} />)}
          </div>
        )}
      </div>
      <p className="sr-only" role="status" aria-live="polite">{busy ? "The assistant is answering." : messages.length ? "The answer is ready." : ""}</p>
      <div className="border-t px-4 pb-3 pt-3">
        <div className="relative">
          <Label htmlFor="ai-question" className="sr-only">Your question</Label>
          <Textarea id="ai-question" ref={input} rows={2} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ask a question" data-testid="textarea-ai-question"
            className="max-h-40 min-h-[4.25rem] resize-none pr-14 text-base"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
          <div className="absolute bottom-2 right-2">
            {busy
              ? <Button size="icon" variant="outline" className="h-11 w-11" onClick={stop} aria-label="Stop answering" data-testid="button-ai-stop"><Square className="h-4 w-4" /></Button>
              : <Button size="icon" className="h-11 w-11" onClick={send} disabled={!draft.trim()} aria-label="Send question" data-testid="button-ai-send"><ArrowUp className="h-4 w-4" /></Button>}
          </div>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">AI can be wrong. Check anything important on <a href="https://www.gov.uk/self-assessment-tax-returns" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">GOV.UK</a> before you file.</p>
      </div>
    </div>
  );
}

export function AssistantPanel() {
  const { open, setOpen, view, setView, settings, settingsError, messages, clear } = useAssistant();
  const panel = useRef<HTMLElement>(null);

  // On a phone the panel fills the screen, so stop the page behind it from scrolling.
  useEffect(() => {
    if (!open) return;
    const small = window.matchMedia("(max-width: 639px)");
    const apply = () => { document.body.style.overflow = small.matches ? "hidden" : ""; };
    apply();
    small.addEventListener("change", apply);
    return () => { small.removeEventListener("change", apply); document.body.style.overflow = ""; };
  }, [open]);

  if (!open) return null;
  const showSettings = !!settings && (view === "settings" || !settings.ready);
  const close = () => { setOpen(false); (document.querySelector('[data-testid="button-assistant"]') as HTMLElement | null)?.focus(); };

  return (
    <aside ref={panel} aria-label="Assistant" data-testid="panel-assistant"
      onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented && !(e.target as HTMLElement).closest("[role=listbox]")) close(); }}
      className="fixed inset-0 z-50 flex flex-col bg-background sm:inset-y-0 sm:left-auto sm:right-0 sm:w-[26rem] sm:border-l sm:shadow-lg xl:shadow-none">
      <header className="flex h-14 shrink-0 items-center gap-1 border-b pl-4 pr-2">
        {showSettings && settings?.ready
          ? <Button variant="ghost" size="icon" className="-ml-2 h-11 w-11" onClick={() => setView("chat")} aria-label="Back to chat"><ArrowLeft className="h-4 w-4" /></Button>
          : <Sparkles className="h-4 w-4 shrink-0 text-primary" aria-hidden />}
        <div className="ml-1 min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold leading-5">{showSettings && settings?.ready ? "Assistant settings" : "Assistant"}</h2>
          {settings?.ready && !showSettings && <p className="truncate text-xs leading-4 text-muted-foreground" data-testid="text-ai-model">{PROVIDER_NAME[settings.provider]} · {settings.models[settings.provider]}</p>}
        </div>
        {settings?.ready && !showSettings && (
          <>
            {messages.length > 0 && <Button variant="ghost" size="icon" className="h-11 w-11" onClick={clear} aria-label="Start a new chat" title="New chat" data-testid="button-ai-clear"><SquarePen className="h-4 w-4" /></Button>}
            <Button variant="ghost" size="icon" className="h-11 w-11" onClick={() => setView("settings")} aria-label="Assistant settings" title="Settings" data-testid="button-ai-settings"><Settings className="h-4 w-4" /></Button>
          </>
        )}
        <Button variant="ghost" size="icon" className="h-11 w-11" onClick={close} aria-label="Close the assistant" data-testid="button-ai-close"><X className="h-4 w-4" /></Button>
      </header>
      {settingsError ? (
        <div className="p-4" role="alert"><p className="text-sm">Could not load the assistant settings. Close this panel and open it again.</p></div>
      ) : !settings ? (
        <div className="flex flex-1 items-center justify-center" aria-busy="true"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
      ) : showSettings ? (
        <SettingsView settings={settings} />
      ) : (
        <ChatView settings={settings} />
      )}
    </aside>
  );
}
