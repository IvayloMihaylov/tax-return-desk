// Downloads the two web fonts into the app so it looks right with no internet.
// Usage: node fonts.mjs <public dir>
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const pub = process.argv[2];
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const SHEETS = [
  "https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600,700&display=swap",
  "https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&display=swap",
];
await mkdir(path.join(pub, "fonts"), { recursive: true });
let css = "", n = 0;
for (const sheet of SHEETS) {
  let text = await (await fetch(sheet, { headers: { "User-Agent": UA } })).text();
  const urls = [...new Set([...text.matchAll(/url\((['"]?)([^'")]+)\1\)\s*format\((['"])woff2\3\)/g)].map((m) => m[2]))];
  for (const u of urls) { // woff2 is all a modern browser engine needs
    const full = u.startsWith("//") ? "https:" + u : u;
    const res = await fetch(full, { headers: { "User-Agent": UA } });
    if (!res.ok) throw new Error(`font download failed: ${full}`);
    const name = `font-${n++}.woff2`;
    await writeFile(path.join(pub, "fonts", name), Buffer.from(await res.arrayBuffer()));
    text = text.split(u).join(name);
  }
  text = text.replace(/,\s*url\([^)]*\)\s*format\((['"])(woff|truetype)\1\)/g, ""); // drop the older remote formats
  css += text + "\n";
}
if (/url\(\s*['"]?(https?:)?\/\//.test(css)) throw new Error("a font still points at the internet");
await writeFile(path.join(pub, "fonts", "fonts.css"), css);
const file = path.join(pub, "index.html");
let html = await readFile(file, "utf8");
html = html.replace(/\s*<link[^>]*(fonts\.googleapis\.com|fonts\.gstatic\.com|api\.fontshare\.com)[^>]*>/g, "");
html = html.replace("</head>", '  <link href="./fonts/fonts.css" rel="stylesheet" />\n  </head>');
if (/fontshare|googleapis/.test(html)) throw new Error("index.html still points at a font CDN");
await writeFile(file, html);
console.log(`bundled ${n} font files`);
