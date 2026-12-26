import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const PORT = Number(process.env.PORT || 8780);
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : "";
const HOST = process.env.HOST || (DATA_DIR || process.env.RENDER ? "0.0.0.0" : "127.0.0.1");
const DEFAULT_PROJECTS_DIR = DATA_DIR ? path.join(DATA_DIR, "projects") : path.join(os.homedir(), "Documents", "ieGravity");
const UPLOAD_DIR = DATA_DIR ? path.join(DATA_DIR, "uploads") : path.join(os.tmpdir(), "iegravity-uploads");
const WB_PROJECT_DIR = DATA_DIR ? path.join(DATA_DIR, "workbench.cany") : path.join(os.tmpdir(), "craft-studio-workbench.cany");
const SKILLS_DIR = DATA_DIR ? path.join(DATA_DIR, "skills") : path.join(os.homedir(), ".iegravity", "skills");
const SKILLS_STATE_FILE = DATA_DIR ? path.join(DATA_DIR, "skills-state.json") : path.join(os.homedir(), ".iegravity", "skills-state.json");
const IMAGE_API_CONFIG_FILE = DATA_DIR ? path.join(DATA_DIR, "config", "image-api.json") : path.join(os.homedir(), ".iegravity", "image-api.json");
const AGENT_BRAIN_KEYS_FILE = DATA_DIR ? path.join(DATA_DIR, "config", "agent-brains.json") : path.join(os.homedir(), ".iegravity", "agent-brains.json");

function readAgentBrainKeys() {
  try {
    if (fs.existsSync(AGENT_BRAIN_KEYS_FILE)) {
      return JSON.parse(fs.readFileSync(AGENT_BRAIN_KEYS_FILE, "utf8")) || {};
    }
  } catch {}
  return {};
}

function saveAgentBrainKey(name, info) {
  if (!name) return;
  const map = readAgentBrainKeys();
  map[name] = { ...(map[name] || {}), ...info, updatedAt: Date.now() };
  fs.mkdirSync(path.dirname(AGENT_BRAIN_KEYS_FILE), { recursive: true });
  fs.writeFileSync(AGENT_BRAIN_KEYS_FILE, JSON.stringify(map, null, 2));
}

async function resolveActiveAgentBrain(preferredName = "") {
  try {
    const out = await runCli(["ai", "list", "--json"]);
    const list = parseJsonSafe(out.stdout);
    if (!Array.isArray(list) || list.length === 0) return null;
    const enabled = list.filter((b) => b.enabled !== false && b.kind === "openai_compatible" && b.base_url);
    const chosen = (preferredName && enabled.find((b) => b.name === preferredName)) || enabled[0];
    if (!chosen) return null;
    const saved = readAgentBrainKeys()[chosen.name] || {};
    const imgCfg = readImageApiConfig();
    const isIeCloud = String(chosen.base_url || "").includes("iecloudbase.com");
    const apiKey = saved.apiKey || (isIeCloud ? imgCfg.apiKey : "") || process.env.IECLOUDBASE_API_KEY || process.env.OPENAI_API_KEY || "";
    if (!apiKey) return null;
    return {
      name: chosen.name,
      baseUrl: String(chosen.base_url).replace(/\/+$/, ""),
      model: chosen.model || saved.model || "gpt-4o-mini",
      apiKey,
    };
  } catch {
    return null;
  }
}

const AGENT_TOOLS = [
  {
    type: "function",
    function: {
      name: "run_command",
      description: "Run any shell/terminal command in the project workspace (tracked in Workspace -> Background Tasks).",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "Shell command to execute" },
          background: { type: "boolean", description: "Set true to start in background (e.g., dev server)" },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Read a text file in the active project folder.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative or absolute file path" },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description: "Create or overwrite a file in the active project folder.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          content: { type: "string" },
        },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "edit_file",
      description: "Replace exact text inside an existing project file.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          target: { type: "string" },
          replacement: { type: "string" },
        },
        required: ["path", "target", "replacement"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_files",
      description: "List files in the active project folder.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "grep_files",
      description: "Search for a text query across files in the active project folder.",
      parameters: {
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_search",
      description: "Search the live web for current facts, documentation, or links.",
      parameters: {
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "fetch_url",
      description: "Fetch and read the live text content and title of a webpage URL.",
      parameters: {
        type: "object",
        properties: { url: { type: "string" } },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "git_action",
      description: "Run git operations: status, diff, log, clone, or commit_and_push.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["status", "diff", "log", "clone", "commit_and_push"] },
          repoUrl: { type: "string" },
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "generate_image",
      description: "Generate a photorealistic 2D image via ieCloudbase FLUX 2D and save to app/public/images/.",
      parameters: {
        type: "object",
        properties: {
          prompt: { type: "string" },
          filename: { type: "string" },
        },
        required: ["prompt"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "install_skill",
      description: "Install an AI agent skill from GitHub (owner/repo) or skills.sh.",
      parameters: {
        type: "object",
        properties: { repo: { type: "string" } },
        required: ["repo"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "install_mcp",
      description: "Install an MCP plugin preset (sculta, blender, trellis, triposr, react bits, designlang).",
      parameters: {
        type: "object",
        properties: { preset: { type: "string" } },
        required: ["preset"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "open_ui",
      description: "Open a UI panel or preview in ieGravity (open_terminal, open_workspace, open_review, open_workbench, open_settings, open_folder, open_preview, open_file).",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["open_terminal", "open_workspace", "open_review", "open_workbench", "open_settings", "open_folder", "open_preview", "open_file"] },
          filePath: { type: "string" },
          tab: { type: "string" },
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "build_app",
      description: "Build or heavily modify a full website, web app, game, animated video, or software project using ieGravity's Study -> Build -> Check -> Ready pipeline (craft-anything-cli rebuild). Use this whenever the user asks to build, create, make, or implement a full app/website/game/video or multi-file feature.",
      parameters: {
        type: "object",
        properties: {
          request: { type: "string", description: "Complete build specification for the project" },
          buildWith: { type: "string", description: "Optional stack/framework (e.g. Next.js, React + TS, TypeScript, HTML/CSS, Python, Rust, Flutter, ReelFactory)" },
          target: { type: "string", description: "Optional reference URL or file path" },
        },
        required: ["request"],
      },
    },
  },
];

async function executeAgentTool(name, args, rootDir, send, ctx = {}) {
  const safePath = (p) => path.isAbsolute(String(p)) ? path.resolve(String(p)) : path.resolve(rootDir, String(p));
  if (name === "run_command") {
    const task = createBgTask({
      title: String(args.command || "cmd").slice(0, 48),
      kind: "task",
      command: String(args.command || ""),
      cwd: rootDir,
      isInteractive: false,
    });
    if (args.background) {
      send("event", { type: "message", text: "", uiAction: { action: "open_task", taskId: task.id } });
      return { ok: true, background: true, taskId: task.id };
    }
    let out = task.buffer || "";
    const exitCode = await new Promise((resolve) => {
      if (task.status !== "running") return resolve(task.exitCode ?? 0);
      const listener = (ev, data) => {
        if (ev === "data" && data?.text) out += data.text;
        else if (ev === "exit") { task.subscribers.delete(listener); resolve(data?.exitCode ?? 0); }
      };
      task.subscribers.add(listener);
      setTimeout(() => { task.subscribers.delete(listener); resolve(0); }, 25000);
    });
    return { ok: exitCode === 0, exitCode, taskId: task.id, output: out.slice(-4000) };
  }
  if (name === "read_file") {
    const fp = safePath(args.path);
    if (!fs.existsSync(fp)) return { ok: false, error: "File not found" };
    const txt = fs.readFileSync(fp, "utf8");
    return { ok: true, path: fp, content: txt.slice(0, 12000), truncated: txt.length > 12000 };
  }
  if (name === "write_file") {
    const fp = safePath(args.path);
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, String(args.content ?? ""), "utf8");
    return { ok: true, path: fp };
  }
  if (name === "edit_file") {
    const fp = safePath(args.path);
    if (!fs.existsSync(fp)) return { ok: false, error: "File not found" };
    const txt = fs.readFileSync(fp, "utf8");
    if (!txt.includes(String(args.target))) return { ok: false, error: "Target text not found" };
    fs.writeFileSync(fp, txt.replace(String(args.target), String(args.replacement ?? "")), "utf8");
    return { ok: true, path: fp };
  }
  if (name === "list_files") {
    const files = [];
    const walk = (d, depth = 0) => {
      if (depth > 3 || files.length > 120) return;
      for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
        if (ent.name === "node_modules" || ent.name === ".git" || ent.name.startsWith(".iegravity")) continue;
        const full = path.join(d, ent.name);
        if (ent.isDirectory()) walk(full, depth + 1);
        else files.push(path.relative(rootDir, full).replace(/\\/g, "/"));
      }
    };
    try { walk(rootDir); } catch {}
    return { ok: true, rootDir, files };
  }
  if (name === "grep_files") {
    const matches = [];
    const qLow = String(args.query || "").toLowerCase();
    const walk = (d, depth = 0) => {
      if (depth > 4 || matches.length > 40) return;
      for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
        if (ent.name === "node_modules" || ent.name === ".git" || ent.name.startsWith(".iegravity")) continue;
        const full = path.join(d, ent.name);
        if (ent.isDirectory()) walk(full, depth + 1);
        else {
          try {
            const txt = fs.readFileSync(full, "utf8");
            if (txt.length < 200000 && txt.toLowerCase().includes(qLow)) {
              txt.split(/\r?\n/).forEach((ln, idx) => {
                if (matches.length < 40 && ln.toLowerCase().includes(qLow)) {
                  matches.push(`${path.relative(rootDir, full).replace(/\\/g, "/")}:${idx + 1}: ${ln.trim().slice(0, 120)}`);
                }
              });
            }
          } catch {}
        }
      }
    };
    try { walk(rootDir); } catch {}
    return { ok: true, matches };
  }
  if (name === "web_search") {
    const r = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(String(args.query || ""))}`, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; ieGravity/1.0)" },
    });
    const html = await r.text();
    const results = [];
    const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(html)) && results.length < 6) {
      const clean = (s) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
      results.push({ title: clean(m[2]), snippet: clean(m[3]), url: m[1] });
    }
    return { ok: true, results };
  }
  if (name === "fetch_url") {
    const r = await fetch(String(args.url || ""), { headers: { "User-Agent": "Mozilla/5.0 (compatible; ieGravity/1.0)" } });
    const html = await r.text();
    const titleM = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const text = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 5000);
    return { ok: r.ok, status: r.status, title: titleM ? titleM[1].trim() : "", text };
  }
  if (name === "git_action") {
    if (args.action === "commit_and_push" && args.repoUrl) {
      let log = "";
      const ok = await runGitPushToRepo(rootDir, args.repoUrl, (s) => (log += s));
      return { ok, log: log.slice(-2000) };
    }
    if (args.action === "clone" && args.repoUrl) {
      const repoName = String(args.repoUrl).replace(/\.git$/i, "").split("/").pop() || `repo-${Date.now()}`;
      const destDir = path.join(DEFAULT_PROJECTS_DIR, repoName);
      const code = await new Promise((resolve) => {
        const c = spawn("git", ["clone", String(args.repoUrl), destDir], { windowsHide: true, stdio: "ignore" });
        c.on("close", resolve);
      });
      if (code === 0) {
        fs.writeFileSync(path.join(destDir, "craft.json"), JSON.stringify({ name: repoName, target: args.repoUrl, status: "Ready", updatedAt: Date.now() }, null, 2));
        send("event", { type: "message", text: "", uiAction: { action: "reload_projects" } });
      }
      return { ok: code === 0, path: destDir };
    }
    const gitArgs = args.action === "status" ? ["status", "-s"] : args.action === "diff" ? ["diff", "--stat"] : ["log", "-n", "10", "--oneline"];
    let out = "";
    const code = await new Promise((resolve) => {
      const c = spawn("git", gitArgs, { cwd: rootDir, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      c.stdout.on("data", (d) => (out += d.toString("utf8")));
      c.stderr.on("data", (d) => (out += d.toString("utf8")));
      c.on("close", resolve);
    });
    return { ok: code === 0, output: out.trim() };
  }
  if (name === "generate_image") {
    const cfg = readImageApiConfig();
    const apiKey = cfg.apiKey || process.env.IECLOUDBASE_API_KEY || process.env.DEEPINFRA_API_KEY || "";
    if (!apiKey) return { ok: false, error: "No ieCloudbase FLUX API key configured in Settings -> AI." };
    const r = await fetch(`${cfg.apiUrl.replace(/\/+$/, "")}/images/generations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model: cfg.model, prompt: String(args.prompt || ""), n: 1, size: "1024x1024", response_format: "b64_json" }),
    });
    const data = await r.json().catch(() => null);
    const item = data?.data?.[0];
    let buf = item?.b64_json ? Buffer.from(item.b64_json, "base64") : null;
    if (!buf && item?.url) {
      const ir = await fetch(item.url);
      if (ir.ok) buf = Buffer.from(await ir.arrayBuffer());
    }
    if (!r.ok || !buf) return { ok: false, error: data?.error?.message || `HTTP ${r.status}` };
    const outDir = path.join(rootDir, "app", "public", "images");
    fs.mkdirSync(outDir, { recursive: true });
    const safeName = path.basename(String(args.filename || `flux-${Date.now()}.png`)).replace(/[^a-zA-Z0-9._-]+/g, "_");
    const absPath = path.join(outDir, safeName);
    fs.writeFileSync(absPath, buf);
    return { ok: true, path: `images/${safeName}`, absPath };
  }
  if (name === "install_skill") {
    const res = await installSkillsFromSource(String(args.repo || ""));
    return { ok: true, installed: res.installed, repoUrl: res.repoUrl };
  }
  if (name === "install_mcp") {
    const q = String(args.preset || "").toLowerCase();
    const spec = Object.entries(MCP_PRESET_MAP).find(([k]) => q.includes(k))?.[1];
    if (!spec) return { ok: false, error: `Unknown MCP preset: ${args.preset}` };
    const out = await runCli(["plugins-add", "--id", spec.id, "--command", spec.command, `--args=${spec.args}`, "--json"]);
    return { ok: out.code === 0, id: spec.id };
  }
  if (name === "open_ui") {
    send("event", { type: "message", text: "", uiAction: { action: args.action, filePath: args.filePath, tab: args.tab } });
    return { ok: true, opened: args.action };
  }
  if (name === "build_app") {
    const buildReq = String(args.request || ctx.question || "").trim();
    const { effectiveBuildWith, frameworkHint } = resolveFrameworkBuild(args.buildWith || ctx.buildWith || "auto", buildReq);
    const { context: skillCtx } = getActiveSkillsContext(buildReq);
    const imgCfg = readImageApiConfig();
    const hasImageApi = Boolean(imgCfg.apiKey || process.env.IECLOUDBASE_API_KEY || process.env.DEEPINFRA_API_KEY);
    const fluxHint = hasImageApi
      ? ` Call POST http://127.0.0.1:${PORT}/api/media/generate-image with JSON {"projectDir":"${rootDir.replace(/\\/g, "\\\\")}","prompt":"...","filename":"hero.png"} to generate real 2D FLUX images (${imgCfg.model}) directly into app/public/images/.`
      : "";
    const localMediaHint = ctx.localAssets
      ? `\n[2D & 3D Assets Enabled]: Use Sculta (sculta_mcp / sculta-3d), Blender, or Three.js for 3D .glb meshes and scenes, saving generated files into app/public/ with relative paths.${fluxHint}`
      : "";
    const enriched = buildReq + frameworkHint + localMediaHint + (skillCtx ? `\n\n${skillCtx}` : "");
    const cliArgs = [
      ...buildGlobalFlags({ mode: ctx.mode, allowRun: ctx.allowRun }),
      "rebuild",
      args.target && String(args.target).trim() ? String(args.target).trim() : "-",
      enriched,
      "--unattended",
      "--project-folder",
      rootDir,
    ];
    if (ctx.backend) cliArgs.push("--backend", String(ctx.backend));
    const craftJsonPath = path.join(rootDir, "craft.json");
    if (fs.existsSync(craftJsonPath)) {
      const m = parseJsonSafe(fs.readFileSync(craftJsonPath, "utf8"));
      if (m && (m.status === "Chat" || m.status === "Workbench")) {
        try { fs.unlinkSync(craftJsonPath); } catch {}
      }
    }
    const alreadyExists = fs.existsSync(rootDir);
    if (effectiveBuildWith && !alreadyExists) cliArgs.push("--build-with", effectiveBuildWith);
    if (ctx.rounds !== undefined && ctx.rounds !== null) cliArgs.push("--rounds", String(ctx.rounds));

    send("note", { text: `🚀 Starting Study → Build → Check → Ready pipeline in ${rootDir}...\n` });
    let cliOut = "";
    const exitCode = await new Promise((resolve) => {
      const child = spawn(CLI_PATH, cliArgs, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: getCliEnv() });
      let lineBuf = "";
      child.stdout.on("data", (chunk) => {
        const s = chunk.toString("utf8");
        cliOut += s;
        lineBuf += s;
        const lines = lineBuf.split(/\r?\n/);
        lineBuf = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          const parsed = parseJsonSafe(trimmed);
          send("event", parsed || { type: "text", text: trimmed });
        }
      });
      child.stderr.on("data", (chunk) => {
        const txt = chunk.toString("utf8").trim();
        if (txt) {
          cliOut += txt + "\n";
          send("note", { text: txt });
        }
      });
      child.on("close", (code) => resolve(code ?? 1));
    });
    return { ok: exitCode === 0, exitCode, output: cliOut.slice(-1500), projectDir: rootDir };
  }
  return { ok: false, error: `Unknown tool: ${name}` };
}

async function runAutonomousAgentLoop({ brain, question, enrichedQuestion, projectDir, send, req, ctx = {} }) {
  const rootDir = projectDir && fs.existsSync(projectDir) ? projectDir : DEFAULT_PROJECTS_DIR;
  let aborted = false;
  req.on("close", () => { aborted = true; });

  const sysPrompt = [
    "You are ieGravity's autonomous AI agent (matching Antigravity and Claude Code).",
    `Active workspace/project directory: ${rootDir}`,
    "You have real tools to run terminal commands, read/write/edit/list/search files, search the web, fetch URLs, run git/GitHub actions, generate FLUX 2D images, install skills/MCP plugins, open Workspace UI panels, and run `build_app` (the full Study -> Build -> Check -> Ready pipeline).",
    "When the user asks to build, create, or make a full website, app, game, or animated video, ALWAYS call `build_app` with a complete `request` (after optionally calling `web_search`, `fetch_url`, or `generate_image` first if helpful). Do NOT manually recreate an entire app with `write_file` when `build_app` succeeds; if you ever write files manually, you MUST also create `package.json`, run `npm install && npm run build`, and verify a built `index.html` exists for preview.",
    "CRITICAL: Do NOT stop mid-task to announce 'Next Steps' or 'I am proceeding with...'. Keep calling tools continuously until ALL work is completely finished, built, and verified. Only send a final message with no tool calls when the entire task is 100% done.",
    "Use tools whenever needed to gather real facts or perform requested actions. Never invent file contents or command outputs. Respond concisely in clean Markdown.",
  ].join("\n");

  const messages = [
    { role: "system", content: sysPrompt },
    { role: "user", content: enrichedQuestion },
  ];

  let nudges = 0;
  for (let step = 0; step < 35; step++) {
    if (aborted) return true;
    const resp = await fetch(`${brain.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${brain.apiKey}` },
      body: JSON.stringify({ model: brain.model, messages, tools: AGENT_TOOLS, tool_choice: "auto" }),
    });
    if (!resp.ok) return false;
    const data = await resp.json().catch(() => null);
    const msg = data?.choices?.[0]?.message;
    if (!msg) return false;

    const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    if (toolCalls.length === 0) {
      const txt = String(msg.content || "");
      const looksUnfinished = /\b(I am proceeding|Next Steps|I will now|continuing with|Next, I will|I'll now)\b/i.test(txt);
      if (looksUnfinished && nudges < 3 && step < 30) {
        nudges++;
        messages.push(msg);
        messages.push({ role: "user", content: "Do not stop to narrate next steps. Execute the remaining steps using your tools now until the project is completely built and verified." });
        continue;
      }
      if (txt) send("event", { type: "message", text: txt });
      return true;
    }

    messages.push(msg);
    for (const tc of toolCalls) {
      if (aborted) return true;
      const fnName = tc.function?.name || "";
      let fnArgs = {};
      try { fnArgs = JSON.parse(tc.function?.arguments || "{}"); } catch {}
      send("note", { text: `🔧 ${fnName}(${JSON.stringify(fnArgs).slice(0, 80)})\n` });
      let result;
      try {
        result = await executeAgentTool(fnName, fnArgs, rootDir, send, ctx);
      } catch (err) {
        result = { ok: false, error: err.message };
      }
      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: JSON.stringify(result),
      });
    }
  }
  return true;
}

function readImageApiConfig() {
  try {
    if (fs.existsSync(IMAGE_API_CONFIG_FILE)) {
      const raw = JSON.parse(fs.readFileSync(IMAGE_API_CONFIG_FILE, "utf8"));
      return {
        apiUrl: String(raw.apiUrl || "https://ai.iecloudbase.com/v1").trim(),
        model: String(raw.model || "black-forest-labs/FLUX-2-pro").trim(),
        apiKey: String(raw.apiKey || "").trim(),
      };
    }
  } catch {}
  return { apiUrl: "https://ai.iecloudbase.com/v1", model: "black-forest-labs/FLUX-2-pro", apiKey: "" };
}

function writeImageApiConfig(cfg) {
  fs.mkdirSync(path.dirname(IMAGE_API_CONFIG_FILE), { recursive: true });
  fs.writeFileSync(IMAGE_API_CONFIG_FILE, JSON.stringify(cfg, null, 2));
}

if (DATA_DIR) {
  fs.mkdirSync(DEFAULT_PROJECTS_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  fs.mkdirSync(SKILLS_DIR, { recursive: true });
  fs.mkdirSync(path.join(DATA_DIR, "npm-global"), { recursive: true });
  fs.mkdirSync(path.join(DATA_DIR, "config"), { recursive: true });
  fs.mkdirSync(path.join(DATA_DIR, "local-share"), { recursive: true });
}

function getCliEnv() {
  if (!DATA_DIR) return { ...process.env, NODE_ENV: "development" };
  const venvBin = path.join(DATA_DIR, "venv", "bin");
  const npmBin = path.join(DATA_DIR, "npm-global", "bin");
  return {
    ...process.env,
    NODE_ENV: "development",
    PATH: `${venvBin}${path.delimiter}${npmBin}${path.delimiter}${process.env.PATH || ""}`,
    HOME: DATA_DIR,
    XDG_CONFIG_HOME: path.join(DATA_DIR, "config"),
    XDG_DATA_HOME: path.join(DATA_DIR, "local-share"),
  };
}

// Antigravity-style Terminals & Background Tasks Registry
const bgTasks = new Map();

function createBgTask({ title, kind = "terminal", command = "", cwd = "", isInteractive = false }) {
  const id = crypto.randomUUID().slice(0, 8);
  const workDir = cwd && fs.existsSync(cwd) ? cwd : DEFAULT_PROJECTS_DIR;
  fs.mkdirSync(workDir, { recursive: true });

  const shell = process.platform === "win32" ? "powershell.exe" : "bash";
  const args = isInteractive
    ? (process.platform === "win32" ? ["-NoLogo", "-NoExit", "-Command", "-"] : ["-i"])
    : (process.platform === "win32" ? ["-NoLogo", "-NoProfile", "-Command", command] : ["-lc", command]);

  const child = spawn(shell, args, {
    cwd: workDir,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, TERM: "xterm-256color" },
  });

  const task = {
    id,
    title: title || (isInteractive ? `Terminal (${path.basename(workDir)})` : command.slice(0, 48)),
    kind,
    command,
    cwd: workDir,
    pid: child.pid,
    status: "running",
    exitCode: null,
    startedAt: new Date().toISOString(),
    buffer: [],
    subscribers: new Set(),
    child,
  };

  const pushLog = (stream, text) => {
    const entry = { stream, text, ts: Date.now() };
    task.buffer.push(entry);
    if (task.buffer.length > 600) task.buffer.shift();
    for (const send of task.subscribers) {
      try { send("output", entry); } catch {}
    }
  };

  if (isInteractive) {
    if (process.platform === "win32") {
      pushLog("system", `Windows PowerShell\nCopyright (C) Microsoft Corporation. All rights reserved.\n\nInstall the latest PowerShell for new features and improvements! https://aka.ms/PSWindows\n\nPS ${workDir}> `);
    } else {
      pushLog("system", `${workDir}$ `);
    }
  } else if (command) {
    pushLog("system", `$ ${command}\n`);
  }

  child.stdout.on("data", (chunk) => pushLog("stdout", chunk.toString("utf8")));
  child.stderr.on("data", (chunk) => pushLog("stderr", chunk.toString("utf8")));
  child.on("error", (err) => {
    task.status = "failed";
    pushLog("stderr", `\n[Process error: ${err.message}]\n`);
  });
  child.on("close", (code) => {
    task.status = code === 0 ? "done" : "exited";
    task.exitCode = code;
    pushLog("system", `\n[Exited with code ${code}]\n`);
    for (const send of task.subscribers) {
      try { send("exit", { code, status: task.status }); } catch {}
    }
  });

  bgTasks.set(id, task);
  return task;
}

function saveTurnSnapshot(rootDir, snapMap) {
  const snapshotId = `${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
  const snapDir = path.join(rootDir, ".iegravity-snapshots");
  fs.mkdirSync(snapDir, { recursive: true });
  const payload = { snapshotId, rootDir, createdAt: new Date().toISOString(), files: Array.from(snapMap.entries()) };
  fs.writeFileSync(path.join(snapDir, `${snapshotId}.json`), JSON.stringify(payload));
  return snapshotId;
}

function readDraftBriefAndPlan(rootDir) {
  if (!rootDir) return null;
  let brief = null;
  let plan = [];
  let briefText = "";
  let planText = "";

  // v0.7.0 format: craft.json (only if it actually contains brief or plan)
  const craftFile = path.join(rootDir, "craft.json");
  if (fs.existsSync(craftFile)) {
    const data = parseJsonSafe(fs.readFileSync(craftFile, "utf8"));
    if (data) {
      if (data.brief) brief = data.brief;
      if (Array.isArray(data.plan) && data.plan.length > 0) plan = data.plan;
    }
  }

  // v0.8.0 format: investigation.cany/investigation/{brief.md, plan.md, state.json} (or investigation.cany/)
  const invCandidates = [
    path.join(rootDir, "investigation.cany", "investigation"),
    path.join(rootDir, "investigation.cany"),
  ];
  for (const invDir of invCandidates) {
    if (!fs.existsSync(invDir)) continue;
    const briefPath = path.join(invDir, "brief.md");
    const planPath = path.join(invDir, "plan.md");
    const statePath = path.join(invDir, "state.json");
    if (!briefText && fs.existsSync(briefPath)) briefText = fs.readFileSync(briefPath, "utf8").trim();
    if (!planText && fs.existsSync(planPath)) planText = fs.readFileSync(planPath, "utf8").trim();
    const stateData = fs.existsSync(statePath) ? parseJsonSafe(fs.readFileSync(statePath, "utf8")) : null;
    if (stateData) {
      if (!brief && stateData.brief) brief = stateData.brief;
      if (plan.length === 0 && Array.isArray(stateData.plan) && stateData.plan.length > 0) plan = stateData.plan;
    }
  }

  // Extract live checklist, plan steps, person-ask, command runs, and file lists from transcript.json
  let checklist = [];
  let planSteps = [];
  let personAsk = null;
  const commandRuns = [];
  const fileLists = [];
  const stripAnsi = (s) => String(s || "").replace(/\x1b\[[0-9;]*m/g, "");
  const transcriptPath = path.join(rootDir, "transcript.json");
  if (fs.existsSync(transcriptPath)) {
    const transcript = parseJsonSafe(fs.readFileSync(transcriptPath, "utf8"));
    if (Array.isArray(transcript?.history)) {
      const toolResults = new Map();
      for (const turn of transcript.history) {
        if (!Array.isArray(turn?.blocks)) continue;
        for (const blk of turn.blocks) {
          if (blk.type === "tool_result" && blk.tool_use_id) {
            toolResults.set(blk.tool_use_id, { isError: Boolean(blk.is_error), content: blk.content });
          }
        }
      }
      for (const turn of transcript.history) {
        if (!Array.isArray(turn?.blocks)) continue;
        for (const blk of turn.blocks) {
          if (blk.type !== "tool_use" || !blk.input) continue;
          const resInfo = blk.id ? toolResults.get(blk.id) : null;
          if (blk.name === "build_command_run") {
            const parsedRes = resInfo?.content ? parseJsonSafe(resInfo.content) : null;
            const r = parsedRes?.result || {};
            const outParts = [stripAnsi(r.stdout || "").trim(), stripAnsi(r.stderr || "").trim()].filter(Boolean);
            commandRuns.push({
              command: blk.input.command || r.command || "",
              ranIn: r.ran_in || "app/",
              exitCode: typeof r.exit_code === "number" ? r.exit_code : null,
              output: outParts.join("\n").slice(0, 2500),
            });
            continue;
          }
          if (blk.name === "build_files_list") {
            const parsedRes = resInfo?.content ? parseJsonSafe(resInfo.content) : null;
            const r = parsedRes?.result || {};
            fileLists.push({
              root: r.root || blk.input.path || "app/",
              entries: Array.isArray(r.entries) ? r.entries.slice(0, 100) : [],
            });
            continue;
          }
          if (resInfo?.isError) continue;
          if (blk.name === "core_brief_write" && !brief) {
            brief = blk.input;
          } else if (blk.name === "core_plan_update" && Array.isArray(blk.input.steps)) {
            planSteps = blk.input.steps;
          } else if (blk.name === "build_checklist" && Array.isArray(blk.input.todos)) {
            checklist = blk.input.todos;
          } else if (blk.name === "core_person_ask") {
            const parsedRes = resInfo?.content ? parseJsonSafe(resInfo.content) : null;
            personAsk = {
              question: blk.input.question || "",
              context: blk.input.context || "",
              choices: Array.isArray(blk.input.choices) ? blk.input.choices : [],
              note: parsedRes?.result?.note || "",
            };
          }
        }
      }
    }
  }

  if (!brief && !briefText && plan.length === 0 && !planText && checklist.length === 0 && planSteps.length === 0 && !personAsk && commandRuns.length === 0 && fileLists.length === 0) {
    return null;
  }
  return {
    brief: brief || (briefText ? { rawText: briefText } : null),
    plan,
    planSteps,
    checklist,
    personAsk,
    commandRuns,
    fileLists,
    briefText,
    planText,
  };
}

function classifyPromptIntent(text, target = "") {
  const raw = String(text || "");
  // Strip attachment/context tags so attached files/URLs/folders never force a rebuild
  const stripped = raw.replace(/\[(?:Attached (?:image|file|context|project folder)|URL):[^\]]*\]/gi, " ").trim();
  const clean = stripped.toLowerCase();
  if (!clean) return { intent: "chat", conversational: true, url: null };

  const urlMatch = stripped.match(/https?:\/\/[^\s"'<>]+/i) || String(target || "").match(/https?:\/\/[^\s"'<>]+/i);
  const foundUrl = urlMatch ? urlMatch[0] : null;
  const buildVerbs = /\b(add|create|build|make|change|update|edit|fix|remove|delete|replace|install|put|set|style|redesign|implement|write|generate|modify|rename|move|revert|apply|clone|recreate)\b/i;

  if (foundUrl && /\b(open|preview|visit|show\s+me|launch|browse|load|view)\b/i.test(clean) && !buildVerbs.test(clean)) {
    return { intent: "preview_url", conversational: true, url: foundUrl };
  }

  const greetingRe = /^(hi|hello|hey|yo|sup|good\s+(morning|afternoon|evening)|thanks|thank\s+you|ok|okay|cool|nice|great)[!?. ]*$/i;
  if (greetingRe.test(clean)) return { intent: "chat", conversational: true, url: foundUrl };

  if (buildVerbs.test(clean)) return { intent: "build", conversational: false, url: foundUrl };

  const questionStart = /^(what|why|how|who|when|where|which|is|are|can|could|would|do|does|did|explain|tell me|describe|summarize|inspect|analyze|analyse|check|read|list|review|audit|compare)\b/i;
  if (questionStart.test(clean) || clean.endsWith("?")) return { intent: "chat", conversational: true, url: foundUrl };

  return { intent: "build", conversational: false, url: foundUrl };
}

function isConversationalIntent(text) {
  return classifyPromptIntent(text).intent !== "build";
}

function serializeBgTask(t) {
  return {
    id: t.id,
    title: t.title,
    kind: t.kind,
    command: t.command,
    cwd: t.cwd,
    pid: t.pid,
    status: t.status,
    exitCode: t.exitCode,
    startedAt: t.startedAt,
  };
}

function captureProjectSnapshot(rootDir) {
  const snap = new Map();
  const skipDirs = new Set(["node_modules", ".git", "target", "dist", "build", ".next", "inbox", ".iegravity-snapshots", "investigation.cany", "capture"]);
  const skipFiles = new Set(["craft.json", "feed.json", "transcript.json", "usage.json", "build-progress.json", "project.toml", "brief.md", "plan.md", "findings.md", "handoff.md", "hypotheses.md", "state.json"]);
  const textExts = new Set([".html", ".htm", ".css", ".js", ".mjs", ".ts", ".tsx", ".jsx", ".json", ".md", ".txt", ".py", ".rs", ".toml", ".yaml", ".yml", ".svg"]);
  function walk(dir) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const d of entries) {
      if (skipDirs.has(d.name)) continue;
      const full = path.join(dir, d.name);
      if (d.isDirectory()) {
        walk(full);
      } else {
        if (skipFiles.has(d.name)) continue;
        const ext = path.extname(d.name).toLowerCase();
        if (!textExts.has(ext)) continue;
        try {
          const st = fs.statSync(full);
          if (st.size <= 256 * 1024) {
            const rel = path.relative(rootDir, full).replace(/\\/g, "/");
            snap.set(rel, fs.readFileSync(full, "utf8"));
          }
        } catch {}
      }
    }
  }
  walk(rootDir);
  return snap;
}

function computeLineDiff(oldText, newText) {
  const a = oldText ? oldText.split(/\r?\n/) : [];
  const b = newText ? newText.split(/\r?\n/) : [];
  // Simple Myers/LCS DP for files up to ~2500 lines
  if (a.length * b.length > 2500000) {
    return {
      added: b.length,
      removed: a.length,
      lines: [
        ...a.slice(0, 60).map((t, i) => ({ type: "del", oldLine: i + 1, newLine: null, text: t })),
        ...b.slice(0, 120).map((t, i) => ({ type: "add", oldLine: null, newLine: i + 1, text: t })),
      ],
    };
  }
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const ops = [];
  let i = 0, j = 0;
  let added = 0, removed = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: "ctx", oldLine: i + 1, newLine: j + 1, text: a[i] });
      i++; j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: "del", oldLine: i + 1, newLine: null, text: a[i] });
      removed++; i++;
    } else {
      ops.push({ type: "add", oldLine: null, newLine: j + 1, text: b[j] });
      added++; j++;
    }
  }
  while (i < n) { ops.push({ type: "del", oldLine: i + 1, newLine: null, text: a[i++] }); removed++; }
  while (j < m) { ops.push({ type: "add", oldLine: null, newLine: j + 1, text: b[j++] }); added++; }

  // Collapse unchanged context blocks > 6 lines with a "... N more lines ..." marker
  const collapsed = [];
  let ctxRun = [];
  const flushCtx = (isStart, isEnd) => {
    if (ctxRun.length === 0) return;
    if (ctxRun.length <= 6) {
      collapsed.push(...ctxRun);
    } else {
      if (!isStart) collapsed.push(...ctxRun.slice(0, 3));
      collapsed.push({ type: "fold", count: ctxRun.length - (isStart ? 3 : 6) });
      if (!isEnd) collapsed.push(...ctxRun.slice(-3));
    }
    ctxRun = [];
  };
  ops.forEach((op, idx) => {
    if (op.type === "ctx") {
      ctxRun.push(op);
    } else {
      flushCtx(collapsed.length === 0 && idx === ctxRun.length, false);
      collapsed.push(op);
    }
  });
  flushCtx(false, true);

  return { added, removed, lines: collapsed };
}

function buildDiffSummary(rootDir, preSnap, postSnap) {
  const allPaths = new Set([...preSnap.keys(), ...postSnap.keys()]);
  const files = [];
  let totalAdded = 0, totalRemoved = 0;
  for (const rel of allPaths) {
    const before = preSnap.get(rel);
    const after = postSnap.get(rel);
    if (before === after) continue;
    const diff = computeLineDiff(before || "", after || "");
    if (diff.added === 0 && diff.removed === 0) continue;
    totalAdded += diff.added;
    totalRemoved += diff.removed;
    files.push({
      relPath: rel,
      path: path.join(rootDir, rel),
      name: path.basename(rel),
      added: diff.added,
      removed: diff.removed,
      lines: diff.lines,
    });
  }
  return { rootDir, files, totalAdded, totalRemoved };
}

const SKILL_ALIASES = {
  ecc: "https://github.com/affaan-m/everything-claude-code.git",
  "everything-claude-code": "https://github.com/affaan-m/everything-claude-code.git",
  hyperframe: "https://github.com/heygen-com/hyperframes.git",
  hyperframes: "https://github.com/heygen-com/hyperframes.git",
  "ui-ux-pro-max": "https://github.com/nextlevelbuilder/ui-ux-pro-max-skill.git",
  impeccable: "https://github.com/pbakaus/impeccable.git",
  "react-bits": "https://github.com/DavidHDev/react-bits.git",
  "design-extract": "https://github.com/Manavarya09/design-extract.git",
  designlang: "https://github.com/Manavarya09/design-extract.git",
  "websites-to-worlds-skills": "https://github.com/hichipli/websites-to-worlds-skills.git",
  "find-skills": "https://github.com/vercel-labs/skills.git",
};

const CORE_ENGINEERING_RULES = `[Core Engineering Rules — Antigravity Standard]
- Write clean, modular, production-grade code: keep functions small and single-purpose, avoid duplicating logic, and handle edge cases and errors explicitly.
- Follow the chosen framework's idiomatic architecture, file structure, and typing conventions; never fall back to toy or placeholder implementations.
- Build polished, responsive, accessible UIs with consistent spacing, typography, contrast, and semantic HTML/ARIA.
- Preserve existing unrelated comments and docstrings; never hardcode secrets or bypass security/access checks.
- Verify your work before finishing: run the project's build/typecheck/lint/tests where applicable and only claim file paths, symbols, or behavior you directly created or verified.

[UI/UX Design & Anti-Slop Rules — Studio Standard]
- NEVER use generic placeholder gray boxes or unverified external image URLs (like random Unsplash links that fail with ORB/404). Use crisp inline SVGs, custom CSS/SVG illustrations, local assets, or data-URI SVGs so every visual loads reliably.
- Avoid generic "AI slop": no cliché purple-to-blue gradients, no repetitive 3-card cookie-cutter layouts, and no cramped padding.
- Establish a clear visual hierarchy: expressive display + clean body font pairing, intentional color palette (primary, surface, muted, accent) with WCAG AA+ contrast, and generous whitespace.
- For React / Next.js projects, prefer Tailwind CSS + clean reusable components (shadcn/ui patterns) + crisp Lucide-style SVG icons and purposeful micro-interactions.`;

const BUILTIN_SKILLS = [
  { id: "core-engineering-rules", source: "built-in", name: "core-engineering-rules", description: "Always-on Antigravity senior software engineering rules for code quality, modular architecture, UI polish, security, and verification.", body: CORE_ENGINEERING_RULES },
  { id: "agy-customizations", source: "built-in", name: "agy-customizations", description: "Comprehensive guide and reference for the Antigravity Customization System: skills, rules, plugins, hooks, and MCP servers.", body: "Guide creation and discovery of skills (SKILL.md), rules, plugins, hooks, and MCP servers following standard frontmatter and workspace/global priority." },
  { id: "antigravity-guide", source: "built-in", name: "antigravity-guide", description: "Guide and live docs workflow for Antigravity features, models, CLI, IDE, extensions, plans, and customizations.", body: "Explain and configure Antigravity / ieGravity features, AI backends, workspaces, plugins, and developer workflows accurately." },
  { id: "automation", source: "built-in", name: "automation", description: "Interactive guide to design, create, verify, and troubleshoot scheduled background automations and recurring tasks.", body: "Design reliable recurring tasks with explicit schedules, idempotent steps, clear failure handling, and verification logs." },
  { id: "conversations", source: "built-in", name: "conversations", description: "Manage local conversations programmatically over HTTP+JSON: create, list, rename, archive, pin, star, tag, and delete.", body: "Use structured HTTP+JSON endpoints for conversation lifecycle management with clean state persistence." },
  { id: "document_deliverables", source: "built-in", name: "document_deliverables", description: "Produces and verifies spreadsheets (.xlsx), documents (.docx), slide decks (.pptx), and PDFs (.pdf).", body: "Generate clean, well-formatted Office and PDF deliverables and verify layout, formulas, and visual alignment before delivery." },
  { id: "generative_ui", source: "built-in", name: "generative_ui", description: "Render rich interactive HTML widgets, diagrams, data visualizations, and interactive walkthroughs.", body: "Build self-contained, responsive, accessible HTML/CSS/JS widgets with crisp typography and clean interactive controls." },
  { id: "mcp-app-development", source: "built-in", name: "mcp-app-development", description: "Build, package, and debug MCP Apps: MCP server tools whose results render as interactive UI in conversation or side pane.", body: "Implement MCP tools with clean JSON schemas, themed interactive views, and reliable error handling." },
  { id: "migrate-agent-settings", source: "built-in", name: "migrate-agent-settings", description: "Migrates MCP servers, skills, slash commands, subagents, and instruction files from other coding agents into a plugin.", body: "Inspect source configs safely, map skills/rules/MCP entries without losing settings, and validate the migrated bundle." },
  { id: "migrate-workflows", source: "built-in", name: "migrate-workflows", description: "Automatically migrate legacy workflows to modern skills across global and workspace configurations.", body: "Scan legacy workflows, generate clean SKILL.md files with YAML frontmatter, and preserve backups." },
  { id: "permissioned-github", source: "built-in", name: "permissioned-github", description: "Guidelines for interacting with GitHub safely and requesting permissions when commands are restricted.", body: "Check git status, remote, and branch before pushing; never force-push or expose tokens." },
  { id: "plugin", source: "built-in", name: "plugin", description: "Manage and create plugins — namespaced bundles of skills, agents, rules, MCP servers, and hooks.", body: "Package related skills, rules, and MCP configurations into a clean, toggleable plugin structure." },
  { id: "run-workflow", source: "built-in", name: "run-workflow", description: "Write and run dynamic workflow scripts orchestrating parallel, pipeline, and staged agent work.", body: "Split large tasks into independent parallel or staged steps and aggregate verified outputs." },
  { id: "swarm", source: "built-in", name: "swarm", description: "Coordinate multiple agents working in parallel on shared tasks with clear ownership and isolated workspaces.", body: "Define clear file ownership, acceptance criteria, and integration checks when coordinating parallel workers." },
  { id: "swarm_monitor", source: "built-in", name: "swarm_monitor", description: "Monitor multi-agent swarm progress, detect stalled workers, and surface actionable status.", body: "Track worker states and report blockers concisely without interrupting active progress." },
  { id: "swarm_pane", source: "built-in", name: "swarm_pane", description: "Manage Swarm UI overview goals, work groups, and progress summaries.", body: "Keep work groups, progress status, and deliverables synchronized in the overview." },
  { id: "theme", source: "built-in", name: "theme", description: "Create, customize, and package UI theme plugins (color palettes, typography, syntax highlighting, and wallpapers).", body: "Design cohesive light/dark CSS variable palettes with accessible contrast ratios (WCAG AA+)." },
  { id: "ui-plugin-navigation", source: "built-in", name: "ui-plugin-navigation", description: "Discover UI plugin panels relevant to the current task and surface quick actions to open them.", body: "Surface relevant workspace panels (Preview, Files, Terminal, Plugins) at the right moment." },
  { id: "tavily-search", source: "global", name: "tavily-search", description: "Web search, fact verification, reading URLs, and gathering current documentation or sources.", body: "Use live web search and URL extraction for up-to-date docs, APIs, and facts beyond training data." },
  { id: "tavily-research", source: "global", name: "tavily-research", description: "In-depth multi-source web research, market/technology analysis, and structured comparisons.", body: "Gather and cross-check multiple authoritative sources with citations before synthesizing conclusions." },
  { id: "tavily-entity", source: "global", name: "tavily-entity", description: "Enrich a company, person, or organization record from authoritative web sources.", body: "Disambiguate entities by domain/location and populate structured fields from primary sources." },
  { id: "tavily-list", source: "global", name: "tavily-list", description: "Build deduplicated structured tables of matches from web search results.", body: "Confirm schema columns, deduplicate entries by canonical domain/ID, and cite sources." },
  { id: "tavily-monitor", source: "global", name: "tavily-monitor", description: "Build recurring web search or page extraction monitors with a saved baseline.", body: "Compare new results against a saved baseline and surface only meaningful changes." },
  { id: "tavily-sdk", source: "global", name: "tavily-sdk", description: "Build production-ready Tavily integrations for web search, extraction, crawling, and research.", body: "Follow Tavily SDK best practices for API key handling, retries, rate limits, and structured outputs." },
  { id: "comfyui-flux-image-gen", source: "built-in", name: "comfyui-flux-image-gen", description: "Generate photorealistic 2D images and textures locally using ComfyUI + FLUX (Comfy-Org/comfy-mcp) instead of paid cloud APIs.", body: "When local ComfyUI (http://127.0.0.1:8188) or comfy-mcp is available, generate photorealistic 2D images with FLUX.1-schnell/dev and save outputs into app/public/images/ or app/assets/ with relative src paths." },
  { id: "local-3d-mesh-gen", source: "built-in", name: "local-3d-mesh-gen", description: "Generate organic 3D .glb/.gltf meshes locally using Hunyuan3D-2, TRELLIS, or TripoSR (trellis_mcp / 3d-agent-mcp).", body: "Use local open-source 3D mesh pipelines (Tencent/Hunyuan3D-2, microsoft/TRELLIS, or VAST-AI-Research/TripoSR) via MCP or CLI to generate textured .glb meshes and load them with Three.js GLTFLoader, Stride, O3DE, or Godot." },
  { id: "blender-3d-mcp", source: "built-in", name: "blender-3d-mcp", description: "Create, texture, and export 3D models and scenes using local Blender (bpy Python scripts or blender-mcp).", body: "Use Blender Python (bpy) scripts or blender-mcp to procedurally model, apply PBR materials, and export optimized .glb/.gltf 3D assets into app/public/models/." },
  { id: "sculta-3d", source: "built-in", name: "sculta-3d", description: "Lightweight pure-Rust/WASM headless 3D CAD & polyhedral modeling engine for AI agents (wrong-nebula/sculta, sculta-mcp).", body: "Use Sculta (`sculta_mcp` tools: `eval`, `inspect`, `tx`, `export`, or `npx -y sculta-3d`) to build parametric 3D models with Sculta-Pipe syntax, verify watertightness, render multi-view PNGs/SVGs with zero GPU, and export .glb/.stl/.step/.obj into app/public/models/." },
  { id: "reelfactory", source: "built-in", name: "reelfactory", description: "Create unlimited programmatic animated reels and videos in code (Remotion / HTML5 Canvas / GSAP) that play smoothly like a video with timeline scrubbing and MP4/WebM export.", body: "Build deterministic frame-by-frame animated reels (9:16 vertical Shorts/Reels/TikTok or 16:9 widescreen) in code. Always provide an interactive preview player in app/index.html (or built Remotion/Vite app) with Play/Pause, timeline scrubber, frame/time counter, aspect ratio switcher, kinetic captions, smooth transitions, and WebM/MP4 export via MediaRecorder or Remotion render." },
  { id: "find-skills", source: "built-in", name: "find-skills", description: "Discover, search, and install open agent skills on demand from GitHub and skills.sh (vercel-labs/skills).", body: "When the user asks to find or add a capability/skill, search the skills.sh / GitHub ecosystem using `npx skills find <query>` and install with `npx skills add <owner/repo>` or ieGravity's Settings -> Plugins (+ Install Skill)." },
  { id: "ui-ux-pro-max", source: "https://github.com/nextlevelbuilder/ui-ux-pro-max-skill", name: "ui-ux-pro-max", description: "UI/UX Pro Max design intelligence: curated styles, color palettes, font pairings, WCAG contrast, and responsive component rules.", body: "Apply curated UI styles, harmonious color palettes, expressive font pairings, WCAG AA+ contrast, and responsive layout grids." },
  { id: "impeccable", source: "https://github.com/pbakaus/impeccable", name: "impeccable", description: "Impeccable design skill: eliminates AI slop, enforces strong visual hierarchy, editorial spacing, and polished UI craft.", body: "Audit and polish UI against AI slop: avoid generic purple gradients, repetitive card grids, and cramped spacing." },
  { id: "react-bits", source: "https://github.com/DavidHDev/react-bits", name: "react-bits", description: "React Bits animated interactive React/Next.js components: micro-interactions, text animations, shaders, and cards.", body: "Build rich animated React/Next.js components with smooth micro-interactions, kinetic text, and interactive cards." },
  { id: "design-extract", source: "https://github.com/Manavarya09/design-extract", name: "design-extract", description: "Designlang / design-extract: extract W3C design tokens, Tailwind configs, typography, and CSS variables from live URLs.", body: "Extract and apply structured design tokens (colors, typography, spacing, Tailwind theme) from target websites." },
  { id: "websites-to-worlds-skills", source: "https://github.com/hichipli/websites-to-worlds-skills", name: "websites-to-worlds-skills", description: "3D World Building skill: build interactive Three.js / WebGL 3D scenes, lighting, camera controls, and spatial worlds.", body: "Build interactive Three.js / WebGL 3D worlds with procedural geometry, lighting, materials, and smooth camera controls." },
];

let builtinSkillsSeeded = false;
function ensureSkillsDir() {
  fs.mkdirSync(SKILLS_DIR, { recursive: true });
  if (builtinSkillsSeeded) return;
  builtinSkillsSeeded = true;
  try {
    const stateMap = fs.existsSync(SKILLS_STATE_FILE)
      ? (parseJsonSafe(fs.readFileSync(SKILLS_STATE_FILE, "utf8")) || {})
      : {};
    let stateDirty = false;
    for (const sk of BUILTIN_SKILLS) {
      const dir = path.join(SKILLS_DIR, sk.id);
      const mdPath = path.join(dir, "SKILL.md");
      if (!fs.existsSync(mdPath)) {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(mdPath, `---\nname: ${sk.name}\ndescription: ${sk.description}\n---\n\n# ${sk.name}\n\n${sk.body}\n`, "utf8");
      }
      if (!stateMap[sk.id]) {
        stateMap[sk.id] = { enabled: true, source: sk.source };
        stateDirty = true;
      }
    }
    if (stateDirty) {
      fs.writeFileSync(SKILLS_STATE_FILE, JSON.stringify(stateMap, null, 2));
    }
  } catch {}
}

function readSkillsState() {
  ensureSkillsDir();
  if (!fs.existsSync(SKILLS_STATE_FILE)) return {};
  return parseJsonSafe(fs.readFileSync(SKILLS_STATE_FILE, "utf8")) || {};
}

function writeSkillsState(st) {
  ensureSkillsDir();
  fs.writeFileSync(SKILLS_STATE_FILE, JSON.stringify(st, null, 2));
}

function parseSkillFrontmatter(mdText, fallbackName) {
  const m = mdText.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  let name = fallbackName;
  let description = "";
  if (m) {
    const fm = m[1];
    const nMatch = fm.match(/^name:\s*(.+)$/m);
    const dMatch = fm.match(/^description:\s*(.+)$/m);
    if (nMatch) name = nMatch[1].trim().replace(/^['"]|['"]$/g, "");
    if (dMatch) description = dMatch[1].trim().replace(/^['"]|['"]$/g, "");
  }
  return { name, description };
}

function listInstalledSkills() {
  ensureSkillsDir();
  const stateMap = readSkillsState();
  const entries = fs.readdirSync(SKILLS_DIR, { withFileTypes: true }).filter((d) => d.isDirectory());
  return entries.map((d) => {
    const skillMd = path.join(SKILLS_DIR, d.name, "SKILL.md");
    const content = fs.existsSync(skillMd) ? fs.readFileSync(skillMd, "utf8") : "";
    const meta = parseSkillFrontmatter(content, d.name);
    const st = stateMap[d.name] || { enabled: true };
    return {
      id: d.name,
      name: meta.name || d.name,
      description: meta.description || "Installed agent skill",
      enabled: st.enabled !== false,
      source: st.source || "local",
      path: path.join(SKILLS_DIR, d.name),
    };
  });
}

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "your", "you", "are", "was",
  "please", "make", "build", "create", "want", "need", "help", "can", "how", "what",
  "use", "using", "app", "web", "application", "simple", "new", "into", "about",
]);

function getActiveSkillsContext(userPrompt = "") {
  const skills = listInstalledSkills().filter((s) => s.enabled);
  if (skills.length === 0) return { context: "", picked: [] };

  const rawPrompt = String(userPrompt || "").toLowerCase();
  const hasExplicitMention = /[@/][a-z0-9_-]{2,}/.test(rawPrompt);
  if (isConversationalIntent(userPrompt) && !hasExplicitMention) {
    return { context: "", picked: [] };
  }
  const tokens = rawPrompt
    .split(/[^a-z0-9_-]+/)
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));

  const NICHE_SKILL_GUARDS = {
    "remotion-to-hyperframes": /\b(remotion|hyperframes|video|lottie|manim|after effects|blender)\b/i,
    "ui-to-vue": /\b(vue|vant|element plus|ant design vue)\b/i,
    "investor-materials": /\b(pitch deck|investor|fundraising|one-pager|financial model|accelerator)\b/i,
  };
  const DESIGN_BOOST_IDS = new Set(["ui-ux-pro-max", "impeccable", "react-bits", "design-extract", "websites-to-worlds-skills", "theme-factory"]);
  const isUiPrompt = /\b(website|landing|page|ui|ux|design|store|shop|dashboard|portfolio|app|react|next|tailwind|frontend|3d)\b/i.test(rawPrompt);

  const scored = [];
  for (const s of skills) {
    const idLow = s.id.toLowerCase();
    const guardRe = NICHE_SKILL_GUARDS[idLow];
    if (guardRe && !guardRe.test(rawPrompt)) continue;
    const nameLow = s.name.toLowerCase();
    const descLow = (s.description || "").toLowerCase();
    let score = 0;

    if (rawPrompt.includes(`@${idLow}`) || rawPrompt.includes(`/${idLow}`)) {
      score += 100;
    }
    if (isUiPrompt && DESIGN_BOOST_IDS.has(idLow)) {
      score += 12;
    }
    for (const tok of tokens) {
      const idWords = idLow.split(/[-_]+/);
      if (idWords.includes(tok) || nameLow === tok) score += 10;
      else if (idLow.includes(tok) || nameLow.includes(tok)) score += 5;
      if (descLow.includes(tok)) score += 3;
    }
    if (score > 0) scored.push({ skill: s, score });
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 4);
  const rulesEnabled = skills.some((s) => s.id === "core-engineering-rules");
  const rulesBlock = rulesEnabled ? `${CORE_ENGINEERING_RULES}\n\n` : "";
  if (top.length === 0) return { context: rulesBlock, picked: [] };

  const blocks = [];
  const picked = [];
  let totalChars = 0;
  for (const { skill } of top) {
    const mdPath = path.join(skill.path, "SKILL.md");
    if (!fs.existsSync(mdPath)) continue;
    const raw = fs.readFileSync(mdPath, "utf8").slice(0, 3000);
    if (totalChars + raw.length > 12000) break;
    blocks.push(`### Skill: ${skill.name}\n${raw}`);
    picked.push(skill.id);
    totalChars += raw.length;
  }

  const context = blocks.length
    ? `${rulesBlock}[Active ieGravity Agent Skills — follow these instructions]\n${blocks.join("\n\n")}\n\n[User Request]\n`
    : rulesBlock;
  return { context, picked };
}

function findSkillDirs(rootDir, maxDepth = 4, depth = 0) {
  const found = [];
  if (depth > maxDepth) return found;
  const skillFile = path.join(rootDir, "SKILL.md");
  if (fs.existsSync(skillFile)) found.push(rootDir);
  let ents = [];
  try { ents = fs.readdirSync(rootDir, { withFileTypes: true }); } catch { return found; }
  for (const ent of ents) {
    if (!ent.isDirectory() || ent.name === ".git" || ent.name === "node_modules") continue;
    found.push(...findSkillDirs(path.join(rootDir, ent.name), maxDepth, depth + 1));
  }
  return found;
}

function resolveRepoUrl(input) {
  const trimmed = String(input || "").trim();
  const lower = trimmed.toLowerCase();
  if (SKILL_ALIASES[lower]) return SKILL_ALIASES[lower];
  if (/^https?:\/\//i.test(trimmed)) return trimmed.endsWith(".git") ? trimmed : `${trimmed}.git`;
  if (/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(trimmed)) return `https://github.com/${trimmed}.git`;
  return null;
}

async function installSkillsFromSource(sourceInput) {
  const key = String(sourceInput || "").trim().toLowerCase();
  const builtin = BUILTIN_SKILLS.find((s) => s.id.toLowerCase() === key);
  const repoUrl = resolveRepoUrl(sourceInput);
  if (!repoUrl && builtin) {
    ensureSkillsDir();
    const st = readSkillsState();
    st[builtin.id] = { ...(st[builtin.id] || {}), enabled: true, source: builtin.source || "built-in" };
    writeSkillsState(st);
    return { repoUrl: builtin.source || "built-in", installed: [builtin.id] };
  }
  if (!repoUrl) throw new Error(`Unrecognized skill or repository: "${sourceInput}". Use "ecc", "hyperframes", or "owner/repo".`);

  ensureSkillsDir();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "iegravity-skill-"));
  try {
    await new Promise((resolve, reject) => {
      const child = spawn("git", ["clone", "--depth", "1", repoUrl, tmpDir], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      let err = "";
      child.stderr.on("data", (d) => (err += d.toString("utf8")));
      child.on("error", reject);
      child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(err || `git clone failed (${code})`))));
    });

    const skillDirs = findSkillDirs(tmpDir, 4);
    const stateMap = readSkillsState();
    const installed = [];

    if (skillDirs.length === 0) {
      // Fallback: if repo has README.md (like a harness/plugin repo without root SKILL.md), create a summary SKILL.md
      const repoName = path.basename(repoUrl, ".git").replace(/[^a-zA-Z0-9._-]/g, "-");
      const destDir = path.join(SKILLS_DIR, repoName);
      fs.mkdirSync(destDir, { recursive: true });
      const readme = fs.existsSync(path.join(tmpDir, "README.md")) ? fs.readFileSync(path.join(tmpDir, "README.md"), "utf8").slice(0, 6000) : "";
      fs.writeFileSync(path.join(destDir, "SKILL.md"), `---\nname: ${repoName}\ndescription: Installed from ${repoUrl}\n---\n\n${readme}`);
      stateMap[repoName] = { enabled: true, source: repoUrl, installedAt: new Date().toISOString() };
      installed.push(repoName);
    } else {
      for (const dir of skillDirs) {
        const md = fs.readFileSync(path.join(dir, "SKILL.md"), "utf8");
        const fallback = path.basename(dir) === path.basename(tmpDir) ? path.basename(repoUrl, ".git") : path.basename(dir);
        const meta = parseSkillFrontmatter(md, fallback);
        const safeId = meta.name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-|-$/g, "") || fallback;
        const destDir = path.join(SKILLS_DIR, safeId);
        fs.cpSync(dir, destDir, { recursive: true, force: true });
        stateMap[safeId] = { enabled: true, source: repoUrl, installedAt: new Date().toISOString() };
        installed.push(safeId);
      }
    }

    writeSkillsState(stateMap);
    return { repoUrl, installed };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

const TOOL_REGISTRY = {
  graphify: {
    id: "graphify",
    kind: "pip",
    pkg: "graphifyy",
    cmd: "graphify",
    defaultArgs: [],
    description: "Builds a compact local codebase knowledge graph (graphify-out/GRAPH_REPORT.md) to reduce AI exploration tokens.",
    skillBody: "# Graphify\nRun `graphify` in the project folder to generate `graphify-out/GRAPH_REPORT.md` and `graph.json`, then read `GRAPH_REPORT.md` first before opening many source files.",
  },
  graphifyy: { alias: "graphify" },
  spannercg: {
    id: "spannercg",
    kind: "npm",
    pkg: "@google-cloud/spannercg",
    cmd: "spannercg",
    defaultArgs: ["--help"],
    description: "Google Cloud Spanner Code Graph CLI & MCP for compiler-accurate cross-file code intelligence and reduced token usage.",
    skillBody: "# SpannerCG\nUse `spannercg` (`@google-cloud/spannercg`) to index and query codebase symbols, call paths, and cross-file dependencies via MCP or CLI.",
  },
};

function parseToolInstallIntent(text) {
  const m = String(text || "").trim().match(/^(?:\/plugin\s+install|\/skill\s+install|install\s+tool|install\s+skill|install\s+plugin|install)\s+([^\s]+)\s*$/i);
  if (!m) return null;
  const raw = m[1].trim();
  const low = raw.toLowerCase();
  if (TOOL_REGISTRY[low]) {
    const entry = TOOL_REGISTRY[low];
    return entry.alias ? TOOL_REGISTRY[entry.alias] : entry;
  }
  if (/^pip:/i.test(raw)) {
    const pkg = raw.slice(4).trim();
    return { id: pkg.replace(/[^a-z0-9_-]/gi, "-").toLowerCase(), kind: "pip", pkg, cmd: pkg, defaultArgs: ["--help"], description: `Python CLI tool (${pkg})`, skillBody: `# ${pkg}\nInstalled Python CLI tool \`${pkg}\`. Run \`${pkg}\` in the project folder when needed.` };
  }
  if (/^npm:/i.test(raw)) {
    const pkg = raw.slice(4).trim();
    const shortId = pkg.split("/").pop().replace(/[^a-z0-9_-]/gi, "-").toLowerCase();
    return { id: shortId, kind: "npm", pkg, cmd: shortId, defaultArgs: ["--help"], description: `Node CLI tool (${pkg})`, skillBody: `# ${pkg}\nInstalled Node CLI tool \`${pkg}\`. Run \`${shortId}\` in the project folder when needed.` };
  }
  return null;
}

function parseRunToolIntent(text) {
  const clean = String(text || "").trim();
  const m = clean.match(/^(?:run\s+|\/)(graphify|spannercg)(?:\s+(.*))?$/i);
  if (!m) return null;
  const id = m[1].toLowerCase();
  const entry = TOOL_REGISTRY[id];
  if (!entry) return null;
  const extraArgs = m[2] ? m[2].trim().split(/\s+/).filter(Boolean) : entry.defaultArgs;
  return { tool: entry, args: extraArgs };
}

async function installCliToolWithSkill(spec, logFn) {
  let cmd = "";
  let args = [];
  if (spec.kind === "pip") {
    if (process.platform === "win32") {
      cmd = "python";
      args = ["-m", "pip", "install", "--upgrade", spec.pkg];
    } else {
      const venvDir = DATA_DIR ? path.join(DATA_DIR, "venv") : path.join(os.homedir(), ".iegravity", "venv");
      cmd = "bash";
      args = ["-lc", `([ -x "${venvDir}/bin/pip" ] || python3 -m venv "${venvDir}") && "${venvDir}/bin/pip" install --upgrade ${spec.pkg}`];
    }
  } else if (spec.kind === "npm") {
    if (process.platform === "win32") {
      cmd = "npm.cmd";
      args = ["install", "-g", spec.pkg];
    } else {
      const npmPrefix = DATA_DIR ? path.join(DATA_DIR, "npm-global") : path.join(os.homedir(), ".iegravity", "npm-global");
      fs.mkdirSync(npmPrefix, { recursive: true });
      cmd = "npm";
      args = ["install", "--prefix", npmPrefix, "-g", spec.pkg];
    }
  }

  const exitCode = await new Promise((resolve) => {
    const c = spawn(cmd, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: getCliEnv() });
    c.stdout.on("data", (d) => logFn(d.toString("utf8")));
    c.stderr.on("data", (d) => logFn(d.toString("utf8")));
    c.on("close", (code) => resolve(code));
  });

  if (exitCode !== 0) throw new Error(`${spec.kind} install exited with code ${exitCode}`);

  // Register a matching SKILL.md in SKILLS_DIR so it shows in Plugins & is active for AI
  ensureSkillsDir();
  const destDir = path.join(SKILLS_DIR, spec.id);
  fs.mkdirSync(destDir, { recursive: true });
  const md = `---\nname: ${spec.id}\ndescription: ${spec.description}\n---\n\n${spec.skillBody}\n`;
  fs.writeFileSync(path.join(destDir, "SKILL.md"), md, "utf8");
  const st = readSkillsState();
  st[spec.id] = { enabled: true, source: `${spec.kind}:${spec.pkg}`, installedAt: new Date().toISOString() };
  writeSkillsState(st);
  return spec;
}

async function runInstalledCliTool(tool, args, projectDir, logFn) {
  const cwd = projectDir && fs.existsSync(projectDir) ? projectDir : DEFAULT_PROJECTS_DIR;
  return new Promise((resolve) => {
    const shell = process.platform === "win32";
    const c = spawn(tool.cmd, args, { cwd, windowsHide: true, shell, stdio: ["ignore", "pipe", "pipe"], env: getCliEnv() });
    c.stdout.on("data", (d) => logFn(d.toString("utf8")));
    c.stderr.on("data", (d) => logFn(d.toString("utf8")));
    c.on("error", (err) => { logFn(`Error: ${err.message}\n(If not installed yet, type: install ${tool.id})\n`); resolve(1); });
    c.on("close", (code) => resolve(code));
  });
}

function parseInstallIntent(text) {
  const m = String(text || "").trim().match(/^(?:\/plugin\s+install|\/skill\s+install|install\s+skill|install\s+plugin|install)\s+([^\s]+)\s*$/i);
  if (!m) return null;
  const target = m[1].trim();
  if (resolveRepoUrl(target)) return target;
  return null;
}

function parseGitPushIntent(text) {
  const m = String(text || "").trim().match(/(?:commit\s+(?:and\s+)?push|push)(?:\s+this|\s+project|\s+code|\s+all|\s+updates)?\s+to\s+(?:this\s+github\s+repo\s+|github\s+|repo\s+)?["']?(https:\/\/github\.com\/[^\s"']+)["']?/i);
  return m ? m[1].trim() : null;
}

function parseGitCloneIntent(text) {
  const m = String(text || "").trim().match(/^(?:git\s+)?clone\s+["']?(https:\/\/github\.com\/[^\s"']+)["']?/i);
  return m ? m[1].trim() : null;
}

function parseGitInfoIntent(text) {
  const clean = String(text || "").trim().toLowerCase();
  if (/^(?:show\s+)?git\s+status\b/.test(clean)) return "status";
  if (/^(?:show\s+)?git\s+diff\b/.test(clean)) return "diff";
  if (/^(?:show\s+)?(?:git\s+log|recent\s+commits)\b/.test(clean)) return "log";
  return null;
}

function parseTaskControlIntent(text) {
  const clean = String(text || "").trim();
  if (/^(?:list|show)\s+(?:running\s+)?(?:background\s+)?tasks?\b/i.test(clean)) return { action: "list" };
  const stopM = clean.match(/^(?:stop|kill|cancel)\s+task\s+([a-zA-Z0-9_-]+)/i);
  if (stopM) return { action: "kill", id: stopM[1] };
  return null;
}

function parseShellCommandIntent(text) {
  const raw = String(text || "").trim();
  const m = raw.match(/^(?:run\s+(?:in\s+terminal|command|cmd|shell)|execute(?:\s+command)?|terminal)\s*[:\-]?\s+(.+)$/i);
  if (m) {
    let cmd = m[1].trim();
    const bg = /\s+in\s+(?:the\s+)?background\s*$/i.test(cmd);
    if (bg) cmd = cmd.replace(/\s+in\s+(?:the\s+)?background\s*$/i, "").trim();
    return { command: cmd, background: bg };
  }
  const runM = raw.match(/^run\s+((?:npm|npx|node|python|python3|pip|cargo|git|dir|ls|pwd|echo|pytest|uv|uvx)\b.+)$/i);
  if (runM) {
    let cmd = runM[1].trim();
    const bg = /\s+in\s+(?:the\s+)?background\s*$/i.test(cmd);
    if (bg) cmd = cmd.replace(/\s+in\s+(?:the\s+)?background\s*$/i, "").trim();
    return { command: cmd, background: bg };
  }
  if (/^start\s+(?:dev\s+)?server(?:\s+in\s+background)?$/i.test(raw)) {
    return { command: "npm run dev", background: true };
  }
  return null;
}

function parseWebSearchIntent(text) {
  const m = String(text || "").trim().match(/^(?:search\s+(?:the\s+)?web(?:\s+for)?|web\s+search(?:\s+for)?|google|look\s+up)\s*[:\-]?\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

function parseFetchUrlIntent(text) {
  const raw = String(text || "").trim();
  const urlM = raw.match(/https?:\/\/[^\s"'<>]+/i);
  if (!urlM) return null;
  const clean = raw.toLowerCase();
  if (/\b(build|create|make|clone|recreate|copy|push)\b/i.test(clean)) return null;
  if (/^(?:fetch|read|inspect|summarize|check|scrape|get|what\s+is\s+on|search\s+(?:this\s+)?(?:website|page|site|url))\b/i.test(clean)) {
    return urlM[0];
  }
  return null;
}

const MCP_PRESET_MAP = {
  sculta: { id: "sculta_mcp", command: "npx", args: "-y --package=sculta-3d sculta-mcp" },
  blender: { id: "blender_mcp", command: "uvx", args: "blender-mcp" },
  trellis: { id: "trellis_3d_mcp", command: "uvx", args: "trellis-mcp" },
  hunyuan: { id: "trellis_3d_mcp", command: "uvx", args: "trellis-mcp" },
  triposr: { id: "triposr_3d_mcp", command: "uvx", args: "3d-agent-mcp" },
  "react bits": { id: "react_bits_mcp", command: "npx", args: "-y @react-bits/mcp" },
  reactbits: { id: "react_bits_mcp", command: "npx", args: "-y @react-bits/mcp" },
  designlang: { id: "designlang_mcp", command: "npx", args: "-y design-extract mcp" },
};

function parseMcpInstallIntent(text) {
  const m = String(text || "").trim().match(/^(?:install|add)\s+(?:mcp|plugin)\s+(.+)$/i);
  if (!m) return null;
  const q = m[1].trim().toLowerCase();
  for (const [k, spec] of Object.entries(MCP_PRESET_MAP)) {
    if (q.includes(k)) return spec;
  }
  return null;
}

function parseImageGenIntent(text) {
  const m = String(text || "").trim().match(/^(?:generate|create|make|draw)\s+(?:an?\s+)?(?:2d\s+)?(?:image|picture|photo|illustration)(?:\s+of)?\s*[:\-]?\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

function parseFileActionIntent(text) {
  const raw = String(text || "").trim();
  if (/^(?:list|show)\s+(?:project\s+)?files\b/i.test(raw)) return { action: "list" };
  const gm = raw.match(/^(?:search|grep|find)\s+(?:for\s+)?["']?([^"'\n]+?)["']?\s+in\s+(?:the\s+)?files\b/i);
  if (gm) return { action: "grep", query: gm[1].trim() };
  return null;
}

function parseUiActionIntent(text) {
  const raw = String(text || "").trim();
  const clean = raw.toLowerCase();
  if (/^open\s+(?:the\s+)?terminal\b/.test(clean)) return { action: "open_terminal" };
  if (/^open\s+(?:the\s+)?workspace\b/.test(clean)) return { action: "open_workspace" };
  if (/^(?:open\s+(?:the\s+)?review|show\s+(?:the\s+)?diff)\b/.test(clean)) return { action: "open_review" };
  if (/^open\s+(?:the\s+)?workbench\b/.test(clean)) return { action: "open_workbench" };
  if (/^open\s+(?:the\s+)?(?:project\s+)?folder\b/.test(clean)) return { action: "open_folder" };
  if (/^(?:open\s+preview|preview\s+(?:this\s+)?app)\b/.test(clean)) return { action: "open_preview" };
  if (/^open\s+(?:the\s+)?plugins?\b/.test(clean)) return { action: "open_settings", tab: "plugins" };
  if (/^open\s+(?:the\s+)?ai\s+settings\b/.test(clean)) return { action: "open_settings", tab: "ai" };
  if (/^open\s+(?:the\s+)?settings\b/.test(clean)) return { action: "open_settings", tab: "general" };
  if (/^(?:undo\s+(?:the\s+)?last\s+change|revert\s+to\s+previous\s+snapshot)\b/.test(clean)) return { action: "undo_last" };
  const fm = raw.match(/^open\s+file\s+([^\s]+)$/i);
  if (fm) return { action: "open_file", filePath: fm[1].trim() };
  return null;
}

async function runGitPushToRepo(projectDir, repoUrl, logFn) {
  const dir = projectDir && fs.existsSync(projectDir) ? projectDir : DEFAULT_PROJECTS_DIR;
  const giPath = path.join(dir, ".gitignore");
  if (!fs.existsSync(giPath)) {
    fs.writeFileSync(giPath, "**/node_modules/\ntarget/\ndist/\n.iegravity-snapshots/\n*.log\n", "utf8");
  }
  const runGit = (args) => new Promise((resolve) => {
    const c = spawn("git", args, { cwd: dir, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    c.stdout.on("data", (d) => { const s = d.toString("utf8"); out += s; logFn(s); });
    c.stderr.on("data", (d) => { const s = d.toString("utf8"); out += s; logFn(s); });
    c.on("close", (code) => resolve({ code, out }));
  });
  if (!fs.existsSync(path.join(dir, ".git"))) {
    await runGit(["init", "-b", "main"]);
  }
  const rem = await runGit(["remote", "get-url", "origin"]);
  if (rem.code === 0) await runGit(["remote", "set-url", "origin", repoUrl]);
  else await runGit(["remote", "add", "origin", repoUrl]);
  await runGit(["add", "-A"]);
  await runGit(["commit", "-m", "Update via ieGravity"]);
  const pushRes = await runGit(["push", "-u", "origin", "main"]);
  return pushRes.code === 0;
}

const CLI_CANDIDATES = [
  process.env.CLI_PATH,
  process.env.CRAFT_ANYTHING_CLI,
  "/usr/local/bin/craft-anything-cli",
  path.join(__dirname, "..", "craft-anything-main", "target", "release", process.platform === "win32" ? "craft-anything-cli.exe" : "craft-anything-cli"),
  path.join(__dirname, "..", "craft-anything-main", "target", "debug", process.platform === "win32" ? "craft-anything-cli.exe" : "craft-anything-cli"),
  "c:\\Users\\hp\\Downloads\\craft-anything-portable\\craft-anything-0.7.0-windows-x64-portable\\craft-anything-cli.exe",
  process.platform === "win32" ? "craft-anything-cli.exe" : "craft-anything-cli",
].filter(Boolean);

function findHeadlessBrowser() {
  const candidates = process.platform === "win32"
    ? [
        path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Microsoft\\Edge\\Application\\msedge.exe"),
        path.join(process.env.ProgramFiles || "C:\\Program Files", "Microsoft\\Edge\\Application\\msedge.exe"),
        path.join(process.env.ProgramFiles || "C:\\Program Files", "Google\\Chrome\\Application\\chrome.exe"),
        path.join(process.env.LocalAppData || "", "Google\\Chrome\\Application\\chrome.exe"),
      ]
    : ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

async function verifyWebBuildInBrowser(projectDir, logFn) {
  const browserExe = findHeadlessBrowser();
  if (!browserExe) return { skipped: true, reason: "No headless browser found" };
  const serveRoots = [
    path.join(projectDir, "app", "dist"),
    path.join(projectDir, "app", "build"),
    path.join(projectDir, "app", "out"),
    path.join(projectDir, "app", "public"),
    path.join(projectDir, "app"),
  ];
  const serveRoot = serveRoots.find((d) => fs.existsSync(path.join(d, "index.html")));
  if (!serveRoot) return { skipped: true, reason: "No index.html to verify" };

  // Start ephemeral static server for the built site
  const srv = http.createServer((req, res) => {
    const reqPath = (req.url || "/").split("?")[0];
    if (reqPath === "/favicon.ico") { res.writeHead(204); res.end(); return; }
    const rel = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
    const target = path.normalize(path.join(serveRoot, rel));
    if (!target.startsWith(path.normalize(serveRoot)) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
      res.writeHead(404); res.end("Not found"); return;
    }
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    fs.createReadStream(target).pipe(res);
  });

  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  const targetUrl = `http://127.0.0.1:${port}/index.html`;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "iegravity-cdp-"));
  const debugPort = 19222 + Math.floor(Math.random() * 10000);

  const browserProc = spawn(browserExe, [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    "about:blank",
  ], { windowsHide: true, stdio: "ignore" });

  try {
    let wsUrl = null;
    for (let i = 0; i < 25; i++) {
      await new Promise((r) => setTimeout(r, 200));
      try {
        const listRes = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
        const pages = await listRes.json();
        const page = pages.find((p) => p.type === "page" && p.webSocketDebuggerUrl);
        if (page) { wsUrl = page.webSocketDebuggerUrl; break; }
      } catch {}
    }
    if (!wsUrl) return { skipped: true, reason: "CDP connection timeout" };

    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });

    let msgId = 1;
    const pending = new Map();
    const consoleErrors = [];
    const failedRequests = [];
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === "Runtime.exceptionThrown") {
        const desc = msg.params?.exceptionDetails?.exception?.description || msg.params?.exceptionDetails?.text || "Runtime error";
        consoleErrors.push(desc.split("\n")[0]);
      } else if (msg.method === "Log.entryAdded" && msg.params?.entry?.level === "error") {
        consoleErrors.push(msg.params.entry.text || "Console error");
      } else if (msg.method === "Network.loadingFailed") {
        failedRequests.push(msg.params?.errorText || "Network error");
      }
    });
    const cdp = (method, params = {}) => new Promise((resolve, reject) => {
      const id = msgId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

    await cdp("Page.enable");
    await cdp("Runtime.enable");
    await cdp("Log.enable");
    await cdp("Network.enable");
    await cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await cdp("Page.navigate", { url: targetUrl });
    await new Promise((r) => setTimeout(r, 1500));

    const evalRes = await cdp("Runtime.evaluate", {
      returnByValue: true,
      expression: `(() => {
        const imgs = Array.from(document.querySelectorAll('img'));
        const brokenImgs = imgs.filter(i => !i.complete || i.naturalWidth === 0).map(i => i.getAttribute('src') || i.alt || 'img');
        const textLen = (document.body?.innerText || '').trim().length;
        const overflowX = document.documentElement.scrollWidth > document.documentElement.clientWidth + 2;
        return { title: document.title, textLen, imgCount: imgs.length, brokenImgs, overflowX };
      })()`,
    });
    ws.close();
    const dom = evalRes?.result?.value || {};
    const issues = [];
    if ((dom.textLen || 0) < 3) issues.push("Page body text is empty (blank render)");
    if (Array.isArray(dom.brokenImgs) && dom.brokenImgs.length > 0) issues.push(`${dom.brokenImgs.length} broken image(s): ${dom.brokenImgs.slice(0, 3).join(", ")}`);
    if (dom.overflowX) issues.push("Horizontal layout overflow detected at 1280px");
    if (consoleErrors.length > 0) issues.push(`${consoleErrors.length} console/runtime error(s): ${consoleErrors[0]}`);
    if (failedRequests.length > 0) issues.push(`${failedRequests.length} failed network request(s)`);

    if (issues.length === 0) {
      logFn(`\n[Check] Browser visual check passed (${dom.imgCount || 0} images, 0 console errors, no horizontal overflow).\n`);
    } else {
      logFn(`\n[Check] Browser visual check warning: ${issues.join(" | ")}\n`);
    }
    return { ok: issues.length === 0, issues, dom, consoleErrors, failedRequests };
  } catch (err) {
    return { skipped: true, reason: err.message };
  } finally {
    try { browserProc.kill(); } catch {}
    try { srv.close(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

function findCli() {
  for (const candidate of CLI_CANDIDATES) {
    if (candidate.includes(path.sep) || candidate.includes("/")) {
      if (fs.existsSync(candidate)) return candidate;
    } else {
      return candidate;
    }
  }
  return null;
}

const CLI_PATH = findCli();
const activeJobs = new Map();

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readBody(req, maxBytes = 50 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readJson(req) {
  const buf = await readBody(req);
  if (!buf.length) return {};
  return JSON.parse(buf.toString("utf8"));
}

function runCli(args, { stdinText = null, timeoutMs = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!CLI_PATH) {
      reject(new Error("craft-anything-cli executable not found"));
      return;
    }
    const child = spawn(CLI_PATH, args, {
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
      env: getCliEnv(),
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("CLI command timed out"));
    }, timeoutMs);

    child.stdout.on("data", (d) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d) => (stderr += d.toString("utf8")));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });

    if (stdinText !== null) child.stdin.write(stdinText);
    child.stdin.end();
  });
}

function parseJsonSafe(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function startSse(res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders?.();
  const hb = setInterval(() => {
    try { res.write(": keepalive\n\n"); } catch {}
  }, 10000);
  res.on("close", () => clearInterval(hb));
  res.on("finish", () => clearInterval(hb));
  return (event, data) => {
    try {
      const payload = JSON.stringify(data).replace(/Craft Anything/gi, "ieGravity");
      res.write(`event: ${event}\ndata: ${payload}\n\n`);
    } catch {}
  };
}

function buildGlobalFlags(opts = {}) {
  const flags = [];
  if (opts.project) flags.push("--project", String(opts.project));
  if (opts.allowRun) flags.push("--allow-run");
  if (opts.mode === "deep") flags.push("--deep");
  else if (opts.mode === "clean-room") flags.push("--clean-room");
  return flags;
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

async function handleApi(req, res, url) {
  const pathname = url.pathname;

  if (req.method === "GET" && pathname === "/api/health") {
    let version = null;
    if (CLI_PATH) {
      try {
        const out = await runCli(["--version"], { timeoutMs: 5000 });
        version = out.stdout.trim();
      } catch {}
    }
    return sendJson(res, 200, {
      ok: Boolean(CLI_PATH),
      cliPath: CLI_PATH,
      version,
      projectsDir: DEFAULT_PROJECTS_DIR,
      platform: process.platform,
      headless: process.platform !== "win32",
      dbConfigured: Boolean(process.env.DATABASE_URL),
    });
  }

  // Settings (real config.toml via settings-show / settings-set)
  if (req.method === "GET" && pathname === "/api/settings") {
    const out = await runCli(["settings-show", "--json"]);
    return sendJson(res, 200, { ok: out.code === 0, data: parseJsonSafe(out.stdout)?.result || null });
  }

  if (req.method === "POST" && pathname === "/api/settings") {
    const body = await readJson(req);
    const { key, value } = body;
    if (!key) return sendJson(res, 400, { error: "Setting key is required" });
    const valStr = typeof value === "string" ? value : JSON.stringify(value);
    const out = await runCli(["settings-set", "--key", String(key), "--value", valStr, "--json"]);
    return sendJson(res, out.code === 0 ? 200 : 400, {
      ok: out.code === 0,
      data: parseJsonSafe(out.stdout),
      stderr: out.stderr,
    });
  }

  // Engines (real engines-list / engines-install + Stride & O3DE)
  if (req.method === "GET" && pathname === "/api/engines") {
    const out = await runCli(["engines-list", "--json"]);
    const info = parseJsonSafe(out.stdout)?.result || null;
    if (info && Array.isArray(info.game_engines)) {
      const hasCmd = (cmd) => {
        try {
          const r = spawn(process.platform === "win32" ? "where" : "which", [cmd], { windowsHide: true, env: getCliEnv() });
          return new Promise((res) => r.on("close", (c) => res(c === 0)));
        } catch { return Promise.resolve(false); }
      };
      const enginesBase = DATA_DIR ? path.join(DATA_DIR, "engines") : path.join(os.homedir(), ".iegravity", "engines");
      const [strideCmd, o3deCmd] = await Promise.all([hasCmd("stride"), hasCmd("o3de")]);
      const strideReady = strideCmd || fs.existsSync(path.join(enginesBase, "stride"));
      const o3deReady = o3deCmd || fs.existsSync(path.join(enginesBase, "o3de"));
      info.game_engines = info.game_engines.filter((e) => !/unity|unreal/i.test(String(e.id || "") + " " + String(e.name || "")));
      info.game_engines.push(
        { id: "stride", name: "Stride", ready: strideReady, needs: "Open-source MIT C# 2D/3D engine (no account needed)." },
        { id: "o3de", name: "O3DE", ready: o3deReady, needs: "Open-source Apache-2.0 AAA 3D engine (no account needed)." }
      );
    }
    if (info && Array.isArray(info.engines)) {
      const enginesBase = DATA_DIR ? path.join(DATA_DIR, "engines") : path.join(os.homedir(), ".iegravity", "engines");
      const rizinLocal = path.join(enginesBase, "rizin", process.platform === "win32" ? "rizin.exe" : "rizin");
      for (const eng of info.engines) {
        if (!eng.found && eng.id === "rizin") {
          if (fs.existsSync("/usr/local/bin/rizin")) eng.found = "/usr/local/bin/rizin";
          else if (fs.existsSync(rizinLocal)) eng.found = rizinLocal;
        }
        if (!eng.found && eng.id === "rtl_433" && fs.existsSync("/usr/bin/rtl_433")) {
          eng.found = "/usr/bin/rtl_433";
        }
      }
    }
    return sendJson(res, 200, { ok: out.code === 0, data: info });
  }

  if (req.method === "POST" && pathname === "/api/engines/install") {
    const body = await readJson(req);
    const engine = String(body.engine || "").trim();
    if (!engine) return sendJson(res, 400, { error: "Engine id is required" });

    const send = startSse(res);
    const jobId = crypto.randomUUID();
    let cmd = CLI_PATH;
    let args = ["engines-install", "--engine", engine, "--json"];
    const pipPackages = { frida: "frida-tools", mitmproxy: "mitmproxy", unblob: "unblob", binwalk: "binwalk" };

    if (engine === "rust") {
      if (process.platform === "win32") {
        cmd = "winget";
        args = ["install", "--id", "Rustlang.Rustup", "-e", "--accept-source-agreements", "--accept-package-agreements"];
      } else {
        cmd = "bash";
        args = ["-lc", "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y"];
      }
    } else if (engine === "rizin") {
      const enginesBase = DATA_DIR ? path.join(DATA_DIR, "engines") : path.join(os.homedir(), ".iegravity", "engines");
      const rizinDir = path.join(enginesBase, "rizin");
      fs.mkdirSync(rizinDir, { recursive: true });
      if (process.platform === "win32") {
        cmd = "powershell";
        args = ["-NoProfile", "-Command", `$rel = Invoke-RestMethod 'https://api.github.com/repos/rizinorg/rizin/releases/latest'; $asset = $rel.assets | Where-Object { $_.name -match 'x86_64.*\\.zip$' } | Select-Object -First 1; if (-not $asset) { Write-Error 'No Windows x86_64 zip found'; exit 1 }; $zip = '${rizinDir.replace(/'/g, "''")}\\rizin.zip'; Invoke-WebRequest $asset.browser_download_url -OutFile $zip; Expand-Archive -Path $zip -DestinationPath '${rizinDir.replace(/'/g, "''")}' -Force; Remove-Item $zip -Force; Write-Output 'Installed Rizin to ${rizinDir.replace(/'/g, "''")}'`];
      } else {
        cmd = "bash";
        args = ["-lc", `set -e; URL=$(curl -fsSL https://api.github.com/repos/rizinorg/rizin/releases/latest | grep -o 'https://[^"]*static-x86_64\\.tar\\.xz' | head -n1); echo "Downloading $URL..."; curl -fsSL -o /tmp/rizin.tar.xz "$URL"; rm -rf /tmp/rizin_extract; mkdir -p /tmp/rizin_extract; tar -xf /tmp/rizin.tar.xz -C /tmp/rizin_extract; RZ_BIN=$(find /tmp/rizin_extract -type f -name rizin | head -n1); test -n "$RZ_BIN"; cp "$RZ_BIN" "${rizinDir}/rizin"; chmod +x "${rizinDir}/rizin"; cp "$RZ_BIN" /usr/local/bin/rizin 2>/dev/null || true; chmod +x /usr/local/bin/rizin 2>/dev/null || true; rm -rf /tmp/rizin.tar.xz /tmp/rizin_extract; echo "Installed Rizin to ${rizinDir}/rizin"`];
      }
    } else if (engine === "rtl_433") {
      if (process.platform === "win32") {
        cmd = "powershell";
        args = ["-NoProfile", "-Command", "Write-Output 'Install rtl_433 on Windows from https://github.com/merbanan/rtl_433/releases and set its path in Settings -> Engines.'"];
      } else {
        cmd = "bash";
        args = ["-lc", "apt-get update && apt-get install -y --no-install-recommends rtl-433"];
      }
    } else if (engine === "stride") {
      const enginesBase = DATA_DIR ? path.join(DATA_DIR, "engines") : path.join(os.homedir(), ".iegravity", "engines");
      const strideDir = path.join(enginesBase, "stride");
      fs.mkdirSync(enginesBase, { recursive: true });
      if (process.platform === "win32") {
        cmd = "winget";
        args = ["install", "--id", "Stride.Stride", "-e", "--accept-source-agreements", "--accept-package-agreements"];
      } else {
        cmd = "bash";
        args = ["-lc", `if command -v dotnet >/dev/null 2>&1; then dotnet tool install -g Stride.Launcher; fi; [ -d "${strideDir}" ] || git clone --depth 1 https://github.com/stride3d/stride.git "${strideDir}"`];
      }
    } else if (engine === "o3de") {
      const enginesBase = DATA_DIR ? path.join(DATA_DIR, "engines") : path.join(os.homedir(), ".iegravity", "engines");
      const o3deDir = path.join(enginesBase, "o3de");
      fs.mkdirSync(enginesBase, { recursive: true });
      if (process.platform === "win32") {
        cmd = "winget";
        args = ["install", "--id", "Open3DFoundation.O3DE", "-e", "--accept-source-agreements", "--accept-package-agreements"];
      } else {
        cmd = "bash";
        args = ["-lc", `[ -d "${o3deDir}" ] || git clone --depth 1 https://github.com/o3de/o3de.git "${o3deDir}"`];
      }
    } else if (pipPackages[engine]) {
      if (process.platform === "win32") {
        cmd = "python";
        args = ["-m", "pip", "install", "--upgrade", pipPackages[engine]];
      } else {
        const venvDir = DATA_DIR ? path.join(DATA_DIR, "venv") : path.join(os.homedir(), ".iegravity", "venv");
        cmd = "bash";
        args = ["-lc", `([ -x "${venvDir}/bin/pip" ] || python3 -m venv "${venvDir}") && "${venvDir}/bin/pip" install --upgrade ${pipPackages[engine]}`];
      }
    } else if (process.platform !== "win32" && ["tshark", "gdb", "objdump", "lldb"].includes(engine)) {
      const aptMap = { tshark: "tshark", gdb: "gdb", objdump: "binutils", lldb: "lldb" };
      cmd = "bash";
      args = ["-lc", `DEBIAN_FRONTEND=noninteractive apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ${aptMap[engine]}`];
    }

    const child = spawn(cmd, args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: getCliEnv(),
    });
    activeJobs.set(jobId, child);
    send("started", { jobId, engine });

    child.stdout.on("data", (d) => send("log", { stream: "stdout", text: d.toString("utf8") }));
    child.stderr.on("data", (d) => send("log", { stream: "stderr", text: d.toString("utf8") }));
    child.on("close", (code) => {
      activeJobs.delete(jobId);
      send("done", { code, jobId });
      res.end();
    });
    return;
  }

  // Skills (Antigravity / Claude Code compatible SKILL.md manager)
  if (req.method === "GET" && pathname === "/api/skills") {
    return sendJson(res, 200, { ok: true, skills: listInstalledSkills() });
  }

  if (req.method === "POST" && pathname === "/api/skills/install") {
    const body = await readJson(req);
    if (!body.source) return sendJson(res, 400, { error: "source is required" });
    try {
      const result = await installSkillsFromSource(body.source);
      return sendJson(res, 200, { ok: true, ...result });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (req.method === "POST" && pathname === "/api/skills/toggle") {
    const body = await readJson(req);
    const st = readSkillsState();
    st[body.name] = { ...(st[body.name] || {}), enabled: Boolean(body.enabled) };
    writeSkillsState(st);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "POST" && pathname === "/api/skills/remove") {
    const body = await readJson(req);
    const targetDir = path.join(SKILLS_DIR, path.basename(String(body.name || "")));
    if (fs.existsSync(targetDir)) fs.rmSync(targetDir, { recursive: true, force: true });
    const st = readSkillsState();
    delete st[body.name];
    writeSkillsState(st);
    return sendJson(res, 200, { ok: true });
  }

  // Plugins (real plugins-list / plugins-add / plugins-test / plugins-remove)
  if (req.method === "GET" && pathname === "/api/local-media/status") {
    const checkCmd = (cmd) => new Promise((resolve) => {
      const r = spawn(process.platform === "win32" ? "where" : "which", [cmd], { windowsHide: true, env: getCliEnv() });
      r.on("close", (c) => resolve(c === 0));
    });
    const blenderInstalled = await checkCmd("blender");
    const imgCfg = readImageApiConfig();
    const imageApiConfigured = Boolean(imgCfg.apiKey || process.env.IECLOUDBASE_API_KEY || process.env.DEEPINFRA_API_KEY);
    return sendJson(res, 200, {
      ok: true,
      blender: blenderInstalled,
      imageApiConfigured,
      imageModel: imgCfg.model,
    });
  }

  if (req.method === "GET" && pathname === "/api/media/config") {
    const cfg = readImageApiConfig();
    const envKey = process.env.IECLOUDBASE_API_KEY || process.env.DEEPINFRA_API_KEY || "";
    const effectiveKey = cfg.apiKey || envKey;
    return sendJson(res, 200, {
      ok: true,
      apiUrl: cfg.apiUrl,
      model: cfg.model,
      hasKey: Boolean(effectiveKey),
      maskedKey: effectiveKey ? `••••${effectiveKey.slice(-4)}` : "",
      fromEnv: !cfg.apiKey && Boolean(envKey),
    });
  }

  if (req.method === "POST" && pathname === "/api/media/config") {
    const body = await readJson(req);
    const prev = readImageApiConfig();
    const apiUrl = String(body.apiUrl || prev.apiUrl || "https://ai.iecloudbase.com/v1").trim().replace(/\/+$/, "");
    const model = String(body.model || prev.model || "black-forest-labs/FLUX-2-pro").trim();
    const apiKey = body.clearKey ? "" : (body.apiKey !== undefined && String(body.apiKey).trim() ? String(body.apiKey).trim() : prev.apiKey);
    const next = { apiUrl, model, apiKey };
    writeImageApiConfig(next);

    let testResult = null;
    if (body.test) {
      const effectiveKey = apiKey || process.env.IECLOUDBASE_API_KEY || process.env.DEEPINFRA_API_KEY || "";
      if (!effectiveKey) {
        testResult = { ok: false, error: "No API key provided." };
      } else {
        try {
          const ac = new AbortController();
          const t = setTimeout(() => ac.abort(), 5000);
          const r = await fetch(`${apiUrl}/models`, {
            headers: { Authorization: `Bearer ${effectiveKey}` },
            signal: ac.signal,
          });
          clearTimeout(t);
          testResult = r.ok ? { ok: true, status: r.status } : { ok: false, status: r.status, error: `HTTP ${r.status}` };
        } catch (err) {
          testResult = { ok: false, error: err?.message || "Connection failed" };
        }
      }
    }
    return sendJson(res, 200, {
      ok: true,
      apiUrl: next.apiUrl,
      model: next.model,
      hasKey: Boolean(next.apiKey || process.env.IECLOUDBASE_API_KEY || process.env.DEEPINFRA_API_KEY),
      testResult,
    });
  }

  if (req.method === "POST" && pathname === "/api/media/generate-image") {
    const body = await readJson(req);
    const cfg = readImageApiConfig();
    const apiUrl = String(body.apiUrl || cfg.apiUrl || "https://ai.iecloudbase.com/v1").trim().replace(/\/+$/, "");
    const model = String(body.model || cfg.model || "black-forest-labs/FLUX-2-pro").trim();
    const apiKey = String(body.apiKey || cfg.apiKey || process.env.IECLOUDBASE_API_KEY || process.env.DEEPINFRA_API_KEY || "").trim();
    const prompt = String(body.prompt || "").trim();
    if (!prompt) return sendJson(res, 400, { ok: false, error: "Missing prompt" });
    if (!apiKey) return sendJson(res, 400, { ok: false, error: "No ieCloudbase / FLUX API key configured. Add it in Settings -> AI." });

    try {
      const r = await fetch(`${apiUrl}/images/generations`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          prompt,
          n: 1,
          size: String(body.size || "1024x1024"),
          response_format: "b64_json",
        }),
      });
      const data = await r.json().catch(() => null);
      if (!r.ok) {
        const msg = data?.error?.message || data?.detail || `HTTP ${r.status}`;
        return sendJson(res, 502, { ok: false, error: `Image API error: ${msg}` });
      }
      const item = data?.data?.[0];
      let buf = null;
      if (item?.b64_json) {
        buf = Buffer.from(item.b64_json, "base64");
      } else if (item?.url) {
        const imgRes = await fetch(item.url);
        if (!imgRes.ok) return sendJson(res, 502, { ok: false, error: `Failed to download generated image (${imgRes.status})` });
        buf = Buffer.from(await imgRes.arrayBuffer());
      } else {
        return sendJson(res, 502, { ok: false, error: "Image API returned no image data" });
      }

      const rawName = String(body.filename || `flux-${Date.now()}.png`).trim();
      const baseName = path.basename(rawName).replace(/[^a-zA-Z0-9._-]+/g, "_") || `flux-${Date.now()}.png`;
      const safeName = /\.(png|jpe?g|webp)$/i.test(baseName) ? baseName : `${baseName}.png`;
      const outDir = body.projectDir
        ? path.join(path.resolve(String(body.projectDir)), "app", "public", "images")
        : path.join(UPLOAD_DIR, "generated-images");
      fs.mkdirSync(outDir, { recursive: true });
      const absPath = path.join(outDir, safeName);
      fs.writeFileSync(absPath, buf);
      return sendJson(res, 200, { ok: true, path: `images/${safeName}`, absPath, model });
    } catch (err) {
      return sendJson(res, 502, { ok: false, error: err?.message || "Image generation failed" });
    }
  }

  if (req.method === "GET" && pathname === "/api/plugins") {
    const out = await runCli(["plugins-list", "--json"]);
    return sendJson(res, 200, { ok: out.code === 0, data: parseJsonSafe(out.stdout)?.result || null });
  }

  if (req.method === "POST" && pathname === "/api/plugins") {
    const body = await readJson(req);
    const { action = "add", id, command, args = "" } = body;
    const safeId = String(id || "").trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
    if (action === "remove") {
      const out = await runCli(["plugins-remove", "--id", String(id), "--json"]);
      return sendJson(res, out.code === 0 ? 200 : 400, { ok: out.code === 0, data: parseJsonSafe(out.stdout), stderr: out.stderr });
    }
    const cmdName = action === "test" ? "plugins-test" : "plugins-add";
    const cliArgs = [cmdName, "--id", safeId || String(id), "--command", String(command), "--json"];
    if (args && String(args).trim()) {
      cliArgs.push(`--args=${String(args).trim()}`);
    }
    const out = await runCli(cliArgs, { timeoutMs: 30000 });
    return sendJson(res, out.code === 0 ? 200 : 400, { ok: out.code === 0, data: parseJsonSafe(out.stdout), stderr: out.stderr });
  }

  // Projects list (scans projects_dir + project_folders)
  if (req.method === "GET" && pathname === "/api/projects") {
    const settingsOut = await runCli(["settings-show", "--json"]).catch(() => ({ stdout: "{}" }));
    const settings = parseJsonSafe(settingsOut.stdout)?.result?.settings || {};
    const defaultDir = settings.projects_dir || DEFAULT_PROJECTS_DIR;
    const dirs = [defaultDir, ...(settings.project_folders || [])].filter(Boolean);
    const projects = [];
    const seen = new Set();

    for (const root of dirs) {
      if (!fs.existsSync(root)) continue;
      let entries = [];
      try {
        entries = fs.readdirSync(root, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const full = path.join(root, ent.name);
        if (seen.has(full)) continue;
        seen.add(full);
        const craftJsonPath = path.join(full, "craft.json");
        const chatJsonPath = path.join(full, ".iegravity-chat.json");
        let meta = {};
        if (fs.existsSync(craftJsonPath)) {
          meta = parseJsonSafe(fs.readFileSync(craftJsonPath, "utf8")) || {};
        }
        let chatMeta = {};
        if (fs.existsSync(chatJsonPath)) {
          chatMeta = parseJsonSafe(fs.readFileSync(chatJsonPath, "utf8")) || {};
        }
        let mtimeMs = 0;
        try { mtimeMs = fs.statSync(full).mtimeMs; } catch {}
        projects.push({
          name: ent.name,
          path: full,
          target: meta.target || chatMeta.target || null,
          request: meta.request || null,
          status: meta.status || (chatMeta.sessionKind ? "Chat" : null),
          sessionKind: meta.sessionKind || chatMeta.sessionKind || null,
          hasCraftJson: fs.existsSync(craftJsonPath),
          hasChatHistory: fs.existsSync(chatJsonPath),
          updatedAt: meta.updatedAt || chatMeta.updatedAt || mtimeMs,
        });
      }
    }
    projects.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return sendJson(res, 200, { projectsDir: defaultDir, projects });
  }

  if (req.method === "POST" && pathname === "/api/projects/ensure-chat") {
    const body = await readJson(req);
    const { title = "New Chat", sessionKind = "chat", target = null, projectFolder = null } = body;
    const settingsOut = await runCli(["settings-show", "--json"]).catch(() => ({ stdout: "{}" }));
    const settings = parseJsonSafe(settingsOut.stdout)?.result?.settings || {};
    const defaultDir = settings.projects_dir || DEFAULT_PROJECTS_DIR;
    fs.mkdirSync(defaultDir, { recursive: true });

    let dirPath = projectFolder && fs.existsSync(projectFolder) ? String(projectFolder) : "";
    let name = dirPath ? path.basename(dirPath) : "";
    if (!dirPath) {
      const slugBase = String(title || "chat")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 32) || "chat";
      let candidate = path.join(defaultDir, slugBase);
      if (fs.existsSync(candidate)) {
        candidate = path.join(defaultDir, `${slugBase}-${Date.now().toString(36).slice(-4)}`);
      }
      fs.mkdirSync(candidate, { recursive: true });
      dirPath = candidate;
      name = path.basename(candidate);
    }

    const chatJsonPath = path.join(dirPath, ".iegravity-chat.json");
    const existingChat = fs.existsSync(chatJsonPath) ? (parseJsonSafe(fs.readFileSync(chatJsonPath, "utf8")) || {}) : {};
    const nextChat = {
      ...existingChat,
      name: existingChat.name || name,
      sessionKind: existingChat.sessionKind || sessionKind,
      target: existingChat.target || target || null,
      updatedAt: existingChat.updatedAt || Date.now(),
    };
    fs.writeFileSync(chatJsonPath, JSON.stringify(nextChat, null, 2));
    return sendJson(res, 200, { ok: true, name, path: dirPath, sessionKind: nextChat.sessionKind, target: nextChat.target });
  }

  if (req.method === "POST" && pathname === "/api/projects/save-chat") {
    const body = await readJson(req);
    const { path: projPath, sessionKind = "chat", target = null, html = "", textFeed = "" } = body;
    if (!projPath || !fs.existsSync(projPath)) return sendJson(res, 400, { ok: false, error: "Project path not found" });
    const chatJsonPath = path.join(projPath, ".iegravity-chat.json");
    const payload = { sessionKind, target, html, textFeed, updatedAt: Date.now() };
    fs.writeFileSync(chatJsonPath, JSON.stringify(payload, null, 2));
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" && pathname === "/api/projects/load-chat") {
    const projPath = url.searchParams.get("path");
    if (!projPath || !fs.existsSync(projPath)) return sendJson(res, 404, { ok: false });
    const chatJsonPath = path.join(projPath, ".iegravity-chat.json");
    if (!fs.existsSync(chatJsonPath)) return sendJson(res, 200, { ok: false, data: null });
    const data = parseJsonSafe(fs.readFileSync(chatJsonPath, "utf8"));
    return sendJson(res, 200, { ok: Boolean(data), data });
  }

  if (req.method === "POST" && pathname === "/api/projects/delete") {
    const body = await readJson(req);
    const targetPath = body.path;
    if (!targetPath || !fs.existsSync(targetPath)) {
      return sendJson(res, 404, { error: "Project folder not found" });
    }
    fs.rmSync(targetPath, { recursive: true, force: true });
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "POST" && pathname === "/api/projects/open-folder") {
    const body = await readJson(req);
    const targetPath = body.path;
    if (!targetPath || !fs.existsSync(targetPath)) {
      return sendJson(res, 404, { error: "Folder not found" });
    }
    if (process.platform === "win32") {
      spawn("explorer.exe", [targetPath], { detached: true, stdio: "ignore" }).unref();
      return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 200, { ok: true, headless: true, path: targetPath });
  }

  if (req.method === "POST" && pathname === "/api/projects/rename") {
    const body = await readJson(req);
    const { path: oldPath, newName } = body;
    if (!oldPath || !newName || !fs.existsSync(oldPath)) {
      return sendJson(res, 400, { error: "Invalid path or new name" });
    }
    const safeName = path.basename(String(newName)).replace(/[<>:"/\\|?*]/g, "_");
    const newPath = path.join(path.dirname(oldPath), safeName);
    if (fs.existsSync(newPath)) {
      return sendJson(res, 400, { error: "A project with that name already exists" });
    }
    fs.renameSync(oldPath, newPath);
    return sendJson(res, 200, { ok: true, path: newPath, name: safeName });
  }

  if (req.method === "POST" && pathname === "/api/projects/duplicate") {
    const body = await readJson(req);
    const { path: srcPath, newName } = body;
    if (!srcPath || !fs.existsSync(srcPath)) {
      return sendJson(res, 400, { error: "Source project folder not found" });
    }
    const parentDir = path.dirname(srcPath);
    const baseName = path.basename(String(newName || `${path.basename(srcPath)}-copy`)).replace(/[<>:"/\\|?*]/g, "_");
    let targetName = baseName;
    let targetPath = path.join(parentDir, targetName);
    let idx = 2;
    while (fs.existsSync(targetPath)) {
      targetName = `${baseName}-${idx++}`;
      targetPath = path.join(parentDir, targetName);
    }
    fs.cpSync(srcPath, targetPath, { recursive: true });
    return sendJson(res, 200, { ok: true, path: targetPath, name: targetName });
  }

  if (req.method === "POST" && pathname === "/api/projects/revert") {
    const body = await readJson(req);
    const { projectDir, snapshotId } = body;
    if (!projectDir || !snapshotId) return sendJson(res, 400, { error: "projectDir and snapshotId are required" });
    const snapFile = path.join(projectDir, ".iegravity-snapshots", `${path.basename(String(snapshotId))}.json`);
    if (!fs.existsSync(snapFile)) return sendJson(res, 404, { error: "Snapshot not found for this turn" });
    const snapData = parseJsonSafe(fs.readFileSync(snapFile, "utf8"));
    if (!snapData || !Array.isArray(snapData.files)) return sendJson(res, 500, { error: "Corrupted snapshot" });

    const targetSet = new Map(snapData.files);
    const preserveTop = new Set(["craft.json", "feed.json", "transcript.json", "usage.json", "build-activity.log", ".iegravity-snapshots", "investigation.cany", "inbox", "capture"]);
    let restored = 0;

    // Walk projectDir and remove any files (including binary/dist/build assets) not present in targetSet
    function pruneExtraFiles(dir) {
      let entries = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const d of entries) {
        const full = path.join(dir, d.name);
        const rel = path.relative(projectDir, full).replace(/\\/g, "/");
        const topSeg = rel.split("/")[0];
        if (preserveTop.has(topSeg) || d.name === "node_modules" || d.name === ".git") continue;
        if (d.isDirectory()) {
          pruneExtraFiles(full);
          try {
            if (fs.readdirSync(full).length === 0) fs.rmdirSync(full);
          } catch {}
        } else if (!targetSet.has(rel)) {
          try { fs.unlinkSync(full); } catch {}
        }
      }
    }
    pruneExtraFiles(projectDir);

    // Restore all files from snapshot
    for (const [rel, content] of targetSet.entries()) {
      const abs = path.join(projectDir, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content, "utf8");
      restored++;
    }
    return sendJson(res, 200, { ok: true, restored });
  }

  if (req.method === "GET" && pathname === "/api/agent/status") {
    const brain = await resolveActiveAgentBrain();
    return sendJson(res, 200, {
      ok: true,
      agentLoopActive: Boolean(brain),
      brain: brain ? { name: brain.name, model: brain.model, baseUrl: brain.baseUrl } : null,
      tools: AGENT_TOOLS.map((t) => t.function.name),
    });
  }

  if (req.method === "POST" && pathname === "/api/intent") {
    const body = await readJson(req);
    const text = String(body.text || "");
    const target = String(body.target || "");
    const uiAct = parseUiActionIntent(text);
    if (uiAct) {
      return sendJson(res, 200, { ok: true, intent: "ui_action", ...uiAct, conversational: true, url: null });
    }
    const resIntent = classifyPromptIntent(text, target);
    if (resIntent.intent === "preview_url") {
      return sendJson(res, 200, { ok: true, intent: "preview_url", url: resIntent.url, conversational: true });
    }
    // When the Autonomous Agentic Loop is active, route ALL Auto prompts through /api/chat (which has build_app + all tools)
    const agentBrain = await resolveActiveAgentBrain();
    if (agentBrain) {
      return sendJson(res, 200, { ok: true, intent: "chat", conversational: true, agentLoop: true, url: resIntent.url || null });
    }
    if (
      parseGitPushIntent(text) || parseGitCloneIntent(text) || parseGitInfoIntent(text) ||
      parseTaskControlIntent(text) || parseShellCommandIntent(text) || parseWebSearchIntent(text) ||
      parseFetchUrlIntent(text) || parseMcpInstallIntent(text) || parseImageGenIntent(text) ||
      parseFileActionIntent(text) || parseInstallIntent(text) || parseToolInstallIntent(text) || parseRunToolIntent(text)
    ) {
      return sendJson(res, 200, { ok: true, intent: "chat", conversational: true, url: null });
    }
    return sendJson(res, 200, { ok: true, intent: resIntent.intent, url: resIntent.url, conversational: resIntent.conversational });
  }

  // Native Windows Folder & File pickers (with headless/Linux fallback)
  if (req.method === "POST" && pathname === "/api/pick-folder") {
    if (process.platform !== "win32") {
      return sendJson(res, 200, { ok: false, headless: true, defaultDir: DEFAULT_PROJECTS_DIR });
    }
    const body = await readJson(req).catch(() => ({}));
    const initialDir = body.initialDir && fs.existsSync(body.initialDir) ? body.initialDir : "";
    const title = String(body.title || "Pick your project's folder");
    const psScript = path.join(__dirname, "pick-folder.ps1");

    const picked = await new Promise((resolve, reject) => {
      const psArgs = ["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-File", psScript, "-Title", title];
      if (initialDir) psArgs.push("-InitialDir", initialDir);
      const child = spawn("powershell", psArgs, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      let err = "";
      child.stdout.on("data", (d) => (out += d.toString("utf8")));
      child.stderr.on("data", (d) => (err += d.toString("utf8")));
      child.on("error", reject);
      child.on("close", () => resolve({ path: out.trim() || null, err: err.trim() || null }));
    });
    return sendJson(res, 200, { ok: Boolean(picked.path), path: picked.path, error: picked.err });
  }

  if (req.method === "POST" && pathname === "/api/pick-file") {
    if (process.platform !== "win32") {
      return sendJson(res, 200, { ok: false, headless: true });
    }
    const body = await readJson(req).catch(() => ({}));
    const initialDir = body.initialDir && fs.existsSync(body.initialDir) ? body.initialDir : "";
    const title = String(body.title || "Open a file").replace(/'/g, "''");
    const script = [
      "Add-Type -AssemblyName System.Windows.Forms",
      "$owner = New-Object System.Windows.Forms.Form",
      "$owner.TopMost = $true",
      "$d = New-Object System.Windows.Forms.OpenFileDialog",
      `$d.Title = '${title}'`,
      initialDir ? `$d.InitialDirectory = '${initialDir.replace(/'/g, "''")}'` : "",
      "$res = $d.ShowDialog($owner)",
      "$owner.Dispose()",
      "if ($res -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.FileName }",
    ].filter(Boolean).join("; ");

    const picked = await new Promise((resolve, reject) => {
      const child = spawn("powershell", ["-NoProfile", "-STA", "-Command", script], {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      let out = "";
      child.stdout.on("data", (d) => (out += d.toString("utf8")));
      child.on("error", reject);
      child.on("close", () => resolve(out.trim() || null));
    });
    return sendJson(res, 200, { ok: Boolean(picked), path: picked });
  }

  // AI Backends
  if (req.method === "GET" && pathname === "/api/ai/models") {
    const name = url.searchParams.get("name");
    if (!name) return sendJson(res, 400, { error: "name is required" });
    const out = await runCli(["ai", "model", name, "--json"], { timeoutMs: 20000 });
    return sendJson(res, 200, { ok: out.code === 0, data: parseJsonSafe(out.stdout), stderr: out.stderr });
  }

  if (req.method === "POST" && pathname === "/api/ai/models") {
    const body = await readJson(req);
    const { name, model } = body;
    if (!name || !model) return sendJson(res, 400, { error: "name and model are required" });
    const out = await runCli(["ai", "model", String(name), String(model)], { timeoutMs: 15000 });
    return sendJson(res, out.code === 0 ? 200 : 400, { ok: out.code === 0, stdout: out.stdout, stderr: out.stderr });
  }

  if (req.method === "GET" && pathname === "/api/ai/backends") {
    const [listRes, detectRes] = await Promise.all([
      runCli(["ai", "list", "--json"]),
      runCli(["ai", "detect", "--json"]),
    ]);
    return sendJson(res, 200, {
      configured: parseJsonSafe(listRes.stdout) || [],
      detected: parseJsonSafe(detectRes.stdout) || [],
      notes: detectRes.stderr.trim() || null,
    });
  }

  if (req.method === "POST" && pathname === "/api/ai/backends") {
    const body = await readJson(req);
    const { action = "add", name, kind, model, baseUrl, apiKey, program, sshHost } = body;
    if (!name) return sendJson(res, 400, { error: "Backend name is required" });

    if (action === "remove") {
      const out = await runCli(["ai", "remove", name]);
      const keysMap = readAgentBrainKeys();
      if (keysMap[name]) {
        delete keysMap[name];
        try { fs.writeFileSync(AGENT_BRAIN_KEYS_FILE, JSON.stringify(keysMap, null, 2)); } catch {}
      }
      return sendJson(res, out.code === 0 ? 200 : 400, { ok: out.code === 0, stdout: out.stdout, stderr: out.stderr });
    }
    if (action === "on" || action === "off") {
      const out = await runCli(["ai", action, name]);
      return sendJson(res, out.code === 0 ? 200 : 400, { ok: out.code === 0, stdout: out.stdout, stderr: out.stderr });
    }

    if (!kind) return sendJson(res, 400, { error: "Backend kind is required" });
    const args = ["ai", "add", name, "--kind", kind];
    if (model) args.push("--model", model);
    if (baseUrl) args.push("--base-url", baseUrl);
    if (program) args.push("--program", program);
    if (sshHost) args.push("--ssh-host", sshHost);

    let stdinText = null;
    if (apiKey) {
      args.push("--key-stdin");
      stdinText = `${apiKey}\n`;
    }
    const out = await runCli(args, { stdinText });
    if (out.code === 0 && apiKey) {
      saveAgentBrainKey(name, { baseUrl: baseUrl || "", model: model || "", apiKey });
    }
    return sendJson(res, out.code === 0 ? 200 : 400, {
      ok: out.code === 0,
      stdout: out.stdout.trim(),
      stderr: out.stderr.trim(),
    });
  }

  // Reverse Engineering: Open target & extract functions, strings, sections, imports, exports, hex
  if (req.method === "POST" && pathname === "/api/re/open") {
    const body = await readJson(req);
    const targetPath = body.path;
    if (!targetPath || !fs.existsSync(targetPath)) {
      return sendJson(res, 400, { error: "Target path not found" });
    }
    const gFlags = buildGlobalFlags({ mode: body.mode || "deep", project: body.project || WB_PROJECT_DIR, allowRun: body.allowRun });
    const isDir = fs.statSync(targetPath).isDirectory();

    const triageOut = await runCli([...gFlags, "--format", "json", "triage", targetPath], { timeoutMs: 60000 }).catch((e) => ({ stdout: "", stderr: e.message }));
    const triage = parseJsonSafe(triageOut.stdout);

    if (isDir) {
      return sendJson(res, 200, { ok: true, isDir: true, path: targetPath, triage });
    }

    const [fnOut, strOut, secOut, impOut, expOut, resOut] = await Promise.all([
      runCli([...gFlags, "native-functions-list", targetPath, "--limit", "200", "--json"], { timeoutMs: 60000 }).catch(() => ({ stdout: "{}" })),
      runCli([...gFlags, "native-strings-browse", targetPath, "--limit", "200", "--json"], { timeoutMs: 60000 }).catch(() => ({ stdout: "{}" })),
      runCli([...gFlags, "native-sections-list", targetPath, "--json"], { timeoutMs: 30000 }).catch(() => ({ stdout: "{}" })),
      runCli([...gFlags, "native-library-calls-list", targetPath, "--json"], { timeoutMs: 30000 }).catch(() => ({ stdout: "{}" })),
      runCli([...gFlags, "native-offered-symbols-list", targetPath, "--json"], { timeoutMs: 30000 }).catch(() => ({ stdout: "{}" })),
      runCli([...gFlags, "native-pe-resources-list", targetPath, "--json"], { timeoutMs: 30000 }).catch(() => ({ stdout: "{}" })),
    ]);

    return sendJson(res, 200, {
      ok: true,
      isDir: false,
      path: targetPath,
      triage,
      functions: parseJsonSafe(fnOut.stdout)?.result || null,
      strings: parseJsonSafe(strOut.stdout)?.result || null,
      sections: parseJsonSafe(secOut.stdout)?.result || null,
      imports: parseJsonSafe(impOut.stdout)?.result || null,
      exports: parseJsonSafe(expOut.stdout)?.result || null,
      resources: parseJsonSafe(resOut.stdout)?.result || null,
    });
  }

  // Reverse Engineering: Inspect a specific function (Pseudo-C, Disassembly, Hex, Call Graph)
  if (req.method === "POST" && pathname === "/api/re/function") {
    const body = await readJson(req);
    const { path: targetPath, address, mode = "deep" } = body;
    if (!targetPath || !address) return sendJson(res, 400, { error: "path and address are required" });
    const gFlags = buildGlobalFlags({ mode, project: body.project || WB_PROJECT_DIR });

    const [pseudoOut, disasmOut, bytesOut, graphOut] = await Promise.all([
      runCli([...gFlags, "native-function-pseudocode", targetPath, "--function", String(address), "--json"], { timeoutMs: 30000 }).catch((e) => ({ stdout: "", stderr: e.message })),
      runCli([...gFlags, "native-function-disassemble", targetPath, "--function", String(address), "--json"], { timeoutMs: 30000 }).catch((e) => ({ stdout: "", stderr: e.message })),
      runCli([...gFlags, "native-bytes-show", targetPath, "--address", String(address), "--json"], { timeoutMs: 30000 }).catch((e) => ({ stdout: "", stderr: e.message })),
      runCli([...gFlags, "native-call-graph-show", targetPath, "--function", String(address), "--json"], { timeoutMs: 30000 }).catch((e) => ({ stdout: "", stderr: e.message })),
    ]);

    return sendJson(res, 200, {
      ok: true,
      address,
      pseudocode: parseJsonSafe(pseudoOut.stdout)?.result || pseudoOut.stderr || null,
      disassembly: parseJsonSafe(disasmOut.stdout)?.result || disasmOut.stderr || null,
      hex: parseJsonSafe(bytesOut.stdout)?.result || bytesOut.stderr || null,
      graph: parseJsonSafe(graphOut.stdout)?.result || graphOut.stderr || null,
    });
  }

  // Reverse Engineering: Export Pseudo-C source folder
  if (req.method === "POST" && pathname === "/api/re/source") {
    const body = await readJson(req);
    const { path: targetPath, outputDir, mode = "deep" } = body;
    if (!targetPath) return sendJson(res, 400, { error: "path is required" });
    const outDir = outputDir || path.join(os.tmpdir(), `craft-src-${Date.now()}`);
    const gFlags = buildGlobalFlags({ mode, project: body.project || WB_PROJECT_DIR });
    const out = await runCli([...gFlags, "native-source-folder-write", targetPath, "--output-directory", outDir, "--json"], { timeoutMs: 60000 });
    return sendJson(res, out.code === 0 ? 200 : 400, {
      ok: out.code === 0,
      outputDir: outDir,
      data: parseJsonSafe(out.stdout)?.result || null,
      stderr: out.stderr,
    });
  }

  // Tools list & arbitrary tool runner (for Ctrl+K Command Palette)
  if (req.method === "GET" && pathname === "/api/tools") {
    const out = await runCli(["commands", "--json"]);
    return sendJson(res, 200, { ok: out.code === 0, tools: parseJsonSafe(out.stdout) || [] });
  }

  if (req.method === "POST" && pathname === "/api/tools/run") {
    const body = await readJson(req);
    const { command, args = [], mode = "deep", project, allowRun } = body;
    if (!command) return sendJson(res, 400, { error: "Tool command is required" });
    const gFlags = buildGlobalFlags({ mode, project: project || WB_PROJECT_DIR, allowRun });
    const out = await runCli([...gFlags, String(command), ...args.map(String), "--json"], { timeoutMs: 60000 });
    return sendJson(res, out.code === 0 ? 200 : 400, {
      ok: out.code === 0,
      data: parseJsonSafe(out.stdout),
      stdout: out.stdout,
      stderr: out.stderr,
    });
  }

  if (req.method === "POST" && pathname === "/api/triage") {
    const body = await readJson(req);
    let targetPath = body.path;
    let tempFile = null;

    if (!targetPath && body.fileName && body.contentBase64) {
      const safeName = path.basename(body.fileName).replace(/[^a-zA-Z0-9._-]/g, "_");
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "craft-studio-"));
      tempFile = path.join(tempDir, safeName);
      fs.writeFileSync(tempFile, Buffer.from(body.contentBase64, "base64"));
      targetPath = tempFile;
    }

    if (!targetPath) return sendJson(res, 400, { error: "Provide a file or file path" });

    try {
      const args = [...buildGlobalFlags(body), "--format", "json", "triage", targetPath];
      const out = await runCli(args, { timeoutMs: 60000 });
      return sendJson(res, out.code === 0 ? 200 : 400, {
        ok: out.code === 0,
        data: parseJsonSafe(out.stdout),
        stdout: out.stdout,
        stderr: out.stderr,
      });
    } finally {
      if (tempFile) {
        try { fs.rmSync(path.dirname(tempFile), { recursive: true, force: true }); } catch {}
      }
    }
  }

  if (req.method === "POST" && pathname === "/api/chat") {
    const body = await readJson(req);
    const { question, target, backend, beginner, mode, project, allowRun, buildWith, localAssets, rounds } = body;
    if (!question || !String(question).trim()) return sendJson(res, 400, { error: "Question is required" });

    const pushUrl = parseGitPushIntent(question);
    if (pushUrl) {
      const send = startSse(res);
      const jobId = crypto.randomUUID();
      send("started", { jobId });
      send("event", { type: "message", text: `Pushing project to ${pushUrl}…\n` });
      const ok = await runGitPushToRepo(project, pushUrl, (s) => send("event", { type: "message", text: s }));
      send("event", { type: "message", text: ok ? `\n✓ Pushed to ${pushUrl}` : `\n✕ Git push failed (check repo permissions or GitHub login).` });
      send("done", { code: ok ? 0 : 1, jobId });
      res.end();
      return;
    }

    const toolSpec = parseToolInstallIntent(question);
    if (toolSpec) {
      const send = startSse(res);
      const jobId = crypto.randomUUID();
      send("started", { jobId });
      send("event", { type: "message", text: `Installing ${toolSpec.id} (${toolSpec.kind}: ${toolSpec.pkg}) + Skill…\n` });
      try {
        await installCliToolWithSkill(toolSpec, (s) => send("event", { type: "message", text: s }));
        send("event", { type: "message", text: `\n✓ Installed ${toolSpec.id} and enabled its skill! You can now type "run ${toolSpec.id}" in chat.` });
        send("done", { code: 0, jobId });
      } catch (err) {
        send("event", { type: "message", text: `\n✕ Install failed: ${err.message}` });
        send("done", { code: 1, jobId });
      }
      res.end();
      return;
    }

    const runTool = parseRunToolIntent(question);
    if (runTool) {
      const send = startSse(res);
      const jobId = crypto.randomUUID();
      send("started", { jobId });
      send("event", { type: "message", text: `Running ${runTool.tool.cmd} ${runTool.args.join(" ")}…\n` });
      const code = await runInstalledCliTool(runTool.tool, runTool.args, project, (s) => send("event", { type: "message", text: s }));
      send("done", { code, jobId });
      res.end();
      return;
    }

    const installTarget = parseInstallIntent(question);
    if (installTarget) {
      const send = startSse(res);
      const jobId = crypto.randomUUID();
      send("started", { jobId });
      send("event", { type: "message", text: `Installing agent skill/plugin from "${installTarget}"…\n` });
      try {
        const result = await installSkillsFromSource(installTarget);
        send("event", {
          type: "message",
          text: `✓ Installed ${result.installed.length} skill(s) from ${result.repoUrl}:\n• ${result.installed.join("\n• ")}\n\nThey are now enabled in Settings → Plugins and automatically active in your ieGravity chats.`,
        });
        send("done", { code: 0, jobId });
      } catch (err) {
        send("event", { type: "message", text: `✕ Install failed: ${err.message}` });
        send("done", { code: 1, jobId });
      }
      res.end();
      return;
    }

    const cloneUrl = parseGitCloneIntent(question);
    if (cloneUrl) {
      const send = startSse(res);
      const jobId = crypto.randomUUID();
      send("started", { jobId });
      const repoName = cloneUrl.replace(/\.git$/i, "").split("/").pop() || `repo-${Date.now()}`;
      const destDir = path.join(DEFAULT_PROJECTS_DIR, repoName);
      send("event", { type: "message", text: `Cloning ${cloneUrl} into ${destDir}…\n` });
      const code = await new Promise((resolve) => {
        const c = spawn("git", ["clone", cloneUrl, destDir], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
        c.stdout.on("data", (d) => send("event", { type: "message", text: d.toString("utf8") }));
        c.stderr.on("data", (d) => send("event", { type: "message", text: d.toString("utf8") }));
        c.on("close", resolve);
      });
      if (code === 0) {
        fs.writeFileSync(path.join(destDir, "craft.json"), JSON.stringify({ name: repoName, target: cloneUrl, status: "Ready", updatedAt: Date.now() }, null, 2));
        send("event", { type: "message", text: `\n✓ Cloned into ${destDir}`, uiAction: { action: "reload_projects" } });
      } else {
        send("event", { type: "message", text: `\n✕ Clone failed (exit ${code}).` });
      }
      send("done", { code, jobId });
      res.end();
      return;
    }

    const gitInfo = parseGitInfoIntent(question);
    if (gitInfo) {
      const send = startSse(res);
      const jobId = crypto.randomUUID();
      send("started", { jobId });
      const cwd = project && fs.existsSync(project) ? project : DEFAULT_PROJECTS_DIR;
      const gitArgs = gitInfo === "status" ? ["status", "-s"] : gitInfo === "diff" ? ["diff", "--stat"] : ["log", "-n", "10", "--oneline"];
      let outText = "";
      const code = await new Promise((resolve) => {
        const c = spawn("git", gitArgs, { cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
        c.stdout.on("data", (d) => (outText += d.toString("utf8")));
        c.stderr.on("data", (d) => (outText += d.toString("utf8")));
        c.on("close", resolve);
      });
      send("event", { type: "message", text: `**git ${gitArgs.join(" ")}** (${cwd}):\n\`\`\`\n${outText.trim() || "(clean / no output)"}\n\`\`\`` });
      send("done", { code, jobId });
      res.end();
      return;
    }

    const taskCtrl = parseTaskControlIntent(question);
    if (taskCtrl) {
      const send = startSse(res);
      const jobId = crypto.randomUUID();
      send("started", { jobId });
      if (taskCtrl.action === "list") {
        const list = Array.from(bgTasks.values()).map(serializeBgTask).reverse();
        const summary = list.length
          ? list.map((t) => `• \`${t.id}\` [${t.status}] ${t.title} (${t.command})`).join("\n")
          : "No background tasks running.";
        send("event", { type: "message", text: `**Background Tasks:**\n${summary}` });
      } else if (taskCtrl.action === "kill") {
        const t = bgTasks.get(taskCtrl.id);
        if (t) {
          try { t.child.kill(); } catch {}
          t.status = "killed";
          send("event", { type: "message", text: `✓ Stopped task \`${taskCtrl.id}\`.` });
        } else {
          send("event", { type: "message", text: `Task \`${taskCtrl.id}\` not found.` });
        }
      }
      send("done", { code: 0, jobId });
      res.end();
      return;
    }

    const shellSpec = parseShellCommandIntent(question);
    if (shellSpec) {
      const send = startSse(res);
      const jobId = crypto.randomUUID();
      send("started", { jobId });
      const cwd = project && fs.existsSync(project) ? project : DEFAULT_PROJECTS_DIR;
      const task = createBgTask({
        title: shellSpec.command.slice(0, 48),
        kind: "task",
        command: shellSpec.command,
        cwd,
        isInteractive: false,
      });
      send("event", { type: "message", text: `Running \`${shellSpec.command}\` in \`${cwd}\` (Task ID: \`${task.id}\`)…\n\n`, uiAction: { action: "open_task", taskId: task.id } });
      if (shellSpec.background) {
        send("event", { type: "message", text: `✓ Started in background. Open **Workspace → Tasks/Terminal** to watch or stop it.` });
        send("done", { code: 0, jobId });
        res.end();
        return;
      }
      let outBuf = "";
      const donePromise = new Promise((resolve) => {
        if (task.status !== "running") return resolve(task.exitCode ?? 0);
        const listener = (ev, data) => {
          if (ev === "data" && data?.text) {
            outBuf += data.text;
            send("event", { type: "message", text: data.text });
          } else if (ev === "exit") {
            task.subscribers.delete(listener);
            resolve(data?.exitCode ?? 0);
          }
        };
        task.subscribers.add(listener);
        setTimeout(() => { task.subscribers.delete(listener); resolve(0); }, 25000);
      });
      const exitCode = await donePromise;
      send("event", { type: "message", text: `\n\n_Finished (exit ${exitCode}). Tracked in Workspace → Background Tasks._` });
      send("done", { code: exitCode, jobId });
      res.end();
      return;
    }

    const mcpSpec = parseMcpInstallIntent(question);
    if (mcpSpec) {
      const send = startSse(res);
      const jobId = crypto.randomUUID();
      send("started", { jobId });
      send("event", { type: "message", text: `Installing MCP plugin \`${mcpSpec.id}\` (${mcpSpec.command} ${mcpSpec.args})…\n` });
      const out = await runCli(["plugins-add", "--id", mcpSpec.id, "--command", mcpSpec.command, `--args=${mcpSpec.args}`, "--json"]);
      send("event", { type: "message", text: out.code === 0 ? `✓ Added MCP plugin \`${mcpSpec.id}\`!` : `✕ Failed to add \`${mcpSpec.id}\`: ${out.stderr || out.stdout}` });
      send("done", { code: out.code, jobId });
      res.end();
      return;
    }

    const imgPrompt = parseImageGenIntent(question);
    if (imgPrompt) {
      const send = startSse(res);
      const jobId = crypto.randomUUID();
      send("started", { jobId });
      const cfg = readImageApiConfig();
      const apiKey = cfg.apiKey || process.env.IECLOUDBASE_API_KEY || process.env.DEEPINFRA_API_KEY || "";
      if (!apiKey) {
        send("event", { type: "message", text: "No ieCloudbase FLUX API key configured yet. Open **Settings → AI** to save your key." });
        send("done", { code: 1, jobId });
        res.end();
        return;
      }
      send("event", { type: "message", text: `Generating 2D FLUX image (${cfg.model}) for "${imgPrompt}"…\n` });
      try {
        const r = await fetch(`${cfg.apiUrl.replace(/\/+$/, "")}/images/generations`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model: cfg.model, prompt: imgPrompt, n: 1, size: "1024x1024", response_format: "b64_json" }),
        });
        const data = await r.json().catch(() => null);
        const item = data?.data?.[0];
        let buf = item?.b64_json ? Buffer.from(item.b64_json, "base64") : null;
        if (!buf && item?.url) {
          const ir = await fetch(item.url);
          if (ir.ok) buf = Buffer.from(await ir.arrayBuffer());
        }
        if (!r.ok || !buf) {
          send("event", { type: "message", text: `✕ Image generation failed: ${data?.error?.message || r.status}` });
          send("done", { code: 1, jobId });
        } else {
          const outDir = project && fs.existsSync(project) ? path.join(project, "app", "public", "images") : path.join(UPLOAD_DIR, "generated-images");
          fs.mkdirSync(outDir, { recursive: true });
          const fname = `flux-${Date.now()}.png`;
          const absPath = path.join(outDir, fname);
          fs.writeFileSync(absPath, buf);
          send("event", { type: "message", text: `✓ Generated image saved to \`${absPath}\`` });
          send("done", { code: 0, jobId });
        }
      } catch (err) {
        send("event", { type: "message", text: `✕ Image error: ${err.message}` });
        send("done", { code: 1, jobId });
      }
      res.end();
      return;
    }

    const fileAct = parseFileActionIntent(question);
    if (fileAct) {
      const send = startSse(res);
      const jobId = crypto.randomUUID();
      send("started", { jobId });
      const rootDir = project && fs.existsSync(project) ? project : DEFAULT_PROJECTS_DIR;
      if (fileAct.action === "list") {
        const files = [];
        const walk = (d, depth = 0) => {
          if (depth > 3 || files.length > 120) return;
          for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
            if (ent.name === "node_modules" || ent.name === ".git" || ent.name.startsWith(".iegravity")) continue;
            const full = path.join(d, ent.name);
            if (ent.isDirectory()) walk(full, depth + 1);
            else files.push(path.relative(rootDir, full).replace(/\\/g, "/"));
          }
        };
        try { walk(rootDir); } catch {}
        send("event", { type: "message", text: `**Files in \`${rootDir}\`:**\n${files.map((f) => `• \`${f}\``).join("\n") || "(empty)"}` });
      } else if (fileAct.action === "grep") {
        const matches = [];
        const qLow = fileAct.query.toLowerCase();
        const walk = (d, depth = 0) => {
          if (depth > 4 || matches.length > 40) return;
          for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
            if (ent.name === "node_modules" || ent.name === ".git" || ent.name.startsWith(".iegravity")) continue;
            const full = path.join(d, ent.name);
            if (ent.isDirectory()) walk(full, depth + 1);
            else {
              try {
                const txt = fs.readFileSync(full, "utf8");
                if (txt.length < 200000 && txt.toLowerCase().includes(qLow)) {
                  const lines = txt.split(/\r?\n/);
                  lines.forEach((ln, idx) => {
                    if (matches.length < 40 && ln.toLowerCase().includes(qLow)) {
                      matches.push(`${path.relative(rootDir, full).replace(/\\/g, "/")}:${idx + 1}: ${ln.trim().slice(0, 120)}`);
                    }
                  });
                }
              } catch {}
            }
          }
        };
        try { walk(rootDir); } catch {}
        send("event", { type: "message", text: `**Search results for \`${fileAct.query}\`:**\n\`\`\`\n${matches.join("\n") || "No matches found."}\n\`\`\`` });
      }
      send("done", { code: 0, jobId });
      res.end();
      return;
    }

    const webSearchQ = parseWebSearchIntent(question);
    if (webSearchQ) {
      const send = startSse(res);
      const jobId = crypto.randomUUID();
      send("started", { jobId });
      send("event", { type: "message", text: `Searching the web for **"${webSearchQ}"**…\n\n` });
      try {
        const r = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(webSearchQ)}`, {
          headers: { "User-Agent": "Mozilla/5.0 (compatible; ieGravity/1.0)" },
        });
        const html = await r.text();
        const results = [];
        const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
        let m;
        while ((m = re.exec(html)) && results.length < 6) {
          const clean = (s) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
          results.push(`• **${clean(m[2])}**\n  ${clean(m[3])}\n  ${m[1]}`);
        }
        send("event", { type: "message", text: results.length ? results.join("\n\n") : "No web results found (try a more specific query)." });
        send("done", { code: 0, jobId });
      } catch (err) {
        send("event", { type: "message", text: `✕ Web search failed: ${err.message}` });
        send("done", { code: 1, jobId });
      }
      res.end();
      return;
    }

    const fetchUrl = parseFetchUrlIntent(question);
    let fetchedWebCtx = "";
    if (fetchUrl) {
      try {
        const r = await fetch(fetchUrl, { headers: { "User-Agent": "Mozilla/5.0 (compatible; ieGravity/1.0)" } });
        const html = await r.text();
        const titleM = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const textOnly = html
          .replace(/<script[\s\S]*?<\/script>/gi, " ")
          .replace(/<style[\s\S]*?<\/style>/gi, " ")
          .replace(/<[^>]+>/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 3500);
        fetchedWebCtx = `[Fetched live content from ${fetchUrl}${titleM ? ` (Title: ${titleM[1].trim()})` : ""}]:\n${textOnly}\n\n`;
      } catch {}
    }

    const send = startSse(res);
    const jobId = crypto.randomUUID();
    const { context: skillCtx, picked } = getActiveSkillsContext(question);
    if (picked.length > 0) send("note", { text: `Matched skills: ${picked.join(", ")}\n` });
    const isDirProject = project && fs.existsSync(project) && fs.statSync(project).isDirectory();
    const projCtx = isDirProject ? `[Attached project folder: ${project}]\n` : "";
    const cleanTarget = target && String(target).trim() !== "-" ? String(target).trim() : "";
    const isUrlTarget = /^https?:\/\//i.test(cleanTarget);
    const targetCtx = cleanTarget ? `[Attached ${isUrlTarget ? "website URL" : "context"}: ${cleanTarget}]\n` : "";
    const enrichedQuestion = skillCtx + projCtx + targetCtx + (fetchedWebCtx || "") + String(question);

    const agentBrain = await resolveActiveAgentBrain(backend || "");
    if (agentBrain) {
      send("started", { jobId });
      const handled = await runAutonomousAgentLoop({
        brain: agentBrain,
        question,
        enrichedQuestion,
        projectDir: isDirProject ? String(project) : DEFAULT_PROJECTS_DIR,
        send,
        req,
        ctx: { question, backend, mode, allowRun, buildWith, localAssets, rounds },
      }).catch(() => false);
      if (handled) {
        send("done", { code: 0, jobId });
        res.end();
        return;
      }
    }

    const args = [...buildGlobalFlags({ mode, project: isDirProject ? null : project, allowRun }), "chat", enrichedQuestion, "--raw"];
    if (cleanTarget && !isUrlTarget) args.push("--target", cleanTarget);
    else if (isDirProject) args.push("--target", String(project));
    if (backend) args.push("--backend", String(backend));
    if (beginner) args.push("--beginner");

    const child = spawn(CLI_PATH, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: getCliEnv() });
    activeJobs.set(jobId, child);
    send("started", { jobId });

    let lineBuf = "";
    child.stdout.on("data", (chunk) => {
      lineBuf += chunk.toString("utf8");
      const lines = lineBuf.split(/\r?\n/);
      lineBuf = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const parsed = parseJsonSafe(trimmed);
        send("event", parsed || { type: "text", text: trimmed });
      }
    });
    child.stderr.on("data", (chunk) => {
      const text = chunk.toString("utf8").trim();
      if (text) send("note", { text });
    });
    child.on("close", (code) => {
      if (lineBuf.trim()) {
        const parsed = parseJsonSafe(lineBuf.trim());
        send("event", parsed || { type: "text", text: lineBuf.trim() });
      }
      activeJobs.delete(jobId);
      send("done", { code, jobId });
      res.end();
    });
    req.on("close", () => {
      if (activeJobs.has(jobId)) { child.kill(); activeJobs.delete(jobId); }
    });
    return;
  }

  if (req.method === "POST" && pathname === "/api/rebuild") {
    const body = await readJson(req);
    const { target, request, backend, buildWith, rounds, projectFolder, mode, allowRun, localAssets, comfyuiUrl } = body;
    if (!request || !String(request).trim()) return sendJson(res, 400, { error: "Request description is required" });

    const pushUrl = parseGitPushIntent(request);
    if (pushUrl) {
      const send = startSse(res);
      const jobId = crypto.randomUUID();
      send("started", { jobId });
      send("log", { stream: "stdout", text: `Pushing project to ${pushUrl}…\n` });
      const ok = await runGitPushToRepo(projectFolder, pushUrl, (s) => send("log", { stream: "stdout", text: s }));
      send("log", { stream: "stdout", text: ok ? `\n✓ Successfully pushed to ${pushUrl}\n` : `\n✕ Git push failed (check repository access/token).\n` });
      send("done", { code: ok ? 0 : 1, jobId });
      res.end();
      return;
    }

    const toolSpec = parseToolInstallIntent(request);
    if (toolSpec) {
      const send = startSse(res);
      const jobId = crypto.randomUUID();
      send("started", { jobId });
      send("log", { stream: "stdout", text: `Installing ${toolSpec.id} (${toolSpec.kind}: ${toolSpec.pkg}) + Skill…\n` });
      try {
        await installCliToolWithSkill(toolSpec, (s) => send("log", { stream: "stdout", text: s }));
        send("log", { stream: "stdout", text: `\n✓ Installed ${toolSpec.id} and enabled its skill! Type "run ${toolSpec.id}" in chat to run it.\n` });
        send("done", { code: 0, jobId });
      } catch (err) {
        send("log", { stream: "stderr", text: `\nInstall failed: ${err.message}\n` });
        send("done", { code: 1, jobId });
      }
      res.end();
      return;
    }

    const runTool = parseRunToolIntent(request);
    if (runTool) {
      const send = startSse(res);
      const jobId = crypto.randomUUID();
      send("started", { jobId });
      send("log", { stream: "stdout", text: `Running ${runTool.tool.cmd} ${runTool.args.join(" ")} in ${projectFolder || DEFAULT_PROJECTS_DIR}…\n` });
      const code = await runInstalledCliTool(runTool.tool, runTool.args, projectFolder, (s) => send("log", { stream: "stdout", text: s }));
      send("done", { code, jobId });
      res.end();
      return;
    }

    const installTarget = parseInstallIntent(request);
    if (installTarget) {
      const send = startSse(res);
      const jobId = crypto.randomUUID();
      send("started", { jobId });
      send("log", { stream: "stdout", text: `Installing agent skill/plugin "${installTarget}"…\n` });
      try {
        const result = await installSkillsFromSource(installTarget);
        send("log", {
          stream: "stdout",
          text: `✓ Installed ${result.installed.length} skill(s) from ${result.repoUrl}:\n  - ${result.installed.join("\n  - ")}\nEnabled in Settings → Plugins.\n`,
        });
        send("done", { code: 0, jobId });
      } catch (err) {
        send("log", { stream: "stderr", text: `Install failed: ${err.message}\n` });
        send("done", { code: 1, jobId });
      }
      res.end();
      return;
    }

    const send = startSse(res);
    const jobId = crypto.randomUUID();
    const { context: skillCtx, picked } = getActiveSkillsContext(request);
    if (picked.length > 0) send("log", { stream: "stdout", text: `[Skills] Matched: ${picked.join(", ")}\n` });

    // Capture pre-build file snapshot for Antigravity-style line-by-line Review diffs & Revert
    let detectedProjectDir = projectFolder ? String(projectFolder) : "";
    const preSnapshot = detectedProjectDir && fs.existsSync(detectedProjectDir)
      ? captureProjectSnapshot(detectedProjectDir)
      : new Map();
    let snapshotId = detectedProjectDir && fs.existsSync(detectedProjectDir)
      ? saveTurnSnapshot(detectedProjectDir, preSnapshot)
      : null;

    // Auto-copy any [Attached image: ...] into the project's app/ folder so logos/images render in Preview
    let finalRequestText = String(request);
    const attachedImgMatches = [...finalRequestText.matchAll(/\[Attached image:\s*([^\]]+)\]/g)];
    if (attachedImgMatches.length > 0 && detectedProjectDir && fs.existsSync(detectedProjectDir)) {
      const targetDirs = [
        path.join(detectedProjectDir, "app", "src"),
        path.join(detectedProjectDir, "app", "public"),
        path.join(detectedProjectDir, "app"),
      ].filter((d) => fs.existsSync(d));
      const destDir = targetDirs[0] || path.join(detectedProjectDir, "app");
      fs.mkdirSync(destDir, { recursive: true });
      const copiedNames = [];
      attachedImgMatches.forEach((m, idx) => {
        const srcPath = m[1].trim();
        if (!fs.existsSync(srcPath)) return;
        const ext = path.extname(srcPath) || ".png";
        const origName = path.basename(srcPath).replace(/^\d+-/, "");
        const destFile = path.join(destDir, origName);
        fs.copyFileSync(srcPath, destFile);
        copiedNames.push(origName);
        if (idx === 0 && /logo/i.test(finalRequestText)) {
          const logoName = `logo${ext}`;
          fs.copyFileSync(srcPath, path.join(destDir, logoName));
          if (fs.existsSync(path.join(detectedProjectDir, "app", "dist"))) {
            fs.copyFileSync(srcPath, path.join(detectedProjectDir, "app", "dist", logoName));
          }
          copiedNames.push(logoName);
        }
      });
      if (copiedNames.length > 0) {
        finalRequestText += `\n\n[Asset Note: Copied attached image(s) into the project web folder as: ${copiedNames.join(", ")}. Reference them directly with relative src="${copiedNames[copiedNames.length - 1]}" (do NOT use placeholder filenames).]`;
      }
    }

const FRAMEWORK_SPECS = {
  "Plain HTML and CSS": {
    cliStack: "Plain HTML and CSS",
    hint: "\n[Framework Blueprint: Plain HTML, CSS, and Vanilla JavaScript]\nBuild directly in app/ as a static site: app/index.html (entry point), app/style.css, and app/main.js (if interactivity is needed). No frameworks, no bundlers, no custom server binary required.",
  },
  "Next.js": {
    cliStack: "Next.js + TypeScript",
    hint: "\n[Framework Blueprint: Next.js (React + TypeScript + App Router)]\nMANDATORY: Build a real Next.js project in app/ (do NOT fall back to plain HTML/CSS/JS).\nRequired structure: app/package.json (with next, react, react-dom, typescript, @types/react, @types/node, and scripts: dev, build, start), app/tsconfig.json, app/next.config.mjs (or next.config.ts), app/src/app/layout.tsx, app/src/app/page.tsx, app/src/app/globals.css, and modular components under app/src/components/. Run `npm install` and `npm run build` inside app/ to verify zero TypeScript/build errors.",
  },
  "React (Vite + TypeScript)": {
    cliStack: "React + TypeScript (Vite)",
    hint: "\n[Framework Blueprint: React + Vite + TypeScript]\nMANDATORY: Build a real Vite + React + TypeScript project in app/ (do NOT fall back to plain HTML/CSS/JS).\nRequired structure: app/package.json (react, react-dom, vite, @vitejs/plugin-react, typescript, @types/react, @types/react-dom; scripts: dev, build, preview), app/tsconfig.json, app/vite.config.ts, app/index.html, app/src/main.tsx, app/src/App.tsx, and components under app/src/components/. Run `npm install` and `npm run build` inside app/ so app/dist/index.html is generated.",
  },
  "React (Vite + JavaScript)": {
    cliStack: "Builder's choice",
    hint: "\n[Framework Blueprint: React + Vite + JavaScript]\nMANDATORY: Build a real Vite + React project in app/.\nRequired structure: app/package.json (react, react-dom, vite, @vitejs/plugin-react; scripts: dev, build, preview), app/vite.config.js, app/index.html, app/src/main.jsx, app/src/App.jsx, and components under app/src/components/. Run `npm install` and `npm run build` inside app/ so app/dist/index.html is generated.",
  },
  "TypeScript (Vite)": {
    cliStack: "Builder's choice",
    hint: "\n[Framework Blueprint: TypeScript + Vite]\nMANDATORY: Build a TypeScript + Vite project in app/.\nRequired structure: app/package.json (vite, typescript; scripts: dev, build, preview), app/tsconfig.json, app/index.html, app/src/main.ts, app/src/style.css, and typed modules under app/src/. Run `npm install` and `npm run build` inside app/ so app/dist/index.html is generated.",
  },
  "Vue 3 (Vite)": {
    cliStack: "Builder's choice",
    hint: "\n[Framework Blueprint: Vue 3 + Vite]\nMANDATORY: Build a Vue 3 Composition API project in app/.\nRequired structure: app/package.json (vue, vite, @vitejs/plugin-vue; scripts: dev, build, preview), app/vite.config.js, app/index.html, app/src/main.js, app/src/App.vue, and components under app/src/components/. Run `npm install` and `npm run build` inside app/.",
  },
  SvelteKit: {
    cliStack: "Builder's choice",
    hint: "\n[Framework Blueprint: SvelteKit]\nMANDATORY: Build a SvelteKit project in app/ with app/package.json, app/svelte.config.js, app/vite.config.js, app/src/app.html, app/src/routes/+page.svelte, and components under app/src/lib/. Run `npm install` and `npm run build` inside app/.",
  },
  Astro: {
    cliStack: "Builder's choice",
    hint: "\n[Framework Blueprint: Astro]\nMANDATORY: Build an Astro project in app/ with app/package.json, app/astro.config.mjs, app/src/pages/index.astro, app/src/layouts/, and app/src/components/. Run `npm install` and `npm run build` inside app/ so app/dist/index.html is generated.",
  },
  Angular: {
    cliStack: "Builder's choice",
    hint: "\n[Framework Blueprint: Angular + TypeScript]\nMANDATORY: Build an Angular project in app/ with app/package.json, app/angular.json, app/tsconfig.json, app/src/index.html, app/src/main.ts, and app/src/app/app.component.ts.",
  },
  "Node.js (Express / TypeScript)": {
    cliStack: "Builder's choice",
    hint: "\n[Framework Blueprint: Node.js + Express + TypeScript]\nMANDATORY: Build a Node.js + Express + TypeScript service in app/.\nRequired structure: app/package.json (express, typescript, tsx, @types/express, @types/node; scripts: build, start), app/tsconfig.json, app/src/index.ts, routes/controllers under app/src/. Include a --screenshot or health endpoint if applicable.",
  },
  "Python (FastAPI)": {
    cliStack: "Python",
    hint: "\n[Framework Blueprint: Python + FastAPI]\nMANDATORY: Build a Python FastAPI application in app/.\nRequired structure: app/requirements.txt (fastapi, uvicorn, pydantic), app/main.py (FastAPI app instance `app`), modular routers/models under app/.",
  },
  "Python (Flask)": {
    cliStack: "Python",
    hint: "\n[Framework Blueprint: Python + Flask]\nMANDATORY: Build a Python Flask application in app/.\nRequired structure: app/requirements.txt (flask), app/app.py, app/templates/, app/static/.",
  },
  "Rust (Axum)": {
    cliStack: "rust",
    hint: "\n[Framework Blueprint: Rust + Axum]\nMANDATORY: Build a Rust Axum web server in app/.\nRequired structure: app/Cargo.toml (axum, tokio, serde, serde_json, tower-http), app/src/main.rs, modular handlers/routes under app/src/. Verify with `cargo check` / `cargo build` inside app/.",
  },
  Go: {
    cliStack: "Go",
    hint: "\n[Framework Blueprint: Go]\nMANDATORY: Build a Go application in app/.\nRequired structure: app/go.mod, app/main.go, and clean packages under app/. Verify with `go build ./...` inside app/.",
  },
  Flutter: {
    cliStack: "Builder's choice",
    hint: "\n[Framework Blueprint: Flutter (Dart)]\nMANDATORY: Build a Flutter project in app/ (do NOT fall back to HTML/CSS/JS).\nRequired structure: app/pubspec.yaml, app/lib/main.dart, modular widgets/screens under app/lib/screens/ and app/lib/widgets/, and app/test/widget_test.dart.",
  },
  "React Native (Expo)": {
    cliStack: "Builder's choice",
    hint: "\n[Framework Blueprint: React Native (Expo + TypeScript)]\nMANDATORY: Build an Expo React Native project in app/.\nRequired structure: app/package.json (expo, react, react-native, typescript), app/app.json, app/tsconfig.json, app/App.tsx (or app/app/ with Expo Router), and components under app/components/.",
  },
  "Rust (egui)": {
    cliStack: "Rust + egui (eframe)",
    hint: "\n[Framework Blueprint: Rust + egui / eframe]\nMANDATORY: Build a native Rust egui/eframe desktop app in app/ with app/Cargo.toml (eframe, egui) and app/src/main.rs, supporting --screenshot and --self-test.",
  },
  Tauri: {
    cliStack: "Builder's choice",
    hint: "\n[Framework Blueprint: Tauri (Rust + Web Frontend)]\nMANDATORY: Build a Tauri desktop app in app/ with app/package.json, app/src/, and app/src-tauri/{Cargo.toml, tauri.conf.json, src/main.rs}.",
  },
  Electron: {
    cliStack: "Electron",
    hint: "\n[Framework Blueprint: Electron Desktop App]\nMANDATORY: Build an Electron app in app/ with app/package.json (electron), app/main.js, app/preload.js, and app/index.html.",
  },
  Phaser: {
    cliStack: "Phaser",
    hint: "\n[Framework Blueprint: Phaser 3 (2D Web Game)]\nBuild a Phaser 3 game in app/ with app/index.html and modular scenes under app/src/ (or app/main.js).",
  },
  "Three.js": {
    cliStack: "Builder's choice",
    hint: "\n[Framework Blueprint: Three.js (3D WebGL)]\nBuild a Three.js 3D web experience in app/ with app/index.html (or Vite + Three.js in app/package.json) and clean scene/camera/renderer modules.",
  },
  Godot: {
    cliStack: "godot",
    hint: "\n[Framework Blueprint: Godot Engine]\nBuild a Godot project in app/ with app/project.godot, scenes (.tscn), and GDScript (.gd) files.",
  },
  Stride: {
    cliStack: "Builder's choice",
    hint: "\n[Framework Blueprint: Stride (C# 2D/3D Game Engine)]\nMANDATORY: Build a Stride C# (.NET) game project in app/ with .csproj, Assets/, and C# Scene/Script classes.",
  },
  O3DE: {
    cliStack: "Builder's choice",
    hint: "\n[Framework Blueprint: O3DE (Open 3D Engine)]\nMANDATORY: Build an O3DE C++/Lua project in app/ with project.json, CMakeLists.txt, Gem/, and scene/component files.",
  },
  "Rust (Bevy)": {
    cliStack: "Bevy",
    hint: "\n[Framework Blueprint: Rust + Bevy Engine]\nMANDATORY: Build a Rust Bevy project in app/ with app/Cargo.toml (bevy) and app/src/main.rs.",
  },
  "ReelFactory / Remotion": {
    cliStack: "Builder's choice",
    hint: "\n[Framework Blueprint: ReelFactory / Remotion (Programmatic Animated Video & Reels)]\nMANDATORY: Build a playable programmatic video/reel project in app/ (either a Remotion composition or a self-contained HTML5 Canvas + GSAP/Web Animations deterministic frame-by-frame player in app/index.html so it previews immediately!).\nRequirements:\n- Deterministic frame/fps timeline (`frame`, `fps = 30` or `60`), smooth multi-scene transitions, kinetic typography/captions, and motion graphics.\n- Interactive video player UI: Play/Pause, Restart, timeline scrubber bar, timecode (`00:00 / 00:30`), 9:16 Reel / 16:9 Widescreen toggle, and a Download/Export Video button (`MediaRecorder` WebM capture or Remotion CLI render command).",
  },
};

function resolveFrameworkBuild(buildWith, requestText) {
  const raw = buildWith && buildWith !== "auto" ? String(buildWith).trim() : "";
  if (raw && FRAMEWORK_SPECS[raw]) {
    return { effectiveBuildWith: FRAMEWORK_SPECS[raw].cliStack, frameworkHint: FRAMEWORK_SPECS[raw].hint };
  }
  if (raw) {
    return {
      effectiveBuildWith: raw,
      frameworkHint: `\n[Framework Blueprint: ${raw}]\nMANDATORY: Build this project using ${raw} inside app/ following standard production project structure and conventions for ${raw}.`,
    };
  }
  const reqLow = String(requestText || "").toLowerCase();
  if (/\b(video|reel|reels|tiktok|youtube\s*shorts|promo\s*video|animated\s*ad|remotion|reelfactory)\b/i.test(reqLow)) {
    return { effectiveBuildWith: FRAMEWORK_SPECS["ReelFactory / Remotion"].cliStack, frameworkHint: FRAMEWORK_SPECS["ReelFactory / Remotion"].hint };
  }
  if (/\b(website|landing\s*page|web\s*app|webpage|html|css|portfolio|store|shop|blog|dashboard|site)\b/i.test(reqLow) && !/\b(godot|stride|o3de|bevy)\b/i.test(reqLow)) {
    return { effectiveBuildWith: "Plain HTML and CSS", frameworkHint: FRAMEWORK_SPECS["Plain HTML and CSS"].hint };
  }
  if (/\b(game|snake|tetris|chess|platformer|shooter)\b/i.test(reqLow)) {
    const fw = /\bstride\b/i.test(reqLow) ? "Stride" : (/\bo3de\b/i.test(reqLow) ? "O3DE" : (/\bgodot\b/i.test(reqLow) ? "Godot" : "Phaser"));
    return { effectiveBuildWith: FRAMEWORK_SPECS[fw].cliStack, frameworkHint: FRAMEWORK_SPECS[fw].hint };
  }
  return { effectiveBuildWith: "", frameworkHint: "" };
}

    const { effectiveBuildWith, frameworkHint } = resolveFrameworkBuild(buildWith, finalRequestText);
    const imgCfg = readImageApiConfig();
    const hasImageApi = Boolean(imgCfg.apiKey || process.env.IECLOUDBASE_API_KEY || process.env.DEEPINFRA_API_KEY);
    const fluxHint = hasImageApi
      ? ` Call POST http://127.0.0.1:${PORT}/api/media/generate-image with JSON {"projectDir":"${(projectFolder || "").replace(/\\/g, "\\\\")}","prompt":"...","filename":"hero.png"} to generate real 2D FLUX images (${imgCfg.model}) directly into app/public/images/.`
      : "";
    const localMediaHint = localAssets
      ? `\n[2D & 3D Assets Enabled]: Use Sculta (sculta_mcp / sculta-3d), Blender, or Three.js for 3D .glb meshes and scenes, saving generated files into app/public/ with relative paths.${fluxHint}`
      : "";
    const enrichedRequest = finalRequestText + frameworkHint + localMediaHint + (skillCtx ? `\n\n${skillCtx}` : "");
    const args = [
      ...buildGlobalFlags({ mode, allowRun }),
      "rebuild",
      target && String(target).trim() ? String(target).trim() : "-",
      enrichedRequest,
      "--unattended",
    ];
    if (backend) args.push("--backend", String(backend));
    if (projectFolder && fs.existsSync(String(projectFolder))) {
      const cj = path.join(String(projectFolder), "craft.json");
      if (fs.existsSync(cj)) {
        const m = parseJsonSafe(fs.readFileSync(cj, "utf8"));
        if (m && (m.status === "Chat" || m.status === "Workbench")) {
          try { fs.unlinkSync(cj); } catch {}
        }
      }
    }
    const projectAlreadyExists = Boolean(projectFolder && fs.existsSync(String(projectFolder)));
    if (effectiveBuildWith && !projectAlreadyExists) args.push("--build-with", effectiveBuildWith);
    if (rounds !== undefined && rounds !== null) args.push("--rounds", String(rounds));
    if (projectFolder) args.push("--project-folder", String(projectFolder));

    const child = spawn(CLI_PATH, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: getCliEnv() });
    activeJobs.set(jobId, child);
    send("started", { jobId, snapshotId });
    let lastDraftJson = "";
    const draftTimer = setInterval(() => {
      if (!detectedProjectDir) return;
      const draft = readDraftBriefAndPlan(detectedProjectDir);
      if (draft) {
        const j = JSON.stringify(draft);
        if (j !== lastDraftJson) {
          lastDraftJson = j;
          send("draft", draft);
        }
      }
    }, 1100);
    let fullCliOutput = "";
    const trackCliOutput = (txt) => {
      fullCliOutput += txt;
      if (fullCliOutput.length > 65536) fullCliOutput = fullCliOutput.slice(-32768);
      const m = txt.match(/Project:\s*(.+)/);
      if (m && m[1]) {
        detectedProjectDir = m[1].trim();
        if (!snapshotId && fs.existsSync(detectedProjectDir)) {
          snapshotId = saveTurnSnapshot(detectedProjectDir, preSnapshot);
          send("started", { jobId, snapshotId });
        }
      }
    };
    child.stdout.on("data", (chunk) => {
      const txt = chunk.toString("utf8");
      trackCliOutput(txt);
      send("log", { stream: "stdout", text: txt });
    });
    child.stderr.on("data", (chunk) => {
      const txt = chunk.toString("utf8");
      trackCliOutput(txt);
      send("log", { stream: "stderr", text: txt });
    });
    child.on("close", async (code) => {
      clearInterval(draftTimer);
      activeJobs.delete(jobId);
      let effectiveCode = code;
      if (detectedProjectDir && fs.existsSync(detectedProjectDir)) {
        if (!snapshotId) {
          snapshotId = saveTurnSnapshot(detectedProjectDir, preSnapshot);
        }
        const finalDraft = readDraftBriefAndPlan(detectedProjectDir);
        if (finalDraft) send("draft", finalDraft);
        const hasIndexHtml = [
          path.join(detectedProjectDir, "app", "index.html"),
          path.join(detectedProjectDir, "app", "dist", "index.html"),
          path.join(detectedProjectDir, "app", "src", "index.html"),
        ].some((p) => fs.existsSync(p));
        const buildSucceededSeen = /Build succeeded\.|Nothing to build: a static site/i.test(fullCliOutput);
        const noProgramNoteSeen = /no built program to start yet/i.test(fullCliOutput);
        if (code !== 0 && buildSucceededSeen && noProgramNoteSeen && hasIndexHtml) {
          effectiveCode = 0;
          await verifyWebBuildInBrowser(detectedProjectDir, (txt) => send("log", { stream: "stdout", text: txt }));
          send("log", { stream: "stdout", text: "\n[Ready] Ready: static site built and previewable.\n" });
        } else if (effectiveCode === 0 && hasIndexHtml) {
          await verifyWebBuildInBrowser(detectedProjectDir, (txt) => send("log", { stream: "stdout", text: txt }));
        }
        try {
          const postSnapshot = captureProjectSnapshot(detectedProjectDir);
          const diffSummary = buildDiffSummary(detectedProjectDir, preSnapshot, postSnapshot);
          if (diffSummary.files.length > 0) {
            send("diff", { ...diffSummary, snapshotId, turnPrompt: String(request).slice(0, 140) });
          }
        } catch {}
      }
      send("done", { code: effectiveCode, jobId, snapshotId });
      res.end();
    });
    req.on("close", () => {
      clearInterval(draftTimer);
      if (activeJobs.has(jobId)) { child.kill(); activeJobs.delete(jobId); }
    });
    return;
  }

  if (req.method === "POST" && pathname.startsWith("/api/jobs/") && pathname.endsWith("/cancel")) {
    const jobId = pathname.split("/")[3];
    const child = activeJobs.get(jobId);
    if (child) {
      child.kill();
      activeJobs.delete(jobId);
      return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 404, { error: "Job not found" });
  }

  // ---- Antigravity-style Workspace APIs (Terminals, Background Tasks, Files, Browser Proxy) ----
  if (req.method === "GET" && pathname === "/api/tasks") {
    const tasks = Array.from(bgTasks.values()).map(serializeBgTask).reverse();
    for (const [jid] of activeJobs.entries()) {
      tasks.unshift({
        id: jid,
        title: `Active AI / Build Job (${jid.slice(0, 8)})`,
        kind: "job",
        command: "craft-anything-cli",
        cwd: "",
        pid: null,
        status: "running",
        exitCode: null,
        startedAt: new Date().toISOString(),
      });
    }
    return sendJson(res, 200, { ok: true, tasks });
  }

  if (req.method === "POST" && pathname === "/api/terminal/create") {
    const body = await readJson(req);
    const task = createBgTask({
      title: body.title || undefined,
      kind: "terminal",
      cwd: body.cwd || "",
      isInteractive: true,
    });
    if (body.initialCommand) {
      try { task.child.stdin.write(String(body.initialCommand) + "\n"); } catch {}
    }
    return sendJson(res, 200, { ok: true, task: serializeBgTask(task) });
  }

  if (req.method === "POST" && pathname === "/api/tasks/run") {
    const body = await readJson(req);
    if (!body.command || !String(body.command).trim()) {
      return sendJson(res, 400, { error: "command is required" });
    }
    const task = createBgTask({
      title: body.title || String(body.command).slice(0, 48),
      kind: body.kind || "task",
      command: String(body.command),
      cwd: body.cwd || "",
      isInteractive: false,
    });
    return sendJson(res, 200, { ok: true, task: serializeBgTask(task) });
  }

  if (req.method === "GET" && pathname.startsWith("/api/tasks/") && pathname.endsWith("/stream")) {
    const id = pathname.split("/")[3];
    const task = bgTasks.get(id);
    if (!task) return sendJson(res, 404, { error: "Task not found" });
    const send = startSse(res);
    send("init", { task: serializeBgTask(task), history: task.buffer });
    task.subscribers.add(send);
    req.on("close", () => {
      task.subscribers.delete(send);
    });
    return;
  }

  if (req.method === "POST" && pathname.startsWith("/api/tasks/") && pathname.endsWith("/input")) {
    const id = pathname.split("/")[3];
    const task = bgTasks.get(id);
    if (!task) return sendJson(res, 404, { error: "Task not found" });
    if (task.status !== "running") return sendJson(res, 400, { error: "Task is not running" });
    const body = await readJson(req);
    const input = String(body.input ?? "");
    try {
      task.child.stdin.write(input.endsWith("\n") ? input : input + "\n");
      return sendJson(res, 200, { ok: true });
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  if (req.method === "POST" && pathname.startsWith("/api/tasks/") && pathname.endsWith("/kill")) {
    const id = pathname.split("/")[3];
    const task = bgTasks.get(id);
    if (task) {
      try { task.child.kill(); } catch {}
      task.status = "killed";
      return sendJson(res, 200, { ok: true });
    }
    const job = activeJobs.get(id);
    if (job) {
      try { job.kill(); } catch {}
      activeJobs.delete(id);
      return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 404, { error: "Task not found" });
  }

  if (req.method === "GET" && pathname === "/api/fs/list") {
    const reqDir = url.searchParams.get("dir") || DEFAULT_PROJECTS_DIR;
    const targetDir = path.resolve(reqDir);
    if (!fs.existsSync(targetDir)) return sendJson(res, 404, { error: "Directory not found" });
    const stat = fs.statSync(targetDir);
    if (!stat.isDirectory()) return sendJson(res, 400, { error: "Not a directory" });
    const entries = fs.readdirSync(targetDir, { withFileTypes: true })
      .filter((d) => !["node_modules", ".git", "target"].includes(d.name))
      .map((d) => ({
        name: d.name,
        path: path.join(targetDir, d.name),
        isDir: d.isDirectory(),
      }))
      .sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));
    return sendJson(res, 200, { ok: true, dir: targetDir, parent: path.dirname(targetDir), entries });
  }

  if (req.method === "GET" && pathname === "/api/fs/read") {
    const filePath = url.searchParams.get("path");
    if (!filePath || !fs.existsSync(filePath)) return sendJson(res, 404, { error: "File not found" });
    const stat = fs.statSync(filePath);
    if (stat.isDirectory()) return sendJson(res, 400, { error: "Path is a directory" });
    if (stat.size > 512 * 1024) return sendJson(res, 413, { error: "File too large (>512KB)" });
    const content = fs.readFileSync(filePath, "utf8");
    return sendJson(res, 200, { ok: true, path: filePath, name: path.basename(filePath), content });
  }

  if (req.method === "POST" && pathname === "/api/fs/write") {
    const body = await readJson(req);
    if (!body.path) return sendJson(res, 400, { error: "path is required" });
    fs.writeFileSync(String(body.path), String(body.content ?? ""), "utf8");
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "GET" && pathname === "/api/fs/raw") {
    const filePath = url.searchParams.get("path");
    if (!filePath || !fs.existsSync(filePath)) { res.writeHead(404); res.end("Not found"); return; }
    const ext = path.extname(filePath).toLowerCase();
    const imgMimes = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml" };
    res.writeHead(200, { "Content-Type": imgMimes[ext] || "application/octet-stream", "Cache-Control": "no-store" });
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  if (req.method === "POST" && pathname === "/api/fs/save-upload") {
    const body = await readJson(req);
    const dataUrl = String(body.dataUrl || "");
    const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (!m) return sendJson(res, 400, { error: "Invalid image dataUrl" });
    const extMap = { "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp", "image/svg+xml": ".svg" };
    const ext = extMap[m[1]] || ".png";
    const safeName = String(body.name || "pasted-image").replace(/[^a-zA-Z0-9._-]/g, "_").replace(/\.[a-zA-Z0-9]+$/, "") + ext;
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const outPath = path.join(UPLOAD_DIR, `${Date.now()}-${safeName}`);
    fs.writeFileSync(outPath, Buffer.from(m[2], "base64"));
    return sendJson(res, 200, { ok: true, path: outPath, name: safeName, url: `/api/fs/raw?path=${encodeURIComponent(outPath)}` });
  }

  if (req.method === "POST" && pathname === "/api/fs/upload-file") {
    const body = await readJson(req);
    const dataUrl = String(body.dataUrl || "");
    const m = dataUrl.match(/^data:[^;]*;base64,(.+)$/);
    if (!m) return sendJson(res, 400, { error: "Invalid file dataUrl" });
    const safeName = String(body.name || "uploaded-file").replace(/[^a-zA-Z0-9._-]/g, "_");
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const outPath = path.join(UPLOAD_DIR, `${Date.now()}-${safeName}`);
    fs.writeFileSync(outPath, Buffer.from(m[1], "base64"));
    return sendJson(res, 200, { ok: true, path: outPath, name: safeName });
  }

  if (req.method === "GET" && pathname === "/api/browser-proxy") {
    const targetUrl = url.searchParams.get("url");
    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
      res.writeHead(400, { "Content-Type": "text/plain" });
      res.end("Invalid URL (must start with http:// or https://)");
      return;
    }
    try {
      const upstream = await fetch(targetUrl, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36" },
        redirect: "follow",
      });
      const contentType = upstream.headers.get("content-type") || "text/html; charset=utf-8";
      if (contentType.includes("text/html")) {
        let html = await upstream.text();
        const baseTag = `<base href="${upstream.url.replace(/"/g, "&quot;")}" target="_self">`;
        if (/<head[^>]*>/i.test(html)) {
          html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${baseTag}`);
        } else {
          html = baseTag + html;
        }
        res.writeHead(upstream.status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(html);
      } else {
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.writeHead(upstream.status, { "Content-Type": contentType });
        res.end(buf);
      }
    } catch (err) {
      res.writeHead(502, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<div style="font-family:sans-serif;padding:24px;color:#b91c1c;"><h3>Could not load page in-app</h3><p>${err.message}</p></div>`);
    }
    return;
  }

  if (req.method === "POST" && pathname === "/api/open-external") {
    const body = await readJson(req);
    const target = String(body.target || "").trim();
    if (!target) return sendJson(res, 400, { error: "target is required" });
    if (process.platform === "win32") {
      spawn("cmd", ["/c", "start", "", target], { windowsHide: true, detached: true, stdio: "ignore" }).unref();
    } else if (process.platform === "darwin") {
      spawn("open", [target], { detached: true, stdio: "ignore" }).unref();
    } else {
      spawn("xdg-open", [target], { detached: true, stdio: "ignore" }).unref();
    }
    return sendJson(res, 200, { ok: true });
  }

  sendJson(res, 404, { error: "Not found" });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${HOST}:${PORT}`);
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
      return;
    }
    if (lastPreviewPort && (url.pathname.startsWith("/_next/") || url.pathname.startsWith("/__nextjs") || url.pathname === "/favicon.ico")) {
      try {
        const pr = await fetch(`http://127.0.0.1:${lastPreviewPort}${url.pathname}${url.search}`, { headers: { accept: req.headers.accept || "*/*" } });
        const buf = Buffer.from(await pr.arrayBuffer());
        res.writeHead(pr.status, { "Content-Type": pr.headers.get("content-type") || "application/octet-stream", "Cache-Control": "no-store" });
        res.end(buf);
        return;
      } catch {}
    }
    if (url.pathname.startsWith("/preview/")) {
      // /preview/<base64url(projectDir)>/<file>
      const parts = url.pathname.slice("/preview/".length).split("/");
      const encodedRoot = parts.shift();
      const projectDir = Buffer.from(encodedRoot, "base64url").toString("utf8");
      const candidates = [
        path.join(projectDir, "app", "dist"),
        path.join(projectDir, "app", "build"),
        path.join(projectDir, "app", "out"),
        path.join(projectDir, "app", "public"),
        path.join(projectDir, "app", "src"),
        path.join(projectDir, "app"),
        path.join(projectDir, "dist"),
        path.join(projectDir, "build"),
        path.join(projectDir, "out"),
        projectDir,
      ];
      const serveRoot = candidates.find((dir) => fs.existsSync(path.join(dir, "index.html"))) || null;
      if (!serveRoot) {
        const appPkgDir = fs.existsSync(path.join(projectDir, "app", "package.json"))
          ? path.join(projectDir, "app")
          : (fs.existsSync(path.join(projectDir, "package.json")) ? projectDir : null);
        if (appPkgDir) {
          const dynPort = await ensureDynamicPreviewPort(appPkgDir);
          if (dynPort) {
            const subPath = parts.filter((p) => p !== "index.html").join("/");
            const targetUrl = `http://127.0.0.1:${dynPort}/${subPath}`;
            try {
              const pr = await fetch(targetUrl, { headers: { accept: req.headers.accept || "*/*" } });
              const buf = Buffer.from(await pr.arrayBuffer());
              res.writeHead(pr.status, {
                "Content-Type": pr.headers.get("content-type") || "text/html; charset=utf-8",
                "Cache-Control": "no-store",
              });
              res.end(buf);
              return;
            } catch {}
          }
        }
        res.writeHead(404); res.end(`Preview file not found in ${path.join(projectDir, "app")}`); return;
      }
      const rel = parts.join("/") || "index.html";
      const target = path.normalize(path.join(serveRoot, rel));
      if (!target.startsWith(path.normalize(serveRoot)) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        res.writeHead(404); res.end(`Preview file not found in ${serveRoot}`); return;
      }
      const ext = path.extname(target).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream", "Cache-Control": "no-store" });
      fs.createReadStream(target).pipe(res);
      return;
    }
    const relPath = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
    const safePath = path.normalize(path.join(PUBLIC_DIR, relPath));
    if (!safePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end("Forbidden"); return; }
    if (!fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) { res.writeHead(404); res.end("Not found"); return; }
    const ext = path.extname(safePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream", "Cache-Control": "no-store" });
    fs.createReadStream(safePath).pipe(res);
  } catch (err) {
    if (!res.headersSent) {
      sendJson(res, 500, { error: err.message || "Internal server error" });
    } else {
      const ct = String(res.getHeader("Content-Type") || "");
      if (ct.includes("text/event-stream")) {
        const msg = err.message || "Internal server error";
        try {
          res.write(`event: log\ndata: ${JSON.stringify({ stream: "stderr", text: `\nError: ${msg}\n` })}\n\n`);
          res.write(`event: done\ndata: ${JSON.stringify({ code: 1 })}\n\n`);
        } catch {}
      }
      res.end();
    }
  }
});

const previewServers = new Map();
let lastPreviewPort = null;

async function ensureDynamicPreviewPort(appDir) {
  const key = path.resolve(appDir);
  const existing = previewServers.get(key);
  if (existing && existing.port && !existing.exited) return existing.port;

  const pkgPath = path.join(key, "package.json");
  if (!fs.existsSync(pkgPath)) return null;
  const pkg = parseJsonSafe(fs.readFileSync(pkgPath, "utf8")) || {};
  const scripts = pkg.scripts || {};
  const hasNextBuild = fs.existsSync(path.join(key, ".next", "BUILD_ID"));
  const scriptName = hasNextBuild && scripts.start ? "start" : (scripts.dev ? "dev" : (scripts.start ? "start" : null));
  if (!scriptName) return null;

  const net = await import("node:net");
  const freePort = await new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });

  const isWin = process.platform === "win32";
  const npmArgs = ["run", scriptName, "--", "-p", String(freePort)];
  const child = spawn(isWin ? "npm.cmd" : "npm", npmArgs, {
    cwd: key,
    windowsHide: true,
    shell: isWin,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, PORT: String(freePort), HOSTNAME: "127.0.0.1" },
  });
  const entry = { port: freePort, child, exited: false };
  lastPreviewPort = freePort;
  child.on("close", () => { entry.exited = true; previewServers.delete(key); });
  previewServers.set(key, entry);

  // Wait up to 10s for port to accept connections
  for (let i = 0; i < 20; i++) {
    if (entry.exited) return null;
    try {
      const r = await fetch(`http://127.0.0.1:${freePort}/`);
      if (r.status < 500) return freePort;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  return freePort;
}

server.listen(PORT, HOST, () => {
  console.log(`ieGravity listening at http://${HOST}:${PORT}/`);
  console.log(`Using CLI: ${CLI_PATH || "NOT FOUND"}`);
  // Ensure custom AI providers (like iecloud ai) aren't blocked by v0.8.0's unknown-price $10 limit
  if (CLI_PATH) {
    runCli(["settings-set", "build.spending_limit_usd", "null"], { timeoutMs: 8000 }).catch(() => {});
  }
});
