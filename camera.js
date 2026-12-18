/**
 * camera.js
 * 魔術方塊拍照與即時鏡頭掃描模組
 * - 支援 WebRTC 即時鏡頭掃描（手機後置／前置切換）與原生拍照／相簿相片對齊（相容 file:// 本機開啟）
 * - 使用 CIE Lab 感知均勻色彩空間 + 截尾平均降噪抗反光
 * - 支援 6 個中心塊自動光線校準 + 最小費用最大流 (SPFA) 全域平衡配對（保證每色精準 9 格）
 */
const RubiksCamera = (() => {
  const COLOR_KEYS = ["U", "R", "F", "D", "L", "B"];
  const COLOR_SHORT = { U: "白", R: "紅", F: "綠", D: "黃", L: "橘", B: "藍" };

  // 預設標準魔術方塊配色 RGB（尚未掃描中心塊時的基準）
  const DEFAULT_RGB = {
    U: [238, 238, 238],
    R: [196, 30, 36],
    F: [18, 162, 68],
    D: [238, 214, 24],
    L: [242, 112, 22],
    B: [22, 82, 205],
  };

  /** sRGB (0~255) 轉 CIE L*a*b* (D65) */
  function rgbToLab(r, g, b) {
    let sr = r / 255;
    let sg = g / 255;
    let sb = b / 255;

    sr = sr > 0.04045 ? Math.pow((sr + 0.055) / 1.055, 2.4) : sr / 12.92;
    sg = sg > 0.04045 ? Math.pow((sg + 0.055) / 1.055, 2.4) : sg / 12.92;
    sb = sb > 0.04045 ? Math.pow((sb + 0.055) / 1.055, 2.4) : sb / 12.92;

    const x = (sr * 0.4124564 + sg * 0.3575761 + sb * 0.1804375) / 0.95047;
    const y = (sr * 0.2126729 + sg * 0.7151522 + sb * 0.0721750) / 1.00000;
    const z = (sr * 0.0193339 + sg * 0.1191920 + sb * 0.9503041) / 1.08883;

    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const fx = f(x);
    const fy = f(y);
    const fz = f(z);

    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }

  const DEFAULT_LAB = Object.fromEntries(
    COLOR_KEYS.map((k) => [k, rgbToLab(...DEFAULT_RGB[k])])
  );

  /** 計算兩個 Lab 向量的感知色差 */
  function deltaE(lab1, lab2) {
    const dL = (lab1[0] - lab2[0]) * 0.85; // 略微降低亮度權重，減少陰影與強光干擾
    const da = lab1[1] - lab2[1];
    const db = lab1[2] - lab2[2];
    return Math.hypot(dL, da, db);
  }

  /**
   * 從離屏畫布的九宮格區域取樣 9 個色塊的穩定平均 RGB 與 Lab
   * 使用中間 50% 亮度截尾平均，自動濾除黑色接縫與白色鏡面反光
   */
  function sampleGridFromCanvas(canvas, boxRatio, mirrored) {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const size = canvas.width;
    const boxSize = size * boxRatio;
    const start = (size - boxSize) / 2;
    const cellSize = boxSize / 3;
    const patchSize = Math.max(8, Math.floor(cellSize * 0.42));
    const samples = [];

    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        // 若畫面水平鏡像，取樣欄位左右對調以符合視覺位置
        const srcCol = mirrored ? 2 - col : col;
        const cx = start + (srcCol + 0.5) * cellSize;
        const cy = start + (row + 0.5) * cellSize;
        const px = Math.max(0, Math.min(size - patchSize, Math.floor(cx - patchSize / 2)));
        const py = Math.max(0, Math.min(size - patchSize, Math.floor(cy - patchSize / 2)));

        const imgData = ctx.getImageData(px, py, patchSize, patchSize).data;
        const pixels = [];
        const step = Math.max(1, Math.floor(patchSize / 8));

        for (let y = 0; y < patchSize; y += step) {
          for (let x = 0; x < patchSize; x += step) {
            const idx = (y * patchSize + x) * 4;
            const r = imgData[idx];
            const g = imgData[idx + 1];
            const b = imgData[idx + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            pixels.push({ r, g, b, lum });
          }
        }

        // 依亮度排序並取中間 25%~75% 區間平均，有效去除陰影與反光亮點
        pixels.sort((a, b) => a.lum - b.lum);
        const lo = Math.floor(pixels.length * 0.25);
        const hi = Math.max(lo + 1, Math.ceil(pixels.length * 0.75));
        let sumR = 0, sumG = 0, sumB = 0;
        for (let i = lo; i < hi; i++) {
          sumR += pixels[i].r;
          sumG += pixels[i].g;
          sumB += pixels[i].b;
        }
        const count = hi - lo;
        const avgRgb = [
          Math.round(sumR / count),
          Math.round(sumG / count),
          Math.round(sumB / count),
        ];
        samples.push({
          rgb: avgRgb,
          lab: rgbToLab(...avgRgb),
        });
      }
    }
    return samples;
  }

  /**
   * 單色分類器：結合已掃描中心塊的 Lab 原型（若有）與預設原型
   */
  function classifyLab(lab, calibratedLabs) {
    let bestKey = "U";
    let bestDist = Infinity;
    for (const key of COLOR_KEYS) {
      const ref = (calibratedLabs && calibratedLabs[key]) || DEFAULT_LAB[key];
      const d = deltaE(lab, ref);
      if (d < bestDist) {
        bestDist = d;
        bestKey = key;
      }
    }
    return bestKey;
  }

  /**
   * 全域 6 面最小費用平衡配對演算法（SPFA 最小費用最大流）
   * 已知 6 個中心塊的實拍 Lab 色彩作為標準原型，將其餘 48 格分配到 6 色（每色精準 8 格）
   * 使 48 格的總感知色差達到全域最小，大幅解決黃光下的紅/橘、白/黃誤判。
   */
  function solveBalancedAssignment(capturedFaces) {
    // 1. 取出 6 個中心塊的實拍 Lab 原型
    const prototypes = {};
    for (const key of COLOR_KEYS) {
      if (!capturedFaces[key] || !capturedFaces[key][4]) {
        return null;
      }
      prototypes[key] = capturedFaces[key][4].lab;
    }

    // 2. 收集 48 個非中心塊的取樣
    const items = [];
    for (const faceKey of COLOR_KEYS) {
      for (let i = 0; i < 9; i++) {
        if (i === 4) continue;
        items.push({ faceKey, localIdx: i, lab: capturedFaces[faceKey][i].lab });
      }
    }

    // 3. 建立網路流圖：S=0, items=1..48, colors=49..54, T=55
    const N = 56;
    const S = 0;
    const T = 55;
    const graph = Array.from({ length: N }, () => []);

    function addEdge(u, v, cap, cost) {
      graph[u].push({ to: v, rev: graph[v].length, cap, cost });
      graph[v].push({ to: u, rev: graph[u].length - 1, cap: 0, cost: -cost });
    }

    for (let i = 0; i < 48; i++) {
      addEdge(S, 1 + i, 1, 0);
      for (let c = 0; c < 6; c++) {
        const d = deltaE(items[i].lab, prototypes[COLOR_KEYS[c]]);
        addEdge(1 + i, 49 + c, 1, d);
      }
    }

    for (let c = 0; c < 6; c++) {
      addEdge(49 + c, T, 8, 0);
    }

    // 4. SPFA 尋找最小費用增廣路徑（共推進 48 單位流量）
    const INF = 1e15;
    for (let flow = 0; flow < 48; flow++) {
      const dist = new Array(N).fill(INF);
      const inQueue = new Array(N).fill(false);
      const prevNode = new Array(N).fill(-1);
      const prevEdge = new Array(N).fill(-1);
      const queue = [S];
      dist[S] = 0;
      inQueue[S] = true;

      let head = 0;
      while (head < queue.length) {
        const u = queue[head++];
        inQueue[u] = false;
        const edges = graph[u];
        for (let ei = 0; ei < edges.length; ei++) {
          const e = edges[ei];
          if (e.cap > 0 && dist[u] + e.cost < dist[e.to] - 1e-9) {
            dist[e.to] = dist[u] + e.cost;
            prevNode[e.to] = u;
            prevEdge[e.to] = ei;
            if (!inQueue[e.to]) {
              queue.push(e.to);
              inQueue[e.to] = true;
            }
          }
        }
      }

      if (prevNode[T] === -1) break;

      let v = T;
      while (v !== S) {
        const u = prevNode[v];
        const ei = prevEdge[v];
        const e = graph[u][ei];
        e.cap -= 1;
        graph[v][e.rev].cap += 1;
        v = u;
      }
    }

    // 5. 讀取分配結果
    const result = {};
    for (const faceKey of COLOR_KEYS) {
      result[faceKey] = new Array(9);
      result[faceKey][4] = faceKey;
    }

    for (let i = 0; i < 48; i++) {
      const item = items[i];
      let assigned = COLOR_KEYS[0];
      for (const e of graph[1 + i]) {
        if (e.to >= 49 && e.to <= 54 && e.cap === 0) {
          assigned = COLOR_KEYS[e.to - 49];
          break;
        }
      }
      result[item.faceKey][item.localIdx] = assigned;
    }

    return result;
  }

  /** 建立相機與相片辨識控制器 */
  function createController(options) {
    const {
      faceMap,
      faceOrder,
      getCubeFace,
      onApplyFace,
      onApplyAllFaces,
      onPaintCell,
      showToast,
    } = options;

    // 狀態
    let activeFace = "F";
    let mode = "idle"; // 'idle' | 'live' | 'photo'
    let stream = null;
    let facingMode = "environment";
    let rafId = null;
    let lastLiveSampleTime = 0;
    let boxRatio = 0.66;
    let mirrored = false;

    // 相片對齊狀態
    let loadedImg = null;
    let photoZoom = 1.0;
    let photoOffX = 0;
    let photoOffY = 0;

    // 已掃描的原始色彩資料（用於 6 面智慧校準）
    const capturedFaces = {};
    const calibratedLabs = {};

    // 離屏取樣畫布
    const workCanvas = document.createElement("canvas");
    workCanvas.width = 360;
    workCanvas.height = 360;

    // DOM 元素
    const elFaceSwitcher = document.getElementById("cam-face-switcher");
    const elFaceTip = document.getElementById("cam-face-tip");
    const elVideo = document.getElementById("cam-video");
    const elPhotoCanvas = document.getElementById("cam-photo-canvas");
    const elPlaceholder = document.getElementById("cam-placeholder");
    const elEnvNote = document.getElementById("cam-env-note");
    const elGridOverlay = document.getElementById("cam-grid-overlay");
    const elControls = document.getElementById("cam-controls");
    const elBtnStart = document.getElementById("btn-cam-start");
    const elBtnCapture = document.getElementById("btn-cam-capture");
    const elBtnFlip = document.getElementById("btn-cam-flip");
    const elBtnStop = document.getElementById("btn-cam-stop");
    const elBoxSize = document.getElementById("cam-box-size");
    const elZoomRow = document.getElementById("cam-zoom-row");
    const elPhotoZoom = document.getElementById("cam-photo-zoom");
    const elMirrorRow = document.getElementById("cam-mirror-row");
    const elMirror = document.getElementById("cam-mirror");
    const elPhotoHint = document.getElementById("cam-photo-hint");
    const elInputNative = document.getElementById("input-cam-native");
    const elInputGallery = document.getElementById("input-cam-gallery");
    const elPreviewTitle = document.getElementById("cam-preview-title");
    const elScannedCount = document.getElementById("cam-scanned-count");
    const elPreviewGrid = document.getElementById("cam-preview-grid");
    const elBtnCalibrate = document.getElementById("btn-cam-calibrate");

    // 建立 UI 初始結構
    function initUI() {
      // 1. 六面切換列
      elFaceSwitcher.innerHTML = "";
      faceOrder.forEach((fk) => {
        const f = faceMap[fk];
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "face-pill";
        pill.dataset.face = fk;
        pill.innerHTML = `
          <span class="mini-dot" style="background:${f.color}"></span>
          <span>${f.key} ${f.short}</span>
        `;
        pill.addEventListener("click", () => setActiveFace(fk));
        elFaceSwitcher.appendChild(pill);
      });

      // 2. 鏡頭九宮格覆蓋層
      elGridOverlay.innerHTML = "";
      for (let i = 0; i < 9; i++) {
        const cell = document.createElement("div");
        cell.className = "cam-grid-cell";
        const badge = document.createElement("span");
        badge.className = "cam-cell-badge";
        badge.dataset.color = "X";
        badge.textContent = i === 4 ? "●" : "";
        cell.appendChild(badge);
        elGridOverlay.appendChild(cell);
      }

      // 3. 辨識預覽 3×3 格子（可點擊微調）
      elPreviewGrid.innerHTML = "";
      for (let i = 0; i < 9; i++) {
        const sticker = document.createElement("div");
        sticker.className = `sticker ${i === 4 ? "center" : ""}`;
        sticker.dataset.local = i;
        if (i === 4) {
          sticker.addEventListener("click", () => showToast("中心塊已鎖定為基準面顏色"));
        } else {
          sticker.addEventListener("click", () => {
            const globalIdx = faceMap[activeFace].offset + i;
            onPaintCell(globalIdx);
          });
        }
        elPreviewGrid.appendChild(sticker);
      }

      // 檢測瀏覽器是否支援即時鏡頭（非 HTTPS / file:// 給予明確提醒）
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        elBtnStart.classList.add("hidden");
        elEnvNote.textContent =
          "目前環境（如本機檔案或非 HTTPS）不支援即時鏡頭，請直接點擊「📱 手機拍照」或「🖼 選取相片」進行辨識！";
      }

      bindCameraEvents();
      setActiveFace("F");
    }

    function setActiveFace(faceKey) {
      activeFace = faceKey;
      const meta = faceMap[faceKey];
      elFaceTip.textContent = `正在對準「${meta.name}」：${meta.tip}`;
      elPreviewTitle.textContent = `${meta.name} 辨識結果`;

      // 更新取景框四邊鄰色條
      const edges = [
        ["cam-edge-top", "top", "上 "],
        ["cam-edge-bottom", "bottom", "下 "],
        ["cam-edge-left", "left", ""],
        ["cam-edge-right", "right", ""],
      ];
      for (const [id, dir, prefix] of edges) {
        const nMeta = faceMap[meta.neighbors[dir]];
        const el = document.getElementById(id);
        el.style.background = nMeta.color;
        el.style.color = nMeta.textColor;
        el.textContent = prefix ? `${prefix}${nMeta.short}` : nMeta.short;
      }

      syncPreview();
    }

    /** 同步更新六面狀態標籤與當前預覽格 */
    function syncPreview() {
      const scannedNum = Object.keys(capturedFaces).length;
      elScannedCount.textContent = `已掃 ${scannedNum} / 6 面`;
      elScannedCount.className = `progress-pill ${scannedNum === 6 ? "ok" : ""}`;
      elBtnCalibrate.disabled = scannedNum < 6;

      elFaceSwitcher.querySelectorAll(".face-pill").forEach((pill) => {
        const fk = pill.dataset.face;
        pill.classList.toggle("active", fk === activeFace);
        pill.classList.toggle("scanned", Boolean(capturedFaces[fk]));
      });

      const faceColors = getCubeFace(activeFace);
      const rawSamples = capturedFaces[activeFace];

      elPreviewGrid.querySelectorAll(".sticker").forEach((el) => {
        const i = Number(el.dataset.local);
        el.dataset.color = faceColors[i];

        // 若有實拍樣本，在右下角顯示微小原始拍攝色點供肉眼比對
        let dot = el.querySelector(".raw-dot");
        if (rawSamples && rawSamples[i]) {
          if (!dot) {
            dot = document.createElement("span");
            dot.className = "raw-dot";
            el.appendChild(dot);
          }
          const [r, g, b] = rawSamples[i].rgb;
          dot.style.background = `rgb(${r},${g},${b})`;
        } else if (dot) {
          dot.remove();
        }
      });
    }

    function updateOverlaySize() {
      const pct = `${Math.round(boxRatio * 100)}%`;
      elGridOverlay.style.width = pct;
      elGridOverlay.style.height = pct;
    }

    function updateOverlayBadges(colors) {
      const badges = elGridOverlay.querySelectorAll(".cam-cell-badge");
      badges.forEach((b, i) => {
        const c = i === 4 ? activeFace : colors[i];
        b.dataset.color = c;
        b.textContent = i === 4 ? "●" : COLOR_SHORT[c] || "";
      });
    }

    /** 將即時 video 畫面裁成正方形繪入 workCanvas */
    function drawVideoToWorkCanvas() {
      if (!elVideo.videoWidth || !elVideo.videoHeight) return false;
      const vw = elVideo.videoWidth;
      const vh = elVideo.videoHeight;
      const side = Math.min(vw, vh);
      const sx = (vw - side) / 2;
      const sy = (vh - side) / 2;
      const ctx = workCanvas.getContext("2d");
      ctx.drawImage(elVideo, sx, sy, side, side, 0, 0, workCanvas.width, workCanvas.height);
      return true;
    }

    /** 繪製已上傳相片至互動對齊畫布與 workCanvas */
    function renderPhotoCanvas() {
      if (!loadedImg) return;
      const size = 480;
      if (elPhotoCanvas.width !== size) {
        elPhotoCanvas.width = size;
        elPhotoCanvas.height = size;
      }

      const drawTo = (canvas) => {
        const ctx = canvas.getContext("2d");
        const cw = canvas.width;
        const ch = canvas.height;
        ctx.fillStyle = "#020617";
        ctx.fillRect(0, 0, cw, ch);

        const baseScale = Math.max(cw / loadedImg.width, ch / loadedImg.height);
        const scale = baseScale * photoZoom;
        const dw = loadedImg.width * scale;
        const dh = loadedImg.height * scale;
        const ratio = cw / size;
        const dx = (cw - dw) / 2 + photoOffX * ratio;
        const dy = (ch - dh) / 2 + photoOffY * ratio;
        ctx.drawImage(loadedImg, dx, dy, dw, dh);
      };

      drawTo(elPhotoCanvas);
      drawTo(workCanvas);

      // 即時更新九宮格辨識顏色提示
      const samples = sampleGridFromCanvas(workCanvas, boxRatio, false);
      const predicted = samples.map((s) => classifyLab(s.lab, calibratedLabs));
      updateOverlayBadges(predicted);
    }

    /** 即時鏡頭迴圈：每 180ms 更新一次九宮格辨識標記 */
    function liveLoop(ts) {
      if (mode !== "live") return;
      if (ts - lastLiveSampleTime > 180) {
        lastLiveSampleTime = ts;
        if (drawVideoToWorkCanvas()) {
          const samples = sampleGridFromCanvas(workCanvas, boxRatio, mirrored);
          const predicted = samples.map((s) => classifyLab(s.lab, calibratedLabs));
          updateOverlayBadges(predicted);
        }
      }
      rafId = requestAnimationFrame(liveLoop);
    }

    /** 開啟即時鏡頭 */
    async function startCamera() {
      stopCameraStream();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showToast("此環境不支援即時鏡頭，請改用「📱 手機拍照」");
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 720 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch {
        // 若指定後置鏡頭失敗（例如無後置的筆電），改抓任意可用鏡頭
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } catch {
          showToast("無法存取鏡頭（可能未授權或非 HTTPS），請改用「📱 手機拍照」");
          return;
        }
      }

      mode = "live";
      elVideo.srcObject = stream;
      elVideo.setAttribute("playsinline", "");
      try { await elVideo.play(); } catch {}

      elVideo.classList.remove("hidden");
      elPhotoCanvas.classList.add("hidden");
      elPlaceholder.classList.add("hidden");
      elGridOverlay.classList.remove("hidden");
      elControls.classList.remove("hidden");
      elBtnFlip.classList.remove("hidden");
      elMirrorRow.classList.remove("hidden");
      elZoomRow.classList.add("hidden");
      elPhotoHint.classList.add("hidden");
      elBtnCapture.textContent = "📸 擷取並套用此面";

      updateOverlaySize();
      rafId = requestAnimationFrame(liveLoop);
    }

    function stopCameraStream() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        stream = null;
      }
      elVideo.srcObject = null;
    }

    function closeMode() {
      stopCameraStream();
      mode = "idle";
      loadedImg = null;
      elVideo.classList.add("hidden");
      elPhotoCanvas.classList.add("hidden");
      elGridOverlay.classList.add("hidden");
      elControls.classList.add("hidden");
      elPlaceholder.classList.remove("hidden");
    }

    /** 讀取使用者拍攝或選取的相片 */
    function handlePhotoFile(file) {
      if (!file) return;
      stopCameraStream();

      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        loadedImg = img;
        mode = "photo";
        photoZoom = 1.0;
        photoOffX = 0;
        photoOffY = 0;
        elPhotoZoom.value = "100";

        elVideo.classList.add("hidden");
        elPlaceholder.classList.add("hidden");
        elPhotoCanvas.classList.remove("hidden");
        elGridOverlay.classList.remove("hidden");
        elControls.classList.remove("hidden");
        elBtnFlip.classList.add("hidden");
        elMirrorRow.classList.add("hidden");
        elZoomRow.classList.remove("hidden");
        elPhotoHint.classList.remove("hidden");
        elBtnCapture.textContent = "✅ 辨識並套用此面";

        updateOverlaySize();
        renderPhotoCanvas();
        showToast("已載入相片，請對齊九宮格後點「辨識並套用此面」");
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        showToast("無法讀取這張圖片，請換一張再試");
      };
      img.src = url;
    }

    /** 擷取目前畫面並辨識套用到對應的面 */
    function captureCurrentFace() {
      let samples = null;
      if (mode === "live") {
        if (!drawVideoToWorkCanvas()) {
          showToast("鏡頭畫面尚未就緒，請稍候一秒再擷取");
          return;
        }
        samples = sampleGridFromCanvas(workCanvas, boxRatio, mirrored);
      } else if (mode === "photo" && loadedImg) {
        renderPhotoCanvas();
        samples = sampleGridFromCanvas(workCanvas, boxRatio, false);
      } else {
        showToast("請先開啟鏡頭或選擇相片");
        return;
      }

      // 儲存原始樣本，並以該面中心塊更新對應顏色的真實光線原型
      capturedFaces[activeFace] = samples;
      calibratedLabs[activeFace] = samples[4].lab;

      const recognized = samples.map((s, idx) =>
        idx === 4 ? activeFace : classifyLab(s.lab, calibratedLabs)
      );

      onApplyFace(activeFace, recognized);
      syncPreview();

      // 若 6 面皆已掃描完成，自動觸發全域 6 中心校準
      const scannedFaces = Object.keys(capturedFaces);
      if (scannedFaces.length === 6) {
        runGlobalCalibration(true);
        return;
      }

      // 自動跳到下一個尚未掃描的面
      const curIdx = faceOrder.indexOf(activeFace);
      let nextUnscanned = null;
      for (let step = 1; step <= 6; step++) {
        const cand = faceOrder[(curIdx + step) % 6];
        if (!capturedFaces[cand]) {
          nextUnscanned = cand;
          break;
        }
      }

      if (nextUnscanned) {
        showToast(`已擷取 ${faceMap[activeFace].name}，自動切換至 ${faceMap[nextUnscanned].name}`);
        setActiveFace(nextUnscanned);
        if (mode === "photo") {
          // 相片模式拍完一面後回到選擇提示，方便馬上拍下一面
          closeMode();
        }
      }
    }

    /** 執行 6 面中心塊光線校準 + 最小費用全域平衡配對 */
    function runGlobalCalibration(isAuto = false) {
      const balanced = solveBalancedAssignment(capturedFaces);
      if (!balanced) {
        showToast("需先拍滿全部 6 個面才能執行智慧校準");
        return;
      }
      onApplyAllFaces(balanced);
      syncPreview();
      showToast(
        isAuto
          ? "6 面皆已掃描！已完成光線智慧校準，請確認後按下「計算」"
          : "已重新完成 6 面光線智慧校準！"
      );
    }

    function bindCameraEvents() {
      elBtnStart.addEventListener("click", startCamera);
      elBtnCapture.addEventListener("click", captureCurrentFace);
      elBtnStop.addEventListener("click", closeMode);

      elBtnFlip.addEventListener("click", () => {
        facingMode = facingMode === "environment" ? "user" : "environment";
        startCamera();
      });

      // 觸發原生相機拍照與相簿選取
      const triggerNative = () => elInputNative.click();
      const triggerGallery = () => elInputGallery.click();
      document.getElementById("btn-cam-native").addEventListener("click", triggerNative);
      document.getElementById("btn-cam-native-alt").addEventListener("click", triggerNative);
      document.getElementById("btn-cam-gallery").addEventListener("click", triggerGallery);
      document.getElementById("btn-cam-gallery-alt").addEventListener("click", triggerGallery);

      elInputNative.addEventListener("change", (e) => {
        const file = e.target.files && e.target.files[0];
        e.target.value = "";
        handlePhotoFile(file);
      });
      elInputGallery.addEventListener("change", (e) => {
        const file = e.target.files && e.target.files[0];
        e.target.value = "";
        handlePhotoFile(file);
      });

      // 框線大小、縮放與鏡像
      elBoxSize.addEventListener("input", () => {
        boxRatio = Number(elBoxSize.value) / 100;
        updateOverlaySize();
        if (mode === "photo") renderPhotoCanvas();
      });

      elPhotoZoom.addEventListener("input", () => {
        photoZoom = Number(elPhotoZoom.value) / 100;
        if (mode === "photo") renderPhotoCanvas();
      });

      elMirror.addEventListener("change", () => {
        mirrored = elMirror.checked;
        elVideo.classList.toggle("mirrored", mirrored);
      });

      // 相片拖曳對齊手勢（電腦滑鼠 + 手機單指）
      let draggingPhoto = false;
      let lastX = 0;
      let lastY = 0;

      elPhotoCanvas.addEventListener("pointerdown", (e) => {
        if (mode !== "photo") return;
        draggingPhoto = true;
        lastX = e.clientX;
        lastY = e.clientY;
        try { elPhotoCanvas.setPointerCapture(e.pointerId); } catch {}
      });
      elPhotoCanvas.addEventListener("pointermove", (e) => {
        if (!draggingPhoto) return;
        const rect = elPhotoCanvas.getBoundingClientRect();
        const scale = 480 / Math.max(1, rect.width);
        photoOffX += (e.clientX - lastX) * scale;
        photoOffY += (e.clientY - lastY) * scale;
        lastX = e.clientX;
        lastY = e.clientY;
        renderPhotoCanvas();
      });
      const stopPhotoDrag = () => { draggingPhoto = false; };
      elPhotoCanvas.addEventListener("pointerup", stopPhotoDrag);
      elPhotoCanvas.addEventListener("pointercancel", stopPhotoDrag);

      // 預覽區上下頁與校準按鈕
      document.getElementById("btn-cam-prev-face").addEventListener("click", () => {
        const idx = faceOrder.indexOf(activeFace);
        setActiveFace(faceOrder[(idx - 1 + 6) % 6]);
      });
      document.getElementById("btn-cam-next-face").addEventListener("click", () => {
        const idx = faceOrder.indexOf(activeFace);
        setActiveFace(faceOrder[(idx + 1) % 6]);
      });
      elBtnCalibrate.addEventListener("click", () => runGlobalCalibration(false));

      document.getElementById("btn-cam-clear-scans").addEventListener("click", () => {
        for (const k of COLOR_KEYS) {
          delete capturedFaces[k];
          delete calibratedLabs[k];
        }
        syncPreview();
        showToast("已清除掃描校準紀錄");
      });

      // 頁面退到背景時自動關閉鏡頭省電
      document.addEventListener("visibilitychange", () => {
        if (document.hidden && mode === "live") {
          closeMode();
        }
      });
    }

    initUI();

    return {
      syncPreview,
      stopIfRunning() {
        if (mode === "live") closeMode();
      },
    };
  }

  return {
    createController,
    rgbToLab,
    solveBalancedAssignment,
  };
})();
