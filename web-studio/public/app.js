const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const DEFAULT_SETTINGS = {
  uiMode: "simple",
  projectsDir: "C:\\Users\\hp\\Documents\\ieGravity",
  extraFolders: [],
  existingFiles: "ask",
  theme: "light",
  language: "system",
  uiScale: 100,
  rawStream: false,
  inspectionMode: "clean-room",
  ghidraMemory: "auto",
  rounds: 6,
  askFirst: true,
  autoMode: true,
  builderQuestions: "decide",
  runToStudy: false,
};

const state = {
  mainView: "make",
  recreateKind: "fresh",
  buildWith: localStorage.getItem("iegravity_build_with") || "auto",
  attachedFile: null,
  workFolder: "",
  workbenchOpen: false,
  currentJobId: null,
  abortController: null,
  activeBackend: localStorage.getItem("craft_studio_backend") || "",
  settings: { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem("craft_studio_settings") || "{}") },
};

function saveSettings(persistKey = null, persistVal = null) {
  localStorage.setItem("craft_studio_settings", JSON.stringify(state.settings));
  applySettingsToUi();
  if (persistKey) {
    fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: persistKey, value: persistVal }),
    }).catch(() => {});
  }
}

async function syncSettingsFromCli() {
  try {
    const res = await fetch("/api/settings");
    const data = await res.json();
    const s = data?.data?.settings;
    if (!s) return;
    if (typeof s.deep_mode === "boolean") state.settings.inspectionMode = s.deep_mode ? "deep" : "clean-room";
    if (s.mode) state.settings.uiMode = s.mode === "advanced" ? "advanced" : "simple";
    if (s.projects_dir) state.settings.projectsDir = s.projects_dir;
    if (Array.isArray(s.project_folders)) state.settings.extraFolders = s.project_folders;
    if (typeof s.ask_before_running === "boolean") state.settings.askFirst = s.ask_before_running;
    if (typeof s.auto_mode === "boolean") state.settings.autoMode = s.auto_mode;
    if (typeof s.runtime_study === "boolean") state.settings.runToStudy = s.runtime_study;
    if (s.build?.max_rounds) state.settings.rounds = s.build.max_rounds;
    localStorage.setItem("craft_studio_settings", JSON.stringify(state.settings));
    applySettingsToUi();
  } catch {}
}

function applySettingsToUi() {
  const s = state.settings;
  let effectiveTheme = s.theme;
  if (effectiveTheme === "system") {
    effectiveTheme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  document.documentElement.setAttribute("data-theme", effectiveTheme);
  document.documentElement.style.fontSize = `${(14 * s.uiScale) / 100}px`;

  const isDeep = s.inspectionMode === "deep";
  const pill = $("#titlebar-mode-pill");
  pill.classList.toggle("deep", isDeep);
  $("#titlebar-mode-icon").innerHTML = isDeep
    ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>'
    : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>';
  $("#titlebar-mode-label").textContent = isDeep ? "Deep" : "Clean room";

  const isAdv = s.uiMode === "advanced";
  $("#titlebar-adv-controls").classList.toggle("hidden", !isAdv);
  $("#open-workbench-btn").classList.toggle("hidden", !isAdv);

  $$("[data-ui-mode]").forEach((b) => b.classList.toggle("active", b.dataset.uiMode === s.uiMode));
  $$("[data-closeness]").forEach((c) => c.classList.toggle("active", c.dataset.closeness === s.inspectionMode));

  $("#look-cleanroom-gate").classList.toggle("hidden", isDeep);
  $("#look-deep-panel").classList.toggle("hidden", !isDeep);

  $$("[data-setting-seg]").forEach((group) => {
    const key = group.dataset.settingSeg;
    group.querySelectorAll(".seg-btn").forEach((btn) => btn.classList.toggle("active", btn.dataset.val === s[key]));
  });
  $("#projects-dir-display").textContent = s.projectsDir;
  $("#make-save-path").textContent = `a new folder in ${s.projectsDir}`;
  $("#setting-ui-scale").value = s.uiScale;
  $("#ui-scale-badge").textContent = `${s.uiScale}%`;
  $("#setting-existing-files").value = s.existingFiles;
  $("#setting-language").value = s.language;
  $("#setting-raw-stream").checked = s.rawStream;
  $("#build-rounds").value = s.rounds;
  $("#safety-ask-first").checked = s.askFirst;
  $("#safety-auto-mode").checked = s.autoMode;
  $("#safety-run-to-study").checked = s.runToStudy;

  const extraList = $("#extra-folders-list");
  extraList.innerHTML = "";
  s.extraFolders.forEach((f, idx) => {
    const chip = document.createElement("div");
    chip.className = "extra-folder-chip";
    chip.innerHTML = `<span>${escapeHtml(f)}</span><button class="icon-close-btn">✕</button>`;
    chip.querySelector("button").addEventListener("click", () => {
      s.extraFolders.splice(idx, 1);
      saveSettings("project_folders", s.extraFolders);
    });
    extraList.appendChild(chip);
  });
}

// Title bar controls
$("#titlebar-mode-pill").addEventListener("click", () => {
  const next = state.settings.inspectionMode === "deep" ? "clean-room" : "deep";
  state.settings.inspectionMode = next;
  saveSettings("deep_mode", next === "deep");
  appendWbLog(next === "deep" ? "Deep mode on" : "Clean room on");
});
$$("[data-ui-mode]").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.settings.uiMode = btn.dataset.uiMode;
    saveSettings("mode", btn.dataset.uiMode === "advanced" ? "advanced" : "beginner");
  });
});
$("#titlebar-ai-pill").addEventListener("click", (e) => {
  e.stopPropagation();
  $("#help-popover").classList.add("hidden");
  $("#ai-popover").classList.toggle("hidden");
});
$("#ai-setup-brain-btn").addEventListener("click", () => {
  $("#ai-popover").classList.add("hidden");
  openSettings("ai");
});
$("#titlebar-settings-icon").addEventListener("click", () => openSettings("general"));
$("#open-settings-btn").addEventListener("click", () => openSettings("general"));

$("#titlebar-help-btn").addEventListener("click", (e) => {
  e.stopPropagation();
  $("#ai-popover").classList.add("hidden");
  $("#help-popover").classList.toggle("hidden");
});
document.addEventListener("click", () => {
  $("#help-popover").classList.add("hidden");
  $("#ai-popover").classList.add("hidden");
  $("#ctx-popover").classList.add("hidden");
  $("#proj-settings-popover").classList.add("hidden");
});

// Plugins button in sidebar
$("#open-plugins-btn").addEventListener("click", () => openSettings("plugins"));

// Create New Project folder button & Projects Settings popover
$("#create-project-folder-btn").addEventListener("click", async () => {
  const folder = await pickNativeFolder(state.settings.projectsDir);
  if (folder) {
    state.workFolder = folder;
    state.activeProjectPath = folder;
    $("#work-folder-label").textContent = folder;
    switchMainView("work");
    loadProjects();
  }
});

$("#projects-settings-btn").addEventListener("click", (e) => {
  e.stopPropagation();
  const pop = $("#proj-settings-popover");
  const rect = e.currentTarget.getBoundingClientRect();
  pop.style.top = `${rect.bottom + 6}px`;
  pop.style.left = `${Math.max(12, rect.left)}px`;
  pop.style.right = "auto";
  $("#ctx-popover").classList.add("hidden");
  pop.classList.toggle("hidden");
});
$("#proj-settings-popover").addEventListener("click", (e) => e.stopPropagation());
$("#pset-groupby").addEventListener("change", loadProjects);
$("#pset-sortby").addEventListener("change", loadProjects);
$("#pset-mark-read").addEventListener("click", () => {
  $("#proj-settings-popover").classList.add("hidden");
});

// + Add Context popover across all chat inputs
let activeCtxTextareaId = "make-prompt";
$$(".ctx-plus-btn").forEach((btn) => {
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    activeCtxTextareaId = btn.dataset.ctxTarget;
    const pop = $("#ctx-popover");
    const rect = btn.getBoundingClientRect();
    pop.style.left = `${rect.left}px`;
    pop.style.top = `${Math.max(10, rect.top - 225)}px`;
    pop.style.right = "auto";
    $("#proj-settings-popover").classList.add("hidden");
    pop.classList.toggle("hidden");
  });
});

function insertIntoActivePrompt(text) {
  const ta = $(`#${activeCtxTextareaId}`);
  if (!ta) return;
  const prefix = ta.value && !ta.value.endsWith(" ") && !ta.value.endsWith("\n") ? " " : "";
  ta.value += prefix + text;
  ta.focus();
}

$$("#ctx-popover [data-ctx-action]").forEach((item) => {
  item.addEventListener("click", async () => {
    const act = item.dataset.ctxAction;
    $("#ctx-popover").classList.add("hidden");
    if (act === "files") {
      const filePath = await pickNativeFile();
      if (filePath) {
        const fileName = filePath.split(/[\\/]/).pop();
        const isImg = /\.(png|jpe?g|gif|webp|svg)$/i.test(fileName);
        if (activeCtxTextareaId === "make-prompt") {
          state.attachedFile = { name: fileName, path: filePath };
          const pill = $("#make-file-name");
          if (pill) {
            pill.textContent = `📎 ${filePath}`;
            pill.classList.remove("hidden");
          }
        }
        addChatAttachment(activeCtxTextareaId, {
          name: fileName,
          path: filePath,
          previewUrl: isImg ? `/api/fs/raw?path=${encodeURIComponent(filePath)}` : "",
          isImage: isImg,
        });
      }
    } else if (act === "folder") {
      const folder = await pickNativeFolder(state.settings.projectsDir);
      if (folder) {
        if (activeCtxTextareaId === "work-prompt") {
          state.workFolder = folder;
          $("#work-folder-label").textContent = folder;
        }
        insertIntoActivePrompt(`[folder: ${folder}] `);
      }
    } else if (act === "mentions") {
      insertIntoActivePrompt("@");
    } else if (act === "actions") {
      if (state.workbenchOpen) openCmdPalette();
      else insertIntoActivePrompt("/btw ");
    } else if (act === "browser") {
      const u = prompt("Enter website URL or browser endpoint:", "https://");
      if (u && u.trim()) {
        if (activeCtxTextareaId === "make-prompt") {
          setRecreateKind("website");
          $("#make-website-url").value = u.trim();
        }
        insertIntoActivePrompt(`[url: ${u.trim()}] `);
      }
    } else if (act === "drive") {
      openSettings("plugins");
    }
  });
});
$("#check-updates-btn").addEventListener("click", () => {
  $("#help-popover").classList.add("hidden");
  alert("You are running ieGravity Studio.");
});

// Sidebar & Projects
$("#collapse-sidebar-btn").addEventListener("click", () => {
  const collapsed = $("#main-sidebar").classList.toggle("collapsed");
  $("#collapse-sidebar-btn").textContent = collapsed ? "›" : "‹";
});
$("#new-project-btn").addEventListener("click", () => { closeWorkbench(); switchMainView("make"); });
$("#refresh-projects-btn").addEventListener("click", loadProjects);

function getPinnedProjects() {
  try { return JSON.parse(localStorage.getItem("iegravity_pinned_projects") || "[]"); } catch { return []; }
}
function isProjectPinned(pPath) {
  return Boolean(pPath && getPinnedProjects().includes(pPath));
}
function updatePinButtonUi(pPath) {
  const btn = $("#proj-pin-btn");
  if (!btn) return;
  const pinned = isProjectPinned(pPath);
  btn.innerHTML = `<span class="pr-icon ui-icon" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="${pinned ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="17" x2="12" y2="22"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"/></svg></span><span class="pr-label">${pinned ? "Pinned (Unpin)" : "Pin this build"}</span>`;
  btn.title = pinned ? "Pinned (Click to unpin)" : "Pin this build";
}

function showInAppDialog({ title = "Confirm", message = "", inputValue = null, confirmText = "OK", danger = false }) {
  return new Promise((resolve) => {
    const modal = $("#app-dialog-modal");
    const titleEl = $("#app-dialog-title");
    const msgEl = $("#app-dialog-msg");
    const inputEl = $("#app-dialog-input");
    const okBtn = $("#app-dialog-confirm");
    const cancelBtn = $("#app-dialog-cancel");
    const closeBtn = $("#app-dialog-close");

    titleEl.textContent = title;
    msgEl.textContent = message;
    msgEl.classList.toggle("hidden", !message);

    const hasInput = inputValue !== null && inputValue !== undefined;
    inputEl.classList.toggle("hidden", !hasInput);
    inputEl.value = hasInput ? String(inputValue) : "";

    okBtn.textContent = confirmText;
    okBtn.className = danger ? "btn-primary" : "btn-primary";
    okBtn.style.background = danger ? "#dc2626" : "";

    const cleanup = (val) => {
      modal.classList.add("hidden");
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      closeBtn.onclick = null;
      inputEl.onkeydown = null;
      resolve(val);
    };

    okBtn.onclick = () => cleanup(hasInput ? inputEl.value : true);
    cancelBtn.onclick = () => cleanup(null);
    closeBtn.onclick = () => cleanup(null);
    inputEl.onkeydown = (e) => {
      if (e.key === "Enter") { e.preventDefault(); cleanup(inputEl.value); }
      else if (e.key === "Escape") cleanup(null);
    };

    modal.classList.remove("hidden");
    if (hasInput) { inputEl.focus(); inputEl.select(); }
    else okBtn.focus();
  });
}

async function loadProjects() {
  try {
    const res = await fetch("/api/projects");
    const data = await res.json();
    const list = $("#projects-list");
    const projects = Array.isArray(data.projects) ? data.projects : [];
    const pinnedSet = new Set(getPinnedProjects());
    projects.sort((a, b) => (pinnedSet.has(b.path) ? 1 : 0) - (pinnedSet.has(a.path) ? 1 : 0));
    if (projects.length === 0) {
      list.innerHTML = `<div class="sidebar-empty">Nothing made yet. What you make shows up here.</div>`;
      return;
    }
    list.innerHTML = "";
    projects.forEach((p) => {
      const row = document.createElement("div");
      row.className = "project-row";
      const btn = document.createElement("button");
      btn.className = "project-item";
      btn.title = p.path;
      const iconSvg = pinnedSet.has(p.path)
        ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><line x1="12" y1="17" x2="12" y2="22"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"/></svg>'
        : p.sessionKind === "workbench"
        ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>'
        : p.sessionKind === "chat"
        ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>'
        : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>';
      btn.innerHTML = `${iconSvg}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(p.name)}</span>`;
      btn.addEventListener("click", async () => {
        if (p.sessionKind === "workbench") {
          await openExistingWorkbenchChat(p);
        } else if (p.hasCraftJson || p.hasChatHistory || localStorage.getItem(`iegravity_proj_${p.path}`)) {
          await openExistingProjectView(p);
        } else {
          state.workFolder = p.path;
          state.activeProjectPath = p.path;
          $("#work-folder-label").textContent = p.path;
          switchMainView("work");
        }
      });
      const delBtn = document.createElement("button");
      delBtn.className = "project-del-btn";
      delBtn.title = `Delete ${p.name}`;
      delBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
      delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        await deleteProjectByPath(p.path, p.name);
      });
      row.appendChild(btn);
      row.appendChild(delBtn);
      list.appendChild(row);
    });
  } catch {}
}

function switchMainView(view) {
  state.mainView = view;
  $$("#main-nav-seg .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.mainView === view));
  $$(".main-view").forEach((v) => v.classList.toggle("active", v.id === `view-${view}`));
  $(".workspace-topbar").classList.toggle("hidden", view === "project");
}
$$("#main-nav-seg .seg-btn").forEach((b) => b.addEventListener("click", () => switchMainView(b.dataset.mainView)));

// Native Pickers
async function pickNativeFolder(initialDir = "") {
  const res = await fetch("/api/pick-folder", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ initialDir }),
  });
  const data = await res.json();
  if (data.ok) return data.path;
  if (data.headless) {
    const val = await showInAppDialog({
      title: "Choose project folder",
      message: "Enter a folder path on the server:",
      inputValue: initialDir || data.defaultDir || state.settings.projectsDir || "/data/projects",
      confirmText: "Select",
    });
    return val ? val.trim() : null;
  }
  return null;
}

async function pickNativeFile(initialDir = "") {
  const res = await fetch("/api/pick-file", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ initialDir }),
  });
  const data = await res.json();
  if (data.ok) return data.path;
  if (data.headless) {
    return new Promise((resolve) => {
      const inp = document.createElement("input");
      inp.type = "file";
      inp.onchange = () => {
        const f = inp.files?.[0];
        if (!f) return resolve(null);
        const reader = new FileReader();
        reader.onload = async () => {
          const up = await (await fetch("/api/fs/upload-file", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: f.name, dataUrl: reader.result }),
          })).json();
          resolve(up.ok ? up.path : null);
        };
        reader.readAsDataURL(f);
      };
      inp.click();
    });
  }
  return null;
}

// Make view
function setRecreateKind(kind) {
  state.recreateKind = kind;
  $$("#recreate-grid .choice-card").forEach((c) => c.classList.toggle("active", c.dataset.kind === kind));
  $("#make-website-box").classList.toggle("hidden", kind !== "website");
  const isFileKind = kind === "app" || kind === "game";
  $("#make-file-box").classList.toggle("hidden", !isFileKind);
  if (kind === "app") $("#make-file-label").textContent = "Attach app file from your PC:";
  if (kind === "game") $("#make-file-label").textContent = "Attach game file from your PC:";
  const promptEl = $("#make-prompt");
  if (promptEl) {
    if (kind === "video") {
      promptEl.placeholder = "For example: a 30s 9:16 animated promo reel for my shoe store with kinetic captions";
      setSelectedFramework("ReelFactory / Remotion");
    } else if (kind === "automation") {
      promptEl.placeholder = "For example: check my website every morning at 8am and log a summary";
    } else {
      promptEl.placeholder = "For example: a website for my bakery";
    }
  }
}

$$("#recreate-grid .choice-card").forEach((card) => {
  card.addEventListener("click", async () => {
    const kind = card.dataset.kind;
    setRecreateKind(kind);
    if (kind === "app" || kind === "game") {
      const filePath = await pickNativeFile();
      if (filePath) {
        state.attachedFile = { name: filePath.split(/[\\/]/).pop(), path: filePath };
        const pill = $("#make-file-name");
        pill.textContent = `📎 ${filePath}`;
        pill.classList.remove("hidden");
      }
    }
  });
});

$("#make-file-pick-btn").addEventListener("click", async () => {
  const filePath = await pickNativeFile();
  if (filePath) {
    state.attachedFile = { name: filePath.split(/[\\/]/).pop(), path: filePath };
    const pill = $("#make-file-name");
    pill.textContent = `📎 ${filePath}`;
    pill.classList.remove("hidden");
  }
});

$$("[data-closeness]").forEach((card) => {
  card.addEventListener("click", () => {
    state.settings.inspectionMode = card.dataset.closeness;
    saveSettings("deep_mode", card.dataset.closeness === "deep");
  });
});

$$(".idea-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    $("#make-prompt").value = chip.dataset.idea;
  });
});

const FRAMEWORK_SVG = {
  auto: '<svg viewBox="0 0 24 24" fill="#2563eb" aria-hidden="true"><path d="M12 2l2.2 6.6L21 11l-6.8 2.4L12 20l-2.2-6.6L3 11l6.8-2.4L12 2z"/></svg>',
  "Next.js": '<svg viewBox="0 0 24 24" fill="#000000" aria-hidden="true"><path d="M18.665 21.978C16.758 23.255 14.465 24 12 24 5.377 24 0 18.623 0 12S5.377 0 12 0s12 5.377 12 12c0 3.583-1.574 6.801-4.067 9.001L9.219 7.2H7.2v9.596h1.615V9.251l9.85 12.727Zm-3.332-8.533 1.6 2.061V7.2h-1.6v6.245Z"/></svg>',
  react: '<svg viewBox="0 0 24 24" fill="#61DAFB" aria-hidden="true"><path d="M14.23 12.004a2.236 2.236 0 0 1-2.235 2.236 2.236 2.236 0 0 1-2.236-2.236 2.236 2.236 0 0 1 2.235-2.236 2.236 2.236 0 0 1 2.236 2.236zm2.648-10.69c-1.346 0-3.107.96-4.888 2.622-1.78-1.653-3.542-2.602-4.887-2.602-.41 0-.783.093-1.106.278-1.375.793-1.683 3.264-.973 6.365C1.98 8.917 0 10.42 0 12.004c0 1.59 1.99 3.097 5.043 4.03-.704 3.113-.39 5.588.988 6.38.32.187.69.275 1.102.275 1.345 0 3.107-.96 4.888-2.624 1.78 1.654 3.542 2.603 4.887 2.603.41 0 .783-.09 1.106-.275 1.374-.792 1.683-3.263.973-6.365C22.02 15.096 24 13.59 24 12.004c0-1.59-1.99-3.097-5.043-4.032.704-3.11.39-5.587-.988-6.38-.318-.184-.688-.277-1.092-.278zm-.005 1.09v.006c.225 0 .406.044.558.127.666.382.955 1.835.73 3.704-.054.46-.142.945-.25 1.44-.96-.236-2.006-.417-3.107-.534-.66-.905-1.345-1.727-2.035-2.447 1.592-1.48 3.087-2.292 4.105-2.295zm-9.77.02c1.012 0 2.514.808 4.11 2.28-.686.72-1.37 1.537-2.02 2.442-1.107.117-2.154.298-3.113.538-.112-.49-.195-.964-.254-1.42-.23-1.868.054-3.32.714-3.707.19-.09.4-.127.563-.132zm4.882 3.05c.455.468.91.992 1.36 1.564-.44-.02-.89-.034-1.345-.034-.46 0-.915.01-1.36.034.44-.572.895-1.096 1.345-1.565zM12 8.1c.74 0 1.477.034 2.202.093.406.582.802 1.203 1.183 1.86.372.64.71 1.29 1.018 1.946-.308.655-.646 1.31-1.013 1.95-.38.66-.773 1.288-1.18 1.87-.728.063-1.466.098-2.21.098-.74 0-1.477-.035-2.202-.093-.406-.582-.802-1.204-1.183-1.86-.372-.64-.71-1.29-1.018-1.946.303-.657.646-1.313 1.013-1.954.38-.66.773-1.286 1.18-1.868.728-.064 1.466-.098 2.21-.098zm-3.635.254c-.24.377-.48.763-.704 1.16-.225.39-.435.782-.635 1.174-.265-.656-.49-1.31-.676-1.947.64-.15 1.315-.283 2.015-.386zm7.26 0c.695.103 1.365.23 2.006.387-.18.632-.405 1.282-.66 1.933-.2-.39-.41-.783-.64-1.174-.225-.392-.465-.774-.705-1.146zm3.063.675c.484.15.944.317 1.375.498 1.732.74 2.852 1.708 2.852 2.476-.005.768-1.125 1.74-2.857 2.475-.42.18-.88.342-1.355.493-.28-.958-.646-1.956-1.1-2.98.45-1.017.81-2.01 1.085-2.964zm-13.395.004c.278.96.645 1.957 1.1 2.98-.45 1.017-.812 2.01-1.086 2.964-.484-.15-.944-.318-1.37-.5-1.732-.737-2.852-1.706-2.852-2.474 0-.768 1.12-1.742 2.852-2.476.42-.18.88-.342 1.356-.494zm11.678 4.28c.265.657.49 1.312.676 1.948-.64.157-1.316.29-2.016.39.24-.375.48-.762.705-1.158.225-.39.435-.788.636-1.18zm-9.945.02c.2.392.41.783.64 1.175.23.39.465.772.705 1.143-.695-.102-1.365-.23-2.006-.386.18-.63.406-1.282.66-1.933zM17.92 16.32c.112.493.2.968.254 1.423.23 1.868-.054 3.32-.714 3.708-.147.09-.338.128-.563.128-1.012 0-2.514-.807-4.11-2.28.686-.72 1.37-1.536 2.02-2.44 1.107-.118 2.154-.3 3.113-.54zm-11.83.01c.96.234 2.006.415 3.107.532.66.905 1.345 1.727 2.035 2.446-1.595 1.483-3.092 2.295-4.11 2.295-.22-.005-.406-.05-.553-.132-.666-.38-.955-1.834-.73-3.703.054-.46.142-.944.25-1.438zm4.56.64c.44.02.89.034 1.345.034.46 0 .915-.01 1.36-.034-.44.572-.895 1.095-1.345 1.565-.455-.47-.91-.993-1.36-1.565z"/></svg>',
  typescript: '<svg viewBox="0 0 24 24" fill="#3178C6" aria-hidden="true"><path d="M1.125 0C.502 0 0 .502 0 1.125v21.75C0 23.498.502 24 1.125 24h21.75c.623 0 1.125-.502 1.125-1.125V1.125C24 .502 23.498 0 22.875 0zm17.363 9.75c.612 0 1.154.037 1.627.111a6.38 6.38 0 0 1 1.306.34v2.458a3.95 3.95 0 0 0-.643-.361 5.093 5.093 0 0 0-.717-.26 5.453 5.453 0 0 0-1.426-.2c-.3 0-.573.028-.819.086a2.1 2.1 0 0 0-.623.242c-.17.104-.3.229-.393.374a.888.888 0 0 0-.14.49c0 .196.053.373.156.529.104.156.252.304.443.444s.423.276.696.41c.273.135.582.274.926.416.47.197.892.407 1.266.628.374.222.695.473.963.753.268.279.472.598.614.957.142.359.214.776.214 1.253 0 .657-.125 1.21-.373 1.656a3.033 3.033 0 0 1-1.012 1.085 4.38 4.38 0 0 1-1.487.596c-.566.12-1.163.18-1.79.18a9.916 9.916 0 0 1-1.84-.164 5.544 5.544 0 0 1-1.512-.493v-2.63a5.033 5.033 0 0 0 3.237 1.2c.333 0 .624-.03.872-.09.249-.06.456-.144.623-.25.166-.108.29-.234.373-.38a1.023 1.023 0 0 0-.074-1.089 2.12 2.12 0 0 0-.537-.5 5.597 5.597 0 0 0-.807-.444 27.72 27.72 0 0 0-1.007-.436c-.918-.383-1.602-.852-2.053-1.405-.45-.553-.676-1.222-.676-2.005 0-.614.123-1.141.369-1.582.246-.441.58-.804 1.004-1.089a4.494 4.494 0 0 1 1.47-.629 7.536 7.536 0 0 1 1.77-.201zm-15.113.188h9.563v2.166H9.506v9.646H6.789v-9.646H3.375z"/></svg>',
  html5: '<svg viewBox="0 0 24 24" fill="#E34F26" aria-hidden="true"><path d="M1.5 0h21l-1.91 21.563L11.977 24l-8.564-2.438L1.5 0zm7.031 9.75l-.232-2.718 10.059.003.23-2.622L5.412 4.41l.698 8.01h9.126l-.326 3.426-2.91.804-2.955-.81-.188-2.11H6.248l.33 4.171L12 19.351l5.379-1.443.744-8.157H8.531z"/></svg>',
  vue: '<svg viewBox="0 0 24 24" fill="#4FC08D" aria-hidden="true"><path d="M24,1.61H14.06L12,5.16,9.94,1.61H0L12,22.39ZM12,14.08,5.16,2.23H9.59L12,6.41l2.41-4.18h4.43Z"/></svg>',
  svelte: '<svg viewBox="0 0 24 24" fill="#FF3E00" aria-hidden="true"><path d="M10.354 21.125a4.44 4.44 0 0 1-4.765-1.767 4.109 4.109 0 0 1-.703-3.107 3.898 3.898 0 0 1 .134-.522l.105-.321.287.21a7.21 7.21 0 0 0 2.186 1.092l.208.063-.02.208a1.253 1.253 0 0 0 .226.83 1.337 1.337 0 0 0 1.435.533 1.231 1.231 0 0 0 .343-.15l5.59-3.562a1.164 1.164 0 0 0 .524-.778 1.242 1.242 0 0 0-.211-.937 1.338 1.338 0 0 0-1.435-.533 1.23 1.23 0 0 0-.343.15l-2.133 1.36a4.078 4.078 0 0 1-1.135.499 4.44 4.44 0 0 1-4.765-1.766 4.108 4.108 0 0 1-.702-3.108 3.855 3.855 0 0 1 1.742-2.582l5.589-3.563a4.072 4.072 0 0 1 1.135-.499 4.44 4.44 0 0 1 4.765 1.767 4.109 4.109 0 0 1 .703 3.107 3.943 3.943 0 0 1-.134.522l-.105.321-.286-.21a7.204 7.204 0 0 0-2.187-1.093l-.208-.063.02-.207a1.255 1.255 0 0 0-.226-.831 1.337 1.337 0 0 0-1.435-.532 1.231 1.231 0 0 0-.343.15L8.62 9.368a1.162 1.162 0 0 0-.524.778 1.24 1.24 0 0 0 .211.937 1.338 1.338 0 0 0 1.435.533 1.235 1.235 0 0 0 .344-.151l2.132-1.36a4.067 4.067 0 0 1 1.135-.498 4.44 4.44 0 0 1 4.765 1.766 4.108 4.108 0 0 1 .702 3.108 3.857 3.857 0 0 1-1.742 2.583l-5.589 3.562a4.072 4.072 0 0 1-1.135.499m10.358-17.95C18.484-.015 14.082-.96 10.9 1.068L5.31 4.63a6.412 6.412 0 0 0-2.896 4.295 6.753 6.753 0 0 0 .666 4.336 6.43 6.43 0 0 0-.96 2.396 6.833 6.833 0 0 0 1.168 5.167c2.229 3.19 6.63 4.135 9.812 2.108l5.59-3.562a6.41 6.41 0 0 0 2.896-4.295 6.756 6.756 0 0 0-.665-4.336 6.429 6.429 0 0 0 .958-2.396 6.831 6.831 0 0 0-1.167-5.168Z"/></svg>',
  astro: '<svg viewBox="0 0 24 24" fill="#BC52EE" aria-hidden="true"><path d="M8.358 20.162c-1.186-1.07-1.532-3.316-1.038-4.944.856 1.026 2.043 1.352 3.272 1.535 1.897.283 3.76.177 5.522-.678.202-.098.388-.229.608-.36.166.473.209.95.151 1.437-.14 1.185-.738 2.1-1.688 2.794-.38.277-.782.525-1.175.787-1.205.804-1.531 1.747-1.078 3.119l.044.148a3.158 3.158 0 0 1-1.407-1.188 3.31 3.31 0 0 1-.544-1.815c-.004-.32-.004-.642-.048-.958-.106-.769-.472-1.113-1.161-1.133-.707-.02-1.267.411-1.415 1.09-.012.053-.028.104-.045.165h.002zm-5.961-4.445s3.24-1.575 6.49-1.575l2.451-7.565c.092-.366.36-.614.662-.614.302 0 .57.248.662.614l2.45 7.565c3.85 0 6.491 1.575 6.491 1.575L16.088.727C15.93.285 15.663 0 15.303 0H8.697c-.36 0-.615.285-.784.727l-5.516 14.99z"/></svg>',
  angular: '<svg viewBox="0 0 24 24" fill="#DD0031" aria-hidden="true"><path d="M16.712 17.711H7.288l-1.204 2.916L12 24l5.916-3.373-1.204-2.916ZM14.692 0l7.832 16.855.814-12.856L14.692 0ZM9.308 0 .662 3.999l.814 12.856L9.308 0Zm-.405 13.93h6.198L12 6.396 8.903 13.93Z"/></svg>',
  nodejs: '<svg viewBox="0 0 24 24" fill="#5FA04E" aria-hidden="true"><path d="M11.998,24c-0.321,0-0.641-0.084-0.922-0.247l-2.936-1.737c-0.438-0.245-0.224-0.332-0.08-0.383 c0.585-0.203,0.703-0.25,1.328-0.604c0.065-0.037,0.151-0.023,0.218,0.017l2.256,1.339c0.082,0.045,0.197,0.045,0.272,0l8.795-5.076 c0.082-0.047,0.134-0.141,0.134-0.238V6.921c0-0.099-0.053-0.192-0.137-0.242l-8.791-5.072c-0.081-0.047-0.189-0.047-0.271,0 L3.075,6.68C2.99,6.729,2.936,6.825,2.936,6.921v10.15c0,0.097,0.054,0.189,0.139,0.235l2.409,1.392 c1.307,0.654,2.108-0.116,2.108-0.89V7.787c0-0.142,0.114-0.253,0.256-0.253h1.115c0.139,0,0.255,0.112,0.255,0.253v10.021 c0,1.745-0.95,2.745-2.604,2.745c-0.508,0-0.909,0-2.026-0.551L2.28,18.675c-0.57-0.329-0.922-0.945-0.922-1.604V6.921 c0-0.659,0.353-1.275,0.922-1.603l8.795-5.082c0.557-0.315,1.296-0.315,1.848,0l8.794,5.082c0.57,0.329,0.924,0.944,0.924,1.603 v10.15c0,0.659-0.354,1.273-0.924,1.604l-8.794,5.078C12.643,23.916,12.324,24,11.998,24z"/></svg>',
  python: '<svg viewBox="0 0 24 24" fill="#3776AB" aria-hidden="true"><path d="M11.858 0c-.978.005-1.913.088-2.736.234C6.7.662 6.26 1.558 6.26 3.21v2.182h5.725v.727H4.111c-1.664 0-3.121 1-3.577 2.903-.526 2.181-.549 3.542 0 5.82.407 1.694 1.379 2.902 3.043 2.902h1.969v-2.616c0-1.89 1.635-3.557 3.576-3.557h5.72c1.591 0 2.862-1.31 2.862-2.91v-5.45c0-1.553-1.309-2.718-2.863-2.977A18 18 0 0 0 11.858 0M8.762 1.755c.591 0 1.074.491 1.074 1.095 0 .601-.483 1.087-1.074 1.087A1.08 1.08 0 0 1 7.688 2.85c0-.604.48-1.095 1.074-1.095m9.656 4.364v2.543c0 1.971-1.671 3.63-3.577 3.63H9.122c-1.566 0-2.862 1.34-2.862 2.91v5.452c0 1.551 1.349 2.464 2.862 2.91 1.813.532 3.55.628 5.72 0 1.44-.418 2.862-1.258 2.862-2.91V18.47h-5.719v-.727h8.582c1.664 0 2.284-1.16 2.862-2.903.598-1.793.573-3.518 0-5.819-.41-1.656-1.196-2.903-2.862-2.903zm-3.216 13.807a1.08 1.08 0 0 1 1.074 1.088c0 .604-.48 1.094-1.074 1.094-.592 0-1.075-.49-1.075-1.094 0-.601.483-1.088 1.075-1.088"/></svg>',
  flask: '<svg viewBox="0 0 24 24" fill="#000000" aria-hidden="true"><path d="M10.773 2.878c-.013 1.434.322 4.624.445 5.734l-8.558 3.83c-.56-.959-.98-2.304-1.237-3.38l-.06.027c-.205.09-.406.053-.494-.088l-.011-.018-.82-1.506c-.058-.105-.05-.252.024-.392a.78.78 0 0 1 .358-.331l9.824-4.207c.146-.064.299-.063.4.004.106.062.127.128.13.327Zm.68 7c.523 1.97.675 2.412.832 2.818l-7.263 3.7a19.35 19.35 0 0 1-1.81-2.83l8.24-3.689Zm12.432 8.786h.003c.283.402-.047.657-.153.698l-.947.37c.037.125.035.319-.217.414l-.736.287c-.229.09-.398-.059-.42-.2l-.025-.125c-4.427 1.784-7.94 1.685-10.696.647-1.981-.745-3.576-1.983-4.846-3.379l6.948-3.54c.721 1.431 1.586 2.454 2.509 3.178 2.086 1.638 4.415 1.712 5.793 1.563l-.047-.233c-.015-.077.007-.135.086-.165l.734-.288a.302.302 0 0 1 .342.086l.748-.288a.306.306 0 0 1 .341.086l.583.89Z"/></svg>',
  rust: '<svg viewBox="0 0 24 24" fill="#000000" aria-hidden="true"><path d="M23.8346 11.7033l-1.0073-.6236a13.7268 13.7268 0 00-.0283-.2936l.8656-.8069a.3483.3483 0 00-.1154-.578l-1.1066-.414a8.4958 8.4958 0 00-.087-.2856l.6904-.9587a.3462.3462 0 00-.2257-.5446l-1.1663-.1894a9.3574 9.3574 0 00-.1407-.2622l.49-1.0761a.3437.3437 0 00-.0274-.3361.3486.3486 0 00-.3006-.154l-1.1845.0416a6.7444 6.7444 0 00-.1873-.2268l.2723-1.153a.3472.3472 0 00-.417-.4172l-1.1532.2724a14.0183 14.0183 0 00-.2278-.1873l.0415-1.1845a.3442.3442 0 00-.49-.328l-1.076.491c-.0872-.0476-.1742-.0952-.2623-.1407l-.1903-1.1673A.3483.3483 0 0016.256.955l-.9597.6905a8.4867 8.4867 0 00-.2855-.086l-.414-1.1066a.3483.3483 0 00-.5781-.1154l-.8069.8666a9.2936 9.2936 0 00-.2936-.0284L12.2946.1683a.3462.3462 0 00-.5892 0l-.6236 1.0073a13.7383 13.7383 0 00-.2936.0284L9.9803.3374a.3462.3462 0 00-.578.1154l-.4141 1.1065c-.0962.0274-.1903.0567-.2855.086L7.744.955a.3483.3483 0 00-.5447.2258L7.009 2.348a9.3574 9.3574 0 00-.2622.1407l-1.0762-.491a.3462.3462 0 00-.49.328l.0416 1.1845a7.9826 7.9826 0 00-.2278.1873L3.8413 3.425a.3472.3472 0 00-.4171.4171l.2713 1.1531c-.0628.075-.1255.1509-.1863.2268l-1.1845-.0415a.3462.3462 0 00-.328.49l.491 1.0761a9.167 9.167 0 00-.1407.2622l-1.1662.1894a.3483.3483 0 00-.2258.5446l.6904.9587a13.303 13.303 0 00-.087.2855l-1.1065.414a.3483.3483 0 00-.1155.5781l.8656.807a9.2936 9.2936 0 00-.0283.2935l-1.0073.6236a.3442.3442 0 000 .5892l1.0073.6236c.008.0982.0182.1964.0283.2936l-.8656.8079a.3462.3462 0 00.1155.578l1.1065.4141c.0273.0962.0567.1914.087.2855l-.6904.9587a.3452.3452 0 00.2268.5447l1.1662.1893c.0456.088.0922.1751.1408.2622l-.491 1.0762a.3462.3462 0 00.328.49l1.1834-.0415c.0618.0769.1235.1528.1873.2277l-.2713 1.1541a.3462.3462 0 00.4171.4161l1.153-.2713c.075.0638.151.1255.2279.1863l-.0415 1.1845a.3442.3442 0 00.49.327l1.0761-.49c.087.0486.1741.0951.2622.1407l.1903 1.1662a.3483.3483 0 00.5447.2268l.9587-.6904a9.299 9.299 0 00.2855.087l.414 1.1066a.3452.3452 0 00.5781.1154l.8079-.8656c.0972.0111.1954.0203.2936.0294l.6236 1.0073a.3472.3472 0 00.5892 0l.6236-1.0073c.0982-.0091.1964-.0183.2936-.0294l.8069.8656a.3483.3483 0 00.578-.1154l.4141-1.1066a8.4626 8.4626 0 00.2855-.087l.9587.6904a.3452.3452 0 00.5447-.2268l.1903-1.1662c.088-.0456.1751-.0931.2622-.1407l1.0762.49a.3472.3472 0 00.49-.327l-.0415-1.1845a6.7267 6.7267 0 00.2267-.1863l1.1531.2713a.3472.3472 0 00.4171-.416l-.2713-1.1542c.0628-.0749.1255-.1508.1863-.2278l1.1845.0415a.3442.3442 0 00.328-.49l-.49-1.076c.0475-.0872.0951-.1742.1407-.2623l1.1662-.1893a.3483.3483 0 00.2258-.5447l-.6904-.9587.087-.2855 1.1066-.414a.3462.3462 0 00.1154-.5781l-.8656-.8079c.0101-.0972.0202-.1954.0283-.2936l1.0073-.6236a.3442.3442 0 000-.5892zm-6.7413 8.3551a.7138.7138 0 01.2986-1.396.714.714 0 11-.2997 1.396zm-.3422-2.3142a.649.649 0 00-.7715.5l-.3573 1.6685c-1.1035.501-2.3285.7795-3.6193.7795a8.7368 8.7368 0 01-3.6951-.814l-.3574-1.6684a.648.648 0 00-.7714-.499l-1.473.3158a8.7216 8.7216 0 01-.7613-.898h7.1676c.081 0 .1356-.0141.1356-.088v-2.536c0-.074-.0536-.0881-.1356-.0881h-2.0966v-1.6077h2.2677c.2065 0 1.1065.0587 1.394 1.2088.0901.3533.2875 1.5044.4232 1.8729.1346.413.6833 1.2381 1.2685 1.2381h3.5716a.7492.7492 0 00.1296-.0131 8.7874 8.7874 0 01-.8119.9526zM6.8369 20.024a.714.714 0 11-.2997-1.396.714.714 0 01.2997 1.396zM4.1177 8.9972a.7137.7137 0 11-1.304.5791.7137.7137 0 011.304-.579zm-.8352 1.9813l1.5347-.6824a.65.65 0 00.33-.8585l-.3158-.7147h1.2432v5.6025H3.5669a8.7753 8.7753 0 01-.2834-3.348zm6.7343-.5437V8.7836h2.9601c.153 0 1.0792.1772 1.0792.8697 0 .575-.7107.7815-1.2948.7815zm10.7574 1.4862c0 .2187-.008.4363-.0243.651h-.9c-.09 0-.1265.0586-.1265.1477v.413c0 .973-.5487 1.1846-1.0296 1.2382-.4576.0517-.9648-.1913-1.0275-.4717-.2704-1.5186-.7198-1.8436-1.4305-2.4034.8817-.5599 1.799-1.386 1.799-2.4915 0-1.1936-.819-1.9458-1.3769-2.3153-.7825-.5163-1.6491-.6195-1.883-.6195H5.4682a8.7651 8.7651 0 014.907-2.7699l1.0974 1.151a.648.648 0 00.9182.0213l1.227-1.1743a8.7753 8.7753 0 016.0044 4.2762l-.8403 1.8982a.652.652 0 00.33.8585l1.6178.7188c.0283.2875.0425.577.0425.8717zm-9.3006-9.5993a.7128.7128 0 11.984 1.0316.7137.7137 0 01-.984-1.0316zm8.3389 6.71a.7107.7107 0 01.9395-.3625.7137.7137 0 11-.9405.3635z"/></svg>',
  go: '<svg viewBox="0 0 24 24" fill="#00ADD8" aria-hidden="true"><path d="M1.811 10.231c-.047 0-.058-.023-.035-.059l.246-.315c.023-.035.081-.058.128-.058h4.172c.046 0 .058.035.035.07l-.199.303c-.023.036-.082.07-.117.07zM.047 11.306c-.047 0-.059-.023-.035-.058l.245-.316c.023-.035.082-.058.129-.058h5.328c.047 0 .07.035.058.07l-.093.28c-.012.047-.058.07-.105.07zm2.828 1.075c-.047 0-.059-.035-.035-.07l.163-.292c.023-.035.07-.07.117-.07h2.337c.047 0 .07.035.07.082l-.023.28c0 .047-.047.082-.082.082zm12.129-2.36c-.736.187-1.239.327-1.963.514-.176.046-.187.058-.34-.117-.174-.199-.303-.327-.548-.444-.737-.362-1.45-.257-2.115.175-.795.514-1.204 1.274-1.192 2.22.011.935.654 1.706 1.577 1.835.795.105 1.46-.175 1.987-.77.105-.13.198-.27.315-.434H10.47c-.245 0-.304-.152-.222-.35.152-.362.432-.97.596-1.274a.315.315 0 01.292-.187h4.253c-.023.316-.023.631-.07.947a4.983 4.983 0 01-.958 2.29c-.841 1.11-1.94 1.8-3.33 1.986-1.145.152-2.209-.07-3.143-.77-.865-.655-1.356-1.52-1.484-2.595-.152-1.274.222-2.419.993-3.424.83-1.086 1.928-1.776 3.272-2.02 1.098-.2 2.15-.07 3.096.571.62.41 1.063.97 1.356 1.648.07.105.023.164-.117.2m3.868 6.461c-1.064-.024-2.034-.328-2.852-1.029a3.665 3.665 0 01-1.262-2.255c-.21-1.32.152-2.489.947-3.529.853-1.122 1.881-1.706 3.272-1.95 1.192-.21 2.314-.095 3.33.595.923.63 1.496 1.484 1.648 2.605.198 1.578-.257 2.863-1.344 3.962-.771.783-1.718 1.273-2.805 1.495-.315.06-.63.07-.934.106zm2.78-4.72c-.011-.153-.011-.27-.034-.387-.21-1.157-1.274-1.81-2.384-1.554-1.087.245-1.788.935-2.045 2.033-.21.912.234 1.835 1.075 2.21.643.28 1.285.244 1.905-.07.923-.48 1.425-1.228 1.484-2.233z"/></svg>',
  flutter: '<svg viewBox="0 0 24 24" fill="#02569B" aria-hidden="true"><path d="M14.314 0L2.3 12 6 15.7 21.684.013h-7.357zm.014 11.072L7.857 17.53l6.47 6.47H21.7l-6.46-6.468 6.46-6.46h-7.37z"/></svg>',
  expo: '<svg viewBox="0 0 24 24" fill="#000020" aria-hidden="true"><path d="M0 20.084c.043.53.23 1.063.718 1.778.58.849 1.576 1.315 2.303.567.49-.505 5.794-9.776 8.35-13.29a.761.761 0 011.248 0c2.556 3.514 7.86 12.785 8.35 13.29.727.748 1.723.282 2.303-.567.57-.835.728-1.42.728-2.046 0-.426-8.26-15.798-9.092-17.078-.8-1.23-1.044-1.498-2.397-1.542h-1.032c-1.353.044-1.597.311-2.398 1.542C8.267 3.991.33 18.758 0 19.77Z"/></svg>',
  tauri: '<svg viewBox="0 0 24 24" fill="#24C8D8" aria-hidden="true"><path d="M13.912 0a8.72 8.72 0 0 0-8.308 6.139c1.05-.515 2.18-.845 3.342-.976 2.415-3.363 7.4-3.412 9.88-.097 2.48 3.315 1.025 8.084-2.883 9.45a6.131 6.131 0 0 1-.3 2.762 8.72 8.72 0 0 0 3.01-1.225A8.72 8.72 0 0 0 13.913 0zm.082 6.451a2.284 2.284 0 1 0-.15 4.566 2.284 2.284 0 0 0 .15-4.566zm-5.629.27a8.72 8.72 0 0 0-3.031 1.235 8.72 8.72 0 1 0 13.06 9.9131 10.173 10.174 0 0 1-3.343.965 6.125 6.125 0 1 1-7.028-9.343 6.114 6.115 0 0 1 .342-2.772zm1.713 6.27a2.284 2.284 0 0 0-2.284 2.283 2.284 2.284 0 0 0 2.284 2.284 2.284 2.284 0 0 0 2.284-2.284 2.284 2.284 0 0 0-2.284-2.284z"/></svg>',
  electron: '<svg viewBox="0 0 24 24" fill="#47848F" aria-hidden="true"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 3a7 7 0 0 1 6.72 5H5.28A7 7 0 0 1 12 5zm0 14a7 7 0 0 1-6.72-5h13.44A7 7 0 0 1 12 19z"/></svg>',
  phaser: '<svg viewBox="0 0 24 24" fill="#8B5CF6" aria-hidden="true"><path d="M6 7h12a4 4 0 0 1 3.9 4.9l-1.1 4.6a2.5 2.5 0 0 1-4.3 1.1L14.5 15h-5l-2 2.6a2.5 2.5 0 0 1-4.3-1.1L2.1 11.9A4 4 0 0 1 6 7zm2 3v2H6v2h2v2h2v-2h2v-2h-2v-2H8zm9.5 1.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm-2 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"/></svg>',
  threejs: '<svg viewBox="0 0 24 24" fill="#000000" aria-hidden="true"><path d="M.38 0a.268.268 0 0 0-.256.332l2.894 11.716a.268.268 0 0 0 .01.04l2.89 11.708a.268.268 0 0 0 .447.128L23.802 7.15a.268.268 0 0 0-.112-.45l-5.784-1.667a.268.268 0 0 0-.123-.035L6.38 1.715a.268.268 0 0 0-.144-.04L.456.01A.268.268 0 0 0 .38 0zm.374.654L5.71 2.08 1.99 5.664zM6.61 2.34l4.864 1.4-3.65 3.515zm-.522.12l1.217 4.926-4.877-1.4zm6.28 1.538l4.878 1.404-3.662 3.53zm-.52.13l1.208 4.9-4.853-1.392zm6.3 1.534l4.947 1.424-3.715 3.574zm-.524.12l1.215 4.926-4.876-1.398zm-15.432.696l4.964 1.424-3.726 3.586zM8.047 8.15l4.877 1.4-3.66 3.527zm-.518.137l1.236 5.017-4.963-1.432zm6.274 1.535l4.965 1.425-3.73 3.586zm-.52.127l1.235 5.012-4.958-1.43zm-9.63 2.438l4.873 1.406-3.656 3.523zm5.854 1.687l4.863 1.403-3.648 3.51zm-.54.04l1.214 4.927-4.875-1.4zm-3.896 4.02l5.037 1.442-3.782 3.638z"/></svg>',
  godot: '<svg viewBox="0 0 24 24" fill="#478CBF" aria-hidden="true"><path d="M9.5598.683c-1.096.244-2.1812.5831-3.1983 1.0951.023.8981.081 1.7582.199 2.6323-.395.253-.81.47-1.178.766-.375.288-.7581.564-1.0971.9011-.6781-.448-1.3962-.869-2.1352-1.2411C1.3532 5.6934.608 6.6186 0 7.6546c.458.7411.936 1.4352 1.4521 2.0942h.014v6.3565c.012 0 .023 0 .035.003l3.8963.376c.204.02.364.184.378.3891l.12 1.7201 3.3994.242.234-1.587c.03-.206.207-.358.415-.358h4.1114c.208 0 .385.152.415.358l.234 1.587 3.3993-.242.12-1.72a.4196.4196 0 01.378-.3891l3.8954-.376c.012 0 .023-.003.035-.003v-.5071h.002V9.7498h.014c.516-.659.994-1.3531 1.4521-2.0942-.608-1.036-1.3541-1.9611-2.1512-2.8192-.739.372-1.4571.793-2.1352 1.2411-.339-.337-.721-.613-1.096-.901-.369-.296-.7841-.5131-1.1781-.7661.117-.8741.175-1.7342.199-2.6323-1.0171-.512-2.1012-.851-3.1983-1.095-.438.736-.838 1.533-1.1871 2.3121-.414-.069-.829-.094-1.2461-.099h-.016c-.417.005-.832.03-1.2461.099-.349-.779-.749-1.576-1.1881-2.3121l.001-.001z"/></svg>',
  stride: '<svg viewBox="0 0 24 24" fill="#E11D48" aria-hidden="true"><path d="M12 2L3 7v10l9 5 9-5V7l-9-5zm0 2.3L18.5 8 12 11.7 5.5 8 12 4.3zM5 9.6l6 3.4v6.7l-6-3.4V9.6zm8 10.1V13l6-3.4v6.7l-6 3.4z"/></svg>',
  o3de: '<svg viewBox="0 0 24 24" fill="#0EA5E9" aria-hidden="true"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 4a6 6 0 1 1-6 6 6 6 0 0 1 6-6zm0 2.5A3.5 3.5 0 1 0 15.5 12 3.5 3.5 0 0 0 12 8.5z"/></svg>',
  reelfactory: '<svg viewBox="0 0 24 24" fill="#0B84F3" aria-hidden="true"><path d="M4 3h16a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm6 5.5v7l6-3.5-6-3.5z"/></svg>',
};

const FRAMEWORK_OPTIONS = [
  { group: null, value: "auto", label: "Auto (Choose best for my prompt)", icon: "auto" },
  { group: "Web Frontend & Full-Stack", value: "Next.js", label: "Next.js (React + TypeScript + App Router)", icon: "Next.js" },
  { group: "Web Frontend & Full-Stack", value: "React (Vite + TypeScript)", label: "React (Vite + TypeScript)", icon: "react" },
  { group: "Web Frontend & Full-Stack", value: "React (Vite + JavaScript)", label: "React (Vite + JavaScript)", icon: "react" },
  { group: "Web Frontend & Full-Stack", value: "TypeScript (Vite)", label: "TypeScript (Vite)", icon: "typescript" },
  { group: "Web Frontend & Full-Stack", value: "Plain HTML and CSS", label: "HTML5 / CSS / JavaScript", icon: "html5" },
  { group: "Web Frontend & Full-Stack", value: "Vue 3 (Vite)", label: "Vue 3 (Vite)", icon: "vue" },
  { group: "Web Frontend & Full-Stack", value: "SvelteKit", label: "Svelte / SvelteKit", icon: "svelte" },
  { group: "Web Frontend & Full-Stack", value: "Astro", label: "Astro", icon: "astro" },
  { group: "Web Frontend & Full-Stack", value: "Angular", label: "Angular", icon: "angular" },
  { group: "Backend & APIs", value: "Node.js (Express / TypeScript)", label: "Node.js (Express + TypeScript)", icon: "nodejs" },
  { group: "Backend & APIs", value: "Python (FastAPI)", label: "Python (FastAPI)", icon: "python" },
  { group: "Backend & APIs", value: "Python (Flask)", label: "Python (Flask)", icon: "flask" },
  { group: "Backend & APIs", value: "Rust (Axum)", label: "Rust (Axum Web API)", icon: "rust" },
  { group: "Backend & APIs", value: "Go", label: "Go (net/http / Gin)", icon: "go" },
  { group: "Mobile & Desktop", value: "Flutter", label: "Flutter (Dart)", icon: "flutter" },
  { group: "Mobile & Desktop", value: "React Native (Expo)", label: "React Native (Expo)", icon: "expo" },
  { group: "Mobile & Desktop", value: "Rust (egui)", label: "Rust (egui Desktop)", icon: "rust" },
  { group: "Mobile & Desktop", value: "Tauri", label: "Tauri (Rust + Web)", icon: "tauri" },
  { group: "Mobile & Desktop", value: "Electron", label: "Electron (Desktop)", icon: "electron" },
  { group: "Video & Reels", value: "ReelFactory / Remotion", label: "ReelFactory / Remotion (Animated Reels & Video)", icon: "reelfactory" },
  { group: "Games & 3D", value: "Phaser", label: "Phaser (2D Web Game)", icon: "phaser" },
  { group: "Games & 3D", value: "Three.js", label: "Three.js (3D Web)", icon: "threejs" },
  { group: "Games & 3D", value: "Godot", label: "Godot", icon: "godot" },
  { group: "Games & 3D", value: "Stride", label: "Stride (C# 2D/3D Engine)", icon: "stride" },
  { group: "Games & 3D", value: "O3DE", label: "O3DE (Open 3D Engine)", icon: "o3de" },
  { group: "Games & 3D", value: "Rust (Bevy)", label: "Rust (Bevy Engine)", icon: "rust" },
];

const FRAMEWORK_DESCRIPTIONS = {
  auto: "Auto: chooses the best stack for your request.",
  "Next.js": "Next.js (React + TypeScript + App Router): app/package.json, next.config.*, tsconfig.json, src/app/page.tsx.",
  "React (Vite + TypeScript)": "React + Vite + TypeScript: app/package.json, vite.config.ts, tsconfig.json, index.html, src/App.tsx.",
  "React (Vite + JavaScript)": "React + Vite + JavaScript: app/package.json, vite.config.js, index.html, src/App.jsx.",
  "TypeScript (Vite)": "TypeScript + Vite: app/package.json, tsconfig.json, index.html, src/main.ts.",
  "Plain HTML and CSS": "Static HTML, CSS & JS: app/index.html, app/style.css, app/main.js (zero build step).",
  "Vue 3 (Vite)": "Vue 3 + Vite: app/package.json, vite.config.*, index.html, src/App.vue.",
  SvelteKit: "Svelte / SvelteKit: app/package.json, svelte.config.js, src/routes/+page.svelte.",
  Astro: "Astro: app/package.json, astro.config.mjs, src/pages/index.astro.",
  Angular: "Angular + TypeScript: app/package.json, angular.json, src/app/app.component.ts.",
  "Node.js (Express / TypeScript)": "Node.js + Express + TypeScript: app/package.json, tsconfig.json, src/index.ts.",
  "Python (FastAPI)": "Python + FastAPI: app/requirements.txt, app/main.py (Uvicorn ASGI server).",
  "Python (Flask)": "Python + Flask: app/requirements.txt, app/app.py.",
  "Rust (Axum)": "Rust + Axum: app/Cargo.toml, app/src/main.rs (Tokio async web server).",
  Go: "Go web/API service: app/go.mod, app/main.go.",
  Flutter: "Flutter (Dart): app/pubspec.yaml, app/lib/main.dart (cross-platform UI).",
  "React Native (Expo)": "React Native + Expo: app/package.json, app/app.json, app/App.tsx.",
  "Rust (egui)": "Rust + egui/eframe: app/Cargo.toml, app/src/main.rs (native desktop GUI).",
  Tauri: "Tauri (Rust + Web UI): app/package.json, app/src-tauri/Cargo.toml, app/src/.",
  Electron: "Electron desktop app: app/package.json, app/main.js, app/index.html.",
  Phaser: "Phaser 2D web game: app/index.html, Phaser 3 scenes & game loop.",
  "Three.js": "Three.js 3D web app: app/package.json or app/index.html with WebGL scene.",
  Godot: "Godot Engine project: app/project.godot + GDScript scenes.",
  Stride: "Stride Engine (C#): app/*.csproj, Assets/, and C# Scene/Script classes.",
  O3DE: "O3DE (Open 3D Engine): app/project.json, CMakeLists.txt, and Gem/ scenes.",
  "Rust (Bevy)": "Rust + Bevy Engine: app/Cargo.toml, app/src/main.rs.",
  "ReelFactory / Remotion": "ReelFactory / Remotion: programmatic 9:16 & 16:9 animated reels in code with timeline player & video export.",
};

function renderFrameworkMenu() {
  const menu = $("#fw-dropdown-menu");
  if (!menu) return;
  let lastGroup = null;
  let html = "";
  for (const opt of FRAMEWORK_OPTIONS) {
    if (opt.group && opt.group !== lastGroup) {
      lastGroup = opt.group;
      html += `<div class="fw-menu-group">${escapeHtml(opt.group)}</div>`;
    }
    const svg = FRAMEWORK_SVG[opt.icon] || FRAMEWORK_SVG.auto;
    html += `<button type="button" class="fw-menu-item" role="option" data-fw-opt="${escapeHtml(opt.value)}">${svg}<span>${escapeHtml(opt.label)}</span></button>`;
  }
  menu.innerHTML = html;
  menu.querySelectorAll(".fw-menu-item").forEach((item) => {
    item.addEventListener("click", () => {
      setSelectedFramework(item.dataset.fwOpt);
      closeFrameworkMenu();
    });
  });
}

function closeFrameworkMenu() {
  const menu = $("#fw-dropdown-menu");
  const btn = $("#fw-dropdown-btn");
  if (menu) menu.classList.add("hidden");
  if (btn) btn.setAttribute("aria-expanded", "false");
}

function setSelectedFramework(fw) {
  const val = fw || "auto";
  state.buildWith = val;
  localStorage.setItem("iegravity_build_with", val);
  const opt = FRAMEWORK_OPTIONS.find((o) => o.value === val) || FRAMEWORK_OPTIONS[0];
  const iconEl = $("#fw-dropdown-icon");
  const labelEl = $("#fw-dropdown-label");
  if (iconEl) iconEl.innerHTML = FRAMEWORK_SVG[opt.icon] || FRAMEWORK_SVG.auto;
  if (labelEl) labelEl.textContent = opt.label;
  $$("#fw-dropdown-menu .fw-menu-item").forEach((m) => m.classList.toggle("active", m.dataset.fwOpt === val));
  $$("#fw-quick-chips .fw-chip").forEach((c) => c.classList.toggle("active", c.dataset.fw === val));
  const desc = $("#make-framework-desc");
  if (desc) desc.textContent = FRAMEWORK_DESCRIPTIONS[val] || `Build with ${val}.`;
}

renderFrameworkMenu();
$("#fw-dropdown-btn")?.addEventListener("click", (e) => {
  e.stopPropagation();
  const menu = $("#fw-dropdown-menu");
  if (!menu) return;
  const open = menu.classList.contains("hidden");
  menu.classList.toggle("hidden", !open);
  $("#fw-dropdown-btn")?.setAttribute("aria-expanded", open ? "true" : "false");
});
document.addEventListener("click", (e) => {
  if (!e.target.closest("#fw-dropdown")) closeFrameworkMenu();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeFrameworkMenu();
});
$$("#fw-quick-chips .fw-chip").forEach((chip) => {
  chip.addEventListener("click", () => setSelectedFramework(chip.dataset.fw));
});
setSelectedFramework(state.buildWith);

$("#make-choose-folder-btn").addEventListener("click", async () => {
  const val = await pickNativeFolder(state.settings.projectsDir);
  if (val) { state.settings.projectsDir = val; saveSettings("projects_dir", val); }
});
$$("[data-open-ai]").forEach((btn) => btn.addEventListener("click", () => openSettings("ai")));

// Unified chat controls (Change it | Just ask & Approvals)
$$("[data-chat-mode] .seg-btn, #proj-action-mode .seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const group = btn.parentElement;
    group.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
  });
});
$$("[data-open-safety]").forEach((btn) => btn.addEventListener("click", () => openSettings("safety")));

async function classifyUserPrompt(text, target = "") {
  try {
    const ir = await fetch("/api/intent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, target }),
    });
    return await ir.json();
  } catch {
    return { intent: "build", conversational: false, url: null };
  }
}

function openPreviewUrlInBrowser(url) {
  if (!url) return false;
  window.open(url, "_blank", "noopener");
  return true;
}

async function executeChatUiAction(idata) {
  if (!idata || !idata.action) return null;
  const act = idata.action;
  if (act === "open_terminal") {
    if (typeof openAgTerminalTab === "function") await openAgTerminalTab();
    return "Opened Terminal in Workspace.";
  }
  if (act === "open_workspace") {
    $("#ws-toggle-btn")?.click();
    return "Opened Workspace.";
  }
  if (act === "open_review") {
    $("#proj-review-btn")?.click();
    return "Opened Review diff.";
  }
  if (act === "open_workbench") {
    openWorkbench();
    return "Opened Workbench.";
  }
  if (act === "open_settings") {
    openSettings(idata.tab || "general");
    return `Opened Settings (${idata.tab || "general"}).`;
  }
  if (act === "open_folder") {
    $("#proj-open-folder-btn")?.click();
    return "Opened project folder.";
  }
  if (act === "open_preview") {
    $("#proj-open-result-btn")?.click();
    return "Opened project preview.";
  }
  if (act === "open_file" && idata.filePath) {
    if (typeof openAgFileDirect === "function") openAgFileDirect(idata.filePath);
    return `Opened ${idata.filePath}.`;
  }
  if (act === "undo_last") {
    const undoBtns = $$("#proj-feed .ag-undo-btn");
    if (undoBtns.length > 0) {
      undoBtns[undoBtns.length - 1].click();
      return "Triggered undo to last snapshot.";
    }
    return "No snapshot available to undo.";
  }
  if (act === "open_task" && idata.taskId) {
    if (typeof openAgTaskTab === "function") openAgTaskTab(idata.taskId);
    return null;
  }
  if (act === "reload_projects") {
    loadProjects();
    return null;
  }
  return null;
}

async function persistChatToServer(projPath, sessionKind, target, html, textFeed) {
  if (!projPath) return;
  try {
    if (html) localStorage.setItem(`iegravity_proj_${projPath}`, html);
    await fetch("/api/projects/save-chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: projPath, sessionKind, target, html, textFeed }),
    });
  } catch {}
}

async function openExistingWorkbenchChat(p) {
  openWorkbench();
  wbState.activeChatPath = p.path;
  if (p.target) {
    openWbTargetPath(p.target).catch(() => {});
  }
  const feed = $("#wb-console-feed");
  try {
    const res = await fetch(`/api/projects/load-chat?path=${encodeURIComponent(p.path)}`);
    const out = await res.json();
    if (out.ok && out.data?.html) {
      feed.innerHTML = out.data.html;
      rehydrateProjectFeed(feed);
    } else if (out.ok && out.data?.textFeed !== undefined) {
      feed.innerHTML = `<div class="proj-card-msg">${escapeHtml(out.data.textFeed)}</div>`;
    } else {
      feed.innerHTML = `<div class="setting-desc">Restored Workbench session: ${escapeHtml(p.name)}</div>`;
    }
  } catch {
    feed.innerHTML = `<div class="setting-desc">Restored Workbench session: ${escapeHtml(p.name)}</div>`;
  }
  feed.scrollTop = feed.scrollHeight;
}

async function openHomeChat(reqText, ctx = {}) {
  state.activeProjectPath = ctx.projectFolder || null;
  switchMainView("project");
  const tp = $("#titlebar-target-pill");
  const initialTitle = ctx.projectFolder ? ctx.projectFolder.split(/[\\/]/).pop() : (reqText.slice(0, 28) || "Chat");
  tp.textContent = `💬 ${initialTitle}`;
  tp.classList.remove("hidden");
  $("#proj-panel-name").textContent = initialTitle;
  $("#proj-panel-status").textContent = "Thinking";
  $("#proj-panel-status").className = "proj-status-pill working";
  ["study", "build", "check", "ready"].forEach((s) => setProjectStep(s, "Pending", ""));
  $("#proj-stop-btn").classList.remove("hidden");
  $("#proj-send-btn").classList.add("hidden");

  const feed = $("#proj-feed");
  feed.innerHTML = buildUserTurnHtml(reqText);
  rehydrateProjectFeed(feed);

  // Immediately create a persistent chat project in the sidebar
  try {
    const er = await fetch("/api/projects/ensure-chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: reqText,
        sessionKind: "chat",
        target: ctx.target && ctx.target !== "-" ? ctx.target : null,
        projectFolder: ctx.projectFolder || null,
      }),
    });
    const edata = await er.json();
    if (edata.ok && edata.path) {
      state.activeProjectPath = edata.path;
      $("#proj-panel-name").textContent = edata.name;
      tp.textContent = `💬 ${edata.name}`;
      await persistChatToServer(edata.path, "chat", edata.target, feed.innerHTML, "");
      loadProjects();
    }
  } catch {}

  const a = document.createElement("div");
  a.className = "proj-card-msg";
  a._turnId = "turn-" + Date.now();
  a.dataset.turnId = a._turnId;
  a.textContent = "Thinking…";
  feed.appendChild(a);
  feed.scrollTop = feed.scrollHeight;

  const ctxPrefix = [];
  if (ctx.kind && ctx.kind !== "fresh") ctxPrefix.push(`[Selected category: ${ctx.kind}]`);
  if (ctx.buildWith && ctx.buildWith !== "auto") ctxPrefix.push(`[Selected framework: ${ctx.buildWith}]`);
  const questionPayload = ctxPrefix.length ? `${ctxPrefix.join(" ")}\n${reqText}` : reqText;

  let acc = "";
  try {
    await streamSse("/api/chat", {
      question: questionPayload,
      project: ctx.projectFolder || null,
      target: ctx.target && ctx.target !== "-" ? ctx.target : null,
      backend: state.activeBackend || null,
      mode: state.settings.inspectionMode,
      buildWith: ctx.buildWith || state.buildWith || "auto",
      localAssets: Boolean($("#proj-gen-assets")?.checked),
      rounds: state.settings.rounds,
      allowRun: !state.settings.askFirst,
    }, (ev, data) => {
      if (ev === "started") {
        state.currentJobId = data.jobId;
      } else if (ev === "event") {
        if (data.error) {
          const msg = data.error.message || JSON.stringify(data.error);
          acc += (acc ? "\n" : "") + `Error: ${msg}`;
          renderBuildLogInto(a, acc);
        } else if (data.kind === "received" || data.type === "message" || data.type === "summary" || data.type === "text") {
          const txt = data.text || data.content || data.message || "";
          if (txt) { acc += (acc ? "\n" : "") + txt; renderBuildLogInto(a, acc); }
        }
        if (data.uiAction) executeChatUiAction(data.uiAction);
      } else if (ev === "note") {
        if (data.text && !data.text.includes("tokens in") && !data.text.startsWith("Matched skills:")) {
          acc += (acc ? "\n" : "") + data.text;
          renderBuildLogInto(a, acc);
          if (/web_search|fetch_url|read_file|list_files/.test(data.text)) {
            setProjectStep("study", "Running", "active");
          } else if (/build_app|write_file|edit_file/.test(data.text)) {
            setProjectStep("study", "Done", "done");
            setProjectStep("build", "Running", "active");
          } else if (/run_command/.test(data.text)) {
            setProjectStep("build", "Done", "done");
            setProjectStep("check", "Running", "active");
          }
        }
      } else if (ev === "done" && data.code === 0 && acc.includes("🔧")) {
        ["study", "build", "check", "ready"].forEach((s) => setProjectStep(s, "Done", "done"));
      }
      feed.scrollTop = feed.scrollHeight;
    });
  } catch (err) {
    a.textContent = err.name === "AbortError" ? "⏹ Cancelled." : `Error: ${err.message}`;
  } finally {
    state.currentJobId = null;
    $("#proj-stop-btn").classList.add("hidden");
    $("#proj-send-btn").classList.remove("hidden");
    $("#proj-panel-status").textContent = "Ready";
    $("#proj-panel-status").className = "proj-status-pill";
    if (state.activeProjectPath) {
      persistChatToServer(state.activeProjectPath, "chat", ctx.target && ctx.target !== "-" ? ctx.target : null, feed.innerHTML, "");
    }
  }
}

async function startMakeProject() {
  const reqText = $("#make-prompt").value.trim();
  const atts = typeof takePendingAttachments === "function" ? takePendingAttachments("make-prompt") : [];
  if (!reqText && atts.length === 0) return $("#make-prompt").focus();
  const fullPrompt = buildPromptWithAttachments(reqText, atts);

  let target = "-";
  if (state.recreateKind === "website") target = $("#make-website-url").value.trim() || "-";
  else if (state.attachedFile?.path) target = state.attachedFile.path;

  const makeMode = $('[data-chat-mode="make"] .seg-btn.active')?.dataset.val || "auto";
  if (makeMode === "ask") {
    return openHomeChat(fullPrompt, { target, kind: state.recreateKind, buildWith: state.buildWith });
  }
  if (makeMode === "auto") {
    const idata = await classifyUserPrompt(reqText, target !== "-" ? target : "");
    if (idata.intent === "ui_action") {
      await executeChatUiAction(idata);
      return;
    }
    if (idata.intent === "preview_url" && idata.url) {
      openPreviewUrlInBrowser(idata.url);
      return;
    }
    if (idata.conversational) {
      return openHomeChat(fullPrompt, { target, kind: state.recreateKind, buildWith: state.buildWith });
    }
  }
  let effectiveReq = fullPrompt;
  if (state.recreateKind === "video" && !/\b(video|reel|remotion|animation)\b/i.test(reqText)) {
    effectiveReq = `[Create an animated video / reel] ${fullPrompt}`;
  } else if (state.recreateKind === "automation" && !/\b(automat|cron|schedule|workflow|script)\b/i.test(reqText)) {
    effectiveReq = `[Create a scheduled automation / workflow] ${fullPrompt}`;
  }
  openActiveProject((reqText || "Project").slice(0, 28), target, effectiveReq);
}

async function startWorkProject() {
  const reqText = $("#work-prompt").value.trim();
  const atts = typeof takePendingAttachments === "function" ? takePendingAttachments("work-prompt") : [];
  if (!reqText && atts.length === 0) return $("#work-prompt").focus();
  const fullPrompt = buildPromptWithAttachments(reqText, atts);

  const workMode = $('[data-chat-mode="work"] .seg-btn.active')?.dataset.val || "auto";
  if (workMode === "ask") {
    return openHomeChat(fullPrompt, { projectFolder: state.workFolder || null });
  }
  if (workMode === "auto") {
    const idata = await classifyUserPrompt(reqText, state.workFolder || "");
    if (idata.intent === "ui_action") {
      await executeChatUiAction(idata);
      return;
    }
    if (idata.intent === "preview_url" && idata.url) {
      openPreviewUrlInBrowser(idata.url);
      return;
    }
    if (idata.conversational) {
      return openHomeChat(fullPrompt, { projectFolder: state.workFolder || null });
    }
  }
  const projName = state.workFolder ? state.workFolder.split(/[\\/]/).pop() : (reqText || "Project").slice(0, 28);
  openActiveProject(projName, "-", fullPrompt, state.workFolder || null);
}

$("#make-send-icon-btn")?.addEventListener("click", startMakeProject);
$("#work-send-icon-btn")?.addEventListener("click", startWorkProject);
$("#make-prompt").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); startMakeProject(); }
});
$("#work-prompt").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); startWorkProject(); }
});

function setProjectStep(stepName, statusText, modeClass) {
  const row = $(`#proj-steps-list [data-step="${stepName}"]`);
  if (!row) return;
  row.classList.remove("done", "active");
  if (modeClass) row.classList.add(modeClass);
  row.querySelector(".pstep-state").textContent = statusText;
}

async function cancelCurrentJob() {
  if (state.currentJobId) {
    await fetch(`/api/jobs/${state.currentJobId}/cancel`, { method: "POST" }).catch(() => {});
  }
  state.abortController?.abort();
  state.currentJobId = null;
}
$("#proj-stop-btn").addEventListener("click", cancelCurrentJob);
$("#proj-panel-stop-btn").addEventListener("click", cancelCurrentJob);
$("#wb-agent-stop").addEventListener("click", cancelCurrentJob);

async function deleteProjectByPath(projectPath, projectName) {
  if (!projectPath) return;
  const confirmed = await showInAppDialog({
    title: "Delete project",
    message: `Are you sure you want to delete "${projectName || projectPath}"? This will permanently remove its folder from disk.`,
    confirmText: "Delete",
    danger: true,
  });
  if (!confirmed) return;
  const res = await fetch("/api/projects/delete", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: projectPath }),
  });
  const data = await res.json();
  if (data.ok) {
    localStorage.removeItem(`iegravity_proj_${projectPath}`);
    if (state.activeProjectPath === projectPath) {
      state.activeProjectPath = null;
      $("#titlebar-target-pill").classList.add("hidden");
      switchMainView("make");
    }
    loadProjects();
  } else {
    await showInAppDialog({ title: "Error", message: data.error || "Failed to delete project", confirmText: "Close" });
  }
}

$("#proj-open-result-btn").addEventListener("click", () => {
  const p = state.activeProjectPath || state.workFolder;
  if (!p) return alert("No built project folder yet.");
  const encoded = btoa(unescape(encodeURIComponent(p))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const previewUrl = `/preview/${encoded}/index.html`;
  if (typeof openAgBrowserTab === "function") {
    openAgBrowserTab(previewUrl, "Preview");
  } else {
    window.open(previewUrl, "_blank");
  }
});

$("#proj-open-folder-btn").addEventListener("click", async () => {
  const p = state.activeProjectPath || state.workFolder || state.settings.projectsDir;
  const res = await fetch("/api/projects/open-folder", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: p }),
  });
  const data = await res.json().catch(() => ({}));
  if (data.headless && typeof openAgFilesTab === "function") {
    openAgFilesTab(p);
  }
});

$("#proj-pin-btn").addEventListener("click", () => {
  const p = state.activeProjectPath || state.workFolder;
  if (!p) return;
  const pinned = getPinnedProjects();
  const idx = pinned.indexOf(p);
  if (idx >= 0) pinned.splice(idx, 1);
  else pinned.unshift(p);
  localStorage.setItem("iegravity_pinned_projects", JSON.stringify(pinned));
  updatePinButtonUi(p);
  loadProjects();
});

$("#proj-rename-btn").addEventListener("click", async () => {
  const p = state.activeProjectPath || state.workFolder;
  if (!p) return showInAppDialog({ title: "Rename project", message: "No project folder selected to rename.", confirmText: "Close" });
  const oldName = p.split(/[\\/]/).pop();
  const newName = await showInAppDialog({
    title: "Rename project",
    message: "Enter a new name for this project folder:",
    inputValue: oldName,
    confirmText: "Rename",
  });
  if (!newName || !newName.trim() || newName.trim() === oldName) return;
  const res = await fetch("/api/projects/rename", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: p, newName: newName.trim() }),
  });
  const data = await res.json();
  if (data.ok) {
    const savedFeed = localStorage.getItem(`iegravity_proj_${p}`);
    if (savedFeed) {
      localStorage.setItem(`iegravity_proj_${data.path}`, savedFeed);
      localStorage.removeItem(`iegravity_proj_${p}`);
    }
    state.activeProjectPath = data.path;
    state.workFolder = data.path;
    $("#proj-panel-name").textContent = data.name;
    $("#titlebar-target-pill").textContent = `🧩 ${data.name}`;
    updatePinButtonUi(data.path);
    loadProjects();
  } else {
    await showInAppDialog({ title: "Rename failed", message: data.error || "Failed to rename project", confirmText: "Close" });
  }
});

$("#proj-dup-btn").addEventListener("click", async () => {
  const p = state.activeProjectPath || state.workFolder;
  if (!p) return showInAppDialog({ title: "Duplicate project", message: "No project folder selected to duplicate.", confirmText: "Close" });
  const baseName = p.split(/[\\/]/).pop();
  const newName = await showInAppDialog({
    title: "Duplicate project",
    message: "Enter a name for the duplicated project:",
    inputValue: `${baseName}-copy`,
    confirmText: "Duplicate",
  });
  if (!newName || !newName.trim()) return;
  const res = await fetch("/api/projects/duplicate", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: p, newName: newName.trim() }),
  });
  const data = await res.json();
  if (data.ok) {
    const savedFeed = localStorage.getItem(`iegravity_proj_${p}`);
    if (savedFeed) localStorage.setItem(`iegravity_proj_${data.path}`, savedFeed);
    await loadProjects();
    openExistingProjectView({ name: data.name, path: data.path, hasCraftJson: true });
  } else {
    await showInAppDialog({ title: "Duplicate failed", message: data.error || "Failed to duplicate project", confirmText: "Close" });
  }
});

$("#proj-del-btn").addEventListener("click", async () => {
  const p = state.activeProjectPath || state.workFolder;
  if (!p) return showInAppDialog({ title: "Delete project", message: "No saved project folder to delete.", confirmText: "Close" });
  await deleteProjectByPath(p, $("#proj-panel-name").textContent);
});

function saveTurnDiff(projectPath, turnId, diffData) {
  if (!projectPath || !turnId || !diffData) return;
  try {
    const key = `iegravity_diffs_${projectPath}`;
    const map = JSON.parse(localStorage.getItem(key) || "{}");
    map[turnId] = diffData;
    const keys = Object.keys(map);
    if (keys.length > 15) delete map[keys[0]];
    localStorage.setItem(key, JSON.stringify(map));
  } catch {}
}
function getTurnDiff(projectPath, turnId) {
  if (!projectPath || !turnId) return null;
  try {
    const map = JSON.parse(localStorage.getItem(`iegravity_diffs_${projectPath}`) || "{}");
    return map[turnId] || null;
  } catch { return null; }
}

function rehydrateProjectFeed(feed) {
  if (!feed) return;
  feed.querySelectorAll("#proj-ready-open-btn").forEach((b) => {
    b.onclick = () => $("#proj-open-result-btn").click();
  });
  feed.querySelectorAll(".ag-file-link[data-open-file]").forEach((btn) => {
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openAgFileDirect(btn.dataset.openFile);
    };
  });
  feed.querySelectorAll(".ag-open-review-all").forEach((btn) => {
    btn.onclick = () => {
      const turnEl = btn.closest("[data-turn-id]");
      const diff = (turnEl && getTurnDiff(state.activeProjectPath, turnEl.dataset.turnId)) || agState.lastDiff;
      if (diff) openAgReviewTab(diff);
      else openAgFilesTab();
    };
  });
  feed.querySelectorAll("[data-review-file]").forEach((btn) => {
    btn.onclick = () => {
      const turnEl = btn.closest("[data-turn-id]");
      const diff = (turnEl && getTurnDiff(state.activeProjectPath, turnEl.dataset.turnId)) || agState.lastDiff;
      if (diff) openAgReviewTab(diff, btn.dataset.reviewFile);
      else openAgFileDirect(btn.dataset.reviewFile);
    };
  });
  feed.querySelectorAll(".proj-bubble-user").forEach((bubble) => {
    if (bubble.closest(".proj-user-turn")) return;
    const wrap = document.createElement("div");
    wrap.className = "proj-user-turn";
    bubble.parentNode.insertBefore(wrap, bubble);
    wrap.appendChild(bubble);
    const actions = document.createElement("div");
    actions.className = "ag-msg-actions user-actions";
    actions.innerHTML = `
      <button type="button" class="ag-icon-action ag-copy-btn" title="Copy">${AG_COPY_SVG}</button>
      <button type="button" class="ag-icon-action ag-undo-btn" title="Undo to this point">${AG_UNDO_SVG}</button>
    `;
    wrap.appendChild(actions);
  });
  feed.querySelectorAll(".proj-card-msg").forEach((card) => {
    if (card.querySelector(".ag-msg-actions")) return;
    const actions = document.createElement("div");
    actions.className = "ag-msg-actions";
    const snapId = card.dataset.snapshotId || "";
    actions.innerHTML = `
      <button type="button" class="ag-icon-action ag-copy-btn" title="Copy">${AG_COPY_SVG}</button>
      ${snapId ? `<button type="button" class="ag-icon-action ag-revert-btn" data-snapshot-id="${escapeAttr(snapId)}" title="Undo to this point">${AG_UNDO_SVG}</button>` : ""}
    `;
    card.appendChild(actions);
  });
  feed.querySelectorAll(".ag-revert-btn[data-snapshot-id]").forEach((btn) => {
    btn.onclick = () => revertToSnapshot(btn.dataset.snapshotId);
  });
  feed.querySelectorAll(".ag-copy-btn").forEach((btn) => {
    btn.onclick = () => {
      const userTurn = btn.closest(".proj-user-turn");
      const msgCard = btn.closest(".proj-card-msg");
      const text = userTurn
        ? (userTurn.querySelector(".proj-bubble-user")?.innerText || "")
        : (msgCard?.querySelector(".ag-prose-block")?.innerText || msgCard?.innerText || "");
      copyWithButtonFeedback(btn, text.trim());
    };
  });
  feed.querySelectorAll(".ag-undo-btn").forEach((btn) => {
    btn.onclick = () => {
      const userTurn = btn.closest(".proj-user-turn");
      if (userTurn) undoToTurn(userTurn);
    };
  });
}

const AG_COPY_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const AG_UNDO_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11"/></svg>';
const AG_CHECK_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';

async function copyWithButtonFeedback(btn, text) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    const orig = btn.innerHTML;
    btn.classList.add("copied");
    btn.innerHTML = AG_CHECK_SVG;
    setTimeout(() => {
      btn.classList.remove("copied");
      btn.innerHTML = orig;
    }, 1400);
  } catch {}
}

function buildUserTurnHtml(promptText) {
  return `
    <div class="proj-user-turn">
      <div class="proj-bubble-user">${escapeHtml(promptText)}</div>
      <div class="ag-msg-actions user-actions">
        <button type="button" class="ag-icon-action ag-copy-btn" title="Copy">${AG_COPY_SVG}</button>
        <button type="button" class="ag-icon-action ag-undo-btn" title="Undo to this point">${AG_UNDO_SVG}</button>
      </div>
    </div>
  `;
}

async function undoToTurn(userTurnEl) {
  const feed = $("#proj-feed");
  if (!feed || !userTurnEl) return;
  const promptText = userTurnEl.querySelector(".proj-bubble-user")?.innerText?.trim() || "";
  const nextCard = userTurnEl.nextElementSibling?.classList.contains("proj-card-msg") ? userTurnEl.nextElementSibling : null;
  const snapshotId = nextCard?.dataset.snapshotId || nextCard?.querySelector(".ag-revert-btn[data-snapshot-id]")?.dataset.snapshotId || null;

  const ok = await showInAppDialog({
    title: "Undo to this point",
    message: snapshotId
      ? "Restore your project files to before this message and remove this turn and any later turns from the chat?"
      : "Remove this message and any later turns from the chat?",
    confirmText: "Undo to this point",
    danger: true,
  });
  if (!ok) return;

  if (snapshotId && state.activeProjectPath) {
    const res = await fetch("/api/projects/revert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectDir: state.activeProjectPath, snapshotId }),
    });
    const data = await res.json();
    if (!data.ok) {
      await showInAppDialog({ title: "Undo failed", message: data.error || "Could not restore snapshot", confirmText: "Close" });
      return;
    }
    agState.tabs.forEach((t) => {
      if ((t.type === "browser" || t.type === "files" || t.type === "review") && t.id === agState.activeId) {
        renderAgTabBody();
      }
    });
  }

  let cur = userTurnEl;
  while (cur) {
    const next = cur.nextElementSibling;
    cur.remove();
    cur = next;
  }
  if (feed.children.length === 0) {
    ["study", "build", "check", "ready"].forEach((s) => setProjectStep(s, "Pending", ""));
    const st = $("#proj-panel-status");
    if (st) { st.textContent = "Rewound"; st.className = "proj-status-pill"; }
  }
  const input = $("#proj-chat-input");
  if (input && promptText) {
    input.value = promptText;
    input.focus();
  }
  saveProjectFeed(state.activeProjectPath);
}

async function revertToSnapshot(snapshotId) {
  if (!state.activeProjectPath || !snapshotId) return;
  const ok = await showInAppDialog({
    title: "Revert changes",
    message: "Restore your project files back to the exact state before this turn?",
    confirmText: "Revert",
    danger: true,
  });
  if (!ok) return;
  const res = await fetch("/api/projects/revert", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectDir: state.activeProjectPath, snapshotId }),
  });
  const data = await res.json();
  if (data.ok) {
    await showInAppDialog({
      title: "Reverted",
      message: `Restored ${data.restored} project file(s) to the previous state.`,
      confirmText: "OK",
    });
    // Reload any open preview/files tabs
    agState.tabs.forEach((t) => {
      if (t.type === "browser" && t.id === agState.activeId) renderAgTabBody();
    });
  } else {
    await showInAppDialog({ title: "Revert failed", message: data.error || "Could not revert", confirmText: "Close" });
  }
}

function saveProjectFeed(projectPath) {
  if (!projectPath) return;
  const feed = $("#proj-feed");
  if (feed) localStorage.setItem(`iegravity_proj_${projectPath}`, feed.innerHTML);
}

async function openExistingProjectView(p) {
  state.activeProjectPath = p.path;
  state.workFolder = p.path;
  updatePinButtonUi(p.path);
  switchMainView("project");
  const tp = $("#titlebar-target-pill");
  tp.textContent = p.sessionKind === "chat" ? `💬 ${p.name}` : `🧩 ${p.name}`;
  tp.classList.remove("hidden");
  $("#proj-panel-name").textContent = p.name;
  $("#proj-panel-status").textContent = p.status || "Ready";
  $("#proj-panel-status").className = "proj-status-pill";
  ["study", "build", "check", "ready"].forEach((s) => setProjectStep(s, p.sessionKind === "chat" ? "Pending" : "Done", p.sessionKind === "chat" ? "" : "done"));

  const feed = $("#proj-feed");
  let saved = localStorage.getItem(`iegravity_proj_${p.path}`);
  if (!saved && p.hasChatHistory) {
    try {
      const r = await fetch(`/api/projects/load-chat?path=${encodeURIComponent(p.path)}`);
      const out = await r.json();
      if (out.ok && out.data?.html) saved = out.data.html;
    } catch {}
  }
  if (saved) {
    feed.innerHTML = saved;
    rehydrateProjectFeed(feed);
  } else {
    feed.innerHTML = `
      ${p.request ? buildUserTurnHtml(p.request) : ""}
      <div class="proj-ready-card">
        <div><strong>Project: ${escapeHtml(p.name)}</strong><div class="setting-desc">${escapeHtml(p.path)}</div></div>
        <button class="btn-outline" id="proj-ready-open-btn">▶ Open / Preview</button>
      </div>`;
    feed.querySelector("#proj-ready-open-btn")?.addEventListener("click", () => $("#proj-open-result-btn").click());
    rehydrateProjectFeed(feed);
  }
  feed.scrollTop = feed.scrollHeight;
}

async function openActiveProject(name, target, request, projectFolder = null) {
  state.activeProjectPath = projectFolder || state.workFolder || null;
  switchMainView("project");
  const tp = $("#titlebar-target-pill");
  tp.textContent = `🧩 ${name}`;
  tp.classList.remove("hidden");
  $("#proj-panel-name").textContent = name;
  $("#proj-panel-status").textContent = "Working";
  $("#proj-panel-status").className = "proj-status-pill working";
  $("#proj-stop-btn").classList.remove("hidden");
  $("#proj-panel-stop-btn").classList.remove("hidden");
  $("#proj-send-btn").classList.add("hidden");
  setProjectStep("study", "Running", "active");
  setProjectStep("build", "Pending", "");
  setProjectStep("check", "Pending", "");
  setProjectStep("ready", "Pending", "");

  const feed = $("#proj-feed");
  feed.innerHTML = buildUserTurnHtml(request);
  rehydrateProjectFeed(feed);
  const logMsg = document.createElement("div");
  logMsg.className = "proj-card-msg";
  logMsg._turnId = "turn-" + Date.now();
  logMsg.dataset.turnId = logMsg._turnId;
  logMsg._startedAt = Date.now();
  logMsg._phase = "study";
  logMsg.textContent = "Studying target and starting build…\n";
  feed.appendChild(logMsg);
  const liveTimer = setInterval(() => {
    if (logMsg._done) return;
    renderBuildLogInto(logMsg, logMsg._rawLog || "", { elapsedMs: Date.now() - logMsg._startedAt, running: true, phase: logMsg._phase, draft: logMsg._draftData, snapshotId: logMsg._snapshotId, diff: logMsg._diffData });
  }, 1000);

  try {
    await streamSse("/api/rebuild", {
      target: target || "-",
      request,
      projectFolder,
      rounds: state.settings.rounds,
      backend: state.activeBackend || null,
      buildWith: state.buildWith || "auto",
      localAssets: Boolean($("#proj-gen-assets")?.checked),
      mode: state.settings.inspectionMode,
      allowRun: !state.settings.askFirst,
    }, (ev, data) => {
      if (ev === "started") {
        state.currentJobId = data.jobId;
        if (data.snapshotId) {
          logMsg._snapshotId = data.snapshotId;
          logMsg.dataset.snapshotId = data.snapshotId;
        }
      } else if (ev === "draft") {
        logMsg._draftData = data;
        renderBuildLogInto(logMsg, logMsg._rawLog || "", { elapsedMs: Date.now() - logMsg._startedAt, running: true, phase: logMsg._phase, draft: data, snapshotId: logMsg._snapshotId, diff: logMsg._diffData });
      } else if (ev === "log") {
        logMsg._rawLog = (logMsg._rawLog || "") + data.text;
        const low = data.text.toLowerCase();
        if (low.includes("[build]") || low.includes("getting the builder ready")) logMsg._phase = "build";
        if (low.includes("[check]") || low.includes("checking the build")) logMsg._phase = "check";
        if (low.includes("[ready]")) logMsg._phase = "ready";
        renderBuildLogInto(logMsg, logMsg._rawLog, { elapsedMs: Date.now() - logMsg._startedAt, running: true, phase: logMsg._phase, draft: logMsg._draftData, snapshotId: logMsg._snapshotId, diff: logMsg._diffData });
        const m = data.text.match(/Project:\s*(.+)/);
        if (m && m[1]) state.activeProjectPath = m[1].trim();
        updateProgressFromLogChunk(data.text);
        feed.scrollTop = feed.scrollHeight;
      } else if (ev === "diff") {
        logMsg._diffData = data;
        agState.lastDiff = data;
        saveTurnDiff(state.activeProjectPath, logMsg._turnId, data);
        renderBuildLogInto(logMsg, logMsg._rawLog || "", { elapsedMs: Date.now() - logMsg._startedAt, running: false, phase: "done", draft: logMsg._draftData, snapshotId: logMsg._snapshotId || data.snapshotId, diff: data });
      } else if (ev === "done") {
        logMsg._done = true;
        clearInterval(liveTimer);
        if (data.snapshotId) {
          logMsg._snapshotId = data.snapshotId;
          logMsg.dataset.snapshotId = data.snapshotId;
        }
        const ok = data.code === 0;
        renderBuildLogInto(logMsg, logMsg._rawLog || logMsg.textContent, { elapsedMs: Date.now() - logMsg._startedAt, running: false, phase: ok ? "done" : logMsg._phase, draft: logMsg._draftData, snapshotId: logMsg._snapshotId || data.snapshotId, diff: logMsg._diffData });
        ["study", "build", "check", "ready"].forEach((s) => setProjectStep(s, ok ? "Done" : "Stopped", ok ? "done" : ""));
        $("#proj-panel-status").textContent = ok ? "Ready" : `Exited (${data.code})`;
        $("#proj-panel-status").className = "proj-status-pill";
        if (ok) {
          const readyCard = document.createElement("div");
          readyCard.className = "proj-ready-card";
          readyCard.innerHTML = `<div><strong>Your project is ready</strong><div class="setting-desc">Try it out, then ask below for any changes.</div></div><button class="btn-outline" id="proj-ready-open-btn">▶ Open / Preview</button>`;
          readyCard.querySelector("#proj-ready-open-btn").addEventListener("click", () => $("#proj-open-result-btn").click());
          feed.appendChild(readyCard);
        }
        saveProjectFeed(state.activeProjectPath);
        loadProjects();
      }
    });
  } catch (err) {
    logMsg._done = true;
    clearInterval(liveTimer);
    logMsg.textContent += err.name === "AbortError" ? "\n⏹ Cancelled by user.\n" : `\nError: ${err.message}`;
    $("#proj-panel-status").textContent = err.name === "AbortError" ? "Cancelled" : "Failed";
    $("#proj-panel-status").className = "proj-status-pill";
  } finally {
    if (!logMsg._done) {
      logMsg._done = true;
      renderBuildLogInto(logMsg, (logMsg._rawLog || logMsg.textContent) + "\nError: Build stream ended unexpectedly.", { elapsedMs: Date.now() - logMsg._startedAt, running: false, phase: logMsg._phase, draft: logMsg._draftData, snapshotId: logMsg._snapshotId, diff: logMsg._diffData });
      ["study", "build", "check", "ready"].forEach((s) => setProjectStep(s, "Stopped", ""));
      $("#proj-panel-status").textContent = "Failed";
      $("#proj-panel-status").className = "proj-status-pill";
    }
    clearInterval(liveTimer);
    state.currentJobId = null;
    $("#proj-stop-btn").classList.add("hidden");
    $("#proj-panel-stop-btn").classList.add("hidden");
    $("#proj-send-btn").classList.remove("hidden");
  }
}

$("#proj-chat-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#proj-chat-form").requestSubmit(); }
});
$("#proj-chat-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = $("#proj-chat-input").value.trim();
  const atts = consumeChatAttachments("proj-chat-input");
  if (!q && atts.length === 0) return;
  $("#proj-chat-input").value = "";
  const feed = $("#proj-feed");
  const userTurn = document.createElement("div");
  userTurn.className = "proj-user-turn";
  const u = document.createElement("div");
  u.className = "proj-bubble-user";
  renderUserBubbleWithAttachments(u, q, atts);
  const actions = document.createElement("div");
  actions.className = "ag-msg-actions user-actions";
  actions.innerHTML = `
    <button type="button" class="ag-icon-action ag-copy-btn" title="Copy">${AG_COPY_SVG}</button>
    <button type="button" class="ag-icon-action ag-undo-btn" title="Undo to this point">${AG_UNDO_SVG}</button>
  `;
  userTurn.appendChild(u);
  userTurn.appendChild(actions);
  feed.appendChild(userTurn);
  actions.querySelector(".ag-copy-btn").addEventListener("click", (e) => copyWithButtonFeedback(e.currentTarget, q));
  actions.querySelector(".ag-undo-btn").addEventListener("click", () => undoToTurn(userTurn));

  const fullPrompt = buildPromptWithAttachments(q, atts);

  const actionMode = $("#proj-action-mode .seg-btn.active")?.dataset.val || "auto";
  let isConversational = false;
  if (actionMode === "auto") {
    const idata = await classifyUserPrompt(q, state.activeProjectPath || "");
    if (idata.intent === "ui_action") {
      const msg = await executeChatUiAction(idata);
      const a = document.createElement("div");
      a.className = "proj-card-msg";
      a.textContent = msg || "Done.";
      feed.appendChild(a);
      feed.scrollTop = feed.scrollHeight;
      return;
    }
    if (idata.intent === "preview_url" && idata.url) {
      openPreviewUrlInBrowser(idata.url);
      const a = document.createElement("div");
      a.className = "proj-card-msg";
      a.textContent = `Opened preview for ${idata.url}`;
      feed.appendChild(a);
      feed.scrollTop = feed.scrollHeight;
      return;
    }
    isConversational = Boolean(idata.conversational);
  }
  const endpoint = (actionMode === "ask" || isConversational) ? "/api/chat" : "/api/rebuild";

  const a = document.createElement("div");
  a.className = "proj-card-msg";
  a._turnId = "turn-" + Date.now();
  a.dataset.turnId = a._turnId;
  a._startedAt = Date.now();
  a._phase = "study";
  a.textContent = "Thinking…";
  feed.appendChild(a);
  const chatLiveTimer = endpoint === "/api/rebuild" ? setInterval(() => {
    if (a._done) return;
    renderBuildLogInto(a, a._rawLog || "", { elapsedMs: Date.now() - a._startedAt, running: true, phase: a._phase, draft: a._draftData, snapshotId: a._snapshotId, diff: a._diffData });
  }, 1000) : null;
  feed.scrollTop = feed.scrollHeight;
  $("#proj-stop-btn").classList.remove("hidden");
  $("#proj-send-btn").classList.add("hidden");
  if (endpoint === "/api/rebuild") {
    $("#proj-panel-status").textContent = "Working";
    $("#proj-panel-status").className = "proj-status-pill working";
    $("#proj-panel-stop-btn").classList.remove("hidden");
    setProjectStep("study", "Running", "active");
    setProjectStep("build", "Pending", "");
    setProjectStep("check", "Pending", "");
    setProjectStep("ready", "Pending", "");
  }
  let acc = "";
  const payload = endpoint === "/api/rebuild"
    ? {
        target: "-", request: fullPrompt, projectFolder: state.activeProjectPath,
        rounds: state.settings.rounds, backend: state.activeBackend || null,
        buildWith: state.buildWith || "auto",
        localAssets: Boolean($("#proj-gen-assets")?.checked),
        mode: state.settings.inspectionMode, allowRun: !state.settings.askFirst,
      }
    : {
        question: fullPrompt, project: state.activeProjectPath || null,
        backend: state.activeBackend || null, mode: state.settings.inspectionMode,
        buildWith: state.buildWith || "auto",
        localAssets: Boolean($("#proj-gen-assets")?.checked),
        rounds: state.settings.rounds,
        allowRun: !state.settings.askFirst,
      };

  await streamSse(endpoint, payload, (ev, data) => {
    if (ev === "started") {
      state.currentJobId = data.jobId;
      if (data.snapshotId) {
        a._snapshotId = data.snapshotId;
        a.dataset.snapshotId = data.snapshotId;
      }
    } else if (ev === "draft") {
      a._draftData = data;
      renderBuildLogInto(a, acc, { elapsedMs: Date.now() - a._startedAt, running: true, phase: a._phase, draft: data, snapshotId: a._snapshotId, diff: a._diffData });
    } else if (ev === "log") {
      acc += data.text;
      a._rawLog = acc;
      const low = data.text.toLowerCase();
      if (low.includes("[build]") || low.includes("getting the builder ready")) a._phase = "build";
      if (low.includes("[check]") || low.includes("checking the build")) a._phase = "check";
      if (low.includes("[ready]")) a._phase = "ready";
      renderBuildLogInto(a, acc, { elapsedMs: Date.now() - a._startedAt, running: true, phase: a._phase, draft: a._draftData, snapshotId: a._snapshotId, diff: a._diffData });
      updateProgressFromLogChunk(data.text);
    } else if (ev === "diff") {
      a._diffData = data;
      agState.lastDiff = data;
      saveTurnDiff(state.activeProjectPath, a._turnId, data);
      renderBuildLogInto(a, acc, { elapsedMs: Date.now() - a._startedAt, running: false, phase: "done", draft: a._draftData, snapshotId: a._snapshotId || data.snapshotId, diff: data });
    } else if (ev === "done" && endpoint === "/api/rebuild") {
      a._done = true;
      if (chatLiveTimer) clearInterval(chatLiveTimer);
      if (data.snapshotId) {
        a._snapshotId = data.snapshotId;
        a.dataset.snapshotId = data.snapshotId;
      }
      const ok = data.code === 0;
      renderBuildLogInto(a, acc, { elapsedMs: Date.now() - a._startedAt, running: false, phase: ok ? "done" : a._phase, draft: a._draftData, snapshotId: a._snapshotId || data.snapshotId, diff: a._diffData });
      ["study", "build", "check", "ready"].forEach((s) => setProjectStep(s, ok ? "Done" : "Stopped", ok ? "done" : ""));
      $("#proj-panel-status").textContent = ok ? "Ready" : `Exited (${data.code})`;
      $("#proj-panel-status").className = "proj-status-pill";
      $("#proj-panel-stop-btn").classList.add("hidden");
      loadProjects();
    } else if (ev === "event") {
      if (data.error) {
        const msg = data.error.message || JSON.stringify(data.error);
        acc += (acc ? "\n" : "") + `Error: ${msg}`;
        renderBuildLogInto(a, acc);
      } else if (data.kind === "received" || data.type === "message" || data.type === "summary" || data.type === "text") {
        const txt = data.text || data.content || data.message || "";
        if (txt) { acc += (acc ? "\n" : "") + txt; renderBuildLogInto(a, acc); }
      } else if (data.type === "tool_call" || data.type === "tool_result") {
        const det = document.createElement("details");
        det.className = "ag-step-card";
        det.innerHTML = `<summary><span class="ag-step-summary-left"><span class="ag-step-chevron">▸</span><span>${escapeHtml(data.type)}: ${escapeHtml(data.tool || data.name || "tool")}</span></span></summary><div class="ag-step-detail-body">${escapeHtml(JSON.stringify(data, null, 2))}</div></details>`;
        a.appendChild(det);
      }
    } else if (ev === "note") {
      if (data.text && !data.text.includes("tokens in")) {
        acc += (acc ? "\n" : "") + data.text;
        renderBuildLogInto(a, acc);
        if (/web_search|fetch_url|read_file|list_files/.test(data.text)) {
          setProjectStep("study", "Running", "active");
        } else if (/build_app|write_file|edit_file/.test(data.text)) {
          setProjectStep("study", "Done", "done");
          setProjectStep("build", "Running", "active");
        } else if (/run_command/.test(data.text)) {
          setProjectStep("build", "Done", "done");
          setProjectStep("check", "Running", "active");
        }
      }
    } else if (ev === "done" && endpoint === "/api/chat" && data.code === 0 && acc.includes("🔧")) {
      ["study", "build", "check", "ready"].forEach((s) => setProjectStep(s, "Done", "done"));
      $("#proj-panel-status").textContent = "Ready";
      $("#proj-panel-status").className = "proj-status-pill";
    }
    feed.scrollTop = feed.scrollHeight;
  }).catch((err) => {
    a._done = true;
    if (chatLiveTimer) clearInterval(chatLiveTimer);
    a.textContent = err.name === "AbortError" ? "⏹ Cancelled." : `Error: ${err.message}`;
    if (endpoint === "/api/rebuild") {
      $("#proj-panel-status").textContent = err.name === "AbortError" ? "Cancelled" : "Failed";
      $("#proj-panel-status").className = "proj-status-pill";
      $("#proj-panel-stop-btn").classList.add("hidden");
    }
  });
  if (!a._done && endpoint === "/api/rebuild") {
    a._done = true;
    acc += (acc ? "\n" : "") + "Error: Build stream ended unexpectedly.";
    renderBuildLogInto(a, acc, { elapsedMs: Date.now() - a._startedAt, running: false, phase: a._phase, draft: a._draftData, snapshotId: a._snapshotId, diff: a._diffData });
    ["study", "build", "check", "ready"].forEach((s) => setProjectStep(s, "Stopped", ""));
    $("#proj-panel-status").textContent = "Failed";
    $("#proj-panel-status").className = "proj-status-pill";
    $("#proj-panel-stop-btn").classList.add("hidden");
  }
  a._done = true;
  if (chatLiveTimer) clearInterval(chatLiveTimer);
  state.currentJobId = null;
  $("#proj-stop-btn").classList.add("hidden");
  $("#proj-send-btn").classList.remove("hidden");
  saveProjectFeed(state.activeProjectPath);
  if (state.activeProjectPath) {
    persistChatToServer(state.activeProjectPath, endpoint === "/api/rebuild" ? "project" : "chat", null, feed.innerHTML, "");
  }
});

// Work on my project
$("#work-folder-btn").addEventListener("click", async () => {
  const val = await pickNativeFolder(state.workFolder || state.settings.projectsDir);
  if (val) { state.workFolder = val; $("#work-folder-label").textContent = state.workFolder; }
});

// Just look inside (3 split cards: App/File, Website modal, Game files)
let lookActiveTarget = null;

function showLookSubView(sub) {
  const isDeep = state.settings.inspectionMode === "deep";
  $("#look-cleanroom-gate").classList.toggle("hidden", isDeep);
  $("#look-deep-panel").classList.toggle("hidden", !isDeep || sub !== "cards");
  $("#look-game-view").classList.toggle("hidden", !isDeep || sub !== "game");
  $("#look-study-view").classList.toggle("hidden", !isDeep || sub !== "study");
}

$("#look-back-cards-btn").addEventListener("click", () => showLookSubView("cards"));

$("#turn-on-deep-btn").addEventListener("click", () => {
  state.settings.inspectionMode = "deep";
  saveSettings("deep_mode", true);
  if (!localStorage.getItem("craft_ghidra_prompted")) $("#ghidra-modal").classList.remove("hidden");
});
$("#ghidra-notnow-btn").addEventListener("click", () => {
  localStorage.setItem("craft_ghidra_prompted", "1");
  $("#ghidra-modal").classList.add("hidden");
});
$("#ghidra-have-btn").addEventListener("click", () => {
  $("#ghidra-modal").classList.add("hidden");
  openSettings("engines");
});
$("#ghidra-download-btn").addEventListener("click", () => {
  localStorage.setItem("craft_ghidra_prompted", "1");
  $("#ghidra-modal").classList.add("hidden");
  openSettings("engines");
  installEngine("ghidra");
});

// Card 1: An app or a file
$("#look-card-app").addEventListener("click", async () => {
  const filePath = await pickNativeFile();
  if (!filePath) return;
  lookActiveTarget = filePath;
  const name = filePath.split(/[\\/]/).pop();
  $("#look-side-name").textContent = name;
  $("#look-side-sub").textContent = "Inspecting file";
  showLookSubView("study");

  const feed = $("#look-study-feed");
  feed.innerHTML = `<div class="proj-card-msg">Analyzing <strong>${escapeHtml(name)}</strong>…</div>`;
  const res = await fetch("/api/triage", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: filePath, mode: "deep" }),
  });
  const data = await res.json();
  const summary = data.data?.result || data.data || data;
  $("#look-side-sub").textContent = summary.kind ? `Kind: ${summary.kind}` : "Program";
  feed.innerHTML = `
    <div class="proj-card-msg">
      <div class="re-banner"><span class="re-pill seen">Seen it</span><span>Opened <strong>${escapeHtml(name)}</strong></span></div>
      <details class="re-meta-details" open><summary>The raw result</summary><pre>${escapeHtml(JSON.stringify(summary, null, 2))}</pre></details>
    </div>`;
});

// Card 2: A website (Modal -> Approval -> web-site-open)
$("#look-card-website").addEventListener("click", () => {
  $("#look-website-modal").classList.remove("hidden");
  $("#look-modal-url").value = "";
  $("#look-modal-url").focus();
});
$("#look-modal-cancel-btn").addEventListener("click", () => $("#look-website-modal").classList.add("hidden"));
$("#look-website-modal").addEventListener("click", (e) => {
  if (e.target === $("#look-website-modal")) $("#look-website-modal").classList.add("hidden");
});

$("#look-modal-open-btn").addEventListener("click", () => {
  const rawUrl = $("#look-modal-url").value.trim();
  if (!rawUrl) return $("#look-modal-url").focus();
  $("#look-website-modal").classList.add("hidden");
  lookActiveTarget = rawUrl;
  $("#look-side-name").textContent = rawUrl;
  $("#look-side-sub").textContent = "Website";
  showLookSubView("study");

  const feed = $("#look-study-feed");
  feed.innerHTML = "";
  const appCard = document.createElement("div");
  appCard.className = "approval-card";
  appCard.innerHTML = `
    <div class="approval-title">🛡 May I run "Open a website"?</div>
    <div class="setting-desc mb-12">Open a website runs a browser to inspect the page, so it needs your OK first.</div>
    <div class="inline-actions">
      <button type="button" class="btn-dark" data-allow="once">Allow once</button>
      <button type="button" class="btn-outline" data-allow="always">Always for this project</button>
      <button type="button" class="btn-outline" data-allow="deny">Don't allow</button>
    </div>`;
  feed.appendChild(appCard);

  appCard.querySelectorAll("[data-allow]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const choice = btn.dataset.allow;
      if (choice === "deny") {
        appCard.innerHTML = `<div class="approval-title">🛡 "Open a website" was not allowed.</div>`;
        return;
      }
      appCard.innerHTML = `<div class="approval-title">🛡 May I run "Open a website"?</div><div class="setting-desc">Allowed for this project.</div>`;
      if (!/^https?:\/\//i.test(rawUrl)) {
        const warn = document.createElement("div");
        warn.className = "proj-card-msg";
        warn.style.borderColor = "#fca5a5";
        warn.innerHTML = `<strong>⚠ "${escapeHtml(rawUrl)}" is not a full web address</strong><div class="setting-desc mt-6">Give a full address such as https://example.com.</div>`;
        feed.appendChild(warn);
        return;
      }
      const prog = document.createElement("div");
      prog.className = "proj-card-msg";
      prog.textContent = `Working on opening ${rawUrl}…`;
      feed.appendChild(prog);

      const res = await fetch("/api/tools/run", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command: "web-site-open", args: ["--url", rawUrl], mode: "deep", allowRun: true }),
      });
      const out = await res.json();
      const resultObj = out.data?.result || out.data || out;
      const title = resultObj.title || rawUrl;
      prog.innerHTML = `
        <div class="re-banner"><span class="re-pill seen">Seen it</span><span>Web site open — Opened <strong>${escapeHtml(rawUrl)}</strong>: "${escapeHtml(title)}"</span></div>
        <details class="re-meta-details" open><summary>The raw result</summary><pre>${escapeHtml(JSON.stringify(resultObj, null, 2))}</pre></details>`;
      feed.scrollTop = feed.scrollHeight;
    });
  });
});

// Study chat & Try asking
async function askLookStudy(q) {
  const atts = typeof takePendingAttachments === "function" ? takePendingAttachments("look-study-input") : [];
  if (!q.trim() && atts.length === 0) return;
  const fullQ = buildPromptWithAttachments(q, atts);
  const feed = $("#look-study-feed");
  const u = document.createElement("div");
  u.className = "proj-bubble-user";
  u.textContent = q;
  feed.appendChild(u);

  const idata = await classifyUserPrompt(q, lookActiveTarget || "");
  if (idata.intent === "preview_url" && idata.url) {
    openPreviewUrlInBrowser(idata.url);
    const a = document.createElement("div");
    a.className = "proj-card-msg";
    a.textContent = `Opened preview for ${idata.url}`;
    feed.appendChild(a);
    feed.scrollTop = feed.scrollHeight;
    return;
  }

  const a = document.createElement("div");
  a.className = "proj-card-msg";
  a.textContent = "Working on your answer…";
  feed.appendChild(a);
  feed.scrollTop = feed.scrollHeight;

  let acc = "";
  await streamSse("/api/chat", {
    question: fullQ, target: lookActiveTarget || null,
    backend: state.activeBackend || null, mode: "deep",
    beginner: $("#look-explain-new").checked,
  }, (ev, data) => {
    if (ev === "event") {
      const txt = data.text || data.content || data.message || "";
      if (txt) { acc += txt; a.textContent = acc; }
    } else if (ev === "note") { acc += data.text; a.textContent = acc; }
    feed.scrollTop = feed.scrollHeight;
  }).catch((err) => (a.textContent = `Error: ${err.message}`));
}

$("#look-study-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#look-study-form").requestSubmit(); }
});
$("#look-study-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("#look-study-input").value.trim();
  if (!q) return;
  $("#look-study-input").value = "";
  askLookStudy(q);
});
$$(".try-ask-btn").forEach((b) => b.addEventListener("click", () => askLookStudy(b.dataset.ask)));

// Card 3: A game's files
$("#look-card-game").addEventListener("click", () => showLookSubView("game"));
$("#look-game-pick-btn").addEventListener("click", async () => {
  const folder = await pickNativeFolder();
  if (!folder) return;
  $("#look-game-path").textContent = folder;
  $("#look-game-pick-btn").textContent = "📁 Pick another game";
  const box = $("#look-game-status");
  box.classList.remove("hidden");
  box.innerHTML = `<div class="setting-label">Looking for the game's files…</div>`;

  const res = await fetch("/api/triage", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: folder, mode: "deep" }),
  });
  const data = await res.json();
  const result = data.data?.result || data.data || {};
  const text = JSON.stringify(result, null, 2);
  if (text.includes("Stride") || text.includes("O3DE") || text.includes("Godot")) {
    box.innerHTML = `<div class="re-banner"><span class="re-pill seen">Found game files</span></div><pre class="log-box">${escapeHtml(text)}</pre>`;
  } else {
    box.innerHTML = `<div class="wb-empty-center wide-empty"><div class="wb-empty-icon">📦</div><div class="wb-empty-title">No game files here</div><div class="wb-empty-desc">No Stride, O3DE, or Godot game archives were found. Pick the folder the game is installed in.</div></div>`;
  }
});

// ================= WORKBENCH (Full Reverse Engineering) =================
const SYMBOL_TITLES = {
  functions: "Functions", strings: "Strings", imports: "Imports / Exports",
  sections: "Sections", modules: "Modules", classes: "Classes", resources: "Resources",
};
const wbState = {
  targets: [],
  activeTarget: null,
  activeRail: "targets",
  activeVtab: "pseudo",
  hasResult: false,
  reData: null,
  fnView: { pseudocode: "", disassembly: "", hex: "", graph: "" },
  tools: [],
  jobs: [],
  findings: [],
  findingsFilter: "Decompiled",
};

function addWbFinding(category, title, subtitle, tab, payload) {
  const existing = wbState.findings.find((f) => f.category === category && f.title === title);
  if (existing) {
    existing.payload = payload;
    renderWbFindings();
    return;
  }
  wbState.findings.unshift({ id: crypto.randomUUID(), category, title, subtitle, tab, payload });
  renderWbFindings();
}

function renderWbFindings() {
  const cats = ["Functions", "Strings", "Imports / Exports", "Call graph", "Decompiled", "Other"];
  const counts = Object.fromEntries(cats.map((c) => [c, 0]));
  wbState.findings.forEach((f) => { counts[f.category] = (counts[f.category] || 0) + 1; });

  const totalEl = $("#wb-findings-count");
  if (totalEl) totalEl.textContent = wbState.findings.length;

  const chipsBox = $("#wb-rail-findings .wb-filter-chips");
  if (chipsBox) {
    chipsBox.innerHTML = "";
    cats.forEach((c) => {
      const btn = document.createElement("button");
      btn.className = `wb-chip ${wbState.findingsFilter === c ? "active" : ""}`;
      btn.textContent = `${c} ${counts[c]}`;
      btn.addEventListener("click", () => {
        wbState.findingsFilter = c;
        renderWbFindings();
      });
      chipsBox.appendChild(btn);
    });
  }

  const body = $("#wb-findings-body");
  if (!body) return;
  const list = wbState.findings.filter((f) => f.category === wbState.findingsFilter);
  if (list.length === 0) {
    body.className = "wb-empty-center";
    body.innerHTML = `<div class="wb-empty-icon">↺</div><div class="wb-empty-title">No saved findings yet</div><div class="wb-empty-desc">What tools find is saved here; nothing runs again to show it.</div>`;
    return;
  }
  body.className = "wb-symbol-list";
  body.innerHTML = "";
  list.forEach((f) => {
    const btn = document.createElement("button");
    btn.className = "wb-symbol-row";
    btn.innerHTML = `<div class="wb-fn-left"><span class="wb-fn-name">${escapeHtml(f.title)}</span><span class="wb-fn-addr">${escapeHtml(f.subtitle)}</span></div>`;
    btn.addEventListener("click", () => {
      wbState.activeVtab = f.tab;
      $$(".wb-vtab").forEach((x) => x.classList.toggle("active", x.dataset.wbVtab === f.tab));
      if (f.tab === "pseudo") wbState.fnView.rawPseudocode = f.payload;
      else if (f.tab === "disasm") wbState.fnView.rawDisasm = f.payload;
      else if (f.tab === "hex") wbState.fnView.rawHex = f.payload;
      else if (f.tab === "graph") wbState.fnView.rawGraph = f.payload;
      else if (f.tab === "result") $("#wb-result-pre").textContent = JSON.stringify(f.payload, null, 2);
      renderWbViewer();
    });
    body.appendChild(btn);
  });
}

function startWbJob(label) {
  const job = { id: crypto.randomUUID(), label, status: "running", start: performance.now(), duration: "…" };
  wbState.jobs.unshift(job);
  renderWbJobs();
  return (ok = true) => {
    job.status = ok ? "done" : "error";
    job.duration = `${((performance.now() - job.start) / 1000).toFixed(1)}s`;
    renderWbJobs();
  };
}

function renderWbJobs() {
  const box = $("#wb-jobs-list");
  if (!box) return;
  if (wbState.jobs.length === 0) {
    box.innerHTML = `<div class="setting-desc">No jobs yet. Long tasks show their progress here, and you can cancel them.</div>`;
    return;
  }
  box.innerHTML = "";
  wbState.jobs.forEach((j) => {
    const row = document.createElement("div");
    row.className = "wb-job-row";
    const icon = j.status === "done" ? `<span class="wb-job-ok">✓</span>` : j.status === "error" ? `<span class="wb-job-err">✕</span>` : `<span class="wb-job-run">⏳</span>`;
    row.innerHTML = `${icon}<span>${escapeHtml(j.label)}</span><span class="wb-job-dur">${escapeHtml(j.duration)}</span>`;
    box.appendChild(row);
  });
  const clearBtn = document.createElement("button");
  clearBtn.className = "text-link-btn mt-10";
  clearBtn.textContent = "Clear finished";
  clearBtn.addEventListener("click", () => {
    wbState.jobs = wbState.jobs.filter((j) => j.status === "running");
    renderWbJobs();
  });
  box.appendChild(clearBtn);
}

function appendWbLog(msg) {
  const el = $("#wb-log-feed");
  if (!el) return;
  const t = ((performance.now() / 1000) + 5400).toFixed(2);
  el.textContent += `${t}  ${msg}\n`;
  el.scrollTop = el.scrollHeight;
}

function renderWbViewer() {
  const tab = wbState.activeVtab;
  const pre = $("#wb-result-pre");
  const emptyRes = $("#wb-empty-result");
  const emptyOpen = $("#wb-empty-open");

  if (!wbState.activeTarget && !wbState.hasResult) {
    pre.classList.add("hidden");
    emptyRes.classList.toggle("hidden", tab !== "result");
    emptyOpen.classList.toggle("hidden", tab === "result");
    return;
  }

  emptyOpen.classList.add("hidden");
  emptyRes.classList.add("hidden");
  pre.classList.remove("hidden");

  if (wbState.cleanRoomBlocked) {
    pre.innerHTML = `<div class="re-banner"><span class="re-pill guess">Clean room</span><span>Looking inside code and files requires <strong>Deep mode</strong> (uses ieGravity's built-in decompiler, or Ghidra if installed).</span><button id="wb-enable-deep-inline" class="btn-dark small">🔬 Turn on Deep mode</button></div>`;
    $("#wb-enable-deep-inline")?.addEventListener("click", () => {
      state.settings.inspectionMode = "deep";
      saveSettings("deep_mode", true);
      if (wbState.activeTarget) openWbTargetPath(wbState.activeTarget);
    });
    return;
  }

  if (tab === "pseudo") {
    const d = wbState.fnView.rawPseudocode;
    if (!d) { pre.textContent = "Select a function in the Functions ({}) panel to view its Pseudo-C (built-in decompiler)."; return; }
    const note = d.engine ? `Built-in decompiler (${d.engine})` : "Built-in decompiler";
    const { pseudo_code, ...meta } = d;
    pre.innerHTML = `
      <div class="re-banner"><span class="re-pill guess">Best guess</span><span>Pseudo-C for <strong>${escapeHtml(d.function || "")}</strong> — ${escapeHtml(note)}</span></div>
      <details class="re-meta-details"><summary>Metadata &amp; Details (${Object.keys(meta).length} fields: signature, calls, gotos, inline_asm, structured…)</summary><pre>${escapeHtml(JSON.stringify(meta, null, 2))}</pre></details>
      <pre class="wb-code-pre">${escapeHtml(pseudo_code || JSON.stringify(d, null, 2))}</pre>`;
  } else if (tab === "disasm") {
    const d = wbState.fnView.rawDisasm;
    if (!d) { pre.textContent = "Select a function in the Functions ({}) panel to view its Disassembly."; return; }
    const { assembly, ...meta } = d;
    pre.innerHTML = `
      <div class="re-banner"><span class="re-pill seen">Seen it</span><span>${escapeHtml(String(d.instructions || ""))} instructions of <strong>${escapeHtml(d.function || "")}</strong></span></div>
      <details class="re-meta-details"><summary>Metadata &amp; Details (${Object.keys(meta).length} fields)</summary><pre>${escapeHtml(JSON.stringify(meta, null, 2))}</pre></details>
      <pre class="wb-code-pre">${escapeHtml(assembly || JSON.stringify(d, null, 2))}</pre>`;
  } else if (tab === "hex") {
    const d = wbState.fnView.rawHex;
    if (!d) { pre.textContent = "Select a function in the Functions ({}) panel to view its Hex bytes."; return; }
    const { hex, ascii, ...meta } = d;
    pre.innerHTML = `
      <div class="re-banner"><span class="re-pill seen">Seen it</span><span>${escapeHtml(String(d.length || ""))} bytes at <strong>${escapeHtml(d.address || "")}</strong> (offset ${escapeHtml(String(d.file_offset || ""))})</span></div>
      <details class="re-meta-details"><summary>Metadata &amp; Details (${Object.keys(meta).length} fields)</summary><pre>${escapeHtml(JSON.stringify(meta, null, 2))}</pre></details>
      <pre class="wb-code-pre">ASCII:\n${escapeHtml(ascii || "")}\n\nHEX:\n${escapeHtml(hex || JSON.stringify(d, null, 2))}</pre>`;
  } else if (tab === "graph") {
    const d = wbState.fnView.rawGraph;
    if (!d) { pre.textContent = "Select a function in the Functions ({}) panel to view its Call Graph."; return; }
    pre.innerHTML = `<div class="re-banner"><span class="re-pill worked">Worked it out</span><span>Call graph for <strong>${escapeHtml(d.root?.name || "")}</strong> (${escapeHtml(d.direction || "forward")})</span></div><pre class="wb-code-pre">${escapeHtml(JSON.stringify(d, null, 2))}</pre>`;
  } else if (tab === "source") {
    if (!wbState.activeTarget) { pre.textContent = "Open a binary target first to export or view Pseudo-C source."; return; }
    pre.innerHTML = `
      <div class="re-banner">
        <span>Export decompiled Pseudo-C source files (<code>native_source_folder_write</code>)</span>
        <button id="wb-export-source-btn" class="btn-dark small">📄 Export Source Folder</button>
      </div>
      <pre id="wb-source-out" class="wb-code-pre">${escapeHtml(wbState.sourceOut || "Click 'Export Source Folder' to generate .c source files for this binary.")}</pre>`;
    $("#wb-export-source-btn")?.addEventListener("click", async () => {
      $("#wb-source-out").textContent = "Exporting Pseudo-C source files…";
      const outDir = await pickNativeFolder(state.settings.projectsDir);
      const res = await fetch("/api/re/source", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: wbState.activeTarget, outputDir: outDir || undefined, mode: state.settings.inspectionMode }),
      });
      const data = await res.json();
      wbState.sourceOut = JSON.stringify(data.data || data, null, 2);
      $("#wb-source-out").textContent = wbState.sourceOut;
      appendWbLog(`Exported source to ${data.outputDir || "folder"}`);
    });
  } else if (tab === "network") {
    pre.innerHTML = `
      <div class="wb-empty-center wide-empty" style="margin-top:40px;">
        <div class="wb-empty-icon">⚠</div>
        <div class="wb-empty-title">No browser endpoint or packet capture open</div>
        <div class="wb-empty-desc">Network captures require a website URL / loopback CDP endpoint (<code>--remote-debugging-port</code>) or a <code>.pcap</code> / <code>.har</code> capture file.</div>
        <div class="inline-actions mt-12" style="justify-content:center;">
          <input id="wb-net-url" type="text" placeholder="https://example.com or http://127.0.0.1:9222" style="max-width:280px;" />
          <button id="wb-net-open-btn" class="btn-outline">Inspect</button>
        </div>
      </div>`;
    $("#wb-net-open-btn")?.addEventListener("click", async () => {
      const u = $("#wb-net-url").value.trim();
      if (!u) return;
      appendWbLog(`Inspecting network for ${u}…`);
      const res = await fetch("/api/tools/run", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command: "web-site-open", args: ["--url", u], mode: state.settings.inspectionMode }),
      });
      const data = await res.json();
      wbState.hasResult = true;
      $("#wb-result-pre").textContent = JSON.stringify(data.data || data, null, 2);
    });
  }
}

function renderSymbolPane() {
  const rail = wbState.activeRail;
  const body = $("#wb-symbol-body");
  const filter = $("#wb-symbol-filter").value.trim().toLowerCase();
  if (!wbState.reData) {
    body.className = "wb-empty-center";
    body.innerHTML = `<div class="wb-empty-icon">📁</div><div class="wb-empty-title">Nothing open</div><div class="wb-empty-desc mb-12">Open a file or drop one here.</div><button id="wb-symbol-open-btn" type="button" class="btn-dark">📁 Open...</button>`;
    $("#wb-symbol-open-btn").addEventListener("click", openWbFile);
    return;
  }

  body.className = "wb-symbol-list";
  body.innerHTML = "";

  if (rail === "functions") {
    const fns = wbState.reData.functions?.functions || wbState.reData.functions?.items || [];
    const filtered = fns.filter((f) => !filter || `${f.name} ${f.entry} ${f.address}`.toLowerCase().includes(filter));
    if (filtered.length === 0) {
      body.innerHTML = `<div class="setting-desc">No functions found (${fns.length} total).</div>`;
      return;
    }
    filtered.slice(0, 200).forEach((fn) => {
      const addr = fn.entry || fn.address || "";
      const btn = document.createElement("button");
      btn.className = `wb-symbol-row ${wbState.selectedAddr === addr ? "active" : ""}`;
      btn.innerHTML = `<div class="wb-fn-left"><span class="wb-fn-addr">${escapeHtml(addr)}</span><span class="wb-fn-name">${escapeHtml(fn.name || "sub")}</span></div><span class="wb-fn-size">size: ${escapeHtml(String(fn.size ?? ""))}</span>`;
      btn.addEventListener("click", () => inspectFunction(fn));
      body.appendChild(btn);
    });
  } else if (rail === "strings") {
    const strs = wbState.reData.strings?.strings || wbState.reData.strings?.items || [];
    const filtered = strs.filter((s) => !filter || `${s.value || s.text || s}`.toLowerCase().includes(filter));
    filtered.slice(0, 200).forEach((s) => {
      const btn = document.createElement("button");
      btn.className = "wb-symbol-row";
      btn.textContent = `${s.address || ""}  ${s.value || s.text || JSON.stringify(s)}`;
      btn.addEventListener("click", () => showInInspector("String", s));
      body.appendChild(btn);
    });
  } else if (rail === "imports") {
    const imps = wbState.reData.imports?.imports || wbState.reData.imports?.calls || [];
    imps.slice(0, 200).forEach((imp) => {
      const btn = document.createElement("button");
      btn.className = "wb-symbol-row";
      btn.textContent = typeof imp === "string" ? imp : `${imp.library || ""} :: ${imp.name || JSON.stringify(imp)}`;
      btn.addEventListener("click", () => showInInspector("Import", imp));
      body.appendChild(btn);
    });
  } else if (rail === "sections") {
    const secs = wbState.reData.sections?.sections || [];
    const filtered = secs.filter((s) => !filter || `${s.name || ""}`.toLowerCase().includes(filter));
    if (filtered.length === 0) { body.innerHTML = `<div class="wb-empty-center"><div class="wb-empty-icon">🔍</div><div class="wb-empty-title">Nothing found</div></div>`; return; }
    filtered.forEach((sec) => {
      const btn = document.createElement("button");
      btn.className = "wb-symbol-row";
      btn.innerHTML = `<div class="wb-fn-left"><span class="wb-fn-addr">${escapeHtml(sec.address || sec.virtual_address || "")}</span><span class="wb-fn-name">${escapeHtml(sec.name || "section")}</span></div><span class="wb-fn-size">${escapeHtml(String(sec.size || sec.virtual_size || ""))}</span>`;
      btn.addEventListener("click", () => showInInspector(`Section: ${sec.name || ""}`, sec));
      body.appendChild(btn);
    });
  } else if (rail === "modules") {
    const imps = wbState.reData.imports?.libraries || wbState.reData.imports?.modules || [];
    const filtered = imps.filter((m) => !filter || JSON.stringify(m).toLowerCase().includes(filter));
    if (filtered.length === 0) { body.innerHTML = `<div class="wb-empty-center"><div class="wb-empty-icon">🔍</div><div class="wb-empty-title">Nothing found</div></div>`; return; }
    filtered.forEach((m) => {
      const btn = document.createElement("button");
      btn.className = "wb-symbol-row";
      btn.textContent = typeof m === "string" ? m : (m.name || m.library || JSON.stringify(m));
      btn.addEventListener("click", () => showInInspector("Module", m));
      body.appendChild(btn);
    });
  } else if (rail === "classes") {
    const classes = wbState.reData.exports?.classes || [];
    if (classes.length === 0) { body.innerHTML = `<div class="wb-empty-center"><div class="wb-empty-icon">🔍</div><div class="wb-empty-title">Nothing found</div></div>`; return; }
    classes.forEach((c) => {
      const btn = document.createElement("button");
      btn.className = "wb-symbol-row";
      btn.textContent = typeof c === "string" ? c : (c.name || JSON.stringify(c));
      btn.addEventListener("click", () => showInInspector("Class", c));
      body.appendChild(btn);
    });
  } else if (rail === "resources") {
    const resources = wbState.reData.resources?.entries || wbState.reData.resources?.resources || wbState.reData.resources?.items || [];
    const filtered = resources.filter((r) => !filter || `${r.name || ""} ${r.type || ""}`.toLowerCase().includes(filter));
    if (filtered.length === 0) { body.innerHTML = `<div class="wb-empty-center"><div class="wb-empty-icon">🔍</div><div class="wb-empty-title">Nothing found</div></div>`; return; }
    filtered.slice(0, 200).forEach((r) => {
      const btn = document.createElement("button");
      btn.className = "wb-symbol-row";
      btn.innerHTML = `<div class="wb-fn-left"><span class="wb-fn-addr">${escapeHtml(r.rva || r.address || "")}</span><span class="wb-fn-name">${escapeHtml(String(r.name || r.id || "resource"))}</span></div><span class="wb-fn-size">type: ${escapeHtml(String(r.type || ""))}</span>`;
      btn.addEventListener("click", () => showInInspector(`Resource: ${r.name || r.id || ""}`, r));
      body.appendChild(btn);
    });
  }
}

function showInInspector(title, obj) {
  const rows = Object.entries(obj || {}).map(([k, v]) =>
    `<div class="inspector-k">${escapeHtml(k)}</div><div class="inspector-v">${escapeHtml(typeof v === "object" ? JSON.stringify(v) : String(v))}</div>`
  ).join("");
  const targetInfo = wbState.reData?.triage?.result || wbState.reData?.triage || {};
  $("#wb-ipane-inspector").innerHTML = `
    <div class="inspector-card">
      <div class="wb-subhead">Selection</div>
      <div class="setting-label">${escapeHtml(title)}</div>
      <div class="inspector-kv">${rows}</div>
      <button id="wb-ask-selection-btn" class="btn-outline full-width mt-10">💬 Ask the agent about this</button>
    </div>
    <div class="inspector-card">
      <div class="wb-subhead">Target</div>
      <div class="setting-label">${escapeHtml((wbState.activeTarget || "").split(/[\\/]/).pop())}</div>
      <div class="inspector-kv">
        <div class="inspector-k">Path</div><div class="inspector-v">${escapeHtml(wbState.activeTarget || "")}</div>
        <div class="inspector-k">Mode</div><div class="inspector-v">${escapeHtml(state.settings.inspectionMode)}</div>
        ${targetInfo.kind ? `<div class="inspector-k">Kind</div><div class="inspector-v">${escapeHtml(targetInfo.kind)}</div>` : ""}
      </div>
    </div>`;
  $("#wb-ask-selection-btn")?.addEventListener("click", () => {
    $("#wb-agent-input").value = `Explain ${title} (${obj.address || obj.entry || ""})`;
    $("#wb-agent-input").focus();
  });
  $$(".wb-itab").forEach((x) => x.classList.toggle("active", x.dataset.wbItab === "inspector"));
  $$(".wb-ipane").forEach((p) => p.classList.toggle("active", p.id === "wb-ipane-inspector"));
}

async function inspectFunction(fn) {
  const addr = fn.entry || fn.address;
  if (!addr || !wbState.activeTarget) return;
  wbState.selectedAddr = addr;
  renderSymbolPane();
  showInInspector(fn.name || addr, fn);
  appendWbLog(`Running native_function_pseudocode & disassemble for ${fn.name || addr}…`);
  const endDecomp = startWbJob("Decompile");
  const endAsm = startWbJob("Function assembly");
  const endBytes = startWbJob("Read bytes");
  const endGraph = startWbJob("Call graph");
  wbState.fnView = { rawPseudocode: null, rawDisasm: null, rawHex: null, rawGraph: null };
  if (wbState.activeVtab === "result") {
    wbState.activeVtab = "pseudo";
    $$(".wb-vtab").forEach((x) => x.classList.toggle("active", x.dataset.wbVtab === "pseudo"));
  }
  $("#wb-result-pre").textContent = `Decompiling ${fn.name || addr} with built-in decompiler…`;

  const res = await fetch("/api/re/function", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: wbState.activeTarget, address: addr, mode: state.settings.inspectionMode }),
  });
  const data = await res.json();
  endDecomp(Boolean(data.pseudocode));
  endAsm(Boolean(data.disassembly));
  endBytes(Boolean(data.hex));
  endGraph(Boolean(data.graph));
  wbState.fnView = {
    rawPseudocode: data.pseudocode,
    rawDisasm: data.disassembly,
    rawHex: data.hex,
    rawGraph: data.graph,
  };
  if (data.disassembly) addWbFinding("Decompiled", `${data.disassembly.instructions || ""} instructions of ${fn.name || addr}`, "native_function_disassemble", "disasm", data.disassembly);
  if (data.pseudocode) addWbFinding("Decompiled", `Pseudo-C for ${fn.name || addr}`, "native_function_pseudocode", "pseudo", data.pseudocode);
  if (data.graph) addWbFinding("Call graph", `Call graph for ${fn.name || addr}`, "native_call_graph_show", "graph", data.graph);
  if (data.hex) addWbFinding("Other", `${data.hex.length || 256} bytes at ${addr}`, "native_bytes_show", "hex", data.hex);
  renderWbViewer();
  appendWbLog(`Decompiled & disassembled ${fn.name || addr}`);
}

async function openWbTargetPath(targetPath) {
  if (!wbState.targets.includes(targetPath)) wbState.targets.push(targetPath);
  wbState.activeTarget = targetPath;
  wbState.hasResult = true;
  wbState.cleanRoomBlocked = false;
  $("#wb-targets-count").textContent = wbState.targets.length;

  const fileName = targetPath.split(/[\\/]/).pop() || targetPath;
  const tp = $("#titlebar-target-pill");
  tp.textContent = `🗔 ${fileName}`;
  tp.title = targetPath;
  tp.classList.remove("hidden");

  const list = $("#wb-targets-list");
  list.className = "";
  list.innerHTML = "";
  wbState.targets.forEach((t) => {
    const item = document.createElement("div");
    item.className = `wb-target-item ${t === wbState.activeTarget ? "active" : ""}`;
    item.textContent = t.split(/[\\/]/).pop() || t;
    item.title = t;
    item.addEventListener("click", () => openWbTargetPath(t));
    list.appendChild(item);
  });

  if (state.settings.inspectionMode !== "deep") {
    wbState.cleanRoomBlocked = true;
    renderWbViewer();
    return;
  }

  appendWbLog(`Running native_functions_list on ${targetPath}…`);
  const endOpenJob = startWbJob("List functions & strings");
  $("#wb-console-status").textContent = "Analyzing…";
  $("#wb-result-pre").textContent = `Analyzing ${targetPath}…`;
  $$(".wb-vtab").forEach((x) => x.classList.toggle("active", x.dataset.wbVtab === "result"));
  wbState.activeVtab = "result";
  renderWbViewer();

  const res = await fetch("/api/re/open", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: targetPath, mode: "deep" }),
  });
  const data = await res.json();
  endOpenJob(Boolean(data.ok));
  wbState.reData = data;
  $("#wb-result-pre").textContent = JSON.stringify(data.triage || data, null, 2);
  const fnCount = data.functions?.functions?.length || data.functions?.items?.length || 0;
  const strCount = data.strings?.strings?.length || data.strings?.items?.length || 0;
  if (fnCount > 0) addWbFinding("Functions", `Native functions list (${fnCount})`, "native_functions_list", "result", data.functions);
  if (strCount > 0) addWbFinding("Strings", `Native strings (${strCount})`, "native_strings_browse", "result", data.strings);
  if (data.imports) addWbFinding("Imports / Exports", "Imports & library calls", "native_library_calls_list", "result", data.imports);
  if (data.resources?.entries?.length) addWbFinding("Other", `PE resources (${data.resources.entries.length})`, "native_pe_resources_list", "result", data.resources);
  $("#wb-console-status").textContent = `${fnCount} functions · ${strCount} strings · Ready ⌄`;
  $("#wb-ipane-evidence").innerHTML = `<div class="wb-subhead">Evidence ledger <span class="muted-label">1</span></div><div class="inspector-card"><div class="inline-actions" style="justify-content:space-between;"><strong>Native functions list</strong><span class="re-pill worked">Worked it out</span></div><div class="setting-desc mt-6">${fnCount} functions, ${strCount} strings extracted with built-in engine.</div></div>`;
  appendWbLog(`Loaded ${targetPath}: ${fnCount} functions, ${strCount} strings`);
  renderSymbolPane();
}

async function openWbFile() {
  const filePath = await pickNativeFile();
  if (filePath) openWbTargetPath(filePath);
}

function openWorkbench() {
  state.workbenchOpen = true;
  $("#main-shell").classList.add("hidden");
  $("#workbench-shell").classList.remove("hidden");
  renderWbViewer();
}
function closeWorkbench() {
  state.workbenchOpen = false;
  $("#workbench-shell").classList.add("hidden");
  $("#main-shell").classList.remove("hidden");
}
$("#open-workbench-btn").addEventListener("click", openWorkbench);
$("#wb-projects-btn").addEventListener("click", closeWorkbench);

$$(".wb-rail-btn[data-wb-rail]").forEach((b) => {
  b.addEventListener("click", () => {
    $$(".wb-rail-btn[data-wb-rail]").forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    const rail = b.dataset.wbRail;
    wbState.activeRail = rail;
    $("#wb-rail-targets").classList.toggle("active", rail === "targets");
    $("#wb-rail-findings").classList.toggle("active", rail === "findings");
    const isSymbol = Boolean(SYMBOL_TITLES[rail]);
    $("#wb-rail-symbol").classList.toggle("active", isSymbol);
    if (isSymbol) {
      $("#wb-symbol-title").textContent = SYMBOL_TITLES[rail];
      renderSymbolPane();
    }
  });
});
$("#wb-symbol-filter").addEventListener("input", renderSymbolPane);

$$(".wb-vtab").forEach((b) => {
  b.addEventListener("click", () => {
    $$(".wb-vtab").forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    wbState.activeVtab = b.dataset.wbVtab;
    renderWbViewer();
  });
});

$$(".wb-ctab").forEach((b) => {
  b.addEventListener("click", () => {
    $$(".wb-ctab").forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    $$(".wb-cpane").forEach((p) => p.classList.toggle("active", p.id === `wb-cpane-${b.dataset.wbCtab}`));
  });
});

$$(".wb-itab").forEach((b) => {
  b.addEventListener("click", () => {
    $$(".wb-itab").forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    $$(".wb-ipane").forEach((p) => p.classList.toggle("active", p.id === `wb-ipane-${b.dataset.wbItab}`));
  });
});

$("#wb-open-file-btn").addEventListener("click", openWbFile);
$("#wb-symbol-open-btn").addEventListener("click", openWbFile);
$("#wb-add-target-btn").addEventListener("click", openWbFile);
$("#wb-open-folder-btn").addEventListener("click", async () => {
  const folder = await pickNativeFolder(state.settings.projectsDir);
  if (folder) openWbTargetPath(folder);
});

$("#wb-agent-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#wb-agent-form").requestSubmit(); }
});
$("#wb-agent-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = $("#wb-agent-input").value.trim();
  const atts = typeof takePendingAttachments === "function" ? takePendingAttachments("wb-agent-input") : [];
  if (!q && atts.length === 0) return;
  const fullQ = buildPromptWithAttachments(q, atts);
  $("#wb-agent-input").value = "";
  const feed = $("#wb-console-feed");
  if (feed.querySelector(".setting-desc") && feed.children.length === 1) feed.innerHTML = "";

  const userWrap = document.createElement("div");
  userWrap.innerHTML = buildUserTurnHtml(q || "Attached context");
  const userTurn = userWrap.firstElementChild;
  if (userTurn) {
    feed.appendChild(userTurn);
    rehydrateProjectFeed(feed);
  }

  if (!wbState.activeChatPath) {
    try {
      const er = await fetch("/api/projects/ensure-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `wb-${q}`,
          sessionKind: "workbench",
          target: wbState.activeTarget || null,
        }),
      });
      const edata = await er.json();
      if (edata.ok && edata.path) {
        wbState.activeChatPath = edata.path;
        persistChatToServer(wbState.activeChatPath, "workbench", wbState.activeTarget || null, feed.innerHTML, feed.innerText);
        loadProjects();
      }
    } catch {}
  }

  const idata = await classifyUserPrompt(q, wbState.activeTarget || "");
  if (idata.intent === "ui_action") {
    const msg = await executeChatUiAction(idata);
    const a = document.createElement("div");
    a.className = "proj-card-msg";
    a.textContent = msg || "Done.";
    feed.appendChild(a);
    feed.scrollTop = feed.scrollHeight;
    if (wbState.activeChatPath) persistChatToServer(wbState.activeChatPath, "workbench", wbState.activeTarget || null, feed.innerHTML, feed.innerText);
    return;
  }
  if (idata.intent === "preview_url" && idata.url) {
    openPreviewUrlInBrowser(idata.url);
    const a = document.createElement("div");
    a.className = "proj-card-msg";
    a.textContent = `Opened preview for ${idata.url}`;
    feed.appendChild(a);
    feed.scrollTop = feed.scrollHeight;
    if (wbState.activeChatPath) persistChatToServer(wbState.activeChatPath, "workbench", wbState.activeTarget || null, feed.innerHTML, feed.innerText);
    return;
  }

  const a = document.createElement("div");
  a.className = "proj-card-msg";
  a._turnId = "wb-turn-" + Date.now();
  a.dataset.turnId = a._turnId;
  a.textContent = "Thinking…";
  feed.appendChild(a);
  feed.scrollTop = feed.scrollHeight;

  $("#wb-console-status").textContent = "Running…";
  $("#wb-agent-stop").classList.remove("hidden");
  $("#wb-agent-send").classList.add("hidden");

  let acc = "";
  try {
    await streamSse("/api/chat", {
      question: fullQ, target: wbState.activeTarget || null,
      backend: state.activeBackend || null, mode: state.settings.inspectionMode, beginner: false,
    }, (ev, data) => {
      if (ev === "started") state.currentJobId = data.jobId;
      else if (ev === "event") {
        if (data.error) {
          const msg = data.error.message || JSON.stringify(data.error);
          acc += (acc ? "\n" : "") + `Error: ${msg}`;
          renderBuildLogInto(a, acc);
        } else if (data.kind === "received" || data.type === "message" || data.type === "summary" || data.type === "text") {
          const txt = data.text || data.content || data.message || "";
          if (txt) { acc += (acc ? "\n" : "") + txt; renderBuildLogInto(a, acc); }
        }
        if (data.uiAction) executeChatUiAction(data.uiAction);
      } else if (ev === "note") {
        if (data.text && !data.text.includes("tokens in") && !data.text.startsWith("Matched skills:")) {
          acc += (acc ? "\n" : "") + data.text;
          renderBuildLogInto(a, acc);
          if (/web_search|fetch_url|read_file|list_files/.test(data.text)) {
            setProjectStep("study", "Running", "active");
          } else if (/build_app|write_file|edit_file/.test(data.text)) {
            setProjectStep("study", "Done", "done");
            setProjectStep("build", "Running", "active");
          } else if (/run_command/.test(data.text)) {
            setProjectStep("build", "Done", "done");
            setProjectStep("check", "Running", "active");
          }
        }
      } else if (ev === "done" && data.code === 0 && acc.includes("🔧")) {
        ["study", "build", "check", "ready"].forEach((s) => setProjectStep(s, "Done", "done"));
      }
      feed.scrollTop = feed.scrollHeight;
    });
  } catch (err) {
    a.textContent = err.name === "AbortError" ? "⏹ Cancelled." : `Error: ${err.message}`;
  } finally {
    state.currentJobId = null;
    $("#wb-console-status").textContent = "Ready ⌄";
    $("#wb-agent-stop").classList.add("hidden");
    $("#wb-agent-send").classList.remove("hidden");
    if (wbState.activeChatPath) {
      persistChatToServer(wbState.activeChatPath, "workbench", wbState.activeTarget || null, feed.innerHTML, feed.innerText);
    }
  }
});

// Workbench 4-Column Collapsible Sidebars & Draggable Resizers
(function initWbLayoutControls() {
  const col1 = $("#wb-col-1");
  const col2 = $("#wb-col-2");
  const col4 = $("#wb-col-4");
  const res1 = $("#wb-resizer-1");
  const res2 = $("#wb-resizer-2");
  const res3 = $("#wb-resizer-3");
  const exp1 = $("#wb-expand-col1");
  const exp4 = $("#wb-expand-col4");

  function setCol1Collapsed(collapsed) {
    if (!col1) return;
    col1.classList.toggle("collapsed", collapsed);
    if (res1) res1.classList.toggle("hidden", collapsed);
    if (exp1) exp1.classList.toggle("hidden", !collapsed);
  }
  function setCol4Collapsed(collapsed) {
    if (!col4) return;
    col4.classList.toggle("collapsed", collapsed);
    if (res3) res3.classList.toggle("hidden", collapsed);
    if (exp4) exp4.classList.toggle("hidden", !collapsed);
  }
  $("#wb-collapse-col1")?.addEventListener("click", () => setCol1Collapsed(true));
  exp1?.addEventListener("click", () => setCol1Collapsed(false));
  $("#wb-collapse-col4")?.addEventListener("click", () => setCol4Collapsed(true));
  exp4?.addEventListener("click", () => setCol4Collapsed(false));

  function attachResizer(resEl, targetEl, minW, maxW, invert = false) {
    if (!resEl || !targetEl) return;
    resEl.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = targetEl.getBoundingClientRect().width;
      resEl.classList.add("dragging");
      document.body.style.cursor = "col-resize";
      const onMove = (ev) => {
        const delta = ev.clientX - startX;
        const nextW = Math.max(minW, Math.min(maxW, invert ? startW - delta : startW + delta));
        targetEl.style.width = `${Math.round(nextW)}px`;
      };
      const onUp = () => {
        resEl.classList.remove("dragging");
        document.body.style.cursor = "";
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });
  }
  attachResizer(res1, col1, 160, 460, false);
  attachResizer(res2, col2, 240, 680, false);
  attachResizer(res3, col4, 180, 480, true);
})();

// Command Palette (Ctrl/Cmd+K)
async function openCmdPalette() {
  $("#cmd-palette-modal").classList.remove("hidden");
  $("#cmd-palette-input").value = "";
  $("#cmd-palette-input").focus();
  if (wbState.tools.length === 0) {
    const res = await fetch("/api/tools");
    const data = await res.json();
    wbState.tools = Array.isArray(data.tools) ? data.tools : [];
  }
  renderCmdPalette("");
}

function renderCmdPalette(q) {
  const list = $("#cmd-palette-list");
  list.innerHTML = "";
  const query = q.trim().toLowerCase();
  wbState.tools
    .filter((t) => !query || `${t.command} ${t.title} ${t.summary} ${t.toolset}`.toLowerCase().includes(query))
    .slice(0, 50)
    .forEach((t) => {
      const btn = document.createElement("button");
      btn.className = "cmd-item";
      btn.innerHTML = `<strong>${escapeHtml(t.command)}</strong> <span class="muted-label">[${escapeHtml(t.toolset)}]</span> — ${escapeHtml(t.summary || t.title || "")}`;
      btn.addEventListener("click", async () => {
        $("#cmd-palette-modal").classList.add("hidden");
        const args = [];
        if (t.needs_target && wbState.activeTarget) args.push(wbState.activeTarget);
        appendWbLog(`Running ${t.command}…`);
        wbState.hasResult = true;
        $$(".wb-vtab").forEach((x) => x.classList.toggle("active", x.dataset.wbVtab === "result"));
        wbState.activeVtab = "result";
        $("#wb-result-pre").textContent = `Running ${t.command}…`;
        renderWbViewer();

        const res = await fetch("/api/tools/run", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ command: t.command, args, mode: state.settings.inspectionMode }),
        });
        const out = await res.json();
        $("#wb-result-pre").textContent = out.data ? JSON.stringify(out.data, null, 2) : (out.stdout || out.stderr || "No output");
        appendWbLog(`${t.command} finished`);
      });
      list.appendChild(btn);
    });
}
$("#wb-search-btn").addEventListener("click", openCmdPalette);
$("#cmd-palette-input").addEventListener("input", (e) => renderCmdPalette(e.target.value));
$("#cmd-palette-modal").addEventListener("click", (e) => {
  if (e.target === $("#cmd-palette-modal")) $("#cmd-palette-modal").classList.add("hidden");
});
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (state.workbenchOpen) openCmdPalette();
  }
});

// ================= SETTINGS MODAL & ENGINE INSTALLERS =================
const settingsModal = $("#settings-modal");
function openSettings(tab = "general") {
  settingsModal.classList.remove("hidden");
  switchSettingsTab(tab);
}
function closeSettings() { settingsModal.classList.add("hidden"); }
$("#settings-close-btn").addEventListener("click", closeSettings);
settingsModal.addEventListener("click", (e) => { if (e.target === settingsModal) closeSettings(); });

function switchSettingsTab(tab) {
  $$(".settings-tab").forEach((t) => t.classList.toggle("active", t.dataset.settingsTab === tab));
  $$(".settings-pane").forEach((p) => p.classList.toggle("active", p.id === `stab-${tab}`));
  if (tab === "ai") { loadBackends(); loadLocalMediaStatus(); loadImageApiConfig(); }
  if (tab === "engines") loadEngines();
  if (tab === "plugins") loadPlugins();
}
$$(".settings-tab").forEach((t) => t.addEventListener("click", () => switchSettingsTab(t.dataset.settingsTab)));

$$("[data-setting-seg]").forEach((group) => {
  const key = group.dataset.settingSeg;
  group.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const val = btn.dataset.val;
      state.settings[key] = val;
      if (key === "inspectionMode") saveSettings("deep_mode", val === "deep");
      else if (key === "uiMode") saveSettings("mode", val === "advanced" ? "advanced" : "beginner");
      else if (key === "theme") saveSettings("theme", val === "dark" ? "studio" : val === "light" ? "studio_light" : "system");
      else saveSettings();
    });
  });
});

$("#change-projects-dir-btn").addEventListener("click", async () => {
  const val = await pickNativeFolder(state.settings.projectsDir);
  if (val) { state.settings.projectsDir = val; saveSettings("projects_dir", val); loadProjects(); }
});
$("#add-extra-folder-btn").addEventListener("click", async () => {
  const val = await pickNativeFolder(state.settings.projectsDir);
  if (val) { state.settings.extraFolders.push(val); saveSettings("project_folders", state.settings.extraFolders); loadProjects(); }
});
$("#setting-existing-files").addEventListener("change", (e) => { state.settings.existingFiles = e.target.value; saveSettings("existing_files", e.target.value); });
$("#setting-language").addEventListener("change", (e) => { state.settings.language = e.target.value; saveSettings("language", e.target.value); });
$("#setting-ui-scale").addEventListener("input", (e) => { state.settings.uiScale = Number(e.target.value); saveSettings(); });
$("#reset-ui-scale-btn").addEventListener("click", () => { state.settings.uiScale = 100; saveSettings(); });
$("#setting-raw-stream").addEventListener("change", (e) => { state.settings.rawStream = e.target.checked; saveSettings(); });
$("#build-rounds").addEventListener("change", (e) => { state.settings.rounds = Number(e.target.value || 6); saveSettings("build.max_rounds", state.settings.rounds); });
$("#safety-ask-first").addEventListener("change", (e) => { state.settings.askFirst = e.target.checked; saveSettings("ask_before_running", e.target.checked); });
$("#safety-auto-mode").addEventListener("change", (e) => { state.settings.autoMode = e.target.checked; saveSettings("auto_mode", e.target.checked); });
$("#safety-run-to-study").addEventListener("change", (e) => { state.settings.runToStudy = e.target.checked; saveSettings("runtime_study", e.target.checked); });
$("#copy-version-btn").addEventListener("click", async () => {
  await navigator.clipboard?.writeText($("#about-version-text").textContent).catch(() => {});
});

async function loadEngines() {
  try {
    const res = await fetch("/api/engines");
    const data = await res.json();
    const info = data?.data;
    if (!info) return;

    const ghidra = (info.engines || []).find((e) => e.id === "ghidra");
    if (ghidra) {
      const ready = ghidra.state === "ready" || Boolean(ghidra.found);
      $("#ghidra-status-pill").textContent = ready ? `Ready (${ghidra.version || "installed"})` : "Not installed";
      $("#ghidra-status-pill").className = ready ? "engine-status-line ok" : "status-warn";
      $("#settings-get-ghidra-btn")?.classList.toggle("hidden", ready);
    }

    (info.game_engines || []).forEach((g) => {
      const el = $(`#engine-status-${g.id}`);
      if (el) {
        el.textContent = g.ready ? `✓ Ready: ${g.name} is on this computer.` : `↓ ${g.name} isn't on this computer yet. ${g.needs || ""}`;
        el.className = g.ready ? "engine-status-line ok" : "engine-status-line warn";
      }
      const btn = $(`[data-install-engine="${g.id}"]`);
      if (btn) btn.classList.toggle("hidden", Boolean(g.ready));
    });

    const list = $("#managed-tools-list");
    list.innerHTML = "";
    const openSourceInstallable = new Set(["adb", "jadx", "apktool", "rizin", "rtl_433", "vineflower", "ilspycmd", "binwalk", "unblob", "tshark", "objdump", "mitmproxy", "gdb", "lldb", "frida"]);
    (info.engines || []).filter((e) => e.id !== "ghidra").forEach((e) => {
      const row = document.createElement("div");
      row.className = "managed-tool-row";
      const canInstall = (e.installable_here || openSourceInstallable.has(e.id)) && !e.found;
      row.innerHTML = `
        <div>
          <div class="setting-label">${escapeHtml(e.name)}</div>
          <div class="setting-desc">${escapeHtml(e.found || e.needed_for || "")}</div>
        </div>
        <div class="inline-actions">
          <input type="text" class="managed-input" value="${escapeAttr(e.found || "")}" placeholder="managed" />
          ${canInstall ? `<button class="btn-outline small" data-inst="${escapeAttr(e.id)}">⬇ Install</button>` : ""}
        </div>
      `;
      const instBtn = row.querySelector("[data-inst]");
      if (instBtn) instBtn.addEventListener("click", () => installEngine(e.id));
      list.appendChild(row);
    });
  } catch {}
}

async function installEngine(engineId, triggerBtn = null) {
  const card = $("#engine-install-card");
  const titleEl = $("#engine-install-title");
  const timerEl = $("#engine-install-timer");
  const barEl = $("#engine-install-bar");
  const logBox = $("#engine-install-log");

  card.classList.remove("hidden");
  titleEl.textContent = `Downloading & installing ${engineId}…`;
  barEl.className = "progress-bar-indeterminate";
  logBox.textContent = `Running engines-install --engine ${engineId}…\n`;
  card.scrollIntoView({ behavior: "smooth", block: "nearest" });

  const prevLabel = triggerBtn ? triggerBtn.textContent : "";
  if (triggerBtn) { triggerBtn.disabled = true; triggerBtn.textContent = "⏳ Installing…"; }

  const startMs = performance.now();
  const iv = setInterval(() => {
    timerEl.textContent = `${Math.floor((performance.now() - startMs) / 1000)}s`;
  }, 500);

  try {
    await streamSse("/api/engines/install", { engine: engineId }, (ev, data) => {
      if (ev === "log") {
        logBox.textContent += data.text;
        logBox.scrollTop = logBox.scrollHeight;
      } else if (ev === "done") {
        barEl.className = data.code === 0 ? "progress-bar-done" : "progress-bar-indeterminate";
        if (data.code !== 0) barEl.style.animation = "none";
        titleEl.textContent = data.code === 0 ? `✓ ${engineId} installed` : `Exited (${data.code})`;
        logBox.textContent += `\nFinished (exit ${data.code}).\n`;
        loadEngines();
      }
    });
  } catch (err) {
    titleEl.textContent = `Failed to install ${engineId}`;
    logBox.textContent += `\nError: ${err.message}\n`;
  } finally {
    clearInterval(iv);
    if (triggerBtn) { triggerBtn.disabled = false; triggerBtn.textContent = prevLabel; }
  }
}

$$("[data-install-engine]").forEach((btn) => {
  btn.addEventListener("click", () => installEngine(btn.dataset.installEngine, btn));
});
$("#engine-install-close-btn")?.addEventListener("click", () => {
  $("#engine-install-card")?.classList.add("hidden");
});

// Plugins & Agent Skills
async function loadSkills() {
  try {
    const res = await fetch("/api/skills");
    const data = await res.json();
    const skills = data?.skills || [];
    const box = $("#skills-list-box");
    if (skills.length === 0) {
      box.innerHTML = `<div class="setting-desc">No skills installed yet.</div>`;
      return;
    }
    box.innerHTML = "";
    skills.forEach((sk) => {
      const card = document.createElement("div");
      card.className = "provider-card";
      card.innerHTML = `
        <div class="inline-actions" style="justify-content:space-between;">
          <div style="min-width:0;">
            <div class="provider-card-title">${escapeHtml(sk.name)}</div>
            <div class="setting-desc">${escapeHtml(sk.description || "")}</div>
          </div>
          <div class="inline-actions">
            <label class="switch"><input type="checkbox" ${sk.enabled ? "checked" : ""} /><span class="slider"></span></label>
            <button class="btn-outline small">Remove</button>
          </div>
        </div>`;
      card.querySelector("input[type=checkbox]").addEventListener("change", async (e) => {
        await fetch("/api/skills/toggle", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: sk.id, enabled: e.target.checked }),
        });
      });
      card.querySelector("button").addEventListener("click", async () => {
        await fetch("/api/skills/remove", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: sk.id }),
        });
        loadSkills();
      });
      box.appendChild(card);
    });
  } catch {}
}

async function installSkillFromUi(source) {
  const card = $("#skill-install-card");
  const titleEl = $("#skill-install-title");
  const timerEl = $("#skill-install-timer");
  const barEl = $("#skill-install-bar");
  const logBox = $("#skill-install-log");
  const status = $("#skill-install-status");

  status.textContent = "";
  card.classList.remove("hidden");
  titleEl.textContent = `Downloading & installing "${source}"…`;
  barEl.className = "progress-bar-indeterminate";
  barEl.style.animation = "";
  logBox.textContent = `Fetching "${source}"…\n`;
  $("#skill-install-btn").disabled = true;

  const startMs = performance.now();
  const iv = setInterval(() => {
    timerEl.textContent = `${Math.floor((performance.now() - startMs) / 1000)}s`;
  }, 500);

  try {
    const isCliTool = /^(graphify|graphifyy|spannercg|pip:|npm:)/i.test(source.trim());
    if (isCliTool) {
      let exitCode = 0;
      await streamSse("/api/chat", { question: `install ${source.trim()}` }, (ev, data) => {
        if (ev === "event" && data?.text) {
          logBox.textContent += data.text;
          logBox.scrollTop = logBox.scrollHeight;
        } else if (ev === "done") {
          exitCode = data.code ?? 0;
        }
      });
      barEl.className = exitCode === 0 ? "progress-bar-done" : "progress-bar-indeterminate";
      if (exitCode !== 0) barEl.style.animation = "none";
      titleEl.textContent = exitCode === 0 ? `✓ ${source} installed` : `Exited (${exitCode})`;
      if (exitCode === 0) {
        $("#skill-source-input").value = "";
        loadSkills();
      }
    } else {
      const res = await fetch("/api/skills/install", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source }),
      });
      const data = await res.json();
      if (data.ok) {
        barEl.className = "progress-bar-done";
        titleEl.textContent = `✓ Installed ${data.installed.length} skill(s)`;
        logBox.textContent += `Repository: ${data.repoUrl || source}\nInstalled (${data.installed.length}):\n${data.installed.join(", ")}\n\nDone! Enabled in Plugins.`;
        $("#skill-source-input").value = "";
        loadSkills();
      } else {
        barEl.className = "progress-bar-indeterminate";
        barEl.style.animation = "none";
        titleEl.textContent = `✕ Install failed`;
        logBox.textContent += `\nError: ${data.error || "Install failed"}\n`;
      }
    }
  } catch (err) {
    barEl.className = "progress-bar-indeterminate";
    barEl.style.animation = "none";
    titleEl.textContent = `✕ Install failed`;
    logBox.textContent += `\nError: ${err.message}\n`;
  } finally {
    clearInterval(iv);
    $("#skill-install-btn").disabled = false;
  }
}
$("#skill-install-close-btn")?.addEventListener("click", () => {
  $("#skill-install-card")?.classList.add("hidden");
});

$("#skill-install-btn").addEventListener("click", () => {
  const src = $("#skill-source-input").value.trim();
  if (src) installSkillFromUi(src);
});
$$("[data-quick-skill]").forEach((btn) => {
  btn.addEventListener("click", () => installSkillFromUi(btn.dataset.quickSkill));
});

async function loadLocalMediaStatus() {
  const pill = $("#local-media-status-pill");
  const aiPill = $("#ai-local-media-status");
  try {
    const res = await fetch("/api/local-media/status");
    const data = await res.json();
    const blender = data.blender ? "Blender: Installed" : "Blender: Not found";
    const flux = data.imageApiConfigured ? "FLUX 2D: Ready" : "FLUX 2D: API key needed";
    const text = `${blender} · ${flux}`;
    const cls = `ag-task-status ${(data.blender || data.imageApiConfigured) ? "running" : ""}`;
    if (pill) { pill.textContent = text; pill.className = cls; }
    if (aiPill) { aiPill.textContent = text; aiPill.className = cls; }
  } catch {
    if (pill) pill.textContent = "Media status unavailable";
    if (aiPill) aiPill.textContent = "Media status unavailable";
  }
}

const genAssetsToggle = $("#proj-gen-assets");
if (genAssetsToggle) {
  genAssetsToggle.checked = localStorage.getItem("iegravity_local_assets") === "true";
  genAssetsToggle.addEventListener("change", () => {
    localStorage.setItem("iegravity_local_assets", genAssetsToggle.checked ? "true" : "false");
  });
}

$("#ai-open-plugins-media-btn")?.addEventListener("click", () => {
  openSettings("plugins");
});

async function loadImageApiConfig() {
  try {
    const res = await fetch("/api/media/config");
    const data = await res.json();
    if (!data.ok) return;
    if ($("#image-api-url")) $("#image-api-url").value = data.apiUrl || "https://ai.iecloudbase.com/v1";
    if ($("#image-api-model") && data.model) $("#image-api-model").value = data.model;
    if ($("#image-api-key") && data.hasKey) $("#image-api-key").placeholder = `Saved (${data.maskedKey}) — enter new key to replace`;
    if ($("#image-api-status")) {
      $("#image-api-status").textContent = data.hasKey
        ? `Ready (${data.model} via ${data.apiUrl}).`
        : "No API key saved yet. Paste your ieCloudbase API key to enable FLUX 2D image generation.";
    }
  } catch {}
}

$("#image-api-save-btn")?.addEventListener("click", async () => {
  const apiUrl = ($("#image-api-url")?.value || "https://ai.iecloudbase.com/v1").trim();
  const model = ($("#image-api-model")?.value || "black-forest-labs/FLUX-2-pro").trim();
  const apiKey = ($("#image-api-key")?.value || "").trim();
  const statusEl = $("#image-api-status");
  if (statusEl) statusEl.textContent = "Saving & testing ieCloudbase FLUX connection…";
  try {
    const res = await fetch("/api/media/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiUrl, model, apiKey: apiKey || undefined, test: true }),
    });
    const data = await res.json();
    if ($("#image-api-key") && apiKey) $("#image-api-key").value = "";
    if (statusEl) {
      if (data.testResult?.ok) {
        statusEl.textContent = `Connected! Saved ${data.model} via ${data.apiUrl}.`;
      } else {
        statusEl.textContent = `Saved ${data.model} (${data.testResult?.error || "Test failed"}).`;
      }
    }
    await loadImageApiConfig();
    await loadLocalMediaStatus();
  } catch (err) {
    if (statusEl) statusEl.textContent = `Failed to save: ${err.message}`;
  }
});

$$(".local-mcp-preset").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const id = btn.dataset.mcpId || "";
    const command = btn.dataset.mcpCmd || "";
    const args = btn.dataset.mcpArgs || "";
    $("#plugin-id").value = id;
    $("#plugin-cmd").value = command;
    $("#plugin-args").value = args;
    $("#plugin-status-msg").textContent = `Adding ${id} (${command} ${args})…`;
    try {
      const res = await fetch("/api/plugins", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "add", id, command, args }),
      });
      const data = await res.json();
      $("#plugin-status-msg").textContent = data.ok
        ? `Added '${id}' MCP preset! Make sure its local service/uvx is available.`
        : (data.stderr || `Filled '${id}' preset below — click + Add or adjust command.`);
      if (data.ok) loadPlugins();
    } catch {
      $("#plugin-status-msg").textContent = `Filled '${id}' preset below.`;
    }
  });
});

async function loadPlugins() {
  loadSkills();
  loadLocalMediaStatus();
  try {
    const res = await fetch("/api/plugins");
    const data = await res.json();
    const plugins = data?.data?.plugins || [];
    const box = $("#plugins-list-box");
    if (plugins.length === 0) {
      box.textContent = "No plugins yet.";
      return;
    }
    box.innerHTML = "";
    plugins.forEach((p) => {
      const card = document.createElement("div");
      card.className = "provider-card mb-8";
      card.innerHTML = `<div class="inline-actions" style="justify-content:space-between;"><strong>${escapeHtml(p.id)}</strong><button class="btn-outline small">Remove</button></div><div class="setting-desc">${escapeHtml(p.command || p.url || "")}</div>`;
      card.querySelector("button").addEventListener("click", async () => {
        await fetch("/api/plugins", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "remove", id: p.id }) });
        loadPlugins();
      });
      box.appendChild(card);
    });
  } catch {}
}

$("#plugin-add-btn").addEventListener("click", async () => {
  const id = $("#plugin-id").value.trim();
  const command = $("#plugin-cmd").value.trim();
  const args = $("#plugin-args").value.trim();
  if (!id || !command) return;
  const res = await fetch("/api/plugins", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "add", id, command, args }),
  });
  const data = await res.json();
  $("#plugin-status-msg").textContent = data.ok ? `Added plugin '${id}'.` : (data.stderr || "Failed to add plugin.");
  if (data.ok) loadPlugins();
});

$("#plugin-test-btn").addEventListener("click", async () => {
  const id = $("#plugin-id").value.trim();
  const command = $("#plugin-cmd").value.trim();
  const args = $("#plugin-args").value.trim();
  if (!id || !command) return;
  const res = await fetch("/api/plugins", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "test", id, command, args }),
  });
  const data = await res.json();
  $("#plugin-status-msg").textContent = data.ok ? `Plugin '${id}' passed test!` : (data.stderr || "Plugin test failed.");
});

// AI Backends
$$("#ai-filter-seg .seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    $$("#ai-filter-seg .seg-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const tab = btn.dataset.aiTab;
    $("#ai-tab-providers").classList.toggle("hidden", tab !== "providers");
    $("#ai-tab-agents").classList.toggle("hidden", tab !== "agents");
    $("#ai-tab-custom").classList.toggle("hidden", tab !== "custom");
  });
});
$("#ai-detect-btn").addEventListener("click", loadBackends);

async function loadBackends() {
  try {
    const res = await fetch("/api/ai/backends");
    const data = await res.json();
    const configured = Array.isArray(data.configured) ? data.configured : [];
    const detected = Array.isArray(data.detected) ? data.detected : [];

    const hasAi = configured.length > 0;
    $("#make-ai-warning").classList.toggle("hidden", hasAi);
    $("#work-ai-warning").classList.toggle("hidden", hasAi);
    $("#titlebar-ai-label").textContent = state.activeBackend
      ? `AI · ${state.activeBackend}`
      : hasAi
      ? `AI · ${configured[0].name}`
      : "AI · None";

    const popItems = $("#ai-popover-items");
    popItems.innerHTML = "";
    const noAiBtn = document.createElement("button");
    noAiBtn.className = `popover-item ${!state.activeBackend ? "active" : ""}`;
    noAiBtn.innerHTML = `<span>No AI (built-in engines only)</span><span class="ai-pop-check">✓</span>`;
    noAiBtn.addEventListener("click", () => {
      state.activeBackend = "";
      localStorage.setItem("craft_studio_backend", "");
      $("#ai-popover").classList.add("hidden");
      loadBackends();
    });
    popItems.appendChild(noAiBtn);
    configured.forEach((b) => {
      const btn = document.createElement("button");
      btn.className = `popover-item ${state.activeBackend === b.name ? "active" : ""}`;
      btn.innerHTML = `<span>${escapeHtml(b.name)}</span><span class="ai-pop-check">✓</span>`;
      btn.addEventListener("click", () => {
        state.activeBackend = b.name;
        localStorage.setItem("craft_studio_backend", b.name);
        $("#ai-popover").classList.add("hidden");
        loadBackends();
      });
      popItems.appendChild(btn);
    });

    const cfgList = $("#ai-configured-list");
    if (!hasAi) {
      cfgList.innerHTML = `<div class="setting-desc">No AI is set up yet. The built-in engines still work; an AI adds plain-words answers.</div>`;
    } else {
      cfgList.innerHTML = "";
      configured.forEach((b) => {
        const card = document.createElement("div");
        card.className = "provider-card";
        card.innerHTML = `
          <div class="inline-actions" style="justify-content: space-between;">
            <div>
              <div class="provider-card-title">${escapeHtml(b.name)}</div>
              <div class="setting-desc">${escapeHtml(b.name === "iecloud ai" ? "iecloud ai" : (b.kind || ""))}</div>
            </div>
            <div class="inline-actions">
              <button class="btn-outline small" data-use>${state.activeBackend === b.name ? "Active ✓" : "Use"}</button>
              <button class="btn-outline small" data-rem>Remove</button>
            </div>
          </div>
          <div class="inline-actions mt-10">
            <select class="select-control flex-1" data-model-sel>
              <option value="${escapeAttr(b.model || "")}">${escapeHtml(b.model || "Default model")}</option>
            </select>
            <button class="btn-outline small" data-load-models>Load models</button>
          </div>`;
        card.querySelector("[data-use]").addEventListener("click", () => {
          state.activeBackend = b.name;
          localStorage.setItem("craft_studio_backend", b.name);
          loadBackends();
        });
        card.querySelector("[data-rem]").addEventListener("click", async () => {
          const r = await fetch("/api/ai/backends", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "remove", name: b.name }) });
          const d = await r.json().catch(() => ({}));
          if (r.ok && d.ok !== false) {
            if (state.activeBackend === b.name) {
              state.activeBackend = "";
              localStorage.setItem("craft_studio_backend", "");
            }
          } else {
            await showInAppDialog({ title: "Remove AI provider", message: d.stderr || d.stdout || d.error || "Could not remove provider.", confirmText: "Close" });
          }
          loadBackends();
        });
        const sel = card.querySelector("[data-model-sel]");
        const loadBtn = card.querySelector("[data-load-models]");
        loadBtn.addEventListener("click", async () => {
          loadBtn.disabled = true; loadBtn.textContent = "Loading…";
          const r = await fetch(`/api/ai/models?name=${encodeURIComponent(b.name)}`);
          const d = await r.json();
          const models = d?.data?.models || d?.data || [];
          if (Array.isArray(models) && models.length > 0) {
            sel.innerHTML = "";
            models.forEach((m) => {
              const id = typeof m === "string" ? m : (m.id || m.name);
              const opt = document.createElement("option");
              opt.value = id;
              opt.textContent = id;
              if (id === b.model) opt.selected = true;
              sel.appendChild(opt);
            });
          }
          loadBtn.disabled = false; loadBtn.textContent = `${models.length || 0} models`;
        });
        sel.addEventListener("change", async () => {
          await fetch("/api/ai/models", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: b.name, model: sel.value }),
          });
          loadBackends();
        });
        cfgList.appendChild(card);
      });
    }

    const providers = detected.filter((d) => d.suggestion?.kind !== "agent_cli");
    if (!configured.some((b) => b.name === "iecloud ai")) {
      providers.push({
        reason: "iecloud ai: paste your API key (starts with sbk_), then choose any model it offers",
        suggestion: {
          name: "iecloud ai",
          kind: "openai_compatible",
          base_url: "https://ai.iecloudbase.com/v1",
          model: "anthropic/claude-sonnet-5-5",
        },
      });
    }
    const agents = detected.filter((d) => d.suggestion?.kind === "agent_cli");
    $("#count-providers").textContent = providers.length;
    $("#count-agents").textContent = agents.length;

    const pCards = $("#ai-detected-cards");
    pCards.innerHTML = "";
    providers.forEach((d) => {
      const s = d.suggestion || {};
      const card = document.createElement("div");
      card.className = "provider-card";
      card.innerHTML = `
        <div class="provider-card-title">${escapeHtml(s.name || s.kind)}</div>
        <div class="provider-card-desc">${escapeHtml(d.reason || "")}</div>
        <input type="password" placeholder="API key (stored in your system key..." style="max-width: 280px;" />
        <div class="provider-card-actions"><button class="btn-outline">Add</button></div>`;
      const input = card.querySelector("input");
      const btn = card.querySelector("button");
      btn.addEventListener("click", async () => {
        btn.disabled = true; btn.textContent = "Adding…";
        const r = await fetch("/api/ai/backends", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "add", name: s.name, kind: s.kind, model: s.model, baseUrl: s.base_url, apiKey: input.value.trim() || null }),
        });
        const out = await r.json();
        btn.disabled = false; btn.textContent = out.ok ? "Added ✓" : "Add";
        if (out.ok) { input.value = ""; loadBackends(); } else alert(out.stderr || out.error);
      });
      pCards.appendChild(card);
    });
  } catch {}
}

// SSE helper
async function streamSse(url, body, onEvent) {
  state.abortController = new AbortController();
  const res = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: state.abortController.signal,
  });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const parts = buf.split("\n\n");
    buf = parts.pop() || "";
    for (const part of parts) {
      let event = "message", dataLine = "";
      for (const line of part.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLine += line.slice(5).trim();
      }
      if (dataLine) onEvent(event, JSON.parse(dataLine));
    }
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function escapeAttr(s) {
  return escapeHtml(s);
}

// ---- Antigravity-style Split Workspace Pane (Launcher, Terminal, Browser, Files, Tasks) ----
const agState = {
  open: false,
  tabs: [],
  activeId: null,
  tasks: [],
  termStreams: new Map(), // taskId -> { es, lines: [] }
  tasksPollTimer: null,
};

function showAgPane(show = true) {
  agState.open = show;
  const pane = $("#ag-pane");
  const resizer = $("#ag-pane-resizer");
  if (!pane) return;
  pane.classList.toggle("hidden", !show);
  resizer?.classList.toggle("hidden", !show);
  $("#titlebar-ag-pane-btn")?.classList.toggle("active", show);
  if (show) {
    if (agState.tabs.length === 0) openAgLauncherTab();
    refreshAgTasks();
    if (!agState.tasksPollTimer) {
      agState.tasksPollTimer = setInterval(() => {
        if (agState.open) refreshAgTasks();
      }, 4000);
    }
  }
}

// Collapsible Right Project Panel (toggles between full panel and 52px icon rail)
$("#collapse-right-panel-btn")?.addEventListener("click", () => {
  const panel = $("#project-right-panel");
  const btn = $("#collapse-right-panel-btn");
  if (!panel) return;
  const collapsed = panel.classList.toggle("collapsed");
  if (btn) {
    btn.textContent = collapsed ? "‹" : "›";
    btn.title = collapsed ? "Expand Project Panel" : "Collapse Project Panel";
  }
});

// Draggable Split Resizer between Chat/Workspace and Antigravity Pane
(() => {
  const resizer = $("#ag-pane-resizer");
  const pane = $("#ag-pane");
  if (!resizer || !pane) return;
  let dragging = false;
  resizer.addEventListener("mousedown", (e) => {
    e.preventDefault();
    dragging = true;
    resizer.classList.add("dragging");
    document.body.style.cursor = "col-resize";
    document.querySelectorAll("iframe").forEach((f) => { f.style.pointerEvents = "none"; });
  });
  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    const shell = $("#main-shell");
    if (!shell) return;
    const rect = shell.getBoundingClientRect();
    const newWidth = Math.max(320, Math.min(rect.width - 320, rect.right - e.clientX));
    pane.style.width = `${newWidth}px`;
    pane.style.maxWidth = "none";
  });
  window.addEventListener("mouseup", () => {
    if (!dragging) return;
    dragging = false;
    resizer.classList.remove("dragging");
    document.body.style.cursor = "";
    document.querySelectorAll("iframe").forEach((f) => { f.style.pointerEvents = ""; });
  });
})();

async function refreshAgTasks() {
  try {
    const res = await fetch("/api/tasks");
    const data = await res.json();
    if (data.ok) {
      agState.tasks = data.tasks || [];
      const activeTab = agState.tabs.find((t) => t.id === agState.activeId);
      if (activeTab && (activeTab.type === "launcher" || activeTab.type === "tasks")) {
        renderAgTasksListOnly();
      }
    }
  } catch {}
}

function renderAgTasksListOnly() {
  const badge = $("#ag-tasks-count-badge");
  if (badge) badge.textContent = String(agState.tasks.length);
  const listEl = $("#ag-launcher-tasks-list");
  if (listEl) {
    if (agState.tasks.length === 0) {
      listEl.innerHTML = `<div class="sidebar-empty" style="padding:8px 10px;">No background tasks running yet.</div>`;
    } else {
      listEl.innerHTML = agState.tasks.slice(0, 6).map((t) => `
        <div class="ag-task-row" data-open-task="${escapeAttr(t.id)}">
          <div class="ag-task-title">
            <span>&gt;_</span>
            <span>${escapeHtml(t.title)}</span>
          </div>
          <span class="ag-task-status ${t.status === "running" ? "running" : ""}">${escapeHtml(t.status)}</span>
        </div>
      `).join("");
      listEl.querySelectorAll("[data-open-task]").forEach((row) => {
        row.addEventListener("click", () => openAgTaskOutputTab(row.dataset.openTask));
      });
    }
  }
  const mgrList = $("#ag-tasks-mgr-list");
  if (mgrList) {
    if (agState.tasks.length === 0) {
      mgrList.innerHTML = `<div class="sidebar-empty">No background tasks yet. Run a command above or open a Terminal.</div>`;
    } else {
      mgrList.innerHTML = agState.tasks.map((t) => `
        <div class="ag-task-row" style="border:1px solid var(--border); margin-bottom:8px; padding:10px 12px;">
          <div class="ag-task-title">
            <span>${t.kind === "terminal" ? "💻" : "⚙"}</span>
            <div>
              <div style="font-weight:600;">${escapeHtml(t.title)}</div>
              <div style="font-size:11.5px; color:var(--text-muted);">${escapeHtml(t.cwd || "")} · PID ${t.pid || "—"}</div>
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:6px;">
            <span class="ag-task-status ${t.status === "running" ? "running" : ""}">${escapeHtml(t.status)}</span>
            <button type="button" class="btn-outline small-btn" data-mgr-view="${escapeAttr(t.id)}">Logs</button>
            ${t.status === "running" ? `<button type="button" class="btn-outline small-btn" data-mgr-kill="${escapeAttr(t.id)}">Stop</button>` : ""}
          </div>
        </div>
      `).join("");
      mgrList.querySelectorAll("[data-mgr-view]").forEach((b) => b.addEventListener("click", () => openAgTaskOutputTab(b.dataset.mgrView)));
      mgrList.querySelectorAll("[data-mgr-kill]").forEach((b) => b.addEventListener("click", async () => {
        await fetch(`/api/tasks/${encodeURIComponent(b.dataset.mgrKill)}/kill`, { method: "POST" });
        refreshAgTasks();
      }));
    }
  }
}

function addAgTab(tab) {
  agState.tabs.push(tab);
  agState.activeId = tab.id;
  showAgPane(true);
  renderAgTabs();
  renderAgTabBody();
  return tab;
}

function closeAgTab(id) {
  const idx = agState.tabs.findIndex((t) => t.id === id);
  if (idx === -1) return;
  const tab = agState.tabs[idx];
  if (tab.taskId && agState.termStreams.has(tab.taskId)) {
    try { agState.termStreams.get(tab.taskId).es?.close(); } catch {}
  }
  agState.tabs.splice(idx, 1);
  if (agState.activeId === id) {
    agState.activeId = agState.tabs[Math.max(0, idx - 1)]?.id || null;
  }
  if (agState.tabs.length === 0) {
    openAgLauncherTab();
  } else {
    renderAgTabs();
    renderAgTabBody();
  }
}

function openAgLauncherTab() {
  return addAgTab({ id: "tab-" + Date.now() + Math.random(), type: "launcher", title: "New Tab", icon: "⊞" });
}

function openAgBrowserTab(initialUrl = "https://example.com", title = "Browser") {
  return addAgTab({
    id: "tab-" + Date.now() + Math.random(),
    type: "browser",
    title,
    icon: "🌐",
    url: initialUrl,
    history: [initialUrl],
    histIdx: 0,
  });
}

async function openAgTerminalTab(cwd = "", initialCommand = "") {
  const workDir = cwd || state.activeProjectPath || state.workFolder || state.settings.projectsDir || "";
  const res = await fetch("/api/terminal/create", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cwd: workDir, initialCommand }),
  });
  const data = await res.json();
  if (!data.ok) return alert(data.error || "Could not start terminal");
  const shellName = navigator.platform?.toLowerCase().includes("win") ? "powershell.exe" : "bash";
  const tab = addAgTab({
    id: "tab-" + Date.now() + Math.random(),
    type: "terminal",
    title: shellName,
    icon: "term",
    taskId: data.task.id,
    cwd: data.task.cwd,
    cmdHistory: [],
    cmdIdx: -1,
    typedBuf: "",
    showSidebar: true,
  });
  refreshAgTasks();
  return tab;
}

function openAgTaskOutputTab(taskId) {
  const existing = agState.tabs.find((t) => t.type === "terminal" && t.taskId === taskId);
  if (existing) {
    agState.activeId = existing.id;
    renderAgTabs();
    renderAgTabBody();
    return;
  }
  const t = agState.tasks.find((x) => x.id === taskId);
  addAgTab({
    id: "tab-" + Date.now() + Math.random(),
    type: "terminal",
    title: t ? t.title : `Task ${taskId}`,
    icon: ">_",
    taskId,
    cwd: t?.cwd || "",
    cmdHistory: [],
    cmdIdx: -1,
  });
}

function openAgFilesTab(dir = "") {
  const startDir = dir || state.activeProjectPath || state.workFolder || state.settings.projectsDir || "";
  return addAgTab({
    id: "tab-" + Date.now() + Math.random(),
    type: "files",
    title: "Files",
    icon: "📄",
    dir: startDir,
    selectedFile: null,
    fileContent: "",
  });
}

function openAgTasksManagerTab() {
  const existing = agState.tabs.find((t) => t.type === "tasks");
  if (existing) {
    agState.activeId = existing.id;
    renderAgTabs();
    renderAgTabBody();
    refreshAgTasks();
    return;
  }
  addAgTab({ id: "tab-" + Date.now(), type: "tasks", title: "Background Tasks", icon: "⚙" });
  refreshAgTasks();
}

function openAgSideQuestionTab() {
  return addAgTab({ id: "tab-" + Date.now() + Math.random(), type: "question", title: "Side Question", icon: "💬", answer: "" });
}

const AG_PLUGIN_ICON_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="display:block"><rect x="14" y="3" width="7" height="7" rx="1" transform="rotate(15 17.5 6.5)"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="3" y="5" width="7" height="7" rx="1"/><rect x="12" y="14" width="7" height="7" rx="1"/></svg>';
const AG_UI_ICONS = {
  search: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="display:block"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
  review: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="display:block"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M9 15h6"/><path d="M12 12v6"/></svg>',
  file: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="display:block"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>',
  term: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="display:block"><rect x="3" y="4" width="18" height="16" rx="2"/><polyline points="7 15 10 12 7 9"/><line x1="12" y1="15" x2="16" y2="15"/></svg>',
  browser: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="display:block"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
  question: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="display:block"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><line x1="8" y1="9" x2="16" y2="9"/><line x1="8" y1="13" x2="13" y2="13"/></svg>',
  plugins: AG_PLUGIN_ICON_SVG,
};

function renderAgTabIcon(icon) {
  if (AG_UI_ICONS[icon]) return AG_UI_ICONS[icon];
  if (icon === "📄") return AG_UI_ICONS.file;
  if (icon === "🌐") return AG_UI_ICONS.browser;
  if (icon === "💬") return AG_UI_ICONS.question;
  if (icon === "📋") return AG_UI_ICONS.review;
  return escapeHtml(icon || "📄");
}

function renderAgTabs() {
  const bar = $("#ag-tabs-bar");
  if (!bar) return;
  bar.innerHTML = agState.tabs.map((t) => `
    <div class="ag-tab ${t.id === agState.activeId ? "active" : ""}" data-ag-tab="${escapeAttr(t.id)}">
      <span class="ui-icon">${renderAgTabIcon(t.icon)}</span>
      <span class="ag-tab-title">${escapeHtml(t.title)}</span>
      <button type="button" class="ag-tab-close" data-ag-close="${escapeAttr(t.id)}" title="Close tab">✕</button>
    </div>
  `).join("");
  bar.querySelectorAll("[data-ag-tab]").forEach((el) => {
    el.addEventListener("click", (e) => {
      if (e.target.closest("[data-ag-close]")) return;
      agState.activeId = el.dataset.agTab;
      renderAgTabs();
      renderAgTabBody();
    });
  });
  bar.querySelectorAll("[data-ag-close]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      closeAgTab(btn.dataset.agClose);
    });
  });
}

function resolveBrowserIframeSrc(rawUrl) {
  const u = String(rawUrl || "").trim();
  if (!u) return "about:blank";
  if (u.startsWith("/preview/") || u.startsWith("http://127.0.0.1") || u.startsWith("http://localhost")) {
    return u;
  }
  const normalized = /^https?:\/\//i.test(u) ? u : `https://${u}`;
  return `/api/browser-proxy?url=${encodeURIComponent(normalized)}`;
}

async function renderAgTabBody() {
  const body = $("#ag-tab-body");
  if (!body) return;
  const tab = agState.tabs.find((t) => t.id === agState.activeId);
  if (!tab) return;

  if (tab.type === "launcher") {
    body.innerHTML = `
      <div class="ag-launcher">
        <div class="ag-search-wrap">
          <span class="ui-icon" aria-hidden="true">${AG_UI_ICONS.search}</span>
          <input id="ag-launcher-search" type="text" placeholder="Search or enter a URL" />
        </div>
        <div class="ag-action-list">
          <button type="button" class="ag-action-item" data-ag-act="review"><span class="ag-action-left"><span class="ag-action-icon ui-icon">${AG_UI_ICONS.review}</span><span>Review</span></span></button>
          <button type="button" class="ag-action-item" data-ag-act="open-file"><span class="ag-action-left"><span class="ag-action-icon ui-icon">${AG_UI_ICONS.file}</span><span>Open File</span></span></button>
          <button type="button" class="ag-action-item" data-ag-act="terminal"><span class="ag-action-left"><span class="ag-action-icon ui-icon">${AG_UI_ICONS.term}</span><span>Terminal</span></span></button>
          <button type="button" class="ag-action-item" data-ag-act="browser"><span class="ag-action-left"><span class="ag-action-icon ui-icon">${AG_UI_ICONS.browser}</span><span>Browser</span></span></button>
          <button type="button" class="ag-action-item" data-ag-act="question"><span class="ag-action-left"><span class="ag-action-icon ui-icon">${AG_UI_ICONS.question}</span><span>Side Question</span></span></button>
          <button type="button" class="ag-action-item" data-ag-act="plugins"><span class="ag-action-left"><span class="ag-action-icon ui-icon">${AG_UI_ICONS.plugins}</span><span>Plugins</span></span><span>›</span></button>
        </div>
        <div class="ag-tasks-header">
          <span>Background Tasks</span>
          <span id="ag-tasks-count-badge" class="ag-badge">0</span>
        </div>
        <div id="ag-launcher-tasks-list"></div>
        <button type="button" id="ag-see-all-tasks" class="ag-action-item" style="color:var(--text-muted); font-size:12.5px; margin-top:4px;">See all</button>
      </div>
    `;
    const searchInput = $("#ag-launcher-search");
    searchInput.focus();
    searchInput.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      const val = searchInput.value.trim();
      if (!val) return;
      if (/^(https?:\/\/|localhost:|127\.0\.0\.1|[a-z0-9-]+\.[a-z]{2,})/i.test(val)) {
        openAgBrowserTab(val, val);
      } else {
        openAgTerminalTab("", val);
      }
    });
    body.querySelectorAll("[data-ag-act]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const act = btn.dataset.agAct;
        if (act === "terminal") openAgTerminalTab();
        else if (act === "browser") openAgBrowserTab("https://example.com", "Browser");
        else if (act === "review") {
          if (agState.lastDiff) openAgReviewTab(agState.lastDiff);
          else openAgFilesTab();
        }
        else if (act === "open-file") openAgFilesTab();
        else if (act === "question") openAgSideQuestionTab();
        else if (act === "plugins") {
          openSettingsModal("plugins");
        }
      });
    });
    $("#ag-see-all-tasks")?.addEventListener("click", openAgTasksManagerTab);
    renderAgTasksListOnly();
    refreshAgTasks();
    return;
  }

  if (tab.type === "browser") {
    const iframeSrc = resolveBrowserIframeSrc(tab.url);
    body.innerHTML = `
      <div class="ag-browser-wrap">
        <div class="ag-browser-bar">
          <button type="button" id="ag-br-back" class="icon-btn small-icon" title="Back">←</button>
          <button type="button" id="ag-br-fwd" class="icon-btn small-icon" title="Forward">→</button>
          <button type="button" id="ag-br-reload" class="icon-btn small-icon" title="Reload">↻</button>
          <input id="ag-br-url" class="ag-browser-url" type="text" value="${escapeAttr(tab.url)}" placeholder="Enter URL (https://... or http://127.0.0.1:...)" />
          <button type="button" id="ag-br-dl" class="ag-br-icon-btn" title="Download page">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          </button>
          <button type="button" id="ag-br-pick" class="ag-br-icon-btn" title="Pick element on page to work on">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 12l7 7"/><path d="M15 19l4 0l0 -4"/></svg>
          </button>
          <button type="button" id="ag-br-shot" class="ag-br-icon-btn" title="Take screenshot & attach to chat">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
          </button>
          <button type="button" id="ag-br-ext" class="ag-br-icon-btn" title="Open in External Browser">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
          </button>
        </div>
        <iframe id="ag-br-frame" class="ag-browser-frame" src="${escapeAttr(iframeSrc)}"></iframe>
      </div>
    `;
    const urlInput = $("#ag-br-url");
    const frame = $("#ag-br-frame");
    const navigate = (nextUrl, pushHist = true) => {
      tab.url = nextUrl;
      tab.title = nextUrl.startsWith("/preview/") ? "Preview" : nextUrl.replace(/^https?:\/\//i, "").slice(0, 28);
      if (pushHist) {
        tab.history = tab.history.slice(0, tab.histIdx + 1);
        tab.history.push(nextUrl);
        tab.histIdx = tab.history.length - 1;
      }
      urlInput.value = nextUrl;
      frame.src = resolveBrowserIframeSrc(nextUrl);
      renderAgTabs();
    };
    urlInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") navigate(urlInput.value.trim());
    });
    $("#ag-br-reload").addEventListener("click", () => { frame.src = resolveBrowserIframeSrc(tab.url); });
    $("#ag-br-back").addEventListener("click", () => {
      if (tab.histIdx > 0) { tab.histIdx--; navigate(tab.history[tab.histIdx], false); }
    });
    $("#ag-br-fwd").addEventListener("click", () => {
      if (tab.histIdx < tab.history.length - 1) { tab.histIdx++; navigate(tab.history[tab.histIdx], false); }
    });
    $("#ag-br-dl").addEventListener("click", async () => {
      try {
        const docHtml = frame.contentDocument?.documentElement?.outerHTML;
        const blob = docHtml
          ? new Blob(["<!DOCTYPE html>\n" + docHtml], { type: "text/html" })
          : await (await fetch(resolveBrowserIframeSrc(tab.url))).blob();
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${(tab.title || "page").replace(/[^a-z0-9._-]/gi, "_")}.html`;
        a.click();
        URL.revokeObjectURL(a.href);
      } catch (err) {
        await showInAppDialog({ title: "Download", message: err.message || "Could not download page", confirmText: "Close" });
      }
    });
    let pickerActive = false;
    $("#ag-br-pick").addEventListener("click", () => {
      pickerActive = !pickerActive;
      $("#ag-br-pick").classList.toggle("active", pickerActive);
      const doc = frame.contentDocument;
      if (!doc) return showInAppDialog({ title: "Element Picker", message: "Page is still loading or blocked from inspection.", confirmText: "Close" });
      if (!pickerActive) {
        if (doc._agPrevEl) doc._agPrevEl.style.outline = doc._agPrevOutline || "";
        return;
      }
      const onOver = (ev) => {
        if (!pickerActive) return;
        if (doc._agPrevEl) doc._agPrevEl.style.outline = doc._agPrevOutline || "";
        doc._agPrevEl = ev.target;
        doc._agPrevOutline = ev.target.style.outline;
        ev.target.style.outline = "2px solid #2563eb";
      };
      const onClick = (ev) => {
        if (!pickerActive) return;
        ev.preventDefault();
        ev.stopPropagation();
        pickerActive = false;
        $("#ag-br-pick").classList.remove("active");
        if (doc._agPrevEl) doc._agPrevEl.style.outline = doc._agPrevOutline || "";
        doc.removeEventListener("mouseover", onOver, true);
        doc.removeEventListener("click", onClick, true);
        const el = ev.target;
        const tag = el.tagName.toLowerCase();
        const idPart = el.id ? `#${el.id}` : "";
        const clsPart = el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
        const snippet = (el.outerHTML || "").slice(0, 240).replace(/\s+/g, " ");
        const chatBox = $("#proj-chat-input") || $("#make-prompt");
        if (chatBox) {
          chatBox.value = `[Selected element: <${tag}${idPart}${clsPart}> "${(el.innerText || "").trim().slice(0, 60)}" | HTML: ${snippet}]\n` + chatBox.value;
          chatBox.focus();
        }
      };
      doc.addEventListener("mouseover", onOver, true);
      doc.addEventListener("click", onClick, true);
    });
    $("#ag-br-shot").addEventListener("click", async () => {
      try {
        const doc = frame.contentDocument;
        if (!doc) throw new Error("Cannot capture cross-origin frame.");
        const w = Math.max(800, frame.clientWidth || 1024);
        const h = Math.max(500, frame.clientHeight || 640);
        const serialized = new XMLSerializer().serializeToString(doc.documentElement);
        const svgStr = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${serialized}</foreignObject></svg>`;
        const img = new Image();
        const svgUrl = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgStr);
        await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = svgUrl; });
        const canvas = document.createElement("canvas");
        canvas.width = w; canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0);
        const pngData = canvas.toDataURL("image/png");
        const up = await (await fetch("/api/fs/save-upload", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "browser-screenshot.png", dataUrl: pngData }),
        })).json();
        if (up.ok) {
          const targetTa = $("#proj-chat-input") ? "proj-chat-input" : "make-prompt";
          addChatAttachment(targetTa, { name: up.name, path: up.path, previewUrl: up.url, isImage: true });
        }
      } catch (err) {
        await showInAppDialog({ title: "Screenshot", message: `Could not capture screenshot: ${err.message}`, confirmText: "Close" });
      }
    });
    $("#ag-br-ext").addEventListener("click", async () => {
      const fullUrl = tab.url.startsWith("/") ? `${location.origin}${tab.url}` : (/^https?:\/\//i.test(tab.url) ? tab.url : `https://${tab.url}`);
      await fetch("/api/open-external", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: fullUrl }),
      });
    });
    return;
  }

  if (tab.type === "terminal") {
    const termTabs = agState.tabs.filter((t) => t.type === "terminal");
    const bgTasks = (agState.tasks || []).filter((tk) => !termTabs.some((t) => t.taskId === tk.id));
    const termIconSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><polyline points="7 15 10 12 7 9"/><line x1="12" y1="15" x2="16" y2="15"/></svg>';
    const doneIconSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="9 12 11.5 14.5 15.5 9.5"/></svg>';
    const stopIconSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>';
    const listToggleSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>';

    body.innerHTML = `
      <div class="ag-term-shell">
        <div class="ag-term-main">
          <div class="ag-term-subbar">
            <span class="ag-term-subbar-title">${escapeHtml(tab.title || "powershell.exe")}</span>
            <div class="ag-term-subbar-actions">
              <button type="button" id="ag-term-sb-toggle" class="ag-term-sidebar-toggle" title="Toggle Terminals & Tasks">${listToggleSvg}</button>
            </div>
          </div>
          <div id="ag-term-canvas" class="ag-term-canvas" tabindex="0"><span id="ag-term-out"></span><span id="ag-term-inline" class="ag-term-inline-line"><span id="ag-term-typed" class="ag-term-typed">${escapeHtml(tab.typedBuf || "")}</span><span class="ag-term-cursor"></span></span></div>
          <input id="ag-term-in" class="ag-term-hidden-input" type="text" autocomplete="off" spellcheck="false" />
        </div>
        <aside id="ag-term-sidebar" class="ag-term-sidebar ${tab.showSidebar === false ? "hidden" : ""}">
          <div>
            <div class="ag-term-sb-group-title">Terminals</div>
            ${termTabs.map((tt) => `
              <button type="button" class="ag-term-sb-item ${tt.id === tab.id ? "active" : ""}" data-sb-tab="${escapeAttr(tt.id)}">
                <span class="ag-term-sb-icon">${termIconSvg}</span>
                <span>${escapeHtml(tt.title)}</span>
              </button>
            `).join("")}
          </div>
          <div>
            <div class="ag-term-sb-group-title">Background Tasks</div>
            ${bgTasks.length === 0
              ? '<div class="ag-term-sb-group-title" style="opacity:0.7;">No background tasks</div>'
              : bgTasks.map((tk) => `
                <button type="button" class="ag-term-sb-item" data-sb-task="${escapeAttr(tk.id)}" title="${escapeAttr(tk.title)}">
                  <span class="ag-term-sb-icon">${tk.status === "running" ? termIconSvg : (tk.status === "done" ? doneIconSvg : stopIconSvg)}</span>
                  <span>${escapeHtml(tk.title)}</span>
                </button>
              `).join("")}
          </div>
        </aside>
      </div>
    `;
    const canvasEl = $("#ag-term-canvas");
    const outEl = $("#ag-term-out");
    const typedEl = $("#ag-term-typed");
    const inEl = $("#ag-term-in");
    const focusTerm = () => inEl.focus();
    canvasEl.addEventListener("click", focusTerm);
    focusTerm();

    let streamState = agState.termStreams.get(tab.taskId);
    if (!streamState) {
      streamState = { lines: [], es: null };
      agState.termStreams.set(tab.taskId, streamState);
      const es = new EventSource(`/api/tasks/${encodeURIComponent(tab.taskId)}/stream`);
      streamState.es = es;
      const appendChunk = (entry) => {
        streamState.lines.push(entry);
        if (agState.activeId === tab.id && $("#ag-term-out")) {
          const span = document.createElement("span");
          span.className = entry.stream || "stdout";
          span.textContent = entry.text;
          $("#ag-term-out").appendChild(span);
          canvasEl.scrollTop = canvasEl.scrollHeight;
        }
      };
      es.addEventListener("init", (e) => {
        const payload = JSON.parse(e.data);
        streamState.lines = payload.history || [];
        if (agState.activeId === tab.id && $("#ag-term-out")) {
          $("#ag-term-out").innerHTML = "";
          streamState.lines.forEach((entry) => {
            const span = document.createElement("span");
            span.className = entry.stream || "stdout";
            span.textContent = entry.text;
            $("#ag-term-out").appendChild(span);
          });
          canvasEl.scrollTop = canvasEl.scrollHeight;
        }
      });
      es.addEventListener("output", (e) => appendChunk(JSON.parse(e.data)));
      es.addEventListener("exit", () => refreshAgTasks());
    } else {
      outEl.innerHTML = "";
      streamState.lines.forEach((entry) => {
        const span = document.createElement("span");
        span.className = entry.stream || "stdout";
        span.textContent = entry.text;
        outEl.appendChild(span);
      });
      canvasEl.scrollTop = canvasEl.scrollHeight;
    }

    inEl.value = tab.typedBuf || "";
    inEl.addEventListener("input", () => {
      tab.typedBuf = inEl.value;
      if (typedEl) typedEl.textContent = tab.typedBuf;
      canvasEl.scrollTop = canvasEl.scrollHeight;
    });
    inEl.addEventListener("keydown", async (e) => {
      if (e.key === "ArrowUp" && tab.cmdHistory.length > 0) {
        e.preventDefault();
        tab.cmdIdx = tab.cmdIdx <= 0 ? tab.cmdHistory.length - 1 : tab.cmdIdx - 1;
        inEl.value = tab.cmdHistory[tab.cmdIdx] || "";
        tab.typedBuf = inEl.value;
        if (typedEl) typedEl.textContent = tab.typedBuf;
        return;
      }
      if (e.key === "ArrowDown" && tab.cmdHistory.length > 0) {
        e.preventDefault();
        tab.cmdIdx = tab.cmdIdx >= tab.cmdHistory.length - 1 ? tab.cmdHistory.length : tab.cmdIdx + 1;
        inEl.value = tab.cmdHistory[tab.cmdIdx] || "";
        tab.typedBuf = inEl.value;
        if (typedEl) typedEl.textContent = tab.typedBuf;
        return;
      }
      if (e.key === "c" && e.ctrlKey) {
        tab.typedBuf = "";
        inEl.value = "";
        if (typedEl) typedEl.textContent = "";
        const span = document.createElement("span");
        span.className = "system";
        span.textContent = "^C\nPS " + (tab.cwd || "") + "> ";
        outEl.appendChild(span);
        canvasEl.scrollTop = canvasEl.scrollHeight;
        return;
      }
      if (e.key !== "Enter") return;
      const cmd = inEl.value;
      inEl.value = "";
      tab.typedBuf = "";
      if (typedEl) typedEl.textContent = "";
      if (cmd.trim()) tab.cmdHistory.push(cmd);
      tab.cmdIdx = tab.cmdHistory.length;
      const span = document.createElement("span");
      span.className = "system";
      span.textContent = `${cmd}\n`;
      outEl.appendChild(span);
      canvasEl.scrollTop = canvasEl.scrollHeight;
      await fetch(`/api/tasks/${encodeURIComponent(tab.taskId)}/input`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: cmd }),
      });
    });

    $("#ag-term-sb-toggle")?.addEventListener("click", () => {
      tab.showSidebar = tab.showSidebar === false;
      $("#ag-term-sidebar")?.classList.toggle("hidden", tab.showSidebar === false);
    });
    body.querySelectorAll("[data-sb-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        agState.activeId = btn.dataset.sbTab;
        renderAgTabs();
        renderAgTabBody();
      });
    });
    body.querySelectorAll("[data-sb-task]").forEach((btn) => {
      btn.addEventListener("click", () => openAgTaskOutputTab(btn.dataset.sbTask));
    });
    return;
  }

  if (tab.type === "files") {
    body.innerHTML = `
      <div class="ag-files-wrap">
        <div id="ag-files-tree" class="ag-files-tree">Loading…</div>
        <div class="ag-file-editor-wrap">
          <div class="ag-file-editor-bar">
            <span id="ag-file-path-lbl">${escapeHtml(tab.selectedFile || "Select a file to view/edit")}</span>
            <button type="button" id="ag-file-save-btn" class="btn-primary small-btn ${tab.selectedFile ? "" : "hidden"}">Save</button>
          </div>
          <textarea id="ag-file-editor" class="ag-file-textarea" placeholder="Select a file from the left tree...">${escapeHtml(tab.fileContent || "")}</textarea>
        </div>
      </div>
    `;
    const loadDir = async (dirPath) => {
      const res = await fetch(`/api/fs/list?dir=${encodeURIComponent(dirPath)}`);
      const data = await res.json();
      const tree = $("#ag-files-tree");
      if (!data.ok) { tree.innerHTML = `<div class="sidebar-empty">${escapeHtml(data.error || "Cannot open folder")}</div>`; return; }
      tab.dir = data.dir;
      tree.innerHTML = `
        <button type="button" class="ag-file-entry" data-fs-dir="${escapeAttr(data.parent)}">⬆ ..</button>
        ${data.entries.map((en) => `
          <button type="button" class="ag-file-entry" data-${en.isDir ? "fs-dir" : "fs-file"}="${escapeAttr(en.path)}">
            <span>${en.isDir ? "📁" : "📄"}</span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(en.name)}</span>
          </button>
        `).join("")}
      `;
      tree.querySelectorAll("[data-fs-dir]").forEach((b) => b.addEventListener("click", () => loadDir(b.dataset.fsDir)));
      tree.querySelectorAll("[data-fs-file]").forEach((b) => b.addEventListener("click", async () => {
        const r = await fetch(`/api/fs/read?path=${encodeURIComponent(b.dataset.fsFile)}`);
        const fd = await r.json();
        if (!fd.ok) return alert(fd.error || "Cannot read file");
        tab.selectedFile = fd.path;
        tab.fileContent = fd.content;
        $("#ag-file-path-lbl").textContent = fd.path;
        $("#ag-file-editor").value = fd.content;
        $("#ag-file-save-btn").classList.remove("hidden");
      }));
    };
    loadDir(tab.dir);
    $("#ag-file-save-btn").addEventListener("click", async () => {
      if (!tab.selectedFile) return;
      const content = $("#ag-file-editor").value;
      const r = await fetch("/api/fs/write", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: tab.selectedFile, content }),
      });
      const d = await r.json();
      if (d.ok) { tab.fileContent = content; $("#ag-file-save-btn").textContent = "Saved ✓"; setTimeout(() => { if ($("#ag-file-save-btn")) $("#ag-file-save-btn").textContent = "Save"; }, 1200); }
    });
    return;
  }

  if (tab.type === "tasks") {
    body.innerHTML = `
      <div class="ag-tasks-mgr">
        <h3 style="margin-bottom:10px;">Background Tasks</h3>
        <div class="ag-tasks-run-row">
          <input id="ag-task-cmd-in" type="text" placeholder="Run a background command (e.g. npm run dev, python -m http.server 3000)..." />
          <button type="button" id="ag-task-run-btn" class="btn-primary">Run Task</button>
          <button type="button" id="ag-task-newterm-btn" class="btn-outline">+ Terminal</button>
        </div>
        <div id="ag-tasks-mgr-list"></div>
      </div>
    `;
    $("#ag-task-run-btn").addEventListener("click", async () => {
      const cmd = $("#ag-task-cmd-in").value.trim();
      if (!cmd) return;
      $("#ag-task-cmd-in").value = "";
      const res = await fetch("/api/tasks/run", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command: cmd, cwd: state.activeProjectPath || state.workFolder || "" }),
      });
      const data = await res.json();
      if (data.ok) { await refreshAgTasks(); openAgTaskOutputTab(data.task.id); }
    });
    $("#ag-task-newterm-btn").addEventListener("click", () => openAgTerminalTab());
    renderAgTasksListOnly();
    refreshAgTasks();
    return;
  }

  if (tab.type === "review") {
    const diff = tab.diff || { files: [], totalAdded: 0, totalRemoved: 0, turnPrompt: "" };
    const commentsMap = tab.comments || {};
    body.innerHTML = `
      <div class="ag-review-wrap">
        <div class="ag-review-topbar">
          <div style="display:flex; align-items:center; gap:8px; min-width:0;">
            <span class="ag-for-turn-pill">For Turn</span>
            <span style="font-size:12.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(diff.turnPrompt || "Latest Changes")}</span>
          </div>
          <span class="ag-fc-counts"><span class="ag-diff-add">+${diff.totalAdded}</span><span class="ag-diff-del">-${diff.totalRemoved}</span></span>
        </div>
        <div id="ag-review-files-container">
          ${diff.files.map((f) => {
            const ext = (f.name.split(".").pop() || "FILE").toUpperCase().slice(0, 4);
            const isOpen = !tab.focusFile || tab.focusFile === f.relPath ? " open" : "";
            return `
              <details class="ag-review-file-card"${isOpen}>
                <summary class="ag-review-file-hdr" style="cursor:pointer; list-style:none;">
                  <span class="ag-fc-file-left">
                    <span class="ag-fc-ext-badge">${escapeHtml(ext)}</span>
                    <strong>${escapeHtml(f.name)}</strong>
                    <span class="ag-fc-path">${escapeHtml(f.relPath)}</span>
                  </span>
                  <span style="display:flex; align-items:center; gap:8px;">
                    <span class="ag-fc-counts"><span class="ag-diff-add">+${f.added}</span><span class="ag-diff-del">-${f.removed}</span></span>
                    <button type="button" class="btn-outline small-btn ag-rev-open-file" data-rev-path="${escapeAttr(f.relPath)}">Open</button>
                  </span>
                </summary>
                <table class="ag-diff-table">
                  <tbody>
                    ${f.lines.map((ln) => {
                      if (ln.type === "fold") {
                        return `<tr class="ag-diff-row fold"><td colspan="4">+${ln.count} more lines</td></tr>`;
                      }
                      const lineNum = ln.newLine || ln.oldLine || 0;
                      const key = `${f.relPath}:${lineNum}`;
                      const saved = commentsMap[key] || [];
                      return `
                        <tr class="ag-diff-row ${ln.type}" data-diff-key="${escapeAttr(key)}" data-file="${escapeAttr(f.relPath)}" data-line="${lineNum}">
                          <td class="ag-diff-ln">${ln.oldLine ?? ""}</td>
                          <td class="ag-diff-ln">${ln.newLine ?? ""}</td>
                          <td class="ag-diff-plus-cell"><button type="button" class="ag-line-comment-btn" title="Add comment on line ${lineNum}">+</button></td>
                          <td class="ag-diff-code">${escapeHtml(ln.text)}</td>
                        </tr>
                        ${saved.map((c) => `
                          <tr><td colspan="4"><div class="ag-saved-comment"><strong>Line ${lineNum}:</strong> ${escapeHtml(c.text)}</div></td></tr>
                        `).join("")}
                      `;
                    }).join("")}
                  </tbody>
                </table>
              </details>
            `;
          }).join("")}
        </div>
      </div>
    `;

    body.querySelectorAll(".ag-rev-open-file").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openAgFileDirect(btn.dataset.revPath);
      });
    });

    body.querySelectorAll(".ag-line-comment-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const row = btn.closest("tr.ag-diff-row");
        if (!row) return;
        const nextRow = row.nextElementSibling;
        if (nextRow && nextRow.classList.contains("ag-comment-editor-row")) {
          nextRow.remove();
          return;
        }
        const fileRel = row.dataset.file;
        const lineNum = row.dataset.line;
        const key = row.dataset.diffKey;
        const editorRow = document.createElement("tr");
        editorRow.className = "ag-comment-editor-row";
        editorRow.innerHTML = `
          <td colspan="4">
            <div class="ag-line-comment-box">
              <div style="font-size:12px; font-weight:600;">Comment on ${escapeHtml(fileRel)}:${escapeHtml(lineNum)}</div>
              <textarea rows="2" placeholder="Write a review comment or requested change for line ${escapeAttr(lineNum)}..."></textarea>
              <div style="display:flex; justify-content:flex-end; gap:6px;">
                <button type="button" class="btn-outline small-btn ag-lc-cancel">Cancel</button>
                <button type="button" class="btn-outline small-btn ag-lc-save">Save Comment</button>
                <button type="button" class="btn-primary small-btn ag-lc-send">Ask AI to Apply</button>
              </div>
            </div>
          </td>
        `;
        row.after(editorRow);
        const ta = editorRow.querySelector("textarea");
        ta.focus();
        editorRow.querySelector(".ag-lc-cancel").addEventListener("click", () => editorRow.remove());
        editorRow.querySelector(".ag-lc-save").addEventListener("click", () => {
          const val = ta.value.trim();
          if (!val) return;
          tab.comments = tab.comments || {};
          tab.comments[key] = tab.comments[key] || [];
          tab.comments[key].push({ text: val, ts: Date.now() });
          renderAgTabBody();
        });
        editorRow.querySelector(".ag-lc-send").addEventListener("click", () => {
          const val = ta.value.trim();
          if (!val) return;
          tab.comments = tab.comments || {};
          tab.comments[key] = tab.comments[key] || [];
          tab.comments[key].push({ text: val, ts: Date.now() });
          renderAgTabBody();
          const chatInput = $("#proj-chat-input");
          if (chatInput) {
            chatInput.value = `In ${fileRel} around line ${lineNum}: ${val}`;
            $("#proj-chat-form")?.requestSubmit();
          }
        });
      });
    });
    return;
  }

  if (tab.type === "question") {
    body.innerHTML = `
      <div class="ag-tasks-mgr">
        <h3 style="margin-bottom:10px;">Side Question</h3>
        <div class="ag-tasks-run-row">
          <input id="ag-sq-in" type="text" placeholder="Ask a quick question without leaving your workspace..." />
          <button type="button" id="ag-sq-send" class="btn-primary">Ask</button>
        </div>
        <div id="ag-sq-out" class="md-body" style="white-space:pre-wrap; font-size:13.5px; line-height:1.55;">${escapeHtml(tab.answer || "")}</div>
      </div>
    `;
    const ask = async () => {
      const q = $("#ag-sq-in").value.trim();
      if (!q) return;
      const out = $("#ag-sq-out");
      out.textContent = "Thinking…";
      let full = "";
      await streamSse("/api/chat", {
        question: q,
        backend: state.settings.backend,
        mode: state.settings.mode,
        project: state.activeProjectPath || undefined,
      }, (ev, data) => {
        if (ev === "event" && data?.text) { full += data.text; out.textContent = full; }
        else if (ev === "note" && data?.text) { full += `\n${data.text}\n`; out.textContent = full; }
      });
      tab.answer = out.textContent;
    };
    $("#ag-sq-send").addEventListener("click", ask);
    $("#ag-sq-in").addEventListener("keydown", (e) => { if (e.key === "Enter") ask(); });
  }
}

$("#titlebar-ag-pane-btn")?.addEventListener("click", () => showAgPane(!agState.open));
$("#ag-close-pane-btn")?.addEventListener("click", () => showAgPane(false));
$("#ag-new-tab-btn")?.addEventListener("click", () => openAgLauncherTab());

// ---- Antigravity-style Progress Parser, Expandable Tool Cards & Clickable File Links ----
function updateProgressFromLogChunk(text) {
  const lower = String(text || "").toLowerCase();
  if (lower.includes("[build]") || lower.includes("getting the builder ready")) {
    setProjectStep("study", "Done", "done");
    setProjectStep("build", "Running", "active");
  }
  if (lower.includes("[check]") || lower.includes("checking the build")) {
    setProjectStep("study", "Done", "done");
    setProjectStep("build", "Done", "done");
    setProjectStep("check", "Running", "active");
  }
  if (lower.includes("[ready]")) {
    setProjectStep("study", "Done", "done");
    setProjectStep("build", "Done", "done");
    setProjectStep("check", "Done", "done");
    setProjectStep("ready", "Done", "done");
  }
}

function linkifyFilePaths(escapedHtml) {
  // Turn relative paths like app/index.html, app/style.css, src/main.js into clickable workspace file links
  return escapedHtml.replace(
    /\b((?:app|src|dist|public|crates|apps)\/[a-zA-Z0-9_.\-/]+\.[a-zA-Z0-9]{1,8})\b/g,
    '<button type="button" class="ag-file-link" data-open-file="$1">$1</button>'
  );
}

function formatStepLabel(rawLine) {
  const clean = rawLine.replace(/^\s*[·•-]\s*/, "").trim();
  const low = clean.toLowerCase();
  if (low.startsWith("core brief write")) return { icon: "📝", title: "Core brief write", raw: clean };
  if (low.startsWith("core plan update")) return { icon: "📋", title: "Core plan update", raw: clean };
  if (low.startsWith("core person ask")) return { icon: "❓", title: "Core person ask", raw: clean };
  if (low.startsWith("build checklist")) return { icon: "☑", title: "Build checklist", raw: clean };
  if (low.startsWith("build file edit:")) return { icon: "✏", title: `Edited ${clean.slice("build file edit:".length).trim()}`, raw: clean };
  if (low.startsWith("build file write:")) return { icon: "📄", title: `Created ${clean.slice("build file write:".length).trim()}`, raw: clean };
  if (low.startsWith("build file read:")) return { icon: "👁", title: `Read ${clean.slice("build file read:".length).trim()}`, raw: clean };
  if (low.startsWith("build command run")) return { icon: "💻", title: "Build command run", raw: clean };
  return { icon: "⚙", title: clean, raw: clean };
}

function renderBuildLogInto(container, rawText, opts = {}) {
  const openSet = new Set();
  container.querySelectorAll("details.ag-step-card[data-step-idx][open]").forEach((d) => {
    openSet.add(d.dataset.stepIdx);
  });
  const workedWasOpen = container.querySelector("details.ag-worked-details")?.hasAttribute("open") ?? opts.running;

  const lines = String(rawText || "").split(/\r?\n/);
  const blocks = [];
  const stepBlocks = [];
  let proseBuf = [];
  let stepIdx = 0;

  const flushProse = () => {
    if (proseBuf.length === 0) return;
    const text = proseBuf.join("\n").trim();
    proseBuf = [];
    if (text) blocks.push({ type: "prose", text });
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (proseBuf.length > 0) proseBuf.push("");
      continue;
    }
    if (trimmed.startsWith("[Skills] Matched:")) {
      flushProse();
      blocks.push({ type: "skills", text: trimmed.replace("[Skills] Matched:", "").trim() });
    } else if (/^\s*[·•]\s+/.test(line)) {
      flushProse();
      stepBlocks.push({ type: "step", idx: String(stepIdx++), info: formatStepLabel(trimmed) });
    } else if (/^\[(Build|Check|Check \d+|Ready)\]/i.test(trimmed) || trimmed.startsWith("Project:") || trimmed.startsWith("Studying target")) {
      flushProse();
      blocks.push({ type: "phase", text: trimmed });
    } else {
      proseBuf.push(line);
    }
  }
  flushProse();

  const elapsedSec = opts.elapsedMs ? Math.max(1, Math.round(opts.elapsedMs / 1000)) : 0;
  const phaseOrder = ["study", "build", "check", "ready"];
  const curPhase = opts.phase || (opts.running ? "build" : "done");
  const curIdx = curPhase === "done" ? 4 : Math.max(0, phaseOrder.indexOf(curPhase));
  const checklistDefs = [
    { key: "study", label: "Study target & write build plan" },
    { key: "build", label: "Build & edit project files" },
    { key: "check", label: "Check & verify build" },
    { key: "ready", label: "Finalize & prepare preview" },
  ];
  const showChecklist = opts.phase || stepBlocks.length > 0;
  const checklistHtml = showChecklist ? `
    <div class="ag-checklist-card">
      ${checklistDefs.map((st, idx) => {
        const status = idx < curIdx ? "done" : (idx === curIdx && opts.running ? "active" : (!opts.running && curPhase === "done" ? "done" : "pending"));
        const iconHtml = status === "done"
          ? "✓"
          : (status === "active" ? '<span class="ag-chk-dots"><span></span><span></span><span></span><span></span></span>' : "");
        return `<div class="ag-chk-row ${status}"><span class="ag-chk-icon">${iconHtml}</span><span>${escapeHtml(st.label)}</span></div>`;
      }).join("")}
    </div>
  ` : "";

  let cmdRunCursor = 0;
  let fileListCursor = 0;
  const latestStepTitle = stepBlocks.length > 0 ? stepBlocks[stepBlocks.length - 1].info.title : (opts.running ? "Working…" : "Worked");
  const workedHtml = (stepBlocks.length > 0 || opts.running) ? `
    <details class="ag-worked-details"${workedWasOpen ? " open" : ""}>
      <summary class="ag-worked-summary">
        <span>${opts.running ? `${escapeHtml(latestStepTitle)} · ${elapsedSec}s` : (elapsedSec ? `Worked for ${elapsedSec}s` : "Worked")}</span>
        <span>›</span>
        <span>⊙ ${stepBlocks.length}/${stepBlocks.length} steps</span>
      </summary>
      <div class="ag-worked-steps-wrap">
        ${stepBlocks.map((b) => {
          const isOpen = openSet.has(b.idx) ? " open" : "";
          let displayTitle = b.info.title;
          let detailText = b.info.raw;
          const draft = opts.draft;
          if (draft) {
            if (b.info.title === "Core brief write") {
              if (draft.brief && (draft.brief.purpose || draft.brief.done_when || draft.brief.targets)) {
                const bf = draft.brief;
                detailText = `Purpose: ${bf.purpose || "—"}\nDone when: ${bf.done_when || "—"}\nTargets: ${(bf.targets || []).join(", ") || "—"}`;
              } else if (draft.briefText) {
                detailText = draft.briefText;
              } else if (draft.brief?.rawText) {
                detailText = draft.brief.rawText;
              }
            } else if (b.info.title === "Core plan update") {
              const steps = (Array.isArray(draft.plan) && draft.plan.length > 0)
                ? draft.plan
                : (Array.isArray(draft.planSteps) ? draft.planSteps : []);
              if (steps.length > 0) {
                detailText = steps.map((p, i) => `${i + 1}. [${p.status || "todo"}] ${p.title}${p.why ? ` — ${p.why}` : ""}`).join("\n");
              } else if (draft.planText) {
                detailText = draft.planText;
              }
            } else if (b.info.title === "Build checklist") {
              const items = Array.isArray(draft.checklist) && draft.checklist.length > 0
                ? draft.checklist
                : (Array.isArray(draft.planSteps) && draft.planSteps.length > 0 ? draft.planSteps : draft.plan || []);
              if (items.length > 0) {
                detailText = items.map((t, i) => `${i + 1}. [${t.status || "pending"}] ${t.content || t.title || ""}`).join("\n");
              } else if (draft.planText) {
                detailText = draft.planText;
              }
            } else if (b.info.title === "Core person ask" && draft.personAsk) {
              const pa = draft.personAsk;
              const lines = [];
              if (pa.question) lines.push(`Question: ${pa.question}`);
              if (pa.context) lines.push(`Context: ${pa.context}`);
              if (Array.isArray(pa.choices) && pa.choices.length > 0) {
                lines.push(`Choices:\n${pa.choices.map((c, i) => `  ${i + 1}. ${c}`).join("\n")}`);
              }
              if (pa.note) lines.push(`Resolution: ${pa.note}`);
              if (lines.length > 0) detailText = lines.join("\n\n");
            } else if (b.info.title === "Build command run" && Array.isArray(draft.commandRuns)) {
              const cr = draft.commandRuns[cmdRunCursor++];
              if (cr) {
                if (cr.command) displayTitle = `Build command run: ${cr.command}`;
                const exitLabel = cr.exitCode === null ? "running" : `exit ${cr.exitCode}`;
                detailText = `$ ${cr.command || ""}\n(${cr.ranIn || "app/"} · ${exitLabel})${cr.output ? `\n\n${cr.output}` : ""}`;
              }
            } else if (b.info.raw.toLowerCase().startsWith("build files list") && Array.isArray(draft.fileLists)) {
              const fl = draft.fileLists[fileListCursor++];
              if (fl) {
                const items = fl.entries.map((e) => {
                  const p = typeof e === "string" ? e : (e.path || e.name || "");
                  const sz = typeof e === "object" && e.bytes != null ? ` (${e.bytes} bytes)` : "";
                  return `- ${p}${sz}`;
                });
                detailText = `Folder: ${fl.root} (${fl.entries.length} items)\n${items.join("\n")}`;
              }
            }
          }
          const titleHtml = linkifyFilePaths(escapeHtml(displayTitle));
          return `
            <details class="ag-step-card" data-step-idx="${b.idx}"${isOpen}>
              <summary>
                <span class="ag-step-summary-left">
                  <span class="ag-step-chevron">▸</span>
                  <span>${b.info.icon}</span>
                  <span>${titleHtml}</span>
                </span>
              </summary>
              <div class="ag-step-detail-body">${linkifyFilePaths(escapeHtml(detailText))}</div>
            </details>
          `;
        }).join("")}
      </div>
    </details>
  ` : "";

  const bodyHtml = blocks.map((b) => {
    if (b.type === "skills") {
      return `<div class="ag-skills-pill-row"><span class="ui-icon" aria-hidden="true">${AG_PLUGIN_ICON_SVG}</span><strong>Skills:</strong><span>${escapeHtml(b.text)}</span></div>`;
    }
    if (b.type === "phase") {
      return `<div class="ag-phase-line">${linkifyFilePaths(escapeHtml(b.text))}</div>`;
    }
    return `<div class="ag-prose-block">${linkifyFilePaths(escapeHtml(b.text))}</div>`;
  }).join("");

  let diffCardHtml = "";
  const diff = opts.diff;
  if (diff && diff.files && diff.files.length > 0) {
    diffCardHtml = `
      <div class="ag-files-changed-card">
        <div class="ag-fc-header">
          <div>
            <span>${diff.files.length} file${diff.files.length === 1 ? "" : "s"} changed</span>
            <span class="ag-fc-counts"><span class="ag-diff-add">+${diff.totalAdded}</span><span class="ag-diff-del">-${diff.totalRemoved}</span></span>
          </div>
          <button type="button" class="btn-outline small-btn ag-open-review-all" style="display:inline-flex;align-items:center;gap:5px;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M9 15h6"/><path d="M12 12v6"/></svg><span>Review</span></button>
        </div>
        <div class="ag-fc-list">
          ${diff.files.map((f) => {
            const ext = (f.name.split(".").pop() || "FILE").toUpperCase().slice(0, 4);
            return `
              <button type="button" class="ag-fc-row" data-review-file="${escapeAttr(f.relPath)}">
                <span class="ag-fc-file-left">
                  <span class="ag-fc-ext-badge">${escapeHtml(ext)}</span>
                  <strong>${escapeHtml(f.name)}</strong>
                  <span class="ag-fc-path">${escapeHtml(f.relPath)}</span>
                </span>
                <span class="ag-fc-counts"><span class="ag-diff-add">+${f.added}</span><span class="ag-diff-del">-${f.removed}</span></span>
              </button>
            `;
          }).join("")}
        </div>
      </div>
    `;
  }

  if (opts.snapshotId) container.dataset.snapshotId = opts.snapshotId;
  const revertBarHtml = !opts.running ? `
    <div class="ag-msg-actions">
      <button type="button" class="ag-icon-action ag-copy-btn" title="Copy">${AG_COPY_SVG}</button>
      ${opts.snapshotId ? `<button type="button" class="ag-icon-action ag-revert-btn" data-snapshot-id="${escapeAttr(opts.snapshotId)}" title="Undo to this point">${AG_UNDO_SVG}</button>` : ""}
    </div>
  ` : "";

  container.innerHTML = `<div class="ag-build-stream">${checklistHtml}${workedHtml}${bodyHtml}${diffCardHtml}${revertBarHtml}</div>`;
  container.querySelectorAll(".ag-copy-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const txt = container.querySelector(".ag-prose-block")?.innerText || container.innerText || "";
      copyWithButtonFeedback(btn, txt.trim());
    });
  });
  container.querySelectorAll(".ag-file-link[data-open-file]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openAgFileDirect(btn.dataset.openFile);
    });
  });
  container.querySelector(".ag-open-review-all")?.addEventListener("click", () => {
    if (diff) openAgReviewTab(diff);
  });
  container.querySelectorAll("[data-review-file]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (diff) openAgReviewTab(diff, btn.dataset.reviewFile);
    });
  });
  container.querySelectorAll(".ag-revert-btn[data-snapshot-id]").forEach((btn) => {
    btn.addEventListener("click", () => revertToSnapshot(btn.dataset.snapshotId));
  });
}

function openAgReviewTab(diffData, focusRelPath = null) {
  if (!diffData || !diffData.files || diffData.files.length === 0) return;
  const existing = agState.tabs.find((t) => t.type === "review");
  if (existing) {
    existing.diff = diffData;
    existing.focusFile = focusRelPath;
    agState.activeId = existing.id;
    showAgPane(true);
    renderAgTabs();
    renderAgTabBody();
    return;
  }
  addAgTab({
    id: "tab-" + Date.now(),
    type: "review",
    title: "Review",
    icon: "📋",
    diff: diffData,
    focusFile: focusRelPath,
    comments: {}, // "relPath:line" -> [{ text, ts }]
  });
}

async function openAgFileDirect(relOrAbsPath) {
  const base = state.activeProjectPath || state.workFolder || state.settings.projectsDir || "";
  const isAbs = /^[a-zA-Z]:\\|^\//.test(relOrAbsPath);
  const fullPath = isAbs || !base
    ? relOrAbsPath
    : `${base.replace(/[\\/]+$/, "")}\\${relOrAbsPath.replace(/\//g, "\\")}`;

  // If it's an image file (e.g. app/logo.png), preview it directly in the Image Lightbox!
  if (/\.(png|jpe?g|gif|webp|svg)$/i.test(fullPath)) {
    openImageLightbox(`/api/fs/raw?path=${encodeURIComponent(fullPath)}`, relOrAbsPath);
    return;
  }

  const res = await fetch(`/api/fs/read?path=${encodeURIComponent(fullPath)}`);
  const fd = await res.json();
  if (!fd.ok) {
    alert(fd.error || `Could not open ${fullPath}`);
    return;
  }
  const existing = agState.tabs.find((t) => t.type === "files" && t.selectedFile === fd.path);
  if (existing) {
    agState.activeId = existing.id;
    showAgPane(true);
    renderAgTabs();
    renderAgTabBody();
    return;
  }
  addAgTab({
    id: "tab-" + Date.now() + Math.random(),
    type: "files",
    title: fd.name,
    icon: "📄",
    dir: base || fullPath.replace(/[\\/][^\\/]+$/, ""),
    selectedFile: fd.path,
    fileContent: fd.content,
  });
}

// ---- Antigravity-style Image Attachments, Paste/Drop & Lightbox Preview ----
const pendingChatAttachments = new Map(); // textareaId -> Array<{ name, path, previewUrl, isImage }>

function openImageLightbox(src, title = "Image Preview") {
  const lb = $("#img-lightbox");
  if (!lb) return;
  $("#img-lightbox-img").src = src;
  $("#img-lightbox-title").textContent = title;
  lb.classList.remove("hidden");
}
$("#img-lightbox-close")?.addEventListener("click", () => $("#img-lightbox")?.classList.add("hidden"));
$("#img-lightbox")?.addEventListener("click", (e) => {
  if (e.target.id === "img-lightbox") $("#img-lightbox").classList.add("hidden");
});

function addChatAttachment(textareaId, item) {
  if (!textareaId) return;
  const list = pendingChatAttachments.get(textareaId) || [];
  list.push(item);
  pendingChatAttachments.set(textareaId, list);
  renderChatAttachmentTray(textareaId);
}

function renderChatAttachmentTray(textareaId) {
  const ta = $(`#${textareaId}`);
  if (!ta) return;
  const box = ta.closest(".unified-chat-box");
  if (!box) return;
  let tray = box.querySelector(".chat-attachments-tray");
  const list = pendingChatAttachments.get(textareaId) || [];
  if (list.length === 0) {
    tray?.remove();
    return;
  }
  if (!tray) {
    tray = document.createElement("div");
    tray.className = "chat-attachments-tray";
    box.insertBefore(tray, ta);
  }
  tray.innerHTML = list.map((att, idx) => att.isImage
    ? `<div class="chat-att-thumb" data-att-idx="${idx}" title="${escapeAttr(att.name)}">
         <img src="${escapeAttr(att.previewUrl)}" alt="${escapeAttr(att.name)}" />
         <button type="button" class="chat-att-remove" data-att-rm="${idx}" title="Remove">✕</button>
       </div>`
    : `<div class="chat-att-file-chip" data-att-idx="${idx}">
         <span>📎 ${escapeHtml(att.name)}</span>
         <button type="button" class="icon-btn small-icon" data-att-rm="${idx}" title="Remove">✕</button>
       </div>`
  ).join("");

  tray.querySelectorAll(".chat-att-thumb").forEach((el) => {
    el.addEventListener("click", (e) => {
      if (e.target.closest("[data-att-rm]")) return;
      const item = list[Number(el.dataset.attIdx)];
      if (item?.previewUrl) openImageLightbox(item.previewUrl, item.name);
    });
  });
  tray.querySelectorAll("[data-att-rm]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      list.splice(Number(btn.dataset.attRm), 1);
      pendingChatAttachments.set(textareaId, list);
      renderChatAttachmentTray(textareaId);
    });
  });
}

function consumeChatAttachments(textareaId) {
  const list = pendingChatAttachments.get(textareaId) || [];
  pendingChatAttachments.set(textareaId, []);
  renderChatAttachmentTray(textareaId);
  return list;
}

function renderUserBubbleWithAttachments(bubbleEl, text, atts) {
  bubbleEl.innerHTML = "";
  if (atts && atts.length > 0) {
    const row = document.createElement("div");
    row.className = "msg-attachments-row";
    atts.forEach((att) => {
      if (att.isImage && att.previewUrl) {
        const img = document.createElement("img");
        img.className = "msg-att-img";
        img.src = att.previewUrl;
        img.alt = att.name;
        img.title = `Click to preview ${att.name}`;
        img.addEventListener("click", () => openImageLightbox(att.previewUrl, att.name));
        row.appendChild(img);
      } else {
        const chip = document.createElement("span");
        chip.className = "chat-att-file-chip";
        chip.style.color = "#111827";
        chip.textContent = `📎 ${att.name}`;
        row.appendChild(chip);
      }
    });
    bubbleEl.appendChild(row);
  }
  if (text) {
    const span = document.createElement("div");
    span.textContent = text;
    bubbleEl.appendChild(span);
  }
}

function buildPromptWithAttachments(text, atts) {
  if (!atts || atts.length === 0) return text;
  const refs = atts.map((a) => (a.isImage ? `[Attached image: ${a.path}]` : `[Attached file: ${a.path}]`)).join("\n");
  return text ? `${text}\n\n${refs}` : refs;
}

async function uploadBrowserImageFile(file, textareaId) {
  const reader = new FileReader();
  reader.onload = async () => {
    const res = await fetch("/api/fs/save-upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: file.name || "pasted-image.png", dataUrl: reader.result }),
    });
    const data = await res.json();
    if (data.ok) {
      addChatAttachment(textareaId, {
        name: data.name,
        path: data.path,
        previewUrl: data.url,
        isImage: true,
      });
    }
  };
  reader.readAsDataURL(file);
}

$$(".unified-chat-box").forEach((box) => {
  const ta = box.querySelector("textarea");
  if (!ta || !ta.id) return;
  ta.addEventListener("paste", (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) uploadBrowserImageFile(file, ta.id);
      }
    }
  });
  box.addEventListener("dragover", (e) => {
    e.preventDefault();
    box.classList.add("drag-over");
  });
  box.addEventListener("dragleave", () => box.classList.remove("drag-over"));
  box.addEventListener("drop", (e) => {
    e.preventDefault();
    box.classList.remove("drag-over");
    const files = e.dataTransfer?.files;
    if (!files) return;
    for (const file of files) {
      if (file.type.startsWith("image/")) uploadBrowserImageFile(file, ta.id);
    }
  });
});

// Init
(async () => {
  try {
    const h = await (await fetch("/api/health")).json();
    if (h.headless && h.projectsDir) {
      DEFAULT_SETTINGS.projectsDir = h.projectsDir;
      if (!localStorage.getItem("craft_studio_settings") || /^[a-zA-Z]:\\/.test(state.settings.projectsDir || "")) {
        state.settings.projectsDir = h.projectsDir;
      }
    }
  } catch {}
  applySettingsToUi();
  syncSettingsFromCli();
  loadProjects();
  loadBackends();
})();
