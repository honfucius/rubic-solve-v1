/**
 * app.js
 * 主介面控制器：2D 展開圖、逐面放大、3D 互動、拍照掃描、🔀 自訂換塊最短公式、16 對稱超大剪枝表與多核心算力監控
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
  const RULE_COLORS = ["#0284c7", "#9333ea", "#db2777", "#059669", "#d97706", "#4f46e5", "#0d9488", "#e11d48"];

  const hwInfo = RubiksSolver.getHardwareInfo();

  // 狀態變數
  let cubeState = SOLVED_STRING.split("");
  let activeColor = "U";
  let activeView = window.innerWidth < 560 ? "single" : "net";
  let activeSingleFace = "F";
  let selectedThreads = hwInfo.defaultThreads;
  let isMousePainting = false;
  let isSolving = false;
  let solveKind = null; // 'full' | 'custom'
  let cameraCtrl = null;

  // 自訂換塊／鎖定狀態
  let customTool = "swap"; // 'swap' | 'move' | 'lock' | 'erase'
  let customPendingSrc = null;
  let customRules = []; // [{ id, type:'swap'|'move', a, b, color }]
  let customLocks = new Set();
  let customRuleSeq = 1;

  // Undo / Redo 歷史
  const historyUndo = [];
  const historyRedo = [];
  const MAX_HISTORY = 80;

  // 3D 旋轉角度
  let rotX = -26;
  let rotY = -34;

  // 播放模擬狀態
  let playbackBaseStr = null;
  let playbackMode = "solve"; // 'solve' | 'transform'
  let solutionMoves = [];
  let currentStep = 0;
  let playTimer = null;
  let toastTimer = null;

  // DOM 參考
  const elNet = document.getElementById("cube-net");
  const elCustomNet = document.getElementById("custom-net");
  const elCustomToolHint = document.getElementById("custom-tool-hint");
  const elCustomSummaryPill = document.getElementById("custom-summary-pill");
  const elCustomRulesList = document.getElementById("custom-rules-list");
  const elCustomSrcFace = document.getElementById("custom-src-face");
  const elCustomSrcSlot = document.getElementById("custom-src-slot");
  const elCustomRelType = document.getElementById("custom-rel-type");
  const elCustomDstFace = document.getElementById("custom-dst-face");
  const elCustomDstSlot = document.getElementById("custom-dst-slot");
  const elOptCustomColor = document.getElementById("opt-custom-color-only");
  const elBtnCustomSolve = document.getElementById("btn-custom-solve");
  const elBtnCustomStop = document.getElementById("btn-custom-stop");
  const elBtnCustomClear = document.getElementById("btn-custom-clear");
  const elNormalQuickTools = document.getElementById("normal-quick-tools");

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
  const elResultTitle = document.getElementById("result-title");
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
        "已啟用 <strong>SharedArrayBuffer 零複製</strong>：全核心同時加速「整顆復原」與「🔀 自訂換塊」運算！";
    } else {
      elSabBadge.textContent = "一般模式（無 SAB）";
      elSabTip.classList.remove("hidden");
      elCpuSubHint.innerHTML =
        "全核心同時加速「整顆復原」與「🔀 自訂換塊」；用伺服器或 Netlify 開啟即可啟用零複製！";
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

  function renderCoreGrid(coreRoles, activeK, activeI, tagText) {
    elCoreSummary.textContent = `運作中：${activeK + activeI} 核（Kociemba ${activeK}・IDA* ${activeI}｜${tagText}）`;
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

  // =========================================================================
  // 🔀 自訂換塊／鎖定不動（視圖 5）介面邏輯
  // =========================================================================
  function buildCustomNet() {
    elCustomNet.innerHTML = "";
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
        const slot8 = CustomTransformSolver.LOCAL_TO_SLOT8[i];
        const cell = document.createElement("div");
        cell.className = `c-sticker ${i === 4 ? "center" : "state-free"}`;
        cell.dataset.index = globalIdx;
        cell.dataset.base = faceKey;

        if (i === 4) {
          cell.innerHTML = `<span>${faceKey}</span>`;
          cell.title = `${faceMeta.name} 中心塊（固定方位）`;
        } else {
          cell.innerHTML = `<span class="slot-num">${slot8}</span>`;
          cell.title = CustomTransformSolver.formatStickerName(globalIdx);
          cell.addEventListener("click", () => onCustomCellClick(globalIdx));
        }
        grid.appendChild(cell);
      }

      block.appendChild(grid);
      elCustomNet.appendChild(block);
    }
  }

  function setCustomTool(tool) {
    customTool = tool;
    customPendingSrc = null;
    document.querySelectorAll(".ctool-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.ctool === tool);
    });
    const hints = {
      swap: "點選第 1 格後，再點第 2 格建立互換（角塊 1/3/6/8 配角塊，邊塊 2/4/5/7 配邊塊）。",
      move: "點選「來源格」再點「目標格」（適合三邊輪換 A→B→C→A 或原地旋轉角塊）。",
      lock: "點擊任一格切換「🔒 鎖定不動」；或直接用下方整面快鎖按鈕。",
      erase: "點擊任一格移除其鎖定或相關交換規則，恢復成「自由（動也沒差）」。",
    };
    elCustomToolHint.textContent = hints[tool];
    renderCustomUI();
  }

  function addCustomRule(type, a, b) {
    if (a === b) {
      if (type === "move") {
        customLocks.add(a);
        showToast(`已將 ${CustomTransformSolver.formatStickerName(a)} 設為鎖定不動`);
        renderCustomUI();
      } else {
        showToast("請選擇兩個不同的格子來互換");
      }
      return false;
    }

    const ia = CustomTransformSolver.getStickerInfo(a);
    const ib = CustomTransformSolver.getStickerInfo(b);
    if (!ia || !ib || ia.type === "M" || ib.type === "M") return false;
    if (ia.type !== ib.type) {
      showToast("角塊（1・3・6・8）只能與角塊配對，邊塊（2・4・5・7）只能與邊塊配對！");
      return false;
    }

    // 避免重複完全相同的規則
    const dup = customRules.some((r) =>
      r.type === type && ((r.a === a && r.b === b) || (type === "swap" && r.a === b && r.b === a))
    );
    if (dup) {
      showToast("這組規則已經存在！");
      return false;
    }

    // 若這兩格原本被設為鎖定，自動解除該格的鎖定減少誤操作衝突
    customLocks.delete(a);
    customLocks.delete(b);

    const id = customRuleSeq++;
    const color = RULE_COLORS[(id - 1) % RULE_COLORS.length];
    customRules.push({ id, type, a, b, color });
    renderCustomUI();
    return true;
  }

  function onCustomCellClick(globalIdx) {
    if (isSolving) return;

    if (customTool === "lock") {
      if (customLocks.has(globalIdx)) {
        customLocks.delete(globalIdx);
      } else {
        // 移除涉及該格的規則再鎖定
        customRules = customRules.filter((r) => r.a !== globalIdx && r.b !== globalIdx);
        customLocks.add(globalIdx);
      }
      renderCustomUI();
      return;
    }

    if (customTool === "erase") {
      customLocks.delete(globalIdx);
      customRules = customRules.filter((r) => r.a !== globalIdx && r.b !== globalIdx);
      customPendingSrc = null;
      renderCustomUI();
      return;
    }

    // swap 或 move 兩步驟點選
    if (customPendingSrc === null) {
      customPendingSrc = globalIdx;
      const nm = CustomTransformSolver.formatStickerName(globalIdx);
      const kind = CustomTransformSolver.getStickerInfo(globalIdx).type === "C" ? "角塊" : "邊塊";
      elCustomToolHint.textContent =
        customTool === "swap"
          ? `已選起點 ${nm}（${kind}），請點選要跟它互換的另一個${kind}（再點一次可取消）`
          : `已選來源 ${nm}（${kind}），請點選它要移動到的目標${kind}（再點一次可取消）`;
      renderCustomUI();
    } else if (customPendingSrc === globalIdx) {
      customPendingSrc = null;
      setCustomTool(customTool);
    } else {
      const src = customPendingSrc;
      customPendingSrc = null;
      addCustomRule(customTool, src, globalIdx);
      setCustomTool(customTool);
    }
  }

  function toggleFaceLock(faceKey) {
    if (isSolving) return;
    const off = FACE_MAP[faceKey].offset;
    const indices = [0, 1, 2, 3, 5, 6, 7, 8].map((l) => off + l);
    const mappedSet = new Set();
    for (const r of customRules) { mappedSet.add(r.a); mappedSet.add(r.b); }

    // 計算該面「未參與交換」的格子是否都已鎖定
    const lockable = indices.filter((idx) => !mappedSet.has(idx));
    const allLocked = lockable.length > 0 && lockable.every((idx) => customLocks.has(idx));

    if (allLocked) {
      for (const idx of indices) customLocks.delete(idx);
      showToast(`已解鎖 ${faceKey} 面（恢復自由）`);
    } else {
      for (const idx of lockable) customLocks.add(idx);
      showToast(`已鎖定 ${faceKey} 面其餘 ${lockable.length} 格不動`);
    }
    renderCustomUI();
  }

  function applyCustomPreset(presetKey) {
    if (isSolving) return;
    customRules = [];
    customLocks.clear();
    customPendingSrc = null;
    customRuleSeq = 1;
    elOptCustomColor.checked = false;

    const g = (f, s8) => CustomTransformSolver.faceSlot8ToGlobal(f, s8);
    if (presetKey === "u_corner_swap") {
      addCustomRule("swap", g("U", 1), g("U", 3));
      [2, 4, 5, 6, 7, 8].forEach((s) => customLocks.add(g("U", s)));
      showToast("已載入：U面 1↔3 兩角互換，U面其餘 6 格不動（理論最短 7 步）");
    } else if (presetKey === "u_edge_swap") {
      addCustomRule("swap", g("U", 2), g("U", 5));
      [1, 3, 4, 6, 7, 8].forEach((s) => customLocks.add(g("U", s)));
      showToast("已載入：U面 2↔5 兩邊互換，U面其餘 6 格不動（理論最短 9 步）");
    } else if (presetKey === "flip_uf") {
      addCustomRule("swap", g("U", 7), g("F", 2));
      [1, 2, 3, 4, 5, 6, 8].forEach((s) => customLocks.add(g("U", s)));
      showToast("已載入：翻轉前上邊 U7↔F2，U面其餘 7 格不動（理論最短 8 步）");
    } else if (presetKey === "u_3cycle") {
      addCustomRule("move", g("U", 2), g("U", 5));
      addCustomRule("move", g("U", 5), g("U", 7));
      addCustomRule("move", g("U", 7), g("U", 2));
      [1, 3, 4, 6, 8].forEach((s) => customLocks.add(g("U", s)));
      showToast("已載入：U面三邊順時針輪換 2→5→7→2（四角與 U4 不動）");
    }
    renderCustomUI();
  }

  function renderCustomUI() {
    // 建立每個格子的標籤對應
    const cellBadge = new Map(); // globalIdx -> { text, color }
    customRules.forEach((r, idx) => {
      const n = idx + 1;
      if (r.type === "swap") {
        cellBadge.set(r.a, { text: `換${n}`, color: r.color });
        cellBadge.set(r.b, { text: `換${n}`, color: r.color });
      } else {
        // 若同時是前一條的終點也是下一條的起點（如三邊輪換），顯示簡潔標記
        const prevA = cellBadge.get(r.a);
        cellBadge.set(r.a, { text: prevA ? `輪${n}` : `${n}出`, color: r.color });
        const prevB = cellBadge.get(r.b);
        cellBadge.set(r.b, { text: prevB ? `輪` : `${n}進`, color: r.color });
      }
    });

    const pendingType = customPendingSrc !== null ? CustomTransformSolver.getStickerInfo(customPendingSrc).type : null;

    // 1. 更新 6 面展開圖格子外觀
    elCustomNet.querySelectorAll(".c-sticker:not(.center)").forEach((el) => {
      const idx = Number(el.dataset.index);
      const local = idx % 9;
      const slot8 = CustomTransformSolver.LOCAL_TO_SLOT8[local];
      const mapped = cellBadge.get(idx);
      const locked = customLocks.has(idx);

      el.classList.remove("state-free", "state-locked", "state-mapped", "is-pending", "is-valid-target", "is-invalid-target");
      el.innerHTML = `<span class="slot-num">${slot8}</span>`;

      if (mapped) {
        el.classList.add("state-mapped");
        el.innerHTML += `<span class="c-badge rule-badge" style="background:${mapped.color}dd">${mapped.text}</span>`;
      } else if (locked) {
        el.classList.add("state-locked");
        el.innerHTML += `<span class="c-badge lock-badge">🔒</span>`;
      } else {
        el.classList.add("state-free");
      }

      if (customPendingSrc !== null) {
        if (idx === customPendingSrc) {
          el.classList.add("is-pending");
        } else {
          const t = CustomTransformSolver.getStickerInfo(idx).type;
          if (t === pendingType) el.classList.add("is-valid-target");
          else el.classList.add("is-invalid-target");
        }
      }
    });

    // 2. 更新整面快鎖按鈕狀態
    const mappedSet = new Set();
    for (const r of customRules) { mappedSet.add(r.a); mappedSet.add(r.b); }
    document.querySelectorAll(".face-lock-btn").forEach((btn) => {
      const fk = btn.dataset.lockFace;
      const off = FACE_MAP[fk].offset;
      const lockable = [0, 1, 2, 3, 5, 6, 7, 8].map((l) => off + l).filter((idx) => !mappedSet.has(idx));
      const allLocked = lockable.length > 0 && lockable.every((idx) => customLocks.has(idx));
      btn.classList.toggle("all-locked", allLocked);
    });

    // 3. 更新規則清單與統計
    const constrainedCount = new Set([...mappedSet, ...customLocks]).size;
    const freeCount = 48 - constrainedCount;
    elCustomSummaryPill.textContent = `規則 ${customRules.length}｜鎖定 ${customLocks.size}｜自由 ${freeCount}`;

    elCustomRulesList.innerHTML = "";
    if (customRules.length === 0 && customLocks.size === 0) {
      elCustomRulesList.innerHTML = `<span class="empty-rules-hint">尚未設定任何交換或不動條件（可點上方格子或試用下方範例）。</span>`;
    } else {
      customRules.forEach((r, idx) => {
        const chip = document.createElement("span");
        chip.className = "rule-chip";
        chip.style.background = r.color;
        const sym = r.type === "swap" ? "↔" : "→";
        const labelA = CustomTransformSolver.formatStickerName(r.a);
        const labelB = CustomTransformSolver.formatStickerName(r.b);
        chip.innerHTML = `<span>#${idx + 1} ${labelA} ${sym} ${labelB}</span><button type="button" aria-label="刪除此規則">✕</button>`;
        chip.querySelector("button").addEventListener("click", () => {
          customRules = customRules.filter((item) => item.id !== r.id);
          renderCustomUI();
        });
        elCustomRulesList.appendChild(chip);
      });

      if (customLocks.size > 0) {
        const lockChip = document.createElement("span");
        lockChip.className = "rule-chip";
        lockChip.style.background = "#475569";
        const names = Array.from(customLocks)
          .sort((a, b) => a - b)
          .map((idx) => CustomTransformSolver.formatStickerName(idx, true));
        const preview = names.length > 8 ? `${names.slice(0, 8).join("、")} 等 ${names.length} 格` : names.join("、");
        lockChip.innerHTML = `<span>🔒 不動：${preview}</span><button type="button" aria-label="清除所有鎖定">✕</button>`;
        lockChip.querySelector("button").addEventListener("click", () => {
          customLocks.clear();
          renderCustomUI();
        });
        elCustomRulesList.appendChild(lockChip);
      }
    }
  }

  /** 觸發自訂換塊多核心最短步驟求解 */
  async function handleCustomSolve() {
    if (isSolving) return;
    stopPlayback();

    const colorOnly = elOptCustomColor.checked;
    const preCheck = CustomTransformSolver.compileConstraints(customRules, customLocks, colorOnly);
    if (!preCheck.valid) {
      setStatus("error", preCheck.message);
      showToast(preCheck.message);
      if (window.innerWidth <= 960) elStatus.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    isSolving = true;
    solveKind = "custom";
    setSolvingControlsDisabled(true);
    elBtnCustomStop.classList.remove("hidden");
    elBtnStopSolve.textContent = "⏹ 停止換塊搜尋";
    elBtnStopSolve.classList.remove("hidden");

    elLiveBox.classList.remove("hidden");
    elMetricUpper.textContent = "搜尋中";
    elMetricLower.textContent = "≥ 1 步";
    elMetricSpeed.textContent = "-- /秒";
    elMetricTime.textContent = "00:00";
    elLiveFill.style.width = "8%";
    elLiveText.textContent = `正在建立專屬動態剪枝表並啟動 ${selectedThreads} 核精確窮舉...`;
    renderCoreGrid(new Array(selectedThreads).fill("boot"), 0, 0, colorOnly ? "顏色模式" : "動態 PDB");
    setStatus("info", `已投入 ${selectedThreads} 核心 CPU 搜尋最短變化步驟（未選格子自由不限）...`);

    const t0 = performance.now();
    try {
      const res = await CustomTransformSolver.solve(customRules, customLocks, {
        colorOnly,
        threads: selectedThreads,
        onProgress: (p) => {
          elMetricTime.textContent = formatDuration(p.elapsedMs || 0);
          elMetricLower.textContent = `≥ ${p.lowerBound || 1} 步`;
          elMetricSpeed.textContent = formatSpeed(p.nodesPerSec);
          if (p.coreRoles) {
            renderCoreGrid(p.coreRoles, p.activeK || 0, p.activeI || 0, colorOnly ? "顏色比對" : "動態 PDB");
          }
          if (p.totalTasks > 0) {
            const pct = Math.min(99, Math.round((p.completedTasks / p.totalTasks) * 100));
            elLiveFill.style.width = `${Math.max(4, pct)}%`;
            const nodeTxt = p.totalNodes > 0 ? `｜已掃 ${formatNodes(p.totalNodes)} 節點` : "";
            elLiveText.textContent = `深度 ${p.idaDepth} 窮舉：${p.completedTasks} / ${p.totalTasks} 子樹 (${pct}%)${nodeTxt}`;
          }
        },
      });

      const elapsed = ((performance.now() - t0) / 1000).toFixed(2);
      const { solution, moves, optimal, sourceView, totalNodes, usedThreads } = res;

      if (moves.length === 0) {
        hideResult();
        setStatus("success", "目前條件在初始狀態即已滿足（0 步，無須轉動）！");
        showToast("0 步即符合條件！");
      } else {
        // 播放模式設為 'transform'：從已復原基準方塊開始演示如何達成指定交換與不動！
        playbackBaseStr = SOLVED_STRING;
        playbackMode = "transform";
        solutionMoves = moves;
        currentStep = 0;
        renderSolutionUI(solution, moves, elapsed, optimal, moves.length, sourceView, false, "transform");

        const nodeInfo = totalNodes > 0 ? `｜${usedThreads} 核共掃 ${formatNodes(totalNodes)} 節點` : "";
        setStatus(
          "success",
          `★ 找到最短變化步驟：共 ${moves.length} 步（耗時 ${elapsed} 秒${nodeInfo}）！可切換至 2D/3D 按「▶ 播放」觀看變化過程。`
        );
        showToast(`★ 最短變化：${moves.length} 步`);
        if (window.innerWidth <= 960) elResultPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    } catch (err) {
      setStatus("error", err.message || "搜尋已中止或失敗。");
    } finally {
      isSolving = false;
      solveKind = null;
      setSolvingControlsDisabled(false);
      elBtnCustomStop.classList.add("hidden");
      elBtnStopSolve.classList.add("hidden");
      elLiveBox.classList.add("hidden");
      elSearchingBadge.classList.add("hidden");
    }
  }

  // =========================================================================
  // 一般復原模式（2D / 逐面 / 3D / 拍照）
  // =========================================================================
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
    stopPlayback(); hideResult();
    historyRedo.push(cubeState.join(""));
    cubeState = historyUndo.pop().split("");
    updateHistoryButtons();
    renderAllViews();
  }

  function redo() {
    if (historyRedo.length === 0 || isSolving) return;
    stopPlayback(); hideResult();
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
    elPalette.querySelectorAll(".palette-btn").forEach((b) => b.classList.toggle("active", b.dataset.color === colorKey));
    elMobilePalette.querySelectorAll(".m-swatch-btn").forEach((b) => b.classList.toggle("active", b.dataset.color === colorKey));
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
      pill.innerHTML = `<span class="mini-dot" style="background:${f.color}"></span><span>${f.key} ${f.short}</span>`;
      pill.addEventListener("click", () => { activeSingleFace = faceKey; renderSingleFace(); });
      elFaceSwitcher.appendChild(pill);
    });

    elSingleGrid.innerHTML = "";
    for (let i = 0; i < 9; i++) {
      const sticker = document.createElement("div");
      sticker.className = `sticker ${i === 4 ? "center" : ""}`;
      sticker.dataset.local = i;
      if (i === 4) sticker.addEventListener("click", () => showToast("中心塊固定不可修改"));
      else {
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
      pill.classList.toggle("active", fk === activeSingleFace);
      pill.classList.toggle("incomplete", cubeState.slice(off, off + 9).includes("X"));
    });

    const dirs = [["edge-top","top","上鄰"],["edge-bottom","bottom","下鄰"],["edge-left","left",""],["edge-right","right",""]];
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
        const cell = document.createElement("div");
        cell.className = `sticker-3d ${CENTER_INDICES.has(globalIdx) ? "center" : ""}`;
        cell.dataset.index = globalIdx;
        faceDiv.appendChild(cell);
      }
      elCube3D.appendChild(faceDiv);
    }

    let dragging = false, moved = false, startX = 0, startY = 0, lastX = 0, lastY = 0, downTarget = null;
    elCube3DStage.addEventListener("pointerdown", (e) => {
      dragging = true; moved = false; startX = lastX = e.clientX; startY = lastY = e.clientY; downTarget = e.target;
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
    stopPlayback(); hideResult();
    cubeState[index] = activeColor;
    renderAllViews();
  }

  function applyFaceColors(faceKey, nineColors) {
    if (isSolving) return;
    pushHistory(); stopPlayback(); hideResult();
    const off = FACE_MAP[faceKey].offset;
    for (let i = 0; i < 9; i++) cubeState[off + i] = i === 4 ? faceKey : nineColors[i];
    renderAllViews();
  }

  function applyAllFacesColors(faceColorMap) {
    if (isSolving) return;
    pushHistory(); stopPlayback(); hideResult();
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
    cubeState.forEach((c) => { if (counts[c] !== undefined) { counts[c]++; filled++; } });

    elNet.querySelectorAll(".sticker").forEach((el) => { el.dataset.color = cubeState[Number(el.dataset.index)]; });
    elCube3D.querySelectorAll(".sticker-3d").forEach((el) => { el.dataset.color = cubeState[Number(el.dataset.index)]; });
    renderSingleFace();
    if (cameraCtrl) cameraCtrl.syncPreview();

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
    elNormalQuickTools.classList.toggle("hidden", viewName === "custom");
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

    pushHistory(); stopPlayback(); hideResult();
    const cube = check.cube;
    cube.move(tokens.join(" "));
    cubeState = cube.asString().split("");
    renderAllViews();
    setStatus("info", `已套用公式：${tokens.join(" ")}`);
    showToast("已套用公式");
  }

  function generateRandomScramble() {
    if (isSolving || typeof Cube === "undefined") return;
    pushHistory(); stopPlayback(); hideResult();
    const moves = ["U", "D", "L", "R", "F", "B"], mods = ["", "'", "2"], scramble = [];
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
    setStatus("info", "已產生 20 步隨機打亂，點擊「⚡ 啟動極速多核最短復原運算」即可全力求解。");
    showToast("已隨機打亂");
  }

  function applyCheckerboard() {
    if (isSolving || typeof Cube === "undefined") return;
    pushHistory(); stopPlayback(); hideResult();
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
    elBtnCustomSolve.disabled = disabled;
    elBtnCustomClear.disabled = disabled;
    elOptCustomColor.disabled = disabled;
    elCpuSlider.disabled = disabled;
    elOptMega.disabled = disabled;
    elBtnClearCache.disabled = disabled;
    document.querySelectorAll(".cpu-preset-btn").forEach((b) => { b.disabled = disabled; });
  }

  async function handleSolve() {
    if (activeView === "custom") {
      handleCustomSolve();
      return;
    }
    if (isSolving) return;
    stopPlayback();
    if (activeView === "camera" && cameraCtrl) cameraCtrl.stopIfRunning();

    const currentStr = playbackMode === "solve" && playbackBaseStr ? playbackBaseStr : cubeState.join("");
    if (playbackMode === "solve" && playbackBaseStr) {
      cubeState = playbackBaseStr.split("");
      renderAllViews();
    }

    isSolving = true;
    solveKind = "full";
    setSolvingControlsDisabled(true);
    elBtnStopSolve.classList.add("hidden");
    elLiveBox.classList.remove("hidden");
    elMetricUpper.textContent = "--";
    elMetricLower.textContent = "≥ 1 步";
    elMetricSpeed.textContent = "-- /秒";
    elMetricTime.textContent = "00:00";
    elLiveFill.style.width = "6%";
    elLiveText.textContent = `正在啟動 ${selectedThreads} 個 CPU 執行緒...`;
    renderCoreGrid(new Array(selectedThreads).fill("boot"), 0, 0, "準備中");
    setStatus("info", "已啟動多核心極速運算，持續壓縮並以超大對稱剪枝表嚴格驗證數學最短解...");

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
            renderCoreGrid(p.coreRoles, p.activeK || 0, p.activeI || 0, p.useMega ? "大表 73.5MB" : "角表 3MB");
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
              playbackMode = "solve";
              solutionMoves = p.moves;
              currentStep = 0;
              const sec = ((performance.now() - t0) / 1000).toFixed(2);
              renderSolutionUI(p.solution, p.moves, sec, false, p.initialLen, p.sourceView, true, "solve");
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
        playbackMode = "solve";
        solutionMoves = moves;
        currentStep = 0;
        renderSolutionUI(solution, moves, elapsed, optimal, initialLen, sourceView, false, "solve");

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
      solveKind = null;
      setSolvingControlsDisabled(false);
      elBtnStopSolve.classList.add("hidden");
      elLiveBox.classList.add("hidden");
      elSearchingBadge.classList.add("hidden");
    }
  }

  function renderSolutionUI(solution, moves, elapsed, optimal, initialLen, sourceView, stillSearching, mode = "solve") {
    elResultPanel.classList.remove("hidden");
    elResultTitle.textContent = mode === "transform" ? "最短變化步驟" : "最短復原結果";
    elMoveCount.textContent = `${moves.length} 步`;
    elSolveTime.textContent = `${elapsed}s`;
    elSolutionText.textContent = solution;
    elSearchingBadge.classList.toggle("hidden", !stillSearching);
    elOptimalBadge.classList.toggle("hidden", !optimal);

    const saved = initialLen && initialLen > moves.length ? initialLen - moves.length : 0;
    if (mode === "transform") {
      elCompressSummary.textContent = `★ 100% 數學最短變化公式（來源：${sourceView}）｜點「2D 展開」或「3D」可看逐步變化動畫`;
      elCompressSummary.classList.remove("hidden");
    } else if (optimal && saved > 0) {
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
      elStepGuideTitle.textContent =
        playbackMode === "transform"
          ? "已完成全部步驟，達成指定的交換與不動變化！"
          : "已完成全部步驟，方塊完全復原！";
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
    if (activeView === "custom") switchView("3d");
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

    // 自訂換塊事件綁定
    document.querySelectorAll(".ctool-btn").forEach((btn) => {
      btn.addEventListener("click", () => setCustomTool(btn.dataset.ctool));
    });
    document.getElementById("btn-custom-add-rule").addEventListener("click", () => {
      const a = CustomTransformSolver.faceSlot8ToGlobal(elCustomSrcFace.value, elCustomSrcSlot.value);
      const b = CustomTransformSolver.faceSlot8ToGlobal(elCustomDstFace.value, elCustomDstSlot.value);
      addCustomRule(elCustomRelType.value, a, b);
    });
    document.querySelectorAll(".face-lock-btn").forEach((btn) => {
      btn.addEventListener("click", () => toggleFaceLock(btn.dataset.lockFace));
    });
    document.querySelectorAll(".preset-chip").forEach((btn) => {
      btn.addEventListener("click", () => applyCustomPreset(btn.dataset.cpreset));
    });
    elBtnCustomSolve.addEventListener("click", handleCustomSolve);
    elBtnCustomStop.addEventListener("click", () => {
      if (CustomTransformSolver.stop()) showToast("已停止搜尋");
    });
    elBtnCustomClear.addEventListener("click", () => {
      if (isSolving) return;
      customRules = [];
      customLocks.clear();
      customPendingSrc = null;
      customRuleSeq = 1;
      renderCustomUI();
      showToast("已清空全部換塊與鎖定條件");
    });

    elOptMega.addEventListener("change", () => RubiksSolver.setMegaTableEnabled(elOptMega.checked));
    elBtnClearCache.addEventListener("click", async () => {
      if (isSolving) return;
      await RubiksSolver.clearTableCache();
      showToast("已清除本機 IndexedDB 快取，重新整理頁面後將重新建置");
    });

    elCpuSlider.addEventListener("input", () => { selectedThreads = Number(elCpuSlider.value); updateCpuUi(); });
    document.querySelectorAll(".cpu-preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedThreads = btn.dataset.preset === "half" ? Math.max(1, Math.floor(hwInfo.defaultThreads / 2)) : hwInfo.defaultThreads;
        updateCpuUi();
      });
    });

    document.getElementById("btn-face-prev").addEventListener("click", () => {
      activeSingleFace = SINGLE_ORDER[(SINGLE_ORDER.indexOf(activeSingleFace) + 5) % 6];
      renderSingleFace();
    });
    document.getElementById("btn-face-next").addEventListener("click", () => {
      activeSingleFace = SINGLE_ORDER[(SINGLE_ORDER.indexOf(activeSingleFace) + 1) % 6];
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
      if (solveKind === "custom") {
        if (CustomTransformSolver.stop()) showToast("已停止搜尋");
      } else if (RubiksSolver.stopEarly()) {
        showToast("已停止所有核心並採用目前最短解");
      }
    });

    document.getElementById("btn-scramble").addEventListener("click", generateRandomScramble);
    document.getElementById("btn-pattern").addEventListener("click", applyCheckerboard);
    document.getElementById("btn-reset").addEventListener("click", () => {
      if (isSolving) return;
      pushHistory(); stopPlayback(); hideResult();
      cubeState = SOLVED_STRING.split("");
      elAlgInput.value = "";
      renderAllViews();
      setStatus("info", "已重置為完全復原狀態。");
      showToast("已重置");
    });
    document.getElementById("btn-clear").addEventListener("click", () => {
      if (isSolving) return;
      pushHistory(); stopPlayback(); hideResult();
      cubeState = cubeState.map((_, idx) => (CENTER_INDICES.has(idx) ? SOLVED_STRING[idx] : "X"));
      renderAllViews();
      setStatus("info", "已清空 48 個邊角格，可使用「📷 拍照」或手動填色。");
      showToast("已清空填色");
    });

    document.getElementById("btn-apply-alg").addEventListener("click", () => applyAlgorithmString(elAlgInput.value));
    elAlgInput.addEventListener("keydown", (e) => { if (e.key === "Enter") applyAlgorithmString(elAlgInput.value); });

    document.getElementById("btn-copy").addEventListener("click", async () => {
      const text = elSolutionText.textContent;
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        showToast("已複製轉動代號！");
      } catch {
        const ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        showToast("已複製轉動代號！");
      }
    });

    document.getElementById("btn-step-reset").addEventListener("click", () => { stopPlayback(); goToStep(0); });
    document.getElementById("btn-step-prev").addEventListener("click", () => { stopPlayback(); goToStep(currentStep - 1); });
    document.getElementById("btn-step-next").addEventListener("click", () => { stopPlayback(); goToStep(currentStep + 1); });
    elBtnPlay.addEventListener("click", togglePlayback);
    elPlaySpeed.addEventListener("change", () => { if (playTimer) { stopPlayback(); togglePlayback(); } });

    document.getElementById("btn-open-guide").addEventListener("click", () => elGuideModal.classList.remove("hidden"));
    document.getElementById("btn-close-guide").addEventListener("click", () => elGuideModal.classList.add("hidden"));
    elGuideModal.addEventListener("click", (e) => { if (e.target === elGuideModal) elGuideModal.classList.add("hidden"); });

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
  buildCustomNet();
  renderCustomUI();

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
