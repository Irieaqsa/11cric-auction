import type {
  CricketFormat,
  PlayerRole,
  QualityTier,
  RoomSettings,
  SoldPlayerRecord,
  TeamState,
} from './types.ts';

export function formatLakhs(lakhs: number): string {
  if (!Number.isFinite(lakhs) || lakhs <= 0) return '₹0';
  if (lakhs < 100) {
    return `₹${Math.round(lakhs)}L`;
  }
  const cr = lakhs / 100;
  const formatted = Number.isInteger(cr)
    ? cr.toString()
    : cr.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return `₹${formatted} Cr`;
}

export function formatLakhsShort(lakhs: number): string {
  if (!Number.isFinite(lakhs) || lakhs <= 0) return '0';
  if (lakhs < 100) return `${Math.round(lakhs)}L`;
  const cr = lakhs / 100;
  return `${Number.isInteger(cr) ? cr : cr.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}Cr`;
}

export function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const COUNTRY_FLAGS: Record<string, string> = {
  India: '🇮🇳',
  Australia: '🇦🇺',
  England: '🏴󠁧󠁢󠁥󠁮󠁧󠁿',
  Pakistan: '🇵🇰',
  'South Africa': '🇿🇦',
  'New Zealand': '🇳🇿',
  'West Indies': '🌴',
  'Sri Lanka': '🇱🇰',
  Bangladesh: '🇧🇩',
  Afghanistan: '🇦🇫',
  Ireland: '🇮🇪',
  Zimbabwe: '🇿🇼',
  Scotland: '🏴󠁧󠁢󠁳󠁣󠁴󠁿',
  Netherlands: '🇳🇱',
  Nepal: '🇳🇵',
  'United Arab Emirates': '🇦🇪',
  UAE: '🇦🇪',
  Oman: '🇴🇲',
  Namibia: '🇳🇦',
  'United States of America': '🇺🇸',
  USA: '🇺🇸',
  Canada: '🇨🇦',
  'Papua New Guinea': '🇵🇬',
  'Hong Kong': '🇭🇰',
  Kenya: '🇰🇪',
  Uganda: '🇺🇬',
  Malaysia: '🇲🇾',
  Singapore: '🇸🇬',
  Bermuda: '🇧🇲',
  Jersey: '🇯🇪',
  Italy: '🇮🇹',
  Germany: '🇩🇪',
  Qatar: '🇶🇦',
  Kuwait: '🇰🇼',
  Bahrain: '🇧🇭',
  'Saudi Arabia': '🇸🇦',
  Tanzania: '🇹🇿',
  Nigeria: '🇳🇬',
  Japan: '🇯🇵',
  Thailand: '🇹🇭',
  Denmark: '🇩🇰',
  Austria: '🇦🇹',
  Spain: '🇪🇸',
  Portugal: '🇵🇹',
  France: '🇫🇷',
  Norway: '🇳🇴',
  Sweden: '🇸🇪',
  Finland: '🇫🇮',
  Switzerland: '🇨🇭',
  Belgium: '🇧🇪',
  Romania: '🇷🇴',
  Bulgaria: '🇧🇬',
  Malta: '🇲🇹',
  Cyprus: '🇨🇾',
  Greece: '🇬🇷',
  Hungary: '🇭🇺',
  Czechia: '🇨🇿',
  'Czech Republic': '🇨🇿',
  Estonia: '🇪🇪',
  Luxembourg: '🇱🇺',
  Isle_of_Man: '🇮🇲',
  'Isle of Man': '🇮🇲',
  Guernsey: '🇬🇬',
  Vanuatu: '🇻🇺',
  Fiji: '🇫🇯',
  Samoa: '🇼🇸',
  Indonesia: '🇮🇩',
  Philippines: '🇵🇭',
  Malawi: '🇲🇼',
  Rwanda: '🇷🇼',
  Ghana: '🇬🇭',
  Sierra_Leone: '🇸🇱',
  'Sierra Leone': '🇸🇱',
  Botswana: '🇧🇼',
  Mozambique: '🇲🇿',
  Argentina: '🇦🇷',
  Brazil: '🇧🇷',
  Chile: '🇨🇱',
  Mexico: '🇲🇽',
  Belize: '🇧🇿',
  Panama: '🇵🇦',
  Bahamas: '🇧🇸',
  Cayman_Islands: '🇰🇾',
  'Cayman Islands': '🇰🇾',
  Bhutan: '🇧🇹',
  Maldives: '🇲🇻',
  Myanmar: '🇲🇲',
  Cambodia: '🇰🇭',
  China: '🇨🇳',
  South_Korea: '🇰🇷',
  'South Korea': '🇰🇷',
};

export function countryFlag(country: string): string {
  return COUNTRY_FLAGS[country] || '🏏';
}

export function getMaxAllowedBid(team: TeamState, settings: RoomSettings): number {
  if (team.squad.length >= settings.maxSquadSize) return 0;
  // Reserve ₹10L per remaining mandatory slot (besides the player currently being bid on)
  const slotsLeftAfterThis = Math.max(0, settings.minSquadSize - team.squad.length - 1);
  const reserveLakhs = slotsLeftAfterThis * 10;
  return Math.max(0, team.purseRemaining - reserveLakhs);
}

export function getMinRequiredPoolSize(maxTeams: number, maxSquadSize: number): number {
  const totalSlots = Math.max(2, maxTeams) * Math.max(11, maxSquadSize);
  const buffer = Math.max(15, Math.ceil(totalSlots * 0.25));
  return totalSlots + buffer;
}

export const TIER_META: Record<
  QualityTier,
  { label: string; badgeClass: string; textClass: string; borderClass: string; baseLakhs: number }
> = {
  S: {
    label: 'Marquee Icon',
    badgeClass: 'bg-amber-400/20 text-amber-300 border-amber-400/40',
    textClass: 'text-amber-300',
    borderClass: 'border-amber-400/40',
    baseLakhs: 200,
  },
  A: {
    label: 'Elite Star',
    badgeClass: 'bg-emerald-400/15 text-emerald-300 border-emerald-400/35',
    textClass: 'text-emerald-300',
    borderClass: 'border-emerald-400/35',
    baseLakhs: 150,
  },
  B: {
    label: 'Proven Starter',
    badgeClass: 'bg-sky-400/15 text-sky-300 border-sky-400/35',
    textClass: 'text-sky-300',
    borderClass: 'border-sky-400/35',
    baseLakhs: 100,
  },
  C: {
    label: "Solid Int'l",
    badgeClass: 'bg-violet-400/15 text-violet-300 border-violet-400/35',
    textClass: 'text-violet-300',
    borderClass: 'border-violet-400/35',
    baseLakhs: 50,
  },
  D: {
    label: 'Squad Depth',
    badgeClass: 'bg-zinc-400/15 text-zinc-300 border-zinc-400/30',
    textClass: 'text-zinc-300',
    borderClass: 'border-zinc-500/30',
    baseLakhs: 20,
  },
  F: {
    label: 'Rookie / Fringe',
    badgeClass: 'bg-rose-400/15 text-rose-300 border-rose-400/30',
    textClass: 'text-rose-300',
    borderClass: 'border-rose-500/30',
    baseLakhs: 10,
  },
};

export const ROLE_META: Record<PlayerRole, { label: string; full: string; color: string }> = {
  BAT: { label: 'BAT', full: 'Batter', color: 'text-amber-300 bg-amber-500/15 border-amber-500/30' },
  BOWL: { label: 'BOWL', full: 'Bowler', color: 'text-sky-300 bg-sky-500/15 border-sky-500/30' },
  AR: { label: 'AR', full: 'All-Rounder', color: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30' },
  WK: { label: 'WK', full: 'Wicketkeeper', color: 'text-purple-300 bg-purple-500/15 border-purple-500/30' },
};

export const FORMAT_META: Record<CricketFormat, { label: string; subtitle: string; accent: string }> = {
  TEST: { label: 'Test Cricket', subtitle: 'Red-Ball Heritage (1877–2026)', accent: 'text-rose-300 border-rose-400/35 bg-rose-500/10' },
  ODI: { label: 'ODI Cricket', subtitle: '50-Over Internationals', accent: 'text-sky-300 border-sky-400/35 bg-sky-500/10' },
  T20I: { label: 'T20I Cricket', subtitle: '20-Over Global Arena', accent: 'text-amber-300 border-amber-400/35 bg-amber-500/10' },
};

export const TEAM_COLORS = [
  '#e8c547',
  '#71b08c',
  '#60a5fa',
  '#f472b6',
  '#a78bfa',
  '#fb923c',
  '#2dd4bf',
  '#f87171',
  '#38bdf8',
  '#c084fc',
];

export const TIER_BONUS_POINTS: Record<QualityTier, number> = {
  S: 120,
  A: 65,
  B: 30,
  C: 10,
  D: 0,
  F: 0,
};

export function getPlayerStarBonus(ovr: number, tier: QualityTier): number {
  const tierPts = TIER_BONUS_POINTS[tier] || 0;
  // Progressive OVR bonus: rewards elite high-OVR ratings exponentially above 70
  const ovrPts = ovr > 70 ? Math.round(Math.pow(ovr - 70, 1.35) * 1.5) : 0;
  return tierPts + ovrPts;
}

export interface TeamEvaluation {
  avgXiOvr: number;
  baseXiPoints: number;
  tierAndOvrBonus: number;
  balanceBonus: number;
  projectedPoints: number;
  totalSpent: number;
  roles: Record<PlayerRole, number>;
  bowlingOptions: number;
  hasWicketkeeper: boolean;
  hasFiveBowlers: boolean;
  warnings: string[];
  sorted: SoldPlayerRecord[];
}

export function evaluateTeamSquad(team: TeamState): TeamEvaluation {
  const sorted = [...team.squad].sort((a, b) => b.player.ovr - a.player.ovr);
  const xi = sorted.slice(0, 11);
  const avgXiOvr = xi.length
    ? Math.round(xi.reduce((acc, s) => acc + s.player.ovr, 0) / xi.length)
    : 0;

  const baseXiPoints = xi.reduce((acc, s) => acc + s.player.ovr * 8, 0);
  const tierAndOvrBonus = xi.reduce(
    (acc, s) => acc + getPlayerStarBonus(s.player.ovr, s.player.tier),
    0
  );

  const roles: Record<PlayerRole, number> = { BAT: 0, BOWL: 0, AR: 0, WK: 0 };
  for (const s of team.squad) {
    roles[s.player.role] += 1;
  }

  // Balance XI Evaluation: require at least 1 WK and 5+ Bowlers (pure BOWL >= 5 gives full bonus;
  // BOWL + AR >= 5 with BOWL < 5 gives partial; < 5 total bowling or missing WK reduces Balance XI Bonus)
  const bowlingOptions = roles.BOWL + roles.AR;
  const hasWicketkeeper = roles.WK >= 1;
  const hasFiveBowlers = roles.BOWL >= 5;
  const warnings: string[] = [];

  let balanceBonus = 0;
  if (team.squad.length > 0) {
    // Batting core
    if (roles.BAT >= 3) balanceBonus += 40;
    else warnings.push(`Need 3+ Batters (${roles.BAT}/3)`);

    // Wicketkeeper check
    if (hasWicketkeeper) {
      balanceBonus += 60;
    } else {
      balanceBonus -= 100;
      warnings.push('No Wicketkeeper (-100 pts)');
    }

    // 5 Bowlers check
    if (roles.BOWL >= 5) {
      balanceBonus += 80;
    } else if (bowlingOptions >= 5) {
      balanceBonus += 25;
      warnings.push(`Only ${roles.BOWL}/5 pure Bowlers (partial +25 instead of +80)`);
    } else {
      const missing = 5 - bowlingOptions;
      balanceBonus -= missing * 35;
      warnings.push(`Under 5 bowling options (${bowlingOptions}/5 · -${missing * 35} pts)`);
    }
  }

  const projectedPoints = Math.max(0, baseXiPoints + tierAndOvrBonus + balanceBonus);
  const totalSpent = team.squad.reduce((acc, s) => acc + s.soldPrice, 0);

  return {
    avgXiOvr,
    baseXiPoints,
    tierAndOvrBonus,
    balanceBonus,
    projectedPoints,
    totalSpent,
    roles,
    bowlingOptions,
    hasWicketkeeper,
    hasFiveBowlers,
    warnings,
    sorted,
  };
}
