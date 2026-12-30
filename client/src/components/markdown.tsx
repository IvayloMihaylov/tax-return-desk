import { Fragment, type ReactNode } from "react";

// A small, safe renderer for the assistant's answers. It builds React elements only,
// so nothing the model writes is ever inserted as HTML.
const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+?\*\*)|(\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))|(https?:\/\/[^\s<>"')\]]+)|(\*[^*\s][^*\n]*?\*)/g;

function inline(text: string, key = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of Array.from(text.matchAll(INLINE))) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const k = `${key}-${n++}`;
    const tok = m[0];
    if (m[1]) out.push(<code key={k} className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.85em]">{tok.slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={k} className="font-semibold">{inline(tok.slice(2, -2), k)}</strong>);
    else if (m[3]) {
      const mm = /^\[([^\]]+)\]\((.+)\)$/.exec(tok)!;
      out.push(<a key={k} href={mm[2]} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">{mm[1]}</a>);
    } else if (m[4]) {
      const url = tok.replace(/[.,;:!?]+$/, "");
      out.push(<a key={k} href={url} target="_blank" rel="noopener noreferrer" className="break-all font-medium text-primary underline underline-offset-2">{url.replace(/^https?:\/\/(www\.)?/, "")}</a>);
      if (url.length < tok.length) out.push(tok.slice(url.length));
    } else out.push(<em key={k}>{inline(tok.slice(1, -1), k)}</em>);
    last = at + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

interface Item { indent: number; ordered: boolean; text: string }
const ITEM = /^(\s*)([-*•]|\d{1,3}[.)])\s+(.*)$/;

function renderList(items: Item[], key: string): ReactNode {
  const base = Math.min(...items.map((i) => i.indent));
  const groups: { head: Item; kids: Item[] }[] = [];
  for (const it of items) {
    if (it.indent <= base || groups.length === 0) groups.push({ head: it, kids: [] });
    else groups[groups.length - 1].kids.push(it);
  }
  const Tag = groups[0].head.ordered ? "ol" : "ul";
  return (
    <Tag key={key} className={Tag === "ol" ? "list-decimal space-y-1.5 pl-5 marker:font-mono marker:text-sm marker:text-muted-foreground" : "list-disc space-y-1.5 pl-5 marker:text-muted-foreground"}>
      {groups.map((g, i) => (
        <li key={i} className="pl-0.5">
          {inline(g.head.text, `${key}-${i}`)}
          {g.kids.length > 0 && <div className="mt-1.5">{renderList(g.kids, `${key}-${i}k`)}</div>}
        </li>
      ))}
    </Tag>
  );
}

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let para: string[] = [];
  let list: Item[] = [];
  const flushPara = () => { if (para.length) { blocks.push(<p key={`p${blocks.length}`}>{inline(para.join(" "), `p${blocks.length}`)}</p>); para = []; } };
  const flushList = () => { if (list.length) { blocks.push(renderList(list, `l${blocks.length}`)); list = []; } };
  const flushAll = () => { flushPara(); flushList(); };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      flushAll();
      const code: string[] = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      blocks.push(<pre key={`c${blocks.length}`} className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs leading-5">{code.join("\n")}</pre>);
      continue;
    }
    if (!line.trim()) { flushAll(); continue; }
    const h = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*$/.exec(line);
    if (h) {
      flushAll();
      const cls = h[1].length <= 2 ? "pt-1 text-base font-semibold" : "pt-0.5 text-sm font-semibold";
      blocks.push(h[1].length <= 2 ? <h3 key={`h${blocks.length}`} className={cls}>{inline(h[2], `h${blocks.length}`)}</h3> : <h4 key={`h${blocks.length}`} className={cls}>{inline(h[2], `h${blocks.length}`)}</h4>);
      continue;
    }
    if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) { flushAll(); blocks.push(<hr key={`r${blocks.length}`} className="border-border" />); continue; }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flushAll();
      const rows: string[][] = [];
      for (; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]); i++) {
        if (/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) continue; // the divider row
        rows.push(lines[i].trim().slice(1, -1).split("|").map((c) => c.trim()));
      }
      i--;
      const k = `t${blocks.length}`;
      blocks.push(
        <div key={k} className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <tbody>{rows.map((r, ri) => (
              <tr key={ri} className="border-b last:border-0">{r.map((c, ci) => ri === 0 ? <th key={ci} className="py-1.5 pr-3 font-semibold">{inline(c, `${k}-${ri}-${ci}`)}</th> : <td key={ci} className="py-1.5 pr-3 align-top">{inline(c, `${k}-${ri}-${ci}`)}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>,
      );
      continue;
    }
    const it = ITEM.exec(line);
    if (it) { flushPara(); list.push({ indent: it[1].replace(/\t/g, "  ").length, ordered: /\d/.test(it[2]), text: it[3] }); continue; }
    if (list.length && /^\s{2,}\S/.test(line)) { list[list.length - 1].text += " " + line.trim(); continue; } // wrapped list text
    flushList();
    const q = /^\s*>\s?(.*)$/.exec(line);
    if (q) { flushPara(); blocks.push(<blockquote key={`q${blocks.length}`} className="border-l-2 border-border pl-3 text-muted-foreground">{inline(q[1], `q${blocks.length}`)}</blockquote>); continue; }
    para.push(line.trim());
  }
  flushAll();
  return <div className="space-y-3 break-words">{blocks.map((b, i) => <Fragment key={i}>{b}</Fragment>)}</div>;
}
