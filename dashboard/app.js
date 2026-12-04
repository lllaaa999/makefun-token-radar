// Token Launch Radar — Offline Interactive Dashboard
// Reads window.RADAR (../data.js) and renders the ranked pre-token board, empirical live-comp charts,
// interactive valuation sandbox, multi-facet filters, live comps view, and 5-step protocol detail drawer.
(() => {
  'use strict';
  const DATA = window.RADAR;
  if (!DATA) return;

  const root = document.getElementById('radar-app');
  const baseModel = DATA.model;
  const state = {
    tab: 'pre-token', tier: 'all', category: 'all', chain: 'all', growth: 'all',
    q: '', sort: 'implied', dir: -1, selected: null, sandboxOpen: false,
    overrides: {
      growth_weight: baseModel.growth_weight,
      maturity_floor: baseModel.maturity_floor,
      chain_bonus_step: baseModel.chain_bonus_step,
      mult_scale: 1.0,
    },
  };

  const CHAIN_SPEC = {
    Solana: [1, 0.05, 'SOL'], Sui: [1, 0.04, 'SUI'], Aptos: [1, 0.04, 'APT'],
    Algorand: [1, 0.02, 'ALGO'], Stellar: [1, 0.02, 'XLM'], Noble: [1, 0.05, 'USDC'],
    Tron: [2, 0.35, 'TRX'], Ton: [1, 0.06, 'TON'], Near: [1, 0.03, 'NEAR'], Hedera: [1, 0.02, 'HBAR'],
    Avalanche: [2, 0.2, 'AVAX'], Binance: [2, 0.25, 'BNB'], BSC: [2, 0.25, 'BNB'],
    Bitcoin: [3, 3.5, 'BTC'], Bittensor: [2, 0.5, 'TAO'], Ripple: [1, 0.03, 'XRP'],
    BSquared: [2, 0.8, 'native gas'], CORE: [2, 0.8, 'native gas'], Ethereum: [4, 6.0, 'ETH'],
  };
  'Base,Arbitrum,Optimism,Ink,Unichain,Polygon,Monad,Hyperliquid L1,Plasma,Plume Mainnet,Flare,Scroll,Linea,Blast,Berachain,Sonic,Katana,Arc,Corn,Pharos,Sophon,Mezo,Robinhood Chain,Citrea,Gnosis,Celo,Mantle,Starknet,zkSync Era,Mode,Sei'
    .split(',').forEach((c) => { CHAIN_SPEC[c] = [1, 0.12, 'ETH/gas']; });

  const r2 = (n) => Math.round(n * 100) / 100;
  const r4 = (n) => Math.round(n * 1e4) / 1e4;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmtUsd = (n) => n == null || !isFinite(n) ? 'n/a' : Math.abs(n) >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n)}`;
  const fmtExactUsd = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
  const fmtPct = (n) => n == null || !isFinite(n) ? 'n/a' : `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
  const fmtAge = (d) => d == null ? 'est. 1.0y' : d >= 365 ? `${(d / 365).toFixed(1)}y` : `${Math.max(0, Math.round(d))}d`;

  const isSandboxModified = () => {
    const o = state.overrides;
    return Math.abs(o.growth_weight - baseModel.growth_weight) > 1e-6 ||
      Math.abs(o.maturity_floor - baseModel.maturity_floor) > 1e-6 ||
      Math.abs(o.chain_bonus_step - baseModel.chain_bonus_step) > 1e-6 ||
      Math.abs(o.mult_scale - 1.0) > 1e-6;
  };

  // Exact mirror of lib/model.ts computeImpliedValue(), verifying board.json agreement to the dollar.
  function computeImpliedValue(row, cfg) {
    const comp = cfg.category_multiples[row.category];
    const catMult = (comp ? comp.eb_multiple : cfg.global_median) * (cfg.mult_scale || 1.0);
    const gPct = clamp(row.change_7d ?? 0, cfg.growth_floor, cfg.growth_cap);
    const gMult = 1 + (gPct / 100) * cfg.growth_weight;
    const age = row.age_days == null ? cfg.unknown_age_days : clamp(row.age_days, 0, cfg.maturity_days);
    const mMult = cfg.maturity_floor + (age / cfg.maturity_days) * (1.05 - cfg.maturity_floor);
    const cMult = 1 + cfg.chain_bonus_step * Math.min(Math.log2(Math.max(1, (row.chains || []).length)), cfg.chain_log_cap);
    const eff = catMult * gMult * mMult * cMult;
    const implied = clamp(Math.round(row.tvl_usd * eff), 1, 1e14);
    return {
      implied, bear: Math.max(1, Math.round(implied * cfg.bear_factor)),
      bull: Math.max(implied, Math.round(implied * cfg.bull_factor)),
      catMult: r4(catMult), growthMult: r4(gMult), maturityMult: r4(mMult), chainMult: r4(cMult), effMult: r4(eff),
    };
  }

  function activeRows() {
    if (!isSandboxModified()) return DATA.rows;
    const cfg = { ...baseModel, ...state.overrides };
    const list = DATA.rows.map((r) => {
      const v = computeImpliedValue(r, cfg);
      return {
        ...r, implied_value_usd: v.implied, bear_value_usd: v.bear, bull_value_usd: v.bull,
        cat_mult: v.catMult, growth_mult: v.growthMult, maturity_mult: v.maturityMult, chain_mult: v.chainMult, eff_mult: v.effMult,
      };
    });
    list.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    return list.map((r, i) => ({ ...r, rank: i + 1 }));
  }

  // Category-specific core step rules matching lib/model.ts coreCategoryStep().
  function categoryCoreStep(row, cap, chain, txUsd) {
    const c = (row.category || '').toLowerCase(), n = row.name;
    const sg = r2(Math.max(0.1, txUsd * 2.5));
    const g = sg < 1 ? `$${sg.toFixed(2)}` : `$${sg.toFixed(1)}`;
    const rules = [
      [/curator/, 'Deposit into flagship curated vault', `Deposit $${cap} USDC or WETH into ${n}'s deepest curated vault on ${chain} and keep the ERC-4626 vault shares in-wallet so passive TVL snapshots accrue continuously.`, `$${cap} working capital + ~${g} deposit gas`, '12 min setup'],
      [/allocator/, 'Mint capital-allocator receipt token', `Deposit $${cap} into ${n}'s flagship allocator vault on ${chain}, hold the issued receipt token without wrapping it away, and verify points accrual on the vault dashboard.`, `$${cap} working capital + ~${g} mint gas`, '15 min setup'],
      [/lending|uncollateralized/, 'Supply collateral and open conservative borrow', `Supply $${cap} USDC/ETH to ${n} on ${chain} and borrow ~$${Math.round(cap * 0.35)} (35% LTV, keeping health factor above 2.2) so both supply and borrow incentive tracks register.`, `$${cap} collateral + ~${g} gas + ~2% borrow spread`, '15 min setup'],
      [/cdp|stablecoin/, 'Open conservative CDP and mint stable asset', `Lock $${cap} collateral in ${n} on ${chain} at >=225% collateral ratio to mint ~$${Math.round(cap * 0.42)} of its stablecoin, then stake the minted asset in the native stability pool.`, `$${cap} collateral + ~${g} vault gas + ~0.5% mint fee`, '18 min setup'],
      [/basis/, 'Mint and stake basis-yield tranche', `Acquire or mint $${cap} of ${n}'s basis-yield dollar token on ${chain} and stake it into the yield-bearing tranche, noting the unstaking cooldown before sizing.`, `$${cap} working capital + ~${g} stake gas + 0.1% spread`, '12 min setup'],
      [/dex/, 'Seed spot swaps and tight-range liquidity', `Execute 3 organic spot swaps ($${Math.round(cap * 0.4)} each) on ${n} on ${chain}, then provide $${cap} to its highest-volume stable or major LP pool.`, `$${cap} LP capital + ~$${r2(cap * 0.004 + sg).toFixed(2)} fees & gas`, '15 min setup'],
      [/derivative|perpetual|interest rate/, 'Deposit margin and run delta-neutral volume', `Deposit $${cap} USDC as margin on ${n} on ${chain} and open a low-leverage (<=2x) hedged position to build maker/taker volume and open-interest hours safely.`, `$${cap} margin + ~$${r2(cap * 0.005 + sg).toFixed(2)} fees & gas`, '20 min setup'],
      [/rwa/, 'Mint yield-bearing RWA receipt token', `Complete ${n}'s issuer onboarding if required, mint or swap into $${cap} of its RWA yield token on ${chain}, and hold directly in your self-custody wallet.`, `$${cap} RWA capital + ~${g} mint/transfer gas`, '20 min (incl. onboarding)'],
      [/restak|collateral|staking/, 'Delegate collateral into active security vault', `Deposit $${cap} of eligible staking collateral into ${n} on ${chain}, delegate to an active operator set, and keep the delegation receipt unstaked elsewhere unless boosted.`, `$${cap} staked capital + ~${g} delegation gas`, '15 min setup'],
      [/payment/, 'Fund active channel or recurring payment stream', `Fund $${cap} into ${n} on ${chain} and route at least two recurring peer-to-peer payment transfers across separate weeks to establish active settlement history.`, `$${cap} liquidity + ~${g} routing fees`, '15 min setup'],
      [/insurance/, 'Underwrite or hold active cover policy', `Allocate $${cap} to ${n}'s underwriting pool (or purchase a minimum-term protocol cover policy) on ${chain} and keep the active position intact through epoch close.`, `$${cap} capital or ~$12 cover + ~${g} gas`, '15 min setup'],
      [/prediction/, 'Place balanced liquidity or market positions', `Fund $${cap} USDC on ${n} (${chain}) and place two hedged or high-liquidity outcome positions across separate markets to record organic trading volume.`, `$${cap} position capital + ~$2 spread & ${g} gas`, '15 min setup'],
      [/chain|btc/, 'Bridge native liquidity and interact on-chain', `Bridge $${cap} onto ${n} (${chain}) via the canonical route and execute one swap plus one liquidity or vault deposit across native ecosystem contracts.`, `$${cap} capital + ~$${r2(txUsd * 3 + 1.5).toFixed(2)} bridge & gas`, '20 min setup'],
      [/yield|farm|liquidity|governance|index/, 'Deposit into auto-compounding yield vault', `Deposit $${cap} USDC or base LP into ${n}'s top-TVL strategy vault on ${chain} and stake the vault receipt in its incentive gauge when offered.`, `$${cap} vault capital + ~${g} deposit/stake gas`, '12 min setup'],
    ];
    for (const [re, title, action, cost, time] of rules) if (re.test(c)) return { title, action, cost, time };
    return { title: 'Open primary on-chain protocol position', action: `Deposit $${cap} USDC into ${n}'s flagship product on ${chain}, retain the on-chain receipt token in your farming wallet, and record your entry block timestamp.`, cost: `$${cap} working capital + ~${g} deposit gas`, time: '15 min setup' };
  }

  // Chain-aware 5-step farm playbook matching lib/model.ts buildFarmPlan().
  function buildFarmPlan(row) {
    const chains = row.chains || [];
    const ranked = chains.map((c, i) => ({ c, i, t: CHAIN_SPEC[c] || [2, 0.4, 'native gas'] }))
      .sort((a, b) => a.t[0] - b.t[0] || a.i - b.i);
    const primary = ranked.length ? ranked[0].c : 'primary chain';
    const secondary = ranked.length > 1 ? ranked[1].c : null;
    const txUsd = ranked.length ? ranked[0].t[1] : 0.5;
    const gasAsset = ranked.length ? ranked[0].t[2] : 'native gas';
    const cap = row.farm_cap, hold = row.farm_hold;
    const fundGas = r2(Math.max(0.25, txUsd * 2)), wkTx = r2(Math.max(0.08, txUsd * 1.2)), claimGas = r2(Math.max(0.15, txUsd * 2));

    const s1 = {
      title: `Provision isolated wallet on ${primary}`,
      action: `Create a dedicated farming wallet isolated from vault holdings and fund $${cap} USDC plus gas (${gasAsset}). ` +
        (secondary ? `Route to ${primary} (lowest fee among ${chains.length} active chains; reserve 25% for ${secondary}).` : `Fund directly on ${primary} (the protocol's single active chain).`),
      cost: `~$${fundGas.toFixed(2)} transfer/gas buffer`, time: '8 min',
    };
    const s2 = categoryCoreStep(row, cap, primary, txUsd);
    const fl = row.change_7d;
    const s3 = secondary && chains.length >= 3
      ? { title: `Cross-chain touchpoint on ${secondary}`, action: `Deploy $${Math.round(cap * 0.25)} into a secondary ${row.name} pool on ${secondary} and complete one qualifying rebalance or claim-check every 10 days to capture multi-chain eligibility tiers.`, cost: `~$${wkTx.toFixed(2)}/touchpoint (~$${r2(wkTx * 4).toFixed(2)} over hold)`, time: '8 min / bi-weekly' }
      : fl != null && fl >= 5
        ? { title: 'Lock early cadence amid TVL surge', action: `TVL rose +${fl.toFixed(1)}% in 7d: verify pool cap and points dilution weekly, and execute one organic deposit, swap, or governance touchpoint every 7 days while emissions remain early.`, cost: `~$${wkTx.toFixed(2)}/week gas`, time: '6 min / week' }
        : fl != null && fl <= -5
          ? { title: 'Split entry and monitor outflow risk', action: `TVL dropped ${fl.toFixed(1)}% in 7d: enter in two 50% tranches 7 days apart, confirm peg and withdrawal liquidity before adding the second half, then keep one light bi-weekly touchpoint.`, cost: `~$${r2(wkTx * 3).toFixed(2)} split-tranche gas`, time: '10 min / bi-weekly' }
          : { title: 'Maintain weekly qualifying activity', action: `Execute one organic qualifying action on ${row.name} (${primary}) every 7–10 days (small top-up, harvest, swap, or vote) to avoid single-tx Sybil filters without churning fees.`, cost: `~$${wkTx.toFixed(2)}/action (~$${r2(wkTx * 5).toFixed(2)} total)`, time: '6 min / week' };

    const ageNote = row.age_days != null && row.age_days < 90
      ? ` Protocol is ${row.age_days}d old: cap exposure at $${cap} and check audit/multisig updates every 2 weeks.`
      : row.age_days == null
        ? ` DefiLlama omits a listing date: verify on-chain deployment age before scaling beyond $${cap}.`
        : ` Protocol has operated ${row.age_days}d without a token: holding across 2+ monthly epochs protects snapshot continuity.`;
    const s4 = { title: `Hold across ${hold}-day snapshot window`, action: `Keep the $${cap} position intact for at least ${hold} days without full withdrawal resets.${ageNote}`, cost: `$${cap} capital held (~$0 extra gas)`, time: `${hold} days hold` };
    const s5 = { title: 'Verify claim eligibility and unwind cleanly', action: `Before exiting, confirm points/allocation on ${row.name}'s verified domain only (never approve unknown claim contracts), repay any borrow/CDP debt first, withdraw principal, and archive tx hashes.`, cost: `~$${claimGas.toFixed(2)} unwind & claim gas`, time: '10 min at exit' };
    return { primary, secondary, steps: [s1, s2, s3, s4, s5] };
  }

  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, String(v));
      }
    }
    const append = (c) => {
      if (c == null) return;
      if (Array.isArray(c)) c.forEach(append);
      else el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    };
    children.forEach(append);
    return el;
  }

  function parseSvg(markup) {
    const box = document.createElement('div');
    box.innerHTML = markup;
    return box.firstElementChild;
  }

  function readHash() {
    const raw = window.location.hash.replace(/^#/, '');
    if (!raw) return;
    const p = new URLSearchParams(raw);
    if (p.get('tab') === 'live') state.tab = 'live';
    if (p.get('tier') === 'watchlist' || p.get('tier') === 'early') state.tier = p.get('tier');
    if (p.get('category')) state.category = p.get('category');
    if (p.get('chain')) state.chain = p.get('chain');
    if (['pos', 'surge', 'neg'].includes(p.get('growth'))) state.growth = p.get('growth');
    if (p.get('q')) state.q = p.get('q');
    if (p.get('sort')) state.sort = p.get('sort');
    if (p.get('dir') === '1' || p.get('dir') === '-1') state.dir = Number(p.get('dir'));
    if (p.get('p')) state.selected = p.get('p');
    if (p.get('sandbox') === '1') state.sandboxOpen = true;
  }

  function writeHash() {
    const p = new URLSearchParams();
    if (state.tab !== 'pre-token') p.set('tab', state.tab);
    if (state.tier !== 'all') p.set('tier', state.tier);
    if (state.category !== 'all') p.set('category', state.category);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.growth !== 'all') p.set('growth', state.growth);
    if (state.q) p.set('q', state.q);
    if (state.sort !== 'implied') p.set('sort', state.sort);
    if (state.dir !== -1) p.set('dir', String(state.dir));
    if (state.selected) p.set('p', state.selected);
    if (state.sandboxOpen) p.set('sandbox', '1');
    const qs = p.toString();
    window.history.replaceState(null, '', qs ? `#${qs}` : window.location.pathname + window.location.search);
  }

  const hasActiveFilters = () => state.tier !== 'all' || state.category !== 'all' || state.chain !== 'all' || state.growth !== 'all' || state.q.trim() !== '';
  const clearFilters = () => { state.tier = 'all'; state.category = 'all'; state.chain = 'all'; state.growth = 'all'; state.q = ''; writeHash(); render(); };

  function filterRows(list) {
    const q = state.q.trim().toLowerCase();
    return list.filter((r) => {
      if (state.tier !== 'all' && r.tier !== state.tier) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && !(r.chains || []).includes(state.chain)) return false;
      if (state.growth === 'pos' && !(r.change_7d != null && r.change_7d > 0)) return false;
      if (state.growth === 'surge' && !(r.change_7d != null && r.change_7d >= 5)) return false;
      if (state.growth === 'neg' && !(r.change_7d != null && r.change_7d < 0)) return false;
      return !q || [r.name, r.slug, r.category, (r.chains || []).join(' '), r.farm_chain].join(' ').toLowerCase().includes(q);
    });
  }

  function sortRows(list) {
    const k = state.sort, d = state.dir;
    return list.slice().sort((a, b) => {
      const val = (r) => k === 'name' ? r.name.toLowerCase() : k === 'tvl' ? r.tvl_usd : k === 'growth' ? (r.change_7d ?? -1e9) : k === 'age' ? (r.age_days ?? -1) : k === 'mult' ? r.eff_mult : r.implied_value_usd;
      const av = val(a), bv = val(b);
      return av < bv ? -d : av > bv ? d : (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
    });
  }

  function renderCategoryChart(rows) {
    const map = {};
    rows.forEach((r) => {
      const m = map[r.category] || (map[r.category] = { cat: r.category, wl: 0, early: 0, total: 0 });
      if (r.tier === 'watchlist') m.wl += r.implied_value_usd; else m.early += r.implied_value_usd;
      m.total += r.implied_value_usd;
    });
    const top = Object.values(map).sort((a, b) => b.total - a.total).slice(0, 6);
    const maxV = top[0]?.total || 1, W = 400, rowH = 20, H = top.length * rowH + 4, lx = 132, bw = 198;
    const body = top.map((it, i) => {
      const y = i * rowH + 2, wlW = Math.round((it.wl / maxV) * bw), erW = Math.round((it.early / maxV) * bw);
      const lbl = it.cat.length > 20 ? `${it.cat.slice(0, 19)}…` : it.cat, act = state.category === it.cat;
      return `<g data-cat="${esc(it.cat)}" style="cursor:pointer"><text x="0" y="${y + 12}" fill="${act ? '#0e5a45' : '#3c4654'}" font-size="11" font-weight="${act ? 700 : 500}">${esc(lbl)}</text><rect x="${lx}" y="${y + 3}" width="${bw}" height="10" rx="3" fill="#ede8dc"/>${wlW > 0 ? `<rect x="${lx}" y="${y + 3}" width="${Math.max(2, wlW)}" height="10" rx="3" fill="#0e5a45"/>` : ''}${erW > 0 ? `<rect x="${lx + wlW}" y="${y + 3}" width="${Math.max(2, erW)}" height="10" rx="2" fill="#c46a1a"/>` : ''}<text x="${W}" y="${y + 12}" text-anchor="end" fill="#131a24" font-size="11" font-weight="600">${esc(fmtUsd(it.total))}</text></g>`;
    }).join('');
    const svg = parseSvg(`<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Implied value by sector">${body}</svg>`);
    svg.addEventListener('click', (e) => {
      const g = e.target.closest('g[data-cat]');
      if (!g) return;
      const cat = g.getAttribute('data-cat');
      state.tab = 'pre-token'; state.category = state.category === cat ? 'all' : cat; writeHash(); render();
    });
    return h('section', { class: 'card chart-card' },
      h('div', { class: 'chart-head' }, h('span', { class: 'chart-title', text: 'Implied Value by Sector' }), h('span', { class: 'chart-sub', text: 'Click bar to filter' })),
      svg,
      h('div', { class: 'chart-legend' }, h('span', { class: 'leg-dot' }, h('i', { style: 'background:#0e5a45' }), 'Watchlist >=$50M'), h('span', { class: 'leg-dot' }, h('i', { style: 'background:#c46a1a' }), 'Early <$50M'))
    );
  }

  function renderCompsChart() {
    const peers = DATA.category_benchmarks.filter((c) => c.peer_count >= 2).slice(0, 6).sort((a, b) => b.eb_multiple - a.eb_multiple);
    const maxX = 0.52, W = 400, rowH = 20, H = peers.length * rowH + 4, lx = 136, tw = 204;
    const gx = lx + Math.round((clamp(baseModel.global_median, 0, maxX) / maxX) * tw);
    const body = peers.map((c, i) => {
      const y = i * rowH + 2, lbl = c.category.length > 18 ? `${c.category.slice(0, 17)}…` : c.category;
      const px = lx + Math.round((clamp(c.eb_multiple, 0, maxX) / maxX) * tw);
      const col = c.eb_multiple >= baseModel.global_median ? '#0e5a45' : '#526275';
      return `<g><text x="0" y="${y + 12}" fill="#3c4654" font-size="11" font-weight="500">${esc(`${lbl} (${c.peer_count})`)}</text><line x1="${lx}" y1="${y + 8}" x2="${lx + tw}" y2="${y + 8}" stroke="#e5dfd2" stroke-width="4" stroke-linecap="round"/><line x1="${lx}" y1="${y + 8}" x2="${px}" y2="${y + 8}" stroke="${col}" stroke-width="4" stroke-linecap="round"/><circle cx="${px}" cy="${y + 8}" r="4" fill="${col}" stroke="#fff" stroke-width="1.2"/><text x="${W}" y="${y + 12}" text-anchor="end" fill="#131a24" font-size="11" font-weight="600">${c.eb_multiple.toFixed(2)}x</text></g>`;
    }).join('');
    return h('section', { class: 'card chart-card' },
      h('div', { class: 'chart-head' }, h('span', { class: 'chart-title', text: 'Live-Comp Multiples (MCap / TVL)' }), h('span', { class: 'chart-sub', text: `${DATA.counts.live_priced_total} live peers · prior k=${baseModel.prior_k}` })),
      parseSvg(`<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Live-comp category multiples"><line x1="${gx}" y1="0" x2="${gx}" y2="${H - 2}" stroke="#9a4b0c" stroke-width="1.2" stroke-dasharray="3 2"/>${body}</svg>`),
      h('div', { class: 'chart-legend' }, h('span', { class: 'leg-dot' }, h('i', { style: 'background:#9a4b0c' }), `Global median ${baseModel.global_median.toFixed(2)}x`), h('span', { class: 'leg-dot' }, h('i', { style: 'background:#0e5a45' }), 'Sector EB multiple (peers)'))
    );
  }

  function renderMasthead() {
    const mark = parseSvg('<svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="#3c8c72" stroke-width="1.5"/><circle cx="12" cy="12" r="5.5" fill="none" stroke="#93c9b7" stroke-width="1.2"/><line x1="12" y1="12" x2="19" y2="5.5" stroke="#5eead4" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="12" r="2.3" fill="#5eead4"/></svg>');
    return h('header', { class: 'masthead' },
      h('div', { class: 'masthead-inner' },
        h('div', { class: 'brand-lockup' }, mark, h('span', { class: 'brand-title', text: 'Token Launch Radar' }), h('span', { class: 'brand-sub', text: 'Live-Comp Valuation & Farm Playbooks' })),
        h('div', { class: 'masthead-meta' },
          h('span', { class: 'meta-chip', text: `Snapshot ${DATA.as_of}` }),
          h('span', { class: 'meta-chip', text: `${DATA.counts.snapshot_total} DefiLlama protocols` }),
          h('span', { class: 'meta-chip', text: `Model ${baseModel.version}${isSandboxModified() ? ' (custom)' : ''}` }),
          h('button', { type: 'button', class: 'sandbox-btn', 'aria-expanded': state.sandboxOpen ? 'true' : 'false', text: state.sandboxOpen ? 'Hide Sandbox' : 'Model Sandbox', onclick: () => { state.sandboxOpen = !state.sandboxOpen; writeHash(); render(); } })
        )
      )
    );
  }

  function renderIntelStrip(rows) {
    const totalImp = rows.reduce((a, r) => a + r.implied_value_usd, 0);
    const kpi = (l, v, c, s) => h('div', { class: 'kpi' }, h('span', { class: 'kpi-label', text: l }), h('span', { class: `kpi-val${c ? ` ${c}` : ''}`, text: v }), h('span', { class: 'kpi-sub', text: s }));
    const hero = h('section', { class: 'card hero-card' },
      h('div', null,
        h('div', { class: 'hero-eyebrow', text: 'Pre-Token Protocol Coverage · Sealed Snapshot' }),
        h('h1', { text: `${DATA.counts.board_total} Pre-Token Protocols Ranked by Implied Value` }),
        h('p', { class: 'hero-note', text: `Covers all ${DATA.counts.watchlist_covered} watchlist protocols (>=$${Math.round(DATA.floor_usd / 1e6)}M TVL) plus ${DATA.counts.early_total} clean early-radar protocols below the floor, priced from ${DATA.counts.live_priced_total} live peers.` })
      ),
      h('div', { class: 'kpi-strip' },
        kpi('Watchlist', `${DATA.counts.watchlist_covered} / ${DATA.counts.watchlist_total}`, 'pine', '100% floor'),
        kpi('Aggregate FDV', fmtUsd(totalImp), '', `${fmtUsd(DATA.aggregates.board_tvl_usd)} TVL`),
        kpi('Early Radar', String(DATA.counts.early_total), 'amber', '$5M–$50M clean'),
        kpi('Live Set Aside', String(DATA.counts.live_total), '', `${DATA.counts.live_priced_total} w/ MCap`)
      )
    );
    return h('div', { class: 'intel-grid' }, hero, renderCategoryChart(rows), renderCompsChart());
  }

  function renderSandbox() {
    const o = state.overrides;
    const slider = (label, key, min, max, step, fmt) => {
      const inp = h('input', { type: 'range', min, max, step, value: o[key] });
      inp.addEventListener('input', () => { state.overrides[key] = parseFloat(inp.value); render(); });
      return h('div', { class: 'slider-box' }, h('label', null, h('span', { text: label }), h('b', { text: fmt(o[key]) })), inp);
    };
    return h('section', { class: 'sandbox-panel', hidden: state.sandboxOpen ? null : '' },
      h('div', { class: 'sandbox-head' },
        h('div', null, h('strong', { text: 'Interactive Valuation Sandbox — Live Recompute' }), h('span', { class: 'chart-sub', style: 'margin-left:10px', text: `Re-runs computeImpliedValue() across all ${DATA.counts.board_total} rows live.` })),
        h('button', { type: 'button', class: 'reset-btn', text: 'Reset defaults', onclick: () => { state.overrides = { growth_weight: baseModel.growth_weight, maturity_floor: baseModel.maturity_floor, chain_bonus_step: baseModel.chain_bonus_step, mult_scale: 1.0 }; render(); } })
      ),
      h('div', { class: 'sandbox-grid' },
        slider('7d Momentum Weight', 'growth_weight', 0, 1.0, 0.05, (v) => v.toFixed(2)),
        slider('Maturity Floor', 'maturity_floor', 0.4, 0.9, 0.05, (v) => `${v.toFixed(2)}x`),
        slider('Multi-Chain Bonus', 'chain_bonus_step', 0, 0.1, 0.01, (v) => `+${Math.round(v * 100)}%`),
        slider('Global Multiple Scale', 'mult_scale', 0.6, 1.6, 0.05, (v) => `${v.toFixed(2)}x`)
      )
    );
  }

  function renderToolbar(allRows, filtered) {
    const catC = {}, chC = {};
    allRows.forEach((r) => {
      catC[r.category] = (catC[r.category] || 0) + 1;
      (r.chains || []).forEach((c) => { chC[c] = (chC[c] || 0) + 1; });
    });
    const cats = Object.keys(catC).sort();
    const chains = Object.keys(chC).sort((a, b) => chC[b] - chC[a] || (a < b ? -1 : 1));
    const search = h('input', { type: 'search', class: 'search-input', id: 'q-search', value: state.q, placeholder: 'Search protocol, category, chain...', 'aria-label': 'Search protocols' });
    search.addEventListener('input', () => { state.q = search.value; writeHash(); render(); });

    const catSel = h('select', { class: `filter-select${state.category !== 'all' ? ' active' : ''}`, 'aria-label': 'Category filter' },
      h('option', { value: 'all', text: `All categories (${cats.length})` }),
      cats.map((c) => h('option', { value: c, text: `${c} (${catC[c]})`, selected: state.category === c ? 'selected' : null }))
    );
    catSel.addEventListener('change', () => { state.category = catSel.value; writeHash(); render(); });

    const chainSel = h('select', { class: `filter-select${state.chain !== 'all' ? ' active' : ''}`, 'aria-label': 'Chain filter' },
      h('option', { value: 'all', text: `All chains (${chains.length})` }),
      chains.slice(0, 35).map((c) => h('option', { value: c, text: `${c} (${chC[c]})`, selected: state.chain === c ? 'selected' : null }))
    );
    chainSel.addEventListener('change', () => { state.chain = chainSel.value; writeHash(); render(); });

    const growthSel = h('select', { class: `filter-select${state.growth !== 'all' ? ' active' : ''}`, 'aria-label': '7d momentum filter' },
      [['all', '7d flow: Any'], ['pos', '7d: Growing (>0%)'], ['surge', '7d: Surging (>=+5%)'], ['neg', '7d: Outflow (<0%)']]
        .map(([val, txt]) => h('option', { value: val, text: txt, selected: state.growth === val ? 'selected' : null }))
    );
    growthSel.addEventListener('change', () => { state.growth = growthSel.value; writeHash(); render(); });

    const tierGroup = h('div', { class: 'seg-group', role: 'group', 'aria-label': 'Tier filter' },
      [['all', `All (${allRows.length})`], ['watchlist', `Watchlist (${DATA.counts.watchlist_covered})`], ['early', `Early <$50M (${DATA.counts.early_total})`]]
        .map(([t, lbl]) => h('button', { type: 'button', 'data-tier': t, 'aria-pressed': state.tier === t ? 'true' : 'false', text: lbl, onclick: () => { state.tier = t; writeHash(); render(); } }))
    );
    const viewSwitch = h('div', { class: 'view-switch', role: 'group', 'aria-label': 'Universe switch' },
      h('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-Token', onclick: () => { state.tab = 'pre-token'; writeHash(); render(); } }),
      h('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: `Live Comps (${DATA.live.length})`, onclick: () => { state.tab = 'live'; writeHash(); render(); } })
    );

    const pre = state.tab === 'pre-token';
    return h('div', { class: 'toolbar' },
      viewSwitch, pre ? tierGroup : null, pre ? search : null, pre ? catSel : null, pre ? chainSel : null, pre ? growthSel : null,
      pre && hasActiveFilters() ? h('button', { type: 'button', class: 'reset-btn', text: 'Reset', onclick: clearFilters }) : null,
      h('span', { class: 'toolbar-count', text: pre ? `${filtered.length} / ${allRows.length}` : `${DATA.live.length} of ${DATA.counts.live_priced_total} priced live peers` })
    );
  }

  function renderActiveFilterBar(filtered) {
    if (state.tab !== 'pre-token' || !hasActiveFilters()) return null;
    const chips = [];
    const addChip = (lbl, fn) => chips.push(h('span', { class: 'filter-chip' }, lbl, h('button', { type: 'button', 'aria-label': `Remove ${lbl}`, text: '×', onclick: fn })));
    if (state.tier !== 'all') addChip(`Tier: ${state.tier === 'watchlist' ? 'Watchlist >=$50M' : 'Early <$50M'}`, () => { state.tier = 'all'; writeHash(); render(); });
    if (state.category !== 'all') addChip(`Category: ${state.category}`, () => { state.category = 'all'; writeHash(); render(); });
    if (state.chain !== 'all') addChip(`Chain: ${state.chain}`, () => { state.chain = 'all'; writeHash(); render(); });
    if (state.growth !== 'all') addChip(`Momentum: ${state.growth === 'pos' ? '7d > 0%' : state.growth === 'surge' ? '7d >= +5%' : '7d < 0%'}`, () => { state.growth = 'all'; writeHash(); render(); });
    if (state.q.trim()) addChip(`Query: "${state.q.trim()}"`, () => { state.q = ''; writeHash(); render(); });
    const tvl = filtered.reduce((a, r) => a + r.tvl_usd, 0), imp = filtered.reduce((a, r) => a + r.implied_value_usd, 0);
    return h('div', { class: 'active-bar' }, h('span', { class: 'active-label', text: 'Active Filters' }), chips, h('span', { class: 'active-stats', text: `${filtered.length} protocols · Slice TVL ${fmtUsd(tvl)} · Slice Implied ${fmtUsd(imp)}` }));
  }

  const flowMiniBar = (pct) => {
    if (pct == null) return null;
    const w = Math.max(2, Math.round(Math.min(1, Math.abs(pct) / 25) * 18)), pos = pct >= 0;
    return parseSvg(`<svg width="38" height="10" viewBox="0 0 38 10" aria-hidden="true"><line x1="19" y1="1" x2="19" y2="9" stroke="#c8bfb0" stroke-width="1"/><rect x="${pos ? 19 : 19 - w}" y="2.5" width="${w}" height="5" rx="1.5" fill="${pos ? '#0d7a5c' : '#b42318'}"/></svg>`);
  };

  const sortTh = (key, label, right) => {
    const act = state.sort === key;
    return h('th', { scope: 'col', class: right ? 'r' : null },
      h('button', { type: 'button', class: act ? 'sorted' : null, onclick: () => { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; } writeHash(); render(); } },
        label, act ? h('span', { class: 'sort-ind', text: state.dir < 0 ? '↓' : '↑' }) : null)
    );
  };

  function renderBoardTable(filtered) {
    const list = sortRows(filtered);
    if (!list.length) {
      return h('section', { class: 'card empty-state' },
        h('h2', { text: 'No pre-token protocols match the current filters' }),
        h('p', { text: 'Widen the chain, category, or momentum filter to inspect the rest of the radar.' }),
        h('button', { type: 'button', class: 'primary-btn', text: 'Reset all filters', onclick: clearFilters })
      );
    }
    const maxImp = list.reduce((m, r) => Math.max(m, r.implied_value_usd), 1);
    const tbody = h('tbody', null, list.map((r) => {
      const flowCls = r.change_7d == null ? 'flat' : r.change_7d > 0 ? 'pos' : r.change_7d < 0 ? 'neg' : 'flat';
      const cTags = (r.chains || []).slice(0, 2).map((c) => h('span', { class: 'chain-tag', text: c }));
      if ((r.chains || []).length > 2) cTags.push(h('span', { class: 'chain-more', text: `+${r.chains.length - 2}` }));
      return h('tr', {
        tabindex: '0', 'data-selected': state.selected === r.slug ? 'true' : 'false',
        onclick: () => openProtocolDetail(r.slug),
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProtocolDetail(r.slug); } },
      },
        h('td', null, h('div', { class: 'rank-cell' }, h('span', { class: 'rank-num', text: `#${r.rank}` }), h('span', { class: `tier-pill ${r.tier === 'watchlist' ? 'wl' : 'early'}`, text: r.tier === 'watchlist' ? 'WL' : 'EARLY' }))),
        h('td', null, h('div', { class: 'proto-cell' }, h('div', { class: 'proto-top' }, h('span', { class: 'proto-name', text: r.name }), h('span', { class: 'proto-cat', text: r.category })), h('div', { class: 'chain-row' }, cTags))),
        h('td', { class: 'num r', text: fmtUsd(r.tvl_usd) }),
        h('td', { class: 'num r' }, h('div', { class: 'flow-cell' }, flowMiniBar(r.change_7d), h('span', { class: flowCls, text: fmtPct(r.change_7d) }))),
        h('td', { class: 'num r', text: fmtAge(r.age_days) }),
        h('td', { class: 'num r' }, h('span', { class: 'mult-chip', text: `${r.eff_mult.toFixed(2)}x` })),
        h('td', { class: 'r' }, h('div', { class: 'implied-cell' }, h('div', { class: `val-bar${r.tier === 'early' ? ' early' : ''}`, 'aria-hidden': 'true' }, h('i', { style: `width:${Math.max(4, Math.round((r.implied_value_usd / maxImp) * 100))}%` })), h('span', { class: 'implied-num', text: fmtUsd(r.implied_value_usd) }))),
        h('td', null, h('span', { class: 'farm-pill' }, h('b', { text: r.farm_chain }), ` · $${r.farm_cap} · ${r.farm_hold}d`))
      );
    }));
    return h('section', { class: 'card table-card' }, h('div', { class: 'table-wrap' }, h('table', null,
      h('thead', null, h('tr', null,
        sortTh('implied', 'Rank / Tier', false), sortTh('name', 'Protocol / Chains', false),
        sortTh('tvl', 'TVL', true), sortTh('growth', '7d Flow', true), sortTh('age', 'Pre-Token Age', true),
        sortTh('mult', 'Eff. Mult', true), sortTh('implied', 'Implied Value', true), h('th', { scope: 'col', text: 'Farm Playbook' })
      )), tbody)));
  }

  function renderLiveCompsTable() {
    const tbody = h('tbody', null, DATA.live.map((r) => {
      const cls = r.change_7d == null ? 'flat' : r.change_7d >= 0 ? 'pos' : 'neg';
      return h('tr', { style: 'cursor:default' },
        h('td', null, h('span', { class: 'tier-pill live', text: r.symbol || 'LIVE' })),
        h('td', null, h('div', { class: 'proto-cell' }, h('div', { class: 'proto-top' }, h('span', { class: 'proto-name', text: r.name }), h('span', { class: 'proto-cat', text: r.category })), h('div', { class: 'chain-row' }, (r.chains || []).slice(0, 3).map((c) => h('span', { class: 'chain-tag', text: c }))))),
        h('td', { class: 'num r', text: fmtUsd(r.tvl_usd) }),
        h('td', { class: 'num r', text: fmtUsd(r.mcap_usd) }),
        h('td', { class: 'num r' }, h('span', { class: 'mult-chip', text: `${r.mcap_tvl_ratio.toFixed(2)}x` })),
        h('td', { class: `num r ${cls}`, text: fmtPct(r.change_7d) })
      );
    }));
    return h('section', { class: 'card table-card' }, h('div', { class: 'table-wrap' }, h('table', null,
      h('thead', null, h('tr', null, h('th', { scope: 'col', text: 'Ticker' }), h('th', { scope: 'col', text: 'Live-Token Comp Protocol' }), h('th', { scope: 'col', class: 'r', text: 'TVL' }), h('th', { scope: 'col', class: 'r', text: 'Market Cap' }), h('th', { scope: 'col', class: 'r', text: 'MCap / TVL' }), h('th', { scope: 'col', class: 'r', text: '7d TVL' }))), tbody)));
  }

  function renderMethodologyFooter() {
    const m = baseModel;
    return h('section', { class: 'card method-card' },
      h('div', { class: 'method-head' }, h('h2', { text: `Valuation Model Specification (${m.version})` }), h('span', { class: 'chart-sub', text: `Deterministic · Zero hardcoded protocol names · DefiLlama ${DATA.as_of}` })),
      h('div', { class: 'formula-box', text: `implied_value_usd = round( tvl_usd × cat_eb_mult × (1 + clamp(change_7d, -50, 100) / 100 × ${m.growth_weight}) × (${m.maturity_floor} + min(age_days, 1095) / 1095 × ${m.maturity_range}) × (1 + ${m.chain_bonus_step} × min(log2(chains), ${m.chain_log_cap})) )` }),
      h('p', { class: 'method-note', text: `Sector multiples (cat_eb_mult) are calibrated directly from the snapshot's ${m.live_peer_count} priced non-CEX, non-versioned live-token peers (global median ${m.global_median.toFixed(3)}x, IQR ${m.live_p25.toFixed(3)}x–${m.live_p75.toFixed(3)}x) via log-space Empirical-Bayes shrinkage (prior k=${m.prior_k}, category median winsorized [${m.cat_med_floor}x, ${m.cat_med_cap}x]). Traded tokens are kept separate. Implied values are model estimates, not token promises.` })
    );
  }

  const drawer = h('dialog', { class: 'drawer', id: 'protocol-drawer', tabindex: '-1', 'aria-labelledby': 'drawer-title' });
  drawer.addEventListener('close', () => { if (state.selected !== null) { state.selected = null; writeHash(); render(); } });

  function renderRangeSvg(row) {
    const W = 380, left = 14, right = 366, span = right - left, maxV = Math.max(row.bull_value_usd, 1);
    const bx = left + Math.round((row.bear_value_usd / maxV) * span * 0.92);
    const mx = left + Math.round((row.implied_value_usd / maxV) * span * 0.92);
    const ux = left + Math.round((row.bull_value_usd / maxV) * span * 0.92);
    return parseSvg(`<svg width="100%" height="46" viewBox="0 0 ${W} 46" role="img" aria-label="Bear, base, and bull implied value range"><line x1="${left}" y1="22" x2="${right}" y2="22" stroke="#e2dcd0" stroke-width="6" stroke-linecap="round"/><line x1="${bx}" y1="22" x2="${ux}" y2="22" stroke="#93c9b7" stroke-width="6" stroke-linecap="round"/><circle cx="${bx}" cy="22" r="4" fill="#64748b"/><circle cx="${mx}" cy="22" r="6" fill="#0e5a45" stroke="#fff" stroke-width="1.8"/><circle cx="${ux}" cy="22" r="4" fill="#c46a1a"/><text x="${bx}" y="11" text-anchor="middle" fill="#667080" font-size="10.5" font-weight="600">Bear ${esc(fmtUsd(row.bear_value_usd))}</text><text x="${mx}" y="41" text-anchor="middle" fill="#0e5a45" font-size="11" font-weight="700">Base ${esc(fmtUsd(row.implied_value_usd))}</text><text x="${Math.min(ux, W - 40)}" y="11" text-anchor="middle" fill="#9a4b0c" font-size="10.5" font-weight="600">Bull ${esc(fmtUsd(row.bull_value_usd))}</text></svg>`);
  }

  function openProtocolDetail(slug) {
    const row = activeRows().find((r) => r.slug === slug);
    if (!row) return;
    state.selected = slug; writeHash();
    const boardRow = DATA.rows.find((r) => r.slug === slug);
    const audit = computeImpliedValue(boardRow, baseModel);
    const exact = audit.implied === boardRow.implied_value_usd;
    const plan = buildFarmPlan(row);
    const ci = baseModel.category_multiples[row.category];
    const peerTag = ci && ci.peer_count > 0 ? `${ci.peer_count}${ci.peer_count === 1 ? ' peer · EB shrunk' : ' live peers'}` : 'global anchor';
    const fRow = (k, v) => h('div', { class: 'factor-row' }, h('span', { text: k }), h('b', { text: v }));
    const fs = (k, v) => h('div', { class: 'fs-item' }, h('span', { text: k }), h('b', { text: v }));

    drawer.textContent = '';
    drawer.append(
      h('div', { class: 'drawer-head' },
        h('div', null,
          h('div', { class: 'drawer-meta' }, h('span', { text: `RANK #${row.rank} OF ${DATA.counts.board_total}` }), h('span', { class: `tier-pill ${row.tier === 'watchlist' ? 'wl' : 'early'}`, text: row.tier === 'watchlist' ? 'WATCHLIST >=$50M' : 'EARLY RADAR <$50M' }), h('span', { text: 'No token on record' })),
          h('h2', { id: 'drawer-title', class: 'drawer-title', text: row.name }),
          h('div', { class: 'drawer-chains' }, h('span', { class: 'chain-tag cat', text: row.category }), (row.chains || []).slice(0, 8).map((c) => h('span', { class: 'chain-tag', text: c })), (row.chains || []).length > 8 ? h('span', { class: 'chain-more', text: `+${row.chains.length - 8} more` }) : null)
        ),
        h('button', { type: 'button', class: 'close-btn', text: 'Close', onclick: () => drawer.close() })
      ),
      h('section', { class: 'drawer-block first' },
        h('div', { class: 'block-head' }, h('h3', { text: `Implied Valuation Audit (${baseModel.version})` }), h('span', { class: 'audit-badge', text: exact ? `✓ Matches board.json (${fmtExactUsd(audit.implied)})` : 'Recompute mismatch' })),
        h('div', { class: 'val-summary' }, h('div', null, h('div', { class: 'val-big', text: fmtUsd(row.implied_value_usd) }), h('div', { class: 'val-big-sub', text: `Eff. multiple: ${row.eff_mult.toFixed(3)}x TVL` })), renderRangeSvg(row)),
        h('div', { class: 'factor-grid' },
          fRow('Snapshot TVL', fmtUsd(row.tvl_usd)),
          fRow('Sector Multiple', `${row.cat_mult.toFixed(3)}x (${peerTag})`),
          fRow(`7d Flow (${fmtPct(row.change_7d)})`, `×${row.growth_mult.toFixed(3)}`),
          fRow(`Pre-Token Age (${fmtAge(row.age_days)})`, `×${row.maturity_mult.toFixed(3)}`),
          fRow(`Chain Footprint (${(row.chains || []).length})`, `×${row.chain_mult.toFixed(3)}`),
          fRow('First Listed', row.listed_at || 'Unlisted (365d prior)')
        )
      ),
      h('section', { class: 'drawer-block' },
        h('div', { class: 'block-head' }, h('h3', { text: 'Concrete 5-Step Farm Playbook' }), h('span', { class: 'chart-sub', text: 'Derived from chain fees, category, TVL, flow & age' })),
        h('div', { class: 'farm-summary-bar' }, fs('Primary Chain', row.farm_chain), fs('Capital Budget', `$${row.farm_cap}`), fs('Est. Total Gas', `~$${row.farm_gas.toFixed(2)}`), fs('Hold Horizon', `${row.farm_hold} days`)),
        h('ol', { class: 'step-list' }, plan.steps.map((st, idx) => h('li', { class: 'step-item' },
          h('span', { class: 'step-num', text: String(idx + 1) }),
          h('div', null, h('div', { class: 'step-title', text: st.title }), h('div', { class: 'step-action', text: st.action }), h('div', { class: 'step-tags' }, h('span', { class: 'step-tag cost', text: `Cost: ${st.cost}` }), h('span', { class: 'step-tag time', text: `Time: ${st.time}` })))
        )))
      )
    );
    if (!drawer.isConnected) root.appendChild(drawer);
    if (typeof drawer.showModal === 'function') { if (!drawer.open) drawer.showModal(); drawer.focus(); }
    else drawer.setAttribute('open', '');
  }

  function render() {
    const rows = activeRows(), filtered = filterRows(rows);
    const focusId = document.activeElement?.id, caret = focusId === 'q-search' ? document.activeElement.selectionStart : null;
    root.textContent = '';
    root.append(renderMasthead(), h('main', { class: 'shell' }, renderIntelStrip(rows), renderSandbox(), renderToolbar(rows, filtered), renderActiveFilterBar(filtered), state.tab === 'pre-token' ? renderBoardTable(filtered) : renderLiveCompsTable(), renderMethodologyFooter()), drawer);
    root.setAttribute('aria-busy', 'false');
    if (focusId === 'q-search') { const qEl = document.getElementById('q-search'); if (qEl) { qEl.focus(); if (caret != null) qEl.setSelectionRange(caret, caret); } }
    if (state.selected && state.tab === 'pre-token') openProtocolDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawer.open) drawer.close(); });
})();
