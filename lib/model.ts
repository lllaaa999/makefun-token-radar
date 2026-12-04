// Token Launch Radar: empirical live-comp valuation engine and chain-aware farm playbook generator.
//
// Reads the sealed DefiLlama snapshot, separates traded live-token protocols from pre-token candidates,
// calibrates Empirical-Bayes category MCap/TVL multiples directly from the snapshot's priced live peers,
// scores every watchlist protocol plus clean sub-floor early-radar protocols, and derives concrete
// 5-step farming playbooks with explicit capital, chain-accurate gas, and hold-time budgets.
//
// Pure deterministic Node 22 erasable TypeScript (stdlib only, no wall clock, no randomness).

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface CategoryComp {
  category: string;
  peer_count: number;
  raw_median: number | null;
  eb_multiple: number;
}

export interface ModelConfig {
  version: string;
  global_median: number;
  live_p25: number;
  live_p75: number;
  live_peer_count: number;
  prior_k: number;
  ratio_floor: number;
  ratio_cap: number;
  cat_med_floor: number;
  cat_med_cap: number;
  growth_floor: number;
  growth_cap: number;
  growth_weight: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  chain_bonus_step: number;
  chain_log_cap: number;
  bear_factor: number;
  bull_factor: number;
  category_multiples: Record<string, CategoryComp>;
}

export interface FarmStepDetail {
  title: string;
  action: string;
  cost: string;
  time: string;
}

export interface FarmPlanSummary {
  primary_chain: string;
  secondary_chain: string | null;
  capital_usd: number;
  est_gas_usd: number;
  hold_days: number;
  steps: FarmStepDetail[];
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  tier: 'watchlist' | 'early';
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  bear_value_usd: number;
  bull_value_usd: number;
  model: {
    version: string;
    category_multiple: number;
    category_peers: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chain_multiplier: number;
    effective_multiple: number;
    age_days: number | null;
  };
  farm_summary: {
    primary_chain: string;
    secondary_chain: string | null;
    capital_usd: number;
    est_gas_usd: number;
    hold_days: number;
  };
  farm_steps: string[];
}

export interface DashboardRow {
  rank: number;
  slug: string;
  name: string;
  tier: 'watchlist' | 'early';
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  bear_value_usd: number;
  bull_value_usd: number;
  cat_mult: number;
  cat_peers: number;
  growth_mult: number;
  maturity_mult: number;
  chain_mult: number;
  eff_mult: number;
  farm_chain: string;
  farm_cap: number;
  farm_gas: number;
  farm_hold: number;
}

export interface LiveCompRow {
  slug: string;
  name: string;
  symbol: string | null;
  category: string;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  mcap_tvl_ratio: number;
  change_7d: number | null;
}

export interface RadarDataset {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConfig;
  counts: {
    snapshot_total: number;
    watchlist_total: number;
    watchlist_covered: number;
    board_total: number;
    early_total: number;
    live_total: number;
    live_priced_total: number;
    excluded_pre_total: number;
  };
  aggregates: {
    board_tvl_usd: number;
    board_implied_usd: number;
    watchlist_implied_usd: number;
    early_implied_usd: number;
  };
  category_benchmarks: CategoryComp[];
  rows: DashboardRow[];
  live: LiveCompRow[];
}

export class SnapshotValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotValidationError';
  }
}

export const MODEL_VERSION = 'comps-v2';

const DAY_MS = 86_400_000;
const MAX_IMPLIED_USD = 100_000_000_000_000;
const MIN_BOARD_ROWS = 100;
const LIVE_TABLE_LIMIT = 80;

const VERSIONED_NAME_RE = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_STAKED_RE = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX_RE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const EXCLUDED_EARLY_CATEGORIES = new Set<string>([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

// Chain gas tiers for concrete farm cost estimation (derived purely from chain names, never protocol names).
const ULTRA_LOW_GAS_CHAINS = new Set<string>([
  'Solana', 'Sui', 'Aptos', 'Algorand', 'Stellar', 'Noble', 'Tron', 'Ton', 'Near', 'Hedera',
  'Base', 'Arbitrum', 'Optimism', 'Ink', 'Unichain', 'Polygon', 'Monad', 'Hyperliquid L1',
  'Plasma', 'Plume Mainnet', 'Flare', 'Scroll', 'Linea', 'Blast', 'Berachain', 'Sonic',
  'Katana', 'Arc', 'Corn', 'Pharos', 'Sophon', 'Mezo', 'Robinhood Chain', 'Citrea',
  'Avalanche', 'Binance', 'BSC', 'Gnosis', 'Celo', 'Mantle', 'Starknet', 'zkSync Era', 'Mode', 'Sei',
]);
const NATIVE_UTXO_OR_CUSTOM_CHAINS = new Set<string>(['Bitcoin', 'BSquared', 'CORE', 'Bittensor', 'Ripple']);

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round2 = (n: number): number => Math.round(n * 100) / 100;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const cmpStr = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

export function computeAgeDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const endMs = Date.parse(`${asOf}T00:00:00Z`);
  const startMs = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(endMs) || !Number.isFinite(startMs)) return null;
  return Math.max(0, Math.floor((endMs - startMs) / DAY_MS));
}

export function isPreTokenRecord(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

export function isCleanEarlyCandidate(p: SnapshotProtocol): boolean {
  if (!isPreTokenRecord(p)) return false;
  if (p.category !== null && EXCLUDED_EARLY_CATEGORIES.has(p.category)) return false;
  if (VERSIONED_NAME_RE.test(p.name)) return false;
  if (WRAPPED_STAKED_RE.test(p.name)) return false;
  if (EXCHANGE_PREFIX_RE.test(p.name)) return false;
  return true;
}

export function isPricedLivePeer(p: SnapshotProtocol): boolean {
  return (
    !isPreTokenRecord(p) &&
    p.mcap_usd !== null &&
    p.mcap_usd > 0 &&
    p.tvl_usd > 0 &&
    p.category !== 'CEX' &&
    !VERSIONED_NAME_RE.test(p.name)
  );
}

/**
 * Calibrate Empirical-Bayes category MCap/TVL multiples directly from the snapshot's priced live-token peers.
 * Categories with more live peers pull smoothly toward their winsorized category median; categories with
 * few or zero live peers shrink cleanly toward the global live-token median.
 */
export function calibrateModel(snapshot: Snapshot): ModelConfig {
  const ratioFloor = 0.03;
  const ratioCap = 2.5;
  const catMedFloor = 0.08;
  const catMedCap = 0.65;
  const priorK = 6;

  const livePeers = snapshot.protocols.filter(isPricedLivePeer);
  const allRatios = livePeers
    .map((p) => clamp((p.mcap_usd as number) / p.tvl_usd, ratioFloor, ratioCap))
    .sort((a, b) => a - b);

  const globalMedian = allRatios.length > 0 ? round4(quantile(allRatios, 0.5)) : 0.25;
  const liveP25 = allRatios.length > 0 ? round4(quantile(allRatios, 0.25)) : 0.1;
  const liveP75 = allRatios.length > 0 ? round4(quantile(allRatios, 0.75)) : 0.6;

  const bearFactor = round4(clamp(Math.sqrt(liveP25 / Math.max(globalMedian, 0.01)), 0.48, 0.72));
  const bullFactor = round4(clamp(Math.sqrt(liveP75 / Math.max(globalMedian, 0.01)), 1.45, 2.05));

  const byCat = new Map<string, number[]>();
  for (const p of livePeers) {
    const cat = p.category ?? 'Other';
    const ratio = clamp((p.mcap_usd as number) / p.tvl_usd, ratioFloor, ratioCap);
    const list = byCat.get(cat);
    if (list !== undefined) list.push(ratio);
    else byCat.set(cat, [ratio]);
  }

  const allCategories = new Set<string>();
  for (const p of snapshot.protocols) allCategories.add(p.category ?? 'Other');

  const categoryMultiples: Record<string, CategoryComp> = {};
  for (const cat of [...allCategories].sort(cmpStr)) {
    const list = byCat.get(cat);
    if (list === undefined || list.length === 0) {
      categoryMultiples[cat] = {
        category: cat,
        peer_count: 0,
        raw_median: null,
        eb_multiple: globalMedian,
      };
      continue;
    }
    const sorted = list.slice().sort((a, b) => a - b);
    const rawMed = quantile(sorted, 0.5);
    const winsorMed = clamp(rawMed, catMedFloor, catMedCap);
    const weight = sorted.length / (sorted.length + priorK);
    const eb = Math.exp((1 - weight) * Math.log(globalMedian) + weight * Math.log(winsorMed));
    categoryMultiples[cat] = {
      category: cat,
      peer_count: sorted.length,
      raw_median: round4(rawMed),
      eb_multiple: round4(eb),
    };
  }

  return {
    version: MODEL_VERSION,
    global_median: globalMedian,
    live_p25: liveP25,
    live_p75: liveP75,
    live_peer_count: livePeers.length,
    prior_k: priorK,
    ratio_floor: ratioFloor,
    ratio_cap: ratioCap,
    cat_med_floor: catMedFloor,
    cat_med_cap: catMedCap,
    growth_floor: -50,
    growth_cap: 100,
    growth_weight: 0.45,
    maturity_floor: 0.65,
    maturity_range: 0.4,
    maturity_days: 1095,
    unknown_age_days: 365,
    chain_bonus_step: 0.04,
    chain_log_cap: 4,
    bear_factor: bearFactor,
    bull_factor: bullFactor,
    category_multiples: categoryMultiples,
  };
}

/**
 * Compute implied launch value from snapshot figures only (TVL, live-comp category multiple,
 * 7-day growth, age without a token, and multi-chain footprint). Identical arithmetic runs in dashboard/app.js.
 */
export function computeImpliedValue(
  protocol: Pick<SnapshotProtocol, 'tvl_usd' | 'category' | 'change_7d' | 'chains'>,
  ageDays: number | null,
  model: ModelConfig,
): {
  implied: number;
  bear: number;
  bull: number;
  catMult: number;
  catPeers: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  chainMult: number;
  effectiveMult: number;
} {
  const catKey = protocol.category ?? 'Other';
  const comp = model.category_multiples[catKey];
  const catMult = comp !== undefined ? comp.eb_multiple : model.global_median;
  const catPeers = comp !== undefined ? comp.peer_count : 0;

  const rawGrowth = typeof protocol.change_7d === 'number' && Number.isFinite(protocol.change_7d) ? protocol.change_7d : 0;
  const growthPct = clamp(rawGrowth, model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;

  const effectiveAge = ageDays === null ? model.unknown_age_days : clamp(ageDays, 0, model.maturity_days);
  const maturityMult = model.maturity_floor + (effectiveAge / model.maturity_days) * model.maturity_range;

  const chainCount = Math.max(1, protocol.chains.length);
  const chainMult = 1 + model.chain_bonus_step * Math.min(Math.log2(chainCount), model.chain_log_cap);

  const effectiveMult = catMult * growthMult * maturityMult * chainMult;
  const implied = clamp(Math.round(protocol.tvl_usd * effectiveMult), 1, MAX_IMPLIED_USD);
  const bear = Math.max(1, Math.round(implied * model.bear_factor));
  const bull = clamp(Math.max(implied, Math.round(implied * model.bull_factor)), 1, MAX_IMPLIED_USD);

  return {
    implied,
    bear,
    bull,
    catMult: round4(catMult),
    catPeers,
    growthPct: round4(growthPct),
    growthMult: round4(growthMult),
    maturityMult: round4(maturityMult),
    chainMult: round4(chainMult),
    effectiveMult: round4(effectiveMult),
  };
}

function gasTierForChain(chain: string): { rank: number; txUsd: number; gasAsset: string } {
  if (ULTRA_LOW_GAS_CHAINS.has(chain)) {
    if (chain === 'Solana') return { rank: 1, txUsd: 0.05, gasAsset: 'SOL' };
    if (chain === 'Sui') return { rank: 1, txUsd: 0.04, gasAsset: 'SUI' };
    if (chain === 'Aptos') return { rank: 1, txUsd: 0.04, gasAsset: 'APT' };
    if (chain === 'Algorand') return { rank: 1, txUsd: 0.02, gasAsset: 'ALGO' };
    if (chain === 'Stellar') return { rank: 1, txUsd: 0.02, gasAsset: 'XLM' };
    if (chain === 'Tron') return { rank: 2, txUsd: 0.35, gasAsset: 'TRX' };
    if (chain === 'Binance' || chain === 'BSC') return { rank: 2, txUsd: 0.25, gasAsset: 'BNB' };
    if (chain === 'Avalanche') return { rank: 2, txUsd: 0.2, gasAsset: 'AVAX' };
    return { rank: 1, txUsd: 0.12, gasAsset: 'ETH/gas' };
  }
  if (NATIVE_UTXO_OR_CUSTOM_CHAINS.has(chain)) {
    if (chain === 'Bitcoin') return { rank: 3, txUsd: 3.5, gasAsset: 'BTC' };
    if (chain === 'Bittensor') return { rank: 2, txUsd: 0.5, gasAsset: 'TAO' };
    if (chain === 'Ripple') return { rank: 1, txUsd: 0.03, gasAsset: 'XRP' };
    return { rank: 2, txUsd: 0.8, gasAsset: 'native gas' };
  }
  if (chain === 'Ethereum') return { rank: 4, txUsd: 6.0, gasAsset: 'ETH' };
  return { rank: 2, txUsd: 0.4, gasAsset: 'native gas' };
}

function selectFarmingChains(chains: string[]): { primary: string; secondary: string | null; txUsd: number; gasAsset: string } {
  if (chains.length === 0) return { primary: 'primary chain', secondary: null, txUsd: 0.5, gasAsset: 'native gas' };
  const ranked = chains.map((c, idx) => ({ chain: c, idx, tier: gasTierForChain(c) }));
  ranked.sort((a, b) => a.tier.rank - b.tier.rank || a.idx - b.idx);
  const first = ranked[0]!;
  const second = ranked.length > 1 ? ranked[1]!.chain : null;
  return { primary: first.chain, secondary: second, txUsd: first.tier.txUsd, gasAsset: first.tier.gasAsset };
}

function recommendedCapitalUsd(tvlUsd: number, floorUsd: number): number {
  if (tvlUsd >= 1_000_000_000) return 250;
  if (tvlUsd >= 250_000_000) return 150;
  if (tvlUsd >= floorUsd) return 100;
  return 60;
}

function recommendedHoldDays(ageDays: number | null): number {
  if (ageDays === null) return 45;
  if (ageDays < 180) return 75;
  if (ageDays < 365) return 60;
  return 45;
}

function coreCategoryStep(p: SnapshotProtocol, capital: number, chain: string, txUsd: number): FarmStepDetail {
  const cat = (p.category ?? '').toLowerCase();
  const setupGas = round2(Math.max(0.1, txUsd * 2.5));
  const gasStr = setupGas < 1 ? `$${setupGas.toFixed(2)}` : `$${setupGas.toFixed(1)}`;

  if (cat.includes('curator')) {
    return {
      title: 'Deposit into flagship curated vault',
      action: `Deposit $${capital} USDC or WETH into ${p.name}'s deepest curated vault on ${chain} and keep the ERC-4626 vault shares in-wallet so passive TVL snapshots accrue continuously.`,
      cost: `$${capital} working capital + ~${gasStr} deposit gas`,
      time: '12 min setup',
    };
  }
  if (cat.includes('allocator')) {
    return {
      title: 'Mint capital-allocator receipt token',
      action: `Deposit $${capital} into ${p.name}'s flagship allocator vault on ${chain}, hold the issued receipt token without wrapping it away, and verify points accrual on the vault dashboard.`,
      cost: `$${capital} working capital + ~${gasStr} mint gas`,
      time: '15 min setup',
    };
  }
  if (cat.includes('lending') || cat.includes('uncollateralized')) {
    const borrowAmt = Math.round(capital * 0.35);
    return {
      title: 'Supply collateral and open conservative borrow',
      action: `Supply $${capital} USDC/ETH to ${p.name} on ${chain} and borrow ~$${borrowAmt} (35% LTV, keeping health factor above 2.2) so both supply and borrow incentive tracks register.`,
      cost: `$${capital} collateral + ~${gasStr} supply/borrow gas + ~2% net borrow spread`,
      time: '15 min setup',
    };
  }
  if (cat.includes('cdp') || cat.includes('stablecoin')) {
    const mintAmt = Math.round(capital * 0.42);
    return {
      title: 'Open conservative CDP and mint stable asset',
      action: `Lock $${capital} collateral in ${p.name} on ${chain} at >=225% collateral ratio to mint ~$${mintAmt} of its stablecoin, then stake the minted asset in the native stability pool.`,
      cost: `$${capital} collateral + ~${gasStr} vault gas + ~0.5% mint fee`,
      time: '18 min setup',
    };
  }
  if (cat.includes('basis')) {
    return {
      title: 'Mint and stake basis-yield tranche',
      action: `Acquire or mint $${capital} of ${p.name}'s basis-yield dollar token on ${chain} and stake it into the yield-bearing tranche, noting the unstaking cooldown before sizing.`,
      cost: `$${capital} working capital + ~${gasStr} stake gas + 0.1% swap spread`,
      time: '12 min setup',
    };
  }
  if (cat.includes('dex')) {
    return {
      title: 'Seed spot swaps and tight-range liquidity',
      action: `Execute 3 organic spot swaps ($${Math.round(capital * 0.4)} each) on ${p.name} on ${chain}, then provide $${capital} to its highest-volume stable or major LP pool.`,
      cost: `$${capital} LP capital + ~$${round2(capital * 0.004 + setupGas).toFixed(2)} swap fees & gas`,
      time: '15 min setup',
    };
  }
  if (cat.includes('derivative') || cat.includes('perpetual') || cat.includes('interest rate')) {
    return {
      title: 'Deposit margin and run delta-neutral volume',
      action: `Deposit $${capital} USDC as margin on ${p.name} on ${chain} and open a low-leverage (<=2x) hedged position to build maker/taker volume and open-interest hours safely.`,
      cost: `$${capital} margin + ~$${round2(capital * 0.005 + setupGas).toFixed(2)} trading fees & gas`,
      time: '20 min setup',
    };
  }
  if (cat.includes('rwa')) {
    return {
      title: 'Mint yield-bearing RWA receipt token',
      action: `Complete ${p.name}'s issuer onboarding if required, mint or swap into $${capital} of its RWA yield token on ${chain}, and hold directly in your self-custody wallet.`,
      cost: `$${capital} RWA capital + ~${gasStr} mint/transfer gas`,
      time: '20 min (incl. onboarding)',
    };
  }
  if (cat.includes('restak') || cat.includes('collateral') || cat.includes('staking')) {
    return {
      title: 'Delegate collateral into active security vault',
      action: `Deposit $${capital} of eligible staking collateral into ${p.name} on ${chain}, delegate to an active operator set, and keep the delegation receipt unstaked elsewhere unless boosted.`,
      cost: `$${capital} staked capital + ~${gasStr} delegation gas`,
      time: '15 min setup',
    };
  }
  if (cat.includes('payment')) {
    return {
      title: 'Fund active channel or recurring payment stream',
      action: `Fund $${capital} into ${p.name} on ${chain} and route at least two recurring peer-to-peer payment transfers across separate weeks to establish active settlement history.`,
      cost: `$${capital} liquidity + ~${gasStr} channel/routing fees`,
      time: '15 min setup',
    };
  }
  if (cat.includes('insurance')) {
    return {
      title: 'Underwrite or hold active cover policy',
      action: `Allocate $${capital} to ${p.name}'s underwriting pool (or purchase a minimum-term protocol cover policy) on ${chain} and keep the active position intact through epoch close.`,
      cost: `$${capital} capital or ~$12 cover premium + ~${gasStr} gas`,
      time: '15 min setup',
    };
  }
  if (cat.includes('prediction')) {
    return {
      title: 'Place balanced liquidity or market positions',
      action: `Fund $${capital} USDC on ${p.name} (${chain}) and place two hedged or high-liquidity outcome positions across separate markets to record organic trading volume.`,
      cost: `$${capital} position capital + ~$2 spread & ${gasStr} gas`,
      time: '15 min setup',
    };
  }
  if (cat.includes('chain') || cat.includes('btc')) {
    return {
      title: 'Bridge native liquidity and interact on-chain',
      action: `Bridge $${capital} onto ${p.name} (${chain}) via the canonical route and execute one swap plus one liquidity or vault deposit across native ecosystem contracts.`,
      cost: `$${capital} working capital + ~$${round2(txUsd * 3 + 1.5).toFixed(2)} bridge & gas fees`,
      time: '20 min setup',
    };
  }
  if (cat.includes('yield') || cat.includes('farm') || cat.includes('liquidity') || cat.includes('governance') || cat.includes('index')) {
    return {
      title: 'Deposit into auto-compounding yield vault',
      action: `Deposit $${capital} USDC or base LP into ${p.name}'s top-TVL strategy vault on ${chain} and stake the vault receipt in its incentive gauge when offered.`,
      cost: `$${capital} vault capital + ~${gasStr} deposit/stake gas`,
      time: '12 min setup',
    };
  }
  return {
    title: 'Open primary on-chain protocol position',
    action: `Deposit $${capital} USDC into ${p.name}'s flagship product on ${chain}, retain the on-chain receipt token in your farming wallet, and record your entry block timestamp.`,
    cost: `$${capital} working capital + ~${gasStr} deposit gas`,
    time: '15 min setup',
  };
}

/**
 * Derive a concrete 5-step farming playbook purely from snapshot attributes (category, chains, TVL, 7d flow, age).
 */
export function buildFarmPlan(p: SnapshotProtocol, ageDays: number | null, floorUsd: number): FarmPlanSummary {
  const { primary, secondary, txUsd, gasAsset } = selectFarmingChains(p.chains);
  const capital = recommendedCapitalUsd(p.tvl_usd, floorUsd);
  const holdDays = recommendedHoldDays(ageDays);
  const fundGas = round2(Math.max(0.25, txUsd * 2));
  const weeklyTx = round2(Math.max(0.08, txUsd * 1.2));
  const weeks = Math.max(4, Math.round(holdDays / 7));
  const claimGas = round2(Math.max(0.15, txUsd * 2));
  const totalGas = round2(fundGas + txUsd * 2.5 + weeklyTx * Math.min(weeks, 6) + claimGas);

  const chainNote = secondary !== null
    ? `Route to ${primary} (lowest fee among ${p.chains.length} active chains; reserve 25% for ${secondary}).`
    : `Fund directly on ${primary} (the protocol's single active chain).`;

  const step1: FarmStepDetail = {
    title: `Provision isolated wallet on ${primary}`,
    action: `Create a dedicated farming wallet isolated from vault holdings and fund $${capital} USDC plus gas (${gasAsset}). ${chainNote}`,
    cost: `~$${fundGas.toFixed(2)} transfer/gas buffer`,
    time: '8 min',
  };

  const step2 = coreCategoryStep(p, capital, primary, txUsd);

  const flow = p.change_7d;
  let step3: FarmStepDetail;
  if (secondary !== null && p.chains.length >= 3) {
    const splitAmt = Math.round(capital * 0.25);
    step3 = {
      title: `Cross-chain touchpoint on ${secondary}`,
      action: `Deploy $${splitAmt} into a secondary ${p.name} pool on ${secondary} and complete one qualifying rebalance or claim-check every 10 days to capture multi-chain eligibility tiers.`,
      cost: `~$${weeklyTx.toFixed(2)}/touchpoint (~$${round2(weeklyTx * 4).toFixed(2)} over hold)`,
      time: '8 min / bi-weekly',
    };
  } else if (flow !== null && flow >= 5) {
    step3 = {
      title: 'Lock early cadence amid TVL surge',
      action: `TVL rose +${flow.toFixed(1)}% in 7d: verify pool cap and points dilution weekly, and execute one organic deposit, swap, or governance touchpoint every 7 days while emissions remain early.`,
      cost: `~$${weeklyTx.toFixed(2)}/week gas`,
      time: '6 min / week',
    };
  } else if (flow !== null && flow <= -5) {
    step3 = {
      title: 'Split entry and monitor outflow risk',
      action: `TVL dropped ${flow.toFixed(1)}% in 7d: enter in two 50% tranches 7 days apart, confirm peg and withdrawal liquidity before adding the second half, then keep one light bi-weekly touchpoint.`,
      cost: `~$${round2(weeklyTx * 3).toFixed(2)} split-tranche gas`,
      time: '10 min / bi-weekly',
    };
  } else {
    step3 = {
      title: 'Maintain weekly qualifying activity',
      action: `Execute one organic qualifying action on ${p.name} (${primary}) every 7–10 days (small top-up, harvest, swap, or vote) to avoid single-tx Sybil filters without churning fees.`,
      cost: `~$${weeklyTx.toFixed(2)}/action (~$${round2(weeklyTx * 5).toFixed(2)} total)`,
      time: '6 min / week',
    };
  }

  const ageCaution = ageDays !== null && ageDays < 90
    ? ` Protocol is ${ageDays}d old: cap exposure at $${capital} and check audit/multisig updates every 2 weeks.`
    : ageDays === null
      ? ` DefiLlama omits a listing date: verify on-chain deployment age before scaling beyond $${capital}.`
      : ` Protocol has operated ${ageDays}d without a token: holding across 2+ monthly epochs protects snapshot continuity.`;

  const step4: FarmStepDetail = {
    title: `Hold across ${holdDays}-day snapshot window`,
    action: `Keep the $${capital} position intact for at least ${holdDays} days without full withdrawal resets.${ageCaution}`,
    cost: `$${capital} capital held (~$0 extra gas)`,
    time: `${holdDays} days hold`,
  };

  const step5: FarmStepDetail = {
    title: 'Verify claim eligibility and unwind cleanly',
    action: `Before exiting, confirm points/allocation on ${p.name}'s verified domain only (never approve unknown claim contracts), repay any borrow/CDP debt first, withdraw principal, and archive tx hashes.`,
    cost: `~$${claimGas.toFixed(2)} unwind & claim gas`,
    time: '10 min at exit',
  };

  return {
    primary_chain: primary,
    secondary_chain: secondary,
    capital_usd: capital,
    est_gas_usd: totalGas,
    hold_days: holdDays,
    steps: [step1, step2, step3, step4, step5],
  };
}

export function formatFarmStepForBoard(step: FarmStepDetail): string {
  let line = `${step.title}: ${step.action} Cost: ${step.cost}. Time: ${step.time}.`;
  if (line.length > 600) line = `${line.slice(0, 596)}...`;
  if (line.length < 20) line = `${line} Verify eligibility before withdrawing.`;
  return line;
}

export function buildRadarOutput(snapshot: Snapshot): { board: BoardRow[]; dataset: RadarDataset } {
  const model = calibrateModel(snapshot);
  const index = new Map<string, SnapshotProtocol>(snapshot.protocols.map((p) => [p.slug, p]));
  const watchlistSet = new Set<string>(snapshot.watchlist);

  const chosen = new Map<string, { protocol: SnapshotProtocol; tier: 'watchlist' | 'early' }>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, { protocol: p, tier: 'watchlist' });
  }

  const cleanEarly = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && p.tvl_usd < snapshot.floor_usd && isCleanEarlyCandidate(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || cmpStr(a.slug, b.slug));

  for (const p of cleanEarly) chosen.set(p.slug, { protocol: p, tier: 'early' });

  // Safeguard if a future snapshot had fewer than 100 clean pre-token rows.
  if (chosen.size < MIN_BOARD_ROWS) {
    const fallback = snapshot.protocols
      .filter((p) => !chosen.has(p.slug) && isPreTokenRecord(p) && p.category !== 'CEX')
      .sort((a, b) => b.tvl_usd - a.tvl_usd || cmpStr(a.slug, b.slug));
    for (const p of fallback) {
      if (chosen.size >= MIN_BOARD_ROWS) break;
      chosen.set(p.slug, { protocol: p, tier: 'early' });
    }
  }

  const scored = [...chosen.values()].map(({ protocol, tier }) => {
    const age = computeAgeDays(snapshot.as_of, protocol.listed_at);
    const val = computeImpliedValue(protocol, age, model);
    const plan = buildFarmPlan(protocol, age, snapshot.floor_usd);
    return { protocol, tier, age, val, plan };
  });

  scored.sort((a, b) => b.val.implied - a.val.implied || cmpStr(a.protocol.slug, b.protocol.slug));

  const board: BoardRow[] = scored.map((entry, idx) => ({
    rank: idx + 1,
    slug: entry.protocol.slug,
    name: entry.protocol.name,
    tier: entry.tier,
    category: entry.protocol.category,
    chains: entry.protocol.chains,
    tvl_usd: entry.protocol.tvl_usd,
    change_7d: entry.protocol.change_7d,
    mcap_usd: entry.protocol.mcap_usd,
    listed_at: entry.protocol.listed_at,
    gecko_id: entry.protocol.gecko_id,
    symbol: entry.protocol.symbol,
    token_status: 'pre-token',
    age_days: entry.age,
    implied_value_usd: entry.val.implied,
    bear_value_usd: entry.val.bear,
    bull_value_usd: entry.val.bull,
    model: {
      version: model.version,
      category_multiple: entry.val.catMult,
      category_peers: entry.val.catPeers,
      growth_pct: entry.val.growthPct,
      growth_multiplier: entry.val.growthMult,
      maturity_multiplier: entry.val.maturityMult,
      chain_multiplier: entry.val.chainMult,
      effective_multiple: entry.val.effectiveMult,
      age_days: entry.age,
    },
    farm_summary: {
      primary_chain: entry.plan.primary_chain,
      secondary_chain: entry.plan.secondary_chain,
      capital_usd: entry.plan.capital_usd,
      est_gas_usd: entry.plan.est_gas_usd,
      hold_days: entry.plan.hold_days,
    },
    farm_steps: entry.plan.steps.map(formatFarmStepForBoard),
  }));

  const liveAll = snapshot.protocols.filter((p) => !isPreTokenRecord(p));
  const livePriced = snapshot.protocols
    .filter(isPricedLivePeer)
    .sort((a, b) => (b.mcap_usd as number) - (a.mcap_usd as number) || cmpStr(a.slug, b.slug));

  const liveRows: LiveCompRow[] = livePriced.slice(0, LIVE_TABLE_LIMIT).map((p) => ({
    slug: p.slug,
    name: p.name,
    symbol: p.symbol,
    category: p.category ?? 'Other',
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    mcap_usd: p.mcap_usd as number,
    mcap_tvl_ratio: round4((p.mcap_usd as number) / p.tvl_usd),
    change_7d: p.change_7d,
  }));

  const preAllCount = snapshot.protocols.filter(isPreTokenRecord).length;
  const watchlistCovered = board.filter((r) => watchlistSet.has(r.slug)).length;
  const earlyTotal = board.length - watchlistCovered;

  const boardTvlUsd = board.reduce((acc, r) => acc + r.tvl_usd, 0);
  const boardImpliedUsd = board.reduce((acc, r) => acc + r.implied_value_usd, 0);
  const watchlistImpliedUsd = board.filter((r) => r.tier === 'watchlist').reduce((acc, r) => acc + r.implied_value_usd, 0);
  const earlyImpliedUsd = boardImpliedUsd - watchlistImpliedUsd;

  const boardCats = new Set<string>(board.map((r) => r.category ?? 'Other'));
  const categoryBenchmarks = [...boardCats]
    .map((c) => model.category_multiples[c]!)
    .filter((c) => c !== undefined && c.peer_count > 0)
    .sort((a, b) => b.peer_count - a.peer_count || cmpStr(a.category, b.category));

  const dashboardRows: DashboardRow[] = board.map((r) => ({
    rank: r.rank,
    slug: r.slug,
    name: r.name,
    tier: r.tier,
    category: r.category ?? 'Other',
    chains: r.chains,
    tvl_usd: r.tvl_usd,
    change_7d: r.change_7d,
    listed_at: r.listed_at,
    age_days: r.age_days,
    implied_value_usd: r.implied_value_usd,
    bear_value_usd: r.bear_value_usd,
    bull_value_usd: r.bull_value_usd,
    cat_mult: r.model.category_multiple,
    cat_peers: r.model.category_peers,
    growth_mult: r.model.growth_multiplier,
    maturity_mult: r.model.maturity_multiplier,
    chain_mult: r.model.chain_multiplier,
    eff_mult: r.model.effective_multiple,
    farm_chain: r.farm_summary.primary_chain,
    farm_cap: r.farm_summary.capital_usd,
    farm_gas: r.farm_summary.est_gas_usd,
    farm_hold: r.farm_summary.hold_days,
  }));

  const dataset: RadarDataset = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    counts: {
      snapshot_total: snapshot.protocols.length,
      watchlist_total: snapshot.watchlist.length,
      watchlist_covered: watchlistCovered,
      board_total: board.length,
      early_total: earlyTotal,
      live_total: liveAll.length,
      live_priced_total: livePriced.length,
      excluded_pre_total: Math.max(0, preAllCount - board.length),
    },
    aggregates: {
      board_tvl_usd: boardTvlUsd,
      board_implied_usd: boardImpliedUsd,
      watchlist_implied_usd: watchlistImpliedUsd,
      early_implied_usd: earlyImpliedUsd,
    },
    category_benchmarks: categoryBenchmarks,
    rows: dashboardRows,
    live: liveRows,
  };

  return { board, dataset };
}

export function parseSnapshot(rawText: string): Snapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new SnapshotValidationError('snapshot.json is not valid JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new SnapshotValidationError('snapshot.json must be a JSON object');
  }
  const o = parsed as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) {
    throw new SnapshotValidationError('snapshot.json missing YYYY-MM-DD as_of');
  }
  if (typeof o.source !== 'string') throw new SnapshotValidationError('snapshot.json missing source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) {
    throw new SnapshotValidationError('snapshot.json missing positive integer floor_usd');
  }
  if (!Array.isArray(o.protocols)) throw new SnapshotValidationError('snapshot.json missing protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) {
    throw new SnapshotValidationError('snapshot.json missing string watchlist');
  }

  const protocols: SnapshotProtocol[] = o.protocols.map((item, idx) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      throw new SnapshotValidationError(`protocol ${idx} is not an object`);
    }
    const p = item as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotValidationError(`protocol ${idx} missing slug, name, or finite tvl_usd`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });

  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

export function validateBoard(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows (gate requires 100..4000)`;
  const validSlugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (!validSlugs.has(r.slug)) return `unknown snapshot slug ${r.slug}`;
    if (seen.has(r.slug)) return `duplicate slug ${r.slug}`;
    seen.add(r.slug);
    if (r.name.trim().length === 0) return `empty name for ${r.slug}`;
    if (r.rank !== i + 1) return `expected rank ${i + 1}, got ${r.rank}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > MAX_IMPLIED_USD) {
      return `invalid implied_value_usd for ${r.slug}: ${r.implied_value_usd}`;
    }
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) {
      return `rank ${r.rank} (${r.slug}) implied value rises above rank ${i}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const step of r.farm_steps) {
      const t = step.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} farm step length ${t.length} outside 20..600`;
    }
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return 'all rows share identical implied_value_usd';
  }
  const missing = snapshot.watchlist.filter((s) => !seen.has(s));
  if (missing.length > 0) return `missing ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  return null;
}

export function serializeDataScript(dataset: RadarDataset): string {
  return `window.RADAR=${JSON.stringify(dataset)};\n`;
}
