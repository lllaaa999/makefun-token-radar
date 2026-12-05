// Token Launch Radar v3-dual — Offline Interactive Dashboard
// Verifies board.json parity, renders the 758-protocol ledger & dual-holdout validation audit,
// re-runs costed net-per-hour farm verdicts live via sliders, and plots log-log peer curves.
(() => {
  'use strict';
  const DATA = window.RADAR;
  if (!DATA) return;

  const root = document.getElementById('radar-app');
  const VM = DATA.value_model, OM = DATA.odds_model, FD = DATA.farm_defaults, L = DATA.ledger;
  const state = {
    tab: 'pre-token', tier: 'all', verdict: 'all', category: 'all', chain: 'all', growth: 'all',
    q: '', sort: 'implied', dir: -1, selected: null, controls: { ...FD },
  };

  const CHAIN_SPEC = {
    Solana: [1, .05, 'SOL'], Sui: [1, .04, 'SUI'], Aptos: [1, .04, 'APT'], Algorand: [1, .02, 'ALGO'],
    Stellar: [1, .02, 'XLM'], Noble: [1, .05, 'USDC'], Tron: [2, .35, 'TRX'], Ton: [1, .06, 'TON'],
    Near: [1, .03, 'NEAR'], Hedera: [1, .02, 'HBAR'], Avalanche: [2, .2, 'AVAX'], Binance: [2, .25, 'BNB'],
    BSC: [2, .25, 'BNB'], Bitcoin: [3, 3.5, 'BTC'], Bittensor: [2, .5, 'TAO'], Ripple: [1, .03, 'XRP'],
    BSquared: [2, .8, 'native gas'], CORE: [2, .8, 'native gas'], Ethereum: [4, 6.0, 'ETH'],
  };
  'Base,Arbitrum,Optimism,Ink,Unichain,Polygon,Monad,Hyperliquid L1,Plasma,Plume Mainnet,Flare,Scroll,Linea,Blast,Berachain,Sonic,Katana,Arc,Corn,Pharos,Sophon,Mezo,Robinhood Chain,Citrea,Gnosis,Celo,Mantle,Starknet,zkSync Era,Mode,Sei'
    .split(',').forEach((c) => { CHAIN_SPEC[c] = [1, .12, 'ETH/gas']; });

  const r2 = (n) => Math.round(n * 100) / 100;
  const r4 = (n) => Math.round(n * 1e4) / 1e4;
  const f1 = (n) => n.toFixed(1);
  const f2 = (n) => n.toFixed(2);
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

  // Exact mirror of lib/model.ts evaluateProtocolValue() for client-side parity verification.
  function evaluateProtocol(row, vm, om) {
    const logTvl = Math.log(Math.max(1, row.tvl_usd)) - Math.log(vm.tvl_anchor_usd);
    const logCh = Math.log2(Math.max(1, (row.chains || []).length));
    const logAge = Math.log1p((row.age_days == null ? 365 : row.age_days) / 365);
    const g = clamp((row.change_7d == null ? 0 : row.change_7d) / 100, -0.5, 0.5);
    const condFdv = clamp(Math.round(Math.exp(vm.intercept + vm.beta_tvl * logTvl + vm.beta_chains * logCh + vm.beta_growth * g + vm.beta_age * logAge)), 1, 1e14);
    const z = om.intercept + om.beta_cat * (om.cat_log_odds[row.category] || 0) + om.beta_age * logAge + om.beta_tvl * logTvl + om.beta_chains * logCh + om.beta_growth * g;
    const tokenOdds = r4(sigmoid(z));
    return { condFdv, tokenOdds, implied: clamp(Math.round(condFdv * tokenOdds), 1, 1e14) };
  }

  function selectChains(chains) {
    if (!chains || !chains.length) return { primary: 'primary chain', secondary: null, txUsd: 0.5, gasAsset: 'native gas' };
    const ranked = chains.map((c, i) => ({ c, i, t: CHAIN_SPEC[c] || [2, .4, 'native gas'] })).sort((a, b) => a.t[0] - b.t[0] || a.i - b.i);
    return { primary: ranked[0].c, secondary: ranked.length > 1 ? ranked[1].c : null, txUsd: ranked[0].t[1], gasAsset: ranked[0].t[2] };
  }

  function categorySlipRate(cat) {
    const c = (cat || '').toLowerCase();
    return /dex|derivative|perpetual|prediction|option/.test(c) ? 0.0045 : /lending|cdp|basis|stablecoin|leveraged/.test(c) ? 0.0025 : 0.0012;
  }

  // Exact mirror of lib/model.ts evaluateFarmEconomics(): live-recomputed on slider changes.
  function evaluateFarmEconomics(row, ctrl) {
    const ch = selectChains(row.chains);
    const holdDays = row.age_days == null ? 60 : row.age_days < 180 ? 75 : row.age_days < 365 ? 60 : 45;
    const touchpoints = Math.min(Math.max(4, Math.round(holdDays / 7)), 8);
    const activeHours = r2((18 + touchpoints * 7 + 12) / 60);
    const gasCost = r2(ch.txUsd * (6 + touchpoints * 1.2) + (ch.secondary ? 2.5 : 0));
    const slipCost = r2(ctrl.capital_usd * categorySlipRate(row.category));
    const lockupCost = r2(ctrl.capital_usd * ctrl.lockup_apr * (holdDays / 365));
    const totalCost = r2(gasCost + slipCost + lockupCost);
    const poolFrac = (ctrl.pool_pct / 100) * (1 - ctrl.risk_haircut_pct / 100);
    const gross = r2(row.implied_value_usd * poolFrac * (ctrl.capital_usd / Math.max(1, row.tvl_usd * ctrl.active_tvl_share)));
    const net = r2(gross - totalCost), netPerHr = r2(net / Math.max(0.25, activeHours));

    let verdict = 'WATCH', reason = `Positive EV (+$${Math.round(net)}) but $${Math.round(netPerHr)}/hr trails $${ctrl.hurdle_per_hr}/hr hurdle`;
    if (net <= 0) { verdict = 'SKIP'; reason = `Negative EV ($${Math.round(net)} net: $${Math.round(totalCost)} costs > $${Math.round(gross)} gross)`; }
    else if (row.change_7d != null && row.change_7d <= ctrl.outflow_wait_pct) { verdict = 'WAIT'; reason = `7d TVL outflow (${f1(row.change_7d)}% <= ${ctrl.outflow_wait_pct}%): wait for stabilization`; }
    else if (row.age_days != null && row.age_days < ctrl.min_age_wait_days) { verdict = 'WAIT'; reason = `New deployment (${row.age_days}d < ${ctrl.min_age_wait_days}d): wait for audit maturity`; }
    else if (netPerHr >= ctrl.hurdle_per_hr) { verdict = 'GO'; reason = `Clears $${ctrl.hurdle_per_hr}/hr hurdle at $${Math.round(netPerHr)}/hr ($${Math.round(net)} net over ${holdDays}d)`; }
    return { ...ch, capital_usd: ctrl.capital_usd, holdDays, touchpoints, activeHours, gross, gasCost, slipCost, lockupCost, totalCost, net, netPerHr, verdict, reason };
  }

  // Self-check integrity across all 178 ranked rows and 758 snapshot records.
  function verifyIntegrity() {
    let maxDiff = 0;
    for (const r of DATA.rows) maxDiff = Math.max(maxDiff, Math.abs(evaluateProtocol(r, VM, OM).implied - r.implied_value_usd));
    const ok = (L.watchlist_covered + L.early_total + L.live_total + L.excluded_total) === L.snapshot_total && L.watchlist_covered === L.watchlist_total && L.zero_leak_verified && maxDiff === 0;
    return { ok, maxDiff };
  }
  const INTEGRITY = verifyIntegrity();

  const isCustom = () => ['capital_usd', 'hurdle_per_hr', 'pool_pct', 'risk_haircut_pct'].some((k) => state.controls[k] !== FD[k]);
  const computeActiveRows = () => DATA.rows.map((r) => ({ ...r, econ: evaluateFarmEconomics(r, state.controls) }));

  function buildFarmPlan(row, e) {
    const cap = e.capital_usd, cs = `$${fmtInt(cap)}`, ch = e.primary, n = row.name;
    const fGas = r2(Math.max(.25, e.txUsd * 2)), wGas = r2(Math.max(.08, e.txUsd * 1.2)), cGas = r2(Math.max(.15, e.txUsd * 2));
    const sGas = r2(Math.max(.1, e.txUsd * 2.5)), gStr = sGas < 1 ? `$${f2(sGas)}` : `$${f1(sGas)}`, slStr = `$${f2(e.slipCost)}`;
    const cat = (row.category || '').toLowerCase();
    const rules = [
      [/curator/, 'Deposit into flagship curated vault', `Deposit ${cs} USDC/WETH into ${n}'s deepest vault on ${ch}; hold ERC-4626 shares in-wallet.`, '12 min'],
      [/allocator/, 'Mint allocator receipt token', `Deposit ${cs} into ${n}'s allocator vault on ${ch}; keep receipt tokens unwrapped in self-custody.`, '12 min'],
      [/lending|uncollateralized/, 'Supply collateral & conservative borrow', `Supply ${cs} to ${n} (${ch}) and borrow ~$${fmtInt(cap * .35)} (35% LTV, HF >2.2) for supply + borrow tracks.`, '15 min'],
      [/cdp|stablecoin/, 'Open conservative CDP & stake stable', `Lock ${cs} collateral in ${n} (${ch}, >=225% CR), mint ~$${fmtInt(cap * .42)}, and stake in stability pool.`, '16 min'],
      [/basis/, 'Mint & stake basis-yield tranche', `Mint/swap ${cs} of ${n}'s basis-yield dollar on ${ch} and stake in yield tranche; log cooldown.`, '12 min'],
      [/dex/, 'Route swaps & seed tight-range LP', `Run 3 swaps ($${fmtInt(cap * .35)} each) on ${n} (${ch}), then LP ${cs} in its deepest stable/major pool.`, '15 min'],
      [/derivative|perpetual|interest rate/, 'Post margin & delta-neutral volume', `Deposit ${cs} USDC margin on ${n} (${ch}) and run <=2x hedged volume for maker & OI hours.`, '18 min'],
      [/rwa/, 'Mint yield-bearing RWA receipt', `Complete ${n} onboarding if needed, mint/swap ${cs} RWA token on ${ch}, and hold in self-custody.`, '18 min'],
      [/restak|collateral|staking/, 'Delegate collateral to security vault', `Stake ${cs} collateral in ${n} (${ch}), delegate to an active operator, and hold through epoch close.`, '15 min'],
      [/payment/, 'Fund payment channel & transfers', `Fund ${cs} on ${n} (${ch}) and settle two recurring peer-to-peer transfers across separate weeks.`, '15 min'],
    ];
    let s2 = { title: 'Open primary protocol position', action: `Deposit ${cs} USDC into ${n}'s top contract on ${ch}, hold receipt tokens in-wallet, and log block.`, cost: `~${gStr} gas + ${slStr} spread`, time: '14 min' };
    for (const [re, title, action, time] of rules) if (re.test(cat)) { s2 = { title, action, cost: `~${gStr} gas + ${slStr} spread`, time }; break; }

    const fl = row.change_7d;
    const s3 = e.secondary && (row.chains || []).length >= 3
      ? { title: `Secondary-chain touchpoint on ${e.secondary}`, action: `Deploy $${fmtInt(cap * .25)} on ${e.secondary} with ${e.touchpoints} periodic rebalances for multi-chain tiers.`, cost: `~$${f2(wGas * e.touchpoints + 2.5)} bridge/gas`, time: `${e.touchpoints * 7} min` }
      : fl != null && fl <= -10
        ? { title: 'Staged entry under TVL outflow', action: `7d TVL fell ${f1(fl)}%: wait until flow >-5%, then deploy in two 50% tranches 7d apart after liquidity check.`, cost: `~$${f2(wGas * e.touchpoints)} staged gas`, time: `${e.touchpoints * 7} min` }
        : { title: 'Maintain organic weekly touchpoints', action: `Run 1 action on ${n} (${ch}) every 7-10d (${e.touchpoints} touchpoints: harvest, top-up, or vote) to clear Sybil filters.`, cost: `~$${f2(wGas * e.touchpoints)} cadence gas`, time: `${e.touchpoints * 7} min` };

    const ageTxt = row.age_days != null && row.age_days < 90 ? `Only ${row.age_days}d old: check audits bi-weekly.`
      : row.age_days == null ? 'Listing unlisted: verify contract age on-chain.' : `Ran ${row.age_days}d pre-token: hold across 2+ epochs.`;
    return [
      { title: `Provision isolated wallet on ${ch}`, action: `Fund fresh wallet with ${cs} USDC + ${e.gasAsset} gas on ${ch}` + (e.secondary ? ` (cheapest of ${(row.chains || []).length} chains; reserve 25% for ${e.secondary}).` : ' (sole chain).'), cost: `~$${f2(fGas)} buffer`, time: '8 min' },
      s2, s3,
      { title: `Hold across ${e.holdDays}-day snapshot window`, action: `Keep ${cs} deployed ${e.holdDays}d without full resets. ${ageTxt}`, cost: `$${f2(e.lockupCost)} lockup (3% APR)`, time: `${e.holdDays}d hold` },
      { title: 'Monitor exit trigger & unwind cleanly', action: `Exit if 7d TVL drops >15% or peg slips; else verify claim on ${n}'s official domain, repay borrow, and withdraw.`, cost: `~$${f2(cGas)} unwind gas`, time: '12 min' },
      { title: `Costed verdict: ${e.verdict} (${fmtSigned(e.netPerHr)}/hr)`, action: `Gross $${f2(e.gross)} − Gas $${f2(e.gasCost)} − Slip $${f2(e.slipCost)} − Lockup $${f2(e.lockupCost)} = ${fmtSigned(e.net)} net. ${e.reason}.`, cost: `$${f2(e.totalCost)} all-in`, time: `${f2(e.activeHours)}h active` },
    ];
  }

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null) continue;
      if (k === 'class') el.className = v; else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, String(v));
    }
    const add = (c) => { if (c == null) return; if (Array.isArray(c)) c.forEach(add); else el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); };
    kids.forEach(add);
    return el;
  }
  const dv = (cls, ...kids) => h('div', { class: cls }, ...kids);
  const tx = (tag, cls, text) => h(tag, { class: cls, text });
  const tdR = (cls, text) => h('td', { class: `${cls} tnum r`, text });
  const btn = (cls, text, fn, extra) => h('button', { type: 'button', class: cls, text, onclick: fn, ...extra });
  const parseSvg = (s) => { const b = document.createElement('div'); b.innerHTML = s; return b.firstElementChild; };
  const set = (patch) => { Object.assign(state, patch); writeHash(); render(); };
  const tblWrap = (headCells, rows) => h('section', { class: 'card table-card' }, dv('table-wrap', h('table', null, h('thead', null, h('tr', null, headCells)), h('tbody', null, rows))));

  const HASH_KEYS = [
    ['tab', 'pre-token', ['pre-token', 'live', 'excluded', 'audit']], ['tier', 'all', ['watchlist', 'early']],
    ['verdict', 'all', ['GO', 'WATCH', 'WAIT', 'SKIP']], ['category', 'all'], ['chain', 'all'],
    ['growth', 'all', ['pos', 'surge', 'neg']], ['q', ''], ['sort', 'implied'],
  ];
  const CTRL_KEYS = [['cap', 'capital_usd', 500, 50000], ['hurdle', 'hurdle_per_hr', 0, 120], ['pool', 'pool_pct', 2, 15], ['haircut', 'risk_haircut_pct', 0, 50]];
  function readHash() {
    const raw = window.location.hash.replace(/^#/, '');
    if (!raw) return;
    const p = new URLSearchParams(raw);
    for (const [k, , ok] of HASH_KEYS) { const v = p.get(k); if (v != null && (!ok || ok.includes(v))) state[k] = v; }
    if (p.get('dir') === '1' || p.get('dir') === '-1') state.dir = Number(p.get('dir'));
    if (p.get('p')) state.selected = p.get('p');
    for (const [hk, ck, lo, hi] of CTRL_KEYS) { const v = p.get(hk); if (v != null && isFinite(Number(v))) state.controls[ck] = clamp(Number(v), lo, hi); }
  }
  function writeHash() {
    const p = new URLSearchParams();
    for (const [k, def] of HASH_KEYS) if (state[k] && state[k] !== def) p.set(k, state[k]);
    if (state.dir !== -1) p.set('dir', String(state.dir));
    if (state.selected) p.set('p', state.selected);
    for (const [hk, ck] of CTRL_KEYS) if (state.controls[ck] !== FD[ck]) p.set(hk, String(state.controls[ck]));
    const qs = p.toString();
    window.history.replaceState(null, '', qs ? `#${qs}` : window.location.pathname + window.location.search);
  }

  const hasFilters = () => state.tier !== 'all' || state.verdict !== 'all' || state.category !== 'all' || state.chain !== 'all' || state.growth !== 'all' || state.q.trim() !== '';
  const clearFilters = () => set({ tier: 'all', verdict: 'all', category: 'all', chain: 'all', growth: 'all', q: '' });
  const resetControls = () => { Object.assign(state.controls, FD); writeHash(); render(); };

  function filterRows(list) {
    const q = state.q.trim().toLowerCase();
    return list.filter((r) =>
      (state.tier === 'all' || r.tier === state.tier) && (state.verdict === 'all' || r.econ.verdict === state.verdict) &&
      (state.category === 'all' || r.category === state.category) && (state.chain === 'all' || (r.chains || []).includes(state.chain)) &&
      (state.growth === 'all' || (state.growth === 'pos' && r.change_7d > 0) || (state.growth === 'surge' && r.change_7d >= 5) || (state.growth === 'neg' && r.change_7d < 0)) &&
      (!q || [r.name, r.slug, r.category, (r.chains || []).join(' '), r.econ.primary, r.econ.verdict].join(' ').toLowerCase().includes(q))
    );
  }

  function sortRows(list) {
    const k = state.sort, d = state.dir;
    const val = (r) => k === 'name' ? r.name.toLowerCase() : k === 'tvl' ? r.tvl_usd : k === 'growth' ? (r.change_7d == null ? -1e9 : r.change_7d)
      : k === 'cond' ? r.cond_fdv_usd : k === 'odds' ? r.token_odds : k === 'hr' ? r.econ.netPerHr : r.implied_value_usd;
    return list.slice().sort((a, b) => { const av = val(a), bv = val(b); return av < bv ? -d : av > bv ? d : (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0); });
  }

  function renderMasthead() {
    const mark = parseSvg('<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="#3c8c72" stroke-width="1.5"/><circle cx="12" cy="12" r="5.5" fill="none" stroke="#93c9b7" stroke-width="1.2"/><line x1="12" y1="12" x2="19" y2="5.5" stroke="#5eead4" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="12" r="2.2" fill="#5eead4"/></svg>');
    return h('header', { class: 'masthead' }, dv('masthead-inner',
      dv('brand-lockup', mark, tx('span', 'brand-title', 'Token Launch Radar'), tx('span', 'brand-sub', 'Dual-Validated Value · Peer Odds · Costed Verdicts')),
      dv('masthead-meta', tx('span', 'meta-chip', `Snapshot ${DATA.as_of}`), tx('span', 'meta-chip', `${L.sum_check_total}/${L.snapshot_total} Accounted`), tx('span', 'meta-chip accent', `Model ${VM.version}`))
    ));
  }

  function renderIntegrityStrip() {
    const items = [
      ['Watchlist', `${L.watchlist_covered}/${L.watchlist_total}`],
      ['Ledger', `${L.watchlist_covered}+${L.early_total}+${L.live_total}+${L.excluded_total}=${L.sum_check_total}/${L.snapshot_total}`],
      ['Leaks', L.zero_leak_verified ? '0 live/bridge' : 'FAIL'],
      ['CV', `×${f2(VM.final_cv_med)} (base ×${f2(VM.starter_cv_med)})`],
      ['WF', `×${f2(VM.final_wf_med)} (base ×${f2(VM.starter_wf_med)})`],
      ['Odds AUC', `${f2(OM.final_cv_auc)}/${f2(OM.final_wf_auc)}`],
      ['Parity', `$${INTEGRITY.maxDiff} diff`], ['Offline', '0 URLs'],
    ];
    return h('div', { class: 'int-strip', role: 'status' }, dv('int-inner',
      tx('span', 'int-badge', INTEGRITY.ok ? '✓ SELF-CHECK PASS' : '⚠ FAIL'),
      items.flatMap(([k, v]) => [tx('span', 'int-sep', '·'), h('span', { class: 'int-item' }, `${k} `, h('b', { text: v }))])
    ));
  }

  function renderLedgerCard() {
    const tot = Math.max(1, L.snapshot_total), W = 420;
    let x = 0;
    const rects = [[L.watchlist_covered, '#0e5a45'], [L.early_total, '#c46a1a'], [L.live_total, '#64748b'], [L.excluded_total, '#b42318']].map(([n, col]) => {
      const w = Math.max(4, Math.round((n / tot) * W)), r = `<rect x="${x}" y="0" width="${Math.min(w, W - x)}" height="13" fill="${col}"/>`;
      x += w; return r;
    }).join('');
    const kpi = (dot, lbl, val, cls, sub) => dv('kpi', h('span', { class: 'kpi-lbl' }, h('i', { class: 'kpi-dot', style: `background:${dot}` }), lbl), tx('span', `kpi-val tnum ${cls}`, val), tx('span', 'kpi-sub', sub));
    const picked = [], seenB = {};
    for (const e of DATA.excluded_top) if (!seenB[e.bucket] && picked.length < 4) { seenB[e.bucket] = 1; picked.push(e.name); }
    return h('section', { class: 'card hero-card' },
      h('div', null, tx('div', 'hero-eyebrow', `${L.snapshot_total}-Protocol Accounting Ledger · Zero Leaks`), h('h1', { text: `${L.board_total} Pre-Token Protocols Ranked by Odds-Adjusted Value` })),
      dv('ledger-wrap',
        parseSvg(`<svg class="bar-svg" viewBox="0 0 ${W} 13" preserveAspectRatio="none" role="img" aria-label="758-protocol ledger">${rects}</svg>`),
        dv('kpi-strip', kpi('#0e5a45', 'Watchlist', `${L.watchlist_covered}/${L.watchlist_total}`, 'c-p', '>=$50M strict'), kpi('#c46a1a', 'Early Radar', String(L.early_total), 'c-a', '$5M–$50M clean'), kpi('#64748b', 'Live Peers', String(L.live_total), '', `${L.live_priced_total} priced`), kpi('#b42318', 'Excluded', String(L.excluded_total), 'c-r', 'CEX/bridge/LST'))
      ),
      dv('hero-foot', tx('span', null, `Excluded: ${picked.join(', ')} (+${Math.max(0, L.excluded_total - picked.length)})`), btn('link-btn', `Inspect ${L.excluded_total} excluded`, () => set({ tab: 'excluded' })))
    );
  }

  function renderValidationCard() {
    const W = 360, lx = 92, bw = 158, rowH = 22;
    const rows = [
      ['Val Blind CV', VM.starter_cv_med, VM.final_cv_med, 6, `×${f2(VM.final_cv_med)}`, `-${Math.round((1 - VM.final_cv_med / VM.starter_cv_med) * 100)}%`],
      ['Val Walk-Fwd', VM.starter_wf_med, VM.final_wf_med, 6, `×${f2(VM.final_wf_med)}`, `-${Math.round((1 - VM.final_wf_med / VM.starter_wf_med) * 100)}%`],
      ['Odds CV Brier', OM.base_cv_brier, OM.final_cv_brier, .34, OM.final_cv_brier.toFixed(3), `AUC ${f2(OM.final_cv_auc)}`],
      ['Odds WF Brier', OM.base_wf_brier, OM.final_wf_brier, .34, OM.final_wf_brier.toFixed(3), `AUC ${f2(OM.final_wf_auc)}`],
    ];
    const body = rows.map(([lbl, b, m, mx, val, note], i) => {
      const y = i * rowH + 2;
      return `<g><text x="0" y="${y + 13}" fill="#3a4554" font-size="10.4" font-weight="600">${esc(lbl)}</text><rect x="${lx}" y="${y + 2}" width="${Math.round((b / mx) * bw)}" height="6" rx="2" fill="#d3ccbe"/><rect x="${lx}" y="${y + 10}" width="${Math.round((m / mx) * bw)}" height="7" rx="2" fill="#0e5a45"/><text x="${W}" y="${y + 13}" text-anchor="end" fill="#121a24" font-size="10.4" font-weight="700">${esc(val)} <tspan fill="#0e5a45" font-weight="600">(${esc(note)})</tspan></text></g>`;
    }).join('');
    const tN = { chains: 'Chains', category: 'Sector', age: 'Age', growth: '7d Flow', tvl: 'TVL' };
    const mk = (a) => tx('span', `tchip ${a.kept ? 'kept' : 'drop'}`, `${a.kept ? '✓' : '✕'} ${tN[a.term] || a.term}`);
    return h('section', { class: 'card chart-card' },
      dv('row-head', tx('span', 'chart-title', 'Dual Held-Out Validation'), btn('link-btn', 'Full ablation', () => set({ tab: 'audit' }))),
      parseSvg(`<svg class="chart-svg" viewBox="0 0 ${W} ${rows.length * rowH + 2}" role="img" aria-label="Dual held-out validation">${body}</svg>`),
      dv('gate-strip', dv('gate-row', tx('span', 'gate-lbl', 'Value'), tx('span', 'tchip kept', '✓ TVL'), VM.ablation.map(mk)), dv('gate-row', tx('span', 'gate-lbl', 'Odds'), OM.ablation.map(mk)))
    );
  }

  function renderVerdictCard(allRows) {
    const vc = { GO: 0, WATCH: 0, WAIT: 0, SKIP: 0 };
    allRows.forEach((r) => { vc[r.econ.verdict]++; });
    const tot = Math.max(1, allRows.length), W = 360, c = state.controls, custom = isCustom();
    let x = 0;
    const segs = [['GO', '#0e5a45', vc.GO], ['WATCH', '#c46a1a', vc.WATCH], ['WAIT', '#39488c', vc.WAIT], ['SKIP', '#b42318', vc.SKIP]];
    const barSvg = segs.map(([, col, n]) => { const w = n ? Math.max(4, Math.round((n / tot) * W)) : 0, r = w ? `<rect x="${x}" y="0" width="${Math.min(w, W - x)}" height="9" fill="${col}"/>` : ''; x += w; return r; }).join('');
    const slider = (lbl, key, min, max, step, fmt) => {
      const inp = h('input', { type: 'range', min, max, step, value: c[key], 'aria-label': lbl });
      inp.addEventListener('input', () => { state.controls[key] = parseFloat(inp.value); writeHash(); render(); });
      return dv('sbox', h('label', null, tx('span', null, lbl), tx('b', 'tnum', fmt(c[key]))), inp);
    };
    return h('section', { class: `card chart-card verdict-card${custom ? ' custom' : ''}` },
      dv('row-head', tx('span', 'chart-title', custom ? 'Live Farm Verdicts (Custom)' : 'Live Farm Verdicts · Sliders'), custom ? btn('btn sm', 'Reset', resetControls) : tx('span', 'chart-sub', 'Re-runs all 178 rows')),
      parseSvg(`<svg class="bar-svg" style="height:9px" viewBox="0 0 ${W} 9" preserveAspectRatio="none" role="img" aria-label="Verdict distribution">${barSvg}</svg>`),
      dv('v-pills', segs.map(([k, , n]) => btn(`v-btn tnum ${k.toLowerCase()}`, `${k} ${n}`, () => set({ tab: 'pre-token', verdict: state.verdict === k ? 'all' : k }), { 'aria-pressed': state.verdict === k ? 'true' : 'false' }))),
      dv('slider-grid', slider('Capital', 'capital_usd', 500, 50000, 500, (v) => `$${fmtInt(v)}`), slider('Time Hurdle', 'hurdle_per_hr', 0, 120, 5, (v) => `$${v}/hr`), slider('Airdrop Pool', 'pool_pct', 2, 15, 1, (v) => `${v}%`), slider('Risk Haircut', 'risk_haircut_pct', 0, 50, 5, (v) => `${v}%`))
    );
  }

  function renderToolbar(allRows, filtered) {
    const catC = {}, chC = {};
    allRows.forEach((r) => { catC[r.category] = (catC[r.category] || 0) + 1; (r.chains || []).forEach((c) => { chC[c] = (chC[c] || 0) + 1; }); });
    const cats = Object.keys(catC).sort(), chains = Object.keys(chC).sort((a, b) => chC[b] - chC[a] || (a < b ? -1 : 1));
    const mkSel = (lbl, key, opts) => {
      const s = h('select', { class: `fsel${state[key] !== 'all' ? ' on' : ''}`, 'aria-label': lbl }, opts.map(([v, t]) => h('option', { value: v, text: t, selected: state[key] === v ? 'selected' : null })));
      s.addEventListener('change', () => set({ [key]: s.value }));
      return s;
    };
    const search = h('input', { type: 'search', class: 'search-in', id: 'q-search', value: state.q, placeholder: 'Search protocol, sector, chain...', 'aria-label': 'Search' });
    search.addEventListener('input', () => set({ q: search.value }));
    const pre = state.tab === 'pre-token';
    const cnt = pre ? `${filtered.length} / ${allRows.length}` : state.tab === 'live' ? `${DATA.live_peers.length} priced / ${L.live_total} live` : state.tab === 'excluded' ? `Top ${DATA.excluded_top.length} / ${L.excluded_total} excluded` : 'Dual-gate ablation';
    return h('div', { class: 'toolbar' },
      h('div', { class: 'seg tabs', role: 'group', 'aria-label': 'Ledger view' }, [['pre-token', `Pre-Token (${allRows.length})`], ['live', `Live Peers (${DATA.live_peers.length})`], ['excluded', `Excluded (${L.excluded_total})`], ['audit', 'Model Audit']].map(([id, lbl]) => btn(null, lbl, () => set({ tab: id }), { 'aria-pressed': state.tab === id ? 'true' : 'false' }))),
      pre ? h('div', { class: 'seg tiers', role: 'group', 'aria-label': 'Tier' }, [['all', 'All'], ['watchlist', `WL (${L.watchlist_covered})`], ['early', `Early (${L.early_total})`]].map(([t, lbl]) => btn(null, lbl, () => set({ tier: t }), { 'data-t': t, 'aria-pressed': state.tier === t ? 'true' : 'false' }))) : null,
      pre ? search : null,
      pre ? mkSel('Verdict', 'verdict', [['all', 'Verdict: Any'], ['GO', 'Verdict: GO'], ['WATCH', 'Verdict: WATCH'], ['WAIT', 'Verdict: WAIT'], ['SKIP', 'Verdict: SKIP']]) : null,
      pre ? mkSel('Sector', 'category', [['all', `Sectors (${cats.length})`], ...cats.map((c) => [c, `${c} (${catC[c]})`])]) : null,
      pre ? mkSel('Chain', 'chain', [['all', `Chains (${chains.length})`], ...chains.slice(0, 35).map((c) => [c, `${c} (${chC[c]})`])]) : null,
      pre ? mkSel('7d Flow', 'growth', [['all', '7d: Any'], ['pos', '7d: >0%'], ['surge', '7d: >=+5%'], ['neg', '7d: <0%']]) : null,
      pre && hasFilters() ? btn('btn', 'Reset', clearFilters) : null,
      tx('span', 'tcount tnum', cnt)
    );
  }

  function renderActiveBar(filtered) {
    if (state.tab !== 'pre-token' || (!hasFilters() && !isCustom())) return null;
    const chips = [], add = (lbl, fn, cls) => chips.push(h('span', { class: `fchip${cls ? ` ${cls}` : ''}` }, lbl, btn(null, '×', fn, { 'aria-label': `Remove ${lbl}` })));
    if (state.tier !== 'all') add(`Tier: ${state.tier === 'watchlist' ? 'WL >=$50M' : 'Early <$50M'}`, () => set({ tier: 'all' }));
    if (state.verdict !== 'all') add(`Verdict: ${state.verdict}`, () => set({ verdict: 'all' }));
    if (state.category !== 'all') add(`Sector: ${state.category}`, () => set({ category: 'all' }));
    if (state.chain !== 'all') add(`Chain: ${state.chain}`, () => set({ chain: 'all' }));
    if (state.growth !== 'all') add(`Momentum: ${state.growth === 'pos' ? '7d > 0%' : state.growth === 'surge' ? '7d >= +5%' : '7d < 0%'}`, () => set({ growth: 'all' }));
    if (state.q.trim()) add(`Query: "${state.q.trim()}"`, () => set({ q: '' }));
    if (isCustom()) { const c = state.controls; add(`Sliders: $${fmtInt(c.capital_usd)} · $${c.hurdle_per_hr}/hr · ${c.pool_pct}% pool${c.risk_haircut_pct ? ` · -${c.risk_haircut_pct}% risk` : ''}`, resetControls, 'sl'); }
    const goN = filtered.filter((r) => r.econ.verdict === 'GO').length, hrs = filtered.map((r) => r.econ.netPerHr).sort((a, b) => a - b);
    return h('div', { class: 'active-bar' }, tx('span', 'active-lbl', 'Active Slice'), chips, tx('span', 'active-stats tnum', `${filtered.length} rows · ${goN} GO · Med ${fmtSigned(hrs.length ? hrs[Math.floor(hrs.length / 2)] : 0)}/hr · Val ${fmtUsd(filtered.reduce((s, r) => s + r.implied_value_usd, 0))}`));
  }

  const flowBar = (pct) => {
    if (pct == null) return null;
    const w = Math.max(2, Math.round(Math.min(1, Math.abs(pct) / 25) * 16)), pos = pct >= 0;
    return parseSvg(`<svg width="34" height="10" viewBox="0 0 34 10" aria-hidden="true"><line x1="17" y1="1" x2="17" y2="9" stroke="#c6bdae" stroke-width="1"/><rect x="${pos ? 17 : 17 - w}" y="2.5" width="${w}" height="5" rx="1.5" fill="${pos ? '#0d7a5c' : '#b42318'}"/></svg>`);
  };
  const sortTh = (key, lbl, right) => {
    const act = state.sort === key;
    return h('th', { scope: 'col', class: right ? 'r' : null }, h('button', { type: 'button', class: act ? 'sorted' : null, onclick: () => { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; } writeHash(); render(); } }, lbl, act ? tx('span', 'sort-ind', state.dir < 0 ? '↓' : '↑') : null));
  };

  function renderBoardTable(filtered) {
    const list = sortRows(filtered);
    if (!list.length) return h('section', { class: 'card empty' }, h('h2', { text: 'No protocols match active filters' }), h('p', { text: 'Widen verdict, chain, sector, or slider controls to inspect the radar.' }), btn('pbtn', 'Reset all filters', clearFilters));
    const maxImp = list.reduce((m, r) => Math.max(m, r.implied_value_usd), 1);
    return tblWrap(
      [sortTh('implied', 'Rank / Tier'), sortTh('name', 'Protocol / Chains'), sortTh('tvl', 'TVL', 1), sortTh('growth', '7d Flow', 1), sortTh('cond', 'If-Token FDV', 1), sortTh('odds', 'P(Token)', 1), sortTh('implied', 'Odds-Adj Value', 1), sortTh('hr', 'Net / Hour', 1), h('th', { scope: 'col', text: 'Verdict / Plan' })],
      list.map((r) => {
        const e = r.econ, op = Math.round(r.token_odds * 100), flCls = r.change_7d == null ? 'flat' : r.change_7d > 0 ? 'pos' : r.change_7d < 0 ? 'neg' : 'flat';
        const cTags = (r.chains || []).slice(0, 2).map((c) => tx('span', 'ctag', c));
        if ((r.chains || []).length > 2) cTags.push(tx('span', 'cmore', `+${r.chains.length - 2}`));
        return h('tr', { tabindex: '0', 'data-sel': state.selected === r.slug ? '1' : '0', onclick: () => openDetail(r.slug), onkeydown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openDetail(r.slug); } } },
          h('td', null, dv('rank-cell', tx('span', 'rank-num tnum', `#${r.rank}`), tx('span', `tpill ${r.tier === 'watchlist' ? 'wl' : 'early'}`, r.tier === 'watchlist' ? 'WL' : 'EARLY'))),
          h('td', null, dv('pcell', dv('ptop', tx('span', 'pname', r.name), tx('span', 'pcat', r.category)), dv('crow', cTags))),
          tdR('num', fmtUsd(r.tvl_usd)),
          h('td', { class: 'num tnum r' }, dv('fcell', flowBar(r.change_7d), tx('span', flCls, fmtPct(r.change_7d)))),
          tdR('nmut', fmtUsd(r.cond_fdv_usd)),
          h('td', { class: 'r' }, dv('ocell', h('div', { class: `obar${op < 45 ? ' low' : ''}`, 'aria-hidden': 'true' }, h('i', { style: `width:${op}%` })), tx('span', 'onum', `${op}%`))),
          h('td', { class: 'r' }, dv('icell', h('div', { class: `vbar${r.tier === 'early' ? ' early' : ''}`, 'aria-hidden': 'true' }, h('i', { style: `width:${Math.max(4, Math.round((r.implied_value_usd / maxImp) * 100))}%` })), tx('span', 'inum tnum', fmtUsd(r.implied_value_usd)))),
          h('td', { class: 'r' }, dv('wfcell', tx('span', `wfnet tnum ${e.net >= 0 ? 'pos' : 'neg'}`, fmtSigned(e.net)), tx('span', 'wfhr', `${fmtSigned(e.netPerHr)}/hr`))),
          h('td', null, dv('plan-cell', tx('span', `vpill ${e.verdict}`, e.verdict), h('span', { class: 'pmeta tnum' }, tx('b', null, e.primary), ` · ${e.holdDays}d · ${f1(e.activeHours)}h`)))
        );
      })
    );
  }

  function renderLiveTable() {
    return tblWrap(
      ['Ticker', 'Priced Live Peer (Dual-Holdout Calibration)', 'TVL', 'Market Cap', 'MCap/TVL', '7d TVL', 'Listed'].map((t, i) => h('th', { scope: 'col', class: i >= 2 ? 'r' : null, text: t })),
      DATA.live_peers.map((r) => h('tr', { style: 'cursor:default' },
        h('td', null, tx('span', 'tpill live', r.symbol || 'LIVE')),
        h('td', null, h('div', { class: 'pcell' }, h('div', { class: 'ptop' }, tx('span', 'pname', r.name), tx('span', 'pcat', r.category)), h('div', { class: 'crow' }, (r.chains || []).slice(0, 3).map((c) => tx('span', 'ctag', c))))),
        tdR('num', fmtUsd(r.tvl_usd)), tdR('num', fmtUsd(r.mcap_usd)), tdR('num', `${f2(r.mcap_tvl_ratio)}x`),
        tdR(`num ${r.change_7d == null ? 'flat' : r.change_7d >= 0 ? 'pos' : 'neg'}`, fmtPct(r.change_7d)), tdR('nmut', r.listed_at || 'unlisted')
      ))
    );
  }

  function renderExcludedView() {
    const buckets = h('div', { class: 'bgrid' }, L.excluded_buckets.map((b) => h('div', { class: 'card bcard' }, tx('span', null, b.bucket), tx('b', 'tnum', `${b.count} protocols`), tx('small', 'tnum', `${fmtUsd(b.tvl_usd)} TVL kept off board`))));
    return h('div', { style: 'display:grid;gap:9px' }, buckets, tblWrap(
      ['#', 'Excluded Non-Pre-Token Protocol', 'TVL', 'Lane Bucket', 'Exclusion Rule'].map((t, i) => h('th', { scope: 'col', class: i === 2 ? 'r' : null, text: t })),
      DATA.excluded_top.map((e, i) => h('tr', { style: 'cursor:default' },
        tx('td', 'num tnum', `#${i + 1}`), h('td', null, h('div', { class: 'ptop' }, tx('span', 'pname', e.name), tx('span', 'pcat', e.category))),
        tdR('num', fmtUsd(e.tvl_usd)), h('td', null, tx('span', 'vpill SKIP', e.bucket)), tx('td', 'pmeta', e.reason)
      ))
    ));
  }

  function renderAuditView() {
    const tbl = (title, sub, rows, fmt) => h('section', { class: 'card mcard' },
      h('div', { class: 'row-head' }, h('h2', { text: title }), tx('span', 'chart-sub', sub)),
      h('table', null,
        h('thead', null, h('tr', null, ['Candidate Term', 'Blind CV', 'Walk-Fwd', 'Coef', 'Dual Gate'].map((t, i) => h('th', { class: i > 0 && i < 4 ? 'r' : null, text: t })))),
        h('tbody', null, rows.map((a) => h('tr', { style: 'cursor:default' },
          tx('td', 'num', a.label), tdR('num', `${fmt(a.cv_before)} → ${fmt(a.cv_after)}`), tdR('num', `${fmt(a.wf_before)} → ${fmt(a.wf_after)}`),
          tdR('num', a.kept ? a.coef.toFixed(3) : '0.000'), h('td', null, tx('span', `tchip ${a.kept ? 'kept' : 'drop'}`, a.kept ? 'KEPT (BOTH PASS)' : 'DROPPED'))
        )))
      )
    );
    return h('div', { class: 'agrid' },
      tbl('Value Model Dual-Holdout Gate (Huber-Ridge)', `Starter ×${f2(VM.starter_cv_med)}/×${f2(VM.starter_wf_med)} → Model ×${f2(VM.final_cv_med)}/×${f2(VM.final_wf_med)}`, VM.ablation, (v) => `×${f2(v)}`),
      tbl('Token Odds Dual-Holdout Gate (L2 Newton-IRLS)', `Base ${OM.base_cv_brier.toFixed(3)}/${OM.base_wf_brier.toFixed(3)} → Model ${OM.final_cv_brier.toFixed(3)}/${OM.final_wf_brier.toFixed(3)}`, OM.ablation, (v) => v.toFixed(3))
    );
  }

  // Detail Drawer Chart A: Log-Log Size Curve plotting protocol beside all 118 held-out live peers.
  function renderLogLogCurveSvg(row) {
    const W = 310, H = 168, pl = 38, pr = 12, pt = 14, pb = 24, pw = W - pl - pr, ph = H - pt - pb;
    const x0 = 6.5, x1 = 10.6, y0 = 5.4, y1 = 10.4;
    const sx = (v) => pl + ((clamp(Math.log10(Math.max(1, v)), x0, x1) - x0) / (x1 - x0)) * pw;
    const sy = (v) => pt + ph - ((clamp(Math.log10(Math.max(1, v)), y0, y1) - y0) / (y1 - y0)) * ph;

    const pts = [], hiP = [], loP = [];
    for (let lx = x0; lx <= x1 + .01; lx += .25) {
      const tvl = 10 ** lx, prd = Math.exp(VM.intercept + VM.beta_tvl * (Math.log(tvl) - Math.log(VM.tvl_anchor_usd))), x = f1(sx(tvl));
      pts.push(`${x},${f1(sy(prd))}`); hiP.push(`${x},${f1(sy(prd * VM.p75_factor))}`); loP.unshift(`${x},${f1(sy(prd * VM.p25_factor))}`);
    }
    const grid = `<g fill="#647080" font-size="8.5">` + [[6, '$1M'], [7, '$10M'], [8, '$100M'], [9, '$1B'], [10, '$10B']].map(([e, l]) => { const y = sy(10 ** e); return `<line x1="${pl}" y1="${f1(y)}" x2="${W - pr}" y2="${f1(y)}" stroke="#ebe5d8" stroke-width=".9"/><text x="${pl - 4}" y="${f1(y + 3)}" text-anchor="end">${l}</text>`; }).join('') +
      [[7, '$10M'], [8, '$100M'], [9, '$1B'], [10, '$10B']].map(([e, l]) => { const x = f1(sx(10 ** e)); return `<line x1="${x}" y1="${pt}" x2="${x}" y2="${pt + ph}" stroke="#f1ece1" stroke-width=".8"/><text x="${x}" y="${H - 6}" text-anchor="middle">${l}</text>`; }).join('') + `</g>`;

    let same = 0; const oth = [], cat = [];
    DATA.live_peers.forEach((p) => {
      const cx = f1(sx(p.tvl_usd)), cy = f1(sy(p.mcap_usd));
      if (p.category === row.category) { same++; cat.push(`<circle cx="${cx}" cy="${cy}" r="3.4"/>`); }
      else oth.push(`<circle cx="${cx}" cy="${cy}" r="2.1"/>`);
    });
    const px = sx(row.tvl_usd), pyC = sy(row.cond_fdv_usd), pyA = sy(row.implied_value_usd), left = px > W * .58, lx = f1(left ? px - 9 : px + 9), anc = left ? 'end' : 'start';
    const step = Math.abs(pyA - pyC) > 4 ? `<line x1="${f1(px)}" y1="${f1(pyC + 4)}" x2="${f1(px)}" y2="${f1(pyA - 5)}" stroke="#b42318" stroke-width="1.5" stroke-dasharray="2.5 2"/><polygon points="${f1(px)},${f1(pyA - 2)} ${f1(px - 3)},${f1(pyA - 7)} ${f1(px + 3)},${f1(pyA - 7)}" fill="#b42318"/>` : '';
    const halo = 'paint-order="stroke" stroke="#faf8f3" stroke-width="3.5" stroke-linejoin="round"';
    const svg = parseSvg(`<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Log-log size curve vs held-out live peers">${grid}<polygon points="${[...hiP, ...loP].join(' ')}" fill="#0e5a45" fill-opacity=".10"/><polyline points="${pts.join(' ')}" fill="none" stroke="#0e5a45" stroke-width="1.6" stroke-dasharray="4 2"/><g fill="#94a3b8" fill-opacity=".38">${oth.join('')}</g><g fill="#0d7a5c" fill-opacity=".72" stroke="#fff" stroke-width=".8">${cat.join('')}</g>${step}<circle cx="${f1(px)}" cy="${f1(pyC)}" r="4.5" fill="#fff" stroke="#c46a1a" stroke-width="2"/><circle cx="${f1(px)}" cy="${f1(pyA)}" r="5.2" fill="#0e5a45" stroke="#fff" stroke-width="1.5"/><text x="${lx}" y="${f1(pyC - 9)}" text-anchor="${anc}" ${halo} fill="#9a4b0c" font-size="8.9" font-weight="700">If-Tok ${esc(fmtUsd(row.cond_fdv_usd))}</text><text x="${lx}" y="${f1(pyA + 13)}" text-anchor="${anc}" ${halo} fill="#0e5a45" font-size="9.3" font-weight="800">×${Math.round(row.token_odds * 100)}% → ${esc(fmtUsd(row.implied_value_usd))}</text></svg>`);
    return h('div', { class: 'vbox' },
      h('div', { class: 'vhead' }, tx('b', null, 'Log-Log Size Curve & Live Peers'), tx('span', 'tnum', `slope ${f2(VM.beta_tvl)} · P25–P75`)),
      svg, h('div', { class: 'vfoot' }, tx('span', null, `● ${same} ${row.category} · ${DATA.live_peers.length - same} other live`), tx('span', 'tnum', `WF cov ${Math.round(VM.wf_iqr_coverage * 100)}%`))
    );
  }

  // Detail Drawer Chart B: Costed Net Waterfall SVG showing Gross -> Costs -> Net Profit & $/hr.
  function renderWaterfallSvg(e) {
    const W = 310, H = 168, pl = 12, pr = 12, pt = 22, pb = 28, ph = H - pt - pb;
    const bars = [
      ['Gross EV', e.gross, 0, e.gross, '#0e5a45', `+$${Math.round(e.gross)}`],
      ['Gas', -e.gasCost, e.gross, e.gross - e.gasCost, '#b42318', `-$${Math.round(e.gasCost)}`],
      ['Slippage', -e.slipCost, e.gross - e.gasCost, e.gross - e.gasCost - e.slipCost, '#c93c2b', `-$${Math.round(e.slipCost)}`],
      ['Lockup', -e.lockupCost, e.gross - e.gasCost - e.slipCost, e.net, '#d95b43', `-$${Math.round(e.lockupCost)}`],
      ['Net Profit', e.net, 0, e.net, e.net >= 0 ? '#0d7a5c' : '#991b1b', fmtSigned(e.net)],
    ];
    const hi = Math.max(20, e.gross * 1.18), lo = Math.min(0, e.net * 1.25 - 6), span = Math.max(1, hi - lo);
    const sy = (v) => pt + ((hi - v) / span) * ph, colW = (W - pl - pr) / bars.length;
    const body = bars.map(([lbl, val, s0, s1, col, txt], i) => {
      const x = pl + i * colW + 8, bw = colW - 16, yT = sy(Math.max(s0, s1)), yB = sy(Math.min(s0, s1));
      const ly = clamp(val >= 0 ? yT - 5 : yB + 11, 12, H - 19);
      return `<g><rect x="${f1(x)}" y="${f1(yT)}" width="${f1(bw)}" height="${f1(Math.max(3, yB - yT))}" rx="3" fill="${col}"/><text x="${f1(x + bw / 2)}" y="${f1(ly)}" text-anchor="middle" fill="${col}" font-size="9.5" font-weight="700">${esc(txt)}</text><text x="${f1(x + bw / 2)}" y="${H - 7}" text-anchor="middle" fill="#3a4554" font-size="9" font-weight="600">${esc(lbl)}</text></g>`;
    }).join('');
    const svg = parseSvg(`<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Costed net farm waterfall"><line x1="${pl}" y1="${f1(sy(0))}" x2="${W - pr}" y2="${f1(sy(0))}" stroke="#94a3b8" stroke-width="1" stroke-dasharray="3 2"/>${body}</svg>`);
    return h('div', { class: 'vbox' },
      h('div', { class: 'vhead' }, tx('b', null, 'Costed Net Waterfall'), tx('span', 'tnum', `$${fmtInt(e.capital_usd)} cap · ${state.controls.pool_pct}% pool`)),
      svg, h('div', { class: 'vfoot' }, h('span', null, tx('b', 'tnum', `${fmtSigned(e.netPerHr)}/hr`), ` vs $${state.controls.hurdle_per_hr}/hr hurdle (${f1(e.activeHours)}h)`), tx('span', `vpill ${e.verdict}`, e.verdict))
    );
  }

  const drawer = h('dialog', { class: 'drawer', id: 'protocol-drawer', tabindex: '-1', 'aria-labelledby': 'drawer-title' });
  drawer.addEventListener('close', () => { if (state.selected !== null) { state.selected = null; writeHash(); render(); } });

  function openDetail(slug) {
    const row = computeActiveRows().find((r) => r.slug === slug);
    if (!row) return;
    state.selected = slug; writeHash();
    const audit = evaluateProtocol(row, VM, OM), e = row.econ, steps = buildFarmPlan(row, e), cr = OM.cat_rates[row.category];
    const fRow = (k, v) => dv('frow', tx('span', null, k), tx('b', 'tnum', v));
    const fs = (k, v) => dv('fsi', tx('span', null, k), tx('b', 'tnum', v));
    drawer.textContent = '';
    drawer.append(
      dv('dhead',
        h('div', null,
          dv('dmeta', tx('span', null, `RANK #${row.rank} OF ${L.board_total}`), tx('span', `tpill ${row.tier === 'watchlist' ? 'wl' : 'early'}`, row.tier === 'watchlist' ? 'WATCHLIST >=$50M' : 'EARLY <$50M'), tx('span', `vpill ${e.verdict}`, e.verdict), tx('span', null, 'No token on record')),
          h('h2', { id: 'drawer-title', class: 'dtitle', text: row.name }),
          h('div', { class: 'crow', style: 'margin-top:4px' }, tx('span', 'ctag cat', row.category), (row.chains || []).slice(0, 7).map((c) => tx('span', 'ctag', c)), (row.chains || []).length > 7 ? tx('span', 'cmore', `+${row.chains.length - 7} more`) : null)
        ), btn('btn', 'Close', () => drawer.close())
      ),
      h('section', { class: 'dblock first' },
        dv('row-head', h('h3', { text: `Dual-Validated Valuation & Farm Economics (${VM.version})` }), tx('span', 'abadge tnum', audit.implied === row.implied_value_usd ? `✓ Matches board.json ($${fmtInt(audit.implied)})` : 'Mismatch')),
        dv('dviz', renderLogLogCurveSvg(row), renderWaterfallSvg(e)),
        dv('fgrid',
          fRow('Snapshot TVL · 7d Flow', `${fmtUsd(row.tvl_usd)} · ${fmtPct(row.change_7d)}`),
          fRow('If-Token FDV (P25–P75)', `${fmtUsd(row.cond_fdv_usd)} (${fmtUsd(row.cond_p25_usd)}–${fmtUsd(row.cond_p75_usd)})`),
          fRow('Peer Token Odds P(token)', `${Math.round(row.token_odds * 100)}% (${cr ? `${cr.live}/${cr.total} peers live` : 'global prior'})`),
          fRow('Odds-Adjusted Value', `${fmtUsd(row.implied_value_usd)} (${fmtUsd(row.odds_p25_usd)}–${fmtUsd(row.odds_p75_usd)})`),
          fRow('Pre-Token Age · Chains', `${fmtAge(row.age_days)} (${row.listed_at || 'est'}) · ${(row.chains || []).length} chain(s)`),
          fRow('Verdict Trigger', e.reason.length > 52 ? `${e.reason.slice(0, 50)}…` : e.reason)
        )
      ),
      h('section', { class: 'dblock' },
        dv('row-head', h('h3', { text: 'Costed 6-Step Farm Playbook' }), tx('span', 'chart-sub', `Live-sized at $${fmtInt(e.capital_usd)} capital`)),
        dv('fsum', fs('Primary Route', e.secondary ? `${e.primary} + ${e.secondary}` : e.primary), fs('Capital Budget', `$${fmtInt(e.capital_usd)}`), fs('All-In Cost', `$${f2(e.totalCost)} (gas $${f1(e.gasCost)})`), fs('Net / Hour', `${fmtSigned(e.netPerHr)}/hr (${f1(e.activeHours)}h · ${e.holdDays}d)`)),
        h('ol', { class: 'slist' }, steps.map((st, idx) => h('li', { class: 'sitem' }, tx('span', 'snum', String(idx + 1)),
          h('div', null, dv('stitle', tx('span', null, st.title), h('span', { class: 'stags' }, tx('span', 'stag cost tnum', st.cost), tx('span', 'stag time tnum', st.time))), tx('div', 'sact', st.action)))))
      )
    );
    if (!drawer.isConnected) root.appendChild(drawer);
    if (typeof drawer.showModal === 'function') { if (!drawer.open) drawer.showModal(); drawer.focus(); } else drawer.setAttribute('open', '');
  }

  function renderMethodologyFooter() {
    return h('section', { class: 'card mcard' },
      h('div', { class: 'row-head' }, h('h2', { text: `Dual-Validated Specification (${VM.version})` }), tx('span', 'chart-sub', `Zero hardcoded names · DefiLlama ${DATA.as_of}`)),
      tx('div', 'fbox', `cond_fdv = exp(${VM.intercept} + ${VM.beta_tvl}·ln(TVL/50M) + ${VM.beta_chains}·log2(chains) + ${VM.beta_growth}·clamp(7d))  |  P(tok) = σ(${OM.intercept} + ${OM.beta_cat}·CatEB + ${OM.beta_age}·ln(1+age/365) + ${OM.beta_tvl}·ln(TVL/50M) + ${OM.beta_growth}·clamp(7d))  |  implied = round(cond_fdv × P(tok))`),
      tx('p', 'mnote', `Every term is kept only if it improves BOTH Blind 5-Fold CV and Walk-Forward holdout (train <= ${VM.wf_cutoff_date}, n=${VM.wf_train_count} → test n=${VM.wf_test_count}). Value miss drops from starter ×${f2(VM.starter_cv_med)}/×${f2(VM.starter_wf_med)} to ×${f2(VM.final_cv_med)}/×${f2(VM.final_wf_med)} (P25–P75 [${f2(VM.p25_factor)}x, ${f2(VM.p75_factor)}x], ${Math.round(VM.wf_iqr_coverage * 100)}% WF cov). Odds Brier improves ${OM.base_cv_brier.toFixed(3)}/${OM.base_wf_brier.toFixed(3)} → ${OM.final_cv_brier.toFixed(3)}/${OM.final_wf_brier.toFixed(3)} (AUC ${OM.final_cv_auc.toFixed(3)}/${OM.final_wf_auc.toFixed(3)}). Implied values are model estimates, not token promises.`)
    );
  }

  function render() {
    const allRows = computeActiveRows(), filtered = filterRows(allRows);
    const focusId = document.activeElement && document.activeElement.id, caret = focusId === 'q-search' ? document.activeElement.selectionStart : null;
    const body = state.tab === 'pre-token' ? renderBoardTable(filtered) : state.tab === 'live' ? renderLiveTable() : state.tab === 'excluded' ? renderExcludedView() : renderAuditView();
    root.textContent = '';
    root.append(renderMasthead(), renderIntegrityStrip(), h('main', { class: 'shell' }, h('div', { class: 'intel-grid' }, renderLedgerCard(), renderValidationCard(), renderVerdictCard(allRows)), renderToolbar(allRows, filtered), renderActiveBar(filtered), body, renderMethodologyFooter()), drawer);
    root.setAttribute('aria-busy', 'false');
    if (focusId === 'q-search') { const el = document.getElementById('q-search'); if (el) { el.focus(); if (caret != null) el.setSelectionRange(caret, caret); } }
    if (state.selected && state.tab === 'pre-token') openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawer.open) drawer.close(); });
})();
