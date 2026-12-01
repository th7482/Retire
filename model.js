// 純函式模型（無 DOM）：蒙地卡羅模擬、百分位、重新預測、情境比較
export const DEFAULTS = {
  plan: 10000, init: 100000, start: '', age: 42, ret: 65, eq: 80,
  laborIns: 28487, laborInsAge: 65, laborPension: 14628, laborPensionAge: 65,
  expense: 50000, inflation: 0.02,
};

export const mAdd = (ym, k) => {
  let [y, m] = ym.split('-').map(Number); m += k; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1;
  return y + '-' + String(m).padStart(2, '0');
};
export const mDiff = (a, b) => {
  const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
};

// 可重現的亂數
export function mulberry32(seed) {
  let a = seed | 0;
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/**
 * 蒙地卡羅模擬（名目金額）。
 * 回傳陣列索引 j 對應月份索引 startIndex + j；j=0 即起點本身。
 * finalOnly=true 時只回傳 finals（排序後的期末值），速度較快。
 */
export function simulate(s, { startValue = s.init, startIndex = 0, paths = 2000, seed = 20261201, finalOnly = false } = {}) {
  const n = Math.max(12, Math.round((s.ret - s.age) * 12));
  const len = Math.max(1, n - startIndex);
  const rnd = mulberry32(seed);
  const nrm = () => Math.sqrt(-2 * Math.log(rnd() || 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const em = .07 / 12, es = .16 / Math.sqrt(12), bm = .035 / 12, bs = .06 / Math.sqrt(12);
  const c = .1, cc = Math.sqrt(1 - c * c), fee = .005 / 12, eq0 = s.eq / 100;
  const cols = finalOnly ? null : Array.from({ length: len }, () => new Float64Array(paths));
  const finals = new Float64Array(paths);
  for (let p = 0; p < paths; p++) {
    let w = startValue;
    // startIndex=0：第 0 個月也要投入並承擔報酬；否則 j=0 就是已知的起點市值
    const j0 = startIndex === 0 ? 0 : 1;
    if (cols && j0 === 1) cols[0][p] = w;
    for (let j = j0; j < len; j++) {
      const i = startIndex + j, left = (n - i) / 12;
      // 退休前 10 年股票比重線性下降最多 20 個百分點
      const e = left < 10 ? Math.max(eq0 - .2 * (1 - left / 10), 0) : eq0;
      const z1 = nrm(), z2 = c * z1 + cc * nrm();
      w = w * (1 + e * (em + es * z1) + (1 - e) * (bm + bs * z2) - fee) + s.plan;
      if (cols) cols[j][p] = w;
    }
    finals[p] = w;
  }
  const q = (arr, f) => arr[Math.min(arr.length - 1, Math.floor(f * arr.length))];
  if (finalOnly) { finals.sort(); return { n, finals }; }
  const p10 = [], p50 = [], p90 = [];
  for (const col of cols) { col.sort(); p10.push(q(col, .1)); p50.push(q(col, .5)); p90.push(q(col, .9)); }
  return { n, start: startIndex, cols, p10, p50, p90 };
}

// 某月份索引 i 的數值 v 位於預測的第幾百分位（0–100）
export function percentile(sim, i, v) {
  if (!sim) return null;
  const j = i - (sim.start || 0);
  if (j < 0 || j >= sim.cols.length) return null;
  const col = sim.cols[j];
  let lo = 0, hi = col.length;
  while (lo < hi) { const m = lo + hi >> 1; col[m] < v ? lo = m + 1 : hi = m; }
  return Math.round(lo / col.length * 100);
}

// 以最新一筆有市值的紀錄為起點重新預測
export function reforecast(s, recs) {
  const n = Math.max(12, Math.round((s.ret - s.age) * 12));
  const withV = recs.filter(r => r.v != null).sort((a, b) => a.m < b.m ? -1 : 1);
  const last = withV[withV.length - 1];
  if (!last) return null;
  const idx = mDiff(s.start, last.m);
  if (idx < 0 || idx >= n - 1) return null;
  const sim = simulate(s, { startValue: last.v, startIndex: idx, paths: 1000 });
  return { start: idx, m: last.m, p10: sim.p10, p50: sim.p50, p90: sim.p90 };
}

// 退休年齡 R 時所需的退休金（今日幣值）
export function needNestEgg(s, R) {
  const inf = s.inflation;
  const ins = s.laborIns;                                        // 勞保視為已是今日幣值
  const pen = s.laborPension / Math.pow(1 + inf, Math.max(0, s.laborPensionAge - s.age)); // 勞退為請領年齡的名目金額
  const gap = Math.max(0, s.expense - ins - pen);               // 兩者都開始領之後的長期缺口
  // 空窗期：退休後到各自請領年齡之前，少領的部分要自己補
  const bridge = Math.max(0, s.laborInsAge - R) * 12 * ins + Math.max(0, s.laborPensionAge - R) * 12 * pen;
  return { need: gap * 12 / 0.04 + bridge, gap, ins, pen, bridge };
}

export const CANDIDATES = [5000, 10000, 15000, 20000, 25000, 30000, 35000, 40000];

// 情境比較：各候選月投入達成需求的機率
export function scenarios(s, ages = [60, 65]) {
  return ages.map(R => {
    if (R <= s.age) return { R, na: true };
    const nest = needNestEgg(s, R);
    const deflate = Math.pow(1 + s.inflation, R - s.age);
    const probs = CANDIDATES.map(c => {
      const { finals } = simulate({ ...s, ret: R, plan: c }, { paths: 500, finalOnly: true, seed: 777 });
      let ok = 0;
      for (const f of finals) if (f / deflate >= nest.need) ok++;
      return ok / finals.length;
    });
    const pick = t => { const k = probs.findIndex(p => p >= t); return k < 0 ? null : CANDIDATES[k]; };
    return { R, ...nest, probs, c70: pick(.7), c90: pick(.9) };
  });
}

/* ---------- 定期定額推算（純函式） ---------- */
export const AUTO_DEFAULTS = { enabled: true, day: 10, amounts: { '009826': 16000, '00865B': 4000 }, feeRate: 0.1425, feeDiscount: 1.0, feeMin: 1 };

// history: {code: {'YYYY-MM-DD': close}}；base: {asOf, shares}；回傳依日期排序的買進清單
export function derivePurchases(auto, base, history) {
  const out = [];
  if (!auto || !auto.enabled || !base || !/^\d{4}-\d{2}-\d{2}$/.test(base.asOf || '')) return out;
  let latest = '';
  for (const d of Object.values(history || {})) for (const k of Object.keys(d || {})) if (k > latest) latest = k;
  if (!latest) return out;
  const day = String(Math.min(28, Math.max(1, Math.floor(auto.day) || 1))).padStart(2, '0');
  const dates = {};
  for (const c of Object.keys(auto.amounts || {})) dates[c] = Object.keys(history?.[c] || {}).sort();
  const last = latest.slice(0, 7);
  for (let ym = base.asOf.slice(0, 7); ym <= last; ym = mAdd(ym, 1)) {
    const target = `${ym}-${day}`;
    for (const code of Object.keys(auto.amounts || {})) {
      const amount = Number(auto.amounts[code]);
      if (!(amount > 0)) continue;
      const date = dates[code].find(d => d >= target);
      if (!date || date <= base.asOf) continue; // 尚無資料（未來）或早於核對日
      const close = history[code][date];
      if (!(close > 0)) continue;
      const fee = Math.max(Number(auto.feeMin) || 0, Math.round(amount * (Number(auto.feeRate) || 0) / 100 * (Number(auto.feeDiscount) || 0)));
      const shares = Math.max(0, Math.floor((amount - fee) / close + 1e-9));
      out.push({ ym, date, code, close, shares, fee, cost: shares * close + fee });
    }
  }
  return out.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.code < b.code ? -1 : 1);
}

export function estimateHoldings(base, purchases) {
  const h = { ...(base?.shares || {}) };
  for (const p of purchases) h[p.code] = (Number(h[p.code]) || 0) + p.shares;
  return h;
}

// 每個扣款月份一筆：{m, a, v}；v = 該月買進後的持股 × 當日收盤
export function autoRecords(base, purchases, history) {
  const hold = { ...(base?.shares || {}) }, byM = new Map();
  for (const p of purchases) { if (!byM.has(p.ym)) byM.set(p.ym, []); byM.get(p.ym).push(p); }
  const closeAt = (code, date) => {
    let best = null;
    for (const k of Object.keys(history?.[code] || {})) if (k <= date && (best === null || k > best)) best = k;
    return best ? history[code][best] : 0;
  };
  return [...byM.keys()].sort().map(m => {
    const ps = byM.get(m), ref = ps.reduce((x, p) => p.date > x ? p.date : x, '');
    for (const p of ps) hold[p.code] = (Number(hold[p.code]) || 0) + p.shares;
    const v = Object.entries(hold).reduce((t, [c, n]) => t + n * closeAt(c, ref), 0);
    return { m, a: Math.round(ps.reduce((t, p) => t + p.cost, 0)), v: Math.round(v), auto: true };
  });
}
