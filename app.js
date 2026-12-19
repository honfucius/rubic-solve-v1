/**
 * app.js
 * 主介面控制器：2D 展開圖、逐面放大、3D 互動、拍照掃描、CFOP 四階段分段最短解、16 對稱超大表與多核心監控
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
  let activeStage = "full"; // 'full' | 'cross' | 'f2l' | 'oll' | 'pll'
  let cfopBaseFace = "U";   // 'U' (白底 CFOP) | 'D' (黃底 CFOP)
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
  let playbackStage = "full";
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
  const elCfopStatusPills = document.getElementById("cfop-status-pills");
  const elCfopBaseRow = document.getElementById("cfop-base-row");
  const elCfopStageHint = document.getElementById("cfop-stage-hint");
  const elCfopNextBar = document.getElementById("cfop-next-bar");
  const elBtnApplyNext = document.getElementById("btn-apply-next-stage");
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

  /** 更新 CFOP 選擇器提示、按鈕文字與即時階段進度燈 */
  function updateCfopUi() {
    document.querySelectorAll(".cfop-mode-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.stage === activeStage);
    });
    document.querySelectorAll(".cfop-base-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.base === cfopBaseFace);
    });

    const isCfop = activeStage !== "full";
    elCfopBaseRow.classList.toggle("hidden", !isCfop);

    const crossFaceLabel = cfopBaseFace === "D" ? "黃面 (D)" : "白面 (U)";
    const llFaceLabel = cfopBaseFace === "D" ? "白面 (U)" : "黃面 (D)";
    const hints = {
      full:  "計算整顆魔術方塊完全復原的最短轉動代號（白朝上 U、綠朝自己 F）。",
      cross: `【C — Cross】毫秒計算「${crossFaceLabel} 十字」的 100% 數學絕對最短解（≤ 8 步）。`,
      f2l:   `【F — F2L】以多核心精確求解「${crossFaceLabel}＋中層前兩層」的最短轉動代號。`,
      oll:   `【O — OLL】計算完成 F2L 並將「${llFaceLabel} 整面翻成同色」的最短轉動代號。`,
      pll:   `【P — PLL】計算將「${llFaceLabel} 頂層歸位至完全復原」的數學最短轉動代號。`,
    };
    elCfopStageHint.textContent = hints[activeStage];

    const btnLabels = {
      full:  "⚡ 啟動極速多核運算（完整復原）",
      cross: "✚ 計算 C — Cross 十字最短解",
      f2l:   "🧱 計算 F — F2L 前兩層最短解",
      oll:   "☀️ 計算 O — OLL 頂層翻色最短解",
      pll:   "🏁 計算 P — PLL 頂層歸位最短解",
    };
    elBtnSolve.textContent = btnLabels[activeStage];
    elBtnMobileSolve.textContent = activeStage === "full" ? "運算" : `解 ${RubiksCFOP.STAGE_META[activeStage].short}`;

    renderCfopStatusPills();
  }

  function renderCfopStatusPills() {
    const st = RubiksCFOP.getStageStatus(cubeState.join(""), cfopBaseFace);
    const map = { cross: st.cross, f2l: st.f2l, oll: st.oll, pll: st.pll };
    const letters = { cross: "C", f2l: "F", oll: "O", pll: "P" };
    elCfopStatusPills.querySelectorAll(".cfop-st-pill").forEach((pill) => {
      const k = pill.dataset.st;
      const done = Boolean(map[k]);
      pill.classList.toggle("done", done);
      pill.textContent = done ? `${letters[k]}✓` : letters[k];
      pill.title = done ? `${RubiksCFOP.STAGE_META[k].name} 已完成` : `${RubiksCFOP.STAGE_META[k].name} 尚未完成`;
    });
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
        "已啟用 <strong>SharedArrayBuffer 零複製</strong>：所有核心共用同一份超大表與 CFOP 表，記憶體零倍增且快取命中率最佳！";
    } else {
      elSabBadge.textContent = "一般模式（無 SAB）";
      elSabTip.classList.remove("hidden");
      elCpuSubHint.innerHTML =
        "未啟用零複製時，使用 70.5 MB 大表將自動限制 IDA* 至最多 4 核以保護記憶體；部署到 Netlify 或用 <strong>啟動極速伺服器</strong> 即可解放全核！";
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
    const tag = activeStage === "f2l" ? "CFOP F2L表" : (useMega ? "大表 73.5MB" : "角表 3MB");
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
      if (role === "K") { chip.className = "core-chip role-k"; chip.textContent = `K${++kNum}`; }
      else if (role === "I") { chip.className = "core-chip role-i"; chip.textContent = `I${++iNum}`; }
      else { chip.className = "core-chip"; chip.textContent = `C${idx + 1}`; }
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
      pill.addEventListener("click", () => { activeSingleFace = faceKey; renderSingleFace(); });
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
      startX = lastX = e.clientX; startY = lastY = e.clientY;
      downTarget = e.target;
      elCube3D.classList.remove("smooth");
      try { elCube3DStage.setPointerCapture(e.pointerId); } catch {}
    });

    elCube3DStage.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 7) moved = true;
      rotY += dx * 0.55;
      rotX = Math.max(-85, Math.min(85, rotX - dy * 0.55));
      lastX = e.clientX; lastY = e.clientY;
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
    renderCfopStatusPills();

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
    elCfopNextBar.classList.add("hidden");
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
    if (typeof Cube === "undefined") { setStatus("error", "演算法核心尚未載入，請檢查網路連線。"); return; }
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
    setStatus("info", "已產生 20 步隨機打亂，可選擇「全解」或任一 CFOP 階段計算最短解。");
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
    setStatus("info", "已載入「棋盤格」狀態（全解 6 步數學絕對最短）。");
    showToast("已套用棋盤格");
  }

  function setSolvingControlsDisabled(disabled) {
    elBtnSolve.disabled = disabled;
    elBtnMobileSolve.disabled = disabled;
    elCpuSlider.disabled = disabled;
    elOptMega.disabled = disabled;
    elBtnClearCache.disabled = disabled;
    document.querySelectorAll(".cpu-preset-btn, .cfop-mode-btn, .cfop-base-btn").forEach((b) => {
      b.disabled = disabled;
    });
  }

  /** 觸發全解或 CFOP 分段最短步數運算 */
  async function handleSolve() {
    if (isSolving) return;
    stopPlayback();
    if (activeView === "camera" && cameraCtrl) cameraCtrl.stopIfRunning();

    const currentStr = playbackBaseStr || cubeState.join("");
    if (playbackBaseStr) {
      cubeState = playbackBaseStr.split("");
      renderAllViews();
    }

    const stage = activeStage;
    const stageMeta = RubiksCFOP.STAGE_META[stage];

    isSolving = true;
    setSolvingControlsDisabled(true);
    elBtnStopSolve.classList.add("hidden");
    elLiveBox.classList.remove("hidden");
    elMetricUpper.textContent = "--";
    elMetricLower.textContent = "≥ 1 步";
    elMetricSpeed.textContent = "-- /秒";
    elMetricTime.textContent = "00:00";
    elLiveFill.style.width = "6%";
    elLiveText.textContent = `正在啟動「${stageMeta.name}」多核心最短解運算...`;
    renderCoreGrid(new Array(selectedThreads).fill("boot"), 0, 0, false);
    setStatus("info", `正在計算「${stageMeta.name}」的最短轉動代號...`);

    let lastRenderedSol = "";
    const t0 = performance.now();

    const onProgress = (p) => {
      elMetricTime.textContent = formatDuration(p.elapsedMs || 0);
      elMetricLower.textContent = `≥ ${p.lowerBound || 1} 步`;
      elMetricSpeed.textContent = formatSpeed(p.nodesPerSec);

      if (p.coreRoles) renderCoreGrid(p.coreRoles, p.activeK || 0, p.activeI || 0, p.useMega);

      if (p.totalTasks > 0) {
        const pct = Math.min(99, Math.round((p.completedTasks / p.totalTasks) * 100));
        elLiveFill.style.width = `${Math.max(4, pct)}%`;
        const nodeTxt = p.totalNodes > 0 ? `｜已掃 ${formatNodes(p.totalNodes)} 節點` : "";
        elLiveText.textContent = `${stageMeta.short} 深度 ${p.idaDepth} 窮舉：${p.completedTasks} / ${p.totalTasks} 子樹 (${pct}%)${nodeTxt}`;
      } else {
        elLiveText.textContent = `正在分配 ${stageMeta.name} 多核子樹佇列（深度 ${p.idaDepth || 1}）...`;
      }

      if (p.moves && p.moves.length > 0) {
        elMetricUpper.textContent = `${p.moves.length} 步`;
        elBtnStopSolve.textContent = `⏹ 停止並採用目前 ${p.moves.length} 步解`;
        elBtnStopSolve.classList.remove("hidden");

        if (p.solution !== lastRenderedSol) {
          lastRenderedSol = p.solution;
          playbackBaseStr = currentStr;
          playbackStage = stage;
          solutionMoves = p.moves;
          currentStep = 0;
          const sec = ((performance.now() - t0) / 1000).toFixed(2);
          renderSolutionUI(p.solution, p.moves, sec, false, p.initialLen, p.sourceView, true, stage, "");
        }
      }
    };

    try {
      const res =
        stage === "full"
          ? await RubiksSolver.solve(currentStr, { threads: selectedThreads, onProgress })
          : await RubiksCFOP.solveStage(currentStr, stage, {
              baseFace: cfopBaseFace,
              threads: selectedThreads,
              onProgress,
            });

      const elapsed = ((performance.now() - t0) / 1000).toFixed(2);
      const { solution, moves, optimal, initialLen, sourceView, lowerBound, totalNodes, usedThreads, usedMega, note } = res;

      if (moves.length === 0) {
        hideResult();
        setStatus("success", `「${stageMeta.name}」目前已經完成（0 步）！`);
        showToast(`${stageMeta.name} 已完成！`);
      } else {
        playbackBaseStr = currentStr;
        playbackStage = stage;
        solutionMoves = moves;
        currentStep = 0;
        renderSolutionUI(solution, moves, elapsed, optimal, initialLen, sourceView, false, stage, note || "");

        const megaTag = stage === "f2l" ? "CFOP F2L表" : (usedMega ? "73.5MB 超大表" : "");
        const nodeInfo = totalNodes > 0 ? `｜${usedThreads} 核${megaTag ? " " + megaTag : ""}共掃 ${formatNodes(totalNodes)} 節點` : "";
        if (optimal) {
          setStatus("success", `★ 「${stageMeta.name}」數學絕對最短：共 ${moves.length} 步（耗時 ${elapsed} 秒${nodeInfo}）！請保持白朝上、綠朝自己依序轉動。`);
          showToast(`★ ${stageMeta.short} 數學絕對最短：${moves.length} 步`);
        } else {
          setStatus("success", `已採用「${stageMeta.name}」目前最短解：共 ${moves.length} 步（已證明下界 ≥ ${lowerBound || 1} 步，耗時 ${elapsed} 秒${nodeInfo}）。`);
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

  function renderSolutionUI(solution, moves, elapsed, optimal, initialLen, sourceView, stillSearching, stage, note) {
    const meta = RubiksCFOP.STAGE_META[stage] || RubiksCFOP.STAGE_META.full;
    elResultPanel.classList.remove("hidden");
    elResultPanel.querySelector("h2").textContent =
      stage === "full" ? "最短復原結果" : `${meta.name} 最短解`;
    elMoveCount.textContent = `${moves.length} 步`;
    elSolveTime.textContent = `${elapsed}s`;
    elSolutionText.textContent = solution;
    elSearchingBadge.classList.toggle("hidden", !stillSearching);
    elOptimalBadge.classList.toggle("hidden", !optimal);

    const saved = initialLen && initialLen > moves.length ? initialLen - moves.length : 0;
    const parts = [];
    if (optimal && saved > 0) {
      parts.push(`★ 100% 數學最短：由初始 ${initialLen} 步壓縮至 ${moves.length} 步（省下 ${saved} 步｜${sourceView}）`);
    } else if (optimal) {
      parts.push(`★ 100% 數學最短（不存在少於 ${moves.length} 步的解法｜${sourceView}）`);
    } else if (saved > 0) {
      parts.push(`✨ 已由初始 ${initialLen} 步壓縮至 ${moves.length} 步（省下 ${saved} 步｜${sourceView}）`);
    } else if (sourceView) {
      parts.push(`求解來源：${sourceView}${stillSearching ? "｜持續壓縮與驗證下界中..." : ""}`);
    }
    if (note) parts.push(note);

    if (parts.length > 0) {
      elCompressSummary.textContent = parts.join(" ｜ ");
      elCompressSummary.classList.remove("hidden");
    } else {
      elCompressSummary.classList.add("hidden");
    }

    // 若為 CFOP 前三階段（C / F / O）且運算已結束，顯示「➡ 套用並繼續解下一階段」快捷鍵
    if (!stillSearching && meta.next) {
      const nextMeta = RubiksCFOP.STAGE_META[meta.next];
      elBtnApplyNext.textContent = `➡ 套用此解法並繼續解「${nextMeta.name}」`;
      elBtnApplyNext.dataset.nextStage = meta.next;
      elCfopNextBar.classList.remove("hidden");
    } else {
      elCfopNextBar.classList.add("hidden");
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
      const meta = RubiksCFOP.STAGE_META[playbackStage] || RubiksCFOP.STAGE_META.full;
      elStepGuideCard.classList.add("solved");
      elStepGuideMove.textContent = "✓";
      elStepGuideMove.style.borderColor = "#4ade80";
      elStepGuideTitle.textContent =
        playbackStage === "full" || playbackStage === "pll"
          ? "已完成全部步驟，方塊完全復原！"
          : `已完成「${meta.name}」階段！`;
      elStepGuideSub.textContent =
        meta.next
          ? `總計 ${total} 步，可點下方按鈕直接進入下一階段或按「⏮」重播。`
          : `總計 ${total} 步，可點「⏮」重播。`;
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

    // CFOP 模式切換與底面切換
    document.querySelectorAll(".cfop-mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (isSolving) return;
        activeStage = btn.dataset.stage;
        updateCfopUi();
      });
    });

    document.querySelectorAll(".cfop-base-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (isSolving) return;
        cfopBaseFace = btn.dataset.base;
        updateCfopUi();
      });
    });

    // 一鍵套用當前階段解法並直接切往下一階段
    elBtnApplyNext.addEventListener("click", () => {
      if (isSolving || !playbackBaseStr || solutionMoves.length === 0) return;
      const nextStage = elBtnApplyNext.dataset.nextStage;
      pushHistory();
      stopPlayback();
      const cube = Cube.fromString(playbackBaseStr);
      cube.move(solutionMoves.join(" "));
      cubeState = cube.asString().split("");
      hideResult();
      if (nextStage && RubiksCFOP.STAGE_META[nextStage]) {
        activeStage = nextStage;
      }
      renderAllViews();
      updateCfopUi();
      showToast(`已套用解法並切換至「${RubiksCFOP.STAGE_META[activeStage].name}」`);
      handleSolve();
    });

    elOptMega.addEventListener("change", () => {
      RubiksSolver.setMegaTableEnabled(elOptMega.checked);
    });

    elBtnClearCache.addEventListener("click", async () => {
      if (isSolving) return;
      await Promise.all([RubiksSolver.clearTableCache(), RubiksCFOP.clearCache()]);
      showToast("已清除所有本機 IndexedDB 剪枝表快取，重新整理後將重建");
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
      const stopped = activeStage === "full" ? RubiksSolver.stopEarly() : RubiksCFOP.stopEarly();
      if (stopped) showToast("已停止所有核心並採用目前最短解");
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
  updateCfopUi();
  renderAllViews();
  updateHistoryButtons();
  bindEvents();

  // 預熱主引擎與 CFOP 剪枝表
  RubiksSolver.initWorker(
    (state, msg) => setStatus(state === "ready" ? "success" : state === "error" ? "error" : "info", msg),
    updateMegaCard
  );
  RubiksCFOP.init().catch(() => {});
})();
