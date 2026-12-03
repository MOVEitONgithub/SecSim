// SecSim local server + AI project assistant proxy. No npm dependencies (Node 18+).
//
//   node tools/serve.mjs            then open http://localhost:8787
//
// Why this exists: a browser cannot read .env, and an API key placed in page JavaScript would
// be readable by anyone who opens the site. This server keeps OPENAI_API_KEY on your machine,
// serves the static app, and forwards only the assistant's requests to OpenAI.
// It listens on 127.0.0.1 only and never serves dot-files (.env, .git, ...).
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, createReadStream } from "node:fs";
import { dirname, join, normalize, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT || 8787);

// ---- .env (KEY=VALUE lines; # comments) ----
function readEnv() {
  const env = {};
  const p = join(root, ".env");
  if (!existsSync(p)) return env;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith("#")) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return env;
}
const ENV = readEnv();
const API_KEY = process.env.OPENAI_API_KEY || ENV.OPENAI_API_KEY || "";
// Default: gpt-4o-mini (listed on OpenAI's pricing page and in the Chat Completions model list,
// supports strict json_schema output, no hidden reasoning tokens). Override with OPENAI_MODEL.
const MODEL = process.env.OPENAI_MODEL || ENV.OPENAI_MODEL || "gpt-4o-mini";
const MAX_OUT = Number(process.env.OPENAI_MAX_OUTPUT_TOKENS || ENV.OPENAI_MAX_OUTPUT_TOKENS || 1200);

// ---- Vocabulary from the catalog (keeps the AI inside known ids) ----
const catalog = JSON.parse(readFileSync(join(root, "data/catalog.json"), "utf8"));
const PRODUCTS = catalog.products.map((p) => p.id);
const CATEGORIES = Object.keys(catalog.genericControls).filter((k) => k[0] !== "_");
const VOCAB = "Products: " + catalog.products.map((p) => `${p.id}=${p.name.replace(/\s*\(.*?\)\s*/g, " ").trim()}`).join("; ") +
  "\nTool categories: " + CATEGORIES.join(", ");

const SYSTEM = `You manage projects in SecSim, a security-architecture teaching tool. Reply in JSON only.
Actions: none | create | modify | delete. You only PROPOSE; the user confirms in a pop-up.
- create: fill action.project from the user's description; put a 1-2 sentence summary of their requirements in description. Use only facts the user gave; unknown sizes = 0 (say so in reply). Add products only if the user asks or names them.
- modify: set action.projectId and list minimal action.ops.
- delete: set action.projectId. If the target is ambiguous, use type none and ask.
- Use projectId values exactly as listed in the project index.
- Never invent vendor capabilities or hardware figures. Keep reply under 60 words.
Zones: dmz, internal, cloud. Device types: router, firewall, switch. Device zones: perimeter, dmz, internal, cloud.
${VOCAB}`;

// ---- Strict JSON schema (Structured Outputs) ----
const S = (t) => ({ type: t });
const N = (t) => ({ type: [t, "null"] });
const obj = (props) => ({ type: "object", additionalProperties: false, properties: props, required: Object.keys(props) });
const server = obj({ name: S("string"), role: S("string"), zone: { type: "string", enum: ["dmz", "internal", "cloud"] }, cpu: S("integer"), ramGB: S("integer"), diskGB: S("integer"), os: S("string") });
const device = obj({ name: S("string"), type: { type: "string", enum: ["router", "firewall", "switch"] }, zone: { type: "string", enum: ["perimeter", "dmz", "internal", "cloud"] } });
const tool = obj({ name: S("string"), category: { type: "string", enum: CATEGORIES } });
const project = obj({
  projectName: S("string"), company: S("string"), description: S("string"),
  zones: obj({ dmz: S("boolean"), internal: S("boolean"), cloud: S("boolean") }),
  servers: { type: "array", items: server }, network: { type: "array", items: device }, tools: { type: "array", items: tool },
  products: { type: "array", items: { type: "string", enum: PRODUCTS } }
});
const op = obj({
  op: { type: "string", enum: ["set_name", "set_company", "set_description", "set_zone", "add_server", "remove_server", "add_device", "remove_device", "add_tool", "remove_tool", "add_product", "remove_product"] },
  text: N("string"), // new name/company/description, zone name, or the name/id to remove or the product id to add
  flag: N("boolean"), // for set_zone
  server: { anyOf: [server, { type: "null" }] }, device: { anyOf: [device, { type: "null" }] }, tool: { anyOf: [tool, { type: "null" }] }
});
const SCHEMA = obj({
  reply: S("string"),
  action: obj({
    type: { type: "string", enum: ["none", "create", "modify", "delete"] },
    projectId: N("string"),
    project: { anyOf: [project, { type: "null" }] },
    ops: { anyOf: [{ type: "array", items: op }, { type: "null" }] }
  })
});

async function askOpenAI(body) {
  const messages = [{ role: "system", content: SYSTEM }];
  if (body.context) messages.push({ role: "system", content: String(body.context).slice(0, 6000) });
  for (const m of (body.messages || []).slice(-6)) {
    if (m && (m.role === "user" || m.role === "assistant")) messages.push({ role: m.role, content: String(m.content || "").slice(0, 1500) });
  }
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${API_KEY}` },
    body: JSON.stringify({
      model: MODEL, messages, temperature: 0.2, max_completion_tokens: MAX_OUT,
      response_format: { type: "json_schema", json_schema: { name: "secsim_action", strict: true, schema: SCHEMA } }
    })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data.error && data.error.message) || `OpenAI returned HTTP ${r.status}`);
  const choice = data.choices && data.choices[0];
  if (!choice || choice.message.refusal) throw new Error(choice ? "The model refused: " + choice.message.refusal : "Empty response");
  if (choice.finish_reason === "length") throw new Error("The answer was cut off by the output limit. Try a shorter request, or raise OPENAI_MAX_OUTPUT_TOKENS in .env.");
  return { result: JSON.parse(choice.message.content), usage: data.usage || null, model: data.model || MODEL };
}

// ---- HTTP ----
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".md": "text/markdown; charset=utf-8", ".woff2": "font/woff2" };
function send(res, code, obj2, type = "application/json; charset=utf-8") {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(typeof obj2 === "string" ? obj2 : JSON.stringify(obj2));
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === "/api/chat/status") return send(res, 200, { enabled: !!API_KEY, model: MODEL });
  if (url.pathname === "/api/chat" && req.method === "POST") {
    if (!API_KEY) return send(res, 503, { error: "OPENAI_API_KEY is missing in .env" });
    // Only accept requests from this app's own origin.
    const origin = req.headers.origin;
    if (origin && origin !== `http://${req.headers.host}`) return send(res, 403, { error: "Forbidden origin" });
    let raw = "";
    for await (const chunk of req) { raw += chunk; if (raw.length > 64000) return send(res, 413, { error: "Request too large" }); }
    try { return send(res, 200, await askOpenAI(JSON.parse(raw))); }
    catch (e) { return send(res, 502, { error: String(e.message || e).slice(0, 400) }); }
  }
  // Static files: no dot-files, no path traversal.
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith("/")) rel += "index.html";
  const file = normalize(join(root, rel));
  if (!file.startsWith(root + sep) || rel.split("/").some((seg) => seg.startsWith(".")) || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, "Not found", "text/plain");
  res.writeHead(200, { "Content-Type": TYPES[extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
  createReadStream(file).pipe(res);
}).listen(PORT, "127.0.0.1", () => {
  console.log(`SecSim running at http://localhost:${PORT}`);
  console.log(API_KEY ? `AI assistant: on (model ${MODEL}, max ${MAX_OUT} output tokens per answer)` : "AI assistant: off (add OPENAI_API_KEY to .env)");
});
