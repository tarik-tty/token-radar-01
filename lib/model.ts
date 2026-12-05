// Token Radar, radar-2: the snapshot reader, the launch-candidate rule, the value
// model, the farm plans and the board builder.
//
// The snapshot is sealed: 758 DefiLlama protocols at or above $5,000,000 of TVL,
// fetched 2026-11-14, with a 40-protocol watchlist the house's rule kept. Everything
// this module hands in is derived from those figures alone: which protocols are
// launch candidates, what a token would be worth if the record stayed as it is, and
// what a reader should do to farm each one. No protocol name is special-cased.

/** One protocol as the snapshot carries it: exactly ten fields. */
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

/** The sealed snapshot: its fetch date, its source line, its watchlist floor, its protocols and its watchlist. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's breakdown of one row: the growth it scored and the three multipliers it shows, rounded to four places. */
export interface ModelBreakdown {
  base_multiple: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  age_days: number | null;
}

/** One scored board row: the snapshot's own fields, the model's breakdown and the farm plan. */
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
  model: ModelBreakdown;
  farm_steps: string[];
}

/** One protocol of the live-token set the dashboard keeps apart from the ranking. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
}

/** The model's ten parameters, in the order the dashboard reads them. */
export interface ModelParams {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  breadth_step: number;
  breadth_cap: number;
}

/** What buildRadar hands dataScript: the dashboard's whole dataset. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelParams;
  model_version: string;
  watchlist_size: number;
  watchlist: string[];
  board_size: number;
  early_size: number;
  live_size: number;
  rows: BoardRow[];
  live: LiveRow[];
}

export const MODEL_VERSION = 'radar-2';

/** The radar-2 parameters: size, momentum, maturity and reach. */
export const MODEL: ModelParams = {
  base_multiple: 0.22,
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 150,
  maturity_floor: 0.55,
  maturity_range: 0.45,
  maturity_days: 1460,
  unknown_age_days: 365,
  breadth_step: 0.04,
  breadth_cap: 5,
};

/** Categories that mark a wrapped, staked or bridged product of a token that already trades. */
const WRAPPED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Exchange names: a protocol whose name starts with one is an exchange's own product. */
const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** A version marker at the end of a name: a space, then V2, v2, 2.0 or the like. */
const VERSION_TAIL = /\s(v\d+|V\d+|\d+\.\d+)$/;

/** A whole word that marks a wrapped or staked product. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

// ---------------------------------------------------------------- the snapshot

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(message: string): never {
  throw new Error(`token radar: snapshot: ${message}`);
}

/**
 * Read the sealed snapshot from its text. The shape is fixed: a fetch date, a
 * source line, a watchlist floor in whole dollars, the protocols sorted by slug
 * and the watchlist the house's rule kept. Anything else is not this snapshot.
 */
export function parseSnapshot(text: string): Snapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    fail('not JSON');
  }
  if (!isRecord(parsed)) fail('the top level is not an object');
  const { as_of, source, floor_usd, protocols, watchlist } = parsed;
  if (typeof as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(as_of)) fail('as_of is not a UTC date');
  if (typeof source !== 'string' || source.length === 0) fail('source is not a line');
  if (typeof floor_usd !== 'number' || !Number.isFinite(floor_usd)) fail('floor_usd is not a number');
  if (!Array.isArray(protocols)) fail('protocols is not an array');
  if (!Array.isArray(watchlist) || watchlist.some((slug) => typeof slug !== 'string')) fail('watchlist is not an array of slugs');
  for (const protocol of protocols) {
    if (!isRecord(protocol)) fail('a protocol is not an object');
    if (typeof protocol.slug !== 'string' || protocol.slug.length === 0) fail('a protocol has no slug');
    if (typeof protocol.name !== 'string' || protocol.name.length === 0) fail('a protocol has no name');
    if (!Array.isArray(protocol.chains) || protocol.chains.some((chain) => typeof chain !== 'string')) fail('a protocol has no chain list');
    if (typeof protocol.tvl_usd !== 'number' || !Number.isFinite(protocol.tvl_usd)) fail('a protocol has no TVL');
  }
  return parsed as unknown as Snapshot;
}

// ---------------------------------------------------------------- the score

/** Whole days from one UTC day string (YYYY-MM-DD) to another. */
function daysBetween(from: string, to: string): number {
  const [fromYear, fromMonth, fromDay] = from.split('-').map(Number);
  const [toYear, toMonth, toDay] = to.split('-').map(Number);
  return Math.round((Date.UTC(toYear, toMonth - 1, toDay) - Date.UTC(fromYear, fromMonth - 1, fromDay)) / 86_400_000);
}

/** A protocol's age in days at the fetch, or null when DefiLlama never gave a listing day. */
function ageOf(protocol: SnapshotProtocol, asOf: string): number | null {
  return protocol.listed_at === null ? null : daysBetween(protocol.listed_at, asOf);
}

/** Four places, half up, the way the dashboard prints a multiplier. */
function fourPlaces(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/** The seven-day change the model scores: unreported counts as flat, and the ends are clamped. */
function scoredGrowth(protocol: SnapshotProtocol): number {
  const change = protocol.change_7d ?? 0;
  return Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, change));
}

/** The three multipliers at full precision, and the growth the model scored. */
function multipliers(protocol: SnapshotProtocol, age: number | null): { growthPct: number; growth: number; maturity: number; breadth: number } {
  const growthPct = scoredGrowth(protocol);
  const growth = 1 + (growthPct / 100) * MODEL.growth_weight;
  const years = age ?? MODEL.unknown_age_days;
  const maturity = MODEL.maturity_floor + (Math.min(Math.max(years, 0), MODEL.maturity_days) / MODEL.maturity_days) * MODEL.maturity_range;
  const breadth = 1 + MODEL.breadth_step * Math.min(Math.max(protocol.chains.length - 1, 0), MODEL.breadth_cap);
  return { growthPct, growth, maturity, breadth };
}

/** A protocol's implied value in whole dollars: TVL times the model's three multipliers, at full precision, at least a dollar. */
function impliedValue(protocol: SnapshotProtocol, parts: { growth: number; maturity: number; breadth: number }): number {
  return Math.max(1, Math.round(protocol.tvl_usd * MODEL.base_multiple * parts.growth * parts.maturity * parts.breadth));
}

// ---------------------------------------------------------------- who counts

/** A protocol records no token when the snapshot carries no market cap, CoinGecko id or symbol for it. */
function recordsNoToken(protocol: SnapshotProtocol): boolean {
  return protocol.mcap_usd === null && protocol.gecko_id === null && protocol.symbol === null;
}

/** True when a name reads as a wrapped or staked product: a version tail, a wrapped word, or an exchange's name at its start. */
function readsAsWrappedProduct(name: string): boolean {
  if (VERSION_TAIL.test(name)) return true;
  if (WRAPPED_WORD.test(name)) return true;
  return EXCHANGE_NAMES.some((exchange) => name === exchange || name.startsWith(`${exchange} `));
}

/** A launch candidate: no token on record, and not a wrapped, staked or bridged product of one that trades. */
function isLaunchCandidate(protocol: SnapshotProtocol): boolean {
  if (!recordsNoToken(protocol)) return false;
  if (protocol.category !== null && WRAPPED_CATEGORIES.has(protocol.category)) return false;
  return !readsAsWrappedProduct(protocol.name);
}

// ---------------------------------------------------------------- the farm plan

/** The chain a plan is written for: the protocol's first, or a plain fallback. */
function homeChain(protocol: SnapshotProtocol): string {
  return protocol.chains.length > 0 ? protocol.chains[0]! : 'its main chain';
}

/** The capital a plan stakes: bigger protocols get a bigger position. */
function stakeSize(tvlUsd: number): number {
  if (tvlUsd >= 5_000_000_000) return 250;
  if (tvlUsd >= 1_000_000_000) return 150;
  if (tvlUsd >= 100_000_000) return 100;
  return 50;
}

/** How long a position must sit before it counts: young protocols need longer. */
function holdWindow(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The opening move, picked by what the protocol is: lending, liquidity, margin, a market, a vault, and so on down to a plain deposit. */
function openingMove(protocol: SnapshotProtocol, capital: number, chain: string): string {
  const kind = (protocol.category ?? '').toLowerCase();
  const name = protocol.name;
  if (kind.includes('lend') || kind.includes('cdp') || kind.includes('collateral')) {
    return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  }
  if (kind.includes('dex') || kind.includes('yield') || kind.includes('leveraged farm')) {
    return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  }
  if (kind.includes('perpetual') || kind.includes('derivative') || kind.includes('basis trad')) {
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  }
  if (kind.includes('prediction')) {
    return `Fund $${capital} and place one market position on ${name}.`;
  }
  if (kind.includes('curator') || kind.includes('allocator') || kind.includes('risk')) {
    return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  }
  if (kind.includes('stable')) {
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  }
  if (kind.includes('rwa')) {
    return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  }
  if (kind.includes('insurance')) {
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  }
  if (kind.includes('restak')) {
    return `Restake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  }
  if (kind.includes('farm')) {
    return `Deposit $${capital} into ${name}'s farm on ${chain} and keep the position open.`;
  }
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** One step as the board carries it: the action, what it costs and how long it takes. */
function renderStep(text: string, cost: string, time: string): string {
  let step = `${text} Cost: ${cost}. Time: ${time}.`;
  if (step.length > 600) step = `${step.slice(0, 596)}...`;
  if (step.length < 20) step += " Hold the position and check the protocol's own page.";
  return step;
}

/** A protocol's six-step farm plan, from its category, its chains, its TVL and its age. */
function farmPlan(protocol: SnapshotProtocol, age: number | null): string[] {
  const chain = homeChain(protocol);
  const capital = stakeSize(protocol.tvl_usd);
  const hold = holdWindow(age);
  const gas = capital >= 150 ? 8 : 4;
  return [
    renderStep('Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', 'under $3 of gas for the first transaction', '5 minutes'),
    renderStep(openingMove(protocol, capital, chain), `$${capital} of capital and about $${gas} of gas`, '15 minutes to set up'),
    renderStep('Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', 'about $2 of gas a week', '10 minutes a week'),
    renderStep(`Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`, `the $${capital} stays in the position`, `${hold} days`),
    renderStep("Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", 'no fee to check, and never pay to claim', '10 minutes'),
    renderStep('Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', 'nothing but the log', '5 minutes'),
  ];
}

// ---------------------------------------------------------------- the board

/** One scored row, in the order board.json carries its fields. */
function scoreRow(protocol: SnapshotProtocol, age: number | null): BoardRow {
  const parts = multipliers(protocol, age);
  return {
    rank: 0,
    slug: protocol.slug,
    name: protocol.name,
    category: protocol.category,
    chains: protocol.chains,
    tvl_usd: protocol.tvl_usd,
    change_7d: protocol.change_7d,
    mcap_usd: protocol.mcap_usd,
    listed_at: protocol.listed_at,
    gecko_id: protocol.gecko_id,
    symbol: protocol.symbol,
    token_status: 'pre-token',
    age_days: age,
    implied_value_usd: impliedValue(protocol, parts),
    model: {
      base_multiple: MODEL.base_multiple,
      growth_pct: parts.growthPct,
      growth_multiplier: fourPlaces(parts.growth),
      maturity_multiplier: fourPlaces(parts.maturity),
      breadth_multiplier: fourPlaces(parts.breadth),
      age_days: age,
    },
    farm_steps: farmPlan(protocol, age),
  };
}

function byImpliedThenSlug(a: BoardRow, b: BoardRow): number {
  return (b.implied_value_usd - a.implied_value_usd) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
}

/**
 * Score the snapshot: every launch candidate ranked by implied value, the
 * live-token set kept apart, and the dashboard's dataset. The board holds every
 * candidate; the watchlist is the floor, never the ceiling.
 */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = snapshot.protocols
    .filter(isLaunchCandidate)
    .map((protocol) => scoreRow(protocol, ageOf(protocol, snapshot.as_of)))
    .sort(byImpliedThenSlug);
  board.forEach((row, index) => {
    row.rank = index + 1;
  });
  const watchlist = snapshot.watchlist;
  const live = snapshot.protocols
    .filter((protocol) => protocol.mcap_usd !== null && protocol.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd! - a.mcap_usd!) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, 24)
    .map((protocol) => ({
      slug: protocol.slug,
      name: protocol.name,
      category: protocol.category,
      chains: protocol.chains,
      tvl_usd: protocol.tvl_usd,
      mcap_usd: protocol.mcap_usd!,
      change_7d: protocol.change_7d,
    }));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: MODEL,
    model_version: MODEL_VERSION,
    watchlist_size: watchlist.length,
    watchlist,
    board_size: board.length,
    early_size: board.length - board.filter((row) => watchlist.includes(row.slug)).length,
    live_size: live.length,
    rows: board,
    live,
  };
  return { board, radar };
}

// ---------------------------------------------------------------- the dashboard's data

/** A board row as the page reads it: the multipliers on top, the farm plan left in board.json. */
function pageRow(row: BoardRow): Record<string, unknown> {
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
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
  };
}

/** The dashboard's data file: window.RADAR set to the dataset, one line, no network in it. */
export function dataScript(radar: RadarData): string {
  const dataset = {
    as_of: radar.as_of,
    source: radar.source,
    floor_usd: radar.floor_usd,
    model: radar.model,
    model_version: radar.model_version,
    watchlist_size: radar.watchlist_size,
    watchlist: radar.watchlist,
    board_size: radar.board_size,
    early_size: radar.early_size,
    live_size: radar.live_size,
    rows: radar.rows.map(pageRow),
    live: radar.live,
  };
  return `window.RADAR=${JSON.stringify(dataset)};\n`;
}

// ---------------------------------------------------------------- the gate, locally

const MAX_IMPLIED_USD = 100_000_000_000_000;

/** The gate's own checks over a board, as main.ts runs them before it writes anything: null when the board passes, else the first thing wrong. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, not 100 to 4000`;
  const slugs = new Set(snapshot.protocols.map((protocol) => protocol.slug));
  const seen = new Set<string>();
  const byRank = new Map<number, BoardRow>();
  for (const row of board) {
    if (!slugs.has(row.slug)) return `row ${row.slug} is not a protocol in the snapshot`;
    if (seen.has(row.slug)) return `row ${row.slug} appears twice`;
    seen.add(row.slug);
    if (typeof row.name !== 'string' || row.name.length === 0) return `row ${row.slug} has no name`;
    if (!Number.isInteger(row.rank) || row.rank < 1) return `row ${row.slug} has no positive whole rank`;
    if (byRank.has(row.rank)) return `rank ${row.rank} appears twice`;
    byRank.set(row.rank, row);
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd < 1 || row.implied_value_usd > MAX_IMPLIED_USD) return `row ${row.slug} has no positive whole implied value`;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `row ${row.slug} holds ${row.farm_steps.length} farm steps, not 3 to 12`;
    for (const step of row.farm_steps) {
      const trimmed = step.trim();
      if (trimmed.length < 20 || trimmed.length > 600) return `row ${row.slug} holds a farm step of ${trimmed.length} characters, not 20 to 600`;
    }
  }
  const ranks = [...byRank.keys()].sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] !== i + 1) return 'the ranks are not exactly 1 to N';
  }
  const values = ranks.map((rank) => byRank.get(rank)!.implied_value_usd);
  let allSame = values.length > 1;
  for (let i = 1; i < values.length; i++) {
    if (values[i]! > values[i - 1]!) return `rank ${ranks[i]} is worth more than the row ranked above it`;
    if (values[i] !== values[i - 1]) allSame = false;
  }
  if (allSame) return 'every row carries the same implied value, so the board ranks nothing';
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `the watchlist protocol ${slug} is missing from the board`;
  }
  return null;
}
