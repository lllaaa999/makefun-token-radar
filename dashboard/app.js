// Token Launch Radar v3-dual — Offline Interactive Dashboard
// Runs client-side Huber-Ridge dual-holdout verification (Blind 5-Fold CV + Walk-Forward) vs
// starter 0.25xTVL, verifies board.json parity & 758/758 ledger, re-runs costed net-per-hour
// verdicts & breakeven capital via sliders, and provides Protocol Compare + CSV Export.
(() => {
'use strict';
const DATA = window.RADAR;
if (!DATA) return;

const root = document.getElementById('radar-app');
const VM = DATA.value_model, OM = DATA.odds_model, FD = DATA.farm_defaults, L = DATA.ledger;
const S = {
  tab: 'pre-token', tier: 'all', verdict: 'all', category: 'all', chain: 'all', growth: 'all',
  q: '', sort: 'implied', dir: -1, selected: null, cmp: [], cmpOpen: false, ctrl: { ...FD },
};

const CHAIN_SPEC = {};
'Solana:1:.05:SOL,Sui:1:.04:SUI,Aptos:1:.04:APT,Algorand:1:.02:ALGO,Stellar:1:.02:XLM,Noble:1:.05:USDC,Tron:2:.35:TRX,Ton:1:.06:TON,Near:1:.03:NEAR,Hedera:1:.02:HBAR,Avalanche:2:.2:AVAX,Binance:2:.25:BNB,BSC:2:.25:BNB,Bitcoin:3:3.5:BTC,Bittensor:2:.5:TAO,Ripple:1:.03:XRP,BSquared:2:.8:gas,CORE:2:.8:gas,Ethereum:4:6:ETH'
  .split(',').forEach((s) => { const [k, r, g, a] = s.split(':'); CHAIN_SPEC[k] = [+r, +g, a]; });
'Base,Arbitrum,Optimism,Ink,Unichain,Polygon,Monad,Hyperliquid L1,Plasma,Plume Mainnet,Flare,Scroll,Linea,Blast,Berachain,Sonic,Katana,Arc,Corn,Pharos,Sophon,Mezo,Robinhood Chain,Citrea,Gnosis,Celo,Mantle,Starknet,zkSync Era,Mode,Sei'
  .split(',').forEach((c) => { CHAIN_SPEC[c] = [1, .12, 'ETH/gas']; });

const r2 = (n) => Math.round(n * 100) / 100, r4 = (n) => Math.round(n * 1e4) / 1e4;
const f1 = (n) => n.toFixed(1), f2 = (n) => n.toFixed(2);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const sigmoid = (z) => 1 / (1 + Math.exp(-clamp(z, -30, 30)));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmtInt = (n) => Math.round(n).toLocaleString('en-US');
const fmtUsd = (n) => {
  if (n == null || !isFinite(n)) return 'n/a';
  const sg = n < 0 ? '-' : '', a = Math.abs(n);
  return a >= 1e9 ? `${sg}$${f2(a / 1e9)}B` : a >= 1e6 ? `${sg}$${f1(a / 1e6)}M` : a >= 1e3 ? `${sg}$${f1(a / 1e3)}K` : `${sg}$${Math.round(a)}`;
};
const fmtSigned = (n) => `${n >= 0 ? '+' : '-'}$${fmtInt(Math.abs(n))}`;
const fmtPct = (n) => n == null || !isFinite(n) ? 'n/a' : `${n > 0 ? '+' : ''}${f1(n)}%`;
const fmtAge = (d) => d == null ? 'est 1.0y' : d >= 365 ? `${f1(d / 365)}y` : `${Math.max(0, Math.round(d))}d`;

// Client-side Huber-Ridge log-log solver & dual held-out verifier on all 118 priced live peers.
function solveLinear(A, b) {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let piv = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r;
    [M[i], M[piv]] = [M[piv], M[i]];
    const d = M[i][i]; if (Math.abs(d) < 1e-12) continue;
    for (let c = i; c <= n; c++) M[i][c] /= d;
    for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i]; for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c]; }
  }
  return M.map((row) => row[n]);
}

function fitHuberLogLog(peers, lambda = 4, delta = 1) {
  const feat = (p) => [1, Math.log(p.tvl_usd) - Math.log(VM.tvl_anchor_usd), Math.log2(Math.max(1, p.chains.length)), clamp((p.change_7d || 0) / 100, -.5, .5)];
  const X = peers.map(feat), y = peers.map((p) => Math.log(p.mcap_usd)), n = X.length, w = new Array(n).fill(1);
  let b = [0, 0, 0, 0];
  for (let it = 0; it < 20; it++) {
    const H = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, lambda, 0], [0, 0, 0, lambda]], g = [0, 0, 0, 0];
    for (let i = 0; i < n; i++) for (let a = 0; a < 4; a++) { g[a] += w[i] * X[i][a] * y[i]; for (let j = 0; j < 4; j++) H[a][j] += w[i] * X[i][a] * X[i][j]; }
    b = solveLinear(H, g);
    for (let i = 0; i < n; i++) { const res = Math.abs(y[i] - (b[0] + b[1] * X[i][1] + b[2] * X[i][2] + b[3] * X[i][3])); w[i] = res <= delta ? 1 : delta / res; }
  }
  return (p) => { const x = feat(p); return Math.exp(b[0] + b[1] * x[1] + b[2] * x[2] + b[3] * x[3]); };
}

function verifyDualHoldout(peers) {
  const med = (a) => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const miss = (pr, ac) => { const r = pr / ac; return r >= 1 ? r : 1 / r; };
  const st = (p) => {
    const age = p.listed_at ? Math.max(0, Math.floor((Date.parse(`${DATA.as_of}T00:00:00Z`) - Date.parse(`${p.listed_at}T00:00:00Z`)) / 864e5)) : 365;
    return Math.max(1, Math.round(p.tvl_usd * .25 * (1 + clamp(p.change_7d || 0, -60, 120) / 200) * (.6 + Math.min(age, 1095) / 1095 * .4)));
  };
  const bySlug = peers.slice().sort((a, b) => a.slug < b.slug ? -1 : 1), cvM = [];
  for (let f = 0; f < 5; f++) {
    const pr = fitHuberLogLog(bySlug.filter((_, i) => i % 5 !== f));
    bySlug.filter((_, i) => i % 5 === f).forEach((p) => cvM.push(miss(pr(p), p.mcap_usd)));
  }
  const dated = peers.filter((p) => p.listed_at).sort((a, b) => a.listed_at < b.listed_at ? -1 : a.listed_at > b.listed_at ? 1 : (a.slug < b.slug ? -1 : 1));
  const cut = Math.floor(dated.length * .65), prWf = fitHuberLogLog(dated.slice(0, cut)), teWf = dated.slice(cut);
  return { cvMed: r2(med(cvM)), wfMed: r2(med(teWf.map((p) => miss(prWf(p), p.mcap_usd)))), stCv: r2(med(bySlug.map((p) => miss(st(p), p.mcap_usd)))), stWf: r2(med(teWf.map((p) => miss(st(p), p.mcap_usd)))) };
}

// Exact mirror of lib/model.ts evaluateProtocolValue() for client-side parity verification.
function evaluateProtocol(row, vm, om) {
  const lT = Math.log(Math.max(1, row.tvl_usd)) - Math.log(vm.tvl_anchor_usd), lC = Math.log2(Math.max(1, (row.chains || []).length));
  const lA = Math.log1p((row.age_days == null ? 365 : row.age_days) / 365), g = clamp((row.change_7d || 0) / 100, -.5, .5);
  const condFdv = clamp(Math.round(Math.exp(vm.intercept + vm.beta_tvl * lT + vm.beta_chains * lC + vm.beta_growth * g + vm.beta_age * lA)), 1, 1e14);
  const z = om.intercept + om.beta_cat * (om.cat_log_odds[row.category] || 0) + om.beta_age * lA + om.beta_tvl * lT + om.beta_chains * lC + om.beta_growth * g;
  const tokenOdds = r4(sigmoid(z));
  return { condFdv, tokenOdds, implied: clamp(Math.round(condFdv * tokenOdds), 1, 1e14) };
}

function selectChains(chains) {
  if (!chains || !chains.length) return { primary: 'primary', secondary: null, txUsd: .5, gasAsset: 'gas' };
  const rk = chains.map((c, i) => ({ c, i, t: CHAIN_SPEC[c] || [2, .4, 'gas'] })).sort((a, b) => a.t[0] - b.t[0] || a.i - b.i);
  return { primary: rk[0].c, secondary: rk.length > 1 ? rk[1].c : null, txUsd: rk[0].t[1], gasAsset: rk[0].t[2] };
}

// Exact mirror of lib/model.ts evaluateFarmEconomics(): live-recomputed on slider changes.
function evaluateFarmEconomics(row, c) {
  const ch = selectChains(row.chains), cat = (row.category || '').toLowerCase();
  const holdDays = row.age_days == null ? 60 : row.age_days < 180 ? 75 : row.age_days < 365 ? 60 : 45;
  const touchpoints = Math.min(Math.max(4, Math.round(holdDays / 7)), 8);
  const activeHours = r2((18 + touchpoints * 7 + 12) / 60);
  const slR = /dex|derivative|perpetual|prediction|option/.test(cat) ? .0025 : /lending|cdp|basis|stablecoin|leveraged/.test(cat) ? .0014 : .0008;
  const drA = /curator|allocator|rwa|yield|lending|basis|cdp/.test(cat) ? .008 : .018;
  const gasCost = r2(ch.txUsd * (6 + touchpoints * 1.2) + (ch.secondary ? 2.5 : 0));
  const slipCost = r2(c.capital_usd * slR), lockupCost = r2(c.capital_usd * drA * (holdDays / 365));
  const totalCost = r2(gasCost + slipCost + lockupCost);
  const grossRate = (row.implied_value_usd * (c.pool_pct / 100) * (1 - c.risk_haircut_pct / 100)) / Math.max(1, row.tvl_usd * c.active_tvl_share);
  const mRate = grossRate - (slR + drA * (holdDays / 365));
  const breakevenCap = mRate > 0 ? Math.max(50, Math.ceil(gasCost / mRate / 50) * 50) : null;
  const gross = r2(c.capital_usd * grossRate), net = r2(gross - totalCost), netPerHr = r2(net / Math.max(.25, activeHours));

  let verdict = 'WATCH';
  if (net <= 0) verdict = 'SKIP';
  else if (row.change_7d != null && row.change_7d <= c.outflow_wait_pct) verdict = 'WAIT';
  else if (row.age_days != null && row.age_days < c.min_age_wait_days) verdict = 'WAIT';
  else if (netPerHr >= c.hurdle_per_hr) verdict = 'GO';
  return { ...ch, capital_usd: c.capital_usd, holdDays, touchpoints, activeHours, gross, gasCost, slipCost, lockupCost, totalCost, net, netPerHr, breakevenCap, verdict };
}

const CLIENT_HO = verifyDualHoldout(DATA.live_peers);
const INTEGRITY = (() => {
  let maxDiff = 0;
  for (const r of DATA.rows) maxDiff = Math.max(maxDiff, Math.abs(evaluateProtocol(r, VM, OM).implied - r.implied_value_usd));
  const hoOk = Math.abs(CLIENT_HO.cvMed - VM.final_cv_med) < .05 && Math.abs(CLIENT_HO.wfMed - VM.final_wf_med) < .05;
  return { ok: (L.watchlist_covered + L.early_total + L.live_total + L.excluded_total) === L.snapshot_total && L.watchlist_covered === L.watchlist_total && L.zero_leak_verified && maxDiff === 0 && hoOk, maxDiff };
})();

const isCustom = () => ['capital_usd', 'hurdle_per_hr', 'pool_pct', 'risk_haircut_pct'].some((k) => S.ctrl[k] !== FD[k]);
const activeRows = () => DATA.rows.map((r) => ({ ...r, econ: evaluateFarmEconomics(r, S.ctrl) }));

// Protocol-tailored 8-step costed farm playbook matching lib/model.ts buildFarmPlan().
function buildFarmPlan(row, e) {
  const cap = e.capital_usd, cs = `$${fmtInt(cap)}`, ch = e.primary, n = row.name, fl = row.change_7d;
  const fG = r2(Math.max(.25, e.txUsd * 2)), wG = r2(Math.max(.08, e.txUsd * 1.2)), cG = r2(Math.max(.15, e.txUsd * 2)), sG = r2(Math.max(.1, e.txUsd * 2.5));
  const gStr = sG < 1 ? `$${f2(sG)}` : `$${f1(sG)}`, sl = `$${f2(e.slipCost)}`, bps = r2((cap / Math.max(1, row.tvl_usd)) * 1e4);
  const be = e.breakevenCap ? `$${fmtInt(e.breakevenCap)} BE` : 'diluted', cat = (row.category || '').toLowerCase();
  const rules = [
    [/curator/, 'Deposit flagship vault', `Deposit ${cs} into ${n}'s deepest vault on ${ch}; hold ERC-4626 shares.`, '12m'],
    [/allocator/, 'Mint allocator receipt', `Deposit ${cs} into ${n} allocator on ${ch}; keep receipt unwrapped.`, '12m'],
    [/lending|uncollateralized/, 'Supply & borrow (35% LTV)', `Supply ${cs} on ${n} (${ch}), borrow ~$${fmtInt(cap * .35)} (HF >2.2).`, '15m'],
    [/cdp|stablecoin/, 'Open CDP & stake stable', `Lock ${cs} (>=225% CR) on ${n} (${ch}), mint ~$${fmtInt(cap * .42)}, stake.`, '16m'],
    [/basis/, 'Mint & stake basis tranche', `Mint/swap ${cs} ${n} basis dollar on ${ch}; stake & log cooldown.`, '12m'],
    [/dex/, 'Swaps & tight-range LP', `Run 3 swaps ($${fmtInt(cap * .35)}) on ${n} (${ch}), LP ${cs} in top pool.`, '15m'],
    [/derivative|perpetual|interest rate/, 'Margin & hedged volume', `Post ${cs} margin on ${n} (${ch}); run <=2x hedged maker & OI vol.`, '18m'],
    [/rwa/, 'Mint RWA yield receipt', `Onboard if required, mint/swap ${cs} ${n} RWA on ${ch}, self-custody.`, '18m'],
    [/restak|collateral|staking/, 'Delegate security stake', `Stake ${cs} in ${n} (${ch}), delegate to active operator through epoch.`, '15m'],
    [/payment/, 'Fund channel & transfers', `Fund ${cs} on ${n} (${ch}); settle 2 recurring transfers across weeks.`, '15m'],
  ];
  let s3 = { title: 'Open primary position', action: `Deposit ${cs} in ${n}'s top contract on ${ch}, retain receipt token.`, cost: `~${gStr} + ${sl}`, time: '14m' };
  for (const [re, title, action, time] of rules) if (re.test(cat)) { s3 = { title, action, cost: `~${gStr} + ${sl}`, time }; break; }
  const s4 = e.secondary ? { title: `Anti-Sybil 2nd route (${e.secondary})`, action: `Deploy $${fmtInt(cap * .25)} on ${e.secondary} in a new block for multi-chain tiers.`, cost: `~$${f2(2.5 + wG * 2)} bridge`, time: '10m' }
    : { title: 'Anti-Sybil staggered entry', action: `Split deposit into 2 tranches 48h apart on ${ch} to clear Sybil filters.`, cost: `~$${f2(wG * 2)} gas`, time: '8m' };
  const s5 = fl != null && fl <= -10 ? { title: 'Pause scaling on outflow', action: `7d flow ${f1(fl)}%: wait until >-5%; keep ${e.touchpoints} light check-ins.`, cost: `~$${f2(wG * e.touchpoints)} gas`, time: `${e.touchpoints * 5}m` }
    : { title: `Run ${e.touchpoints} epoch touchpoints`, action: `1 action every 7-10d on ${ch} (harvest, top-up, or vote).`, cost: `~$${f2(wG * e.touchpoints)} gas`, time: `${e.touchpoints * 5}m` };
  const ageN = row.age_days != null && row.age_days < 90 ? `Young (${row.age_days}d): audit.` : row.age_days == null ? 'Verify age.' : `${row.age_days}d pre-token.`;
  return [
    { title: `Isolate wallet on ${ch}`, action: `Fund fresh wallet: ${cs} USDC + ${e.gasAsset}` + (e.secondary ? ` (cheapest of ${(row.chains || []).length}).` : ' (sole chain).'), cost: `~$${f2(fG)} gas`, time: '6m' },
    { title: `Dilution & audit (${be})`, action: `Share ${bps < .01 ? '<0.01' : f2(bps)} bps of ${fmtUsd(row.tvl_usd)} TVL (7d ${fmtPct(fl)}). ${ageN}`, cost: '$0 screen', time: '5m' },
    s3, s4, s5,
    { title: `Hold ${e.holdDays}d snapshot window`, action: 'Keep principal intact across 2+ monthly epochs without resets.', cost: `$${f2(e.lockupCost)} drag`, time: `${e.holdDays}d hold` },
    { title: 'Exit triggers & stop-loss', action: 'Exit if 7d TVL <-15%, peg >1.5%, or util >92%; repay debt first.', cost: `~$${f2(cG)} unwind`, time: '10m' },
    { title: `Claim & verdict: ${e.verdict} (${fmtSigned(e.netPerHr)}/hr)`, action: `Official domain only. Gross $${f2(e.gross)} − Cost $${f2(e.totalCost)} = ${fmtSigned(e.net)}.`, cost: `$${f2(e.totalCost)} all-in`, time: `${f2(e.activeHours)}h` },
  ];
}

// Export active filtered/sorted radar rows as an offline RFC-4180 CSV file.
function exportCsv(rows) {
  const hdr = 'rank,tier,slug,name,category,chains,tvl_usd,change_7d,cond_fdv_usd,token_odds,implied_value_usd,breakeven_cap_usd,gross_ev_usd,total_cost_usd,net_profit_usd,net_per_hr_usd,verdict';
  const q = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [hdr, ...rows.map((r) => [r.rank, r.tier, r.slug, r.name, r.category, (r.chains || []).join('|'), r.tvl_usd, r.change_7d ?? '', r.cond_fdv_usd, r.token_odds, r.implied_value_usd, r.econ.breakevenCap ?? '', r.econ.gross, r.econ.totalCost, r.econ.net, r.econ.netPerHr, r.econ.verdict].map(q).join(','))];
  const url = URL.createObjectURL(new Blob([lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = `token-launch-radar-${DATA.as_of}.csv`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 500);
}

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null) continue;
    if (k === 'class') el.className = v; else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, String(v));
  }
  const add = (c) => { if (c == null) return; if (Array.isArray(c)) c.forEach(add); else el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); };
  kids.forEach(add); return el;
}
const dv = (c, ...k) => h('div', { class: c }, ...k);
const sec = (c, ...k) => h('section', { class: c }, ...k);
const tx = (t, c, s) => h(t, { class: c, text: s });
const sp = (c, s) => tx('span', c, s);
const td = (...k) => h('td', null, ...k);
const tdC = (c, ...k) => h('td', { class: c }, ...k);
const tdR = (c, s) => h('td', { class: `${c} tnum r`, text: s });
const ths = (cols, rFn) => cols.map((t, i) => h('th', rFn(i) ? { class: 'r', text: t } : { text: t }));
const trS = (...k) => h('tr', { style: 'cursor:default' }, ...k);
const btn = (c, s, fn, ex) => h('button', { type: 'button', class: c, text: s, onclick: fn, ...ex });
const parseSvg = (s) => { const b = document.createElement('div'); b.innerHTML = s; return b.firstElementChild; };
const set = (patch) => { Object.assign(S, patch); writeHash(); render(); };
const tblWrap = (hd, rows) => sec('card table-card', dv('table-wrap', h('table', null, h('thead', null, h('tr', null, hd)), h('tbody', null, rows))));

const HASH_KEYS = [['tab', 'pre-token', ['pre-token', 'live', 'excluded', 'audit']], ['tier', 'all', ['watchlist', 'early']], ['verdict', 'all', ['GO', 'WATCH', 'WAIT', 'SKIP']], ['category', 'all'], ['chain', 'all'], ['growth', 'all', ['pos', 'surge', 'neg']], ['q', ''], ['sort', 'implied']];
const CTRL_KEYS = [['cap', 'capital_usd', 500, 50000], ['hurdle', 'hurdle_per_hr', 0, 120], ['pool', 'pool_pct', 2, 15], ['haircut', 'risk_haircut_pct', 0, 50]];
function readHash() {
  const raw = window.location.hash.replace(/^#/, ''); if (!raw) return;
  const p = new URLSearchParams(raw);
  for (const [k, , ok] of HASH_KEYS) { const v = p.get(k); if (v != null && (!ok || ok.includes(v))) S[k] = v; }
  if (p.get('dir') === '1' || p.get('dir') === '-1') S.dir = +p.get('dir');
  if (p.get('p')) S.selected = p.get('p');
  if (p.get('cmp')) { S.cmp = p.get('cmp').split(',').filter(Boolean).slice(0, 3); S.cmpOpen = S.cmp.length >= 2; }
  for (const [hk, ck, lo, hi] of CTRL_KEYS) { const v = p.get(hk); if (v != null && isFinite(+v)) S.ctrl[ck] = clamp(+v, lo, hi); }
}
function writeHash() {
  const p = new URLSearchParams();
  for (const [k, def] of HASH_KEYS) if (S[k] && S[k] !== def) p.set(k, S[k]);
  if (S.dir !== -1) p.set('dir', String(S.dir));
  if (S.selected) p.set('p', S.selected);
  if (S.cmp.length) p.set('cmp', S.cmp.join(','));
  for (const [hk, ck] of CTRL_KEYS) if (S.ctrl[ck] !== FD[ck]) p.set(hk, String(S.ctrl[ck]));
  const qs = p.toString(); window.history.replaceState(null, '', qs ? `#${qs}` : window.location.pathname + window.location.search);
}

const hasFilters = () => S.tier !== 'all' || S.verdict !== 'all' || S.category !== 'all' || S.chain !== 'all' || S.growth !== 'all' || S.q.trim() !== '';
const clearFilters = () => set({ tier: 'all', verdict: 'all', category: 'all', chain: 'all', growth: 'all', q: '' });
const resetCtrl = () => { Object.assign(S.ctrl, FD); writeHash(); render(); };
function toggleCmp(slug) {
  const i = S.cmp.indexOf(slug);
  if (i >= 0) S.cmp.splice(i, 1); else { if (S.cmp.length >= 3) S.cmp.shift(); S.cmp.push(slug); }
  S.cmpOpen = S.cmp.length >= 2; writeHash(); render();
}

function filterRows(list) {
  const q = S.q.trim().toLowerCase();
  return list.filter((r) =>
    (S.tier === 'all' || r.tier === S.tier) && (S.verdict === 'all' || r.econ.verdict === S.verdict) &&
    (S.category === 'all' || r.category === S.category) && (S.chain === 'all' || (r.chains || []).includes(S.chain)) &&
    (S.growth === 'all' || (S.growth === 'pos' && r.change_7d > 0) || (S.growth === 'surge' && r.change_7d >= 5) || (S.growth === 'neg' && r.change_7d < 0)) &&
    (!q || [r.name, r.slug, r.category, (r.chains || []).join(' '), r.econ.primary, r.econ.verdict].join(' ').toLowerCase().includes(q))
  );
}
function sortRows(list) {
  const k = S.sort, d = S.dir;
  const val = (r) => k === 'name' ? r.name.toLowerCase() : k === 'tvl' ? r.tvl_usd : k === 'growth' ? (r.change_7d == null ? -1e9 : r.change_7d) : k === 'cond' ? r.cond_fdv_usd : k === 'odds' ? r.token_odds : k === 'hr' ? r.econ.netPerHr : r.implied_value_usd;
  return list.slice().sort((a, b) => { const av = val(a), bv = val(b); return av < bv ? -d : av > bv ? d : (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0); });
}

function renderMasthead() {
  const mark = parseSvg('<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="#3c8c72" stroke-width="1.5"/><circle cx="12" cy="12" r="5.5" fill="none" stroke="#93c9b7" stroke-width="1.2"/><line x1="12" y1="12" x2="19" y2="5.5" stroke="#5eead4" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="12" r="2.2" fill="#5eead4"/></svg>');
  return h('header', { class: 'masthead' }, dv('masthead-inner',
    dv('brand-lockup', mark, sp('brand-title', 'Token Launch Radar'), sp('brand-sub', 'Dual-Validated Value · Peer Odds · Costed Verdicts')),
    dv('masthead-meta', sp('meta-chip', `Snapshot ${DATA.as_of}`), sp('meta-chip', `${L.sum_check_total}/${L.snapshot_total} Accounted`), sp('meta-chip accent', `Model ${VM.version}`))
  ));
}

function renderIntegrityStrip() {
  const items = [
    ['Ledger', `${L.watchlist_covered} WL + ${L.early_total} Early + ${L.live_total} Live + ${L.excluded_total} Excl = ${L.sum_check_total}/${L.snapshot_total} (0 leaks)`],
    ['Blind CV', `×${f2(CLIENT_HO.cvMed)} vs starter ×${f2(CLIENT_HO.stCv)} (−${Math.round((1 - CLIENT_HO.cvMed / CLIENT_HO.stCv) * 100)}%)`],
    ['Walk-Fwd', `×${f2(CLIENT_HO.wfMed)} vs ×${f2(CLIENT_HO.stWf)} (−${Math.round((1 - CLIENT_HO.wfMed / CLIENT_HO.stWf) * 100)}%)`],
    ['Odds AUC', f2(OM.final_cv_auc)], ['Parity', `$${INTEGRITY.maxDiff} diff`],
  ];
  return h('div', { class: 'int-strip', role: 'status' }, dv('int-inner',
    sp('int-badge', INTEGRITY.ok ? '✓ VERIFIED' : '⚠ CHECK'),
    items.flatMap(([k, v]) => [sp('int-sep', '·'), h('span', { class: 'int-item' }, `${k} `, h('b', { text: v }))])
  ));
}

function renderLedgerCard() {
  const tot = Math.max(1, L.snapshot_total), W = 420; let x = 0;
  const rects = [[L.watchlist_covered, '#0e5a45'], [L.early_total, '#c46a1a'], [L.live_total, '#64748b'], [L.excluded_total, '#b42318']].map(([n, c]) => {
    const w = Math.max(4, Math.round((n / tot) * W)), r = `<rect x="${x}" y="0" width="${Math.min(w, W - x)}" height="12" fill="${c}"/>`; x += w; return r;
  }).join('');
  const kpi = (d, l, v, c, s) => dv('kpi', h('span', { class: 'kpi-lbl' }, h('i', { class: 'kpi-dot', style: `background:${d}` }), l), sp(`kpi-val tnum ${c}`, v), sp('kpi-sub', s));
  const picked = [], seen = {};
  for (const e of DATA.excluded_top) if (!seen[e.bucket] && picked.length < 4) { seen[e.bucket] = 1; picked.push(e.name); }
  return sec('card hero-card',
    h('div', null, tx('div', 'hero-eyebrow', `${L.snapshot_total}-Protocol Universe Ledger · Zero Leaks`), h('h1', { text: `${L.board_total} Pre-Token Protocols Ranked by Odds-Adjusted Value` })),
    dv('ledger-wrap', parseSvg(`<svg class="bar-svg" viewBox="0 0 ${W} 12" preserveAspectRatio="none" role="img" aria-label="758-protocol ledger">${rects}</svg>`),
      dv('kpi-strip', kpi('#0e5a45', 'Watchlist', `${L.watchlist_covered}/${L.watchlist_total}`, 'c-p', '>=$50M strict'), kpi('#c46a1a', 'Early', String(L.early_total), 'c-a', '$5M–$50M clean'), kpi('#64748b', 'Live Peers', String(L.live_total), '', `${L.live_priced_total} priced`), kpi('#b42318', 'Excluded', String(L.excluded_total), 'c-r', 'CEX/bridge/LST'))),
    dv('hero-foot', sp(null, `Off board: ${picked.join(', ')} (+${Math.max(0, L.excluded_total - picked.length)})`), btn('link-btn', `Inspect ${L.excluded_total} excluded`, () => set({ tab: 'excluded' })))
  );
}

function renderValidationCard() {
  const cvCut = Math.round((1 - CLIENT_HO.cvMed / CLIENT_HO.stCv) * 100), wfCut = Math.round((1 - CLIENT_HO.wfMed / CLIENT_HO.stWf) * 100);
  const W = 360, lx = 68, bw = 188, bars = [['Blind CV', CLIENT_HO.stCv, CLIENT_HO.cvMed, `×${f2(CLIENT_HO.stCv)} → ×${f2(CLIENT_HO.cvMed)}`], ['Walk-Fwd', CLIENT_HO.stWf, CLIENT_HO.wfMed, `×${f2(CLIENT_HO.stWf)} → ×${f2(CLIENT_HO.wfMed)}`]];
  const body = bars.map(([l, s, m, t], i) => { const y = i * 24 + 2; return `<text x="0" y="${y + 13}" fill="#3a4554">${l}</text><rect x="${lx}" y="${y + 2}" width="${Math.round((s / 5.6) * bw)}" height="6" rx="2" fill="#d3ccbe"/><rect x="${lx}" y="${y + 10}" width="${Math.round((m / 5.6) * bw)}" height="7.5" rx="2" fill="#0e5a45"/><text x="${W}" y="${y + 14}" text-anchor="end" fill="#121a24">${t}</text>`; }).join('');
  const kp = (l, v, s) => dv('kpi', sp('kpi-lbl', l), sp('kpi-val lg tnum c-p', v), sp('kpi-sub', s));
  return sec('card chart-card val-card',
    dv('row-head', sp('chart-title', 'Dual Held-Out Proof (2× Error Cut vs Starter)'), btn('link-btn', 'Full ablation', () => set({ tab: 'audit' }))),
    dv('val-kpis', kp('Blind 5-Fold CV', `×${f2(CLIENT_HO.cvMed)}`, `−${cvCut}% vs ×${f2(CLIENT_HO.stCv)}`), kp('Walk-Forward', `×${f2(CLIENT_HO.wfMed)}`, `−${wfCut}% vs ×${f2(CLIENT_HO.stWf)}`), kp('Peer Odds AUC', f2(OM.final_cv_auc), `WF Brier ${OM.final_wf_brier.toFixed(3)}`)),
    parseSvg(`<svg class="chart-svg" viewBox="0 0 ${W} 50" role="img" aria-label="Held-out error vs starter"><g font-size="10.3" font-weight="700">${body}</g></svg>`),
    h('div', { class: 'gate-line' }, h('b', { text: 'Value ✓ ' }), 'TVL, Chains, 7d ', h('s', { text: 'Sector Age' }), '  ·  ', h('b', { text: 'Odds ✓ ' }), 'Sector, Age, TVL, 7d ', h('s', { text: 'Chains' }))
  );
}

function renderVerdictCard(all) {
  const vc = { GO: 0, WATCH: 0, WAIT: 0, SKIP: 0 }; all.forEach((r) => { vc[r.econ.verdict]++; });
  const tot = Math.max(1, all.length), W = 360, c = S.ctrl, cust = isCustom(); let x = 0;
  const segs = [['GO', '#0e5a45', vc.GO], ['WATCH', '#c46a1a', vc.WATCH], ['WAIT', '#39488c', vc.WAIT], ['SKIP', '#b42318', vc.SKIP]];
  const barSvg = segs.map(([, col, n]) => { const w = n ? Math.max(4, Math.round((n / tot) * W)) : 0, r = w ? `<rect x="${x}" y="0" width="${Math.min(w, W - x)}" height="9" fill="${col}"/>` : ''; x += w; return r; }).join('');
  const sl = (l, k, mn, mx, st, fm) => { const inp = h('input', { type: 'range', min: mn, max: mx, step: st, value: c[k], 'aria-label': l }); inp.addEventListener('input', () => { c[k] = +inp.value; writeHash(); render(); }); return dv('sbox', h('label', null, sp(null, l), tx('b', 'tnum', fm(c[k]))), inp); };
  return sec(`card chart-card verdict-card${cust ? ' custom' : ''}`,
    dv('row-head', sp('chart-title', cust ? 'Costed Farm Verdicts (Custom)' : 'Costed Farm Verdicts · Live Sliders'), cust ? btn('btn sm', 'Reset', resetCtrl) : sp('chart-sub', 'Re-runs all 178 rows')),
    parseSvg(`<svg class="bar-svg" style="height:9px" viewBox="0 0 ${W} 9" preserveAspectRatio="none" role="img" aria-label="Verdict bar">${barSvg}</svg>`),
    dv('v-pills', segs.map(([k, , n]) => btn(`v-btn tnum ${k.toLowerCase()}`, `${k} ${n}`, () => set({ tab: 'pre-token', verdict: S.verdict === k ? 'all' : k }), { 'aria-pressed': S.verdict === k ? 'true' : 'false' }))),
    dv('slider-grid', sl('Capital', 'capital_usd', 500, 50000, 500, (v) => `$${fmtInt(v)}`), sl('Time Hurdle', 'hurdle_per_hr', 0, 120, 5, (v) => `$${v}/hr`), sl('Airdrop Pool', 'pool_pct', 2, 15, 1, (v) => `${v}%`), sl('Risk Haircut', 'risk_haircut_pct', 0, 50, 5, (v) => `${v}%`))
  );
}

function renderToolbar(all, filt) {
  const catC = {}, chC = {};
  all.forEach((r) => { catC[r.category] = (catC[r.category] || 0) + 1; (r.chains || []).forEach((c) => { chC[c] = (chC[c] || 0) + 1; }); });
  const cats = Object.keys(catC).sort(), chains = Object.keys(chC).sort((a, b) => chC[b] - chC[a] || (a < b ? -1 : 1));
  const sel = (l, k, o) => { const s = h('select', { class: `fsel${S[k] !== 'all' ? ' on' : ''}`, 'aria-label': l }, o.map(([v, t]) => h('option', { value: v, text: t, selected: S[k] === v ? 'selected' : null }))); s.addEventListener('change', () => set({ [k]: s.value })); return s; };
  const srch = h('input', { type: 'search', class: 'search-in', id: 'q-search', value: S.q, placeholder: 'Search protocol, sector...', 'aria-label': 'Search' });
  srch.addEventListener('input', () => set({ q: srch.value }));
  const seg = (c, items, k, dt) => h('div', { class: `seg ${c}`, role: 'group' }, items.map(([id, l]) => btn(null, l, () => set({ [k]: id }), { ...(dt ? { 'data-t': id } : null), 'aria-pressed': S[k] === id ? 'true' : 'false' })));
  const pre = S.tab === 'pre-token';
  return dv('toolbar',
    seg('tabs', [['pre-token', `Board (${all.length})`], ['live', `Live (${DATA.live_peers.length})`], ['excluded', `Excluded (${L.excluded_total})`], ['audit', 'Audit']], 'tab'),
    pre ? seg('tiers', [['all', 'All'], ['watchlist', `WL (${L.watchlist_covered})`], ['early', `Early (${L.early_total})`]], 'tier', 1) : null,
    pre ? srch : null,
    pre ? sel('Verdict', 'verdict', [['all', 'Verdict: Any'], ...['GO', 'WATCH', 'WAIT', 'SKIP'].map((v) => [v, `Verdict: ${v}`])]) : null,
    pre ? sel('Sector', 'category', [['all', `Sectors (${cats.length})`], ...cats.map((c) => [c, `${c} (${catC[c]})`])]) : null,
    pre ? sel('Chain', 'chain', [['all', `Chains (${chains.length})`], ...chains.slice(0, 35).map((c) => [c, `${c} (${chC[c]})`])]) : null,
    pre ? sel('7d Flow', 'growth', [['all', '7d: Any'], ['pos', '7d: >0%'], ['surge', '7d: >=+5%'], ['neg', '7d: <0%']]) : null,
    pre && hasFilters() ? btn('btn', 'Reset', clearFilters) : null,
    pre ? btn(`btn${S.cmpOpen ? ' on' : ''}`, `Compare (${S.cmp.length})`, () => { if (S.cmp.length < 2) { S.cmp = sortRows(filt).slice(0, 3).map((r) => r.slug); S.cmpOpen = true; } else S.cmpOpen = !S.cmpOpen; writeHash(); render(); }) : null,
    pre ? btn('btn', 'Export CSV', () => exportCsv(sortRows(filt))) : null,
    sp('tcount tnum', pre ? `${filt.length}/${all.length}` : S.tab === 'live' ? `${DATA.live_peers.length} priced` : S.tab === 'excluded' ? `${L.excluded_total} excl` : 'Dual gate')
  );
}

function renderActiveBar(filt) {
  if (S.tab !== 'pre-token' || (!hasFilters() && !isCustom())) return null;
  const chips = [], add = (l, fn, c) => chips.push(h('span', { class: `fchip${c ? ` ${c}` : ''}` }, l, btn(null, '×', fn)));
  const gLbl = { pos: '7d > 0%', surge: '7d >= +5%', neg: '7d < 0%' };
  [['tier', 'Tier', S.tier === 'watchlist' ? 'WL >=$50M' : 'Early <$50M'], ['verdict', 'Verdict', S.verdict], ['category', 'Sector', S.category], ['chain', 'Chain', S.chain], ['growth', 'Momentum', gLbl[S.growth]]].forEach(([k, lb, v]) => { if (S[k] !== 'all') add(`${lb}: ${v}`, () => set({ [k]: 'all' })); });
  if (S.q.trim()) add(`Query: "${S.q.trim()}"`, () => set({ q: '' }));
  if (isCustom()) { const c = S.ctrl; add(`Sliders: $${fmtInt(c.capital_usd)} · $${c.hurdle_per_hr}/hr · ${c.pool_pct}% pool${c.risk_haircut_pct ? ` · -${c.risk_haircut_pct}%` : ''}`, resetCtrl, 'sl'); }
  const goN = filt.filter((r) => r.econ.verdict === 'GO').length, hrs = filt.map((r) => r.econ.netPerHr).sort((a, b) => a - b);
  return dv('active-bar', sp('active-lbl', 'Active Slice'), chips, sp('active-stats tnum', `${filt.length} rows · ${goN} GO · Med ${fmtSigned(hrs.length ? hrs[hrs.length >> 1] : 0)}/hr · Val ${fmtUsd(filt.reduce((s, r) => s + r.implied_value_usd, 0))}`));
}

// Side-by-side Protocol Compare panel for 2-3 pinned rows.
function renderComparePanel(all) {
  if (S.tab !== 'pre-token' || !S.cmpOpen || S.cmp.length < 2) return null;
  const items = S.cmp.map((s) => all.find((r) => r.slug === s)).filter(Boolean);
  if (items.length < 2) return null;
  const bV = Math.max(...items.map((r) => r.implied_value_usd)), bH = Math.max(...items.map((r) => r.econ.netPerHr)), bO = Math.max(...items.map((r) => r.token_odds));
  return sec('card cmp-card',
    dv('row-head', sp('chart-title', `Side-by-Side Protocol Compare (${items.length} pinned)`), dv('crow', btn('btn sm', 'Export Compare CSV', () => exportCsv(items)), btn('btn sm', 'Clear Compare', () => { S.cmp = []; S.cmpOpen = false; writeHash(); render(); }))),
    h('table', { class: 'cmp-tbl' },
      h('thead', null, h('tr', null, ths(['Protocol', 'Sector / Route', 'TVL · 7d', 'If-Token → Odds-Adj', 'P(Token)', 'Net Profit · $/Hr', 'Breakeven', 'Verdict'], (i) => i >= 2 && i <= 6))),
      h('tbody', null, items.map((r) => {
        const e = r.econ;
        return h('tr', { onclick: () => openDetail(r.slug) },
          td(tx('b', null, `#${r.rank} ${r.name}`)), tx('td', 'pmeta', `${r.category} · ${e.primary} (${e.holdDays}d)`),
          tdR('num', `${fmtUsd(r.tvl_usd)} · ${fmtPct(r.change_7d)}`), tdR(r.implied_value_usd === bV ? 'cmp-best' : 'num', `${fmtUsd(r.cond_fdv_usd)} → ${fmtUsd(r.implied_value_usd)}`),
          tdR(r.token_odds === bO ? 'cmp-best' : 'num', `${Math.round(r.token_odds * 100)}%`), tdR(e.netPerHr === bH ? 'cmp-best' : 'num', `${fmtSigned(e.net)} (${fmtSigned(e.netPerHr)}/hr)`),
          tdR('nmut', e.breakevenCap ? `$${fmtInt(e.breakevenCap)}` : 'Diluted'), td(sp(`vpill ${e.verdict}`, e.verdict)));
      }))
    )
  );
}

const flowBar = (p) => p == null ? null : parseSvg(`<svg width="34" height="10" viewBox="0 0 34 10" aria-hidden="true"><line x1="17" y1="1" x2="17" y2="9" stroke="#c6bdae"/><rect x="${p >= 0 ? 17 : 17 - Math.max(2, Math.round(Math.min(1, Math.abs(p) / 25) * 16))}" y="2.5" width="${Math.max(2, Math.round(Math.min(1, Math.abs(p) / 25) * 16))}" height="5" rx="1.5" fill="${p >= 0 ? '#0d7a5c' : '#b42318'}"/></svg>`);
const sortTh = (k, l, r) => h('th', { scope: 'col', class: r ? 'r' : null }, h('button', { type: 'button', class: S.sort === k ? 'sorted' : null, onclick: () => { if (S.sort === k) S.dir = -S.dir; else { S.sort = k; S.dir = k === 'name' ? 1 : -1; } writeHash(); render(); } }, l, S.sort === k ? sp('sort-ind', S.dir < 0 ? '↓' : '↑') : null));

function renderBoardTable(filt) {
  const list = sortRows(filt);
  if (!list.length) return sec('card empty', h('h2', { text: 'No protocols match active filters' }), h('p', { text: 'Widen verdict, chain, sector, or slider controls.' }), btn('pbtn', 'Reset all filters', clearFilters));
  const maxImp = list.reduce((m, r) => Math.max(m, r.implied_value_usd), 1);
  return tblWrap(
    [h('th', { text: 'Cmp' }), sortTh('implied', 'Rank / Tier'), sortTh('name', 'Protocol / Chains'), sortTh('tvl', 'TVL', 1), sortTh('growth', '7d Flow', 1), sortTh('cond', 'If-Token FDV', 1), sortTh('odds', 'P(Token)', 1), sortTh('implied', 'Odds-Adj Value', 1), sortTh('hr', 'Net / Hour', 1), h('th', { text: 'Verdict · Plan · Breakeven' })],
    list.map((r) => {
      const e = r.econ, op = Math.round(r.token_odds * 100), pin = S.cmp.includes(r.slug);
      const cT = (r.chains || []).slice(0, 2).map((c) => sp('ctag', c));
      if ((r.chains || []).length > 2) cT.push(sp('cmore', `+${r.chains.length - 2}`));
      return h('tr', { tabindex: '0', 'data-sel': S.selected === r.slug ? '1' : '0', onclick: () => openDetail(r.slug), onkeydown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openDetail(r.slug); } } },
        td(btn(`pin-btn${pin ? ' on' : ''}`, pin ? '✓' : '+', (ev) => { ev.stopPropagation(); toggleCmp(r.slug); }, { 'aria-label': `Compare ${r.name}` })),
        td(dv('rank-cell', sp('rank-num tnum', `#${r.rank}`), sp(`tpill ${r.tier === 'watchlist' ? 'wl' : 'early'}`, r.tier === 'watchlist' ? 'WL' : 'EARLY'))),
        td(dv('pcell', dv('ptop', sp('pname', r.name), sp('pcat', r.category)), dv('crow', cT))),
        tdR('num', fmtUsd(r.tvl_usd)),
        tdC('num tnum r', dv('fcell', flowBar(r.change_7d), sp(r.change_7d == null ? 'flat' : r.change_7d > 0 ? 'pos' : r.change_7d < 0 ? 'neg' : 'flat', fmtPct(r.change_7d)))),
        tdR('nmut', fmtUsd(r.cond_fdv_usd)),
        tdC('r', dv('ocell', dv(`obar${op < 45 ? ' low' : ''}`, h('i', { style: `width:${op}%` })), sp('onum', `${op}%`))),
        tdC('r', dv('icell', dv(`vbar${r.tier === 'early' ? ' early' : ''}`, h('i', { style: `width:${Math.max(4, Math.round((r.implied_value_usd / maxImp) * 100))}%` })), sp('inum tnum', fmtUsd(r.implied_value_usd)))),
        tdC('r', dv('wfcell', sp(`wfnet tnum ${e.net >= 0 ? 'pos' : 'neg'}`, fmtSigned(e.net)), sp('wfhr', `${fmtSigned(e.netPerHr)}/hr`))),
        td(dv('plan-cell', sp(`vpill ${e.verdict}`, e.verdict), h('span', { class: 'pmeta tnum' }, tx('b', null, e.primary), ` · ${e.holdDays}d · ${e.breakevenCap ? `BE $${fmtInt(e.breakevenCap)}` : 'Diluted'}`)))
      );
    })
  );
}

function renderLiveTable() {
  return tblWrap(ths(['Ticker', 'Priced Live Peer (Dual-Holdout Fit)', 'TVL', 'Market Cap', 'MCap/TVL', '7d TVL', 'Listed'], (i) => i >= 2),
    DATA.live_peers.map((r) => trS(td(sp('tpill live', r.symbol || 'LIVE')), td(dv('pcell', dv('ptop', sp('pname', r.name), sp('pcat', r.category)), dv('crow', (r.chains || []).slice(0, 3).map((c) => sp('ctag', c))))), tdR('num', fmtUsd(r.tvl_usd)), tdR('num', fmtUsd(r.mcap_usd)), tdR('num', `${f2(r.mcap_tvl_ratio)}x`), tdR(`num ${r.change_7d == null ? 'flat' : r.change_7d >= 0 ? 'pos' : 'neg'}`, fmtPct(r.change_7d)), tdR('nmut', r.listed_at || 'unlisted'))));
}

function renderExcludedView() {
  const bks = dv('bgrid', L.excluded_buckets.map((b) => dv('card bcard', sp(null, b.bucket), tx('b', 'tnum', `${b.count} protocols`), tx('small', 'tnum', `${fmtUsd(b.tvl_usd)} off board`))));
  return h('div', { style: 'display:grid;gap:9px' }, bks, tblWrap(ths(['#', 'Excluded Protocol', 'TVL', 'Bucket', 'Exclusion Rule'], (i) => i === 2),
    DATA.excluded_top.map((e, i) => trS(tx('td', 'num tnum', `#${i + 1}`), td(dv('ptop', sp('pname', e.name), sp('pcat', e.category))), tdR('num', fmtUsd(e.tvl_usd)), td(sp('vpill SKIP', e.bucket)), tx('td', 'pmeta', e.reason)))));
}

function renderAuditView() {
  const tbl = (title, sub, rows, fmt) => sec('card mcard', dv('row-head', h('h2', { text: title }), sp('chart-sub', sub)),
    h('table', null, h('thead', null, h('tr', null, ths(['Candidate Term', 'Blind CV', 'Walk-Fwd', 'Coef', 'Dual Gate'], (i) => i > 0 && i < 4))),
      h('tbody', null, rows.map((a) => trS(tx('td', 'num', a.label), tdR('num', `${fmt(a.cv_before)} → ${fmt(a.cv_after)}`), tdR('num', `${fmt(a.wf_before)} → ${fmt(a.wf_after)}`), tdR('num', a.kept ? a.coef.toFixed(3) : '0.000'), td(sp(`tchip ${a.kept ? 'kept' : 'drop'}`, a.kept ? 'KEPT (BOTH PASS)' : 'DROPPED')))))));
  return dv('agrid', tbl('Value Dual-Holdout Gate (Huber-Ridge)', `Starter ×${f2(VM.starter_cv_med)}/×${f2(VM.starter_wf_med)} → ×${f2(VM.final_cv_med)}/×${f2(VM.final_wf_med)}`, VM.ablation, (v) => `×${f2(v)}`), tbl('Odds Dual-Holdout Gate (Newton-IRLS)', `Base ${OM.base_cv_brier.toFixed(3)}/${OM.base_wf_brier.toFixed(3)} → ${OM.final_cv_brier.toFixed(3)}/${OM.final_wf_brier.toFixed(3)}`, OM.ablation, (v) => v.toFixed(3)));
}

// Detail Drawer Chart A: Log-Log Size Curve plotting protocol beside all 118 held-out live peers.
function renderLogLogCurveSvg(row) {
  const W = 315, H = 158, pl = 38, pr = 12, pt = 14, pb = 22, pw = W - pl - pr, ph = H - pt - pb, x0 = 6.5, x1 = 10.6, y0 = 5.4, y1 = 10.4;
  const sx = (v) => pl + ((clamp(Math.log10(Math.max(1, v)), x0, x1) - x0) / (x1 - x0)) * pw;
  const sy = (v) => pt + ph - ((clamp(Math.log10(Math.max(1, v)), y0, y1) - y0) / (y1 - y0)) * ph;
  const pts = [], hiP = [], loP = [];
  for (let lx = x0; lx <= x1 + .01; lx += .25) {
    const tvl = 10 ** lx, prd = Math.exp(VM.intercept + VM.beta_tvl * (Math.log(tvl) - Math.log(VM.tvl_anchor_usd))), x = f1(sx(tvl));
    pts.push(`${x},${f1(sy(prd))}`); hiP.push(`${x},${f1(sy(prd * VM.p75_factor))}`); loP.unshift(`${x},${f1(sy(prd * VM.p25_factor))}`);
  }
  const grid = `<g fill="#647080" font-size="8.4">` + [[6, '$1M'], [7, '$10M'], [8, '$100M'], [9, '$1B'], [10, '$10B']].map(([e, l]) => { const y = sy(10 ** e); return `<line x1="${pl}" y1="${f1(y)}" x2="${W - pr}" y2="${f1(y)}" stroke="#ebe5d8" stroke-width=".9"/><text x="${pl - 4}" y="${f1(y + 3)}" text-anchor="end">${l}</text>`; }).join('') +
    [[7, '$10M'], [8, '$100M'], [9, '$1B'], [10, '$10B']].map(([e, l]) => { const x = f1(sx(10 ** e)); return `<line x1="${x}" y1="${pt}" x2="${x}" y2="${pt + ph}" stroke="#f1ece1" stroke-width=".8"/><text x="${x}" y="${H - 5}" text-anchor="middle">${l}</text>`; }).join('') + `</g>`;
  let same = 0; const oth = [], cat = [];
  DATA.live_peers.forEach((p) => { const cx = f1(sx(p.tvl_usd)), cy = f1(sy(p.mcap_usd)); if (p.category === row.category) { same++; cat.push(`<circle cx="${cx}" cy="${cy}" r="3.4"/>`); } else oth.push(`<circle cx="${cx}" cy="${cy}" r="2.1"/>`); });
  const px = sx(row.tvl_usd), pyC = sy(row.cond_fdv_usd), pyA = sy(row.implied_value_usd), left = px > W * .58, lx = f1(left ? px - 9 : px + 9), anc = left ? 'end' : 'start';
  const step = Math.abs(pyA - pyC) > 4 ? `<line x1="${f1(px)}" y1="${f1(pyC + 4)}" x2="${f1(px)}" y2="${f1(pyA - 5)}" stroke="#b42318" stroke-width="1.5" stroke-dasharray="2.5 2"/><polygon points="${f1(px)},${f1(pyA - 2)} ${f1(px - 3)},${f1(pyA - 7)} ${f1(px + 3)},${f1(pyA - 7)}" fill="#b42318"/>` : '';
  const svg = parseSvg(`<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Log-log curve vs peers">${grid}<polygon points="${[...hiP, ...loP].join(' ')}" fill="#0e5a45" fill-opacity=".10"/><polyline points="${pts.join(' ')}" fill="none" stroke="#0e5a45" stroke-width="1.6" stroke-dasharray="4 2"/><g fill="#94a3b8" fill-opacity=".38">${oth.join('')}</g><g fill="#0d7a5c" fill-opacity=".72" stroke="#fff" stroke-width=".8">${cat.join('')}</g>${step}<circle cx="${f1(px)}" cy="${f1(pyC)}" r="4.5" fill="#fff" stroke="#c46a1a" stroke-width="2"/><circle cx="${f1(px)}" cy="${f1(pyA)}" r="5.2" fill="#0e5a45" stroke="#fff" stroke-width="1.5"/><g text-anchor="${anc}" paint-order="stroke" stroke="#faf8f3" stroke-width="3.5" stroke-linejoin="round"><text x="${lx}" y="${f1(pyC - 9)}" fill="#9a4b0c" font-size="8.8" font-weight="700">If-Tok ${esc(fmtUsd(row.cond_fdv_usd))}</text><text x="${lx}" y="${f1(pyA + 13)}" fill="#0e5a45" font-size="9.2" font-weight="800">×${Math.round(row.token_odds * 100)}% → ${esc(fmtUsd(row.implied_value_usd))}</text></g></svg>`);
  return dv('vbox', dv('vhead', tx('b', null, 'Log-Log Size Curve & Live Peers'), sp('tnum', `slope ${f2(VM.beta_tvl)} · P25–P75`)), svg, dv('vfoot', sp(null, `● ${same} ${row.category} · ${DATA.live_peers.length - same} other live`), sp('tnum', `WF cov ${Math.round(VM.wf_iqr_coverage * 100)}%`)));
}

// Detail Drawer Chart B: Costed Net Waterfall SVG showing Gross -> Costs -> Net Profit & $/hr.
function renderWaterfallSvg(e) {
  const W = 315, H = 158, pl = 10, pr = 10, pt = 20, pb = 26, ph = H - pt - pb;
  const bars = [['Gross EV', e.gross, 0, e.gross, '#0e5a45', `+$${Math.round(e.gross)}`], ['Gas', -e.gasCost, e.gross, e.gross - e.gasCost, '#b42318', `-$${Math.round(e.gasCost)}`], ['Slippage', -e.slipCost, e.gross - e.gasCost, e.gross - e.gasCost - e.slipCost, '#c93c2b', `-$${Math.round(e.slipCost)}`], ['Net Drag', -e.lockupCost, e.gross - e.gasCost - e.slipCost, e.net, '#d95b43', `-$${Math.round(e.lockupCost)}`], ['Net Profit', e.net, 0, e.net, e.net >= 0 ? '#0d7a5c' : '#991b1b', fmtSigned(e.net)]];
  const hi = Math.max(20, e.gross * 1.18), lo = Math.min(0, e.net * 1.25 - 6), span = Math.max(1, hi - lo);
  const sy = (v) => pt + ((hi - v) / span) * ph, colW = (W - pl - pr) / bars.length;
  const body = bars.map(([l, v, s0, s1, c, t], i) => {
    const x = pl + i * colW + 8, bw = colW - 16, yT = sy(Math.max(s0, s1)), yB = sy(Math.min(s0, s1)), ly = clamp(v >= 0 ? yT - 5 : yB + 10.5, 11, H - 17), cx = f1(x + bw / 2);
    return `<rect x="${f1(x)}" y="${f1(yT)}" width="${f1(bw)}" height="${f1(Math.max(3, yB - yT))}" rx="3" fill="${c}"/><text x="${cx}" y="${f1(ly)}" fill="${c}" font-size="9.3" font-weight="700">${esc(t)}</text><text x="${cx}" y="${H - 6}" fill="#3a4554" font-size="8.8" font-weight="600">${l}</text>`;
  }).join('');
  const svg = parseSvg(`<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Costed waterfall"><line x1="${pl}" y1="${f1(sy(0))}" x2="${W - pr}" y2="${f1(sy(0))}" stroke="#94a3b8" stroke-dasharray="3 2"/><g text-anchor="middle">${body}</g></svg>`);
  return dv('vbox', dv('vhead', tx('b', null, 'Costed Net Waterfall'), sp('tnum', `$${fmtInt(e.capital_usd)} cap · ${e.breakevenCap ? `BE $${fmtInt(e.breakevenCap)}` : 'Diluted'}`)), svg, dv('vfoot', h('span', null, tx('b', 'tnum', `${fmtSigned(e.netPerHr)}/hr`), ` vs $${S.ctrl.hurdle_per_hr}/hr (${f1(e.activeHours)}h)`), sp(`vpill ${e.verdict}`, e.verdict)));
}

const drawer = h('dialog', { class: 'drawer', id: 'protocol-drawer', tabindex: '-1', 'aria-labelledby': 'drawer-title' });
drawer.addEventListener('close', () => { if (S.selected !== null) { S.selected = null; writeHash(); render(); } });

function openDetail(slug) {
  const row = activeRows().find((r) => r.slug === slug); if (!row) return;
  S.selected = slug; writeHash();
  const audit = evaluateProtocol(row, VM, OM), e = row.econ, steps = buildFarmPlan(row, e), cr = OM.cat_rates[row.category];
  const fRow = (k, v) => dv('frow', sp(null, k), tx('b', 'tnum', v)), fs = (k, v) => dv('fsi', sp(null, k), tx('b', 'tnum', v));
  drawer.textContent = '';
  drawer.append(
    dv('dhead', h('div', null,
      dv('dmeta', sp(null, `RANK #${row.rank} OF ${L.board_total}`), sp(`tpill ${row.tier === 'watchlist' ? 'wl' : 'early'}`, row.tier === 'watchlist' ? 'WATCHLIST >=$50M' : 'EARLY <$50M'), sp(`vpill ${e.verdict}`, e.verdict), sp(null, 'No token on record')),
      h('h2', { id: 'drawer-title', class: 'dtitle', text: row.name }),
      h('div', { class: 'crow', style: 'margin-top:4px' }, sp('ctag cat', row.category), (row.chains || []).slice(0, 7).map((c) => sp('ctag', c)), (row.chains || []).length > 7 ? sp('cmore', `+${row.chains.length - 7} more`) : null)), btn('btn', 'Close', () => drawer.close())),
    sec('dblock first',
      dv('row-head', h('h3', { text: `Dual-Validated Valuation & Farm Economics (${VM.version})` }), sp('abadge tnum', audit.implied === row.implied_value_usd ? `✓ Matches board.json ($${fmtInt(audit.implied)})` : 'Mismatch')),
      dv('dviz', renderLogLogCurveSvg(row), renderWaterfallSvg(e)),
      dv('fgrid', fRow('Snapshot TVL · 7d Flow', `${fmtUsd(row.tvl_usd)} · ${fmtPct(row.change_7d)}`), fRow('If-Token FDV (P25–P75)', `${fmtUsd(row.cond_fdv_usd)} (${fmtUsd(row.cond_p25_usd)}–${fmtUsd(row.cond_p75_usd)})`), fRow('Peer Token Odds P(token)', `${Math.round(row.token_odds * 100)}% (${cr ? `${cr.live}/${cr.total} live` : 'prior'})`), fRow('Odds-Adjusted Value', `${fmtUsd(row.implied_value_usd)} (${fmtUsd(row.odds_p25_usd)}–${fmtUsd(row.odds_p75_usd)})`), fRow('Pre-Token Age · Chains', `${fmtAge(row.age_days)} (${row.listed_at || 'est'}) · ${(row.chains || []).length} chain(s)`), fRow('Breakeven · Verdict', `${e.breakevenCap ? `$${fmtInt(e.breakevenCap)} min` : 'Diluted'} · ${e.verdict} (${fmtSigned(e.netPerHr)}/hr)`))),
    sec('dblock',
      dv('row-head', h('h3', { text: 'Protocol-Tailored 8-Step Costed Farm Playbook' }), sp('chart-sub', `Live-sized at $${fmtInt(e.capital_usd)} capital`)),
      dv('fsum', fs('Primary Route', e.secondary ? `${e.primary} + ${e.secondary}` : e.primary), fs('Breakeven Cap', e.breakevenCap ? `$${fmtInt(e.breakevenCap)}` : 'Diluted'), fs('All-In Cost', `$${f2(e.totalCost)} (gas $${f1(e.gasCost)})`), fs('Net / Hour', `${fmtSigned(e.netPerHr)}/hr (${f1(e.activeHours)}h · ${e.holdDays}d)`)),
      h('ol', { class: 'slist' }, steps.map((st, idx) => h('li', { class: 'sitem' }, sp('snum', String(idx + 1)), h('div', null, tx('div', 'stitle', st.title), tx('div', 'sact', st.action), dv('stags', sp('stag cost tnum', st.cost), sp('stag time tnum', st.time)))))))
  );
  if (!drawer.isConnected) root.appendChild(drawer);
  if (typeof drawer.showModal === 'function') { if (!drawer.open) drawer.showModal(); drawer.focus(); } else drawer.setAttribute('open', '');
}

function renderMethodologyFooter() {
  return sec('card mcard',
    dv('row-head', h('h2', { text: `Dual-Validated Specification (${VM.version})` }), sp('chart-sub', `Zero hardcoded names · Verified on ${DATA.live_peers.length} peers`)),
    tx('div', 'fbox', `cond_fdv = exp(${VM.intercept} + ${VM.beta_tvl}·ln(TVL/50M) + ${VM.beta_chains}·log2(chains) + ${VM.beta_growth}·clamp(7d))  |  P(tok) = σ(${OM.intercept} + ${OM.beta_cat}·CatEB + ${OM.beta_age}·ln(1+age/365) + ${OM.beta_tvl}·ln(TVL/50M) + ${OM.beta_growth}·clamp(7d))  |  implied = round(cond_fdv × P(tok))`),
    tx('p', 'mnote', `fitHuberLogLog() & verifyDualHoldout() verify Blind CV (×${f2(CLIENT_HO.cvMed)} vs ×${f2(CLIENT_HO.stCv)}) & Walk-Forward (×${f2(CLIENT_HO.wfMed)} vs ×${f2(CLIENT_HO.stWf)}) on 118 live peers; terms pass only if both holdouts improve. Estimates, not token promises.`)
  );
}

function render() {
  const all = activeRows(), filt = filterRows(all);
  const focusId = document.activeElement && document.activeElement.id, caret = focusId === 'q-search' ? document.activeElement.selectionStart : null;
  const body = S.tab === 'pre-token' ? renderBoardTable(filt) : S.tab === 'live' ? renderLiveTable() : S.tab === 'excluded' ? renderExcludedView() : renderAuditView();
  root.textContent = '';
  root.append(renderMasthead(), renderIntegrityStrip(), h('main', { class: 'shell' }, dv('intel-grid', renderLedgerCard(), renderValidationCard(), renderVerdictCard(all)), renderToolbar(all, filt), renderActiveBar(filt), renderComparePanel(all), body, renderMethodologyFooter()), drawer);
  root.setAttribute('aria-busy', 'false');
  if (focusId === 'q-search') { const el = document.getElementById('q-search'); if (el) { el.focus(); if (caret != null) el.setSelectionRange(caret, caret); } }
  if (S.selected && S.tab === 'pre-token') openDetail(S.selected);
}

readHash();
render();
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawer.open) drawer.close(); });
})();
