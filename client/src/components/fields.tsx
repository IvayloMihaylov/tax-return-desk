import { useEffect, useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/** Small tag showing where a figure goes on the return. */
export function BoxTag({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-sm border border-border bg-muted px-1.5 py-0.5 font-mono text-xs leading-none text-muted-foreground whitespace-nowrap", className)}>
      {children}
    </span>
  );
}

const parse = (s: string) => {
  const n = Number(s.replace(/[£,\s]/g, ""));
  return isFinite(n) ? n : 0;
};
const show = (n: number) => (n ? String(n) : "");

interface NumProps {
  id: string;
  label: string;
  value: number;
  onChange: (n: number) => void;
  hint?: ReactNode;
  box?: string;
  prefix?: string;
  placeholder?: string;
  className?: string;
  step?: string;
}

/** Number input that keeps what you typed until you leave the field. */
export function NumField({ id, label, value, onChange, hint, box, prefix = "£", placeholder = "0", className }: NumProps) {
  const [text, setText] = useState(show(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(show(value)); }, [value, focused]);
  return (
    <div className={cn("min-w-0 space-y-1.5", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <Label htmlFor={id} className="text-sm font-medium leading-snug">{label}</Label>
        {box && <BoxTag>{box}</BoxTag>}
      </div>
      <div className="relative">
        {prefix && <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">{prefix}</span>}
        <Input
          id={id}
          data-testid={`input-${id}`}
          inputMode="decimal"
          autoComplete="off"
          className={cn("tnum h-11 text-base", prefix && "pl-7")}
          placeholder={placeholder}
          value={text}
          onFocus={() => setFocused(true)}
          onBlur={() => { setFocused(false); setText(show(parse(text))); }}
          onChange={(e) => {
            const v = e.target.value.replace(/[^0-9.,\-]/g, "");
            setText(v);
            onChange(Math.max(0, parse(v)));
          }}
        />
      </div>
      {hint && <p className="text-sm leading-snug text-muted-foreground">{hint}</p>}
    </div>
  );
}

interface TextProps {
  id: string;
  label: string;
  value: string;
  onChange: (s: string) => void;
  hint?: ReactNode;
  box?: string;
  placeholder?: string;
  className?: string;
  type?: string;
  maxLength?: number;
}

export function TextField({ id, label, value, onChange, hint, box, placeholder, className, type = "text", maxLength }: TextProps) {
  return (
    <div className={cn("min-w-0 space-y-1.5", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <Label htmlFor={id} className="text-sm font-medium leading-snug">{label}</Label>
        {box && <BoxTag>{box}</BoxTag>}
      </div>
      <Input id={id} data-testid={`input-${id}`} type={type} maxLength={maxLength} autoComplete="off" className="h-11 text-base" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
      {hint && <p className="text-sm leading-snug text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** A label/value line used in summaries. */
export function Row({ label, value, strong, muted, sub, testId }: { label: ReactNode; value: ReactNode; strong?: boolean; muted?: boolean; sub?: ReactNode; testId?: string }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4 py-2", muted && "text-muted-foreground")}>
      <div className="min-w-0">
        <div className={cn("text-sm", strong && "font-semibold text-foreground")}>{label}</div>
        {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
      </div>
      <div data-testid={testId} className={cn("tnum shrink-0 text-sm", strong && "text-base font-semibold")}>{value}</div>
    </div>
  );
}
