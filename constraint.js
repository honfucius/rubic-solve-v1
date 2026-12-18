/**
 * constraint.js
 * 「誰跟誰換、誰跟誰不能動」變化最短步驟規劃模組
 * 1. 支援「塊層級（角塊／邊塊）」與「貼紙格層級（1~54 格）」兩種直覺設定：
 *    - 誰跟誰換：可選兩個角塊交換、兩個邊塊交換，或兩格貼紙互換
 *    - 誰不能動：可鎖定指定角塊／邊塊位置不變，或鎖定指定貼紙格不變
 * 2. 自動產生目標方塊狀態，驗證是否符合物理合法性，並透過求解引擎算出最短變化步驟
 * 3. 支援「僅用允許轉動面（例如排除某些面）」的受限最短步數搜尋（BFS / 剪枝 IDA*）
 */
const RubiksConstraint = (() => {
  const FACES = ["U", "R", "F", "D", "L", "B"];
  const SOLVED = "UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB";
  const FACE_CN = { U: "白", R: "紅", F: "綠", D: "黃", L: "橘", B: "藍" };

  // 8 個角塊槽位（每組 3 個面塊索引，依基準方位 U/D 在前、順時針排列）
  const CORNER_SLOTS = [
    { id: "C0", name: "白紅綠角", facelets: [8, 9, 20],  defaultCol: ["U", "R", "F"] },
    { id: "C1", name: "白綠橘角", facelets: [6, 18, 38], defaultCol: ["U", "F", "L"] },
    { id: "C2", name: "白橘藍角", facelets: [0, 36, 47], defaultCol: ["U", "L", "B"] },
    { id: "C3", name: "白藍紅角", facelets: [2, 45, 11], defaultCol: ["U", "B", "R"] },
    { id: "C4", name: "黃綠紅角", facelets: [29, 26, 15], defaultCol: ["D", "F", "R"] },
    { id: "C5", name: "黃橘綠角", facelets: [27, 44, 24], defaultCol: ["D", "L", "F"] },
    { id: "C6", name: "黃藍橘角", facelets: [33, 53, 42], defaultCol: ["D", "B", "L"] },
    { id: "C7", name: "黃紅藍角", facelets: [35, 17, 51], defaultCol: ["D", "R", "B"] },
  ];

  // 12 個邊塊槽位（每組 2 個面塊索引）
  const EDGE_SLOTS = [
    { id: "E0", name: "白紅邊", facelets: [5, 10],  defaultCol: ["U", "R"] },
    { id: "E1", name: "白綠邊", facelets: [7, 19],  defaultCol: ["U", "F"] },
    { id: "E2", name: "白橘邊", facelets: [3, 37],  defaultCol: ["U", "L"] },
    { id: "E3", name: "白藍邊", facelets: [1, 46],  defaultCol: ["U", "B"] },
    { id: "E4", name: "黃紅邊", facelets: [32, 16], defaultCol: ["D", "R"] },
    { id: "E5", name: "黃綠邊", facelets: [28, 25], defaultCol: ["D", "F"] },
    { id: "E6", name: "黃橘邊", facelets: [30, 43], defaultCol: ["D", "L"] },
    { id: "E7", name: "黃藍邊", facelets: [34, 52], defaultCol: ["D", "B"] },
    { id: "E8", name: "綠紅邊", facelets: [23, 12], defaultCol: ["F", "R"] },
    { id: "E9", name: "綠橘邊", facelets: [21, 41], defaultCol: ["F", "L"] },
    { id: "E10", name: "藍橘邊", facelets: [50, 39], defaultCol: ["B", "L"] },
    { id: "E11", name: "藍紅邊", facelets: [48, 14], defaultCol: ["B", "R"] },
  ];

  // 6 面順時針 90° 置換表 (URFDLB)
  const MOVE_PERMS_54 = {
    U: [6,3,0,7,4,1,8,5,2,45,46,47,12,13,14,15,16,17,9,10,11,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,18,19,20,39,40,41,42,43,44,36,37,38,48,49,50,51,52,53],
    R: [0,1,20,3,4,23,6,7,26,15,12,9,16,13,10,17,14,11,18,19,29,21,22,32,24,25,35,27,28,51,30,31,48,33,34,45,36,37,38,39,40,41,42,43,44,8,46,47,5,49,50,2,52,53],
    F: [0,1,2,3,4,5,44,41,38,6,10,11,7,13,14,8,16,17,24,21,18,25,22,19,26,23,20,15,12,9,30,31,32,33,34,35,36,37,27,39,40,28,42,43,29,45,46,47,48,49,50,51,52,53],
    D: [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,24,25,26,18,19,20,21,22,23,42,43,44,33,30,27,34,31,28,35,32,29,36,37,38,39,40,41,51,52,53,45,46,47,48,49,50,15,16,17],
    L: [53,1,2,50,4,5,47,7,8,9,10,11,12,13,14,15,16,17,0,19,20,3,22,23,6,25,26,18,28,29,21,31,32,24,34,35,42,39,36,43,40,37,44,41,38,45,46,33,48,49,30,51,52,27],
    B: [11,14,17,3,4,5,6,7,8,9,10,35,12,13,34,15,16,33,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,36,39,42,2,37,38,1,40,41,0,43,44,51,48,45,52,49,46,53,50,47],
  };

  function applyPerm54(str, perm) {
    let out = "";
    for (let i = 0; i < 54; i++) out += str[perm[i]];
    return out;
  }

  /** 取得某個槽位目前的顏色陣列 */
  function getSlotColors(stateArr, slot) {
    return slot.facelets.map((idx) => stateArr[idx]);
  }

  /** 將顏色陣列寫入某個槽位 */
  function setSlotColors(stateArr, slot, cols) {
    for (let i = 0; i < slot.facelets.length; i++) {
      stateArr[slot.facelets[i]] = cols[i];
    }
  }

  /**
   * 根據起始盤面與規則建立目標盤面
   * @param {string} startStr - 54 字元起始盤面
   * @param {{
   *   swaps: Array<{ type: 'corner'|'edge'|'sticker', a: number, b: number, keepTwist?: boolean }>,
   *   lockedPieces: string[],   // e.g. ['C0', 'E1']
   *   lockedStickers: number[]  // 0..53 貼紙索引
   * }} rules
   */
  function buildTargetState(startStr, rules) {
    const swaps = rules.swaps || [];
    const lockedPieces = new Set(rules.lockedPieces || []);
    const lockedStickers = new Set(rules.lockedStickers || []);

    if (swaps.length === 0 && lockedStickers.size === 0) {
      return { ok: false, message: "請先至少設定一組「誰跟誰換」或「鎖定不能動的貼紙」。" };
    }

    const nextArr = startStr.split("");
    const movedStickerSet = new Set();

    for (const sw of swaps) {
      if (sw.type === "corner") {
        const sA = CORNER_SLOTS[sw.a];
        const sB = CORNER_SLOTS[sw.b];
        if (!sA || !sB || sw.a === sw.b) {
          return { ok: false, message: "角塊交換選擇無效，請選擇兩個不同的角塊。" };
        }
        const colsA = getSlotColors(nextArr, sA);
        const colsB = getSlotColors(nextArr, sB);

        // 若 keepTwist 為 true，將移入槽位的顏色對齊該槽位的 U/D 基準方向
        const alignCorner = (cols, targetSlot) => {
          if (!sw.keepTwist) return cols;
          const udIdx = cols.findIndex((c) => c === targetSlot.defaultCol[0] || c === (targetSlot.defaultCol[0] === "U" ? "D" : "U"));
          if (udIdx <= 0) return cols;
          return cols.slice(udIdx).concat(cols.slice(0, udIdx));
        };

        setSlotColors(nextArr, sA, alignCorner(colsB, sA));
        setSlotColors(nextArr, sB, alignCorner(colsA, sB));
        sA.facelets.forEach((idx) => movedStickerSet.add(idx));
        sB.facelets.forEach((idx) => movedStickerSet.add(idx));
      } else if (sw.type === "edge") {
        const sA = EDGE_SLOTS[sw.a];
        const sB = EDGE_SLOTS[sw.b];
        if (!sA || !sB || sw.a === sw.b) {
          return { ok: false, message: "邊塊交換選擇無效，請選擇兩個不同的邊塊。" };
        }
        const colsA = getSlotColors(nextArr, sA);
        const colsB = getSlotColors(nextArr, sB);
        setSlotColors(nextArr, sA, sw.keepTwist ? [colsB[0], colsB[1]] : colsB);
        setSlotColors(nextArr, sB, sw.keepTwist ? [colsA[0], colsA[1]] : colsA);
        sA.facelets.forEach((idx) => movedStickerSet.add(idx));
        sB.facelets.forEach((idx) => movedStickerSet.add(idx));
      } else if (sw.type === "sticker") {
        if (sw.a === sw.b || sw.a < 0 || sw.a > 53 || sw.b < 0 || sw.b > 53) {
          return { ok: false, message: "貼紙交換選擇無效，請選擇兩個不同的方格。" };
        }
        const tmp = nextArr[sw.a];
        nextArr[sw.a] = nextArr[sw.b];
        nextArr[sw.b] = tmp;
        movedStickerSet.add(sw.a);
        movedStickerSet.add(sw.b);
      }
    }

    // 檢查「誰不能動」是否與「誰跟誰換」衝突
    for (const pid of lockedPieces) {
      const slot = [...CORNER_SLOTS, ...EDGE_SLOTS].find((s) => s.id === pid);
      if (slot && slot.facelets.some((fIdx) => movedStickerSet.has(fIdx))) {
        return {
          ok: false,
          message: `條件衝突：「${slot.name}」被設為不能動，但又參與了交換！`,
        };
      }
    }
    for (const idx of lockedStickers) {
      if (movedStickerSet.has(idx)) {
        return {
          ok: false,
          message: `條件衝突：第 ${idx + 1} 格被設為不能動，但又參與了交換！`,
        };
      }
    }

    const targetStr = nextArr.join("");
    if (targetStr === startStr) {
      return { ok: false, message: "目標狀態與目前盤面完全相同，無需轉動（0 步）。" };
    }

    // 驗證目標盤面在物理上是否可透過合法轉動達成
    const validCheck = RubiksSolver.validateFaceletString(targetStr);
    if (!validCheck.valid) {
      return {
        ok: false,
        message: `此交換組合在物理上無法達成：${validCheck.message}（提示：單獨交換兩塊會改變置換奇偶性，通常需搭配另一組交換或三循環）。`,
      };
    }

    // 計算「誰不能動」的精確保持清單（用於限制允許轉動面或提示）
    const forbiddenFaces = new Set();
    for (const pid of lockedPieces) {
      const slot = [...CORNER_SLOTS, ...EDGE_SLOTS].find((s) => s.id === pid);
      if (!slot) continue;
      // 若某個面包含被鎖定塊，且該面轉動會移動該塊，則該面不可轉動
      for (const f of FACES) {
        const perm = MOVE_PERMS_54[f];
        const movesLocked = slot.facelets.some((fIdx) => perm[fIdx] !== fIdx);
        if (movesLocked) forbiddenFaces.add(f);
      }
    }
    for (const idx of lockedStickers) {
      for (const f of FACES) {
        if (MOVE_PERMS_54[f][idx] !== idx) forbiddenFaces.add(f);
      }
    }

    const allowedFaces = FACES.filter((f) => !forbiddenFaces.has(f));
    const lockedCount = lockedPieces.size + lockedStickers.size;

    return {
      ok: true,
      targetStr,
      allowedFaces,
      forbiddenFaces: [...forbiddenFaces],
      hasStrictFaceLock: lockedCount > 0 && allowedFaces.length < 6,
    };
  }

  /**
   * 當使用者鎖定了某些方塊導致部分面不能轉動時，使用受限轉動集 BFS/IDDFS 找最短步驟
   */
  function solveRestricted(startStr, targetStr, allowedFaces) {
    if (!allowedFaces || allowedFaces.length === 0) {
      return { ok: false, message: "被鎖定的方塊限制了所有 6 個面，沒有任何可執行的轉動！" };
    }

    const moves = [];
    for (const f of allowedFaces) {
      const p1 = MOVE_PERMS_54[f];
      const p2 = p1.map((_, i) => p1[p1[i]]);
      const p3 = p1.map((_, i) => p1[p2[i]]);
      moves.push({ name: f, f, perm: p1 });
      moves.push({ name: f + "2", f, perm: p2 });
      moves.push({ name: f + "'", f, perm: p3 });
    }

    // 雙向 BFS（最多 14 步，適合受限子群）
    if (startStr === targetStr) return { ok: true, moves: [], solution: "" };

    const fwdMap = new Map([[startStr, []]]);
    const bwdMap = new Map([[targetStr, []]]);
    let fwdFront = [startStr];
    let bwdFront = [targetStr];

    const invName = (m) => (m.length === 1 ? m + "'" : m[1] === "'" ? m[0] : m);

    for (let step = 1; step <= 14; step++) {
      // 擴展較小的一側
      if (fwdFront.length <= bwdFront.length) {
        const nextF = [];
        for (const st of fwdFront) {
          const prevPath = fwdMap.get(st);
          for (const mv of moves) {
            const nst = applyPerm54(st, mv.perm);
            if (bwdMap.has(nst)) {
              const full = prevPath.concat(mv.name, bwdMap.get(nst).slice().reverse().map(invName));
              return { ok: true, moves: full, solution: full.join(" ") };
            }
            if (!fwdMap.has(nst)) {
              fwdMap.set(nst, prevPath.concat(mv.name));
              nextF.push(nst);
            }
          }
        }
        fwdFront = nextF;
        if (fwdFront.length === 0) break;
      } else {
        const nextB = [];
        for (const st of bwdFront) {
          const prevPath = bwdMap.get(st);
          for (const mv of moves) {
            const nst = applyPerm54(st, mv.perm);
            if (fwdMap.has(nst)) {
              const full = fwdMap.get(nst).concat(invName(mv.name), prevPath.slice().reverse().map(invName));
              return { ok: true, moves: full, solution: full.join(" ") };
            }
            if (!bwdMap.has(nst)) {
              bwdMap.set(nst, prevPath.concat(mv.name));
              nextB.push(nst);
            }
          }
        }
        bwdFront = nextB;
        if (bwdFront.length === 0) break;
      }
    }

    return {
      ok: false,
      message: `在僅轉動「${allowedFaces.join("、")}」面的嚴格限制下，14 步內找不到可行路徑（建議改用完整 6 面求解，或放寬鎖定條件）。`,
    };
  }

  /** 取得某個槽位目前顯示的顏色（供 UI 預覽） */
  function getPieceSummary(stateStr, pieceId) {
    const arr = stateStr.split("");
    const slot = [...CORNER_SLOTS, ...EDGE_SLOTS].find((s) => s.id === pieceId);
    if (!slot) return "";
    return slot.facelets.map((i) => FACE_CN[arr[i]] || arr[i]).join("");
  }

  return {
    CORNER_SLOTS,
    EDGE_SLOTS,
    buildTargetState,
    solveRestricted,
    getPieceSummary,
  };
})();
