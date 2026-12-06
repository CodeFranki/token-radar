// Token Radar model radar-2: peer-calibrated implied value.
//
// A protocol's implied token value is learned from the snapshot itself, not
// asserted: the 119 tokenized protocols (market cap > 0, not a CEX) give a
// market-cap / TVL ratio per category. The ratio distribution is extremely
// wide (5th pct 0.008, 95th pct 5.83), so every ratio is winsorized to the
// 5th/95th percentiles, each category's median is shrunk toward the global
// median with a prior of 5 protocols, and a log-linear regression of
// ln(market cap) on ln(TVL) is blended in as an independent cross-check.
// Growth and maturity multipliers are the starter's, kept small and stated.
// Three things are kept apart on purpose: implied value (what a token could
// be worth), launch score (a research estimate of how likely a launch is),
// and farm verdict (whether farming is worth the cost). The launch score
// never multiplies the implied value.
//
// Honest limits, measured on this snapshot and shown in the dashboard:
// leave-one-out median absolute error is about 93% and the log-linear
// regression explains only ~14% of the variance (R^2 ~ 0.14). Peer
// multiples rank protocols by what the market pays for similar TVL; they
// do not predict a launch price. Bear/base/bull come from the winsorized
// ratio distribution (25th/75th percentiles, clamped), not from optimism.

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

export const MODEL_VERSION = 'radar-2';
export const SHRINK_PRIOR = 5; // pseudo-protocols pulling a small category toward the global median
export const PEER_BLEND = 0.65; // weight on the peer-multiple estimate vs the regression
export const BEAR_FACTOR_MIN = 0.3;
export const BEAR_FACTOR_MAX = 0.8;
export const BULL_FACTOR_MIN = 1.2;
export const BULL_FACTOR_MAX = 2.5;

export type Confidence = 'High' | 'Medium' | 'Low';
export type Verdict = 'FARM' | 'THIN' | 'SKIP';

export interface CategoryPeer {
  category: string;
  n: number;
  median_ratio: number;
  shrunk_multiple: number;
  confidence: Confidence;
}

export interface PeerStats {
  peer_count: number;
  global_median_ratio: number;
  ratio_p25: number;
  ratio_p75: number;
  bear_factor: number;
  bull_factor: number;
  regression_alpha: number;
  regression_beta: number;
  regression_r2: number;
  loo_median_ape: number; // leave-one-out median absolute percentage error, 0..1
  loo_median_abs_log_error: number;
  loo_spearman: number;
  by_category: Map<string, CategoryPeer>;
}

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    peer_n: number;
    confidence: Confidence;
    regression_value_usd: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
    bear_value_usd: number;
    bull_value_usd: number;
    launch_score: number;
    verdict: Verdict;
  };
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  bear_value_usd: number;
  bull_value_usd: number;
  peer_multiple: number;
  peer_n: number;
  confidence: Confidence;
  regression_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  launch_score: number;
  verdict: Verdict;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface PeerPoint {
  category: string;
  tvl_usd: number;
  mcap_usd: number;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  protocols_audited: number;
  watchlist_size: number;
  board_size: number;
  live_size: number;
  peer_count: number;
  global_median_ratio: number;
  regression: { alpha: number; beta: number; r2: number };
  validation: { loo_median_ape: number; loo_median_abs_log_error: number; loo_spearman: number };
  peer_table: CategoryPeer[];
  rows: RadarRow[];
  live: LiveRow[];
  peers: PeerPoint[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function median(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Value at quantile q of a sorted array, linear interpolation. */
function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.min(lo + 1, sorted.length - 1);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (i - lo);
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** Categories the snapshot's own watchlist rule treats as a wrapped, staked or bridged product of a token that already trades. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a protocol is one the board may rank. This is the snapshot's own
 * watchlist rule applied to every row, not just the floor: pre-token, and
 * not a wrapped, staked or bridged product of a token that already trades
 * (WBTC is Bitcoin on Ethereum, not a protocol awaiting its own launch).
 * The watchlist is the authoritative output of this rule, so all 40 of its
 * slugs pass it; rows below the floor are judged by the same rule.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e))) return false;
  return true;
}

/** Spearman rank correlation between two equal-length arrays. */
function spearman(a: number[], b: number[]): number {
  const rank = (v: number[]): number[] => {
    const order = v.map((_, i) => i).sort((x, y) => v[x]! - v[y]! || x - y);
    const r = new Array<number>(v.length);
    for (let pos = 0; pos < order.length; pos++) r[order[pos]!] = pos;
    return r;
  };
  const ra = rank(a);
  const rb = rank(b);
  const n = a.length;
  const ma = ra.reduce((s, v) => s + v, 0) / n;
  const mb = rb.reduce((s, v) => s + v, 0) / n;
  let cov = 0;
  let va = 0;
  let vb = 0;
  for (let i = 0; i < n; i++) {
    cov += (ra[i]! - ma) * (rb[i]! - mb);
    va += (ra[i]! - ma) ** 2;
    vb += (rb[i]! - mb) ** 2;
  }
  return va === 0 || vb === 0 ? 0 : cov / Math.sqrt(va * vb);
}

/**
 * Fit the peer model on the snapshot's tokenized protocols (market cap > 0,
 * not a CEX). Returns winsorized ratios, shrunk category multiples, the
 * log-linear regression, and leave-one-out validation of the multiple model.
 */
export function peerStats(snapshot: Snapshot): PeerStats {
  const peers = snapshot.protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.gecko_id !== null && p.category !== 'CEX',
  );
  const ratios = peers.map((p) => p.mcap_usd! / p.tvl_usd).sort((a, b) => a - b);
  const p5 = quantile(ratios, 0.05);
  const p95 = quantile(ratios, 0.95);
  const wins = (r: number): number => clamp(r, p5, p95);
  const wratios = ratios.map(wins).sort((a, b) => a - b);
  const globalMedian = median(wratios);
  const p25 = quantile(wratios, 0.25);
  const p75 = quantile(wratios, 0.75);
  const bearFactor = clamp(p25 / globalMedian, BEAR_FACTOR_MIN, BEAR_FACTOR_MAX);
  const bullFactor = clamp(p75 / globalMedian, BULL_FACTOR_MIN, BULL_FACTOR_MAX);

  // Per-category winsorized ratios, in slug order for determinism.
  const byCat = new Map<string, number[]>();
  for (const p of [...peers].sort((a, b) => (a.slug < b.slug ? -1 : 1))) {
    const cat = p.category ?? 'Other';
    const list = byCat.get(cat) ?? [];
    list.push(wins(p.mcap_usd! / p.tvl_usd));
    byCat.set(cat, list);
  }
  const byCategory = new Map<string, CategoryPeer>();
  for (const [cat, list] of [...byCat.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const sorted = [...list].sort((a, b) => a - b);
    const med = median(sorted);
    const n = sorted.length;
    const shrunk = (n * med + SHRINK_PRIOR * globalMedian) / (n + SHRINK_PRIOR);
    const iqr = quantile(sorted, 0.75) - quantile(sorted, 0.25);
    const spread = med > 0 ? iqr / med : 99;
    const confidence: Confidence = n >= 8 && spread <= 1.0 ? 'High' : n < 3 || spread > 2.5 ? 'Low' : 'Medium';
    byCategory.set(cat, { category: cat, n, median_ratio: round4(med), shrunk_multiple: round4(shrunk), confidence });
  }

  // Log-linear regression: ln(mcap) = alpha + beta * ln(tvl).
  const xs = peers.map((p) => Math.log(p.tvl_usd));
  const ys = peers.map((p) => Math.log(p.mcap_usd!));
  const mx = xs.reduce((s, v) => s + v, 0) / xs.length;
  const my = ys.reduce((s, v) => s + v, 0) / ys.length;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
    syy += (ys[i]! - my) ** 2;
  }
  const beta = sxx === 0 ? 0 : sxy / sxx;
  const alpha = my - beta * mx;
  let ssRes = 0;
  for (let i = 0; i < xs.length; i++) ssRes += (ys[i]! - (alpha + beta * xs[i]!)) ** 2;
  const r2 = syy === 0 ? 0 : 1 - ssRes / syy;

  // Leave-one-out: predict each peer's market cap from the shrunk category
  // multiple fitted without it, then compare with the truth.
  const apes: number[] = [];
  const logErrs: number[] = [];
  const actual: number[] = [];
  const predicted: number[] = [];
  const peerList = [...peers].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  for (const p of peerList) {
    const cat = p.category ?? 'Other';
    // Remove exactly one occurrence of this protocol's own winsorized ratio.
    const own = wins(p.mcap_usd! / p.tvl_usd);
    const rest = [...(byCat.get(cat) ?? [])];
    const idx = rest.indexOf(own);
    if (idx >= 0) rest.splice(idx, 1);
    const med = rest.length > 0 ? median([...rest].sort((a, b) => a - b)) : globalMedian;
    const eff = (rest.length * med + SHRINK_PRIOR * globalMedian) / (rest.length + SHRINK_PRIOR);
    const pred = Math.max(1, p.tvl_usd * eff);
    apes.push(Math.abs(pred - p.mcap_usd!) / p.mcap_usd!);
    logErrs.push(Math.abs(Math.log(pred) - Math.log(p.mcap_usd!)));
    actual.push(p.mcap_usd!);
    predicted.push(pred);
  }
  return {
    peer_count: peers.length,
    global_median_ratio: round4(globalMedian),
    ratio_p25: round4(p25),
    ratio_p75: round4(p75),
    bear_factor: round4(bearFactor),
    bull_factor: round4(bullFactor),
    regression_alpha: round4(alpha),
    regression_beta: round4(beta),
    regression_r2: round4(r2),
    loo_median_ape: round4(median([...apes].sort((a, b) => a - b))),
    loo_median_abs_log_error: round4(median([...logErrs].sort((a, b) => a - b))),
    loo_spearman: round4(spearman(actual, predicted)),
    by_category: byCategory,
  };
}

export interface Scored {
  implied: number;
  bear: number;
  bull: number;
  peerMultiple: number;
  peerN: number;
  confidence: Confidence;
  regressionValue: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  age: number | null;
  launchScore: number;
  verdict: Verdict;
}

/** Score one pre-token protocol with the peer-calibrated model. */
export function scoreProtocol(p: SnapshotProtocol, asOf: string, stats: PeerStats): Scored {
  const age = ageDays(asOf, p.listed_at);
  const cat = p.category ?? 'Other';
  const peer = stats.by_category.get(cat);
  const peerMultiple = peer ? peer.shrunk_multiple : stats.global_median_ratio;
  const peerN = peer ? peer.n : 0;
  const confidence: Confidence = peer ? peer.confidence : 'Low';
  const peerValue = p.tvl_usd * peerMultiple;
  const regressionValue = Math.max(1, Math.exp(stats.regression_alpha + stats.regression_beta * Math.log(p.tvl_usd)));
  const base = PEER_BLEND * peerValue + (1 - PEER_BLEND) * regressionValue;
  const rawGrowth = finite(p.change_7d, 0);
  const growthPct = clamp(rawGrowth, -60, 120);
  const growthMult = 1 + (growthPct / 100) * 0.5;
  const ageForModel = age ?? 365;
  const maturityMult = 0.6 + (Math.min(Math.max(ageForModel, 0), 1095) / 1095) * 0.4;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult));
  const bear = Math.max(1, Math.round(implied * stats.bear_factor));
  const bull = Math.max(implied + 1, Math.round(implied * stats.bull_factor));
  // Launch score (0-100, research estimate, never multiplied into value):
  // older with no token + growing TVL + larger scale.
  const ageScore = (Math.min(ageForModel, 1095) / 1095) * 40;
  const growthScore = (clamp(growthPct, 0, 50) / 50) * 30;
  const sizeScore = clamp((Math.log10(Math.max(p.tvl_usd, 1)) - 6.7) / 2.3, 0, 1) * 30;
  const launchScore = Math.round(ageScore + growthScore + sizeScore);
  const verdict: Verdict = implied >= 50_000_000 && growthPct >= 0 ? 'FARM' : implied >= 10_000_000 ? 'THIN' : 'SKIP';
  return {
    implied,
    bear,
    bull,
    peerMultiple,
    peerN,
    confidence,
    regressionValue: Math.round(regressionValue),
    growthPct,
    growthMult: round4(growthMult),
    maturityMult: round4(maturityMult),
    age,
    launchScore,
    verdict,
  };
}

function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** Gas per transaction in USD, from the protocol's first chain. */
function gasPerTx(p: SnapshotProtocol): number {
  const chain = chainOf(p);
  if (chain === 'Ethereum') return 8;
  if (chain === 'Solana' || chain === 'Base' || chain === 'Arbitrum' || chain === 'Optimism' || chain === 'Polygon' || chain === 'BNB Chain') return 1;
  return 2;
}

function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time.
 * The verdict is a cost judgement, not a reward promise: no allocation or
 * airdrop is documented in the snapshot, so no expected payout is invented.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null, s: Scored): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasPerTx(p);
  const weeklyGas = gas * 1;
  const verdictText =
    s.verdict === 'FARM'
      ? `Verdict: FARM. Implied value is $${s.implied.toLocaleString('en-US')} with ${capital === 50 ? 'small' : 'moderate'} capital and about $${weeklyGas} of gas a week, so the position is cheap to keep.`
      : s.verdict === 'THIN'
        ? `Verdict: THIN. Implied value is $${s.implied.toLocaleString('en-US')}, but the position costs $${capital} plus gas, so only farm if you already use this protocol.`
        : `Verdict: SKIP. Implied value is $${s.implied.toLocaleString('en-US')}, too small to justify $${capital} of capital and weekly gas; watch it instead of farming it.`;
  return [
    { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
    { text: verdictText, cost: `$${capital} of capital if you farm`, time: 'read before you commit' },
    { text: actionFor(p, capital, chain), cost: `$${capital} of capital and about $${gas} of gas`, time: '15 minutes to set up' },
    { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: `about $${weeklyGas} of gas a week`, time: '10 minutes a week' },
    { text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`, cost: `the $${capital} stays in the position`, time: `${hold} days` },
    { text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`, cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
    { text: 'Write the wallet, the dates and every transaction in a farm log, then unwind in one transaction when the position no longer earns its keep.', cost: `about $${gas} of gas to exit`, time: '5 minutes' },
  ];
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** The full ranked board: every rankable pre-token protocol, watchlist first by rule, not by hand. */
export function buildBoard(snapshot: Snapshot, stats: PeerStats): BoardRow[] {
  const chosen = snapshot.protocols.filter(isRankable).sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const scored = chosen.map((p) => ({ p, s: scoreProtocol(p, snapshot.as_of, stats) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((x, i) => ({
    rank: i + 1,
    slug: x.p.slug,
    name: x.p.name,
    category: x.p.category,
    chains: x.p.chains,
    tvl_usd: x.p.tvl_usd,
    change_7d: x.p.change_7d,
    mcap_usd: x.p.mcap_usd,
    listed_at: x.p.listed_at,
    gecko_id: x.p.gecko_id,
    symbol: x.p.symbol,
    token_status: 'pre-token',
    age_days: x.s.age,
    implied_value_usd: x.s.implied,
    model: {
      peer_multiple: x.s.peerMultiple,
      peer_n: x.s.peerN,
      confidence: x.s.confidence,
      regression_value_usd: x.s.regressionValue,
      growth_pct: x.s.growthPct,
      growth_multiplier: x.s.growthMult,
      maturity_multiplier: x.s.maturityMult,
      age_days: x.s.age,
      bear_value_usd: x.s.bear,
      bull_value_usd: x.s.bull,
      launch_score: x.s.launchScore,
      verdict: x.s.verdict,
    },
    farm_steps: farmSteps(x.p, x.s.age, x.s).map(stepText),
  }));
}

export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    bear_value_usd: row.model.bear_value_usd,
    bull_value_usd: row.model.bull_value_usd,
    peer_multiple: row.model.peer_multiple,
    peer_n: row.model.peer_n,
    confidence: row.model.confidence,
    regression_value_usd: row.model.regression_value_usd,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    launch_score: row.model.launch_score,
    verdict: row.model.verdict,
  };
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData; stats: PeerStats } {
  const stats = peerStats(snapshot);
  const board = buildBoard(snapshot, stats);
  const live = liveRows(snapshot);
  const peerTable = [...stats.by_category.values()].sort((a, b) => b.n - a.n || (a.category < b.category ? -1 : 1));
  const peers: PeerPoint[] = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.gecko_id !== null && p.category !== 'CEX')
    .sort((a, b) => (a.slug < b.slug ? -1 : 1))
    .map((p) => ({ category: p.category ?? 'Other', tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd! }));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    protocols_audited: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    live_size: live.length,
    peer_count: stats.peer_count,
    global_median_ratio: stats.global_median_ratio,
    regression: { alpha: stats.regression_alpha, beta: stats.regression_beta, r2: stats.regression_r2 },
    validation: {
      loo_median_ape: stats.loo_median_ape,
      loo_median_abs_log_error: stats.loo_median_abs_log_error,
      loo_spearman: stats.loo_spearman,
    },
    peer_table: peerTable,
    rows: board.map(radarRow),
    live,
    peers,
  };
  return { board, radar, stats };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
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
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
