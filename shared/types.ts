export type CricketFormat = 'TEST' | 'ODI' | 'T20I';

export type PlayerRole = 'BAT' | 'BOWL' | 'AR' | 'WK';

export type QualityTier = 'S' | 'A' | 'B' | 'C' | 'D' | 'F';

export interface Player {
  id: string;
  name: string;
  country: string;
  format: CricketFormat;
  role: PlayerRole;
  span: string;
  matches: number;
  innings: number;
  runs: number;
  battingAvg: number;
  strikeRate: number;
  highScore: string;
  hundreds: number;
  fifties: number;
  wickets: number;
  bowlingAvg: number;
  economy: number;
  bestBowling: string;
  fiveWickets: number;
  catches: number;
  stumpings: number;
  ovr: number;
  tier: QualityTier;
  tierLabel: string;
  basePrice: number; // in Lakhs (e.g., 10 = ₹10L, 100 = ₹1Cr, 200 = ₹2Cr)
  set: string;
  cricinfoId?: string;
  cricbuzzId?: string;
  source: string;
}

export type PoolOrderMode =
  | 'MARQUEE_FIRST'
  | 'TIER_MIX'
  | 'WORST_TO_BEST'
  | 'RANDOM_FULL'
  | 'BY_SET';

export interface RoomSettings {
  format: CricketFormat;
  maxTeams: number; // 2 to 6 competing franchises
  poolSize: number | 'ALL'; // e.g., 100, 200, 500, or 'ALL' (auto-clamped above required slots)
  startingPurse: number; // in Lakhs (default 10000 = ₹100 Cr)
  maxSquadSize: number; // default 15
  minSquadSize: number; // default 11
  bidTimerSeconds: number; // default 12
  initialTimerSeconds: number; // default 10
  poolOrder: PoolOrderMode;
  tiersIncluded: QualityTier[];
  allowPlayerNomination: boolean;
  allowProxyAutoBid: boolean;
}

export interface SoldPlayerRecord {
  player: Player;
  soldPrice: number; // in Lakhs
  soldAt: number;
  teamId: string;
  teamName: string;
  round: number;
}

export interface TeamState {
  id: string;
  name: string;
  shortCode: string;
  color: string;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  purseRemaining: number; // in Lakhs
  squad: SoldPlayerRecord[];
  passedCurrent: boolean;
}

export type AuctionStage =
  | 'LOBBY'
  | 'INITIAL_BIDDING'
  | 'LIVE_BIDDING'
  | 'PAUSED'
  | 'SOLD_REVEAL'
  | 'UNSOLD_REVEAL'
  | 'COMPLETED';

export interface BidEntry {
  id: string;
  teamId: string;
  teamName: string;
  teamColor: string;
  amount: number; // in Lakhs
  isInitial: boolean;
  isAutoProxy?: boolean;
  timestamp: number;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  text: string;
  timestamp: number;
  type: 'chat' | 'system';
}

export interface PreBidWatch {
  playerId: string;
  initialBid: number; // in Lakhs
  maxAutoBid: number; // in Lakhs
}

export interface TradeOffer {
  id: string;
  fromTeamId: string;
  fromTeamName: string;
  toTeamId: string;
  toTeamName: string;
  offeredPlayerIds: string[];
  requestedPlayerIds: string[];
  cashFromProposer: number; // in Lakhs
  cashFromRecipient: number; // in Lakhs
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
  createdAt: number;
  note?: string;
}

export interface AuctionRoomState {
  roomCode: string;
  roomName: string;
  hostTeamId: string;
  settings: RoomSettings;
  stage: AuctionStage;
  previousStage?: AuctionStage;
  pausedByTeamId?: string | null;
  teams: TeamState[];
  currentPlayer: Player | null;
  currentIndex: number;
  totalPoolCount: number;
  upcomingPlayers: Player[];
  currentBid: number; // 0 during INITIAL_BIDDING before first bid
  leadingTeamId: string | null;
  leadingTeamName: string | null;
  timerEndsAt: number | null;
  timerRemainingMs: number;
  roundNumber: number;
  bidHistory: BidEntry[];
  soldHistory: SoldPlayerRecord[];
  unsoldPlayers: Player[];
  tradeOffers: TradeOffer[];
  chat: ChatMessage[];
  lastRevealMessage?: string;
}

export interface PublicRoomSummary {
  roomCode: string;
  roomName: string;
  format: CricketFormat;
  stage: AuctionStage;
  teamCount: number;
  maxTeams: number;
  humanCount: number;
  poolCount: number;
  startingPurse: number;
}
