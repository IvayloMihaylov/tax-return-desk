// Server side of the PDF builder: reads the blank HMRC forms from disk.
// The drawing itself lives in shared/pdf.ts so the browser can do it too.
import fs from "node:fs";
import path from "node:path";
import { setFormSource } from "@shared/pdf";

const formsDir = [path.resolve(process.cwd(), "server/forms"), path.resolve(process.cwd(), "dist/forms")]
  .find((d) => fs.existsSync(path.join(d, "pdfmap.json")))!;
setFormSource({
  map: JSON.parse(fs.readFileSync(path.join(formsDir, "pdfmap.json"), "utf8")),
  load: async (file) => fs.readFileSync(path.join(formsDir, file)),
});

export { buildAll, buildComputations, buildSa100, buildSa102, buildSa108 } from "@shared/pdf";
