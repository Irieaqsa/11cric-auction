import fs from 'node:fs';
import path from 'node:path';
import type { CricketFormat, Player, PlayerRole, PoolOrderMode, QualityTier, RoomSettings } from '../shared/types.ts';
import { getMinRequiredPoolSize } from '../shared/utils.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');

const FORMAT_FILES: Record<CricketFormat, string> = {
  TEST: 'players_test.json',
  ODI: 'players_odi.json',
  T20I: 'players_t20i.json',
};

const cache: Partial<Record<CricketFormat, Player[]>> = {};
const byIdCache: Partial<Record<CricketFormat, Map<string, Player>>> = {};

export function loadPlayersForFormat(format: CricketFormat): Player[] {
  if (cache[format]) return cache[format]!;
  const filePath = path.join(DATA_DIR, FORMAT_FILES[format]);
  if (!fs.existsSync(filePath)) {
    console.warn(`[playerStore] Missing dataset file: ${filePath}`);
    return [];
  }
  const raw = fs.readFileSync(filePath, 'utf-8');
  const parsed = JSON.parse(raw) as Player[];
  cache[format] = parsed;
  const map = new Map<string, Player>();
  for (const p of parsed) map.set(p.id, p);
  byIdCache[format] = map;
  console.log(`[playerStore] Loaded ${parsed.length} ${format} players`);
  return parsed;
}

export function preloadAllFormats(): void {
  (['TEST', 'ODI', 'T20I'] as CricketFormat[]).forEach(loadPlayersForFormat);
}

export function getPlayerById(format: CricketFormat, id: string): Player | undefined {
  if (!byIdCache[format]) loadPlayersForFormat(format);
  return byIdCache[format]?.get(id);
}

export function getDatasetSummary() {
  const formats: CricketFormat[] = ['TEST', 'ODI', 'T20I'];
  const summary: Record<
    CricketFormat,
    {
      total: number;
      tiers: Record<QualityTier, number>;
      countries: string[];
      sets: string[];
    }
  > = {} as never;

  for (const fmt of formats) {
    const list = loadPlayersForFormat(fmt);
    const tiers: Record<QualityTier, number> = { S: 0, A: 0, B: 0, C: 0, D: 0, F: 0 };
    const countryCounts = new Map<string, number>();
    const setsSet = new Set<string>();
    for (const p of list) {
      tiers[p.tier] = (tiers[p.tier] || 0) + 1;
      countryCounts.set(p.country, (countryCounts.get(p.country) || 0) + 1);
      setsSet.add(p.set);
    }
    const countries = Array.from(countryCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([c]) => c);
    summary[fmt] = {
      total: list.length,
      tiers,
      countries,
      sets: Array.from(setsSet),
    };
  }
  return summary;
}

export interface PlayerSearchParams {
  q?: string;
  role?: PlayerRole | 'ALL';
  tier?: QualityTier | 'ALL';
  country?: string;
  sortBy?: 'ovr_desc' | 'ovr_asc' | 'runs_desc' | 'wickets_desc' | 'matches_desc' | 'price_desc';
  page?: number;
  limit?: number;
}

export function searchPlayers(format: CricketFormat, params: PlayerSearchParams) {
  const all = loadPlayersForFormat(format);
  const q = (params.q || '').trim().toLowerCase();
  const role = params.role && params.role !== 'ALL' ? params.role : null;
  const tier = params.tier && params.tier !== 'ALL' ? params.tier : null;
  const country = params.country && params.country !== 'ALL' ? params.country : null;

  let filtered = all.filter((p) => {
    if (role && p.role !== role) return false;
    if (tier && p.tier !== tier) return false;
    if (country && p.country !== country) return false;
    if (q) {
      const hay = `${p.name} ${p.country} ${p.set} ${p.span}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sortBy = params.sortBy || 'ovr_desc';
  filtered = [...filtered].sort((a, b) => {
    switch (sortBy) {
      case 'ovr_asc':
        return a.ovr - b.ovr || a.matches - b.matches;
      case 'runs_desc':
        return b.runs - a.runs;
      case 'wickets_desc':
        return b.wickets - a.wickets;
      case 'matches_desc':
        return b.matches - a.matches;
      case 'price_desc':
        return b.basePrice - a.basePrice || b.ovr - a.ovr;
      case 'ovr_desc':
      default:
        return b.ovr - a.ovr || b.matches - a.matches;
    }
  });

  const page = Math.max(1, params.page || 1);
  const limit = Math.min(100, Math.max(1, params.limit || 40));
  const start = (page - 1) * limit;
  return {
    total: filtered.length,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(filtered.length / limit)),
    players: filtered.slice(start, start + limit),
  };
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const SET_ORDER = [
  'Marquee Icons',
  'Elite Batters',
  'Star Wicketkeepers',
  'Premier All-Rounders',
  'Strike Bowlers',
  'Proven Batters',
  'Glovework Specialists',
  'Impact All-Rounders',
  'Frontline Bowlers',
  'Solid Internationals',
  'Squad Depth',
  'Uncapped & Fringe',
];

export function buildAuctionPool(format: CricketFormat, settings: RoomSettings): Player[] {
  const all = loadPlayersForFormat(format);
  const allowedTiers = new Set(settings.tiersIncluded);
  const minRequired = getMinRequiredPoolSize(settings.maxTeams || 6, settings.maxSquadSize || 15);

  let filtered = all.filter((p) => allowedTiers.has(p.tier));
  // If chosen tier subset is smaller than minRequired (e.g. only S-tier for 6 teams), supplement from adjacent tiers
  if (filtered.length < minRequired) {
    const usedIds = new Set(filtered.map((p) => p.id));
    const extras = shuffle(all.filter((p) => !usedIds.has(p.id)));
    filtered = [...filtered, ...extras.slice(0, minRequired - filtered.length)];
  }

  // If user requested a fixed pool size (e.g. 100 or 200), sample proportionally across tiers (never below minRequired)
  let selectedPool = filtered;
  if (settings.poolSize !== 'ALL') {
    const targetCount = Math.min(filtered.length, Math.max(Number(settings.poolSize) || 200, minRequired));
    if (targetCount < filtered.length) {
      const tiersPresent = (['S', 'A', 'B', 'C', 'D', 'F'] as QualityTier[]).filter((t) =>
        filtered.some((p) => p.tier === t)
      );
      const sampled: Player[] = [];
      const used = new Set<string>();

      // Allocate proportional quota per tier (with at least 10% or min 8 marquee/stars when S/A present)
      for (const t of tiersPresent) {
        const tierList = shuffle(filtered.filter((p) => p.tier === t));
        const share = Math.max(1, Math.round((tierList.length / filtered.length) * targetCount));
        for (const p of tierList.slice(0, share)) {
          if (sampled.length < targetCount && !used.has(p.id)) {
            sampled.push(p);
            used.add(p.id);
          }
        }
      }

      // Top up any rounding remainder from shuffled filtered
      if (sampled.length < targetCount) {
        for (const p of shuffle(filtered)) {
          if (sampled.length >= targetCount) break;
          if (!used.has(p.id)) {
            sampled.push(p);
            used.add(p.id);
          }
        }
      }
      selectedPool = sampled;
    }
  }

  const byTier: Record<QualityTier, Player[]> = { S: [], A: [], B: [], C: [], D: [], F: [] };
  for (const p of selectedPool) {
    byTier[p.tier].push(p);
  }

  const mode: PoolOrderMode = settings.poolOrder;
  if (mode === 'RANDOM_FULL') {
    return shuffle(selectedPool);
  }

  if (mode === 'WORST_TO_BEST') {
    return [
      ...shuffle(byTier.F),
      ...shuffle(byTier.D),
      ...shuffle(byTier.C),
      ...shuffle(byTier.B),
      ...shuffle(byTier.A),
      ...shuffle(byTier.S),
    ];
  }

  if (mode === 'BY_SET') {
    const bySet = new Map<string, Player[]>();
    for (const p of selectedPool) {
      if (!bySet.has(p.set)) bySet.set(p.set, []);
      bySet.get(p.set)!.push(p);
    }
    const out: Player[] = [];
    for (const s of SET_ORDER) {
      if (bySet.has(s)) out.push(...shuffle(bySet.get(s)!));
    }
    for (const [s, arr] of bySet.entries()) {
      if (!SET_ORDER.includes(s)) out.push(...shuffle(arr));
    }
    return out;
  }

  if (mode === 'TIER_MIX') {
    const queues: Record<QualityTier, Player[]> = {
      S: shuffle(byTier.S),
      A: shuffle(byTier.A),
      B: shuffle(byTier.B),
      C: shuffle(byTier.C),
      D: shuffle(byTier.D),
      F: shuffle(byTier.F),
    };
    const pattern: QualityTier[] = ['S', 'A', 'B', 'C', 'A', 'D', 'B', 'F', 'C', 'S'];
    const out: Player[] = [];
    let added = true;
    while (added) {
      added = false;
      for (const t of pattern) {
        const next = queues[t].shift();
        if (next) {
          out.push(next);
          added = true;
        }
      }
      if (!added) {
        for (const t of ['S', 'A', 'B', 'C', 'D', 'F'] as QualityTier[]) {
          if (queues[t].length > 0) {
            out.push(...queues[t]);
            queues[t] = [];
          }
        }
      }
    }
    return out;
  }

  // Default: MARQUEE_FIRST
  return [
    ...shuffle(byTier.S),
    ...shuffle(byTier.A),
    ...shuffle(byTier.B),
    ...shuffle(byTier.C),
    ...shuffle(byTier.D),
    ...shuffle(byTier.F),
  ];
}
