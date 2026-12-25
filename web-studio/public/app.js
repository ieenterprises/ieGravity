const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const DEFAULT_SETTINGS = {
  uiMode: "simple",
  projectsDir: "C:\\Users\\hp\\Documents\\Craft Anything",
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
  $("#titlebar-mode-icon").textContent = isDeep ? "🔬" : "🛡";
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
  alert("You are running Craft Anything Studio (CLI 0.7.0).");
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
  btn.innerHTML = `<span class="pr-icon">📌</span><span class="pr-label"> ${pinned ? "Pinned (Unpin)" : "Pin this build"}</span>`;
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
      btn.textContent = `${pinnedSet.has(p.path) ? "📌" : "📁"} ${p.name}`;
      btn.addEventListener("click", () => {
        if (p.hasCraftJson || localStorage.getItem(`iegravity_proj_${p.path}`)) {
          openExistingProjectView(p);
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
      delBtn.textContent = "🗑";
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

function startMakeProject() {
  const reqText = $("#make-prompt").value.trim();
  if (!reqText) return $("#make-prompt").focus();
  let target = "-";
  if (state.recreateKind === "website") target = $("#make-website-url").value.trim() || "-";
  else if (state.attachedFile?.path) target = state.attachedFile.path;
  openActiveProject(reqText.slice(0, 28), target, reqText);
}

function startWorkProject() {
  const reqText = $("#work-prompt").value.trim();
  if (!reqText) return $("#work-prompt").focus();
  const projName = state.workFolder ? state.workFolder.split(/[\\/]/).pop() : reqText.slice(0, 28);
  openActiveProject(projName, "-", reqText, state.workFolder || null);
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
  feed.querySelectorAll(".ag-revert-btn[data-snapshot-id]").forEach((btn) => {
    btn.onclick = () => revertToSnapshot(btn.dataset.snapshotId);
  });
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

function openExistingProjectView(p) {
  state.activeProjectPath = p.path;
  state.workFolder = p.path;
  updatePinButtonUi(p.path);
  switchMainView("project");
  const tp = $("#titlebar-target-pill");
  tp.textContent = `🧩 ${p.name}`;
  tp.classList.remove("hidden");
  $("#proj-panel-name").textContent = p.name;
  $("#proj-panel-status").textContent = p.status || "Ready";
  $("#proj-panel-status").className = "proj-status-pill";
  ["study", "build", "check", "ready"].forEach((s) => setProjectStep(s, "Done", "done"));

  const feed = $("#proj-feed");
  const saved = localStorage.getItem(`iegravity_proj_${p.path}`);
  if (saved) {
    feed.innerHTML = saved;
    rehydrateProjectFeed(feed);
  } else {
    feed.innerHTML = `
      ${p.request ? `<div class="proj-bubble-user">${escapeHtml(p.request)}</div>` : ""}
      <div class="proj-ready-card">
        <div><strong>Project: ${escapeHtml(p.name)}</strong><div class="setting-desc">${escapeHtml(p.path)}</div></div>
        <button class="btn-outline" id="proj-ready-open-btn">▶ Open / Preview</button>
      </div>`;
    feed.querySelector("#proj-ready-open-btn")?.addEventListener("click", () => $("#proj-open-result-btn").click());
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
  feed.innerHTML = `<div class="proj-bubble-user">${escapeHtml(request)}</div>`;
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
      mode: state.settings.inspectionMode,
      allowRun: !state.settings.askFirst,
    }, (ev, data) => {
      if (ev === "started") {
        state.currentJobId = data.jobId;
        if (data.snapshotId) logMsg._snapshotId = data.snapshotId;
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
  const u = document.createElement("div");
  u.className = "proj-bubble-user";
  renderUserBubbleWithAttachments(u, q, atts);
  feed.appendChild(u);

  const fullPrompt = buildPromptWithAttachments(q, atts);

  const actionMode = $("#proj-action-mode .seg-btn.active")?.dataset.val || "auto";
  let isConversational = false;
  if (actionMode === "auto") {
    try {
      const ir = await fetch("/api/intent", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: fullPrompt }),
      });
      const idata = await ir.json();
      isConversational = Boolean(idata.conversational);
    } catch {}
  }
  const endpoint = (actionMode === "ask" || isConversational || !state.activeProjectPath) ? "/api/chat" : "/api/rebuild";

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
        mode: state.settings.inspectionMode, allowRun: !state.settings.askFirst,
      }
    : {
        question: fullPrompt, project: isConversational ? null : (state.activeProjectPath || null),
        backend: state.activeBackend || null, mode: state.settings.inspectionMode,
      };

  await streamSse(endpoint, payload, (ev, data) => {
    if (ev === "started") {
      state.currentJobId = data.jobId;
      if (data.snapshotId) a._snapshotId = data.snapshotId;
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
      } else if (data.type === "message" || data.type === "summary" || data.type === "text") {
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
      }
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
  if (!q.trim()) return;
  const feed = $("#look-study-feed");
  const u = document.createElement("div");
  u.className = "proj-bubble-user";
  u.textContent = q;
  feed.appendChild(u);

  const a = document.createElement("div");
  a.className = "proj-card-msg";
  a.textContent = "Working on your answer…";
  feed.appendChild(a);
  feed.scrollTop = feed.scrollHeight;

  let acc = "";
  await streamSse("/api/chat", {
    question: q, target: lookActiveTarget,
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
  if (text.includes("Unity") || text.includes("Unreal") || text.includes("Godot")) {
    box.innerHTML = `<div class="re-banner"><span class="re-pill seen">Found game files</span></div><pre class="log-box">${escapeHtml(text)}</pre>`;
  } else {
    box.innerHTML = `<div class="wb-empty-center wide-empty"><div class="wb-empty-icon">📦</div><div class="wb-empty-title">No game files here</div><div class="wb-empty-desc">No Unreal or Unity archives were found. Pick the folder the game is installed in.</div></div>`;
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
    pre.innerHTML = `<div class="re-banner"><span class="re-pill guess">Clean room</span><span>Looking inside code and files requires <strong>Deep mode</strong> (uses Craft Anything's built-in decompiler, or Ghidra if installed).</span><button id="wb-enable-deep-inline" class="btn-dark small">🔬 Turn on Deep mode</button></div>`;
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
  if (!q) return;
  $("#wb-agent-input").value = "";
  const feed = $("#wb-console-feed");
  feed.textContent += `\nYou: ${q}\nCraft Anything: `;
  $("#wb-console-status").textContent = "Running…";
  $("#wb-agent-stop").classList.remove("hidden");
  $("#wb-agent-send").classList.add("hidden");

  try {
    await streamSse("/api/chat", {
      question: q, target: wbState.activeTarget || null,
      backend: state.activeBackend || null, mode: state.settings.inspectionMode, beginner: false,
    }, (ev, data) => {
      if (ev === "started") state.currentJobId = data.jobId;
      else if (ev === "event") {
        const txt = data.text || data.content || data.message || "";
        if (txt) feed.textContent += txt;
      } else if (ev === "note") feed.textContent += data.text;
      feed.scrollTop = feed.scrollHeight;
    });
  } catch (err) {
    feed.textContent += err.name === "AbortError" ? "\n⏹ Cancelled." : `\nError: ${err.message}`;
  } finally {
    state.currentJobId = null;
    $("#wb-console-status").textContent = "Ready ⌄";
    $("#wb-agent-stop").classList.add("hidden");
    $("#wb-agent-send").classList.remove("hidden");
  }
});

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
  if (tab === "ai") loadBackends();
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
    const openSourceInstallable = new Set(["adb", "jadx", "apktool", "rizin", "vineflower", "ilspycmd", "binwalk", "unblob", "tshark", "objdump", "mitmproxy", "gdb", "lldb", "frida"]);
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

async function loadPlugins() {
  loadSkills();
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
          await fetch("/api/ai/backends", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "remove", name: b.name }) });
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
  const tab = addAgTab({
    id: "tab-" + Date.now() + Math.random(),
    type: "terminal",
    title: data.task.title,
    icon: ">_",
    taskId: data.task.id,
    cwd: data.task.cwd,
    cmdHistory: [],
    cmdIdx: -1,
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

function renderAgTabs() {
  const bar = $("#ag-tabs-bar");
  if (!bar) return;
  bar.innerHTML = agState.tabs.map((t) => `
    <div class="ag-tab ${t.id === agState.activeId ? "active" : ""}" data-ag-tab="${escapeAttr(t.id)}">
      <span>${escapeHtml(t.icon || "📄")}</span>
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
          <span>🔍</span>
          <input id="ag-launcher-search" type="text" placeholder="Search or enter a URL" />
        </div>
        <div class="ag-action-list">
          <button type="button" class="ag-action-item" data-ag-act="review"><span class="ag-action-left"><span class="ag-action-icon">📋</span><span>Review</span></span></button>
          <button type="button" class="ag-action-item" data-ag-act="open-file"><span class="ag-action-left"><span class="ag-action-icon">📄</span><span>Open File</span></span></button>
          <button type="button" class="ag-action-item" data-ag-act="terminal"><span class="ag-action-left"><span class="ag-action-icon">&gt;_</span><span>Terminal</span></span></button>
          <button type="button" class="ag-action-item" data-ag-act="browser"><span class="ag-action-left"><span class="ag-action-icon">🌐</span><span>Browser</span></span></button>
          <button type="button" class="ag-action-item" data-ag-act="question"><span class="ag-action-left"><span class="ag-action-icon">💬</span><span>Side Question</span></span></button>
          <button type="button" class="ag-action-item" data-ag-act="plugins"><span class="ag-action-left"><span class="ag-action-icon">🧩</span><span>Plugins</span></span><span>›</span></button>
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
    body.innerHTML = `
      <div class="ag-term-wrap">
        <div class="ag-term-toolbar">
          <span>💻 ${escapeHtml(tab.cwd || "PowerShell")}</span>
          <div style="display:flex; gap:6px;">
            <button type="button" id="ag-term-clear" class="btn-outline small-btn" style="color:#e5e7eb; border-color:#4b5563;">Clear</button>
            <button type="button" id="ag-term-kill" class="btn-outline small-btn" style="color:#fca5a5; border-color:#7f1d1d;">Stop</button>
          </div>
        </div>
        <pre id="ag-term-out" class="ag-term-output"></pre>
        <div class="ag-term-input-row">
          <span class="ag-term-prompt">&gt;</span>
          <input id="ag-term-in" class="ag-term-input" type="text" placeholder="Type a command and press Enter (e.g. dir, npm run dev, python --version)..." />
        </div>
      </div>
    `;
    const outEl = $("#ag-term-out");
    const inEl = $("#ag-term-in");
    inEl.focus();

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
          $("#ag-term-out").scrollTop = $("#ag-term-out").scrollHeight;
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
          $("#ag-term-out").scrollTop = $("#ag-term-out").scrollHeight;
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
      outEl.scrollTop = outEl.scrollHeight;
    }

    inEl.addEventListener("keydown", async (e) => {
      if (e.key === "ArrowUp" && tab.cmdHistory.length > 0) {
        e.preventDefault();
        tab.cmdIdx = tab.cmdIdx <= 0 ? tab.cmdHistory.length - 1 : tab.cmdIdx - 1;
        inEl.value = tab.cmdHistory[tab.cmdIdx] || "";
        return;
      }
      if (e.key !== "Enter") return;
      const cmd = inEl.value;
      inEl.value = "";
      if (cmd.trim()) tab.cmdHistory.push(cmd);
      tab.cmdIdx = tab.cmdHistory.length;
      const span = document.createElement("span");
      span.className = "system";
      span.textContent = `> ${cmd}\n`;
      outEl.appendChild(span);
      outEl.scrollTop = outEl.scrollHeight;
      await fetch(`/api/tasks/${encodeURIComponent(tab.taskId)}/input`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: cmd }),
      });
    });
    $("#ag-term-clear").addEventListener("click", () => { outEl.innerHTML = ""; streamState.lines = []; });
    $("#ag-term-kill").addEventListener("click", async () => {
      await fetch(`/api/tasks/${encodeURIComponent(tab.taskId)}/kill`, { method: "POST" });
      refreshAgTasks();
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
          const titleHtml = linkifyFilePaths(escapeHtml(b.info.title));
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
            }
          }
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
      return `<div class="ag-skills-pill-row"><span>🧩</span><strong>Skills:</strong><span>${escapeHtml(b.text)}</span></div>`;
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
          <button type="button" class="btn-outline small-btn ag-open-review-all">📋 Review</button>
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

  const revertBarHtml = (!opts.running && opts.snapshotId) ? `
    <div class="ag-turn-actions-bar">
      <span style="color:var(--text-muted);">Snapshot saved before this turn</span>
      <button type="button" class="ag-revert-btn" data-snapshot-id="${escapeAttr(opts.snapshotId)}" title="Revert project files to before this change">↩ Revert</button>
    </div>
  ` : "";

  container.innerHTML = `<div class="ag-build-stream">${checklistHtml}${workedHtml}${bodyHtml}${diffCardHtml}${revertBarHtml}</div>`;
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
