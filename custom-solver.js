/**
 * custom-solver.js
 * 自訂換塊／指定去向／鎖定不動（其餘自由）最短變化步驟求解器
 * - 支援精準原塊模式（預設）：
 *     1) 完整剛體衝突與群論奇偶校驗（角/邊錯配、同塊矛盾、全角扭轉和、全邊翻轉和、20塊全約束奇偶）
 *     2) 若全部 20 塊皆被約束，自動換算逆方塊 T^-1 轉交主引擎 73.5MB 16 對稱大表＋6 軸 Kociemba 求解
 *     3) 部分約束時，背景以 Int32Array 平面佇列動態建置量身訂做的「4-角塊 (136KB) ＋ 4-邊塊 (190KB) 精確 PDB」
 *        （~20-50ms），再派發至全部所選 CPU 核心執行 Work-Stealing 多核 IDA*，保證找到 100% 數學最短變化步驟！
 * - 支援僅比對貼紙顏色模式（可選）：
 *     * 多核心 Work-Stealing IDA* 直接追蹤 54 格顏色與可採納下界，保證找到 100% 數學最短變化步驟！
 */
const CustomTransformSolver = (() => {
  const SOLVED = "UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB";
  const FACES = ["U", "R", "F", "D", "L", "B"];
  const FACE_CN = { U: "U上(白)", R: "R右(紅)", F: "F前(綠)", D: "D下(黃)", L: "L左(橘)", B: "B後(藍)" };
  const MOVE_NAMES = [];
  for (const f of FACES) MOVE_NAMES.push(f, f + "2", f + "'");
  const AXIS_OF_FACE = [0, 1, 2, 0, 1, 2];

  // 每面 8 格（跳過中心格 4）編號 1..8 對照表
  const LOCAL_TO_SLOT8 = [1, 2, 3, 4, 0, 5, 6, 7, 8];
  const SLOT8_TO_LOCAL = [null, 0, 1, 2, 3, 5, 6, 7, 8];
  const SLOT8_LABEL = ["", "1左上角", "2上邊", "3右上角", "4左邊", "5右邊", "6左下角", "7下邊", "8右下角"];
  const SLOT8_SHORT = ["", "1", "2", "3", "4", "5", "6", "7", "8"];

  const CORNER_FACELETS = [[8,9,20],[6,18,38],[0,36,47],[2,45,11],[29,26,15],[27,44,24],[33,53,42],[35,17,51]];
  const EDGE_FACELETS = [[5,10],[7,19],[3,37],[1,46],[32,16],[28,25],[30,43],[34,52],[23,12],[21,41],[50,39],[48,14]];
  const CORNER_CN = ["上右前角", "上左前角", "上左後角", "上右後角", "下右前角", "下左前角", "下左後角", "下右後角"];
  const EDGE_CN = ["上右邊", "上前邊", "上左邊", "上後邊", "下右邊", "下前邊", "下左邊", "下後邊", "前右邊", "前左邊", "後左邊", "後右邊"];

  const MOVE_PERMS_54 = {
    U: [6,3,0,7,4,1,8,5,2,45,46,47,12,13,14,15,16,17,9,10,11,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,18,19,20,39,40,41,42,43,44,36,37,38,48,49,50,51,52,53],
    R: [0,1,20,3,4,23,6,7,26,15,12,9,16,13,10,17,14,11,18,19,29,21,22,32,24,25,35,27,28,51,30,31,48,33,34,45,36,37,38,39,40,41,42,43,44,8,46,47,5,49,50,2,52,53],
    F: [0,1,2,3,4,5,44,41,38,6,10,11,7,13,14,8,16,17,24,21,18,25,22,19,26,23,20,15,12,9,30,31,32,33,34,35,36,37,27,39,40,28,42,43,29,45,46,47,48,49,50,51,52,53],
    D: [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,24,25,26,18,19,20,21,22,23,42,43,44,33,30,27,34,31,28,35,32,29,36,37,38,39,40,41,51,52,53,45,46,47,48,49,50,15,16,17],
    L: [53,1,2,50,4,5,47,7,8,9,10,11,12,13,14,15,16,17,0,19,20,3,22,23,6,25,26,18,28,29,21,31,32,24,34,35,42,39,36,43,40,37,44,41,38,45,46,33,48,49,30,51,52,27],
    B: [11,14,17,3,4,5,6,7,8,9,10,35,12,13,34,15,16,33,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,36,39,42,2,37,38,1,40,41,0,43,44,51,48,45,52,49,46,53,50,47],
  };

  const BASIC_CUBIE = [
    [[3,0,1,2,4,5,6,7],[0,0,0,0,0,0,0,0],[3,0,1,2,4,5,6,7,8,9,10,11],[0,0,0,0,0,0,0,0,0,0,0,0]],
    [[4,1,2,0,7,5,6,3],[2,0,0,1,1,0,0,2],[8,1,2,3,11,5,6,7,4,9,10,0],[0,0,0,0,0,0,0,0,0,0,0,0]],
    [[1,5,2,3,0,4,6,7],[1,2,0,0,2,1,0,0],[0,9,2,3,4,8,6,7,1,5,10,11],[0,1,0,0,0,1,0,0,1,1,0,0]],
    [[0,1,2,3,5,6,7,4],[0,0,0,0,0,0,0,0],[0,1,2,3,5,6,7,4,8,9,10,11],[0,0,0,0,0,0,0,0,0,0,0,0]],
    [[0,2,6,3,4,1,5,7],[0,1,2,0,0,2,1,0],[0,1,10,3,4,5,9,7,8,2,6,11],[0,0,0,0,0,0,0,0,0,0,0,0]],
    [[0,1,3,7,4,5,2,6],[0,0,1,2,0,0,2,1],[0,1,2,11,4,5,6,10,8,9,3,7],[0,0,0,1,0,0,0,1,0,0,1,1]],
  ];

  // 建立每格 0..53 的物理屬性對照
  const STICKER_INFO = new Array(54);
  for (let ci = 0; ci < 8; ci++) {
    for (let o = 0; o < 3; o++) {
      STICKER_INFO[CORNER_FACELETS[ci][o]] = { type: "C", slot: ci, ori: o, cubieName: CORNER_CN[ci] };
    }
  }
  for (let ei = 0; ei < 12; ei++) {
    for (let o = 0; o < 2; o++) {
      STICKER_INFO[EDGE_FACELETS[ei][o]] = { type: "E", slot: ei, ori: o, cubieName: EDGE_CN[ei] };
    }
  }
  for (let fi = 0; fi < 6; fi++) {
    STICKER_INFO[fi * 9 + 4] = { type: "M", slot: fi, ori: 0, cubieName: "中心塊" };
  }

  // 18 種轉動表（54格置換 & Piece-centric 轉移表）
  const PERMS18 = [];
  const INV_CP = new Uint8Array(18 * 8);
  const INV_CO = new Uint8Array(18 * 8);
  const INV_EP = new Uint8Array(18 * 12);
  const INV_EO = new Uint8Array(18 * 12);

  function mulCubie(a, b) {
    const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
    for (let i = 0; i < 8; i++) { cp[i] = a[0][b[0][i]]; co[i] = (a[1][b[0][i]] + b[1][i]) % 3; }
    for (let i = 0; i < 12; i++) { ep[i] = a[2][b[2][i]]; eo[i] = (a[3][b[2][i]] + b[3][i]) & 1; }
    return [cp, co, ep, eo];
  }

  for (let fi = 0; fi < 6; fi++) {
    const p1 = MOVE_PERMS_54[FACES[fi]];
    const p2 = p1.map((_, i) => p1[p1[i]]);
    const p3 = p1.map((_, i) => p1[p2[i]]);
    PERMS18.push(p1, p2, p3);

    const c1 = BASIC_CUBIE[fi], c2 = mulCubie(c1, c1), c3 = mulCubie(c2, c1);
    const trio = [c1, c2, c3];
    for (let t = 0; t < 3; t++) {
      const m = fi * 3 + t;
      const [mcp, mco, mep, meo] = trio[t];
      for (let ns = 0; ns < 8; ns++) {
        INV_CP[m * 8 + mcp[ns]] = ns;
        INV_CO[m * 8 + mcp[ns]] = mco[ns];
      }
      for (let ns = 0; ns < 12; ns++) {
        INV_EP[m * 12 + mep[ns]] = ns;
        INV_EO[m * 12 + mep[ns]] = meo[ns];
      }
    }
  }

  const CAN_USE_SAB =
    typeof SharedArrayBuffer !== "undefined" &&
    typeof self !== "undefined" &&
    Boolean(self.crossOriginIsolated);

  let exactWorkerBlobUrl = null;
  let colorWorkerBlobUrl = null;
  let activeJob = null;
  let jobSeq = 0;

  /** 將 globalIdx (0..53) 轉成易讀名稱，例如 "U1(左上角)" */
  function formatStickerName(globalIdx, shortMode = false) {
    const fi = Math.floor(globalIdx / 9);
    const local = globalIdx % 9;
    const s8 = LOCAL_TO_SLOT8[local];
    const f = FACES[fi];
    if (s8 === 0) return `${f}中`;
    return shortMode ? `${f}${s8}` : `${f}${SLOT8_LABEL[s8]}`;
  }

  function faceSlot8ToGlobal(faceKey, slot8) {
    const fi = FACES.indexOf(faceKey);
    const local = SLOT8_TO_LOCAL[Number(slot8)];
    if (fi < 0 || local === null || local === undefined) return -1;
    return fi * 9 + local;
  }

  function getStickerInfo(globalIdx) {
    return STICKER_INFO[globalIdx];
  }

  function permutationParity(arr) {
    let inv = 0;
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) if (arr[i] > arr[j]) inv++;
    }
    return inv % 2;
  }

  function cubieToFacelets(cp, co, ep, eo) {
    const out = SOLVED.split("");
    for (let slot = 0; slot < 8; slot++) {
      const p = cp[slot], o = co[slot];
      for (let k = 0; k < 3; k++) {
        out[CORNER_FACELETS[slot][(k + o) % 3]] = SOLVED[CORNER_FACELETS[p][k]];
      }
    }
    for (let slot = 0; slot < 12; slot++) {
      const p = ep[slot], o = eo[slot];
      for (let k = 0; k < 2; k++) {
        out[EDGE_FACELETS[slot][k ^ o]] = SOLVED[EDGE_FACELETS[p][k]];
      }
    }
    return out.join("");
  }

  /**
   * 驗證使用者設定的交換規則與鎖定格是否合法
   * @param {Array<{type:'swap'|'move', a:number, b:number}>} rules
   * @param {Set<number>} lockedSet
   * @param {boolean} colorOnly
   */
  function compileConstraints(rules, lockedSet, colorOnly) {
    const directedPairs = [];
    for (const r of rules) {
      if (r.type === "swap") {
        directedPairs.push([r.a, r.b], [r.b, r.a]);
      } else {
        directedPairs.push([r.a, r.b]);
      }
    }
    for (const lk of lockedSet) {
      directedPairs.push([lk, lk]);
    }

    if (directedPairs.length === 0) {
      return { valid: false, message: "請至少設定一組「互換／指定去向」或「鎖定不動」條件。" };
    }

    // 檢查角塊/邊塊類型匹配
    for (const [src, dst] of directedPairs) {
      const si = STICKER_INFO[src], di = STICKER_INFO[dst];
      if (!si || !di || si.type === "M" || di.type === "M") {
        return { valid: false, message: "不能對中心塊設定交換或移動條件。" };
      }
      if (si.type !== di.type) {
        return {
          valid: false,
          message: `${formatStickerName(src)} 與 ${formatStickerName(dst)} 類型不同（角塊只能對角塊，邊塊只能對邊塊）。`,
        };
      }
    }

    // === 僅比對顏色模式 ===
    if (colorOnly) {
      const reqColor = new Array(54).fill(-1);
      for (const [src, dst] of directedPairs) {
        const wantFaceIdx = Math.floor(src / 9);
        if (reqColor[dst] !== -1 && reqColor[dst] !== wantFaceIdx) {
          return {
            valid: false,
            message: `衝突：${formatStickerName(dst)} 被要求同時變成兩種不同顏色。`,
          };
        }
        reqColor[dst] = wantFaceIdx;
      }
      // 檢查是否已經 0 步達成
      let alreadyDone = true;
      for (let i = 0; i < 54; i++) {
        if (reqColor[i] !== -1 && reqColor[i] !== Math.floor(i / 9)) {
          alreadyDone = false;
          break;
        }
      }
      return { valid: true, mode: "color", reqColor, directedPairs, alreadyDone };
    }

    // === 精準原塊模式（預設） ===
    const cReq = new Map(); // piece -> { dstSlot, dstOri, fromSrc, toDst }
    const eReq = new Map();
    const cDstUsed = new Map(); // dstSlot -> piece
    const eDstUsed = new Map();

    for (const [src, dst] of directedPairs) {
      const si = STICKER_INFO[src], di = STICKER_INFO[dst];
      if (si.type === "C") {
        const reqOri = (di.ori - si.ori + 3) % 3;
        if (cReq.has(si.slot)) {
          const prev = cReq.get(si.slot);
          if (prev.dstSlot !== di.slot || prev.dstOri !== reqOri) {
            if (si.slot === di.slot && prev.dstSlot === di.slot) {
              return {
                valid: false,
                message: `物理上無解：同一個角塊（${si.cubieName}）無法僅兩面互換（屬鏡像翻轉）；若要原地旋轉該角塊，請改用「指定去向 (→)」。`,
              };
            }
            return {
              valid: false,
              message: `條件衝突：${formatStickerName(prev.fromSrc)} 與 ${formatStickerName(src)} 屬於同一角塊（${si.cubieName}），但被指定了互相矛盾的目標或鎖定！`,
            };
          }
        } else {
          if (cDstUsed.has(di.slot) && cDstUsed.get(di.slot) !== si.slot) {
            return {
              valid: false,
              message: `位置衝突：兩個不同的角塊被同時指定移動到 ${di.cubieName}（${formatStickerName(dst)}）！`,
            };
          }
          cReq.set(si.slot, { dstSlot: di.slot, dstOri: reqOri, fromSrc: src, toDst: dst });
          cDstUsed.set(di.slot, si.slot);
        }
      } else {
        const reqOri = di.ori ^ si.ori;
        if (eReq.has(si.slot)) {
          const prev = eReq.get(si.slot);
          if (prev.dstSlot !== di.slot || prev.dstOri !== reqOri) {
            return {
              valid: false,
              message: `條件衝突：${formatStickerName(prev.fromSrc)} 與 ${formatStickerName(src)} 屬於同一邊塊（${si.cubieName}），但被指定了互相矛盾的目標或鎖定！`,
            };
          }
        } else {
          if (eDstUsed.has(di.slot) && eDstUsed.get(di.slot) !== si.slot) {
            return {
              valid: false,
              message: `位置衝突：兩個不同的邊塊被同時指定移動到 ${di.cubieName}（${formatStickerName(dst)}）！`,
            };
          }
          eReq.set(si.slot, { dstSlot: di.slot, dstOri: reqOri, fromSrc: src, toDst: dst });
          eDstUsed.set(di.slot, si.slot);
        }
      }
    }

    // 群論不變量檢查（全角、全邊、全 20 塊）
    if (cReq.size === 8) {
      let sumTwist = 0;
      for (const v of cReq.values()) sumTwist += v.dstOri;
      if (sumTwist % 3 !== 0) {
        return {
          valid: false,
          message: "數學上無解：8 個角塊皆已受約束，但角塊總扭轉方向和不是 3 的倍數（無法只旋轉單一角塊）。",
        };
      }
    }
    if (eReq.size === 12) {
      let sumFlip = 0;
      for (const v of eReq.values()) sumFlip += v.dstOri;
      if (sumFlip % 2 !== 0) {
        return {
          valid: false,
          message: "數學上無解：12 個邊塊皆已受約束，但邊塊總翻轉數為奇數（無法只翻轉單一邊塊）。",
        };
      }
    }
    if (cReq.size === 8 && eReq.size === 12) {
      const cp = new Array(8), ep = new Array(12);
      for (const [piece, v] of cReq.entries()) cp[v.dstSlot] = piece;
      for (const [piece, v] of eReq.entries()) ep[v.dstSlot] = piece;
      if (permutationParity(cp) !== permutationParity(ep)) {
        return {
          valid: false,
          message: "數學上無解：全部 20 塊皆已被約束，但角塊與邊塊置換奇偶性不符（例如不能在不動其餘 18 塊的情況下只互換 2 塊；請放開至少 2 塊不鎖定即可解！）。",
        };
      }
    }

    // 檢查是否已經 0 步達成
    let alreadyDone = true;
    for (const [p, v] of cReq.entries()) {
      if (v.dstSlot !== p || v.dstOri !== 0) { alreadyDone = false; break; }
    }
    if (alreadyDone) {
      for (const [p, v] of eReq.entries()) {
        if (v.dstSlot !== p || v.dstOri !== 0) { alreadyDone = false; break; }
      }
    }

    // 若全部 20 塊皆被精確約束，構造 T^-1 直接轉交主引擎 73.5MB 超大表！
    let fullInverseFacelets = null;
    if (cReq.size === 8 && eReq.size === 12) {
      const icp = new Array(8), ico = new Array(8);
      const iep = new Array(12), ieo = new Array(12);
      for (const [p, v] of cReq.entries()) {
        icp[p] = v.dstSlot;
        ico[p] = (3 - v.dstOri) % 3;
      }
      for (const [p, v] of eReq.entries()) {
        iep[p] = v.dstSlot;
        ieo[p] = v.dstOri;
      }
      fullInverseFacelets = cubieToFacelets(icp, ico, iep, ieo);
    }

    return {
      valid: true,
      mode: "exact",
      cReq,
      eReq,
      directedPairs,
      alreadyDone,
      fullInverseFacelets,
    };
  }

  /**
   * 建置動態重疊 4-角塊（136KB）與 4-邊塊（190KB）精確剪枝表（平面 Int32Array BFS，約 20~50ms）
   */
  function buildCornerPdb(targets) {
    const k = targets.length;
    const sizes = [0, 24, 504, 9072, 136080];
    const buf = CAN_USE_SAB ? new SharedArrayBuffer(sizes[k]) : new ArrayBuffer(sizes[k]);
    const table = new Uint8Array(buf);
    table.fill(255);

    const enc = (s0, s1, s2, s3, o0, o1, o2, o3) => {
      if (k === 1) return s0 * 3 + o0;
      const r1 = s1 - (s1 > s0 ? 1 : 0);
      if (k === 2) return (s0 * 7 + r1) * 9 + o0 * 3 + o1;
      const r2 = s2 - (s2 > s0 ? 1 : 0) - (s2 > s1 ? 1 : 0);
      if (k === 3) return ((s0 * 7 + r1) * 6 + r2) * 27 + (o0 * 3 + o1) * 3 + o2;
      const r3 = s3 - (s3 > s0 ? 1 : 0) - (s3 > s1 ? 1 : 0) - (s3 > s2 ? 1 : 0);
      return (((s0 * 7 + r1) * 6 + r2) * 5 + r3) * 81 + ((o0 * 3 + o1) * 3 + o2) * 3 + o3;
    };

    const ts0 = targets[0].dstSlot, to0 = targets[0].dstOri;
    const ts1 = k > 1 ? targets[1].dstSlot : 0, to1 = k > 1 ? targets[1].dstOri : 0;
    const ts2 = k > 2 ? targets[2].dstSlot : 0, to2 = k > 2 ? targets[2].dstOri : 0;
    const ts3 = k > 3 ? targets[3].dstSlot : 0, to3 = k > 3 ? targets[3].dstOri : 0;

    const rootIdx = enc(ts0, ts1, ts2, ts3, to0, to1, to2, to3);
    table[rootIdx] = 0;

    const q = new Int32Array(sizes[k]);
    const qd = new Uint8Array(sizes[k]);
    let head = 0, tail = 1;
    q[0] = ts0 | (ts1 << 3) | (ts2 << 6) | (ts3 << 9) | (to0 << 12) | (to1 << 14) | (to2 << 16) | (to3 << 18);
    qd[0] = 0;

    while (head < tail) {
      const pk = q[head];
      const nd = qd[head] + 1;
      head++;

      const s0 = pk & 7, s1 = (pk >>> 3) & 7, s2 = (pk >>> 6) & 7, s3 = (pk >>> 9) & 7;
      const o0 = (pk >>> 12) & 3, o1 = (pk >>> 14) & 3, o2 = (pk >>> 16) & 3, o3 = (pk >>> 18) & 3;

      for (let m = 0; m < 18; m++) {
        const off = m * 8;
        const ns0 = INV_CP[off + s0], no0 = (o0 + INV_CO[off + s0]) % 3;
        const ns1 = k > 1 ? INV_CP[off + s1] : 0, no1 = k > 1 ? (o1 + INV_CO[off + s1]) % 3 : 0;
        const ns2 = k > 2 ? INV_CP[off + s2] : 0, no2 = k > 2 ? (o2 + INV_CO[off + s2]) % 3 : 0;
        const ns3 = k > 3 ? INV_CP[off + s3] : 0, no3 = k > 3 ? (o3 + INV_CO[off + s3]) % 3 : 0;

        const idx = enc(ns0, ns1, ns2, ns3, no0, no1, no2, no3);
        if (table[idx] === 255) {
          table[idx] = nd;
          q[tail] = ns0 | (ns1 << 3) | (ns2 << 6) | (ns3 << 9) | (no0 << 12) | (no1 << 14) | (no2 << 16) | (no3 << 18);
          qd[tail] = nd;
          tail++;
        }
      }
    }
    return table;
  }

  function buildEdgePdb(targets) {
    const k = targets.length;
    const sizes = [0, 24, 528, 10560, 190080];
    const buf = CAN_USE_SAB ? new SharedArrayBuffer(sizes[k]) : new ArrayBuffer(sizes[k]);
    const table = new Uint8Array(buf);
    table.fill(255);

    const enc = (s0, s1, s2, s3, o0, o1, o2, o3) => {
      if (k === 1) return (s0 << 1) | o0;
      const r1 = s1 - (s1 > s0 ? 1 : 0);
      if (k === 2) return ((s0 * 11 + r1) << 2) | (o0 << 1) | o1;
      const r2 = s2 - (s2 > s0 ? 1 : 0) - (s2 > s1 ? 1 : 0);
      if (k === 3) return (((s0 * 11 + r1) * 10 + r2) << 3) | (o0 << 2) | (o1 << 1) | o2;
      const r3 = s3 - (s3 > s0 ? 1 : 0) - (s3 > s1 ? 1 : 0) - (s3 > s2 ? 1 : 0);
      return ((((s0 * 11 + r1) * 10 + r2) * 9 + r3) << 4) | (o0 << 3) | (o1 << 2) | (o2 << 1) | o3;
    };

    const ts0 = targets[0].dstSlot, to0 = targets[0].dstOri;
    const ts1 = k > 1 ? targets[1].dstSlot : 0, to1 = k > 1 ? targets[1].dstOri : 0;
    const ts2 = k > 2 ? targets[2].dstSlot : 0, to2 = k > 2 ? targets[2].dstOri : 0;
    const ts3 = k > 3 ? targets[3].dstSlot : 0, to3 = k > 3 ? targets[3].dstOri : 0;

    table[enc(ts0, ts1, ts2, ts3, to0, to1, to2, to3)] = 0;

    const q = new Int32Array(sizes[k]);
    const qd = new Uint8Array(sizes[k]);
    let head = 0, tail = 1;
    q[0] = ts0 | (ts1 << 4) | (ts2 << 8) | (ts3 << 12) | (to0 << 16) | (to1 << 17) | (to2 << 18) | (to3 << 19);
    qd[0] = 0;

    while (head < tail) {
      const pk = q[head];
      const nd = qd[head] + 1;
      head++;

      const s0 = pk & 15, s1 = (pk >>> 4) & 15, s2 = (pk >>> 8) & 15, s3 = (pk >>> 12) & 15;
      const o0 = (pk >>> 16) & 1, o1 = (pk >>> 17) & 1, o2 = (pk >>> 18) & 1, o3 = (pk >>> 19) & 1;

      for (let m = 0; m < 18; m++) {
        const off = m * 12;
        const ns0 = INV_EP[off + s0], no0 = o0 ^ INV_EO[off + s0];
        const ns1 = k > 1 ? INV_EP[off + s1] : 0, no1 = k > 1 ? (o1 ^ INV_EO[off + s1]) : 0;
        const ns2 = k > 2 ? INV_EP[off + s2] : 0, no2 = k > 2 ? (o2 ^ INV_EO[off + s2]) : 0;
        const ns3 = k > 3 ? INV_EP[off + s3] : 0, no3 = k > 3 ? (o3 ^ INV_EO[off + s3]) : 0;

        const idx = enc(ns0, ns1, ns2, ns3, no0, no1, no2, no3);
        if (table[idx] === 255) {
          table[idx] = nd;
          q[tail] = ns0 | (ns1 << 4) | (ns2 << 8) | (ns3 << 12) | (no0 << 16) | (no1 << 17) | (no2 << 18) | (no3 << 19);
          qd[tail] = nd;
          tail++;
        }
      }
    }
    return table;
  }

  /** 將受約束的角/邊塊分成最多 3 組重疊的 4 塊群組（優先將移動的塊涵蓋進每組以提高剪枝下界） */
  function makeOverlappingGroups(items) {
    if (items.length === 0) return [];
    // 移動過的塊排前面，鎖定的塊排後面
    const sorted = items.slice().sort((a, b) => {
      const ma = a.dstSlot !== a.piece || a.dstOri !== 0 ? 0 : 1;
      const mb = b.dstSlot !== b.piece || b.dstOri !== 0 ? 0 : 1;
      return ma - mb;
    });

    if (sorted.length <= 4) return [sorted];
    const groups = [];
    for (let i = 0; i < sorted.length; i += 4) {
      let g = sorted.slice(i, i + 4);
      // 若最後一組不足 4 塊，從最前面（移動塊）補滿 4 塊強化下界
      if (g.length < 4) {
        const used = new Set(g.map((x) => x.piece));
        for (const cand of sorted) {
          if (g.length >= 4) break;
          if (!used.has(cand.piece)) { g.push(cand); used.add(cand.piece); }
        }
      }
      groups.push(g);
    }
    return groups;
  }

  // =========================================================================
  // Worker 1：精準原塊模式 多核心 Work-Stealing IDA* Worker
  // =========================================================================
  function buildExactCustomWorkerSource() {
    return `
      const FACES = ['U', 'R', 'F', 'D', 'L', 'B'];
      const MOVE_NAMES = [];
      for (const f of FACES) MOVE_NAMES.push(f, f + '2', f + "'");
      const AXIS_OF_FACE = [0, 1, 2, 0, 1, 2];

      let invCP, invCO, invEP, invEO;
      let nC = 0, nE = 0;
      let cGroups = [], eGroups = [];
      const path = new Int8Array(32);

      function lookupCorner(g, cp, co) {
        const id = g.idxs, k = id.length;
        const s0 = cp[id[0]], o0 = co[id[0]];
        if (k === 1) return g.tbl[s0 * 3 + o0];
        const s1 = cp[id[1]], o1 = co[id[1]];
        const r1 = s1 - (s1 > s0 ? 1 : 0);
        if (k === 2) return g.tbl[(s0 * 7 + r1) * 9 + o0 * 3 + o1];
        const s2 = cp[id[2]], o2 = co[id[2]];
        const r2 = s2 - (s2 > s0 ? 1 : 0) - (s2 > s1 ? 1 : 0);
        if (k === 3) return g.tbl[((s0 * 7 + r1) * 6 + r2) * 27 + (o0 * 3 + o1) * 3 + o2];
        const s3 = cp[id[3]], o3 = co[id[3]];
        const r3 = s3 - (s3 > s0 ? 1 : 0) - (s3 > s1 ? 1 : 0) - (s3 > s2 ? 1 : 0);
        return g.tbl[(((s0 * 7 + r1) * 6 + r2) * 5 + r3) * 81 + ((o0 * 3 + o1) * 3 + o2) * 3 + o3];
      }

      function lookupEdge(g, ep, eo) {
        const id = g.idxs, k = id.length;
        const s0 = ep[id[0]], o0 = eo[id[0]];
        if (k === 1) return g.tbl[(s0 << 1) | o0];
        const s1 = ep[id[1]], o1 = eo[id[1]];
        const r1 = s1 - (s1 > s0 ? 1 : 0);
        if (k === 2) return g.tbl[((s0 * 11 + r1) << 2) | (o0 << 1) | o1];
        const s2 = ep[id[2]], o2 = eo[id[2]];
        const r2 = s2 - (s2 > s0 ? 1 : 0) - (s2 > s1 ? 1 : 0);
        if (k === 3) return g.tbl[(((s0 * 11 + r1) * 10 + r2) << 3) | (o0 << 2) | (o1 << 1) | o2];
        const s3 = ep[id[3]], o3 = eo[id[3]];
        const r3 = s3 - (s3 > s0 ? 1 : 0) - (s3 > s1 ? 1 : 0) - (s3 > s2 ? 1 : 0);
        return g.tbl[((((s0 * 11 + r1) * 10 + r2) * 9 + r3) << 4) | (o0 << 3) | (o1 << 2) | (o2 << 1) | o3];
      }

      function heuristic(cp, co, ep, eo) {
        let h = 0;
        for (let i = 0; i < cGroups.length; i++) {
          const v = lookupCorner(cGroups[i], cp, co);
          if (v > h) h = v;
        }
        for (let i = 0; i < eGroups.length; i++) {
          const v = lookupEdge(eGroups[i], ep, eo);
          if (v > h) h = v;
        }
        return h;
      }

      // 預先配置各深度堆疊陣列避免迴圈內 GC
      const cpStk = Array.from({ length: 24 }, () => new Uint8Array(8));
      const coStk = Array.from({ length: 24 }, () => new Uint8Array(8));
      const epStk = Array.from({ length: 24 }, () => new Uint8Array(12));
      const eoStk = Array.from({ length: 24 }, () => new Uint8Array(12));

      self.onmessage = function(e) {
        const msg = e.data;
        if (msg.type === 'init') {
          invCP = msg.invCP; invCO = msg.invCO;
          invEP = msg.invEP; invEO = msg.invEO;
          nC = msg.nC; nE = msg.nE;
          cGroups = msg.cGroups;
          eGroups = msg.eGroups;
          self.postMessage({ type: 'ready', workerId: msg.workerId });
          return;
        }

        if (msg.type === 'run-batch') {
          const { jobId, workerId, limit, tasks } = msg;
          let localNodes = 0, reportedNodes = 0, nextTick = 300000;

          function dfs(depth, rem, lastF) {
            const cp = cpStk[depth], co = coStk[depth], ep = epStk[depth], eo = eoStk[depth];
            const h = heuristic(cp, co, ep, eo);
            if (h === 0) return true;
            if (h > rem) return false;

            const ncp = cpStk[depth + 1], nco = coStk[depth + 1];
            const nep = epStk[depth + 1], neo = eoStk[depth + 1];

            for (let m = 0; m < 18; m++) {
              const f = (m / 3) | 0;
              if (lastF !== -1) {
                if (f === lastF) continue;
                if (AXIS_OF_FACE[f] === AXIS_OF_FACE[lastF] && f < lastF) continue;
              }
              localNodes++;
              if (localNodes >= nextTick) {
                const delta = localNodes - reportedNodes;
                reportedNodes = localNodes;
                nextTick = localNodes + 300000;
                self.postMessage({ type: 'tick', jobId, workerId, deltaNodes: delta });
              }

              const cOff = m * 8;
              for (let i = 0; i < nC; i++) {
                const s = cp[i];
                ncp[i] = invCP[cOff + s];
                let o = co[i] + invCO[cOff + s];
                if (o >= 3) o -= 3;
                nco[i] = o;
              }
              const eOff = m * 12;
              for (let i = 0; i < nE; i++) {
                const s = ep[i];
                nep[i] = invEP[eOff + s];
                neo[i] = eo[i] ^ invEO[eOff + s];
              }

              path[depth] = m;
              if (dfs(depth + 1, rem - 1, f)) return true;
            }
            return false;
          }

          for (let ti = 0; ti < tasks.length; ti++) {
            const t = tasks[ti];
            const plen = t.prefix.length;
            for (let i = 0; i < plen; i++) path[i] = t.prefix[i];
            cpStk[plen].set(t.cp);
            coStk[plen].set(t.co);
            epStk[plen].set(t.ep);
            eoStk[plen].set(t.eo);
            if (dfs(plen, limit - plen, t.lastF)) {
              const moves = [];
              for (let i = 0; i < limit; i++) moves.push(MOVE_NAMES[path[i]]);
              self.postMessage({ type: 'found', jobId, workerId, depth: limit, moves, deltaNodes: localNodes - reportedNodes });
              return;
            }
          }

          self.postMessage({ type: 'done', jobId, workerId, depth: limit, taskCount: tasks.length, deltaNodes: localNodes - reportedNodes });
        }
      };
    `;
  }

  // =========================================================================
  // Worker 2：僅比對貼紙顏色模式 多核心 Work-Stealing IDA* Worker
  // =========================================================================
  function buildColorCustomWorkerSource() {
    return `
      const FACES = ['U', 'R', 'F', 'D', 'L', 'B'];
      const MOVE_NAMES = [];
      for (const f of FACES) MOVE_NAMES.push(f, f + '2', f + "'");
      const AXIS_OF_FACE = [0, 1, 2, 0, 1, 2];

      let perms18Flat; // Uint8Array(18 * 54)
      let reqPos, reqCol, reqType, reqCubie; // constrained stickers
      let nReq = 0;
      const path = new Int8Array(32);
      const stStk = Array.from({ length: 24 }, () => new Uint8Array(54));

      function colorHeuristic(st) {
        let cMask = 0, eMask = 0;
        for (let i = 0; i < nReq; i++) {
          if (st[reqPos[i]] !== reqCol[i]) {
            if (reqType[i] === 0) cMask |= (1 << reqCubie[i]);
            else eMask |= (1 << reqCubie[i]);
          }
        }
        if (cMask === 0 && eMask === 0) return 0;
        let bc = 0, be = 0;
        for (let x = cMask; x; x &= x - 1) bc++;
        for (let x = eMask; x; x &= x - 1) be++;
        const hc = (bc + 3) >> 2;
        const he = (be + 3) >> 2;
        return hc > he ? hc : he;
      }

      self.onmessage = function(e) {
        const msg = e.data;
        if (msg.type === 'init') {
          perms18Flat = msg.perms18Flat;
          reqPos = msg.reqPos;
          reqCol = msg.reqCol;
          reqType = msg.reqType;
          reqCubie = msg.reqCubie;
          nReq = reqPos.length;
          self.postMessage({ type: 'ready', workerId: msg.workerId });
          return;
        }

        if (msg.type === 'run-batch') {
          const { jobId, workerId, limit, tasks } = msg;
          let localNodes = 0, reportedNodes = 0, nextTick = 250000;

          function dfs(depth, rem, lastF) {
            const st = stStk[depth];
            const h = colorHeuristic(st);
            if (h === 0) return true;
            if (h > rem) return false;

            const nst = stStk[depth + 1];
            for (let m = 0; m < 18; m++) {
              const f = (m / 3) | 0;
              if (lastF !== -1) {
                if (f === lastF) continue;
                if (AXIS_OF_FACE[f] === AXIS_OF_FACE[lastF] && f < lastF) continue;
              }
              localNodes++;
              if (localNodes >= nextTick) {
                const delta = localNodes - reportedNodes;
                reportedNodes = localNodes;
                nextTick = localNodes + 250000;
                self.postMessage({ type: 'tick', jobId, workerId, deltaNodes: delta });
              }

              const pOff = m * 54;
              for (let i = 0; i < 54; i++) nst[i] = st[perms18Flat[pOff + i]];
              path[depth] = m;
              if (dfs(depth + 1, rem - 1, f)) return true;
            }
            return false;
          }

          for (let ti = 0; ti < tasks.length; ti++) {
            const t = tasks[ti];
            const plen = t.prefix.length;
            for (let i = 0; i < plen; i++) path[i] = t.prefix[i];
            stStk[plen].set(t.st);
            if (dfs(plen, limit - plen, t.lastF)) {
              const moves = [];
              for (let i = 0; i < limit; i++) moves.push(MOVE_NAMES[path[i]]);
              self.postMessage({ type: 'found', jobId, workerId, depth: limit, moves, deltaNodes: localNodes - reportedNodes });
              return;
            }
          }

          self.postMessage({ type: 'done', jobId, workerId, depth: limit, taskCount: tasks.length, deltaNodes: localNodes - reportedNodes });
        }
      };
    `;
  }

  function getExactWorkerUrl() {
    if (!exactWorkerBlobUrl) {
      exactWorkerBlobUrl = URL.createObjectURL(
        new Blob([buildExactCustomWorkerSource()], { type: "application/javascript" })
      );
    }
    return exactWorkerBlobUrl;
  }

  function getColorWorkerUrl() {
    if (!colorWorkerBlobUrl) {
      colorWorkerBlobUrl = URL.createObjectURL(
        new Blob([buildColorCustomWorkerSource()], { type: "application/javascript" })
      );
    }
    return colorWorkerBlobUrl;
  }

  function verifyCustomMoves(moves, compiled) {
    let stIds = Array.from({ length: 54 }, (_, i) => i);
    for (const mv of moves) {
      const mIdx = MOVE_NAMES.indexOf(mv);
      if (mIdx < 0) return false;
      const p54 = PERMS18[mIdx];
      stIds = p54.map((oldIdx) => stIds[oldIdx]);
    }
    if (compiled.mode === "color") {
      for (let i = 0; i < 54; i++) {
        if (compiled.reqColor[i] !== -1 && Math.floor(stIds[i] / 9) !== compiled.reqColor[i]) {
          return false;
        }
      }
      return true;
    }
    for (const [src, dst] of compiled.directedPairs) {
      if (stIds[dst] !== src) return false;
    }
    return true;
  }

  function stop() {
    if (!activeJob) return false;
    const job = activeJob;
    activeJob = null;
    if (job.tickTimer) clearInterval(job.tickTimer);
    for (const s of job.pool) {
      if (s && s.worker) { try { s.worker.terminate(); } catch {} }
    }
    job.reject(new Error("已手動停止自訂換塊搜尋。"));
    return true;
  }

  /**
   * 執行多核心最短變化步驟求解
   */
  function solve(rules, lockedSet, options = {}) {
    const colorOnly = Boolean(options.colorOnly);
    const threads = Math.max(1, Math.min(24, Number(options.threads) || 4));
    const onProgress = options.onProgress || null;

    const compiled = compileConstraints(rules, lockedSet, colorOnly);
    if (!compiled.valid) {
      return Promise.reject(new Error(compiled.message));
    }

    if (compiled.alreadyDone) {
      return Promise.resolve({
        solution: "",
        moves: [],
        optimal: true,
        totalNodes: 0,
        usedThreads: 1,
        sourceView: "已符合條件",
      });
    }

    // 若 20 塊全約束（精準模式），直接委派給主引擎 73.5MB 16 對稱大表＋6 軸 Kociemba！
    if (compiled.mode === "exact" && compiled.fullInverseFacelets && typeof RubiksSolver !== "undefined") {
      return RubiksSolver.solve(compiled.fullInverseFacelets, {
        threads,
        onProgress,
      }).then((res) => {
        if (!verifyCustomMoves(res.moves, compiled)) {
          throw new Error("內部驗證失敗，請重試。");
        }
        return res;
      });
    }

    // === 部分約束：多核心 Work-Stealing IDA* ===
    return new Promise((resolve, reject) => {
      const jobId = ++jobSeq;
      const startedAt = Date.now();

      if (compiled.mode === "exact") {
        // 1. 建置本次專屬動態 4-角 / 4-邊精確剪枝表 (~20-50ms)
        const cItems = Array.from(compiled.cReq.entries()).map(([piece, v]) => ({
          piece, dstSlot: v.dstSlot, dstOri: v.dstOri,
        }));
        const eItems = Array.from(compiled.eReq.entries()).map(([piece, v]) => ({
          piece, dstSlot: v.dstSlot, dstOri: v.dstOri,
        }));

        const cPieceIdx = new Map(cItems.map((x, i) => [x.piece, i]));
        const ePieceIdx = new Map(eItems.map((x, i) => [x.piece, i]));

        const cGroups = makeOverlappingGroups(cItems).map((grp) => ({
          idxs: grp.map((x) => cPieceIdx.get(x.piece)),
          tbl: buildCornerPdb(grp),
        }));
        const eGroups = makeOverlappingGroups(eItems).map((grp) => ({
          idxs: grp.map((x) => ePieceIdx.get(x.piece)),
          tbl: buildEdgePdb(grp),
        }));

        const initCP = Uint8Array.from(cItems.map((x) => x.piece));
        const initCO = new Uint8Array(cItems.length);
        const initEP = Uint8Array.from(eItems.map((x) => x.piece));
        const initEO = new Uint8Array(eItems.length);

        const lookupC = (g, cp, co) => {
          const id = g.idxs, k = id.length;
          const s0 = cp[id[0]], o0 = co[id[0]];
          if (k === 1) return g.tbl[s0 * 3 + o0];
          const s1 = cp[id[1]], o1 = co[id[1]], r1 = s1 - (s1 > s0 ? 1 : 0);
          if (k === 2) return g.tbl[(s0 * 7 + r1) * 9 + o0 * 3 + o1];
          const s2 = cp[id[2]], o2 = co[id[2]], r2 = s2 - (s2 > s0 ? 1 : 0) - (s2 > s1 ? 1 : 0);
          if (k === 3) return g.tbl[((s0 * 7 + r1) * 6 + r2) * 27 + (o0 * 3 + o1) * 3 + o2];
          const s3 = cp[id[3]], o3 = co[id[3]], r3 = s3 - (s3 > s0 ? 1 : 0) - (s3 > s1 ? 1 : 0) - (s3 > s2 ? 1 : 0);
          return g.tbl[(((s0 * 7 + r1) * 6 + r2) * 5 + r3) * 81 + ((o0 * 3 + o1) * 3 + o2) * 3 + o3];
        };

        const lookupE = (g, ep, eo) => {
          const id = g.idxs, k = id.length;
          const s0 = ep[id[0]], o0 = eo[id[0]];
          if (k === 1) return g.tbl[(s0 << 1) | o0];
          const s1 = ep[id[1]], o1 = eo[id[1]], r1 = s1 - (s1 > s0 ? 1 : 0);
          if (k === 2) return g.tbl[((s0 * 11 + r1) << 2) | (o0 << 1) | o1];
          const s2 = ep[id[2]], o2 = eo[id[2]], r2 = s2 - (s2 > s0 ? 1 : 0) - (s2 > s1 ? 1 : 0);
          if (k === 3) return g.tbl[(((s0 * 11 + r1) * 10 + r2) << 3) | (o0 << 2) | (o1 << 1) | o2];
          const s3 = ep[id[3]], o3 = eo[id[3]], r3 = s3 - (s3 > s0 ? 1 : 0) - (s3 > s1 ? 1 : 0) - (s3 > s2 ? 1 : 0);
          return g.tbl[((((s0 * 11 + r1) * 10 + r2) * 9 + r3) << 4) | (o0 << 3) | (o1 << 2) | (o2 << 1) | o3];
        };

        const heur = (cp, co, ep, eo) => {
          let h = 0;
          for (const g of cGroups) { const v = lookupC(g, cp, co); if (v > h) h = v; }
          for (const g of eGroups) { const v = lookupE(g, ep, eo); if (v > h) h = v; }
          return h;
        };

        const hStart = Math.max(1, heur(initCP, initCO, initEP, initEO));

        // 產生精確子樹任務佇列
        const genTasks = (limit) => {
          const splitD = limit <= 2 ? 1 : (limit <= 10 ? 2 : 3);
          const tasks = [];
          const pref = [];
          function expand(d, lastF, cp, co, ep, eo) {
            if (d === splitD) {
              tasks.push({ prefix: pref.slice(), lastF, cp, co, ep, eo });
              return;
            }
            const remAfter = limit - d - 1;
            for (let m = 0; m < 18; m++) {
              const f = (m / 3) | 0;
              if (lastF !== -1) {
                if (f === lastF) continue;
                if (AXIS_OF_FACE[f] === AXIS_OF_FACE[lastF] && f < lastF) continue;
              }
              const ncp = new Uint8Array(cp.length), nco = new Uint8Array(co.length);
              const nep = new Uint8Array(ep.length), neo = new Uint8Array(eo.length);
              const cOff = m * 8, eOff = m * 12;
              for (let i = 0; i < cp.length; i++) {
                ncp[i] = INV_CP[cOff + cp[i]];
                nco[i] = (co[i] + INV_CO[cOff + cp[i]]) % 3;
              }
              for (let i = 0; i < ep.length; i++) {
                nep[i] = INV_EP[eOff + ep[i]];
                neo[i] = eo[i] ^ INV_EO[eOff + ep[i]];
              }
              if (heur(ncp, nco, nep, neo) > remAfter) continue;
              pref.push(m);
              expand(d + 1, f, ncp, nco, nep, neo);
              pref.pop();
            }
          }
          expand(0, -1, initCP, initCO, initEP, initEO);
          return tasks;
        };

        launchMultiCorePool({
          jobId, startedAt, threads, hStart, genTasks, compiled, onProgress, resolve, reject,
          workerUrl: getExactWorkerUrl(),
          initPayload: (workerId) => ({
            type: "init", workerId,
            invCP: INV_CP, invCO: INV_CO, invEP: INV_EP, invEO: INV_EO,
            nC: cItems.length, nE: eItems.length,
            cGroups, eGroups,
          }),
          label: `${threads} 核動態 PDB 精確窮舉`,
        });
      } else {
        // === 僅比對顏色模式 ===
        const perms18Flat = new Uint8Array(18 * 54);
        for (let m = 0; m < 18; m++) perms18Flat.set(PERMS18[m], m * 54);

        const posArr = [], colArr = [], typeArr = [], cubieArr = [];
        for (let i = 0; i < 54; i++) {
          if (compiled.reqColor[i] !== -1) {
            const info = STICKER_INFO[i];
            posArr.push(i);
            colArr.push(compiled.reqColor[i]);
            typeArr.push(info.type === "C" ? 0 : 1);
            cubieArr.push(info.slot);
          }
        }
        const reqPos = Uint8Array.from(posArr);
        const reqCol = Uint8Array.from(colArr);
        const reqType = Uint8Array.from(typeArr);
        const reqCubie = Uint8Array.from(cubieArr);

        const initSt = new Uint8Array(54);
        for (let i = 0; i < 54; i++) initSt[i] = Math.floor(i / 9);

        const colorHeur = (st) => {
          let cM = 0, eM = 0;
          for (let i = 0; i < reqPos.length; i++) {
            if (st[reqPos[i]] !== reqCol[i]) {
              if (reqType[i] === 0) cM |= (1 << reqCubie[i]);
              else eM |= (1 << reqCubie[i]);
            }
          }
          if (!cM && !eM) return 0;
          let bc = 0, be = 0;
          for (let x = cM; x; x &= x - 1) bc++;
          for (let x = eM; x; x &= x - 1) be++;
          return Math.max((bc + 3) >> 2, (be + 3) >> 2);
        };

        const hStart = Math.max(1, colorHeur(initSt));

        const genTasks = (limit) => {
          const splitD = limit <= 2 ? 1 : (limit <= 8 ? 2 : 3);
          const tasks = [];
          const pref = [];
          function expand(d, lastF, st) {
            if (d === splitD) {
              tasks.push({ prefix: pref.slice(), lastF, st });
              return;
            }
            const remAfter = limit - d - 1;
            for (let m = 0; m < 18; m++) {
              const f = (m / 3) | 0;
              if (lastF !== -1) {
                if (f === lastF) continue;
                if (AXIS_OF_FACE[f] === AXIS_OF_FACE[lastF] && f < lastF) continue;
              }
              const nst = new Uint8Array(54);
              const pOff = m * 54;
              for (let i = 0; i < 54; i++) nst[i] = st[perms18Flat[pOff + i]];
              if (colorHeur(nst) > remAfter) continue;
              pref.push(m);
              expand(d + 1, f, nst);
              pref.pop();
            }
          }
          expand(0, -1, initSt);
          return tasks;
        };

        launchMultiCorePool({
          jobId, startedAt, threads, hStart, genTasks, compiled, onProgress, resolve, reject,
          workerUrl: getColorWorkerUrl(),
          initPayload: (workerId) => ({
            type: "init", workerId,
            perms18Flat, reqPos, reqCol, reqType, reqCubie,
          }),
          label: `${threads} 核顏色比對精確窮舉`,
        });
      }
    });
  }

  function launchMultiCorePool(cfg) {
    const { jobId, startedAt, threads, hStart, genTasks, compiled, onProgress, resolve, reject, workerUrl, initPayload, label } = cfg;

    const job = {
      id: jobId,
      startedAt,
      threads,
      pool: [],
      depth: hStart,
      lowerBound: hStart,
      tasks: [],
      cursor: 0,
      completed: 0,
      totalTasks: 0,
      batchSize: 6,
      totalNodes: 0,
      speedSamples: [{ t: Date.now(), n: 0 }],
      tickTimer: null,
      resolve,
      reject,
    };
    activeJob = job;

    function computeSpeed() {
      const now = Date.now();
      job.speedSamples.push({ t: now, n: job.totalNodes });
      while (job.speedSamples.length > 2 && now - job.speedSamples[0].t > 1600) job.speedSamples.shift();
      const first = job.speedSamples[0];
      const dt = (now - first.t) / 1000;
      return dt < 0.15 ? 0 : Math.max(0, Math.round((job.totalNodes - first.n) / dt));
    }

    function emitProgress() {
      if (!onProgress || activeJob !== job) return;
      const readyCount = job.pool.filter((s) => s.ready).length;
      const roles = [];
      for (let i = 0; i < readyCount; i++) roles.push("I");
      while (roles.length < threads) roles.push("boot");
      onProgress({
        lowerBound: job.lowerBound,
        idaDepth: job.depth,
        totalTasks: job.totalTasks,
        completedTasks: job.completed,
        totalNodes: job.totalNodes,
        nodesPerSec: computeSpeed(),
        activeK: 0,
        activeI: readyCount,
        useMega: false,
        coreRoles: roles,
        elapsedMs: Date.now() - startedAt,
      });
    }

    function cleanup() {
      if (job.tickTimer) clearInterval(job.tickTimer);
      for (const s of job.pool) {
        if (s && s.worker) { try { s.worker.terminate(); } catch {} }
      }
      job.pool = [];
    }

    function feed(slot) {
      if (activeJob !== job || !slot.ready || slot.busy) return;
      if (job.cursor >= job.tasks.length) return;
      const batch = job.tasks.slice(job.cursor, job.cursor + job.batchSize);
      job.cursor += batch.length;
      slot.busy = true;
      slot.worker.postMessage({ type: "run-batch", jobId, workerId: slot.workerId, limit: job.depth, tasks: batch });
    }

    function startDepth(limit) {
      while (limit <= 20) {
        const tasks = genTasks(limit);
        if (tasks.length === 0) {
          job.lowerBound = limit + 1;
          limit++;
          continue;
        }
        job.depth = limit;
        job.lowerBound = limit;
        job.tasks = tasks;
        job.cursor = 0;
        job.completed = 0;
        job.totalTasks = tasks.length;
        job.batchSize = limit <= 7 ? 12 : (limit <= 10 ? 5 : 1);
        emitProgress();
        for (const s of job.pool) feed(s);
        return;
      }
      cleanup();
      activeJob = null;
      reject(new Error("在 20 步以內找不到符合條件的解法，請確認條件是否物理可行。"));
    }

    for (let i = 0; i < threads; i++) {
      const w = new Worker(workerUrl);
      const slot = { workerId: i, worker: w, ready: false, busy: false };
      job.pool.push(slot);

      w.onmessage = (e) => {
        if (activeJob !== job) return;
        const msg = e.data;
        if (msg.type === "ready") {
          slot.ready = true;
          feed(slot);
          return;
        }
        if (msg.jobId !== jobId) return;
        if (msg.deltaNodes > 0) job.totalNodes += msg.deltaNodes;

        if (msg.type === "found") {
          if (verifyCustomMoves(msg.moves, compiled)) {
            const totalNodes = job.totalNodes;
            cleanup();
            activeJob = null;
            resolve({
              solution: msg.moves.join(" "),
              moves: msg.moves,
              optimal: true,
              initialLen: msg.moves.length,
              lowerBound: msg.moves.length,
              sourceView: label,
              totalNodes,
              usedThreads: threads,
              usedMega: false,
            });
          }
          return;
        }

        if (msg.type === "done") {
          slot.busy = false;
          if (msg.depth === job.depth) {
            job.completed += msg.taskCount;
            if (job.cursor < job.tasks.length) {
              feed(slot);
            } else if (job.completed >= job.totalTasks) {
              startDepth(job.depth + 1);
            }
          }
        }
      };

      w.onerror = () => { slot.ready = false; slot.busy = false; };
      w.postMessage(initPayload(i));
    }

    job.tickTimer = setInterval(emitProgress, 200);
    startDepth(hStart);
  }

  return {
    LOCAL_TO_SLOT8,
    SLOT8_TO_LOCAL,
    SLOT8_LABEL,
    SLOT8_SHORT,
    FACE_CN,
    formatStickerName,
    faceSlot8ToGlobal,
    getStickerInfo,
    compileConstraints,
    solve,
    stop,
  };
})();
