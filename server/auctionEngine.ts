import {
  AuctionRoomState,
  BidEntry,
  ChatMessage,
  CricketFormat,
  Player,
  PreBidWatch,
  PublicRoomSummary,
  RoomSettings,
  SoldPlayerRecord,
  TeamState,
  TradeOffer,
} from '../shared/types.ts';
import { formatLakhs, getMaxAllowedBid, getPlayerStarBonus, TEAM_COLORS } from '../shared/utils.ts';
import { buildAuctionPool, getPlayerById } from './playerStore.ts';

interface InternalRoom {
  state: AuctionRoomState;
  pool: Player[];
  preBids: Map<string, Map<string, PreBidWatch>>; // teamId -> (playerId -> PreBidWatch)
  botCeilings: Map<string, number>; // botTeamId -> ceiling for current player
  botNextBidAt: number;
  lastProxyAt: number;
  revealEndsAt: number | null;
}

const rooms = new Map<string, InternalRoom>();
let onRoomChangeCallback: ((roomCode: string, state: AuctionRoomState) => void) | null = null;

export function setRoomBroadcaster(cb: (roomCode: string, state: AuctionRoomState) => void) {
  onRoomChangeCallback = cb;
}

function broadcast(room: InternalRoom) {
  if (onRoomChangeCallback) {
    onRoomChangeCallback(room.state.roomCode, sanitizeState(room));
  }
}

function makeCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    code = '';
    for (let i = 0; i < 6; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
  } while (rooms.has(code));
  return code;
}

function makeId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function makeShortCode(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return name.slice(0, 3).toUpperCase() || 'XI';
}

export function sanitizeState(room: InternalRoom): AuctionRoomState {
  const now = Date.now();
  const s = room.state;
  const remaining = s.timerEndsAt ? Math.max(0, s.timerEndsAt - now) : s.timerRemainingMs;
  return {
    ...s,
    timerRemainingMs: remaining,
    upcomingPlayers: room.pool.slice(s.currentIndex + 1, s.currentIndex + 8),
  };
}

export function getPublicRooms(): PublicRoomSummary[] {
  const list: PublicRoomSummary[] = [];
  for (const r of rooms.values()) {
    const s = r.state;
    list.push({
      roomCode: s.roomCode,
      roomName: s.roomName,
      format: s.settings.format,
      stage: s.stage,
      teamCount: s.teams.length,
      maxTeams: s.settings.maxTeams,
      humanCount: s.teams.filter((t) => !t.isBot).length,
      poolCount: s.totalPoolCount,
      startingPurse: s.settings.startingPurse,
    });
  }
  return list;
}

export function getRoomState(roomCode: string): AuctionRoomState | null {
  const r = rooms.get(roomCode.toUpperCase());
  return r ? sanitizeState(r) : null;
}

export function getPreBidsForTeam(roomCode: string, teamId: string): PreBidWatch[] {
  const r = rooms.get(roomCode.toUpperCase());
  if (!r) return [];
  const map = r.preBids.get(teamId);
  return map ? Array.from(map.values()) : [];
}

export const DEFAULT_SETTINGS: RoomSettings = {
  format: 'T20I',
  maxTeams: 6,
  poolSize: 200,
  startingPurse: 10000, // ₹100 Cr
  maxSquadSize: 15,
  minSquadSize: 11,
  bidTimerSeconds: 12,
  initialTimerSeconds: 10,
  poolOrder: 'TIER_MIX',
  tiersIncluded: ['S', 'A', 'B', 'C', 'D', 'F'],
  allowPlayerNomination: true,
  allowProxyAutoBid: true,
};

function normalizeSettings(base: RoomSettings, patch?: Partial<RoomSettings>): RoomSettings {
  const merged: RoomSettings = { ...base, ...patch };
  merged.maxTeams = Math.min(6, Math.max(2, Math.round(Number(merged.maxTeams) || 6)));
  merged.maxSquadSize = Math.min(25, Math.max(11, Math.round(Number(merged.maxSquadSize) || 15)));
  merged.minSquadSize = Math.min(merged.maxSquadSize, Math.max(11, Math.round(Number(merged.minSquadSize) || 11)));
  if (merged.poolSize !== 'ALL') {
    const n = Math.round(Number(merged.poolSize) || 200);
    merged.poolSize = Math.max(50, n);
  }
  if (!merged.tiersIncluded || merged.tiersIncluded.length === 0) {
    merged.tiersIncluded = ['S', 'A', 'B', 'C', 'D', 'F'];
  }
  return merged;
}

export function createRoom(params: {
  roomName: string;
  hostName: string;
  hostTeamId: string;
  settings?: Partial<RoomSettings>;
}): AuctionRoomState {
  const code = makeCode();
  const settings = normalizeSettings(DEFAULT_SETTINGS, params.settings);
  const pool = buildAuctionPool(settings.format, settings);

  const hostTeam: TeamState = {
    id: params.hostTeamId,
    name: params.hostName.trim() || 'Host XI',
    shortCode: makeShortCode(params.hostName || 'Host XI'),
    color: TEAM_COLORS[0],
    isBot: false,
    isHost: true,
    connected: true,
    purseRemaining: settings.startingPurse,
    squad: [],
    passedCurrent: false,
  };

  const state: AuctionRoomState = {
    roomCode: code,
    roomName: params.roomName.trim() || `${settings.format} Champions Auction`,
    hostTeamId: hostTeam.id,
    settings,
    stage: 'LOBBY',
    pausedByTeamId: null,
    teams: [hostTeam],
    currentPlayer: null,
    currentIndex: -1,
    totalPoolCount: pool.length,
    upcomingPlayers: pool.slice(0, 7),
    currentBid: 0,
    leadingTeamId: null,
    leadingTeamName: null,
    timerEndsAt: null,
    timerRemainingMs: settings.initialTimerSeconds * 1000,
    roundNumber: 1,
    bidHistory: [],
    soldHistory: [],
    unsoldPlayers: [],
    tradeOffers: [],
    chat: [
      {
        id: makeId('sys'),
        senderId: 'system',
        senderName: 'Auctioneer',
        senderColor: '#e8c547',
        text: `Room ${code} created for ${settings.format} (${pool.length.toLocaleString()} real men's cricketers loaded across Tiers S to F).`,
        timestamp: Date.now(),
        type: 'system',
      },
    ],
  };

  const internal: InternalRoom = {
    state,
    pool,
    preBids: new Map(),
    botCeilings: new Map(),
    botNextBidAt: 0,
    lastProxyAt: 0,
    revealEndsAt: null,
  };

  rooms.set(code, internal);
  return sanitizeState(internal);
}

export function joinRoom(params: {
  roomCode: string;
  managerName: string;
  teamId: string;
}): { state: AuctionRoomState; error?: string } {
  const code = params.roomCode.trim().toUpperCase();
  const room = rooms.get(code);
  if (!room) {
    return { state: null as never, error: `Room "${code}" not found.` };
  }

  const existing = room.state.teams.find((t) => t.id === params.teamId);
  if (existing) {
    existing.connected = true;
    if (params.managerName.trim()) {
      existing.name = params.managerName.trim();
      existing.shortCode = makeShortCode(existing.name);
    }
    broadcast(room);
    return { state: sanitizeState(room) };
  }

  if (room.state.teams.length >= room.state.settings.maxTeams) {
    return {
      state: null as never,
      error: `Room is full (max ${room.state.settings.maxTeams} competing franchises).`,
    };
  }

  const color = TEAM_COLORS[room.state.teams.length % TEAM_COLORS.length];
  const name = params.managerName.trim() || `Team ${room.state.teams.length + 1}`;
  const team: TeamState = {
    id: params.teamId,
    name,
    shortCode: makeShortCode(name),
    color,
    isBot: false,
    isHost: false,
    connected: true,
    purseRemaining: room.state.settings.startingPurse,
    squad: [],
    passedCurrent: false,
  };
  room.state.teams.push(team);
  pushSystemChat(room, `${team.name} joined the auction room.`);
  broadcast(room);
  return { state: sanitizeState(room) };
}

export function markDisconnected(roomCode: string, teamId: string) {
  const room = rooms.get(roomCode.toUpperCase());
  if (!room) return;
  const team = room.state.teams.find((t) => t.id === teamId);
  if (team && !team.isBot) {
    team.connected = false;
    broadcast(room);
  }
}

const BOT_NAMES = [
  'Tushar XI',
  'MissChief',
  'Gafoor 11',
  'Royal Strikers',
  'Super Kings',
  'Knight Riders',
  'Deccan Titans',
  'Apex Chargers',
  'Desert Vipers',
  'Lords Legends',
];

export function addBotTeam(roomCode: string, requesterId: string): { ok: boolean; error?: string } {
  const room = rooms.get(roomCode.toUpperCase());
  if (!room) return { ok: false, error: 'Room not found' };
  if (room.state.hostTeamId !== requesterId) return { ok: false, error: 'Only host can add AI managers' };
  if (room.state.teams.length >= room.state.settings.maxTeams) {
    return { ok: false, error: `Max ${room.state.settings.maxTeams} competing franchises reached` };
  }

  const used = new Set(room.state.teams.map((t) => t.name));
  const botName = BOT_NAMES.find((n) => !used.has(n)) || `AI Franchise ${room.state.teams.length + 1}`;
  const botTeam: TeamState = {
    id: makeId('bot'),
    name: botName,
    shortCode: makeShortCode(botName),
    color: TEAM_COLORS[room.state.teams.length % TEAM_COLORS.length],
    isBot: true,
    isHost: false,
    connected: true,
    purseRemaining: room.state.settings.startingPurse,
    squad: [],
    passedCurrent: false,
  };
  room.state.teams.push(botTeam);
  pushSystemChat(room, `AI Manager "${botTeam.name}" added to the auction table.`);
  broadcast(room);
  return { ok: true };
}

export function removeTeam(roomCode: string, requesterId: string, targetId: string): { ok: boolean; error?: string } {
  const room = rooms.get(roomCode.toUpperCase());
  if (!room) return { ok: false, error: 'Room not found' };
  if (room.state.hostTeamId !== requesterId) return { ok: false, error: 'Only host can remove teams' };
  if (targetId === room.state.hostTeamId) return { ok: false, error: 'Cannot remove host' };
  const idx = room.state.teams.findIndex((t) => t.id === targetId);
  if (idx < 0) return { ok: false, error: 'Team not found' };
  const [removed] = room.state.teams.splice(idx, 1);
  if (room.state.leadingTeamId === targetId) {
    room.state.leadingTeamId = null;
    room.state.leadingTeamName = null;
  }
  pushSystemChat(room, `${removed.name} left the table.`);
  broadcast(room);
  return { ok: true };
}

export function updateRoomSettings(
  roomCode: string,
  requesterId: string,
  patch: Partial<RoomSettings>
): { ok: boolean; error?: string } {
  const room = rooms.get(roomCode.toUpperCase());
  if (!room) return { ok: false, error: 'Room not found' };
  if (room.state.hostTeamId !== requesterId) return { ok: false, error: 'Only host can edit settings' };
  if (room.state.stage !== 'LOBBY') return { ok: false, error: 'Settings can only be changed in Lobby' };

  const nextSettings = normalizeSettings(room.state.settings, patch);
  if (room.state.teams.length > nextSettings.maxTeams) {
    return {
      ok: false,
      error: `Cannot lower max teams to ${nextSettings.maxTeams}; ${room.state.teams.length} teams are already in the room.`,
    };
  }
  room.state.settings = nextSettings;
  room.pool = buildAuctionPool(nextSettings.format, nextSettings);
  room.state.totalPoolCount = room.pool.length;
  room.state.upcomingPlayers = room.pool.slice(0, 7);
  for (const t of room.state.teams) {
    t.purseRemaining = nextSettings.startingPurse;
  }
  pushSystemChat(
    room,
    `Room settings updated: ${nextSettings.format} | Purse ${formatLakhs(nextSettings.startingPurse)} | Pool ${room.pool.length.toLocaleString()} players.`
  );
  broadcast(room);
  return { ok: true };
}

export function setPreBidWatch(
  roomCode: string,
  teamId: string,
  watch: PreBidWatch | null,
  removePlayerId?: string
): { ok: boolean; error?: string } {
  const room = rooms.get(roomCode.toUpperCase());
  if (!room) return { ok: false, error: 'Room not found' };
  const team = room.state.teams.find((t) => t.id === teamId);
  if (!team) return { ok: false, error: 'Team not found' };

  if (!room.preBids.has(teamId)) room.preBids.set(teamId, new Map());
  const map = room.preBids.get(teamId)!;

  if (removePlayerId) {
    map.delete(removePlayerId);
    return { ok: true };
  }
  if (!watch) return { ok: false, error: 'Invalid pre-bid payload' };

  const player = getPlayerById(room.state.settings.format, watch.playerId);
  if (!player) return { ok: false, error: 'Player not found' };

  const initialBid = Math.max(player.basePrice, Math.round(watch.initialBid));
  const maxAutoBid = Math.max(initialBid, Math.round(watch.maxAutoBid || initialBid));
  if (initialBid > getMaxAllowedBid(team, room.state.settings)) {
    return { ok: false, error: 'Initial bid exceeds your max allowable bid (purse reserve rule).' };
  }
  map.set(watch.playerId, { playerId: watch.playerId, initialBid, maxAutoBid });
  return { ok: true };
}

export function nominatePlayer(
  roomCode: string,
  requesterId: string,
  playerId: string
): { ok: boolean; error?: string } {
  const room = rooms.get(roomCode.toUpperCase());
  if (!room) return { ok: false, error: 'Room not found' };
  if (room.state.hostTeamId !== requesterId) {
    return { ok: false, error: 'Only the room host can nominate players.' };
  }
  const player = getPlayerById(room.state.settings.format, playerId);
  if (!player) return { ok: false, error: 'Player not found.' };

  if (room.state.soldHistory.some((s) => s.player.id === playerId)) {
    return { ok: false, error: `${player.name} is already sold!` };
  }
  if (room.state.currentPlayer?.id === playerId) {
    return { ok: false, error: `${player.name} is already on the block!` };
  }

  // Remove if already later in pool, and insert right after currentIndex
  const existingIdx = room.pool.findIndex((p, i) => i > room.state.currentIndex && p.id === playerId);
  if (existingIdx >= 0) {
    room.pool.splice(existingIdx, 1);
  } else {
    room.state.totalPoolCount += 1;
  }
  const insertPos = Math.max(0, room.state.currentIndex + 1);
  room.pool.splice(insertPos, 0, player);

  const team = room.state.teams.find((t) => t.id === requesterId);
  pushSystemChat(room, `${team?.name || 'Host'} nominated ${player.name} (${player.tier}-Tier, Base ${formatLakhs(player.basePrice)}) next on the block!`);
  broadcast(room);
  return { ok: true };
}

function computeBotCeilings(room: InternalRoom, player: Player) {
  room.botCeilings.clear();
  for (const t of room.state.teams) {
    if (!t.isBot) continue;
    const maxAllowed = getMaxAllowedBid(t, room.state.settings);
    if (maxAllowed < player.basePrice || t.squad.length >= room.state.settings.maxSquadSize) {
      room.botCeilings.set(t.id, 0);
      continue;
    }
    // Fair valuation curve based on OVR (32..99) + squad need
    const purScale = room.state.settings.startingPurse / 10000; // relative to ₹100 Cr
    const ovr = player.ovr;
    let fair = player.basePrice;
    if (ovr >= 92) fair = 950 + (ovr - 92) * 180;
    else if (ovr >= 88) fair = 550 + (ovr - 88) * 110;
    else if (ovr >= 80) fair = 260 + (ovr - 80) * 45;
    else if (ovr >= 70) fair = 120 + (ovr - 70) * 18;
    else if (ovr >= 60) fair = 55 + (ovr - 60) * 7;
    else if (ovr >= 50) fair = 20 + (ovr - 50) * 3;
    else fair = 10;

    // Role need multiplier
    const sameRoleCount = t.squad.filter((s) => s.player.role === player.role).length;
    const roleFactor = sameRoleCount >= 4 ? 0.55 : sameRoleCount === 0 ? 1.2 : 1.0;

    // Random personality variance (0.65x to 1.4x) and occasional pass on low tiers
    const passRoll = Math.random();
    if ((player.tier === 'F' && passRoll < 0.65) || (player.tier === 'D' && passRoll < 0.35)) {
      room.botCeilings.set(t.id, 0);
      continue;
    }

    const jitter = 0.65 + Math.random() * 0.75;
    const ceiling = Math.min(maxAllowed, Math.round(fair * purScale * roleFactor * jitter));
    // Round to nearest 5L
    const rounded = Math.floor(ceiling / 5) * 5;
    room.botCeilings.set(t.id, rounded >= player.basePrice ? rounded : 0);
  }
  room.botNextBidAt = Date.now() + 1400 + Math.floor(Math.random() * 1400);
}

function advanceToNextPlayer(room: InternalRoom) {
  const s = room.state;
  const nextIdx = s.currentIndex + 1;
  if (nextIdx >= room.pool.length) {
    const anyNeedsMin = s.teams.some((t) => t.squad.length < s.settings.minSquadSize);
    if (anyNeedsMin && s.unsoldPlayers.length > 0) {
      const rePool = [...s.unsoldPlayers];
      s.unsoldPlayers = [];
      s.roundNumber += 1;
      room.pool = rePool;
      s.currentIndex = -1;
      s.totalPoolCount = rePool.length;
      pushSystemChat(
        room,
        `⚡ Accelerated Round ${s.roundNumber} auto-started (${rePool.length} unsold cricketers) so all teams can complete their Playing XI!`
      );
      advanceToNextPlayer(room);
      return;
    }
    s.stage = 'COMPLETED';
    s.currentPlayer = null;
    s.timerEndsAt = null;
    pushSystemChat(room, `Auction Round ${s.roundNumber} completed!`);
    broadcast(room);
    return;
  }

  // Check if all teams have full squads
  const anySlotLeft = s.teams.some((t) => t.squad.length < s.settings.maxSquadSize);
  if (!anySlotLeft) {
    s.stage = 'COMPLETED';
    s.currentPlayer = null;
    s.timerEndsAt = null;
    pushSystemChat(room, 'All franchises have completed their squads! Auction complete.');
    broadcast(room);
    return;
  }

  const player = room.pool[nextIdx];
  s.currentIndex = nextIdx;
  s.currentPlayer = player;
  s.currentBid = 0;
  s.leadingTeamId = null;
  s.leadingTeamName = null;
  s.bidHistory = [];
  s.lastRevealMessage = undefined;
  s.stage = 'INITIAL_BIDDING';
  s.timerEndsAt = Date.now() + s.settings.initialTimerSeconds * 1000;
  for (const t of s.teams) t.passedCurrent = false;

  computeBotCeilings(room, player);

  // Check if any manager placed a Pre-Auction Initial Bid on this player
  let topPreBidder: { team: TeamState; watch: PreBidWatch } | null = null;
  for (const t of s.teams) {
    const watch = room.preBids.get(t.id)?.get(player.id);
    if (!watch) continue;
    const maxAllowed = getMaxAllowedBid(t, s.settings);
    if (watch.initialBid <= maxAllowed && watch.initialBid >= player.basePrice) {
      if (!topPreBidder || watch.initialBid > topPreBidder.watch.initialBid) {
        topPreBidder = { team: t, watch };
      }
    }
  }

  if (topPreBidder) {
    applyBid(room, topPreBidder.team, topPreBidder.watch.initialBid, true, true);
  }

  broadcast(room);
}

export function startAuction(roomCode: string, requesterId: string): { ok: boolean; error?: string } {
  const room = rooms.get(roomCode.toUpperCase());
  if (!room) return { ok: false, error: 'Room not found' };
  if (room.state.hostTeamId !== requesterId) return { ok: false, error: 'Only host can start' };
  if (room.state.stage !== 'LOBBY') return { ok: false, error: 'Auction already started' };
  if (room.pool.length === 0) return { ok: false, error: 'Player pool is empty' };

  pushSystemChat(room, `🔨 The ${room.state.settings.format} Mega Auction has begun! Initial Bidding open.`);
  advanceToNextPlayer(room);
  return { ok: true };
}

export function pauseAuction(roomCode: string, requesterId: string): { ok: boolean; error?: string } {
  const room = rooms.get(roomCode.toUpperCase());
  if (!room) return { ok: false, error: 'Room not found' };
  if (room.state.hostTeamId !== requesterId) {
    return { ok: false, error: 'Only the room host can pause the auction.' };
  }
  const s = room.state;
  if (s.stage !== 'INITIAL_BIDDING' && s.stage !== 'LIVE_BIDDING') {
    return { ok: false, error: 'Cannot pause in current stage' };
  }
  const team = s.teams.find((t) => t.id === requesterId);
  s.previousStage = s.stage;
  s.timerRemainingMs = s.timerEndsAt ? Math.max(1000, s.timerEndsAt - Date.now()) : s.settings.bidTimerSeconds * 1000;
  s.timerEndsAt = null;
  s.stage = 'PAUSED';
  s.pausedByTeamId = requesterId;
  pushSystemChat(room, `⏸️ Auction paused by Host (${team?.name || 'Host'}).`);
  broadcast(room);
  return { ok: true };
}

export function resumeAuction(roomCode: string, requesterId: string): { ok: boolean; error?: string } {
  const room = rooms.get(roomCode.toUpperCase());
  if (!room) return { ok: false, error: 'Room not found' };
  const s = room.state;
  if (s.hostTeamId !== requesterId) {
    return { ok: false, error: 'Only the room host can resume the auction.' };
  }
  if (s.stage !== 'PAUSED') return { ok: false, error: 'Auction is not paused' };
  s.stage = s.previousStage || 'LIVE_BIDDING';
  s.timerEndsAt = Date.now() + Math.max(3000, s.timerRemainingMs);
  s.pausedByTeamId = null;
  pushSystemChat(room, '▶️ Auction resumed by Host.');
  broadcast(room);
  return { ok: true };
}

export function endAuction(roomCode: string, requesterId: string): { ok: boolean; error?: string } {
  const room = rooms.get(roomCode.toUpperCase());
  if (!room) return { ok: false, error: 'Room not found' };
  const s = room.state;
  if (s.hostTeamId !== requesterId) {
    return { ok: false, error: 'Only the room host can end the auction.' };
  }
  if (s.stage === 'COMPLETED') {
    return { ok: false, error: 'Auction is already completed.' };
  }
  s.stage = 'COMPLETED';
  s.currentPlayer = null;
  s.currentBid = 0;
  s.leadingTeamId = null;
  s.leadingTeamName = null;
  s.timerEndsAt = null;
  s.timerRemainingMs = 0;
  s.pausedByTeamId = null;
  room.revealEndsAt = null;
  pushSystemChat(room, '🏁 Auction ended by Host! Check Squads, Trade Desk & XI Power Rankings.');
  broadcast(room);
  return { ok: true };
}

export function getMinNextBid(player: Player, currentBid: number): number {
  if (currentBid <= 0) return player.basePrice;
  if (currentBid < 100) return currentBid + 5; // +₹5L below ₹1 Cr
  if (currentBid < 500) return currentBid + 10; // +₹10L from ₹1–5 Cr
  return currentBid + 25; // +₹25L above ₹5 Cr
}

function applyBid(
  room: InternalRoom,
  team: TeamState,
  amount: number,
  isInitial: boolean,
  isAutoProxy = false
) {
  const s = room.state;
  const wasInitial = s.currentBid === 0;
  s.currentBid = amount;
  s.leadingTeamId = team.id;
  s.leadingTeamName = team.name;
  s.stage = 'LIVE_BIDDING';
  s.timerEndsAt = Date.now() + s.settings.bidTimerSeconds * 1000;
  team.passedCurrent = false;

  const entry: BidEntry = {
    id: makeId('bid'),
    teamId: team.id,
    teamName: team.name,
    teamColor: team.color,
    amount,
    isInitial: wasInitial || isInitial,
    isAutoProxy,
    timestamp: Date.now(),
  };
  s.bidHistory.unshift(entry);
  if (s.bidHistory.length > 30) s.bidHistory.pop();

  room.lastProxyAt = Date.now();
  room.botNextBidAt = Date.now() + 1100 + Math.floor(Math.random() * 1400);
}

export function placeBid(
  roomCode: string,
  teamId: string,
  amountLakhs: number
): { ok: boolean; error?: string } {
  const room = rooms.get(roomCode.toUpperCase());
  if (!room) return { ok: false, error: 'Room not found' };
  const s = room.state;
  if (s.stage !== 'INITIAL_BIDDING' && s.stage !== 'LIVE_BIDDING') {
    return { ok: false, error: 'Bidding is not active right now.' };
  }
  const player = s.currentPlayer;
  if (!player) return { ok: false, error: 'No player on block.' };

  const team = s.teams.find((t) => t.id === teamId);
  if (!team) return { ok: false, error: 'Team not found.' };
  if (s.leadingTeamId === team.id) return { ok: false, error: 'You are already leading!' };
  if (team.squad.length >= s.settings.maxSquadSize) return { ok: false, error: 'Your squad is full.' };

  const minRequired = getMinNextBid(player, s.currentBid);
  const rounded = Math.round(amountLakhs);
  if (rounded < minRequired) {
    return { ok: false, error: `Minimum valid bid is ${formatLakhs(minRequired)}.` };
  }

  const maxAllowed = getMaxAllowedBid(team, s.settings);
  if (rounded > maxAllowed) {
    return {
      ok: false,
      error: `Exceeds your max bid (${formatLakhs(maxAllowed)}) after reserving ₹10L per remaining slot.`,
    };
  }

  const isInitial = s.currentBid === 0;
  applyBid(room, team, rounded, isInitial, false);
  broadcast(room);
  return { ok: true };
}

export function passCurrentPlayer(roomCode: string, teamId: string): { ok: boolean; error?: string } {
  const room = rooms.get(roomCode.toUpperCase());
  if (!room) return { ok: false, error: 'Room not found' };
  const s = room.state;
  if (s.stage !== 'INITIAL_BIDDING' && s.stage !== 'LIVE_BIDDING') {
    return { ok: false, error: 'Cannot pass now' };
  }
  if (s.leadingTeamId === teamId) {
    return { ok: false, error: 'Cannot pass while leading the bid' };
  }
  const team = s.teams.find((t) => t.id === teamId);
  if (!team) return { ok: false, error: 'Team not found' };

  team.passedCurrent = true;

  // If still in INITIAL_BIDDING (no bids yet) and all connected humans passed (and bots have 0 ceiling), fast-unsold!
  const activeHumans = s.teams.filter((t) => !t.isBot && t.connected && t.squad.length < s.settings.maxSquadSize);
  const allHumansPassed = activeHumans.length > 0 && activeHumans.every((t) => t.passedCurrent);
  const anyBotInterested = s.teams.some(
    (t) => t.isBot && (room.botCeilings.get(t.id) || 0) >= (s.currentPlayer?.basePrice || 10)
  );

  if (s.stage === 'INITIAL_BIDDING' && allHumansPassed && !anyBotInterested) {
    finalizeCurrentPlayer(room);
    return { ok: true };
  }

  // If in LIVE_BIDDING and every other active human passed & bots are capped, speed up timer to 2s!
  const otherHumansActive = activeHumans.filter((t) => t.id !== s.leadingTeamId && !t.passedCurrent);
  const botsCanStillBid = s.teams.some(
    (t) =>
      t.isBot &&
      t.id !== s.leadingTeamId &&
      (room.botCeilings.get(t.id) || 0) >= getMinNextBid(s.currentPlayer!, s.currentBid)
  );
  if (s.stage === 'LIVE_BIDDING' && otherHumansActive.length === 0 && !botsCanStillBid) {
    if (s.timerEndsAt && s.timerEndsAt - Date.now() > 2200) {
      s.timerEndsAt = Date.now() + 2000;
    }
  }

  broadcast(room);
  return { ok: true };
}

export function forceHammerNow(roomCode: string, requesterId: string): { ok: boolean; error?: string } {
  const room = rooms.get(roomCode.toUpperCase());
  if (!room) return { ok: false, error: 'Room not found' };
  if (room.state.hostTeamId !== requesterId) return { ok: false, error: 'Only host can force hammer' };
  if (room.state.stage !== 'INITIAL_BIDDING' && room.state.stage !== 'LIVE_BIDDING') {
    return { ok: false, error: 'No active player on block' };
  }
  finalizeCurrentPlayer(room);
  return { ok: true };
}

export function reauctionUnsold(roomCode: string, requesterId: string): { ok: boolean; error?: string } {
  const room = rooms.get(roomCode.toUpperCase());
  if (!room) return { ok: false, error: 'Room not found' };
  if (room.state.hostTeamId !== requesterId) return { ok: false, error: 'Only host can trigger accelerated round' };
  if (room.state.unsoldPlayers.length === 0) return { ok: false, error: 'No unsold players to re-auction' };

  const rePool = [...room.state.unsoldPlayers];
  room.state.unsoldPlayers = [];
  room.state.roundNumber += 1;
  room.pool = rePool;
  room.state.currentIndex = -1;
  room.state.totalPoolCount = rePool.length;
  pushSystemChat(room, `⚡ Accelerated Round ${room.state.roundNumber} started with ${rePool.length} unsold players!`);
  advanceToNextPlayer(room);
  return { ok: true };
}

function finalizeCurrentPlayer(room: InternalRoom) {
  const s = room.state;
  const player = s.currentPlayer;
  if (!player) return;

  if (s.leadingTeamId && s.currentBid > 0) {
    const winner = s.teams.find((t) => t.id === s.leadingTeamId);
    if (winner) {
      winner.purseRemaining = Math.max(0, winner.purseRemaining - s.currentBid);
      const record: SoldPlayerRecord = {
        player,
        soldPrice: s.currentBid,
        soldAt: Date.now(),
        teamId: winner.id,
        teamName: winner.name,
        round: s.roundNumber,
      };
      winner.squad.push(record);
      s.soldHistory.unshift(record);
      s.stage = 'SOLD_REVEAL';
      s.timerEndsAt = null;
      s.lastRevealMessage = `SOLD to ${winner.name} for ${formatLakhs(s.currentBid)}!`;
      pushSystemChat(room, `🔨 SOLD! ${player.name} (${player.country}) -> ${winner.name} for ${formatLakhs(s.currentBid)}.`);
      room.revealEndsAt = Date.now() + 2800;
      broadcast(room);
      return;
    }
  }

  s.unsoldPlayers.push(player);
  s.stage = 'UNSOLD_REVEAL';
  s.timerEndsAt = null;
  s.lastRevealMessage = `${player.name} went UNSOLD`;
  pushSystemChat(room, `❌ UNSOLD: ${player.name} (${formatLakhs(player.basePrice)} base).`);
  room.revealEndsAt = Date.now() + 1800;
  broadcast(room);
}

function executeTrade(room: InternalRoom, offer: TradeOffer): { ok: boolean; error?: string } {
  const s = room.state;
  const fromTeam = s.teams.find((t) => t.id === offer.fromTeamId);
  const toTeam = s.teams.find((t) => t.id === offer.toTeamId);
  if (!fromTeam || !toTeam) return { ok: false, error: 'One of the franchises is no longer in the room.' };

  const offeredRecords = offer.offeredPlayerIds
    .map((pid) => fromTeam.squad.find((r) => r.player.id === pid))
    .filter((r): r is SoldPlayerRecord => Boolean(r));
  const requestedRecords = offer.requestedPlayerIds
    .map((pid) => toTeam.squad.find((r) => r.player.id === pid))
    .filter((r): r is SoldPlayerRecord => Boolean(r));

  if (
    offeredRecords.length !== offer.offeredPlayerIds.length ||
    requestedRecords.length !== offer.requestedPlayerIds.length
  ) {
    return { ok: false, error: 'Selected players are no longer owned by those franchises.' };
  }

  const newFromSize = fromTeam.squad.length - offeredRecords.length + requestedRecords.length;
  const newToSize = toTeam.squad.length - requestedRecords.length + offeredRecords.length;
  if (newFromSize > s.settings.maxSquadSize || newToSize > s.settings.maxSquadSize) {
    return { ok: false, error: `Trade exceeds max squad size (${s.settings.maxSquadSize}).` };
  }

  const netCashToRecipient = offer.cashFromProposer - offer.cashFromRecipient;
  const newFromPurse = fromTeam.purseRemaining - netCashToRecipient;
  const newToPurse = toTeam.purseRemaining + netCashToRecipient;

  const fromMinReserve =
    s.stage === 'COMPLETED' ? 0 : Math.max(0, s.settings.minSquadSize - newFromSize) * 10;
  const toMinReserve =
    s.stage === 'COMPLETED' ? 0 : Math.max(0, s.settings.minSquadSize - newToSize) * 10;

  if (newFromPurse < fromMinReserve) {
    return {
      ok: false,
      error: `${fromTeam.name} lacks purse after reserving ₹10L per remaining mandatory slot.`,
    };
  }
  if (newToPurse < toMinReserve) {
    return {
      ok: false,
      error: `${toTeam.name} lacks purse after reserving ₹10L per remaining mandatory slot.`,
    };
  }

  // Perform swap
  const offeredSet = new Set(offer.offeredPlayerIds);
  const requestedSet = new Set(offer.requestedPlayerIds);
  fromTeam.squad = fromTeam.squad.filter((r) => !offeredSet.has(r.player.id));
  toTeam.squad = toTeam.squad.filter((r) => !requestedSet.has(r.player.id));

  for (const r of offeredRecords) {
    toTeam.squad.push({ ...r, teamId: toTeam.id, teamName: toTeam.name });
  }
  for (const r of requestedRecords) {
    fromTeam.squad.push({ ...r, teamId: fromTeam.id, teamName: fromTeam.name });
  }

  fromTeam.purseRemaining = newFromPurse;
  toTeam.purseRemaining = newToPurse;
  offer.status = 'ACCEPTED';

  // Cancel any other pending offers involving swapped players
  const allSwapped = new Set([...offer.offeredPlayerIds, ...offer.requestedPlayerIds]);
  for (const other of s.tradeOffers) {
    if (other.id !== offer.id && other.status === 'PENDING') {
      if (
        other.offeredPlayerIds.some((id) => allSwapped.has(id)) ||
        other.requestedPlayerIds.some((id) => allSwapped.has(id))
      ) {
        other.status = 'CANCELLED';
      }
    }
  }

  const outNames = offeredRecords.map((r) => r.player.name).join(', ') || 'None';
  const inNames = requestedRecords.map((r) => r.player.name).join(', ') || 'None';
  const cashDesc =
    netCashToRecipient > 0
      ? ` + ${formatLakhs(netCashToRecipient)} to ${toTeam.name}`
      : netCashToRecipient < 0
        ? ` + ${formatLakhs(-netCashToRecipient)} to ${fromTeam.name}`
        : '';

  pushSystemChat(
    room,
    `🤝 TRADE COMPLETED! ${fromTeam.name} sent [${outNames}] ↔ ${toTeam.name} sent [${inNames}]${cashDesc}.`
  );
  broadcast(room);
  return { ok: true };
}

function botShouldAcceptTrade(
  bot: TeamState,
  offeredToBot: SoldPlayerRecord[],
  requestedFromBot: SoldPlayerRecord[],
  netCashToBot: number
): boolean {
  const valOf = (records: SoldPlayerRecord[]) =>
    records.reduce((acc, r) => acc + r.player.ovr * 5 + getPlayerStarBonus(r.player.ovr, r.player.tier), 0);

  const incomingVal = valOf(offeredToBot) + netCashToBot * 0.65;
  const outgoingVal = valOf(requestedFromBot);
  return incomingVal >= outgoingVal * 0.95;
}

export function proposeTrade(
  roomCode: string,
  fromTeamId: string,
  payload: {
    toTeamId: string;
    offeredPlayerIds: string[];
    requestedPlayerIds: string[];
    cashFromProposer: number;
    cashFromRecipient: number;
    note?: string;
  }
): { ok: boolean; error?: string } {
  const room = rooms.get(roomCode.toUpperCase());
  if (!room) return { ok: false, error: 'Room not found' };
  const s = room.state;
  if (s.stage !== 'PAUSED' && s.stage !== 'COMPLETED') {
    return { ok: false, error: 'Pause the auction first before trading players.' };
  }

  const fromTeam = s.teams.find((t) => t.id === fromTeamId);
  const toTeam = s.teams.find((t) => t.id === payload.toTeamId);
  if (!fromTeam || !toTeam) return { ok: false, error: 'Invalid franchise selected.' };
  if (fromTeam.id === toTeam.id) return { ok: false, error: 'Cannot trade with yourself.' };

  const offeredIds = Array.from(new Set(payload.offeredPlayerIds || []));
  const requestedIds = Array.from(new Set(payload.requestedPlayerIds || []));
  if (offeredIds.length === 0 && requestedIds.length === 0) {
    return { ok: false, error: 'Select at least one player to swap.' };
  }

  const cashFromProposer = Math.max(0, Math.round(Number(payload.cashFromProposer) || 0));
  const cashFromRecipient = Math.max(0, Math.round(Number(payload.cashFromRecipient) || 0));

  const offeredRecords = offeredIds
    .map((pid) => fromTeam.squad.find((r) => r.player.id === pid))
    .filter((r): r is SoldPlayerRecord => Boolean(r));
  const requestedRecords = requestedIds
    .map((pid) => toTeam.squad.find((r) => r.player.id === pid))
    .filter((r): r is SoldPlayerRecord => Boolean(r));

  if (offeredRecords.length !== offeredIds.length || requestedRecords.length !== requestedIds.length) {
    return { ok: false, error: 'One or more selected players are not in the squads.' };
  }

  const newFromSize = fromTeam.squad.length - offeredRecords.length + requestedRecords.length;
  const newToSize = toTeam.squad.length - requestedRecords.length + offeredRecords.length;
  if (newFromSize > s.settings.maxSquadSize || newToSize > s.settings.maxSquadSize) {
    return { ok: false, error: `Squad size cannot exceed ${s.settings.maxSquadSize}.` };
  }

  const netCashToRecipient = cashFromProposer - cashFromRecipient;
  if (fromTeam.purseRemaining - netCashToRecipient < 0 || toTeam.purseRemaining + netCashToRecipient < 0) {
    return { ok: false, error: 'Insufficient purse for the requested cash adjustment.' };
  }

  const offer: TradeOffer = {
    id: makeId('trd'),
    fromTeamId: fromTeam.id,
    fromTeamName: fromTeam.name,
    toTeamId: toTeam.id,
    toTeamName: toTeam.name,
    offeredPlayerIds: offeredIds,
    requestedPlayerIds: requestedIds,
    cashFromProposer,
    cashFromRecipient,
    status: 'PENDING',
    createdAt: Date.now(),
    note: payload.note?.trim().slice(0, 140),
  };

  s.tradeOffers.unshift(offer);
  if (s.tradeOffers.length > 30) s.tradeOffers.pop();

  if (toTeam.isBot) {
    if (botShouldAcceptTrade(toTeam, offeredRecords, requestedRecords, netCashToRecipient)) {
      return executeTrade(room, offer);
    } else {
      offer.status = 'REJECTED';
      pushSystemChat(
        room,
        `🤖 ${toTeam.name} declined trade from ${fromTeam.name} (offer needs higher OVR return or more cash).`
      );
      broadcast(room);
      return { ok: true };
    }
  }

  pushSystemChat(
    room,
    `📩 ${fromTeam.name} sent a Trade Offer to ${toTeam.name}! Open the Trade Desk to review.`
  );
  broadcast(room);
  return { ok: true };
}

export function respondTrade(
  roomCode: string,
  responderId: string,
  tradeId: string,
  accept: boolean
): { ok: boolean; error?: string } {
  const room = rooms.get(roomCode.toUpperCase());
  if (!room) return { ok: false, error: 'Room not found' };
  const s = room.state;
  const offer = s.tradeOffers.find((o) => o.id === tradeId);
  if (!offer) return { ok: false, error: 'Trade offer not found.' };
  if (offer.toTeamId !== responderId) return { ok: false, error: 'Only the recipient can respond.' };
  if (offer.status !== 'PENDING') return { ok: false, error: 'Trade offer is no longer pending.' };
  if (s.stage !== 'PAUSED' && s.stage !== 'COMPLETED') {
    return { ok: false, error: 'Pause the auction before completing a trade.' };
  }

  if (!accept) {
    offer.status = 'REJECTED';
    pushSystemChat(room, `❌ ${offer.toTeamName} rejected trade offer from ${offer.fromTeamName}.`);
    broadcast(room);
    return { ok: true };
  }

  return executeTrade(room, offer);
}

export function cancelTrade(
  roomCode: string,
  requesterId: string,
  tradeId: string
): { ok: boolean; error?: string } {
  const room = rooms.get(roomCode.toUpperCase());
  if (!room) return { ok: false, error: 'Room not found' };
  const offer = room.state.tradeOffers.find((o) => o.id === tradeId);
  if (!offer) return { ok: false, error: 'Trade offer not found.' };
  if (offer.fromTeamId !== requesterId) return { ok: false, error: 'Only proposer can cancel.' };
  if (offer.status !== 'PENDING') return { ok: false, error: 'Trade is not pending.' };
  offer.status = 'CANCELLED';
  broadcast(room);
  return { ok: true };
}

export function addChatMessage(roomCode: string, teamId: string, text: string) {
  const room = rooms.get(roomCode.toUpperCase());
  if (!room) return;
  const trimmed = text.trim().slice(0, 300);
  if (!trimmed) return;
  const team = room.state.teams.find((t) => t.id === teamId);
  if (!team) return;
  const msg: ChatMessage = {
    id: makeId('msg'),
    senderId: team.id,
    senderName: team.name,
    senderColor: team.color,
    text: trimmed,
    timestamp: Date.now(),
    type: 'chat',
  };
  room.state.chat.push(msg);
  if (room.state.chat.length > 80) room.state.chat.shift();
  broadcast(room);
}

function pushSystemChat(room: InternalRoom, text: string) {
  room.state.chat.push({
    id: makeId('sys'),
    senderId: 'system',
    senderName: 'Auctioneer',
    senderColor: '#e8c547',
    text,
    timestamp: Date.now(),
    type: 'system',
  });
  if (room.state.chat.length > 80) room.state.chat.shift();
}

function processProxyAndBots(room: InternalRoom, now: number) {
  const s = room.state;
  const player = s.currentPlayer;
  if (!player) return;
  if (s.stage !== 'INITIAL_BIDDING' && s.stage !== 'LIVE_BIDDING') return;

  // 1. Proxy auto-bids (human managers who set a maxAutoBid in advance)
  if (s.settings.allowProxyAutoBid && now - room.lastProxyAt >= 650) {
    const minReq = getMinNextBid(player, s.currentBid);
    let bestProxyTeam: TeamState | null = null;
    for (const t of s.teams) {
      if (t.isBot || t.id === s.leadingTeamId || t.passedCurrent) continue;
      if (t.squad.length >= s.settings.maxSquadSize) continue;
      const watch = room.preBids.get(t.id)?.get(player.id);
      if (!watch) continue;
      const maxAllowed = Math.min(watch.maxAutoBid, getMaxAllowedBid(t, s.settings));
      if (maxAllowed >= minReq) {
        bestProxyTeam = t;
        break;
      }
    }
    if (bestProxyTeam) {
      applyBid(room, bestProxyTeam, minReq, s.currentBid === 0, true);
      broadcast(room);
      return;
    }
  }

  // 2. AI Bot bids
  if (now >= room.botNextBidAt) {
    const minReq = getMinNextBid(player, s.currentBid);
    const eligibleBots = s.teams.filter((t) => {
      if (!t.isBot || t.id === s.leadingTeamId) return false;
      if (t.squad.length >= s.settings.maxSquadSize) return false;
      const ceiling = room.botCeilings.get(t.id) || 0;
      const maxAllowed = getMaxAllowedBid(t, s.settings);
      return ceiling >= minReq && maxAllowed >= minReq;
    });

    if (eligibleBots.length > 0) {
      const chosen = eligibleBots[Math.floor(Math.random() * eligibleBots.length)];
      applyBid(room, chosen, minReq, s.currentBid === 0, false);
      broadcast(room);
    } else {
      room.botNextBidAt = now + 5000; // no bot wants to bid further on this player
    }
  }
}

export function startAuctionTickLoop() {
  setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      const s = room.state;
      if (s.stage === 'SOLD_REVEAL' || s.stage === 'UNSOLD_REVEAL') {
        if (room.revealEndsAt && now >= room.revealEndsAt) {
          room.revealEndsAt = null;
          advanceToNextPlayer(room);
        }
        continue;
      }

      if (s.stage === 'INITIAL_BIDDING' || s.stage === 'LIVE_BIDDING') {
        if (s.timerEndsAt && now >= s.timerEndsAt) {
          finalizeCurrentPlayer(room);
        } else {
          processProxyAndBots(room, now);
        }
      }
    }
  }, 250);
}
