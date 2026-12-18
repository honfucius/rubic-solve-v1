/**
 * app.js
 * 主介面控制器：2D 展開圖、逐面放大、3D 互動、拍照掃描、16 對稱超大剪枝表與 SharedArrayBuffer 多核心算力監控
 */
(() => {
  const FACES = [
    {
      key: "U", name: "U 上 (白)", offset: 0, color: "#f8fafc", textColor: "#0f172a", short: "白",
      tip: "將「白色頂面」向自己傾倒（下方邊緣對齊綠色面）",
      neighbors: { top: "B", bottom: "F", left: "L", right: "R" },
    },
    {
      key: "R", name: "R 右 (紅)", offset: 9, color: "#ef4444", textColor: "#ffffff", short: "紅",
      tip: "保持白朝上，水平轉動讓「紅色面」朝向自己／鏡頭",
      neighbors: { top: "U", bottom: "D", left: "F", right: "B" },
    },
    {
      key: "F", name: "F 前 (綠)", offset: 18, color: "#22c55e", textColor: "#052e16", short: "綠",
      tip: "基準視角：白色朝上、綠色正面朝向自己／鏡頭",
      neighbors: { top: "U", bottom: "D", left: "L", right: "R" },
    },
    {
      key: "D", name: "D 下 (黃)", offset: 27, color: "#facc15", textColor: "#0f172a", short: "黃",
      tip: "將「黃色底面」向上翻起面向自己（上方邊緣對齊綠色面）",
      neighbors: { top: "F", bottom: "B", left: "L", right: "R" },
    },
    {
      key: "L", name: "L 左 (橘)", offset: 36, color: "#f97316", textColor: "#ffffff", short: "橘",
      tip: "保持白朝上，水平轉動讓「橘色面」朝向自己／鏡頭",
      neighbors: { top: "U", bottom: "D", left: "B", right: "F" },
    },
    {
      key: "B", name: "B 後 (藍)", offset: 45, color: "#2563eb", textColor: "#ffffff", short: "藍",
      tip: "保持白朝上，水平轉 180° 讓「藍色面」朝向自己／鏡頭",
      neighbors: { top: "U", bottom: "D", left: "R", right: "L" },
    },
  ];

  const FACE_MAP = Object.fromEntries(FACES.map((f) => [f.key, f]));
  const NET_ORDER = ["U", "L", "F", "R", "B", "D"];
  const SINGLE_ORDER = ["F", "R", "B", "L", "U", "D"];
  const CENTER_INDICES = new Set([4, 13, 22, 31, 40, 49]);
  const SOLVED_STRING = "UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB";

  const hwInfo = RubiksSolver.getHardwareInfo();

  // 狀態變數
  let cubeState = SOLVED_STRING.split("");
  let activeColor = "U";
  let activeView = window.innerWidth < 560 ? "single" : "net";
  let activeSingleFace = "F";
  let selectedThreads = hwInfo.defaultThreads;
  let isMousePainting = false;
  let isSolving = false;
  let cameraCtrl = null;

  // Undo / Redo 歷史
  const historyUndo = [];
  const historyRedo = [];
  const MAX_HISTORY = 80;

  // 3D 旋轉角度
  let rotX = -26;
  let rotY = -34;

  // 播放模擬狀態
  let playbackBaseStr = null;
  let solutionMoves = [];
  let currentStep = 0;
  let playTimer = null;
  let toastTimer = null;

  // DOM 參考
  const elNet = document.getElementById("cube-net");
  const elPalette = document.getElementById("palette");
  const elMobilePalette = document.getElementById("mobile-palette");
  const elFaceSwitcher = document.getElementById("face-switcher");
  const elSingleGrid = document.getElementById("single-face-grid");
  const elSingleTip = document.getElementById("single-face-tip");
  const elSingleStatus = document.getElementById("single-face-status");
  const elCube3D = document.getElementById("cube-3d");
  const elCube3DStage = document.getElementById("cube-3d-stage");
  const elFillProgress = document.getElementById("fill-progress");
  const elStatus = document.getElementById("status-box");
  const elCpuDetected = document.getElementById("cpu-detected");
  const elCpuSlider = document.getElementById("cpu-threads-slider");
  const elCpuVal = document.getElementById("cpu-threads-val");
  const elCpuSubHint = document.getElementById("cpu-sub-hint");
  const elSabBadge = document.getElementById("sab-badge");
  const elSabTip = document.getElementById("sab-warning-tip");
  const elMegaPill = document.getElementById("mega-status-pill");
  const elMegaDetail = document.getElementById("mega-detail-text");
  const elMegaProgWrap = document.getElementById("mega-progress-wrap");
  const elMegaProgFill = document.getElementById("mega-progress-fill");
  const elMegaProgPct = document.getElementById("mega-progress-pct");
  const elOptMega = document.getElementById("opt-mega-table");
  const elBtnClearCache = document.getElementById("btn-clear-cache");
  const elBtnSolve = document.getElementById("btn-solve");
  const elBtnStopSolve = document.getElementById("btn-stop-solve");
  const elBtnMobileSolve = document.getElementById("btn-mobile-solve");
  const elLiveBox = document.getElementById("live-compress-box");
  const elMetricUpper = document.getElementById("metric-upper");
  const elMetricLower = document.getElementById("metric-lower");
  const elMetricSpeed = document.getElementById("metric-speed");
  const elMetricTime = document.getElementById("metric-time");
  const elCoreSummary = document.getElementById("core-summary-label");
  const elCoreGrid = document.getElementById("core-grid");
  const elLiveText = document.getElementById("live-compress-text");
  const elLiveFill = document.getElementById("live-compress-fill");
  const elBtnUndo = document.getElementById("btn-undo");
  const elBtnRedo = document.getElementById("btn-redo");
  const elAlgInput = document.getElementById("alg-input");
  const elResultPanel = document.getElementById("result-panel");
  const elSearchingBadge = document.getElementById("searching-badge");
  const elOptimalBadge = document.getElementById("optimal-badge");
  const elCompressSummary = document.getElementById("compress-summary");
  const elMoveCount = document.getElementById("move-count");
  const elSolveTime = document.getElementById("solve-time");
  const elSolutionText = document.getElementById("solution-text");
  const elMoveChips = document.getElementById("move-chips");
  const elStepIndicator = document.getElementById("step-indicator");
  const elProgressFill = document.getElementById("playback-progress-fill");
  const elStepGuideCard = document.getElementById("step-guide-card");
  const elStepGuideMove = document.getElementById("step-guide-move");
  const elStepGuideTitle = document.getElementById("step-guide-title");
  const elStepGuideSub = document.getElementById("step-guide-sub");
  const elBtnPlay = document.getElementById("btn-step-play");
  const elPlaySpeed = document.getElementById("play-speed");
  const elGuideModal = document.getElementById("guide-modal");
  const elToast = document.getElementById("toast");

  function formatDuration(ms) {
    const totalSec = Math.floor(ms / 1000);
    const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
    const secs = String(totalSec % 60).padStart(2, "0");
    return `${mins}:${secs}`;
  }

  function formatNodes(n) {
    if (!n) return "0";
    if (n >= 100000000) return `${(n / 100000000).toFixed(2)} 億`;
    if (n >= 10000) return `${(n / 10000).toFixed(1)} 萬`;
    return String(n);
  }

  function formatSpeed(nps) {
    if (!nps || nps <= 0) return "-- /秒";
    if (nps >= 100000000) return `${(nps / 100000000).toFixed(2)}億/秒`;
    if (nps >= 10000) return `${(nps / 10000).toFixed(0)}萬/秒`;
    return `${nps}/秒`;
  }

  function showToast(msg) {
    elToast.textContent = msg;
    elToast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => elToast.classList.remove("show"), 2600);
  }

  function setStatus(type, msg) {
    elStatus.className = `status-box ${type}`;
    elStatus.textContent = msg;
  }

  function updateMegaCard({ state, pill, detail, pct }) {
    elMegaPill.className = `mega-pill ${state}`;
    elMegaPill.textContent = pill;
    if (detail) elMegaDetail.textContent = detail;
    if (state === "loading") {
      elMegaProgWrap.classList.remove("hidden");
      elMegaProgFill.style.width = `${Math.max(2, Math.min(100, pct || 0))}%`;
      elMegaProgPct.textContent = `${Math.round(pct || 0)}%`;
    } else {
      elMegaProgWrap.classList.add("hidden");
    }
  }

  function initCpuPanel() {
    elCpuDetected.textContent = `偵測到 ${hwInfo.totalCores} 核心`;
    elCpuSlider.min = "1";
    elCpuSlider.max = String(hwInfo.maxThreads);
    elCpuSlider.value = String(selectedThreads);

    if (hwInfo.sharedMemory) {
      elSabBadge.textContent = "⚡ SharedArrayBuffer 零複製";
      elSabBadge.classList.add("zero-copy");
      elSabTip.classList.add("hidden");
      elCpuSubHint.innerHTML =
        "已啟用 <strong>SharedArrayBuffer 零複製</strong>：所有核心共用同一份 73.5 MB 大表，記憶體零倍增且 L3 快取命中率最佳！";
    } else {
      elSabBadge.textContent = "一般模式（無 SAB）";
      elSabTip.classList.remove("hidden");
      elCpuSubHint.innerHTML =
        "未啟用零複製時，使用 70.5 MB 超大表將自動限制 IDA* 至最多 4 核以保護記憶體；用 <strong>啟動極速伺服器</strong> 開啟即可解放全核！";
    }

    updateCpuUi();
  }

  function updateCpuUi() {
    elCpuVal.textContent = `${selectedThreads} 執行緒`;
    elCpuSlider.value = String(selectedThreads);
    const halfVal = Math.max(1, Math.floor(hwInfo.defaultThreads / 2));
    document.querySelectorAll(".cpu-preset-btn").forEach((btn) => {
      const p = btn.dataset.preset;
      btn.classList.toggle(
        "active",
        (p === "full" && selectedThreads === hwInfo.defaultThreads) ||
        (p === "half" && selectedThreads === halfVal && halfVal !== hwInfo.defaultThreads)
      );
    });
  }

  function renderCoreGrid(coreRoles, activeK, activeI, useMega) {
    const tag = useMega ? "大表 73.5MB" : "角表 3MB";
    elCoreSummary.textContent = `運作中：${activeK + activeI} 核（Kociemba ${activeK}・IDA* ${activeI}｜${tag}）`;
    if (elCoreGrid.children.length !== coreRoles.length) {
      elCoreGrid.innerHTML = "";
      for (let i = 0; i < coreRoles.length; i++) {
        const chip = document.createElement("span");
        chip.className = "core-chip";
        elCoreGrid.appendChild(chip);
      }
    }
    let kNum = 0, iNum = 0;
    for (let idx = 0; idx < coreRoles.length; idx++) {
      const chip = elCoreGrid.children[idx];
      const role = coreRoles[idx];
      if (role === "K") {
        chip.className = "core-chip role-k";
        chip.textContent = `K${++kNum}`;
      } else if (role === "I") {
        chip.className = "core-chip role-i";
        chip.textContent = `I${++iNum}`;
      } else {
        chip.className = "core-chip";
        chip.textContent = `C${idx + 1}`;
      }
    }
  }

  function pushHistory() {
    historyUndo.push(cubeState.join(""));
    if (historyUndo.length > MAX_HISTORY) historyUndo.shift();
    historyRedo.length = 0;
    updateHistoryButtons();
  }

  function updateHistoryButtons() {
    elBtnUndo.disabled = historyUndo.length === 0;
    elBtnRedo.disabled = historyRedo.length === 0;
  }

  function undo() {
    if (historyUndo.length === 0 || isSolving) return;
    stopPlayback();
    hideResult();
    historyRedo.push(cubeState.join(""));
    cubeState = historyUndo.pop().split("");
    updateHistoryButtons();
    renderAllViews();
  }

  function redo() {
    if (historyRedo.length === 0 || isSolving) return;
    stopPlayback();
    hideResult();
    historyUndo.push(cubeState.join(""));
    cubeState = historyRedo.pop().split("");
    updateHistoryButtons();
    renderAllViews();
  }

  function buildPalettes() {
    elPalette.innerHTML = "";
    elMobilePalette.innerHTML = "";

    FACES.forEach((f, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `palette-btn ${f.key === activeColor ? "active" : ""}`;
      btn.dataset.color = f.key;
      btn.innerHTML = `
        <span class="swatch-group">
          <span class="swatch" style="background:${f.color}"></span>
          <span>${idx + 1}. ${f.short}</span>
        </span>
        <span class="count-pill" data-count="${f.key}">9/9</span>
      `;
      btn.addEventListener("click", () => selectColor(f.key));
      elPalette.appendChild(btn);

      const mBtn = document.createElement("button");
      mBtn.type = "button";
      mBtn.className = `m-swatch-btn ${f.key === activeColor ? "active" : ""}`;
      mBtn.dataset.color = f.key;
      mBtn.style.background = f.color;
      mBtn.setAttribute("aria-label", `選擇${f.short}色`);
      mBtn.innerHTML = `<span class="m-swatch-count" data-mcount="${f.key}">9</span>`;
      mBtn.addEventListener("click", () => selectColor(f.key));
      elMobilePalette.appendChild(mBtn);
    });
  }

  function selectColor(colorKey) {
    activeColor = colorKey;
    elPalette.querySelectorAll(".palette-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.color === colorKey);
    });
    elMobilePalette.querySelectorAll(".m-swatch-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.color === colorKey);
    });
  }

  function buildCubeNet() {
    elNet.innerHTML = "";
    for (const faceKey of NET_ORDER) {
      const faceMeta = FACE_MAP[faceKey];
      const block = document.createElement("div");
      block.className = "face-block";
      block.dataset.face = faceKey;

      const label = document.createElement("div");
      label.className = "face-label";
      label.textContent = faceMeta.name;
      block.appendChild(label);

      const grid = document.createElement("div");
      grid.className = "face-grid";

      for (let i = 0; i < 9; i++) {
        const globalIdx = faceMeta.offset + i;
        const isCenter = CENTER_INDICES.has(globalIdx);
        const sticker = document.createElement("div");
        sticker.className = `sticker ${isCenter ? "center" : ""}`;
        sticker.dataset.index = globalIdx;

        if (isCenter) {
          sticker.title = `${faceMeta.name}（基準中心塊不可修改）`;
          sticker.addEventListener("click", () => showToast("中心塊已依「白朝上、綠朝自己」固定"));
        } else {
          sticker.addEventListener("pointerdown", (e) => {
            if (isSolving) return;
            if (e.pointerType === "mouse") { e.preventDefault(); isMousePainting = true; }
            paintSticker(globalIdx, true);
          });
          sticker.addEventListener("pointerenter", (e) => {
            if (!isSolving && e.pointerType === "mouse" && isMousePainting) paintSticker(globalIdx, false);
          });
        }
        grid.appendChild(sticker);
      }

      block.appendChild(grid);
      elNet.appendChild(block);
    }

    window.addEventListener("pointerup", () => { isMousePainting = false; });
  }

  function buildSingleFaceUI() {
    elFaceSwitcher.innerHTML = "";
    SINGLE_ORDER.forEach((faceKey) => {
      const f = FACE_MAP[faceKey];
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = "face-pill";
      pill.dataset.face = faceKey;
      pill.innerHTML = `
        <span class="mini-dot" style="background:${f.color}"></span>
        <span>${f.key} ${f.short}</span>
      `;
      pill.addEventListener("click", () => {
        activeSingleFace = faceKey;
        renderSingleFace();
      });
      elFaceSwitcher.appendChild(pill);
    });

    elSingleGrid.innerHTML = "";
    for (let i = 0; i < 9; i++) {
      const sticker = document.createElement("div");
      sticker.className = `sticker ${i === 4 ? "center" : ""}`;
      sticker.dataset.local = i;

      if (i === 4) {
        sticker.addEventListener("click", () => showToast("中心塊固定不可修改"));
      } else {
        sticker.addEventListener("pointerdown", (e) => {
          if (isSolving) return;
          if (e.pointerType === "mouse") e.preventDefault();
          paintSticker(FACE_MAP[activeSingleFace].offset + i, true);
        });
      }
      elSingleGrid.appendChild(sticker);
    }
  }

  function renderSingleFace() {
    const faceMeta = FACE_MAP[activeSingleFace];
    const orderIdx = SINGLE_ORDER.indexOf(activeSingleFace);

    elSingleTip.textContent = faceMeta.tip;
    elSingleStatus.textContent = `${faceMeta.name} (${orderIdx + 1}/6)`;

    elFaceSwitcher.querySelectorAll(".face-pill").forEach((pill) => {
      const fk = pill.dataset.face;
      const off = FACE_MAP[fk].offset;
      const hasBlank = cubeState.slice(off, off + 9).includes("X");
      pill.classList.toggle("active", fk === activeSingleFace);
      pill.classList.toggle("incomplete", hasBlank);
    });

    const dirs = [
      ["edge-top", "top", "上鄰"],
      ["edge-bottom", "bottom", "下鄰"],
      ["edge-left", "left", ""],
      ["edge-right", "right", ""],
    ];
    for (const [id, dir, prefix] of dirs) {
      const nMeta = FACE_MAP[faceMeta.neighbors[dir]];
      const el = document.getElementById(id);
      el.style.background = nMeta.color;
      el.style.color = nMeta.textColor;
      el.textContent = prefix ? `${prefix} ${nMeta.short}` : nMeta.short;
    }

    elSingleGrid.querySelectorAll(".sticker").forEach((el) => {
      el.dataset.color = cubeState[faceMeta.offset + Number(el.dataset.local)];
    });
  }

  function buildCube3D() {
    elCube3D.innerHTML = "";
    for (const faceMeta of FACES) {
      const faceDiv = document.createElement("div");
      faceDiv.className = "face-3d";
      faceDiv.dataset.face = faceMeta.key;

      for (let i = 0; i < 9; i++) {
        const globalIdx = faceMeta.offset + i;
        const isCenter = CENTER_INDICES.has(globalIdx);
        const cell = document.createElement("div");
        cell.className = `sticker-3d ${isCenter ? "center" : ""}`;
        cell.dataset.index = globalIdx;
        faceDiv.appendChild(cell);
      }
      elCube3D.appendChild(faceDiv);
    }

    let dragging = false, moved = false;
    let startX = 0, startY = 0, lastX = 0, lastY = 0;
    let downTarget = null;

    elCube3DStage.addEventListener("pointerdown", (e) => {
      dragging = true; moved = false;
      startX = lastX = e.clientX;
      startY = lastY = e.clientY;
      downTarget = e.target;
      elCube3D.classList.remove("smooth");
      try { elCube3DStage.setPointerCapture(e.pointerId); } catch {}
    });

    elCube3DStage.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 7) moved = true;
      rotY += dx * 0.55;
      rotX = Math.max(-85, Math.min(85, rotX - dy * 0.55));
      lastX = e.clientX;
      lastY = e.clientY;
      apply3DRotation();
    });

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      if (!moved && !isSolving && downTarget && downTarget.classList.contains("sticker-3d")) {
        const idx = Number(downTarget.dataset.index);
        if (CENTER_INDICES.has(idx)) showToast("中心塊固定不可修改");
        else paintSticker(idx, true);
      }
      downTarget = null;
    };

    elCube3DStage.addEventListener("pointerup", endDrag);
    elCube3DStage.addEventListener("pointercancel", endDrag);
    apply3DRotation();
  }

  function apply3DRotation() {
    elCube3D.style.transform = `rotateX(${rotX}deg) rotateY(${rotY}deg)`;
  }

  function paintSticker(index, recordHistory) {
    if (isSolving || CENTER_INDICES.has(index)) return;
    if (cubeState[index] === activeColor) return;
    if (recordHistory) pushHistory();
    stopPlayback();
    hideResult();
    cubeState[index] = activeColor;
    renderAllViews();
  }

  function applyFaceColors(faceKey, nineColors) {
    if (isSolving) return;
    pushHistory();
    stopPlayback();
    hideResult();
    const off = FACE_MAP[faceKey].offset;
    for (let i = 0; i < 9; i++) cubeState[off + i] = i === 4 ? faceKey : nineColors[i];
    renderAllViews();
  }

  function applyAllFacesColors(faceColorMap) {
    if (isSolving) return;
    pushHistory();
    stopPlayback();
    hideResult();
    for (const faceKey of Object.keys(faceColorMap)) {
      const off = FACE_MAP[faceKey].offset;
      const colors = faceColorMap[faceKey];
      for (let i = 0; i < 9; i++) cubeState[off + i] = i === 4 ? faceKey : colors[i];
    }
    renderAllViews();
  }

  function renderAllViews() {
    const counts = { U: 0, R: 0, F: 0, D: 0, L: 0, B: 0 };
    let filled = 0;
    cubeState.forEach((c) => {
      if (counts[c] !== undefined) { counts[c]++; filled++; }
    });

    elNet.querySelectorAll(".sticker").forEach((el) => {
      el.dataset.color = cubeState[Number(el.dataset.index)];
    });
    elCube3D.querySelectorAll(".sticker-3d").forEach((el) => {
      el.dataset.color = cubeState[Number(el.dataset.index)];
    });

    renderSingleFace();
    if (cameraCtrl) cameraCtrl.syncPreview();
    if (activeView === "plan") renderPlanUI();

    for (const key of Object.keys(counts)) {
      const pill = elPalette.querySelector(`[data-count="${key}"]`);
      if (pill) {
        pill.textContent = `${counts[key]}/9`;
        pill.classList.toggle("ok", counts[key] === 9);
        pill.classList.toggle("over", counts[key] > 9);
      }
      const mPill = elMobilePalette.querySelector(`[data-mcount="${key}"]`);
      if (mPill) {
        mPill.textContent = `${counts[key]}`;
        mPill.classList.toggle("ok", counts[key] === 9);
        mPill.classList.toggle("over", counts[key] > 9);
      }
    }

    const allNine = Object.values(counts).every((v) => v === 9);
    elFillProgress.textContent = `已填 ${filled} / 54`;
    elFillProgress.className = `progress-pill ${allNine ? "ok" : "warn"}`;
  }

  function switchView(viewName) {
    if (activeView === "camera" && viewName !== "camera" && cameraCtrl) cameraCtrl.stopIfRunning();
    activeView = viewName;
    document.querySelectorAll(".view-tab").forEach((tab) => {
      const isActive = tab.dataset.view === viewName;
      tab.classList.toggle("active", isActive);
      tab.setAttribute("aria-selected", String(isActive));
    });
    document.querySelectorAll(".view-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `view-${viewName}`);
    });
  }

  function hideResult() {
    elResultPanel.classList.add("hidden");
    playbackBaseStr = null;
    solutionMoves = [];
    currentStep = 0;
  }

  function applyAlgorithmString(algStr) {
    if (isSolving) { showToast("目前正在運算中，請先停止運算再修改方塊"); return; }
    const trimmed = algStr.trim().toUpperCase().replace(/[’`]/g, "'");
    if (!trimmed) return;

    const tokens = trimmed.split(/\s+/);
    const validPattern = /^[UDLRFB](['2])?$/;
    for (const t of tokens) {
      if (!validPattern.test(t)) {
        setStatus("error", `無效的轉動代號「${t}」。請使用標準代號如：R U R' U' F2 D'`);
        return;
      }
    }

    const check = RubiksSolver.validateFaceletString(cubeState.join(""));
    if (!check.valid) {
      setStatus("error", `目前盤面不合法，無法套用公式：${check.message}`);
      return;
    }

    pushHistory();
    stopPlayback();
    hideResult();
    const cube = check.cube;
    cube.move(tokens.join(" "));
    cubeState = cube.asString().split("");
    renderAllViews();
    setStatus("info", `已套用公式：${tokens.join(" ")}`);
    showToast("已套用公式");
  }

  function generateRandomScramble() {
    if (isSolving) return;
    if (typeof Cube === "undefined") {
      setStatus("error", "演算法核心尚未載入，請檢查網路連線。");
      return;
    }
    pushHistory();
    stopPlayback();
    hideResult();

    const moves = ["U", "D", "L", "R", "F", "B"];
    const mods = ["", "'", "2"];
    const scramble = [];
    let lastAxis = -1;
    for (let i = 0; i < 20; i++) {
      let idx;
      do { idx = Math.floor(Math.random() * 6); } while (Math.floor(idx / 2) === lastAxis);
      lastAxis = Math.floor(idx / 2);
      scramble.push(moves[idx] + mods[Math.floor(Math.random() * 3)]);
    }

    const cube = new Cube();
    cube.move(scramble.join(" "));
    cubeState = cube.asString().split("");
    renderAllViews();
    elAlgInput.value = scramble.join(" ");
    setStatus("info", `已產生 20 步隨機打亂，點擊「⚡ 啟動極速多核不限時間運算」即可全力求解。`);
    showToast("已隨機打亂");
  }

  function applyCheckerboard() {
    if (isSolving || typeof Cube === "undefined") return;
    pushHistory();
    stopPlayback();
    hideResult();
    const alg = "U2 D2 L2 R2 F2 B2";
    const cube = new Cube();
    cube.move(alg);
    cubeState = cube.asString().split("");
    elAlgInput.value = alg;
    renderAllViews();
    setStatus("info", "已載入「棋盤格」狀態（雙向 BFS 瞬解 6 步數學絕對最短）。");
    showToast("已套用棋盤格");
  }

  function setSolvingControlsDisabled(disabled) {
    elBtnSolve.disabled = disabled;
    elBtnMobileSolve.disabled = disabled;
    elCpuSlider.disabled = disabled;
    elOptMega.disabled = disabled;
    elBtnClearCache.disabled = disabled;
    document.querySelectorAll(".cpu-preset-btn").forEach((b) => { b.disabled = disabled; });
  }

  async function handleSolve() {
    if (isSolving) return;
    stopPlayback();
    if (activeView === "camera" && cameraCtrl) cameraCtrl.stopIfRunning();

    const currentStr = playbackBaseStr || cubeState.join("");
    if (playbackBaseStr) {
      cubeState = playbackBaseStr.split("");
      renderAllViews();
    }

    isSolving = true;
    setSolvingControlsDisabled(true);
    elBtnStopSolve.classList.add("hidden");
    elLiveBox.classList.remove("hidden");
    elMetricUpper.textContent = "--";
    elMetricLower.textContent = "≥ 1 步";
    elMetricSpeed.textContent = "-- /秒";
    elMetricTime.textContent = "00:00";
    elLiveFill.style.width = "6%";
    elLiveText.textContent = `正在啟動 ${selectedThreads} 個 CPU 執行緒...`;
    renderCoreGrid(new Array(selectedThreads).fill("boot"), 0, 0, false);
    setStatus("info", `已啟動多核心極速運算，持續壓縮並以超大對稱剪枝表嚴格驗證數學最短解...`);

    let lastRenderedSol = "";
    const t0 = performance.now();

    try {
      const res = await RubiksSolver.solve(currentStr, {
        threads: selectedThreads,
        onProgress: (p) => {
          elMetricTime.textContent = formatDuration(p.elapsedMs || 0);
          elMetricLower.textContent = `≥ ${p.lowerBound || 1} 步`;
          elMetricSpeed.textContent = formatSpeed(p.nodesPerSec);

          if (p.coreRoles) {
            renderCoreGrid(p.coreRoles, p.activeK || 0, p.activeI || 0, p.useMega);
          }

          if (p.totalTasks > 0) {
            const pct = Math.min(99, Math.round((p.completedTasks / p.totalTasks) * 100));
            elLiveFill.style.width = `${Math.max(4, pct)}%`;
            const nodeTxt = p.totalNodes > 0 ? `｜已掃 ${formatNodes(p.totalNodes)} 節點` : "";
            elLiveText.textContent = `深度 ${p.idaDepth} 窮舉：${p.completedTasks} / ${p.totalTasks} 子樹 (${pct}%)${nodeTxt}`;
          } else {
            elLiveText.textContent = `正在分配多核子樹佇列（深度 ${p.idaDepth || 7}）...`;
          }

          if (p.moves && p.moves.length > 0) {
            elMetricUpper.textContent = `${p.moves.length} 步`;
            elBtnStopSolve.textContent = `⏹ 停止並採用目前 ${p.moves.length} 步解`;
            elBtnStopSolve.classList.remove("hidden");

            if (p.solution !== lastRenderedSol) {
              lastRenderedSol = p.solution;
              playbackBaseStr = currentStr;
              solutionMoves = p.moves;
              currentStep = 0;
              const sec = ((performance.now() - t0) / 1000).toFixed(2);
              renderSolutionUI(p.solution, p.moves, sec, false, p.initialLen, p.sourceView, true);
            }
          }
        },
      });

      const elapsed = ((performance.now() - t0) / 1000).toFixed(2);
      const { solution, moves, optimal, initialLen, sourceView, lowerBound, totalNodes, usedThreads, usedMega } = res;

      if (moves.length === 0) {
        hideResult();
        setStatus("success", "此魔術方塊已經是完全復原狀態（0 步）！");
        showToast("方塊已經復原！");
      } else {
        playbackBaseStr = currentStr;
        solutionMoves = moves;
        currentStep = 0;
        renderSolutionUI(solution, moves, elapsed, optimal, initialLen, sourceView, false);

        const megaTag = usedMega ? "73.5MB 超大表" : "3MB 全角表";
        const nodeInfo = totalNodes > 0 ? `｜${usedThreads} 核 ${megaTag} 共掃 ${formatNodes(totalNodes)} 節點` : "";
        if (optimal) {
          setStatus("success", `★ 已數學證明絕對最短：共 ${moves.length} 步（耗時 ${elapsed} 秒${nodeInfo}）！請保持白朝上、綠朝自己依序轉動。`);
          showToast(`★ 數學絕對最短：${moves.length} 步`);
        } else {
          setStatus("success", `已採用目前最短解：共 ${moves.length} 步（已證明下界 ≥ ${lowerBound || 1} 步，耗時 ${elapsed} 秒${nodeInfo}）。`);
          showToast(`已採用 ${moves.length} 步解`);
        }

        if (activeView === "camera") switchView("3d");
        if (window.innerWidth <= 960) elResultPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    } catch (err) {
      hideResult();
      setStatus("error", err.message || "運算失敗，請檢查輸入狀態。");
      if (window.innerWidth <= 960) elStatus.scrollIntoView({ behavior: "smooth", block: "center" });
    } finally {
      isSolving = false;
      setSolvingControlsDisabled(false);
      elBtnStopSolve.classList.add("hidden");
      elLiveBox.classList.add("hidden");
      elSearchingBadge.classList.add("hidden");
    }
  }

  function renderSolutionUI(solution, moves, elapsed, optimal, initialLen, sourceView, stillSearching) {
    elResultPanel.classList.remove("hidden");
    elMoveCount.textContent = `${moves.length} 步`;
    elSolveTime.textContent = `${elapsed}s`;
    elSolutionText.textContent = solution;
    elSearchingBadge.classList.toggle("hidden", !stillSearching);
    elOptimalBadge.classList.toggle("hidden", !optimal);

    const saved = initialLen && initialLen > moves.length ? initialLen - moves.length : 0;
    if (optimal && saved > 0) {
      elCompressSummary.textContent = `★ 100% 數學最短：由初始 ${initialLen} 步壓縮至 ${moves.length} 步（省下 ${saved} 步｜來源：${sourceView}）`;
      elCompressSummary.classList.remove("hidden");
    } else if (optimal) {
      elCompressSummary.textContent = `★ 已完成數學證明，不存在少於 ${moves.length} 步的解法（來源：${sourceView}）`;
      elCompressSummary.classList.remove("hidden");
    } else if (saved > 0) {
      elCompressSummary.textContent = `✨ 已由初始 ${initialLen} 步壓縮至 ${moves.length} 步（省下 ${saved} 步｜最佳視角：${sourceView}）`;
      elCompressSummary.classList.remove("hidden");
    } else if (sourceView) {
      elCompressSummary.textContent = `目前最佳求解視角：${sourceView}${stillSearching ? "｜多核大表持續驗證下界中..." : ""}`;
      elCompressSummary.classList.remove("hidden");
    } else {
      elCompressSummary.classList.add("hidden");
    }

    elMoveChips.innerHTML = "";
    moves.forEach((mv, idx) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "move-chip";
      chip.textContent = mv;
      chip.title = `跳轉至第 ${idx + 1} 步完成後`;
      chip.addEventListener("click", () => { stopPlayback(); goToStep(idx + 1); });
      elMoveChips.appendChild(chip);
    });

    goToStep(0);
  }

  function goToStep(step) {
    if (!playbackBaseStr) return;
    currentStep = Math.max(0, Math.min(step, solutionMoves.length));

    const cube = Cube.fromString(playbackBaseStr);
    if (currentStep > 0) cube.move(solutionMoves.slice(0, currentStep).join(" "));
    cubeState = cube.asString().split("");
    renderAllViews();

    const total = solutionMoves.length;
    elStepIndicator.textContent = `步驟 ${currentStep} / ${total}`;
    elProgressFill.style.width = `${total > 0 ? (currentStep / total) * 100 : 0}%`;

    elMoveChips.querySelectorAll(".move-chip").forEach((chip, idx) => {
      chip.classList.toggle("done", idx < currentStep);
      chip.classList.toggle("current", idx === currentStep);
    });

    if (currentStep >= total) {
      elStepGuideCard.classList.add("solved");
      elStepGuideMove.textContent = "✓";
      elStepGuideMove.style.borderColor = "#4ade80";
      elStepGuideTitle.textContent = "已完成全部步驟，方塊完全復原！";
      elStepGuideSub.textContent = `總計 ${total} 步，可點「⏮」重播。`;
    } else {
      elStepGuideCard.classList.remove("solved");
      const nextMove = solutionMoves[currentStep];
      const info = RubiksSolver.describeMove(nextMove);
      elStepGuideMove.textContent = nextMove;
      elStepGuideMove.style.borderColor = info.color;
      elStepGuideTitle.textContent = `第 ${currentStep + 1} 步：${info.symbol} ${info.title}`;
      elStepGuideSub.textContent = info.detail;
    }
  }

  function stopPlayback() {
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
      elBtnPlay.textContent = "▶ 播放";
    }
  }

  function togglePlayback() {
    if (!playbackBaseStr || solutionMoves.length === 0) return;
    if (playTimer) { stopPlayback(); return; }
    if (currentStep >= solutionMoves.length) goToStep(0);
    const interval = Number(elPlaySpeed.value) || 750;
    elBtnPlay.textContent = "⏸ 暫停";
    playTimer = setInterval(() => {
      if (currentStep < solutionMoves.length) goToStep(currentStep + 1);
      else stopPlayback();
    }, interval);
  }

  function bindEvents() {
    document.querySelectorAll(".view-tab").forEach((tab) => {
      tab.addEventListener("click", () => switchView(tab.dataset.view));
    });

    elOptMega.addEventListener("change", () => {
      RubiksSolver.setMegaTableEnabled(elOptMega.checked);
    });

    elBtnClearCache.addEventListener("click", async () => {
      if (isSolving) return;
      await RubiksSolver.clearTableCache();
      showToast("已清除本機 IndexedDB 快取，重新整理頁面後將重新建置");
    });

    elCpuSlider.addEventListener("input", () => {
      selectedThreads = Number(elCpuSlider.value);
      updateCpuUi();
    });
    document.querySelectorAll(".cpu-preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedThreads =
          btn.dataset.preset === "half"
            ? Math.max(1, Math.floor(hwInfo.defaultThreads / 2))
            : hwInfo.defaultThreads;
        updateCpuUi();
      });
    });

    document.getElementById("btn-face-prev").addEventListener("click", () => {
      const idx = SINGLE_ORDER.indexOf(activeSingleFace);
      activeSingleFace = SINGLE_ORDER[(idx - 1 + 6) % 6];
      renderSingleFace();
    });
    document.getElementById("btn-face-next").addEventListener("click", () => {
      const idx = SINGLE_ORDER.indexOf(activeSingleFace);
      activeSingleFace = SINGLE_ORDER[(idx + 1) % 6];
      renderSingleFace();
    });

    document.querySelectorAll("[data-angle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [x, y] = btn.dataset.angle.split(",").map(Number);
        rotX = x; rotY = y;
        elCube3D.classList.add("smooth");
        apply3DRotation();
      });
    });

    elBtnUndo.addEventListener("click", undo);
    elBtnRedo.addEventListener("click", redo);
    elBtnSolve.addEventListener("click", handleSolve);
    elBtnMobileSolve.addEventListener("click", handleSolve);

    elBtnStopSolve.addEventListener("click", () => {
      if (RubiksSolver.stopEarly()) showToast("已停止所有核心並採用目前最短解");
    });

    document.getElementById("btn-scramble").addEventListener("click", generateRandomScramble);
    document.getElementById("btn-pattern").addEventListener("click", applyCheckerboard);

    document.getElementById("btn-reset").addEventListener("click", () => {
      if (isSolving) return;
      pushHistory();
      stopPlayback();
      hideResult();
      cubeState = SOLVED_STRING.split("");
      elAlgInput.value = "";
      renderAllViews();
      setStatus("info", "已重置為完全復原狀態。");
      showToast("已重置");
    });

    document.getElementById("btn-clear").addEventListener("click", () => {
      if (isSolving) return;
      pushHistory();
      stopPlayback();
      hideResult();
      cubeState = cubeState.map((_, idx) => (CENTER_INDICES.has(idx) ? SOLVED_STRING[idx] : "X"));
      renderAllViews();
      setStatus("info", "已清空 48 個邊角格，可使用「📷 拍照」或手動填色。");
      showToast("已清空填色");
    });

    document.getElementById("btn-apply-alg").addEventListener("click", () => applyAlgorithmString(elAlgInput.value));
    elAlgInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") applyAlgorithmString(elAlgInput.value);
    });

    document.getElementById("btn-copy").addEventListener("click", async () => {
      const text = elSolutionText.textContent;
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        showToast("已複製復原轉動代號！");
      } catch {
        const ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        showToast("已複製復原轉動代號！");
      }
    });

    document.getElementById("btn-step-reset").addEventListener("click", () => { stopPlayback(); goToStep(0); });
    document.getElementById("btn-step-prev").addEventListener("click", () => { stopPlayback(); goToStep(currentStep - 1); });
    document.getElementById("btn-step-next").addEventListener("click", () => { stopPlayback(); goToStep(currentStep + 1); });
    elBtnPlay.addEventListener("click", togglePlayback);
    elPlaySpeed.addEventListener("change", () => {
      if (playTimer) { stopPlayback(); togglePlayback(); }
    });

    document.getElementById("btn-open-guide").addEventListener("click", () => elGuideModal.classList.remove("hidden"));
    document.getElementById("btn-close-guide").addEventListener("click", () => elGuideModal.classList.add("hidden"));
    elGuideModal.addEventListener("click", (e) => {
      if (e.target === elGuideModal) elGuideModal.classList.add("hidden");
    });

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { elGuideModal.classList.add("hidden"); return; }
      if (document.activeElement === elAlgInput) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault(); redo(); return;
      }
      const num = Number(e.key);
      if (num >= 1 && num <= 6) selectColor(FACES[num - 1].key);
    });
  }


  // =========================================================================
  // 🔀 變化規劃（「誰跟誰換、誰跟誰不能動」→ 算變化最短步驟）
  // =========================================================================
  let swapRules = [
    { type: "corner", a: 0, b: 1, keepTwist: false },
    { type: "corner", a: 4, b: 5, keepTwist: false },
  ];
  const lockedPieceSet = new Set();
  const lockedStickerSet = new Set();

  const elSwapList = document.getElementById("swap-list");
  const elLockCorners = document.getElementById("lock-corners");
  const elLockEdges = document.getElementById("lock-edges");
  const elPlanFeedback = document.getElementById("plan-feedback");

  function setPlanFeedback(type, msg) {
    elPlanFeedback.className = `plan-feedback ${type}`;
    elPlanFeedback.textContent = msg;
    elPlanFeedback.classList.remove("hidden");
  }

  function buildSwapOptionsHtml(type, selectedIdx) {
    const curStr = playbackBaseStr || cubeState.join("");
    if (type === "corner") {
      return RubiksConstraint.CORNER_SLOTS.map((s, idx) => {
        const liveCol = RubiksConstraint.getPieceSummary(curStr, s.id);
        return `<option value="${idx}" ${idx === selectedIdx ? "selected" : ""}>${s.name}（現：${liveCol}）</option>`;
      }).join("");
    }
    if (type === "edge") {
      return RubiksConstraint.EDGE_SLOTS.map((s, idx) => {
        const liveCol = RubiksConstraint.getPieceSummary(curStr, s.id);
        return `<option value="${idx}" ${idx === selectedIdx ? "selected" : ""}>${s.name}（現：${liveCol}）</option>`;
      }).join("");
    }
    // sticker (0..53)
    const arr = curStr.split("");
    return Array.from({ length: 54 }, (_, idx) => {
      const fKey = FACES[Math.floor(idx / 9)].key;
      const fShort = FACE_MAP[fKey].short;
      const colShort = FACE_MAP[arr[idx]] ? FACE_MAP[arr[idx]].short : "?";
      return `<option value="${idx}" ${idx === selectedIdx ? "selected" : ""}>#${idx + 1}（${fShort}面·現${colShort}）</option>`;
    }).join("");
  }

  function renderPlanUI() {
    if (!elSwapList || typeof RubiksConstraint === "undefined") return;

    elSwapList.innerHTML = "";
    swapRules.forEach((rule, idx) => {
      const row = document.createElement("div");
      row.className = "swap-row";

      const typeSel = document.createElement("select");
      typeSel.className = "swap-select";
      typeSel.innerHTML = `
        <option value="corner" ${rule.type === "corner" ? "selected" : ""}>角塊</option>
        <option value="edge" ${rule.type === "edge" ? "selected" : ""}>邊塊</option>
        <option value="sticker" ${rule.type === "sticker" ? "selected" : ""}>單格</option>
      `;

      const selA = document.createElement("select");
      selA.className = "swap-select";
      selA.innerHTML = buildSwapOptionsHtml(rule.type, rule.a);

      const arrow = document.createElement("span");
      arrow.className = "swap-arrow";
      arrow.textContent = "⇄";

      const selB = document.createElement("select");
      selB.className = "swap-select";
      selB.innerHTML = buildSwapOptionsHtml(rule.type, rule.b);

      const keepLbl = document.createElement("label");
      keepLbl.className = "swap-keep-label";
      keepLbl.innerHTML = `<input type="checkbox" ${rule.keepTwist ? "checked" : ""} /><span>正方向</span>`;

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn danger-outline small";
      delBtn.textContent = "✕";
      delBtn.title = "移除此組交換";

      typeSel.addEventListener("change", () => {
        rule.type = typeSel.value;
        rule.a = 0;
        rule.b = 1;
        renderPlanUI();
      });
      selA.addEventListener("change", () => { rule.a = Number(selA.value); });
      selB.addEventListener("change", () => { rule.b = Number(selB.value); });
      keepLbl.querySelector("input").addEventListener("change", (e) => { rule.keepTwist = e.target.checked; });
      delBtn.addEventListener("click", () => {
        swapRules.splice(idx, 1);
        renderPlanUI();
      });

      row.appendChild(typeSel);
      row.appendChild(selA);
      row.appendChild(arrow);
      row.appendChild(selB);
      if (rule.type !== "sticker") row.appendChild(keepLbl);
      row.appendChild(delBtn);
      elSwapList.appendChild(row);
    });

    // 渲染 8 角塊與 12 邊塊鎖定鈕
    const curStr = playbackBaseStr || cubeState.join("");
    elLockCorners.innerHTML = "";
    RubiksConstraint.CORNER_SLOTS.forEach((slot) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const isLocked = lockedPieceSet.has(slot.id);
      btn.className = `lock-chip ${isLocked ? "locked" : ""}`;
      btn.textContent = `${isLocked ? "🔒 " : ""}${slot.name}（${RubiksConstraint.getPieceSummary(curStr, slot.id)}）`;
      btn.addEventListener("click", () => {
        if (lockedPieceSet.has(slot.id)) lockedPieceSet.delete(slot.id);
        else lockedPieceSet.add(slot.id);
        renderPlanUI();
      });
      elLockCorners.appendChild(btn);
    });

    elLockEdges.innerHTML = "";
    RubiksConstraint.EDGE_SLOTS.forEach((slot) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const isLocked = lockedPieceSet.has(slot.id);
      btn.className = `lock-chip ${isLocked ? "locked" : ""}`;
      btn.textContent = `${isLocked ? "🔒 " : ""}${slot.name}（${RubiksConstraint.getPieceSummary(curStr, slot.id)}）`;
      btn.addEventListener("click", () => {
        if (lockedPieceSet.has(slot.id)) lockedPieceSet.delete(slot.id);
        else lockedPieceSet.add(slot.id);
        renderPlanUI();
      });
      elLockEdges.appendChild(btn);
    });
  }

  function getCurrentPlanRules() {
    return {
      swaps: swapRules.slice(),
      lockedPieces: [...lockedPieceSet],
      lockedStickers: [...lockedStickerSet],
    };
  }

  function previewPlanTarget() {
    const startStr = playbackBaseStr || cubeState.join("");
    const built = RubiksConstraint.buildTargetState(startStr, getCurrentPlanRules());
    if (!built.ok) {
      setPlanFeedback("err", built.message);
      return null;
    }
    pushHistory();
    stopPlayback();
    hideResult();
    cubeState = built.targetStr.split("");
    renderAllViews();
    const lockNote = built.forbiddenFaces.length > 0
      ? `（鎖定限制：不可轉動 ${built.forbiddenFaces.join("、")} 面）`
      : "";
    setPlanFeedback("ok", `已套用目標盤面預覽 ${lockNote}；按「計算變化最短步驟」即可求出從原盤面變到此狀態的最短步驟。`);
    showToast("已預覽目標盤面");
    return { startStr, built };
  }

  async function solvePlanChange() {
    if (isSolving) return;
    stopPlayback();
    if (activeView === "camera" && cameraCtrl) cameraCtrl.stopIfRunning();

    // 若目前已經把盤面改成目標預覽，先回到原起點
    const startStr = playbackBaseStr || cubeState.join("");
    if (playbackBaseStr) {
      cubeState = playbackBaseStr.split("");
      renderAllViews();
    }

    const built = RubiksConstraint.buildTargetState(startStr, getCurrentPlanRules());
    if (!built.ok) {
      setPlanFeedback("err", built.message);
      setStatus("error", built.message);
      return;
    }

    // 計算「從 startStr 變到 built.targetStr」的轉動序列：
    // 若 M 將 targetStr 復原為 startStr，則 M 的逆序列（或直接求解 startStr -> targetStr）即為變化步驟！
    // 更好且更直接：我們要求 moves 使得 startStr.move(moves) === targetStr。
    // 令 invTarget 是把 startStr 轉到 targetStr 的逆，或者用「以 targetStr 為起點、以 startStr 為復原基準」：
    // 事實上，對任一狀態 S，若把 S 當成「已復原態」，那麼從 startStr 變到 targetStr 所需的轉動，
    // 等價於從「以 targetStr 為基準的逆盤面」解到 startStr！
    // 更簡單且 100% 精確：在雙向/多核求解中，我們直接針對「差集盤面」求解：
    // 設 T_inv = I.move(targetStr 的解法)，事實上：
    // 若 S0 把 startStr 變回 SOLVED，S1 把 targetStr 變回 SOLVED，
    // 那麼先做 S0（startStr -> SOLVED），再做 invert(S1)（SOLVED -> targetStr），
    // 即「S0 + invert(S1)」一定能把 startStr 精準變成 targetStr！
    if (built.hasStrictFaceLock) {
      setPlanFeedback("ok", `正在限制轉動面（僅用 ${built.allowedFaces.join("、")} 面）搜尋最短變化步驟...`);
      const res = RubiksConstraint.solveRestricted(startStr, built.targetStr, built.allowedFaces);
      if (!res.ok) {
        setPlanFeedback("err", res.message);
        setStatus("error", res.message);
        return;
      }
      playbackBaseStr = startStr;
      solutionMoves = res.moves;
      currentStep = 0;
      renderSolutionUI(res.solution, res.moves, "0.05", true, res.moves.length, `受限面 (${built.allowedFaces.join(",")}) 雙向搜尋`, false);
      setPlanFeedback("ok", `找到受限最短變化步驟：共 ${res.moves.length} 步！`);
      setStatus("success", `完成！從起點變到目標狀態共 ${res.moves.length} 步。`);
      return;
    }

    setPlanFeedback("ok", "正在以多核心引擎計算從目前盤面變到目標狀態的最短步驟...");
    isSolving = true;
    setSolvingControlsDisabled(true);
    elBtnStopSolve.classList.add("hidden");
    elLiveBox.classList.remove("hidden");
    elLiveText.textContent = "正在計算起點與目標狀態的最短變化路徑...";

    const t0 = performance.now();
    try {
      // 1. 算 startStr -> SOLVED 的最短解
      const solStart = await RubiksSolver.solve(startStr, { threads: selectedThreads });
      // 2. 算 targetStr -> SOLVED 的最短解
      const solTarget = await RubiksSolver.solve(built.targetStr, { threads: selectedThreads });

      // 合併並化簡：startStr --(solStart)--> SOLVED --(invert(solTarget))--> targetStr
      const invTargetMoves = solTarget.moves.slice().reverse().map((m) =>
        m.length === 1 ? m + "'" : m[1] === "'" ? m[0] : m
      );

      // 化簡函式（呼叫共用邏輯）
      const rawCombined = solStart.moves.concat(invTargetMoves);
      const simplify = (arr) => {
        const axis = { U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 };
        const canon = { U: 0, D: 1, R: 2, L: 3, F: 4, B: 5 };
        const list = arr.filter(Boolean).map((m) => ({
          f: m[0],
          t: m.length === 1 ? 1 : m[1] === "2" ? 2 : 3,
        }));
        let changed = true;
        while (changed) {
          changed = false;
          for (let i = 0; i < list.length - 1; i++) {
            const a = list[i], b = list[i + 1];
            if (a.f !== b.f && axis[a.f] === axis[b.f] && canon[a.f] > canon[b.f]) {
              list[i] = b; list[i + 1] = a; changed = true;
            }
          }
          for (let i = 0; i < list.length - 1; i++) {
            if (list[i].f === list[i + 1].f) {
              const sum = (list[i].t + list[i + 1].t) % 4;
              if (sum === 0) list.splice(i, 2);
              else list.splice(i, 2, { f: list[i].f, t: sum });
              changed = true;
              break;
            }
          }
        }
        return list.map(({ f, t }) => f + (t === 1 ? "" : t === 2 ? "2" : "'"));
      };

      const finalMoves = simplify(rawCombined);
      const verify = Cube.fromString(startStr);
      if (finalMoves.length > 0) verify.move(finalMoves.join(" "));
      if (verify.asString() !== built.targetStr) {
        throw new Error("變化路徑驗證失敗，請重試。");
      }

      const elapsed = ((performance.now() - t0) / 1000).toFixed(2);
      playbackBaseStr = startStr;
      solutionMoves = finalMoves;
      currentStep = 0;
      renderSolutionUI(
        finalMoves.join(" "),
        finalMoves,
        elapsed,
        false,
        rawCombined.length,
        "起點→目標 雙向化簡",
        false
      );
      setPlanFeedback("ok", `計算完成！從原盤面變到目標狀態共 ${finalMoves.length} 步（化簡前 ${rawCombined.length} 步）。可在下方逐步播放預覽！`);
      setStatus("success", `完成！變化最短步驟共 ${finalMoves.length} 步（耗時 ${elapsed} 秒）。`);
      showToast(`變化步驟：${finalMoves.length} 步`);
    } catch (err) {
      setPlanFeedback("err", err.message || "計算失敗");
      setStatus("error", err.message || "計算失敗");
    } finally {
      isSolving = false;
      setSolvingControlsDisabled(false);
      elBtnStopSolve.classList.add("hidden");
      elLiveBox.classList.add("hidden");
      elSearchingBadge.classList.add("hidden");
    }
  }

  renderPlanUI();

  // 初始化所有模組
  initCpuPanel();
  buildPalettes();
  buildCubeNet();
  buildSingleFaceUI();
  buildCube3D();

  cameraCtrl = RubiksCamera.createController({
    faceMap: FACE_MAP,
    faceOrder: SINGLE_ORDER,
    getCubeFace: (fk) => {
      const off = FACE_MAP[fk].offset;
      return cubeState.slice(off, off + 9);
    },
    onApplyFace: applyFaceColors,
    onApplyAllFaces: applyAllFacesColors,
    onPaintCell: (globalIdx) => paintSticker(globalIdx, true),
    showToast,
  });

  switchView(activeView);
  renderAllViews();
  updateHistoryButtons();
  bindEvents();

  RubiksSolver.initWorker(
    (state, msg) => setStatus(state === "ready" ? "success" : state === "error" ? "error" : "info", msg),
    updateMegaCard
  );
})();
