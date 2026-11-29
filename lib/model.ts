// Token Launch Radar — the model.
//
// One sealed snapshot of the protocol universe goes in; one ranked board comes out. Every figure on
// the board is derived from the snapshot's own records at run time: no protocol name is special-cased,
// no list is kept by hand, and the same code scores any snapshot of the same shape, including a future
// one whose protocols do not exist yet.
//
// Who is ranked: every protocol whose record shows no token (no market cap, no CoinGecko id, no
// symbol). That set always covers the snapshot's watchlist, and reaches below its floor to the smaller
// pre-token protocols a radar exists to catch early.
//
// How a launch is valued. A protocol that already trades gives the market's own answer to "what is a
// token on this much TVL worth": its market cap over its TVL. The model reads that answer off the
// snapshot itself, category by category:
//
//   multiple(category)  = median(mcap / tvl) over the category's token-bearing protocols
//                         (the global median when a category has fewer than 3 such peers)
//
// and then adjusts it for the pre-token protocol in front of it:
//
//   launch prior        = how often this category's protocols already bear tokens:
//                         share = token-bearing / all protocols in the category, mapped to
//                         0.55 + 0.9 x share. A category that launches often earns a higher prior;
//                         one that mostly never does (wrappers, exchange products) is discounted.
//   momentum            = 1 + clamp(change_7d, -50, +100) / 100 x 0.45
//   maturity            = 0.75 + 0.5 x min(age_days, 1095) / 1095   (unknown age: neutral 1.0)
//   breadth             = 1 + 0.03 x min(chains - 1, 5)
//
//   implied_value_usd   = round(tvl x multiple x prior x momentum x maturity x breadth), at least 1
//
// One correction the raw formula needs: a wrapped, staked or bridged product of a token that already
// trades is not waiting on a launch of its own — WBTC is Bitcoin on Ethereum, and its TVL is already
// priced inside Bitcoin's market cap. The snapshot's own field guide draws the same line for its
// watchlist, and the model borrows that test (a bridge/staking category, a wrapped or staked name, an
// exchange's name up front, a version marker at the end). Such a protocol stays on the board — the
// radar hides nothing — but its implied value carries a derivative factor of 0.01: at most a thin
// governance claim on such a product would ever be worth a cent on its peer-priced dollar.
//
// The board is the claim, stated so a reader can disagree with it: the dashboard shows every factor of
// every row, and the category table the multiples came from.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's version label, named in the dashboard so a reader can cite the model that ranked. */
export const MODEL_VERSION = 'peer-multiple-1';

/** One row of board.json: the ranked board's row, with the model's working shown. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  watchlist: boolean;
  derivative: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    launch_prior: number;
    momentum: number;
    maturity: number;
    breadth: number;
    derivative: number;
    peers: number;
  };
  farm_steps: string[];
}

/** A category's peer evidence: how the multiple and the prior were read off the snapshot. */
export interface CategoryStat {
  category: string;
  peers: number;
  peer_multiple: number | null;
  token_bearing: number;
  pre_token: number;
  launch_prior: number;
}

/** The dashboard's compact view of one row: everything the page renders, farm plan included. */
export interface RadarRow extends BoardRow {}

/** A live-token protocol: it already trades, so the page shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the evidence behind the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  protocols_size: number;
  watchlist_size: number;
  board_size: number;
  live_size: number;
  total_implied_usd: number;
  categories: CategoryStat[];
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A whole day count from listed_at to the snapshot's as_of, clamped at zero; null when unknown. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Categories that are products of another protocol's asset rather than launch candidates. */
const DERIVATIVE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/**
 * Whether a pre-token protocol is a wrapped, staked or bridged product of a token that already
 * trades — the same line the snapshot's field guide draws for its watchlist. Such a protocol is
 * ranked, but as a derivative: its TVL is already priced inside another token's market cap.
 */
export function isDerivative(p: SnapshotProtocol): boolean {
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return true;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return true;
  if (EXCHANGE_PREFIX.test(p.name)) return true;
  if (VERSIONED_NAME.test(p.name)) return true;
  return false;
}

/** The factor a derivative's implied value carries: a thin governance claim, not the wrapped asset. */
export const DERIVATIVE_FACTOR = 0.01;

interface CategoryModel {
  multiple: number;
  prior: number;
  peers: number;
}

/** Read the category evidence off the snapshot: peer multiples and launch priors, category by category. */
export function categoryStats(snapshot: Snapshot): CategoryStat[] {
  const ratios = new Map<string, number[]>();
  const bearing = new Map<string, number>();
  const preToken = new Map<string, number>();
  const allRatios: number[] = [];
  for (const p of snapshot.protocols) {
    const cat = p.category ?? 'Uncategorized';
    if (isPreToken(p)) {
      preToken.set(cat, (preToken.get(cat) ?? 0) + 1);
    } else {
      bearing.set(cat, (bearing.get(cat) ?? 0) + 1);
      if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0) {
        const ratio = p.mcap_usd / p.tvl_usd;
        if (!ratios.has(cat)) ratios.set(cat, []);
        ratios.get(cat)!.push(ratio);
        allRatios.push(ratio);
      }
    }
  }
  const globalMultiple = allRatios.length > 0 ? median(allRatios) : 0.2;
  const totalBearing = [...bearing.values()].reduce((a, b) => a + b, 0);
  const totalPre = [...preToken.values()].reduce((a, b) => a + b, 0);
  const globalShare = totalBearing + totalPre > 0 ? totalBearing / (totalBearing + totalPre) : 0.5;
  const cats = new Set([...bearing.keys(), ...preToken.keys(), ...ratios.keys()]);
  const stats: CategoryStat[] = [];
  for (const cat of cats) {
    const peers = ratios.get(cat) ?? [];
    const tb = bearing.get(cat) ?? 0;
    const pt = preToken.get(cat) ?? 0;
    const share = tb + pt > 0 ? tb / (tb + pt) : globalShare;
    stats.push({
      category: cat,
      peers: peers.length,
      peer_multiple: peers.length >= 3 ? round4(median(peers)) : null,
      token_bearing: tb,
      pre_token: pt,
      launch_prior: round4(0.55 + 0.9 * share),
    });
  }
  stats.sort((a, b) => b.pre_token + b.token_bearing - (a.pre_token + a.token_bearing) || (a.category < b.category ? -1 : 1));
  return stats;
}

function categoryModel(stats: CategoryStat[], globalMultiple: number): Map<string, CategoryModel> {
  const map = new Map<string, CategoryModel>();
  for (const s of stats) {
    map.set(s.category, {
      multiple: Math.min(1.5, Math.max(0.03, s.peer_multiple ?? globalMultiple)),
      prior: s.launch_prior,
      peers: s.peers,
    });
  }
  return map;
}

/** Score one pre-token protocol: TVL times its category's peer multiple, adjusted four ways. */
export function scoreProtocol(
  p: SnapshotProtocol,
  asOf: string,
  model: CategoryModel,
): { implied: number; momentum: number; maturity: number; breadth: number; derivative: number; age: number | null } {
  const age = ageDays(asOf, p.listed_at);
  const growth = p.change_7d === null ? 0 : Math.min(100, Math.max(-50, p.change_7d));
  const momentum = 1 + (growth / 100) * 0.45;
  const maturity = age === null ? 1 : 0.75 + 0.5 * (Math.min(age, 1095) / 1095);
  const breadth = 1 + 0.03 * Math.min(Math.max(p.chains.length - 1, 0), 5);
  const derivative = isDerivative(p) ? DERIVATIVE_FACTOR : 1;
  const implied = Math.max(1, Math.round(p.tvl_usd * model.multiple * model.prior * momentum * maturity * breadth * derivative));
  return { implied, momentum, maturity, breadth, derivative, age };
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's core farming action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp')) return `Supply $${capital} of a major stablecoin as collateral in ${name} on ${chain}, then borrow a small amount against it so both sides of the market see your wallet.`;
  if (c.includes('dex') || c.includes('swap')) return `Provide $${capital} of liquidity to a core pair in ${name} on ${chain} and make a few swaps through the same wallet each week.`;
  if (c.includes('bridge')) return `Bridge $${capital} of funds to ${chain} through ${name}, then use the bridged funds in one app on the far side instead of bridging straight back.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the receipt token in the same wallet.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Deposit $${capital} of margin into ${name} on ${chain} and trade one small position a week so the account stays active.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) return `Deposit $${capital} into one of ${name}'s curated vaults on ${chain} and hold the vault shares without hopping between vaults.`;
  if (c.includes('yield')) return `Deposit $${capital} into ${name}'s main yield position on ${chain} and leave it untouched so the balance history stays clean.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s real-world-asset token on ${chain} and hold it past the first rewards snapshot.`;
  if (c.includes('cex')) return `Register with ${name}, complete its basic verification, and keep a small spot balance and a few trades on the account.`;
  if (c.includes('prediction')) return `Fund ${name} with $${capital} and take one position in a liquid market so the account has real history.`;
  return `Deposit $${capital} of a major stablecoin into ${name} on ${chain} and keep the position open and visible onchain.`;
}

/** Small deterministic variation so shared steps do not read as copy-paste: a stable hash of the slug. */
function variantOf(slug: string, modulo: number): number {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  return h % modulo;
}

const WALLET_STEPS = [
  'Start from a fresh wallet that holds only the funds you farm with, and keep its recovery phrase offline and never in a screenshot.',
  'Use one dedicated wallet for this protocol alone, funded only with what the plan needs, so its history is easy to prove later.',
  'Prepare a clean wallet before you deposit anything: an address with no mixer or gambling history reads as a real user, not a farm.',
];

/**
 * A protocol's farm plan: five steps derived from its own record (category, chains, TVL, age, recent
 * momentum), never from a hand-written list of names. Each step is one concrete instruction.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const steps: string[] = [];
  steps.push(WALLET_STEPS[variantOf(p.slug, WALLET_STEPS.length)]!);
  steps.push(actionFor(p, capital, chain));
  if (p.chains.length > 1) {
    steps.push(`Repeat a smaller version of the position on ${p.chains[1]}: ${p.name} counts activity per chain, and a second chain roughly doubles the footprint for little extra gas.`);
  } else {
    steps.push(`Stay on ${chain} for the whole campaign: splitting a small position across chains costs more in gas than the extra activity is worth at this size.`);
  }
  if (p.change_7d !== null && p.change_7d <= -10) {
    steps.push(`TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in the last 7 days, so stage the entry in two halves a week apart instead of depositing everything at once.`);
  } else if (p.change_7d !== null && p.change_7d >= 10) {
    steps.push(`TVL grew ${p.change_7d.toFixed(1)}% in the last 7 days: early activity in a growth window is the pattern points programs usually reward, so start this week, not next.`);
  } else {
    steps.push(`Make one qualifying action every week — a deposit, a borrow, a swap or a claim — so the wallet shows a streak, not a single visit.`);
  }
  steps.push(`Hold the position for at least ${hold} days, then check ${p.name}'s own points or rewards page and claim only through the link the protocol itself publishes — never pay anyone to claim for you.`);
  return steps;
}

/** The ranked board: every pre-token protocol in the snapshot, strongest claim first. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const stats = categoryStats(snapshot);
  const allRatios: number[] = [];
  for (const p of snapshot.protocols) {
    if (!isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0) allRatios.push(p.mcap_usd / p.tvl_usd);
  }
  const globalMultiple = allRatios.length > 0 ? median(allRatios) : 0.2;
  const models = categoryModel(stats, globalMultiple);
  const watch = new Set(snapshot.watchlist);
  const scored = snapshot.protocols
    .filter(isPreToken)
    .map((p) => {
      const m = models.get(p.category ?? 'Uncategorized') ?? { multiple: globalMultiple, prior: 1, peers: 0 };
      const s = scoreProtocol(p, snapshot.as_of, m);
      return { p, m, s };
    });
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((entry, i) => ({
    rank: i + 1,
    slug: entry.p.slug,
    name: entry.p.name,
    category: entry.p.category,
    chains: entry.p.chains,
    tvl_usd: entry.p.tvl_usd,
    change_7d: entry.p.change_7d,
    listed_at: entry.p.listed_at,
    watchlist: watch.has(entry.p.slug),
    derivative: entry.s.derivative !== 1,
    age_days: entry.s.age,
    implied_value_usd: entry.s.implied,
    model: {
      peer_multiple: round4(entry.m.multiple),
      launch_prior: round4(entry.m.prior),
      momentum: round4(entry.s.momentum),
      maturity: round4(entry.s.maturity),
      breadth: round4(entry.s.breadth),
      derivative: entry.s.derivative,
      peers: entry.m.peers,
    },
    farm_steps: farmSteps(entry.p, entry.s.age),
  }));
}

/** The live-token protocols, by market cap, for the dashboard's context view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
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

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    protocols_size: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    live_size: live.length,
    total_implied_usd: board.reduce((a, r) => a + r.implied_value_usd, 0),
    categories: categoryStats(snapshot),
    rows: board,
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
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
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, farm steps, values. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board has ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'the board repeats a slug';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `${r.slug} is not one of the snapshot's protocols`;
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++) if (board[i]!.rank !== i + 1) return `rank ${i + 1} is ${board[i]!.rank}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'every row shares one implied value';
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
