// Stand-in for OpenAI and Gemini, used only to test stream handling.
import http from "node:http";
const answer = "## Short answer\nYou owe **£1,234.50**. Enter it on **SA100 page TR 3 box 4**.\n\n1. Open *Return boxes*.\n2. Copy the value.\n\n- First point with `code`\n  - nested point\n- See [GOV.UK](https://www.gov.uk/self-assessment-tax-returns)\n";
const chunks = (s) => s.match(/[\s\S]{1,7}/g);
const seen = [];
http.createServer(async (req, res) => {
  let body = ""; for await (const c of req) body += c;
  const key = req.headers.authorization?.replace("Bearer ", "") || req.headers["x-goog-api-key"] || "";
  const j = body ? JSON.parse(body) : {};
  seen.push({ url: req.url, key, body: j });
  if (req.url === "/_seen") { res.end(JSON.stringify(seen.slice(0, -1))); return; }
  const openai = req.url.startsWith("/v1/");
  const fail = (status, obj) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
  if (key.includes("bad")) return openai ? fail(401, { error: { message: "Incorrect API key provided: sk-bad***xyz.", type: "invalid_request_error", code: "invalid_api_key" } }) : fail(400, { error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" } });
  if (key.includes("broke")) return openai ? fail(429, { error: { message: "You exceeded your current quota", type: "insufficient_quota", code: "insufficient_quota" } }) : fail(429, { error: { code: 429, message: "Resource has been exhausted", status: "RESOURCE_EXHAUSTED" } });
  if (req.url === "/v1/models") return fail(200, { data: [{ id: "gpt-6.2-sol" }, { id: "gpt-6-luna" }, { id: "gpt-7-test" }, { id: "gpt-image-2.6-flare" }, { id: "text-embedding-3" }] });
  if (req.url.startsWith("/v1beta/models?")) return fail(200, { models: [{ name: "models/gemini-helium", supportedGenerationMethods: ["generateContent"] }, { name: "models/gemini-5-test", supportedGenerationMethods: ["generateContent"] }, { name: "models/gemini-3.8-flash-tts", supportedGenerationMethods: ["generateContent"] }, { name: "models/embed-1", supportedGenerationMethods: ["embedContent"] }] });
  const model = openai ? j.model : decodeURIComponent(req.url.split("/models/")[1].split(":")[0]);
  if (model.includes("nope")) return openai ? fail(404, { error: { message: "The model `x` does not exist", code: "model_not_found" } }) : fail(404, { error: { code: 404, message: "models/x is not found for API version v1beta", status: "NOT_FOUND" } });
  if (model.includes("noreason") && (j.reasoning || j.generationConfig)) return fail(400, { error: { message: openai ? "Unsupported parameter: 'reasoning.effort' is not supported with this model." : "Thinking level is not supported for this model.", code: 400, status: "INVALID_ARGUMENT" } });
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const sse = (ev, obj) => res.write((ev ? `event: ${ev}\n` : "") + `data: ${JSON.stringify(obj)}\n\n`);
  const slow = model.includes("slow");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  if (openai) {
    sse("response.created", { type: "response.created", response: { id: "r1", status: "in_progress" } });
    for (const c of chunks(answer)) { sse("response.output_text.delta", { type: "response.output_text.delta", delta: c, item_id: "i", output_index: 0, content_index: 0 }); await wait(slow ? 150 : 2); }
    if (model.includes("midfail")) { sse("response.failed", { type: "response.failed", response: { status: "failed", error: { code: "server_error", message: "The model crashed" } } }); return res.end(); }
    if (model.includes("cut")) sse("response.incomplete", { type: "response.incomplete", response: { status: "incomplete", incomplete_details: { reason: "max_output_tokens" } } });
    else sse("response.completed", { type: "response.completed", response: { id: "r1", status: "completed" } });
  } else {
    sse("", { candidates: [{ content: { role: "model", parts: [{ text: "secret reasoning", thought: true }] } }] });
    const cs = chunks(answer);
    for (let i = 0; i < cs.length; i++) { sse("", { candidates: [{ content: { role: "model", parts: [{ text: cs[i] }] }, ...(i === cs.length - 1 ? { finishReason: model.includes("cut") ? "MAX_TOKENS" : "STOP" } : {}) }] }); await wait(slow ? 150 : 2); }
  }
  res.end();
}).listen(9911, "127.0.0.1", () => console.log("mock on 9911"));
