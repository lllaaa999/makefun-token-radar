// Token Launch Radar v4-dual: Dual-Validated Quantitative Valuation, Peer Launch Odds,
// 758-Protocol Accounting Ledger, and Costed Net-per-Hour Farm Verdicts.
//
// Reads the sealed DefiLlama snapshot, accounts for every single protocol in 4 disjoint summing lanes
// (Watchlist + Early Radar + Live Peers + Excluded = 100%), fits a Huber-Ridge log-log valuation curve
// and an L2-regularized Newton-IRLS token-odds logistic model where candidate terms are kept ONLY if
// they improve BOTH Blind 5-Fold Cross-Validation AND Walk-Forward Temporal Holdout, steps down
// conditional FDV by peer-fitted token odds, and derives costed net-per-hour farm playbooks.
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

export interface TermGateRecord {
  term: string;
  label: string;
  kept: boolean;
  cv_before: number;
  cv_after: number;
  wf_before: number;
  wf_after: number;
  coef: number;
}

export interface ValueModelSpec {
  version: string;
  peer_count: number;
  dated_count: number;
  wf_train_count: number;
  wf_test_count: number;
  wf_cutoff_date: string;
  tvl_anchor_usd: number;
  huber_delta: number;
  ridge_lambda: number;
  intercept: number;
  beta_tvl: number;
  beta_chains: number;
  beta_growth: number;
  beta_age: number;
  kept_terms: string[];
  starter_cv_med: number;
  starter_wf_med: number;
  final_cv_med: number;
  final_wf_med: number;
  final_cv_gmean: number;
  final_wf_gmean: number;
  p25_factor: number;
  p75_factor: number;
  wf_iqr_coverage: number;
  ablation: TermGateRecord[];
}

export interface OddsModelSpec {
  universe_count: number;
  live_count: number;
  pre_count: number;
  base_rate: number;
  cat_prior_k: number;
  ridge_lambda: number;
  intercept: number;
  beta_cat: number;
  beta_age: number;
  beta_tvl: number;
  beta_chains: number;
  beta_growth: number;
  kept_terms: string[];
  base_cv_brier: number;
  base_wf_brier: number;
  base_cv_auc: number;
  base_wf_auc: number;
  final_cv_brier: number;
  final_wf_brier: number;
  final_cv_auc: number;
  final_wf_auc: number;
  cat_log_odds: Record<string, number>;
  cat_rates: Record<string, { live: number; total: number }>;
  ablation: TermGateRecord[];
}

export interface FarmDefaults {
  capital_usd: number;
  hurdle_per_hr: number;
  pool_pct: number;
  risk_haircut_pct: number;
  active_tvl_share: number;
  outflow_wait_pct: number;
  min_age_wait_days: number;
}

export type FarmVerdict = 'GO' | 'WATCH' | 'WAIT' | 'SKIP';

export interface FarmEconomics {
  primary_chain: string;
  secondary_chain: string | null;
  tx_usd: number;
  gas_asset: string;
  capital_usd: number;
  hold_days: number;
  active_hours: number;
  gross_airdrop_usd: number;
  gas_cost_usd: number;
  slippage_cost_usd: number;
  lockup_cost_usd: number;
  total_cost_usd: number;
  net_profit_usd: number;
  net_per_hr_usd: number;
  breakeven_cap_usd: number | null;
  verdict: FarmVerdict;
  verdict_reason: string;
}

export interface FarmStepDetail {
  title: string;
  action: string;
  cost: string;
  time: string;
}

export interface ExcludedRecord {
  slug: string;
  name: string;
  category: string;
  tvl_usd: number;
  reason: string;
  bucket: string;
}

export interface LedgerSummary {
  snapshot_total: number;
  watchlist_total: number;
  watchlist_covered: number;
  early_total: number;
  board_total: number;
  live_total: number;
  live_priced_total: number;
  live_unpriced_total: number;
  excluded_total: number;
  excluded_above_floor: number;
  sum_check_total: number;
  zero_leak_verified: boolean;
  excluded_buckets: Array<{ bucket: string; count: number; tvl_usd: number }>;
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
  cond_fdv_usd: number;
  cond_p25_usd: number;
  cond_p75_usd: number;
  token_odds: number;
  implied_value_usd: number;
  odds_p25_usd: number;
  odds_p75_usd: number;
  verdict: FarmVerdict;
  net_profit_usd: number;
  net_per_hr_usd: number;
  breakeven_cap_usd: number | null;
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
  cond_fdv_usd: number;
  cond_p25_usd: number;
  cond_p75_usd: number;
  token_odds: number;
  implied_value_usd: number;
  odds_p25_usd: number;
  odds_p75_usd: number;
  farm_chain: string;
  farm_hold: number;
  farm_hours: number;
  farm_gross: number;
  farm_cost: number;
  farm_net: number;
  farm_hr: number;
  breakeven_cap_usd: number | null;
  verdict: FarmVerdict;
  verdict_reason: string;
}

export interface LivePeerPoint {
  slug: string;
  name: string;
  symbol: string | null;
  category: string;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  mcap_tvl_ratio: number;
  change_7d: number | null;
  listed_at: string | null;
}

export interface RadarDataset {
  as_of: string;
  source: string;
  floor_usd: number;
  value_model: ValueModelSpec;
  odds_model: OddsModelSpec;
  farm_defaults: FarmDefaults;
  ledger: LedgerSummary;
  aggregates: {
    board_tvl_usd: number;
    board_cond_fdv_usd: number;
    board_implied_usd: number;
    watchlist_implied_usd: number;
    early_implied_usd: number;
    verdict_counts: Record<FarmVerdict, number>;
  };
  rows: DashboardRow[];
  live_peers: LivePeerPoint[];
  excluded_top: ExcludedRecord[];
}

export class SnapshotValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotValidationError';
  }
}

export const MODEL_VERSION = 'v4-dual';
const DAY_MS = 86_400_000;
const TVL_ANCHOR = 50_000_000;
const MAX_IMPLIED_USD = 100_000_000_000_000;
const MIN_BOARD_ROWS = 100;

export const FARM_DEFAULTS: FarmDefaults = {
  capital_usd: 5000,
  hurdle_per_hr: 25,
  pool_pct: 10,
  risk_haircut_pct: 0,
  active_tvl_share: 0.35,
  outflow_wait_pct: -10,
  min_age_wait_days: 30,
};

const VERSIONED_NAME_RE = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_STAKED_RE = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX_RE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const EXCLUDED_CATS = new Set<string>([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const ULTRA_LOW_GAS_CHAINS = new Set<string>([
  'Solana', 'Sui', 'Aptos', 'Algorand', 'Stellar', 'Noble', 'Tron', 'Ton', 'Near', 'Hedera',
  'Base', 'Arbitrum', 'Optimism', 'Ink', 'Unichain', 'Polygon', 'Monad', 'Hyperliquid L1',
  'Plasma', 'Plume Mainnet', 'Flare', 'Scroll', 'Linea', 'Blast', 'Berachain', 'Sonic',
  'Katana', 'Arc', 'Corn', 'Pharos', 'Sophon', 'Mezo', 'Robinhood Chain', 'Citrea',
  'Avalanche', 'Binance', 'BSC', 'Gnosis', 'Celo', 'Mantle', 'Starknet', 'zkSync Era', 'Mode', 'Sei',
]);
const NATIVE_UTXO_OR_CUSTOM_CHAINS = new Set<string>(['Bitcoin', 'BSquared', 'CORE', 'Bittensor', 'Ripple']);

const round2 = (n: number): number => Math.round(n * 100) / 100;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const cmpStr = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sigmoid = (z: number): number => 1 / (1 + Math.exp(-clamp(z, -30, 30)));

function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

function mean(arr: number[]): number {
  if (arr.length === 0) return 0;
  let sum = 0;
  for (const v of arr) sum += v;
  return sum / arr.length;
}

function quantile(arr: number[], q: number): number {
  if (arr.length === 0) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return lo === hi ? s[lo]! : s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

function ratioMiss(pred: number, actual: number): number {
  const r = pred / Math.max(1e-9, actual);
  return r >= 1 ? r : 1 / r;
}

function brierScore(y: number[], p: number[]): number {
  if (y.length === 0) return 0;
  let s = 0;
  for (let i = 0; i < y.length; i++) {
    const d = y[i]! - p[i]!;
    s += d * d;
  }
  return s / y.length;
}

function rocAuc(y: number[], p: number[]): number {
  let pos = 0;
  let neg = 0;
  for (const v of y) {
    if (v === 1) pos++;
    else neg++;
  }
  if (pos === 0 || neg === 0) return 0.5;
  let wins = 0;
  for (let i = 0; i < y.length; i++) {
    if (y[i] !== 1) continue;
    for (let j = 0; j < y.length; j++) {
      if (y[j] !== 0) continue;
      if (p[i]! > p[j]!) wins += 1;
      else if (p[i]! === p[j]!) wins += 0.5;
    }
  }
  return wins / (pos * neg);
}

function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let i = 0; i < n; i++) {
    let piv = i;
    for (let r = i + 1; r < n; r++) {
      if (Math.abs(M[r]![i]!) > Math.abs(M[piv]![i]!)) piv = r;
    }
    const tmp = M[i]!;
    M[i] = M[piv]!;
    M[piv] = tmp;
    const diag = M[i]![i]!;
    if (Math.abs(diag) < 1e-12) continue;
    for (let c = i; c <= n; c++) M[i]![c] = M[i]![c]! / diag;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const factor = M[r]![i]!;
      for (let c = i; c <= n; c++) M[r]![c] = M[r]![c]! - factor * M[i]![c]!;
    }
  }
  return M.map((row) => row[n]!);
}

function fitHuberRidge(
  X: number[][],
  y: number[],
  lambda: number,
  delta: number,
  unpenalized: number[],
  iters = 30,
): number[] {
  const n = X.length;
  const p = X[0]!.length;
  const w = new Array<number>(n).fill(1);
  let beta = new Array<number>(p).fill(0);
  for (let it = 0; it < iters; it++) {
    const XtWX = Array.from({ length: p }, () => new Array<number>(p).fill(0));
    const XtWy = new Array<number>(p).fill(0);
    for (let i = 0; i < n; i++) {
      const wi = w[i]!;
      const xi = X[i]!;
      const yi = y[i]!;
      for (let j = 0; j < p; j++) {
        XtWy[j] = XtWy[j]! + wi * xi[j]! * yi;
        for (let k = 0; k < p; k++) {
          XtWX[j]![k] = XtWX[j]![k]! + wi * xi[j]! * xi[k]!;
        }
      }
    }
    for (let j = 0; j < p; j++) {
      if (!unpenalized.includes(j)) XtWX[j]![j] = XtWX[j]![j]! + lambda;
    }
    beta = solveLinear(XtWX, XtWy);
    for (let i = 0; i < n; i++) {
      const xi = X[i]!;
      let pred = 0;
      for (let j = 0; j < p; j++) pred += xi[j]! * beta[j]!;
      const resid = Math.abs(y[i]! - pred);
      w[i] = resid <= delta ? 1 : delta / resid;
    }
  }
  return beta;
}

function fitLogitRidge(X: number[][], y: number[], lambda: number, unpenalized: number[] = [0], iters = 30): number[] {
  const n = X.length;
  const p = X[0]!.length;
  const beta = new Array<number>(p).fill(0);
  const posRate = clamp(mean(y), 1e-4, 1 - 1e-4);
  beta[0] = Math.log(posRate / (1 - posRate));
  for (let it = 0; it < iters; it++) {
    const H = Array.from({ length: p }, () => new Array<number>(p).fill(0));
    const g = new Array<number>(p).fill(0);
    for (let i = 0; i < n; i++) {
      const xi = X[i]!;
      let z = 0;
      for (let j = 0; j < p; j++) z += xi[j]! * beta[j]!;
      const pr = sigmoid(z);
      const w = Math.max(1e-6, pr * (1 - pr));
      const err = y[i]! - pr;
      for (let j = 0; j < p; j++) {
        g[j] = g[j]! + xi[j]! * err;
        for (let k = 0; k < p; k++) H[j]![k] = H[j]![k]! + w * xi[j]! * xi[k]!;
      }
    }
    for (let j = 0; j < p; j++) {
      if (!unpenalized.includes(j)) {
        g[j] = g[j]! - lambda * beta[j]!;
        H[j]![j] = H[j]![j]! + lambda;
      }
    }
    const step = solveLinear(H, g);
    let maxStep = 0;
    for (let j = 0; j < p; j++) {
      beta[j] = beta[j]! + step[j]!;
      maxStep = Math.max(maxStep, Math.abs(step[j]!));
    }
    if (maxStep < 1e-7) break;
  }
  return beta;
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

export function isCleanOddsPeer(p: SnapshotProtocol): boolean {
  if (p.category !== null && EXCLUDED_CATS.has(p.category)) return false;
  if (VERSIONED_NAME_RE.test(p.name)) return false;
  if (WRAPPED_STAKED_RE.test(p.name)) return false;
  if (EXCHANGE_PREFIX_RE.test(p.name)) return false;
  return true;
}

export function classifyExclusion(p: SnapshotProtocol, floorUsd: number): { reason: string; bucket: string } | null {
  if (p.category === 'CEX') return { reason: 'Centralized exchange (CEX)', bucket: 'CEX' };
  if (p.category === 'Bridge' || p.category === 'Canonical Bridge') {
    return { reason: `${p.category} (bridged asset)`, bucket: 'Bridges' };
  }
  if (p.category === 'Liquid Staking' || p.category === 'Liquid Restaking' || p.category === 'Restaked BTC') {
    return { reason: `${p.category} (staked derivative)`, bucket: 'Liquid Staking / Restaking' };
  }
  if (EXCHANGE_PREFIX_RE.test(p.name)) return { reason: 'Exchange-branded product', bucket: 'CEX' };
  if (WRAPPED_STAKED_RE.test(p.name)) return { reason: 'Wrapped or staked token derivative', bucket: 'Wrapped / Versioned' };
  if (VERSIONED_NAME_RE.test(p.name)) return { reason: 'Versioned release of existing protocol', bucket: 'Wrapped / Versioned' };
  if (p.tvl_usd >= floorUsd) {
    return { reason: 'Excluded by house >=$50M watchlist rule (parent protocol / wrapper)', bucket: 'Parent Protocol >=$50M' };
  }
  return null;
}

interface FeatureRow {
  slug: string;
  category: string;
  listed_at: string | null;
  tvl_usd: number;
  mcap_usd: number;
  y: number;
  logTvl: number;
  logMcap: number;
  logChains: number;
  logAge: number;
  growth: number;
  age: number | null;
  change_7d: number | null;
}

function starterBaselinePred(r: FeatureRow): number {
  const g = clamp(r.change_7d ?? 0, -60, 120);
  const gm = 1 + (g / 100) * 0.5;
  const age = r.age ?? 365;
  const mm = 0.6 + (Math.min(age, 1095) / 1095) * 0.4;
  return Math.max(1, Math.round(r.tvl_usd * 0.25 * gm * mm));
}

function buildValueFitter(
  train: FeatureRow[],
  terms: string[],
  lambda: number,
  delta: number,
): { predict: (r: FeatureRow) => number; beta: number[] } {
  const linearCols: string[] = ['tvl'];
  for (const t of ['chains', 'growth', 'age']) {
    if (terms.includes(t)) linearCols.push(t);
  }
  const toX = (r: FeatureRow): number[] => {
    const out = [1];
    for (const c of linearCols) {
      if (c === 'tvl') out.push(r.logTvl);
      else if (c === 'chains') out.push(r.logChains);
      else if (c === 'growth') out.push(r.growth);
      else out.push(r.logAge);
    }
    return out;
  };
  const X = train.map(toX);
  const y = train.map((r) => r.logMcap);
  const beta = fitHuberRidge(X, y, lambda, delta, [0, 1]);

  const catShift: Record<string, number> = {};
  if (terms.includes('category')) {
    const byCat = new Map<string, number[]>();
    for (const r of train) {
      const row = toX(r);
      let pred = 0;
      for (let i = 0; i < beta.length; i++) pred += row[i]! * beta[i]!;
      const arr = byCat.get(r.category);
      if (arr !== undefined) arr.push(r.logMcap - pred);
      else byCat.set(r.category, [r.logMcap - pred]);
    }
    for (const [cat, arr] of byCat.entries()) {
      const wm = mean(arr.map((v) => clamp(v, -2.5, 2.5)));
      catShift[cat] = (arr.length / (arr.length + 10)) * wm;
    }
  }

  return {
    beta,
    predict: (r: FeatureRow) => {
      const row = toX(r);
      let pred = 0;
      for (let i = 0; i < beta.length; i++) pred += row[i]! * beta[i]!;
      return Math.exp(pred + (catShift[r.category] ?? 0));
    },
  };
}

/**
 * Fit the conditional If-Token FDV model directly on priced non-CEX, non-versioned live peers.
 * Candidate features beyond log(TVL) are kept ONLY if they improve BOTH Blind 5-Fold CV AND
 * Walk-Forward Temporal Holdout median ratio miss.
 */
export function fitDualValidatedValueModel(snapshot: Snapshot): ValueModelSpec {
  const delta = 1.0;
  const lambda = 4.0;
  const peers: FeatureRow[] = snapshot.protocols
    .filter(isPricedLivePeer)
    .map((p) => {
      const age = computeAgeDays(snapshot.as_of, p.listed_at);
      return {
        slug: p.slug,
        category: p.category ?? 'Other',
        listed_at: p.listed_at,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd as number,
        y: 1,
        logTvl: Math.log(p.tvl_usd) - Math.log(TVL_ANCHOR),
        logMcap: Math.log(p.mcap_usd as number),
        logChains: Math.log2(Math.max(1, p.chains.length)),
        logAge: Math.log1p((age ?? 365) / 365),
        growth: clamp((p.change_7d ?? 0) / 100, -0.5, 0.5),
        age,
        change_7d: p.change_7d,
      };
    });

  const bySlug = peers.slice().sort((a, b) => cmpStr(a.slug, b.slug));
  const dated = peers
    .filter((p) => p.listed_at !== null)
    .sort((a, b) => cmpStr(a.listed_at!, b.listed_at!) || cmpStr(a.slug, b.slug));
  const wfCut = Math.floor(dated.length * 0.65);
  const wfTrain = dated.slice(0, wfCut);
  const wfTest = dated.slice(wfCut);
  const wfCutoffDate = wfTrain.length > 0 ? wfTrain[wfTrain.length - 1]!.listed_at! : snapshot.as_of;

  const starterCvMed = median(bySlug.map((p) => ratioMiss(starterBaselinePred(p), p.mcap_usd)));
  const starterWfMed = median(wfTest.map((p) => ratioMiss(starterBaselinePred(p), p.mcap_usd)));

  const evaluate = (terms: string[]) => {
    const cvMiss: number[] = [];
    const cvLogAbs: number[] = [];
    const cvResids: number[] = [];
    for (let f = 0; f < 5; f++) {
      const tr = bySlug.filter((_, i) => i % 5 !== f);
      const te = bySlug.filter((_, i) => i % 5 === f);
      const { predict } = buildValueFitter(tr, terms, lambda, delta);
      for (const p of te) {
        const yHat = predict(p);
        cvMiss.push(ratioMiss(yHat, p.mcap_usd));
        cvLogAbs.push(Math.abs(Math.log(yHat) - p.logMcap));
        cvResids.push(p.logMcap - Math.log(yHat));
      }
    }
    const { predict: predWf } = buildValueFitter(wfTrain, terms, lambda, delta);
    const wfMiss = wfTest.map((p) => ratioMiss(predWf(p), p.mcap_usd));
    const wfLogAbs = wfTest.map((p) => Math.abs(Math.log(predWf(p)) - p.logMcap));
    const q25 = quantile(cvResids, 0.25);
    const q75 = quantile(cvResids, 0.75);
    let inBand = 0;
    for (const p of wfTest) {
      const lp = Math.log(predWf(p));
      if (p.logMcap >= lp + q25 && p.logMcap <= lp + q75) inBand++;
    }
    return {
      cvMed: median(cvMiss),
      wfMed: median(wfMiss),
      cvGmean: Math.exp(mean(cvLogAbs)),
      wfGmean: Math.exp(mean(wfLogAbs)),
      p25Factor: Math.exp(q25),
      p75Factor: Math.exp(q75),
      wfCov: wfTest.length > 0 ? inBand / wfTest.length : 0.5,
    };
  };

  const keptTerms: string[] = [];
  let cur = evaluate(keptTerms);
  const ablation: TermGateRecord[] = [];
  const candidates: Array<{ term: string; label: string }> = [
    { term: 'chains', label: 'Chain Footprint log2(N)' },
    { term: 'category', label: 'Sector EB Shift' },
    { term: 'age', label: 'Pre-Token Age log(1+yr)' },
    { term: 'growth', label: '7d TVL Flow (clamped)' },
  ];

  for (const cand of candidates) {
    const trial = evaluate([...keptTerms, cand.term]);
    const passCv = trial.cvMed < cur.cvMed - 0.005;
    const passWf = trial.wfMed < cur.wfMed - 0.005;
    const kept = passCv && passWf;
    ablation.push({
      term: cand.term,
      label: cand.label,
      kept,
      cv_before: round4(cur.cvMed),
      cv_after: round4(trial.cvMed),
      wf_before: round4(cur.wfMed),
      wf_after: round4(trial.wfMed),
      coef: 0,
    });
    if (kept) {
      keptTerms.push(cand.term);
      cur = trial;
    }
  }

  // Fit final model on all priced peers using ONLY kept terms
  const finalFit = buildValueFitter(peers, keptTerms, lambda, delta);
  const linearCols = ['tvl', ...['chains', 'growth', 'age'].filter((t) => keptTerms.includes(t))];
  const coefMap: Record<string, number> = { tvl: 0, chains: 0, growth: 0, age: 0 };
  for (let i = 0; i < linearCols.length; i++) {
    coefMap[linearCols[i]!] = round4(finalFit.beta[i + 1]!);
  }
  for (const rec of ablation) {
    rec.coef = rec.kept ? (coefMap[rec.term] ?? 0) : 0;
  }

  return {
    version: MODEL_VERSION,
    peer_count: peers.length,
    dated_count: dated.length,
    wf_train_count: wfTrain.length,
    wf_test_count: wfTest.length,
    wf_cutoff_date: wfCutoffDate,
    tvl_anchor_usd: TVL_ANCHOR,
    huber_delta: delta,
    ridge_lambda: lambda,
    intercept: round4(finalFit.beta[0]!),
    beta_tvl: coefMap.tvl!,
    beta_chains: coefMap.chains!,
    beta_growth: coefMap.growth!,
    beta_age: coefMap.age!,
    kept_terms: ['tvl', ...keptTerms],
    starter_cv_med: round4(starterCvMed),
    starter_wf_med: round4(starterWfMed),
    final_cv_med: round4(cur.cvMed),
    final_wf_med: round4(cur.wfMed),
    final_cv_gmean: round4(cur.cvGmean),
    final_wf_gmean: round4(cur.wfGmean),
    p25_factor: round4(cur.p25Factor),
    p75_factor: round4(cur.p75Factor),
    wf_iqr_coverage: round4(cur.wfCov),
    ablation,
  };
}

function buildOddsFitter(
  train: FeatureRow[],
  terms: string[],
  priorK: number,
  lambda: number,
): { predict: (r: FeatureRow) => number; beta: number[]; catLogOdds: Record<string, number> } {
  const baseRate = clamp(mean(train.map((r) => r.y)), 1e-4, 1 - 1e-4);
  const baseLogit = Math.log(baseRate / (1 - baseRate));
  const catLogOdds: Record<string, number> = {};
  if (terms.includes('category')) {
    const counts = new Map<string, { n: number; s: number }>();
    for (const r of train) {
      const cur = counts.get(r.category);
      if (cur !== undefined) {
        cur.n++;
        cur.s += r.y;
      } else {
        counts.set(r.category, { n: 1, s: r.y });
      }
    }
    for (const [cat, v] of counts.entries()) {
      const rate = (v.s + priorK * baseRate) / (v.n + priorK);
      catLogOdds[cat] = Math.log(rate / (1 - rate)) - baseLogit;
    }
  }
  const toX = (r: FeatureRow): number[] => {
    const row = [1];
    for (const t of terms) {
      if (t === 'category') row.push(catLogOdds[r.category] ?? 0);
      else if (t === 'age') row.push(r.logAge);
      else if (t === 'tvl') row.push(r.logTvl);
      else if (t === 'chains') row.push(r.logChains);
      else row.push(r.growth);
    }
    return row;
  };
  const beta = fitLogitRidge(train.map(toX), train.map((r) => r.y), lambda);
  return {
    beta,
    catLogOdds,
    predict: (r: FeatureRow) => {
      const row = toX(r);
      let z = 0;
      for (let i = 0; i < beta.length; i++) z += row[i]! * beta[i]!;
      return sigmoid(z);
    },
  };
}

/**
 * Fit peer-implied token odds P(token) on all non-wrapper protocols (live=1, pre-token=0).
 * Terms are kept ONLY if they improve BOTH Blind 5-Fold CV Brier AND Walk-Forward Brier.
 */
export function fitDualValidatedOddsModel(snapshot: Snapshot): OddsModelSpec {
  const priorK = 8;
  const lambda = 2.0;
  const universe: FeatureRow[] = snapshot.protocols
    .filter(isCleanOddsPeer)
    .map((p) => {
      const age = computeAgeDays(snapshot.as_of, p.listed_at);
      return {
        slug: p.slug,
        category: p.category ?? 'Other',
        listed_at: p.listed_at,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd ?? 0,
        y: isPreTokenRecord(p) ? 0 : 1,
        logTvl: Math.log(p.tvl_usd) - Math.log(TVL_ANCHOR),
        logMcap: 0,
        logChains: Math.log2(Math.max(1, p.chains.length)),
        logAge: Math.log1p((age ?? 365) / 365),
        growth: clamp((p.change_7d ?? 0) / 100, -0.5, 0.5),
        age,
        change_7d: p.change_7d,
      };
    });

  const bySlug = universe.slice().sort((a, b) => cmpStr(a.slug, b.slug));
  const dated = universe
    .filter((p) => p.listed_at !== null)
    .sort((a, b) => cmpStr(a.listed_at!, b.listed_at!) || cmpStr(a.slug, b.slug));
  const wfCut = Math.floor(dated.length * 0.65);
  const wfTrain = dated.slice(0, wfCut);
  const wfTest = dated.slice(wfCut);

  const evaluate = (terms: string[]) => {
    const yc: number[] = [];
    const pc: number[] = [];
    for (let f = 0; f < 5; f++) {
      const tr = bySlug.filter((_, i) => i % 5 !== f);
      const te = bySlug.filter((_, i) => i % 5 === f);
      const { predict } = buildOddsFitter(tr, terms, priorK, lambda);
      for (const p of te) {
        yc.push(p.y);
        pc.push(predict(p));
      }
    }
    const { predict: predWf } = buildOddsFitter(wfTrain, terms, priorK, lambda);
    const yw = wfTest.map((p) => p.y);
    const pw = wfTest.map(predWf);
    return {
      cvBrier: brierScore(yc, pc),
      cvAuc: rocAuc(yc, pc),
      wfBrier: brierScore(yw, pw),
      wfAuc: rocAuc(yw, pw),
    };
  };

  const baseEval = evaluate([]);
  const keptTerms: string[] = [];
  let cur = baseEval;
  const ablation: TermGateRecord[] = [];
  const candidates: Array<{ term: string; label: string }> = [
    { term: 'category', label: 'Sector Token Rate (EB)' },
    { term: 'age', label: 'Pre-Token Age log(1+yr)' },
    { term: 'tvl', label: 'Protocol Scale log(TVL)' },
    { term: 'chains', label: 'Chain Footprint log2(N)' },
    { term: 'growth', label: '7d TVL Flow (clamped)' },
  ];

  for (const cand of candidates) {
    const trial = evaluate([...keptTerms, cand.term]);
    const passCv = trial.cvBrier < cur.cvBrier - 0.0005;
    const passWf = trial.wfBrier < cur.wfBrier - 0.0005;
    const kept = passCv && passWf;
    ablation.push({
      term: cand.term,
      label: cand.label,
      kept,
      cv_before: round4(cur.cvBrier),
      cv_after: round4(trial.cvBrier),
      wf_before: round4(cur.wfBrier),
      wf_after: round4(trial.wfBrier),
      coef: 0,
    });
    if (kept) {
      keptTerms.push(cand.term);
      cur = trial;
    }
  }

  const finalFit = buildOddsFitter(universe, keptTerms, priorK, lambda);
  const coefMap: Record<string, number> = { category: 0, age: 0, tvl: 0, chains: 0, growth: 0 };
  for (let i = 0; i < keptTerms.length; i++) {
    coefMap[keptTerms[i]!] = round4(finalFit.beta[i + 1]!);
  }
  for (const rec of ablation) {
    rec.coef = rec.kept ? (coefMap[rec.term] ?? 0) : 0;
  }

  const catRates: Record<string, { live: number; total: number }> = {};
  const catLogOddsRounded: Record<string, number> = {};
  for (const r of universe) {
    const entry = catRates[r.category];
    if (entry !== undefined) {
      entry.total++;
      entry.live += r.y;
    } else {
      catRates[r.category] = { live: r.y, total: 1 };
    }
  }
  for (const cat of Object.keys(finalFit.catLogOdds).sort(cmpStr)) {
    catLogOddsRounded[cat] = round4(finalFit.catLogOdds[cat]!);
  }

  const liveCount = universe.filter((r) => r.y === 1).length;
  return {
    universe_count: universe.length,
    live_count: liveCount,
    pre_count: universe.length - liveCount,
    base_rate: round4(liveCount / Math.max(1, universe.length)),
    cat_prior_k: priorK,
    ridge_lambda: lambda,
    intercept: round4(finalFit.beta[0]!),
    beta_cat: coefMap.category!,
    beta_age: coefMap.age!,
    beta_tvl: coefMap.tvl!,
    beta_chains: coefMap.chains!,
    beta_growth: coefMap.growth!,
    kept_terms: keptTerms,
    base_cv_brier: round4(baseEval.cvBrier),
    base_wf_brier: round4(baseEval.wfBrier),
    base_cv_auc: round4(baseEval.cvAuc),
    base_wf_auc: round4(baseEval.wfAuc),
    final_cv_brier: round4(cur.cvBrier),
    final_wf_brier: round4(cur.wfBrier),
    final_cv_auc: round4(cur.cvAuc),
    final_wf_auc: round4(cur.wfAuc),
    cat_log_odds: catLogOddsRounded,
    cat_rates: catRates,
    ablation,
  };
}

/**
 * Evaluate a single protocol's Conditional If-Token FDV, Peer Token Odds P(token),
 * and Odds-Adjusted Implied Value. Exact arithmetic is mirrored in dashboard/app.js.
 */
export function evaluateProtocolValue(
  protocol: Pick<SnapshotProtocol, 'tvl_usd' | 'category' | 'change_7d' | 'chains'>,
  ageDays: number | null,
  valModel: ValueModelSpec,
  oddsModel: OddsModelSpec,
): {
  cond_fdv_usd: number;
  cond_p25_usd: number;
  cond_p75_usd: number;
  token_odds: number;
  implied_value_usd: number;
  odds_p25_usd: number;
  odds_p75_usd: number;
} {
  const cat = protocol.category ?? 'Other';
  const logTvl = Math.log(Math.max(1, protocol.tvl_usd)) - Math.log(valModel.tvl_anchor_usd);
  const logChains = Math.log2(Math.max(1, protocol.chains.length));
  const logAge = Math.log1p((ageDays ?? 365) / 365);
  const growth = clamp((protocol.change_7d ?? 0) / 100, -0.5, 0.5);

  const logFdv =
    valModel.intercept +
    valModel.beta_tvl * logTvl +
    valModel.beta_chains * logChains +
    valModel.beta_growth * growth +
    valModel.beta_age * logAge;
  const condFdv = clamp(Math.round(Math.exp(logFdv)), 1, MAX_IMPLIED_USD);
  const condP25 = Math.max(1, Math.round(condFdv * valModel.p25_factor));
  const condP75 = clamp(Math.max(condFdv, Math.round(condFdv * valModel.p75_factor)), 1, MAX_IMPLIED_USD);

  const catShift = oddsModel.cat_log_odds[cat] ?? 0;
  const oddsZ =
    oddsModel.intercept +
    oddsModel.beta_cat * catShift +
    oddsModel.beta_age * logAge +
    oddsModel.beta_tvl * logTvl +
    oddsModel.beta_chains * logChains +
    oddsModel.beta_growth * growth;
  const tokenOdds = round4(sigmoid(oddsZ));

  const implied = clamp(Math.round(condFdv * tokenOdds), 1, MAX_IMPLIED_USD);
  const oddsP25 = Math.max(1, Math.round(condP25 * tokenOdds));
  const oddsP75 = clamp(Math.max(implied, Math.round(condP75 * tokenOdds)), 1, MAX_IMPLIED_USD);

  return {
    cond_fdv_usd: condFdv,
    cond_p25_usd: condP25,
    cond_p75_usd: condP75,
    token_odds: tokenOdds,
    implied_value_usd: implied,
    odds_p25_usd: oddsP25,
    odds_p75_usd: oddsP75,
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

function recommendedHoldDays(ageDays: number | null): number {
  if (ageDays === null) return 60;
  if (ageDays < 180) return 75;
  if (ageDays < 365) return 60;
  return 45;
}

function categorySlippageRate(category: string | null): number {
  const c = (category ?? '').toLowerCase();
  if (/dex|derivative|perpetual|prediction|option/.test(c)) return 0.0025;
  if (/lending|cdp|basis|stablecoin|leveraged/.test(c)) return 0.0014;
  return 0.0008;
}

function categoryNetDragApr(category: string | null): number {
  const c = (category ?? '').toLowerCase();
  // Yield-bearing vaults/lending/RWA/CDP offset most opportunity cost; non-yielding tracks carry higher lockup drag.
  return /curator|allocator|rwa|yield|lending|basis|cdp/.test(c) ? 0.008 : 0.018;
}

/**
 * Compute costed net waterfall, breakeven capital, and GO/WATCH/WAIT/SKIP verdict from snapshot & controls.
 * Exact arithmetic is mirrored live in dashboard/app.js as sliders move.
 */
export function evaluateFarmEconomics(
  protocol: Pick<SnapshotProtocol, 'tvl_usd' | 'category' | 'change_7d' | 'chains'>,
  ageDays: number | null,
  impliedValueUsd: number,
  controls: FarmDefaults = FARM_DEFAULTS,
): FarmEconomics {
  const { primary, secondary, txUsd, gasAsset } = selectFarmingChains(protocol.chains);
  const holdDays = recommendedHoldDays(ageDays);
  const weeks = Math.max(4, Math.round(holdDays / 7));
  const touchpoints = Math.min(weeks, 8);
  const activeHours = round2((18 + touchpoints * 7 + 12) / 60);

  const slipRate = categorySlippageRate(protocol.category);
  const dragApr = categoryNetDragApr(protocol.category);
  const gasCost = round2(txUsd * (6 + touchpoints * 1.2) + (secondary !== null ? 2.5 : 0));
  const slipCost = round2(controls.capital_usd * slipRate);
  const lockupCost = round2(controls.capital_usd * dragApr * (holdDays / 365));
  const totalCost = round2(gasCost + slipCost + lockupCost);

  const poolFrac = (controls.pool_pct / 100) * (1 - controls.risk_haircut_pct / 100);
  const eligibleTvl = Math.max(1, protocol.tvl_usd * controls.active_tvl_share);
  const grossRate = (impliedValueUsd * poolFrac) / eligibleTvl;
  const varRate = slipRate + dragApr * (holdDays / 365);
  const marginRate = grossRate - varRate;
  const breakevenCap = marginRate > 0 ? Math.max(50, Math.ceil(gasCost / marginRate / 50) * 50) : null;

  const grossAirdrop = round2(controls.capital_usd * grossRate);
  const netProfit = round2(grossAirdrop - totalCost);
  const netPerHr = round2(netProfit / Math.max(0.25, activeHours));

  let verdict: FarmVerdict;
  let reason: string;
  if (netProfit <= 0) {
    verdict = 'SKIP';
    reason = breakevenCap !== null
      ? `Negative EV ($${netProfit.toFixed(0)} net); needs >=$${breakevenCap.toLocaleString('en-US')} to clear fixed gas`
      : `Diluted TVL/low token odds: variable slippage+drag exceeds gross airdrop rate`;
  } else if (protocol.change_7d !== null && protocol.change_7d <= controls.outflow_wait_pct) {
    verdict = 'WAIT';
    reason = `7d TVL outflow (${protocol.change_7d.toFixed(1)}% <= ${controls.outflow_wait_pct}%): wait for stabilization`;
  } else if (ageDays !== null && ageDays < controls.min_age_wait_days) {
    verdict = 'WAIT';
    reason = `New deployment (${ageDays}d < ${controls.min_age_wait_days}d): wait for audit maturity`;
  } else if (netPerHr >= controls.hurdle_per_hr) {
    verdict = 'GO';
    reason = `Clears $${controls.hurdle_per_hr}/hr hurdle at $${netPerHr.toFixed(0)}/hr ($${netProfit.toFixed(0)} net over ${holdDays}d)`;
  } else {
    verdict = 'WATCH';
    reason = `Positive EV (+$${netProfit.toFixed(0)}) but $${netPerHr.toFixed(0)}/hr trails $${controls.hurdle_per_hr}/hr hurdle`;
  }

  return {
    primary_chain: primary,
    secondary_chain: secondary,
    tx_usd: txUsd,
    gas_asset: gasAsset,
    capital_usd: controls.capital_usd,
    hold_days: holdDays,
    active_hours: activeHours,
    gross_airdrop_usd: grossAirdrop,
    gas_cost_usd: gasCost,
    slippage_cost_usd: slipCost,
    lockup_cost_usd: lockupCost,
    total_cost_usd: totalCost,
    net_profit_usd: netProfit,
    net_per_hr_usd: netPerHr,
    breakeven_cap_usd: breakevenCap,
    verdict,
    verdict_reason: reason,
  };
}

function coreCategoryStep(p: SnapshotProtocol, econ: FarmEconomics): FarmStepDetail {
  const cat = (p.category ?? '').toLowerCase();
  const cap = econ.capital_usd;
  const chain = econ.primary_chain;
  const setupGas = round2(Math.max(0.1, econ.tx_usd * 2.5));
  const gStr = setupGas < 1 ? `$${setupGas.toFixed(2)}` : `$${setupGas.toFixed(1)}`;
  const slipStr = `$${econ.slippage_cost_usd.toFixed(2)}`;

  if (cat.includes('curator')) {
    return {
      title: 'Deposit into flagship curated vault',
      action: `Deposit $${cap.toLocaleString('en-US')} USDC/WETH into ${p.name}'s deepest curated vault on ${chain} and keep ERC-4626 vault shares in-wallet for uninterrupted points/TVL accrual.`,
      cost: `~${gStr} gas + ${slipStr} spread`,
      time: '12 min setup',
    };
  }
  if (cat.includes('allocator')) {
    return {
      title: 'Mint capital-allocator receipt token',
      action: `Deposit $${cap.toLocaleString('en-US')} into ${p.name}'s flagship allocator vault on ${chain}, retain the receipt token unwrapped in self-custody, and confirm epoch tracking.`,
      cost: `~${gStr} mint gas + ${slipStr} spread`,
      time: '12 min setup',
    };
  }
  if (cat.includes('lending') || cat.includes('uncollateralized')) {
    const borrow = Math.round(cap * 0.35);
    return {
      title: 'Supply collateral and open conservative borrow',
      action: `Supply $${cap.toLocaleString('en-US')} USDC/ETH to ${p.name} on ${chain} and borrow ~$${borrow.toLocaleString('en-US')} (35% LTV, health factor >2.2) so both supply and borrow tracks accrue.`,
      cost: `~${gStr} gas + ${slipStr} borrow spread`,
      time: '15 min setup',
    };
  }
  if (cat.includes('cdp') || cat.includes('stablecoin')) {
    const mint = Math.round(cap * 0.42);
    return {
      title: 'Open conservative CDP and stake minted stablecoin',
      action: `Lock $${cap.toLocaleString('en-US')} collateral in ${p.name} on ${chain} at >=225% ratio, mint ~$${mint.toLocaleString('en-US')} stable asset, and deposit into the native stability pool.`,
      cost: `~${gStr} vault gas + ${slipStr} mint fee`,
      time: '16 min setup',
    };
  }
  if (cat.includes('basis')) {
    return {
      title: 'Mint and stake basis-yield tranche',
      action: `Mint or swap into $${cap.toLocaleString('en-US')} of ${p.name}'s basis-yield dollar asset on ${chain} and stake in the yield tranche while logging the unstaking cooldown.`,
      cost: `~${gStr} stake gas + ${slipStr} spread`,
      time: '12 min setup',
    };
  }
  if (cat.includes('dex')) {
    return {
      title: 'Execute organic swaps and seed tight-range LP',
      action: `Route 3 organic swaps ($${Math.round(cap * 0.35).toLocaleString('en-US')} each) on ${p.name} (${chain}), then supply $${cap.toLocaleString('en-US')} into its deepest stable or major LP pool.`,
      cost: `~${gStr} gas + ${slipStr} swap/LP fees`,
      time: '15 min setup',
    };
  }
  if (cat.includes('derivative') || cat.includes('perpetual') || cat.includes('interest rate')) {
    return {
      title: 'Post margin and build delta-neutral volume',
      action: `Deposit $${cap.toLocaleString('en-US')} USDC margin on ${p.name} (${chain}) and run a <=2x hedged position to accrue maker volume and open-interest hours with minimal directional risk.`,
      cost: `~${gStr} gas + ${slipStr} trading fees`,
      time: '18 min setup',
    };
  }
  if (cat.includes('rwa')) {
    return {
      title: 'Mint yield-bearing RWA receipt token',
      action: `Complete ${p.name} onboarding if required, mint or swap into $${cap.toLocaleString('en-US')} of its RWA token on ${chain}, and hold directly in self-custody.`,
      cost: `~${gStr} gas + ${slipStr} mint spread`,
      time: '18 min setup',
    };
  }
  if (cat.includes('restak') || cat.includes('collateral') || cat.includes('staking')) {
    return {
      title: 'Delegate collateral into active security vault',
      action: `Stake $${cap.toLocaleString('en-US')} eligible collateral in ${p.name} on ${chain}, delegate to an active operator, and hold the receipt token intact through epoch close.`,
      cost: `~${gStr} delegation gas + ${slipStr} spread`,
      time: '15 min setup',
    };
  }
  if (cat.includes('payment')) {
    return {
      title: 'Fund active payment channel and recurring transfers',
      action: `Allocate $${cap.toLocaleString('en-US')} to ${p.name} (${chain}) and settle two recurring peer-to-peer payment transfers across separate weeks for genuine usage history.`,
      cost: `~${gStr} routing fees + ${slipStr} spread`,
      time: '15 min setup',
    };
  }
  if (cat.includes('insurance') || cat.includes('prediction')) {
    return {
      title: 'Underwrite cover or place hedged market liquidity',
      action: `Commit $${cap.toLocaleString('en-US')} on ${p.name} (${chain}) into balanced liquidity or active cover positions across two separate epochs.`,
      cost: `~${gStr} gas + ${slipStr} spread`,
      time: '15 min setup',
    };
  }
  return {
    title: 'Open primary on-chain protocol position',
    action: `Deposit $${cap.toLocaleString('en-US')} USDC into ${p.name}'s highest-TVL contract on ${chain}, hold the receipt token in your farming wallet, and record your entry block.`,
    cost: `~${gStr} deposit gas + ${slipStr} spread`,
    time: '14 min setup',
  };
}

/**
 * Build a concrete, protocol-tailored 8-step costed farm playbook covering wallet isolation,
 * dilution/audit screening, category entry, cross-chain/anti-Sybil hygiene, cadence, hold budget,
 * quantitative exit stops, and net-per-hour audit.
 */
export function buildFarmPlan(p: SnapshotProtocol, ageDays: number | null, econ: FarmEconomics): FarmStepDetail[] {
  const capStr = `$${econ.capital_usd.toLocaleString('en-US')}`;
  const fundGas = round2(Math.max(0.25, econ.tx_usd * 2));
  const wkGas = round2(Math.max(0.08, econ.tx_usd * 1.2));
  const claimGas = round2(Math.max(0.15, econ.tx_usd * 2));
  const touchpoints = Math.min(Math.max(4, Math.round(econ.hold_days / 7)), 8);
  const shareBps = round2((econ.capital_usd / Math.max(1, p.tvl_usd)) * 10000);
  const beStr = econ.breakeven_cap_usd !== null ? `$${econ.breakeven_cap_usd.toLocaleString('en-US')} breakeven` : 'diluted below cost';

  const step1: FarmStepDetail = {
    title: `Provision isolated wallet on ${econ.primary_chain}`,
    action:
      `Create a dedicated wallet separate from main custody and fund ${capStr} USDC plus ${econ.gas_asset} gas on ${econ.primary_chain}` +
      (econ.secondary_chain !== null
        ? ` (lowest-fee route among ${p.chains.length} chains; earmark 25% for ${econ.secondary_chain}).`
        : ` (protocol's sole active chain).`),
    cost: `~$${fundGas.toFixed(2)} transfer buffer`,
    time: '6 min',
  };

  const fl = p.change_7d;
  const ageNote =
    ageDays !== null && ageDays < 90
      ? `Young protocol (${ageDays}d): inspect audit/multisig before committing full size.`
      : ageDays === null
        ? 'Listing date unlisted: verify on-chain contract age prior to deposit.'
        : `Mature pre-token track record (${ageDays}d live).`;
  const step2: FarmStepDetail = {
    title: `Verify TVL dilution & audit screen (${beStr})`,
    action: `At ${capStr} your deposit represents ${shareBps < 0.01 ? '<0.01' : shareBps.toFixed(2)} bps of $${Math.round(p.tvl_usd / 1e6)}M TVL (7d flow ${fl === null ? 'n/a' : `${fl >= 0 ? '+' : ''}${fl.toFixed(1)}%`}). ${ageNote}`,
    cost: '$0 verification',
    time: '5 min',
  };

  const step3 = coreCategoryStep(p, econ);

  const step4: FarmStepDetail =
    econ.secondary_chain !== null
      ? {
          title: `Anti-Sybil secondary route on ${econ.secondary_chain}`,
          action: `Bridge or allocate $${Math.round(econ.capital_usd * 0.25).toLocaleString('en-US')} into a secondary ${p.name} pool on ${econ.secondary_chain} across a different day/gas block to qualify for multi-chain tiers.`,
          cost: `~$${round2(2.5 + wkGas * 2).toFixed(2)} bridge & gas`,
          time: '10 min',
        }
      : {
          title: 'Anti-Sybil multi-tx spacing on primary chain',
          action: `Split initial deposit into 2 staggered entries 48h apart on ${econ.primary_chain} and retain native gas history so the wallet clears single-tx Sybil filters.`,
          cost: `~$${round2(wkGas * 2).toFixed(2)} extra tx gas`,
          time: '8 min',
        };

  const step5: FarmStepDetail =
    fl !== null && fl <= -10
      ? {
          title: 'Pause scaling & track outflow recovery',
          action: `7d TVL dropped ${fl.toFixed(1)}%: pause fresh capital until 7d flow recovers above -5%, keeping only 1 lightweight bi-weekly verification touchpoint (${touchpoints} checks).`,
          cost: `~$${round2(wkGas * touchpoints).toFixed(2)} light cadence gas`,
          time: `${touchpoints * 5} min total`,
        }
      : {
          title: `Run ${touchpoints} organic epoch touchpoints`,
          action: `Complete 1 qualifying action on ${p.name} (${econ.primary_chain}) every 7-10 days (harvest, small top-up, rebalance, or governance vote) to maintain continuous epoch activity.`,
          cost: `~$${round2(wkGas * touchpoints).toFixed(2)} cadence gas`,
          time: `${touchpoints * 5} min total`,
        };

  const step6: FarmStepDetail = {
    title: `Hold across ${econ.hold_days}-day snapshot window`,
    action: `Keep principal deployed intact across ${econ.hold_days} days (2+ monthly epochs) without full withdrawal resets so time-weighted point multipliers remain unbroken.`,
    cost: `$${econ.lockup_cost_usd.toFixed(2)} net capital drag`,
    time: `${econ.hold_days}d hold`,
  };

  const step7: FarmStepDetail = {
    title: 'Enforce quantitative exit & stop-loss triggers',
    action: `Unwind early if 7d TVL drops >15%, stable/receipt peg slips >1.5%, or utilization exceeds 92%; always repay any active borrow/CDP debt before withdrawing collateral.`,
    cost: `~$${claimGas.toFixed(2)} unwind gas`,
    time: '10 min at exit',
  };

  const netSign = econ.net_profit_usd >= 0 ? '+' : '';
  const step8: FarmStepDetail = {
    title: `Verify claim & audit verdict: ${econ.verdict} (${netSign}$${econ.net_per_hr_usd.toFixed(0)}/hr)`,
    action: `Claim only via ${p.name}'s verified domain. Waterfall at ${capStr}: $${econ.gross_airdrop_usd.toFixed(2)} gross − $${econ.gas_cost_usd.toFixed(2)} gas − $${econ.slippage_cost_usd.toFixed(2)} slip − $${econ.lockup_cost_usd.toFixed(2)} drag = ${netSign}$${econ.net_profit_usd.toFixed(2)} net (${beStr}). ${econ.verdict_reason}.`,
    cost: `$${econ.total_cost_usd.toFixed(2)} all-in cost`,
    time: `${econ.active_hours.toFixed(2)}h active`,
  };

  return [step1, step2, step3, step4, step5, step6, step7, step8];
}

export function formatFarmStepForBoard(step: FarmStepDetail): string {
  let line = `${step.title}: ${step.action} Cost: ${step.cost}. Time: ${step.time}.`;
  if (line.length > 600) line = `${line.slice(0, 596)}...`;
  if (line.length < 20) line = `${line} Confirm official domain before claiming.`;
  return line;
}

export function buildRadarOutput(snapshot: Snapshot): { board: BoardRow[]; dataset: RadarDataset } {
  const valueModel = fitDualValidatedValueModel(snapshot);
  const oddsModel = fitDualValidatedOddsModel(snapshot);

  const watchlistSet = new Set<string>(snapshot.watchlist);
  const watchlistRows: SnapshotProtocol[] = [];
  const earlyRows: SnapshotProtocol[] = [];
  const liveAll: SnapshotProtocol[] = [];
  const excludedRecords: ExcludedRecord[] = [];

  for (const p of snapshot.protocols) {
    if (!isPreTokenRecord(p)) {
      liveAll.push(p);
      continue;
    }
    if (watchlistSet.has(p.slug)) {
      watchlistRows.push(p);
      continue;
    }
    const excl = classifyExclusion(p, snapshot.floor_usd);
    if (excl !== null) {
      excludedRecords.push({
        slug: p.slug,
        name: p.name,
        category: p.category ?? 'Other',
        tvl_usd: p.tvl_usd,
        reason: excl.reason,
        bucket: excl.bucket,
      });
    } else {
      earlyRows.push(p);
    }
  }

  // Safeguard if a different snapshot ever had fewer than 100 clean pre-token rows.
  if (watchlistRows.length + earlyRows.length < MIN_BOARD_ROWS) {
    const promoted = excludedRecords
      .filter((e) => e.bucket !== 'CEX')
      .sort((a, b) => b.tvl_usd - a.tvl_usd || cmpStr(a.slug, b.slug));
    const bySlugMap = new Map(snapshot.protocols.map((p) => [p.slug, p]));
    const promotedSet = new Set<string>();
    for (const rec of promoted) {
      if (watchlistRows.length + earlyRows.length >= MIN_BOARD_ROWS) break;
      const proto = bySlugMap.get(rec.slug);
      if (proto !== undefined) {
        earlyRows.push(proto);
        promotedSet.add(rec.slug);
      }
    }
    for (let i = excludedRecords.length - 1; i >= 0; i--) {
      if (promotedSet.has(excludedRecords[i]!.slug)) excludedRecords.splice(i, 1);
    }
  }

  const rankedCandidates: Array<{
    protocol: SnapshotProtocol;
    tier: 'watchlist' | 'early';
    age: number | null;
    val: ReturnType<typeof evaluateProtocolValue>;
    econ: FarmEconomics;
    steps: FarmStepDetail[];
  }> = [
    ...watchlistRows.map((protocol) => ({ protocol, tier: 'watchlist' as const })),
    ...earlyRows.map((protocol) => ({ protocol, tier: 'early' as const })),
  ].map(({ protocol, tier }) => {
    const age = computeAgeDays(snapshot.as_of, protocol.listed_at);
    const val = evaluateProtocolValue(protocol, age, valueModel, oddsModel);
    const econ = evaluateFarmEconomics(protocol, age, val.implied_value_usd, FARM_DEFAULTS);
    const steps = buildFarmPlan(protocol, age, econ);
    return { protocol, tier, age, val, econ, steps };
  });

  rankedCandidates.sort(
    (a, b) => b.val.implied_value_usd - a.val.implied_value_usd || cmpStr(a.protocol.slug, b.protocol.slug),
  );

  const board: BoardRow[] = rankedCandidates.map((entry, idx) => ({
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
    cond_fdv_usd: entry.val.cond_fdv_usd,
    cond_p25_usd: entry.val.cond_p25_usd,
    cond_p75_usd: entry.val.cond_p75_usd,
    token_odds: entry.val.token_odds,
    implied_value_usd: entry.val.implied_value_usd,
    odds_p25_usd: entry.val.odds_p25_usd,
    odds_p75_usd: entry.val.odds_p75_usd,
    verdict: entry.econ.verdict,
    net_profit_usd: entry.econ.net_profit_usd,
    net_per_hr_usd: entry.econ.net_per_hr_usd,
    breakeven_cap_usd: entry.econ.breakeven_cap_usd,
    farm_steps: entry.steps.map(formatFarmStepForBoard),
  }));

  const dashboardRows: DashboardRow[] = rankedCandidates.map((entry, idx) => ({
    rank: idx + 1,
    slug: entry.protocol.slug,
    name: entry.protocol.name,
    tier: entry.tier,
    category: entry.protocol.category ?? 'Other',
    chains: entry.protocol.chains,
    tvl_usd: entry.protocol.tvl_usd,
    change_7d: entry.protocol.change_7d,
    listed_at: entry.protocol.listed_at,
    age_days: entry.age,
    cond_fdv_usd: entry.val.cond_fdv_usd,
    cond_p25_usd: entry.val.cond_p25_usd,
    cond_p75_usd: entry.val.cond_p75_usd,
    token_odds: entry.val.token_odds,
    implied_value_usd: entry.val.implied_value_usd,
    odds_p25_usd: entry.val.odds_p25_usd,
    odds_p75_usd: entry.val.odds_p75_usd,
    farm_chain: entry.econ.primary_chain,
    farm_hold: entry.econ.hold_days,
    farm_hours: entry.econ.active_hours,
    farm_gross: entry.econ.gross_airdrop_usd,
    farm_cost: entry.econ.total_cost_usd,
    farm_net: entry.econ.net_profit_usd,
    farm_hr: entry.econ.net_per_hr_usd,
    breakeven_cap_usd: entry.econ.breakeven_cap_usd,
    verdict: entry.econ.verdict,
    verdict_reason: entry.econ.verdict_reason,
  }));

  const livePriced = snapshot.protocols
    .filter(isPricedLivePeer)
    .sort((a, b) => (b.mcap_usd as number) - (a.mcap_usd as number) || cmpStr(a.slug, b.slug));

  const livePeers: LivePeerPoint[] = livePriced.map((p) => ({
    slug: p.slug,
    name: p.name,
    symbol: p.symbol,
    category: p.category ?? 'Other',
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    mcap_usd: p.mcap_usd as number,
    mcap_tvl_ratio: round4((p.mcap_usd as number) / p.tvl_usd),
    change_7d: p.change_7d,
    listed_at: p.listed_at,
  }));

  const bucketMap = new Map<string, { count: number; tvl_usd: number }>();
  for (const e of excludedRecords) {
    const cur = bucketMap.get(e.bucket);
    if (cur !== undefined) {
      cur.count++;
      cur.tvl_usd += e.tvl_usd;
    } else {
      bucketMap.set(e.bucket, { count: 1, tvl_usd: e.tvl_usd });
    }
  }
  const excludedBuckets = [...bucketMap.entries()]
    .map(([bucket, v]) => ({ bucket, count: v.count, tvl_usd: v.tvl_usd }))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || cmpStr(a.bucket, b.bucket));

  const excludedTop = excludedRecords
    .slice()
    .sort((a, b) => b.tvl_usd - a.tvl_usd || cmpStr(a.slug, b.slug))
    .slice(0, 60);

  const zeroLeak = board.every((r) => {
    const hasLive = r.mcap_usd !== null || r.gecko_id !== null || r.symbol !== null;
    if (hasLive) return false;
    if (r.category !== null && EXCLUDED_CATS.has(r.category)) return false;
    return true;
  });

  const sumCheck = watchlistRows.length + earlyRows.length + liveAll.length + excludedRecords.length;
  const verdictCounts: Record<FarmVerdict, number> = { GO: 0, WATCH: 0, WAIT: 0, SKIP: 0 };
  for (const r of board) verdictCounts[r.verdict]++;

  const boardTvl = board.reduce((s, r) => s + r.tvl_usd, 0);
  const boardCond = board.reduce((s, r) => s + r.cond_fdv_usd, 0);
  const boardImplied = board.reduce((s, r) => s + r.implied_value_usd, 0);
  const wlImplied = board.filter((r) => r.tier === 'watchlist').reduce((s, r) => s + r.implied_value_usd, 0);

  const dataset: RadarDataset = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    value_model: valueModel,
    odds_model: oddsModel,
    farm_defaults: FARM_DEFAULTS,
    ledger: {
      snapshot_total: snapshot.protocols.length,
      watchlist_total: snapshot.watchlist.length,
      watchlist_covered: watchlistRows.length,
      early_total: earlyRows.length,
      board_total: board.length,
      live_total: liveAll.length,
      live_priced_total: livePriced.length,
      live_unpriced_total: liveAll.length - livePriced.length,
      excluded_total: excludedRecords.length,
      excluded_above_floor: excludedRecords.filter((e) => e.tvl_usd >= snapshot.floor_usd).length,
      sum_check_total: sumCheck,
      zero_leak_verified: zeroLeak,
      excluded_buckets: excludedBuckets,
    },
    aggregates: {
      board_tvl_usd: boardTvl,
      board_cond_fdv_usd: boardCond,
      board_implied_usd: boardImplied,
      watchlist_implied_usd: wlImplied,
      early_implied_usd: boardImplied - wlImplied,
      verdict_counts: verdictCounts,
    },
    rows: dashboardRows,
    live_peers: livePeers,
    excluded_top: excludedTop,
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
