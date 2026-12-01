// 退休投資：UI 與儲存
import { DEFAULTS, mAdd, mDiff, simulate, percentile, reforecast, scenarios, CANDIDATES, AUTO_DEFAULTS, derivePurchases, estimateHoldings, autoRecords } from './model.js';

const VERSION = '1.2.0';
const KEY = 'retire.v1';
const PKEY = 'retire.prices';
const HKEY = 'retire.history';
const HOLD_DEFAULT = { '009826': 0, '00865B': 0 };
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const wan = v => (v / 1e4).toLocaleString('zh-TW', { maximumFractionDigits: Math.abs(v) < 1e6 ? 1 : 0 }) + ' 萬';
const yen = v => Math.round(v).toLocaleString('zh-TW');
const curMonth = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const isYM = s => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

let prices = (() => {
  try { const o = JSON.parse(localStorage.getItem(PKEY) || 'null'); if (o && o.quotes && typeof o.quotes === 'object') return o; } catch (e) { /* 忽略 */ }
  return { updated: null, quotes: {} };
})();
let history = (() => {
  try { const o = JSON.parse(localStorage.getItem(HKEY) || 'null'); if (o && o.prices && typeof o.prices === 'object') return o; } catch (e) { /* 忽略 */ }
  return { updated: null, prices: {} };
})();
// 歷史收盤價 {code: {date: close}}，並併入 prices.json 的最新收盤
function histMap() {
  const out = {};
  for (const [c, d] of Object.entries(history.prices || {})) {
    if (!d || typeof d !== 'object') continue;
    out[c] = {};
    for (const [k, v] of Object.entries(d)) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === 'number' && v > 0) out[c][k] = v;
  }
  for (const [c, q] of Object.entries(prices.quotes || {})) {
    if (q && typeof q.close === 'number' && q.close > 0 && /^\d{4}-\d{2}-\d{2}$/.test(q.date || '')) (out[c] ||= {})[q.date] = q.close;
  }
  return out;
}
function latestDate() {
  let d = '';
  for (const m of Object.values(histMap())) for (const k of Object.keys(m)) if (k > d) d = k;
  return d;
}
const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

/* ---------- 儲存 ---------- */
function cleanSettings(o) {
  const s = { ...DEFAULTS, start: curMonth() };
  for (const k of Object.keys(DEFAULTS)) {
    if (k === 'start') { if (isYM(o?.start)) s.start = o.start; }
    else if (Number.isFinite(Number(o?.[k])) && o[k] !== null && o[k] !== '') s[k] = Number(o[k]);
  }
  s.holdings = { ...HOLD_DEFAULT };
  if (o?.holdings && typeof o.holdings === 'object') {
    for (const [c, n] of Object.entries(o.holdings)) {
      if (/^[0-9A-Za-z]{1,10}$/.test(c) && n !== null && n !== '' && Number.isFinite(Number(n)) && Number(n) >= 0) s.holdings[c.toUpperCase()] = Math.floor(Number(n));
    }
  }
  const a = o?.auto && typeof o.auto === 'object' ? o.auto : {};
  const nn = (v, d, lo, hi) => (v !== null && v !== '' && v !== undefined && Number.isFinite(Number(v)) && Number(v) >= lo && Number(v) <= hi) ? Number(v) : d;
  s.auto = {
    enabled: typeof a.enabled === 'boolean' ? a.enabled : AUTO_DEFAULTS.enabled,
    day: Math.floor(nn(a.day, AUTO_DEFAULTS.day, 1, 28)),
    amounts: { ...AUTO_DEFAULTS.amounts },
    feeRate: nn(a.feeRate, AUTO_DEFAULTS.feeRate, 0, 100),
    feeDiscount: nn(a.feeDiscount, AUTO_DEFAULTS.feeDiscount, 0, 1),
    feeMin: nn(a.feeMin, AUTO_DEFAULTS.feeMin, 0, 1e6),
  };
  if (a.amounts && typeof a.amounts === 'object') {
    for (const [c, n] of Object.entries(a.amounts)) if (/^[0-9A-Za-z]{1,10}$/.test(c) && n !== null && n !== '' && Number.isFinite(Number(n)) && Number(n) >= 0) s.auto.amounts[c.toUpperCase()] = Math.round(Number(n));
  }
  const hb = o?.holdingsBase;
  if (hb && typeof hb === 'object' && hb.shares && typeof hb.shares === 'object') {
    s.holdingsBase = { asOf: /^\d{4}-\d{2}-\d{2}$/.test(hb.asOf || '') ? hb.asOf : null, shares: {} };
    for (const [c, n] of Object.entries(hb.shares)) if (/^[0-9A-Za-z]{1,10}$/.test(c) && n !== null && n !== '' && Number.isFinite(Number(n)) && Number(n) >= 0) s.holdingsBase.shares[c.toUpperCase()] = Math.floor(Number(n));
  } else { // 舊資料：以目前持股建立核對基準
    s.holdingsBase = { asOf: latestDate() || todayStr(), shares: { ...s.holdings } };
  }
  return s;
}
function cleanRecs(a) {
  const map = new Map();
  for (const r of Array.isArray(a) ? a : []) {
    if (!isYM(r?.m) || !Number.isFinite(Number(r.a))) continue;
    const v = r.v === null || r.v === undefined || r.v === '' ? null : Number(r.v);
    map.set(r.m, { m: r.m, a: Number(r.a), v: Number.isFinite(v) ? v : null, ...(r.auto === true ? { auto: true } : {}) });
  }
  return [...map.values()];
}
function load() {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (o) return { settings: cleanSettings(o.settings), rec: cleanRecs(o.rec) };
  } catch (e) { /* 忽略壞資料 */ }
  return { settings: cleanSettings({}), rec: [] };
}
let state = load();
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; }
  catch (e) { toast('儲存失敗（瀏覽器儲存空間不可用）'); return false; }
}
persist();
try { navigator.storage?.persist?.(); } catch (e) { /* 忽略 */ }

/* ---------- 小工具：toast、確認對話框 ---------- */
let toastT;
function toast(t) {
  const el = $('toast'); el.textContent = t; el.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2200);
}
function confirmDlg(text, yes = '確定') {
  return new Promise(res => {
    $('dlgText').textContent = text; $('dlgYes').textContent = yes; $('dlg').hidden = false;
    const done = v => { $('dlg').hidden = true; $('dlgYes').onclick = $('dlgNo').onclick = null; res(v); };
    $('dlgYes').onclick = () => done(true); $('dlgNo').onclick = () => done(false);
    $('dlgNo').focus();
  });
}

/* ---------- 計算 ---------- */
let F = null;          // 主預測
let RF = null;         // 重新預測
function recompute() {
  F = simulate(state.settings);
  RF = reforecast(state.settings, state.rec);
}
function rows() {
  const s = state.settings;
  let cum = s.init;
  return [...state.rec].sort((a, b) => a.m < b.m ? -1 : 1).map(x => {
    cum += x.a;
    const i = mDiff(s.start, x.m);
    return { ...x, cum, i, p: x.v != null ? percentile(F, i, x.v) : null };
  });
}

/* ---------- 總覽 ---------- */
function renderOverview() {
  const s = state.settings, R = rows(), last = R[R.length - 1], lastV = [...R].reverse().find(x => x.v != null);
  const end = F.p50[F.n - 1];
  $('k1').textContent = wan(last ? last.cum : s.init);
  $('k2').textContent = lastV ? wan(lastV.v) : '—';
  const gain = lastV ? lastV.v - lastV.cum : null;
  $('k3').textContent = gain == null ? '—' : (gain >= 0 ? '+' : '') + wan(gain);
  $('k4').textContent = wan(end);
  $('k4s').textContent = `${s.ret} 歲預估中位數`;
  $('title').textContent = lastV
    ? `目前市值 ${wan(lastV.v)}，位於預測第 ${lastV.p ?? '—'} 百分位`
    : `每月投入 ${wan(s.plan)}，${s.ret} 歲時預估約 ${wan(end)}`;
  $('lede').textContent = `悲觀到樂觀（P10–P90）：${wan(F.p10[F.n - 1])} 到 ${wan(F.p90[F.n - 1])}。以 4% 提領，中位數約每月可領 ${yen(end * .04 / 12)} 元（名目金額）。`
    + (RF ? `由最新紀錄（${RF.m}）重新預測，${s.ret} 歲中位數約 ${wan(RF.p50[RF.p50.length - 1])}。` : '');
  $('lgRf').hidden = !RF;
  renderMV();
  draw();
  scheduleScenarios();
}

/* ---------- 收盤價與今日市值 ---------- */
let lastFetch = 0;
const num = v => (typeof v === 'number' && Number.isFinite(v)) ? v : null;
const quoteList = () => Object.entries(prices.quotes || {}).filter(([, q]) => q && num(q.close) != null);
function marketValue() {
  const h = state.settings.holdings, list = quoteList();
  if (!list.length) return null;
  let total = 0, any = false, date = '';
  for (const [c, q] of list) {
    const n = Number(h[c]) || 0;
    if (n > 0) any = true;
    total += n * q.close;
    if (typeof q.date === 'string' && q.date > date) date = q.date;
  }
  return { total, any, date };
}
function renderMV() {
  const box = $('mv'), list = quoteList(), mv = marketValue(), h = state.settings.holdings;
  if (!list.length) { box.innerHTML = '<h2>今日市值</h2><div class="note">尚無收盤價資料（每個交易日下午自動更新）</div>'; return; }
  let html = '<h2>今日市值</h2><div class="mvl">';
  for (const [c, q] of list) {
    const ch = num(q.change), n = Number(h[c]) || 0;
    const cls = ch == null || ch === 0 ? '' : ch > 0 ? 'up' : 'dn';
    const chTxt = ch == null ? '—' : (ch > 0 ? '▲ ' : ch < 0 ? '▼ ' : '－ ') + Math.abs(ch).toFixed(2);
    html += `<div class="mvr"><div class="mvn"><b>${esc(c)}</b> ${esc(q.name || '')}</div>`
      + `<div class="mvp">收盤 <b>${q.close.toFixed(2)}</b> <span class="${cls}">${chTxt}</span></div>`
      + `<div class="mvs">${yen(n)} 股　市值 <b>${yen(n * q.close)}</b> 元</div></div>`;
  }
  html += '</div>';
  const b = state.settings.holdingsBase, a = state.settings.auto;
  if (!mv.any) html += '<div class="note">到設定填入持有股數，就會自動計算市值</div>';
  else {
    const i = mDiff(state.settings.start, mv.date.slice(0, 7)), p = isYM(mv.date.slice(0, 7)) ? percentile(F, i, mv.total) : null;
    html += `<div class="mvt">合計市值 <b>${yen(mv.total)}</b> 元</div><div class="note">位於預測第 ${p ?? '—'} 百分位</div>`;
  }
  html += `<div class="note">收盤價日期 ${esc(mv.date || '—')}</div>`;
  if (a.enabled) {
    html += `<div class="note">推算持股（上次核對 ${esc(b.asOf || '—')}，之後自動買進 ${estInfo.purchases.length} 次）</div>`;
    const nd = nextDeduction(), amts = Object.entries(a.amounts).filter(([, n]) => n > 0).map(([c, n]) => `${esc(c)} ${yen(n)}`).join('、');
    if (nd) html += `<div class="note">下次扣款：${esc(nd)}（預計 ${amts || '—'}；遇假日順延）</div>`;
  }
  if (b.asOf && (Date.now() - new Date(b.asOf + 'T00:00:00').getTime()) / 864e5 > 90) html += '<div class="note warn">建議打開券商 App 核對一次持股</div>';
  box.innerHTML = html;
}
// 依歷史收盤價推算持股與自動紀錄；回傳推算結果
let estInfo = { purchases: [], holdings: {} };
function syncAuto(save = true) {
  const s = state.settings, hist = histMap();
  const purchases = derivePurchases(s.auto, s.holdingsBase, hist);
  const holdings = estimateHoldings(s.holdingsBase, purchases);
  estInfo = { purchases, holdings };
  let changed = JSON.stringify(s.holdings) !== JSON.stringify(holdings);
  s.holdings = holdings;
  for (const r of autoRecords(s.holdingsBase, purchases, hist)) {
    const i = state.rec.findIndex(x => x.m === r.m);
    if (i < 0) { state.rec.push(r); changed = true; }
    else if (state.rec[i].auto === true && JSON.stringify(state.rec[i]) !== JSON.stringify(r)) { state.rec[i] = r; changed = true; }
  }
  if (changed && save) persist();
  return changed;
}
async function fetchHistory() {
  try {
    const res = await fetch('./history.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const o = await res.json();
    if (!o || typeof o.prices !== 'object' || !o.prices || !Object.keys(o.prices).length) return;
    history = { updated: o.updated ?? null, prices: o.prices };
    try { localStorage.setItem(HKEY, JSON.stringify(history)); } catch (e) { /* 忽略 */ }
  } catch (e) { /* 離線：沿用上次的歷史 */ }
}
async function refreshData() {
  await fetchHistory();
  if (syncAuto()) { recompute(); resetFormIfIdle(); renderAll(); }
  renderMV(); fillHoldings(); fillAuto(); autoFillValue();
}
function nextDeduction() {
  const a = state.settings.auto; if (!a.enabled) return null;
  const ld = latestDate() || todayStr(), dd = String(a.day).padStart(2, '0');
  let ym = ld.slice(0, 7);
  if (`${ym}-${dd}` <= ld) ym = mAdd(ym, 1);
  return `${ym}-${dd}`;
}
async function fetchPrices(force) {
  if (!force && Date.now() - lastFetch < 600000) return;
  lastFetch = Date.now();
  try {
    const res = await fetch('./prices.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const o = await res.json();
    if (!o || typeof o.quotes !== 'object' || !o.quotes || !Object.keys(o.quotes).length) return;
    prices = { updated: o.updated ?? null, quotes: o.quotes };
    try { localStorage.setItem(PKEY, JSON.stringify(prices)); } catch (e) { /* 忽略 */ }
    await refreshData();
  } catch (e) { /* 離線或檔案不存在：沿用上次的收盤價 */ }
}

// 情境比較：延後到畫面顯示後再算，並依設定快取
let scnKey = '', scnTimer;
function scheduleScenarios() {
  const key = JSON.stringify(state.settings);
  if (key === scnKey) return;
  scnKey = key; $('scnBody').textContent = '計算中…';
  clearTimeout(scnTimer);
  scnTimer = setTimeout(() => {
    const res = scenarios(state.settings);
    $('scnBody').innerHTML = scenarioHTML(res);
  }, 60);
}
function scenarioHTML(res) {
  const s = state.settings, pc = p => Math.round(p * 100) + '%';
  const cand = CANDIDATES;
  const need = res.map(r => r.na ? '—' : wan(r.need));
  const pick = c => c == null ? '> 4 萬' : yen(c);
  let h = `<table><thead><tr><th></th>${res.map(r => `<th>${r.R} 歲退休</th>`).join('')}</tr></thead><tbody>`
    + `<tr><td>所需退休金（今日幣值）</td>${need.map(n => `<td>${n}</td>`).join('')}</tr>`
    + `<tr><td>達成機率 70% 需月投入</td>${res.map(r => `<td class="hit">${r.na ? '—' : pick(r.c70)}</td>`).join('')}</tr>`
    + `<tr><td>達成機率 90% 需月投入</td>${res.map(r => `<td class="hit">${r.na ? '—' : pick(r.c90)}</td>`).join('')}</tr></tbody></table>`;
  h += `<table><thead><tr><th>每月投入</th>${res.map(r => `<th>${r.R} 歲達成率</th>`).join('')}</tr></thead><tbody>`
    + cand.map((c, k) => `<tr><td>${yen(c)}</td>${res.map(r => `<td>${r.na ? '—' : pc(r.probs[k])}</td>`).join('')}</tr>`).join('') + '</tbody></table>';
  h += `<p class="note">說明：每月生活費 ${yen(s.expense)} 元（今日幣值）扣除勞保（${s.laborInsAge} 歲起）與勞退（${s.laborPensionAge} 歲起）後的缺口，以 4% 提領法換算所需退休金；若在請領年齡前退休，再加上空窗期少領的勞保與勞退。機率為退休時實質（扣除通膨）資產達到所需金額的比例。</p>`;
  return h;
}

/* ---------- 圖表 ---------- */
const svg = $('chart'), tip = $('tip');
let geo = null;
function draw() {
  const W = svg.clientWidth, H = svg.clientHeight;
  if (!W || !F) return;
  const s = state.settings, sm = W < 520, n = F.n;
  const m = { l: sm ? 46 : 58, r: 12, t: 12, b: 28 };
  const R = rows().filter(x => x.v != null && x.i >= 0 && x.i < n);
  const ymax = Math.max(F.p90[n - 1], ...R.map(x => x.v), RF ? RF.p90[RF.p90.length - 1] : 0, 1) * 1.05;
  const X = i => m.l + (W - m.l - m.r) * i / (n - 1), Y = v => H - m.b - (H - m.t - m.b) * v / ymax;
  geo = { X, m, W, n };
  const step = ymax > 2e7 ? 5e6 : ymax > 8e6 ? 2e6 : ymax > 3e6 ? 1e6 : 5e5;
  let g = '';
  for (let v = 0; v <= ymax; v += step) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--rule)"/><text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="12" fill="var(--sub)">${v / 1e4}萬</text>`;
  const yrs = n / 12, ys = sm ? Math.ceil(yrs / 4) : Math.ceil(yrs / 8);
  for (let k = 0; k <= yrs; k += ys) {
    const i = Math.min(k * 12, n - 1);
    g += `<text x="${X(i)}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--sub)">${sm ? s.age + k + '歲' : mAdd(s.start, i).slice(0, 4) + '（' + (s.age + k) + '）'}</text>`;
  }
  const line = (a, off = 0) => a.map((v, i) => (i ? 'L' : 'M') + X(i + off).toFixed(1) + ',' + Y(v).toFixed(1)).join('');
  const band = line(F.p90) + F.p10.map((_, i) => i).reverse().map(i => 'L' + X(i).toFixed(1) + ',' + Y(F.p10[i]).toFixed(1)).join('') + 'Z';
  const inv = Array.from({ length: n }, (_, i) => s.init + s.plan * (i + 1));
  g += `<path d="${band}" fill="var(--band)"/><path d="${line(F.p50)}" fill="none" stroke="var(--slate)" stroke-width="2"/><path d="${line(inv)}" fill="none" stroke="var(--sub)" stroke-width="1.5" stroke-dasharray="5 4"/>`;
  if (RF) g += `<path d="${line(RF.p50, RF.start)}" fill="none" stroke="var(--warn)" stroke-width="2" stroke-dasharray="6 4"/>`;
  g += R.map(x => `<circle cx="${X(x.i)}" cy="${Y(x.v)}" r="5" fill="var(--red)" stroke="var(--bg)" stroke-width="2"/>`).join('');
  g += `<line id="xh" y1="${m.t}" y2="${H - m.b}" stroke="var(--ink)" stroke-opacity=".4" visibility="hidden"/>`;
  svg.innerHTML = g;
}
function hover(e) {
  if (!geo) return;
  const b = svg.getBoundingClientRect(), { X, m, W, n } = geo;
  const i = Math.round((e.clientX - b.left - m.l) / (W - m.l - m.r) * (n - 1));
  if (i < 0 || i >= n) { leave(); return; }
  const xh = $('xh'); xh.setAttribute('x1', X(i)); xh.setAttribute('x2', X(i)); xh.setAttribute('visibility', 'visible');
  const rec = rows().find(r => r.i === i && r.v != null), s = state.settings;
  let h = `<b>${esc(mAdd(s.start, i))}</b><br>樂觀 P90：${wan(F.p90[i])}<br>中位數：${wan(F.p50[i])}<br>悲觀 P10：${wan(F.p10[i])}<br>計畫投入：${wan(s.init + s.plan * (i + 1))}`;
  if (RF && i >= RF.start) h += `<br><span style="color:var(--warn)">重新預測：${wan(RF.p50[i - RF.start])}</span>`;
  if (rec) h += `<br><span style="color:var(--red)">實際：${wan(rec.v)}</span>`;
  tip.innerHTML = h; tip.style.display = 'block';
  const tw = tip.offsetWidth;
  tip.style.left = Math.min(Math.max(X(i) + 12 > b.width - tw ? X(i) - tw - 12 : X(i) + 12, 0), b.width - tw) + 'px';
  tip.style.top = '8px';
}
function leave() { tip.style.display = 'none'; $('xh')?.setAttribute('visibility', 'hidden'); }
svg.addEventListener('pointermove', hover);
svg.addEventListener('pointerdown', hover);
svg.addEventListener('pointerleave', leave);
new ResizeObserver(draw).observe(svg);

/* ---------- 紀錄 ---------- */
function renderRecords() {
  const R = rows().reverse();
  $('rows').innerHTML = R.map(x => `<div class="it"><button class="main" data-edit="${esc(x.m)}" aria-label="編輯 ${esc(x.m)}">`
    + `<div class="m">${esc(x.m)}${x.auto ? '<span class="auto">自動</span>' : ''}</div>`
    + `<div class="d">投入 <b>${yen(x.a)}</b>　累計投入 <b>${yen(x.cum)}</b></div>`
    + `<div class="d">市值 <b>${x.v != null ? yen(x.v) : '—'}</b>　位於預測 <b>${x.p != null ? '第 ' + x.p + ' 百分位' : '—'}</b></div></button>`
    + `<button class="btn ghost sm" data-del="${esc(x.m)}" aria-label="刪除 ${esc(x.m)}">刪除</button></div>`).join('');
  $('empty').hidden = R.length > 0;
}
$('rows').addEventListener('click', async e => {
  const d = e.target.closest('[data-del]'), ed = e.target.closest('[data-edit]');
  if (d) {
    const m = d.dataset.del;
    if (!await confirmDlg(`確定刪除 ${m} 的紀錄？`, '刪除')) return;
    state.rec = state.rec.filter(r => r.m !== m); persist(); recompute(); renderAll(); toast('已刪除 ' + m);
  } else if (ed) {
    const r = state.rec.find(x => x.m === ed.dataset.edit); if (!r) return;
    $('fm').value = r.m; $('fa').value = r.a; $('fv').value = r.v ?? '';
    $('addTitle').textContent = '編輯紀錄'; $('msg').textContent = ''; $('fnote').hidden = true; autoVal = null;
    location.hash = '#add';
  }
});

/* ---------- 記一筆 ---------- */
function resetForm() {
  const R = rows(), last = R[R.length - 1];
  $('fm').value = last ? mAdd(last.m, 1) : curMonth();
  $('fa').value = state.settings.plan; $('fv').value = '';
  $('addTitle').textContent = '記一筆'; $('msg').textContent = '';
  autoVal = null; autoFillValue();
}
function resetFormIfIdle() { if ($('addTitle').textContent !== '編輯紀錄' && $('fv').value === '') resetForm(); }
let autoVal = null;
function autoFillValue() {
  const note = $('fnote'), mv = marketValue();
  if ($('addTitle').textContent === '編輯紀錄' || !mv || !mv.any || !mv.date) { if (autoVal == null) note.hidden = true; return; }
  if ($('fv').value !== '' && $('fv').value !== String(autoVal)) return; // 使用者已自行輸入
  autoVal = Math.round(mv.total); $('fv').value = autoVal;
  note.textContent = `已依 ${mv.date} 收盤價自動帶入，可修改`; note.hidden = false;
}
$('f').addEventListener('submit', e => {
  e.preventDefault();
  const m = $('fm').value, a = Number($('fa').value), vv = $('fv').value;
  if (!isYM(m) || $('fa').value === '' || !(a >= 0) || (vv !== '' && !(Number(vv) >= 0))) { $('msg').textContent = '請填正確的月份和金額'; return; }
  state.rec = state.rec.filter(r => r.m !== m);
  state.rec.push({ m, a, v: vv === '' ? null : Number(vv) });
  if (!persist()) return;
  recompute(); resetForm(); location.hash = '#overview'; renderAll(); toast('已儲存 ' + m);
});

/* ---------- 設定 ---------- */
const NUM = ['plan', 'init', 'age', 'ret', 'eq', 'laborIns', 'laborInsAge', 'laborPension', 'laborPensionAge', 'expense'];
function fillSettings() {
  const s = state.settings;
  for (const k of NUM) $('s_' + k).value = s[k];
  $('s_start').value = s.start; $('s_inflation').value = +(s.inflation * 100).toFixed(2);
  const a = s.auto;
  $('a_enabled').checked = a.enabled; $('a_day').value = a.day; $('a_feeRate').value = a.feeRate;
  $('a_feeDiscount').value = a.feeDiscount; $('a_feeMin').value = a.feeMin;
  for (const el of $('holdBox').querySelectorAll('input')) delete el.dataset.dirty;
  for (const el of $('autoBox').querySelectorAll('input')) delete el.dataset.dirty;
  fillHoldings(); fillAuto();
}
const allCodes = () => [...new Set([...Object.keys(prices.quotes || {}), ...Object.keys(history.prices || {}), ...Object.keys(state.settings.holdings), ...Object.keys(state.settings.auto.amounts)])];
function fillAuto() {
  const box = $('autoBox'), amts = state.settings.auto.amounts;
  const cur = {}; for (const el of box.querySelectorAll('input')) if (el.dataset.dirty) cur[el.dataset.code] = el.value;
  box.textContent = '';
  for (const c of allCodes()) {
    const lab = document.createElement('label'), inp = document.createElement('input');
    const nm = prices.quotes?.[c]?.name;
    lab.append(`${c}${nm ? ' ' + nm : ''} 每月定期定額（元）`);
    inp.type = 'number'; inp.inputMode = 'numeric'; inp.min = '0'; inp.step = '100'; inp.dataset.code = c;
    inp.addEventListener('input', () => { inp.dataset.dirty = '1'; });
    inp.value = cur[c] !== undefined ? cur[c] : (amts[c] ?? 0);
    lab.append(inp); box.append(lab);
  }
}
function fillHoldings() {
  const box = $('holdBox'), h = state.settings.holdings;
  const cur = {}; for (const el of box.querySelectorAll('input')) if (el.dataset.dirty) cur[el.dataset.code] = el.value;
  const codes = allCodes();
  box.textContent = '';
  for (const c of codes) {
    const lab = document.createElement('label'), inp = document.createElement('input');
    const nm = prices.quotes?.[c]?.name;
    lab.append(`${c}${nm ? ' ' + nm : ''}（股）`);
    inp.type = 'number'; inp.inputMode = 'numeric'; inp.min = '0'; inp.step = '1'; inp.dataset.code = c;
    inp.addEventListener('input', () => { inp.dataset.dirty = '1'; });
    inp.value = cur[c] !== undefined ? cur[c] : (h[c] ?? 0);
    lab.append(inp); box.append(lab);
  }
  $('baseNote').textContent = `上次核對：${state.settings.holdingsBase.asOf || '—'}（欄位顯示目前推算股數）`;
}
let forceBase = false;
$('btnRebase').addEventListener('click', () => { forceBase = true; $('sf').requestSubmit(); forceBase = false; });
$('sf').addEventListener('submit', e => {
  e.preventDefault();
  const o = {};
  for (const k of NUM) { if ($('s_' + k).value === '') { $('smsg').textContent = '請填寫所有欄位'; return; } o[k] = Number($('s_' + k).value); }
  o.holdings = {};
  for (const el of $('holdBox').querySelectorAll('input')) { if (el.value !== '' && !(Number(el.value) >= 0)) { $('smsg').textContent = '持有股數需為 0 以上的數字'; return; } o.holdings[el.dataset.code] = el.value === '' ? 0 : Number(el.value); }
  const au = { enabled: $('a_enabled').checked, day: Number($('a_day').value), feeRate: Number($('a_feeRate').value), feeDiscount: Number($('a_feeDiscount').value), feeMin: Number($('a_feeMin').value), amounts: {} };
  if (![$('a_day'), $('a_feeRate'), $('a_feeDiscount'), $('a_feeMin')].every(el => el.value !== '' && el.checkValidity()) || !Number.isInteger(au.day)) { $('smsg').textContent = '請確認扣款日（1–28）與手續費欄位'; return; }
  for (const el of $('autoBox').querySelectorAll('input')) { if (el.value !== '' && !(Number(el.value) >= 0)) { $('smsg').textContent = '定期定額金額需為 0 以上的數字'; return; } au.amounts[el.dataset.code] = el.value === '' ? 0 : Number(el.value); }
  o.auto = au;
  // 持股有改動才重設核對基準（asOf = 最新資料日）；沒改就沿用，避免洗掉已推算的買進
  const old = state.settings.holdings, base = state.settings.holdingsBase;
  const changedHold = Object.entries(o.holdings).some(([c, n]) => n !== (Number(old[c]) || 0));
  o.holdingsBase = changedHold || forceBase ? { asOf: latestDate() || todayStr(), shares: { ...o.holdings } } : base;
  o.start = $('s_start').value; o.inflation = Number($('s_inflation').value) / 100;
  if (!isYM(o.start) || $('s_inflation').value === '') { $('smsg').textContent = '請填寫起始月份與通膨率'; return; }
  if (o.ret <= o.age) { $('smsg').textContent = '退休年齡要大於目前年齡'; return; }
  if (o.eq < 0 || o.eq > 100) { $('smsg').textContent = '股票比重需介於 0–100'; return; }
  state.settings = cleanSettings(o); syncAuto(false); persist(); recompute(); resetForm(); renderAll(); fillSettings();
  $('smsg').textContent = ''; toast('設定已儲存');
});

/* ---------- 備份 ---------- */
function buildCSV() {
  const lines = ['month,amount,value'];
  for (const r of [...state.rec].sort((a, b) => a.m < b.m ? -1 : 1)) lines.push(`${r.m},${r.a},${r.v ?? ''}`);
  lines.push('#settings,' + JSON.stringify(state.settings));
  return lines.join('\n') + '\n';
}
$('btnExport').addEventListener('click', async () => {
  const name = `retire-backup-${new Date().toISOString().slice(0, 10)}.csv`;
  const blob = new Blob([buildCSV()], { type: 'text/csv' });
  try {
    const file = new File([blob], name, { type: 'text/csv' });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: '退休投資備份' }); $('bmsg').textContent = '已開啟分享選單'; return; }
  } catch (e) { if (e && e.name === 'AbortError') return; /* 其他錯誤改用下載 */ }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  $('bmsg').textContent = '已下載 ' + name;
});
function parseCSV(text) {
  const recs = []; let settings = null;
  for (const raw of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    if (line.startsWith('#settings,')) { settings = JSON.parse(line.slice(10)); continue; }
    if (line.startsWith('#') || /^month/i.test(line)) continue;
    const [m, a, v] = line.split(',').map(x => x.trim());
    if (!isYM(m) || a === '' || !Number.isFinite(Number(a))) throw new Error('格式錯誤：' + line.slice(0, 30));
    recs.push({ m, a: Number(a), v: v === '' || v === undefined ? null : Number(v) });
  }
  return { rec: cleanRecs(recs), settings };
}
$('btnImport').addEventListener('click', () => { $('fileIn').value = ''; $('fileIn').click(); });
$('fileIn').addEventListener('change', async () => {
  const f = $('fileIn').files[0]; if (!f) return;
  try {
    const p = parseCSV(await f.text());
    if (!await confirmDlg(`匯入 ${p.rec.length} 筆紀錄${p.settings ? '與設定' : ''}，並取代目前的資料？`, '匯入')) return;
    state = { settings: p.settings ? cleanSettings(p.settings) : state.settings, rec: p.rec };
    syncAuto(false); persist(); recompute(); fillSettings(); resetForm(); renderAll(); $('bmsg').textContent = '匯入完成'; toast('匯入完成');
  } catch (e) { $('bmsg').textContent = '匯入失敗：' + (e.message || e); }
});
$('btnClear').addEventListener('click', async () => {
  if (!await confirmDlg('確定清除所有紀錄與設定？此動作無法復原。', '清除')) return;
  state = { settings: cleanSettings({}), rec: [] };
  syncAuto(false); persist(); recompute(); fillSettings(); resetForm(); renderAll(); toast('已清除所有資料');
});

/* ---------- 路由 ---------- */
const VIEWS = ['overview', 'add', 'records', 'settings'];
function renderAll() { renderOverview(); renderRecords(); }
function route() {
  let v = location.hash.slice(1); if (!VIEWS.includes(v)) v = 'overview';
  for (const el of document.querySelectorAll('.view')) el.hidden = el.dataset.view !== v;
  for (const a of document.querySelectorAll('.tabbar a')) { const on = a.dataset.tab === v; a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); }
  window.scrollTo(0, 0);
  if (v === 'overview') { draw(); scheduleScenarios(); fetchPrices(false); }
}
// 離開「編輯」狀態：從別的分頁點進「記一筆」時重置表單
document.querySelector('.tabbar [data-tab="add"]').addEventListener('click', () => { if ($('addTitle').textContent === '編輯紀錄') resetForm(); });
window.addEventListener('hashchange', route);

/* ---------- 啟動 ---------- */
$('ver').textContent = VERSION;
syncAuto(); recompute(); fillSettings(); resetForm(); renderAll(); route();
fetchPrices(true);
// 註冊 service worker；偵測到新版時自動重新整理一次，App 回到前景時檢查更新
if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloaded) { reloaded = true; location.reload(); }
  });
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
    reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch(() => {});
}
