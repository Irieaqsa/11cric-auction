import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import {
  ArrowLeftRight,
  Bot,
  Check,
  Copy,
  Database,
  ExternalLink,
  FastForward,
  Flag,
  Gavel,
  Hammer,
  LogOut,
  MessageSquare,
  Pause,
  Play,
  RotateCcw,
  Send,
  Shield,
  Trash2,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import type { AuctionRoomState, Player, PreBidWatch, RoomSettings, TeamState } from '../../shared/types.ts';
import {
  countryFlag,
  FORMAT_META,
  formatLakhs,
  getInitials,
  getMaxAllowedBid,
  getMinRequiredPoolSize,
  ROLE_META,
  TIER_META,
} from '../../shared/utils.ts';
import { soundEngine } from '../lib/sound.ts';
import { PlayerScoutModal } from './PlayerScoutModal.tsx';
import { SquadPowerModal } from './SquadPowerModal.tsx';
import { TradeModal } from './TradeModal.tsx';

interface FloatingReaction {
  id: string;
  teamName: string;
  emoji: string;
  leftPct: number;
}

interface Props {
  room: AuctionRoomState;
  myTeamId: string;
  countries: string[];
  preBids: PreBidWatch[];
  reactions: FloatingReaction[];
  socketConnected: boolean;
  actionError?: string;
  onLeave: () => void;
  onUpdateSettings: (patch: Partial<RoomSettings>) => void;
  onAddBot: () => void;
  onRemoveTeam: (targetTeamId: string) => void;
  onStartAuction: () => void;
  onPauseAuction: () => void;
  onResumeAuction: () => void;
  onEndAuction: () => void;
  onForceHammer: () => void;
  onReauctionUnsold: () => void;
  onNominatePlayer: (playerId: string) => void;
  onSavePreBid: (watch: PreBidWatch) => void;
  onRemovePreBid: (playerId: string) => void;
  onPlaceBid: (amountLakhs: number) => Promise<string | null>;
  onPass: () => void;
  onSendChat: (text: string) => void;
  onSendReaction: (emoji: string) => void;
  onProposeTrade: (payload: {
    toTeamId: string;
    offeredPlayerIds: string[];
    requestedPlayerIds: string[];
    cashFromProposer: number;
    cashFromRecipient: number;
    note?: string;
  }) => void;
  onRespondTrade: (tradeId: string, accept: boolean) => void;
  onCancelTrade: (tradeId: string) => void;
}

function getMinNextBidClient(player: Player, currentBid: number): number {
  if (currentBid <= 0) return player.basePrice;
  if (currentBid < 100) return currentBid + 5;
  if (currentBid < 500) return currentBid + 10;
  return currentBid + 25;
}

export const AuctionRoom: React.FC<Props> = ({
  room,
  myTeamId,
  countries,
  preBids,
  reactions,
  socketConnected,
  actionError,
  onLeave,
  onUpdateSettings,
  onAddBot,
  onRemoveTeam,
  onStartAuction,
  onPauseAuction,
  onResumeAuction,
  onEndAuction,
  onForceHammer,
  onReauctionUnsold,
  onNominatePlayer,
  onSavePreBid,
  onRemovePreBid,
  onPlaceBid,
  onPass,
  onSendChat,
  onSendReaction,
  onProposeTrade,
  onRespondTrade,
  onCancelTrade,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [muted, setMuted] = useState(soundEngine.muted);
  const [copied, setCopied] = useState(false);
  const [bidError, setBidError] = useState('');
  const [customBidInput, setCustomBidInput] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [rightTab, setRightTab] = useState<'activity' | 'squads' | 'ledger'>('activity');
  const [inspectTeamId, setInspectTeamId] = useState<string>(myTeamId);
  const [scoutOpen, setScoutOpen] = useState(false);
  const [powerOpen, setPowerOpen] = useState(false);
  const [tradeOpen, setTradeOpen] = useState(false);
  const [endModalOpen, setEndModalOpen] = useState(false);

  const prevBidRef = useRef<{ bid: number; playerId?: string; stage: string }>({
    bid: room.currentBid,
    playerId: room.currentPlayer?.id,
    stage: room.stage,
  });
  const lastUrgentSecRef = useRef<number>(-1);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const myTeam = room.teams.find((t) => t.id === myTeamId);
  const isHost = room.hostTeamId === myTeamId;
  const canPauseForTrade = isHost;
  const canResumeFromTrade = isHost;
  const pendingIncomingTrades = room.tradeOffers.filter(
    (o) => o.status === 'PENDING' && o.toTeamId === myTeamId
  ).length;

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 100);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [room.chat.length]);

  useEffect(() => {
    const prev = prevBidRef.current;
    const pid = room.currentPlayer?.id;

    if (room.stage === 'SOLD_REVEAL' && prev.stage !== 'SOLD_REVEAL') {
      soundEngine.playSoldHammer();
      if (room.leadingTeamId === myTeamId) {
        confetti({ particleCount: 70, spread: 65, origin: { y: 0.65 } });
      }
    } else if (room.stage === 'UNSOLD_REVEAL' && prev.stage !== 'UNSOLD_REVEAL') {
      soundEngine.playUnsold();
    } else if (pid === prev.playerId && room.currentBid > prev.bid) {
      if (prev.bid === 0) soundEngine.playInitialBid();
      else soundEngine.playBidTick();
    }

    prevBidRef.current = { bid: room.currentBid, playerId: pid, stage: room.stage };
  }, [room.currentBid, room.currentPlayer?.id, room.stage, room.leadingTeamId, myTeamId]);

  const timerMs = useMemo(() => {
    if (room.stage === 'PAUSED') return room.timerRemainingMs;
    if (!room.timerEndsAt) return 0;
    return Math.max(0, room.timerEndsAt - nowMs);
  }, [room.timerEndsAt, room.timerRemainingMs, room.stage, nowMs]);

  const totalClockMs =
    (room.stage === 'INITIAL_BIDDING'
      ? room.settings.initialTimerSeconds
      : room.settings.bidTimerSeconds) * 1000;
  const timerSecs = Math.ceil(timerMs / 1000);
  const timerPct = totalClockMs > 0 ? Math.min(100, Math.max(0, Math.round((timerMs / totalClockMs) * 100))) : 0;

  useEffect(() => {
    if (
      (room.stage === 'INITIAL_BIDDING' || room.stage === 'LIVE_BIDDING') &&
      timerSecs > 0 &&
      timerSecs <= 3 &&
      timerSecs !== lastUrgentSecRef.current
    ) {
      lastUrgentSecRef.current = timerSecs;
      soundEngine.playUrgentTick();
    } else if (timerSecs > 3) {
      lastUrgentSecRef.current = -1;
    }
  }, [timerSecs, room.stage]);

  const soldPlayerIds = useMemo(
    () => new Set(room.soldHistory.map((s) => s.player.id)),
    [room.soldHistory]
  );

  const copyInviteLink = () => {
    const url = `${window.location.origin}/?room=${room.roomCode}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const toggleMute = () => {
    soundEngine.muted = !muted;
    setMuted(!muted);
  };

  const player = room.currentPlayer;
  const maxAllowed = myTeam ? getMaxAllowedBid(myTeam, room.settings) : 0;
  const minNextBid = player ? getMinNextBidClient(player, room.currentBid) : 0;
  const isLeading = room.leadingTeamId === myTeamId;
  const canBidNow =
    !!myTeam &&
    !!player &&
    (room.stage === 'INITIAL_BIDDING' || room.stage === 'LIVE_BIDDING') &&
    !isLeading &&
    myTeam.squad.length < room.settings.maxSquadSize &&
    maxAllowed >= minNextBid;

  const submitBid = async (amt: number) => {
    setBidError('');
    const err = await onPlaceBid(amt);
    if (err) {
      setBidError(err);
      setTimeout(() => setBidError(''), 3500);
    }
  };

  const quickIncrements = useMemo(() => {
    if (!player) return [];
    if (room.currentBid <= 0) {
      const b = player.basePrice;
      return [
        { label: `Open @ ${formatLakhs(b)}`, amount: b, primary: true },
        { label: `+₹25L (${formatLakhs(b + 25)})`, amount: b + 25, primary: false },
        { label: `+₹50L (${formatLakhs(b + 50)})`, amount: b + 50, primary: false },
        { label: `+₹1Cr (${formatLakhs(b + 100)})`, amount: b + 100, primary: false },
      ];
    }
    const cur = room.currentBid;
    const steps =
      cur < 100 ? [5, 10, 25, 50] : cur < 500 ? [10, 25, 50, 100] : [25, 50, 100, 200];
    return steps.map((s, idx) => ({
      label: `+${formatLakhs(s)}`,
      amount: cur + s,
      primary: idx === 0,
    }));
  }, [player, room.currentBid]);

  const inspectedTeam: TeamState | undefined =
    room.teams.find((t) => t.id === inspectTeamId) || myTeam || room.teams[0];

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    onSendChat(chatInput);
    setChatInput('');
  };

  return (
    <div className="stadium-glow min-h-screen flex flex-col">
      {/* Top Broadcast Navbar (compact, responsive, no overlap at 1280px+) */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0e1014]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="gold-gradient flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#101113] shadow-md shadow-primary/20">
              <Gavel className="h-5 w-5" />
            </div>
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <h1 className="font-display truncate text-base font-bold text-white md:text-lg">
                {room.roomName}
              </h1>
              <span className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${FORMAT_META[room.settings.format].accent}`}>
                {room.settings.format}
              </span>
              <span className="badge badge-neutral badge-sm font-mono-num">
                Rd {room.roundNumber} · {Math.max(0, room.currentIndex + 1)}/{room.totalPoolCount.toLocaleString()}
              </span>
              <span
                className={`badge badge-sm gap-1.5 font-bold ${
                  socketConnected ? 'badge-success badge-soft' : 'badge-error badge-soft'
                }`}
              >
                <span className={`status ${socketConnected ? 'status-success' : 'status-error animate-pulse'}`} />
                {socketConnected ? 'Live' : 'Reconnecting'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={copyInviteLink}
              className="btn btn-sm border-primary/40 bg-primary/10 text-primary hover:bg-primary hover:text-primary-content gap-1.5"
            >
              <span className="font-mono-num tracking-widest text-xs">{room.roomCode}</span>
              {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
              <span className="hidden md:inline text-xs">{copied ? 'Copied!' : 'Invite'}</span>
            </button>

            <button
              onClick={() => setScoutOpen(true)}
              className="btn btn-sm bg-base-300 border-white/10 hover:border-primary/50 text-xs gap-1.5"
            >
              <Database className="h-3.5 w-3.5 text-primary" />
              <span>Scout ({room.totalPoolCount.toLocaleString()})</span>
            </button>

            <button
              onClick={() => setPowerOpen(true)}
              className="btn btn-sm bg-base-300 border-white/10 hover:border-secondary/50 text-xs gap-1.5"
            >
              <Trophy className="h-3.5 w-3.5 text-secondary" />
              <span className="hidden sm:inline">Rankings</span>
            </button>

            {room.stage !== 'LOBBY' && (
              <button
                onClick={() => setTradeOpen(true)}
                className={`btn btn-sm text-xs gap-1.5 ${
                  pendingIncomingTrades > 0
                    ? 'btn-primary animate-pulse'
                    : 'bg-base-300 border-white/10 hover:border-primary/50'
                }`}
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                <span>Trades{pendingIncomingTrades > 0 ? ` (${pendingIncomingTrades})` : ''}</span>
              </button>
            )}

            {isHost && room.stage !== 'LOBBY' && room.stage !== 'COMPLETED' && (
              <button
                onClick={() => setEndModalOpen(true)}
                title="End auction early for everyone and show final rankings"
                className="btn btn-sm btn-error btn-soft text-xs font-bold gap-1.5"
              >
                <Flag className="h-3.5 w-3.5" />
                <span>End Auction</span>
              </button>
            )}

            <button
              onClick={toggleMute}
              title={muted ? 'Unmute audio' : 'Mute audio'}
              className="btn btn-sm btn-square bg-base-300 border-white/10"
            >
              {muted ? <VolumeX className="h-4 w-4 text-error" /> : <Volume2 className="h-4 w-4 text-primary" />}
            </button>

            <button
              onClick={onLeave}
              title="Leave room (keeps room active)"
              className="btn btn-sm bg-base-300 border-white/10 hover:border-error/40 hover:text-error text-xs gap-1.5"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Leave</span>
            </button>
          </div>
        </div>
      </header>

      {/* Action Error Toast */}
      {actionError && (
        <div className="mx-auto mt-3 w-full max-w-[1440px] px-4">
          <div className="alert alert-error alert-soft rounded-xl py-2.5 text-xs font-semibold">
            <span>{actionError}</span>
          </div>
        </div>
      )}

      {/* Main 3-Column Arena */}
      <main className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-12">
        {/* LEFT COLUMN: Franchises & Purses */}
        <section className="card card-surface flex flex-col rounded-2xl lg:col-span-3">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-300">
              <Users className="h-4 w-4 text-primary" />
              Franchises ({room.teams.length}/{room.settings.maxTeams})
            </div>
            {isHost && room.teams.length < room.settings.maxTeams && (
              <button
                onClick={onAddBot}
                className="btn btn-xs btn-outline border-primary/40 text-primary hover:bg-primary hover:text-primary-content gap-1"
              >
                <Bot className="h-3 w-3" /> + AI Rival
              </button>
            )}
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto p-3 max-h-[540px] lg:max-h-[calc(100vh-170px)]">
            {room.teams.map((t) => {
              const isMe = t.id === myTeamId;
              const leading = room.leadingTeamId === t.id;
              const teamMax = getMaxAllowedBid(t, room.settings);

              return (
                <div
                  key={t.id}
                  onClick={() => {
                    setInspectTeamId(t.id);
                    setRightTab('squads');
                  }}
                  className={`cursor-pointer rounded-xl border p-3 transition-all ${
                    leading
                      ? 'border-secondary bg-secondary/12 shadow-md shadow-secondary/15'
                      : isMe
                        ? 'border-primary/50 bg-base-300/80'
                        : 'border-white/10 bg-base-100/80 hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[11px] font-bold text-[#101113] shadow"
                        style={{ backgroundColor: t.color }}
                      >
                        {t.shortCode}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-bold text-white">
                            {t.name} {isMe ? '(You)' : ''}
                          </span>
                          {t.isHost && <Shield className="h-3 w-3 shrink-0 text-primary" />}
                          {t.isBot && <span className="badge badge-neutral badge-xs text-[9px]">AI</span>}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-400">
                          <span className="font-mono-num">
                            Squad {t.squad.length}/{room.settings.maxSquadSize}
                          </span>
                          {!t.connected && !t.isBot && <span className="text-error">· Offline</span>}
                          {t.passedCurrent && <span className="text-zinc-500">· Passed</span>}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono-num text-xs font-bold text-primary">
                        {formatLakhs(t.purseRemaining)}
                      </div>
                      <div className="text-[10px] text-zinc-500 font-mono-num">
                        Max {formatLakhs(teamMax)}
                      </div>
                    </div>
                  </div>

                  {leading && (
                    <div className="mt-2 flex items-center justify-between rounded-lg bg-secondary/20 px-2.5 py-1 text-[10px] font-bold text-secondary">
                      <span>LEADING BID</span>
                      <span className="font-mono-num">{formatLakhs(room.currentBid)}</span>
                    </div>
                  )}

                  {isHost && !t.isHost && room.stage === 'LOBBY' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveTeam(t.id);
                      }}
                      className="mt-2 flex items-center gap-1 text-[10px] text-error hover:underline"
                    >
                      <Trash2 className="h-3 w-3" /> Remove
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* CENTER COLUMN: Live Stage & Bidding Controls */}
        <section className="relative flex flex-col gap-4 lg:col-span-6">
          {/* Floating Emoji Reactions */}
          <div className="pointer-events-none absolute inset-x-0 top-4 z-20 flex justify-center overflow-hidden h-32">
            {reactions.map((r) => (
              <div
                key={r.id}
                style={{ left: `${r.leftPct}%` }}
                className="animate-float-up absolute bottom-0 flex items-center gap-1 rounded-full border border-white/15 bg-base-300/95 px-2.5 py-1 text-xs shadow-lg"
              >
                <span className="text-base">{r.emoji}</span>
                <span className="text-[10px] font-semibold text-zinc-300">{r.teamName}</span>
              </div>
            ))}
          </div>

          {room.stage === 'LOBBY' ? (
            <div className="card card-surface flex flex-1 flex-col justify-between rounded-2xl p-6 text-center">
              <div className="mx-auto max-w-lg space-y-4 py-4">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-primary/40 bg-primary/10 text-primary shadow-lg shadow-primary/10">
                  <Gavel className="h-8 w-8" />
                </div>
                <h2 className="font-display text-2xl font-bold text-white">Waiting Room · Ready to Draft</h2>
                <p className="text-sm text-zinc-400">
                  Share room code <strong className="font-mono-num text-primary">{room.roomCode}</strong> with
                  friends to join online. Open the <strong className="text-white">Scout</strong> drawer to set{' '}
                  <strong className="text-secondary">Initial Opening Bids &amp; Proxy Ceilings</strong> on your target stars!
                </p>

                <div className="stats stats-vertical sm:stats-horizontal w-full border border-white/10 bg-base-100 rounded-2xl text-left">
                  <div className="stat py-2.5 px-3">
                    <div className="stat-title text-[10px] uppercase">Format</div>
                    <div className="stat-value text-base text-white">{room.settings.format}</div>
                  </div>
                  <div className="stat py-2.5 px-3">
                    <div className="stat-title text-[10px] uppercase">Pool</div>
                    <div className="stat-value text-base font-mono-num text-primary">
                      {room.totalPoolCount.toLocaleString()}
                    </div>
                  </div>
                  <div className="stat py-2.5 px-3">
                    <div className="stat-title text-[10px] uppercase">Purse</div>
                    <div className="stat-value text-base font-mono-num text-white">
                      {formatLakhs(room.settings.startingPurse)}
                    </div>
                  </div>
                  <div className="stat py-2.5 px-3">
                    <div className="stat-title text-[10px] uppercase">Teams</div>
                    <div className="stat-value text-base font-mono-num text-secondary">
                      {room.teams.length}/{room.settings.maxTeams}
                    </div>
                  </div>
                </div>

                {isHost && (
                  <div className="rounded-2xl border border-white/10 bg-base-100/90 p-3.5 text-left space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-zinc-300">Quick Host Setup</span>
                      <span className="badge badge-success badge-soft badge-xs">
                        Min required: {getMinRequiredPoolSize(room.settings.maxTeams, room.settings.maxSquadSize)} players
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <div className="mb-1 text-[10px] uppercase text-zinc-500">Competing Players</div>
                        <div className="join grid grid-cols-5 w-full">
                          {[2, 3, 4, 5, 6].map((cnt) => (
                            <button
                              key={cnt}
                              type="button"
                              disabled={cnt < room.teams.length}
                              onClick={() => onUpdateSettings({ maxTeams: cnt })}
                              className={`join-item btn btn-xs font-mono-num ${
                                room.settings.maxTeams === cnt
                                  ? 'btn-primary text-primary-content'
                                  : 'bg-base-200 border-white/10 text-zinc-400'
                              }`}
                            >
                              {cnt}P
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="mb-1 text-[10px] uppercase text-zinc-500">Pool Size</div>
                        <div className="join grid grid-cols-4 w-full">
                          {([100, 200, 500, 'ALL'] as const).map((sz) => (
                            <button
                              key={String(sz)}
                              type="button"
                              onClick={() => onUpdateSettings({ poolSize: sz })}
                              className={`join-item btn btn-xs font-mono-num ${
                                room.settings.poolSize === sz
                                  ? 'btn-primary text-primary-content'
                                  : 'bg-base-200 border-white/10 text-zinc-400'
                              }`}
                            >
                              {sz === 'ALL' ? 'All' : sz}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                  <button
                    onClick={() => setScoutOpen(true)}
                    className="btn bg-base-300 border-white/10 hover:border-primary/50 text-xs font-semibold gap-2"
                  >
                    <Database className="h-4 w-4 text-primary" />
                    Scout &amp; Set Initial Bids ({preBids.length})
                  </button>

                  {isHost ? (
                    <>
                      <button
                        disabled={room.teams.length >= room.settings.maxTeams}
                        onClick={onAddBot}
                        className="btn bg-base-300 border-white/10 hover:border-info/50 text-xs font-semibold gap-2"
                      >
                        <Bot className="h-4 w-4 text-info" /> + Add AI Rival
                      </button>
                      <button
                        onClick={onStartAuction}
                        className="btn btn-primary px-6 text-sm font-bold shadow-lg shadow-primary/25 gap-2"
                      >
                        <Play className="h-4 w-4 fill-current" /> Start Live Auction
                      </button>
                    </>
                  ) : (
                    <div className="badge badge-neutral badge-lg py-4 px-4 text-xs text-zinc-300">
                      Waiting for host to start the gavel...
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : room.stage === 'COMPLETED' ? (
            <div className="card card-surface flex flex-1 flex-col items-center justify-center rounded-2xl p-8 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/15 border border-primary/35 text-primary">
                <Trophy className="h-9 w-9" />
              </div>
              <h2 className="mt-4 font-display text-2xl font-bold text-white">Auction Round Complete!</h2>
              <p className="mt-2 max-w-md text-sm text-zinc-400">
                <strong className="text-white">{room.soldHistory.length}</strong> players drafted ·{' '}
                <strong className="text-zinc-300">{room.unsoldPlayers.length}</strong> players unsold.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <button
                  onClick={() => setPowerOpen(true)}
                  className="btn btn-primary font-bold gap-2 shadow-lg shadow-primary/20"
                >
                  <Trophy className="h-4 w-4" /> View Final XI Power Rankings
                </button>
                <button
                  onClick={() => setTradeOpen(true)}
                  className="btn btn-outline border-primary/40 text-primary hover:bg-primary hover:text-primary-content font-bold gap-2"
                >
                  <ArrowLeftRight className="h-4 w-4" /> Post-Auction Trade Desk
                </button>
                {isHost && room.unsoldPlayers.length > 0 && (
                  <button
                    onClick={onReauctionUnsold}
                    className="btn btn-secondary btn-soft font-bold gap-2"
                  >
                    <RotateCcw className="h-4 w-4" /> Accelerated Round ({room.unsoldPlayers.length} Unsold)
                  </button>
                )}
              </div>
            </div>
          ) : player ? (
            <div className="card card-surface relative overflow-hidden rounded-2xl p-4 md:p-6">
              {/* SOLD / UNSOLD Overlay Stamp */}
              {(room.stage === 'SOLD_REVEAL' || room.stage === 'UNSOLD_REVEAL') && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/75 backdrop-blur-xs">
                  <div
                    className={`-rotate-6 rounded-2xl border-4 px-8 py-4 text-center shadow-2xl ${
                      room.stage === 'SOLD_REVEAL'
                        ? 'border-secondary bg-[#12241b]/95 text-secondary'
                        : 'border-error bg-[#261416]/95 text-error'
                    }`}
                  >
                    <div className="font-display text-4xl font-black tracking-widest">
                      {room.stage === 'SOLD_REVEAL' ? 'SOLD!' : 'UNSOLD'}
                    </div>
                    <div className="mt-1 text-sm font-bold text-white">{room.lastRevealMessage}</div>
                  </div>
                </div>
              )}

              {/* Stage Pill + Host Exclusive Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`badge badge-sm gap-1 font-bold uppercase tracking-wider ${
                      room.stage === 'INITIAL_BIDDING'
                        ? 'badge-info badge-soft'
                        : room.stage === 'PAUSED'
                          ? 'badge-warning badge-soft'
                          : 'badge-secondary badge-soft'
                    }`}
                  >
                    <Zap className="h-3 w-3" />
                    {room.stage === 'INITIAL_BIDDING'
                      ? 'Initial Bidding'
                      : room.stage === 'PAUSED'
                        ? 'Paused'
                        : 'Live Bidding'}
                  </span>
                  <span className="badge badge-neutral badge-sm text-zinc-300">{player.set}</span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {room.stage === 'PAUSED' && (
                    <button
                      onClick={() => setTradeOpen(true)}
                      className="btn btn-xs border-primary/40 bg-primary/15 text-primary gap-1"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" /> Open Trade Desk
                    </button>
                  )}
                  {isHost && (
                    <>
                      {room.stage === 'PAUSED' ? (
                        <button onClick={onResumeAuction} className="btn btn-xs btn-success btn-soft gap-1">
                          <Play className="h-3.5 w-3.5" /> Resume
                        </button>
                      ) : (
                        <button onClick={onPauseAuction} className="btn btn-xs bg-base-300 border-white/10 gap-1">
                          <Pause className="h-3.5 w-3.5" /> Pause
                        </button>
                      )}
                      <button
                        onClick={onForceHammer}
                        className="btn btn-xs border-primary/40 bg-primary/15 text-primary gap-1"
                      >
                        <FastForward className="h-3.5 w-3.5" /> Hammer Now
                      </button>
                      <button
                        onClick={() => setEndModalOpen(true)}
                        className="btn btn-xs btn-error btn-soft gap-1"
                      >
                        <Flag className="h-3.5 w-3.5" /> End Auction
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Player Identity Hero */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-base-100/90 p-4">
                <div className="flex items-center gap-4">
                  <div
                    className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border-2 font-display text-xl font-black shadow-lg ${
                      TIER_META[player.tier].badgeClass
                    }`}
                  >
                    {getInitials(player.name)}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-2xl font-bold text-white md:text-3xl">{player.name}</h2>
                      {player.cricinfoId && (
                        <a
                          href={`https://www.espncricinfo.com/ci/content/player/${player.cricinfoId}.html`}
                          target="_blank"
                          rel="noreferrer"
                          title="ESPNcricinfo Profile"
                          className="btn btn-xs btn-square bg-base-300 border-white/10 text-zinc-400 hover:text-primary"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-300">
                      <span className="flex items-center gap-1 font-medium">
                        {countryFlag(player.country)} {player.country}
                      </span>
                      <span className="text-zinc-600">·</span>
                      <span className={`rounded border px-1.5 py-0.5 text-[11px] font-bold ${ROLE_META[player.role].color}`}>
                        {ROLE_META[player.role].full}
                      </span>
                      <span className="text-zinc-600">·</span>
                      <span className="text-zinc-400">{player.span}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">Quality Tier</div>
                    <div className={`mt-0.5 rounded-lg border px-2.5 py-1 text-xs font-bold ${TIER_META[player.tier].badgeClass}`}>
                      {player.tier} · {player.tierLabel}
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-base-200 px-3 py-1.5 text-center">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">OVR</div>
                    <div className="font-mono-num text-2xl font-black text-white leading-tight">{player.ovr}</div>
                  </div>
                </div>
              </div>

              {/* Career Stats Strip */}
              <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-8">
                {[
                  { label: 'MAT', val: player.matches },
                  { label: 'RUNS', val: player.runs.toLocaleString() },
                  { label: 'AVG', val: player.battingAvg > 0 ? player.battingAvg.toFixed(1) : '—' },
                  { label: 'SR / HS', val: player.strikeRate > 0 ? player.strikeRate.toFixed(1) : player.highScore },
                  { label: '100/50', val: `${player.hundreds}/${player.fifties}` },
                  { label: 'WKTS', val: player.wickets },
                  { label: 'B.AVG', val: player.bowlingAvg > 0 ? player.bowlingAvg.toFixed(1) : '—' },
                  { label: 'ECON / BBI', val: player.economy > 0 ? player.economy.toFixed(2) : player.bestBowling },
                ].map((st) => (
                  <div
                    key={st.label}
                    className="rounded-xl border border-white/10 bg-base-100/80 px-2 py-2 text-center"
                  >
                    <div className="text-[10px] font-semibold text-zinc-500">{st.label}</div>
                    <div className="mt-0.5 font-mono-num text-xs font-bold text-white">{st.val}</div>
                  </div>
                ))}
              </div>

              {/* Current Bid & daisyUI Radial Countdown Clock */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/15 bg-base-100/95 p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs text-zinc-400">
                    <span>Base Price:</span>
                    <span className="font-mono-num font-bold text-zinc-200">{formatLakhs(player.basePrice)}</span>
                    <span>·</span>
                    <span>{room.currentBid > 0 ? 'Current Bid' : 'Awaiting Initial Bid'}</span>
                  </div>
                  <div className="mt-1 font-mono-num text-3xl font-black tracking-tight text-white md:text-4xl">
                    {room.currentBid > 0 ? (
                      <span className="text-primary">{formatLakhs(room.currentBid)}</span>
                    ) : (
                      <span className="text-info">{formatLakhs(player.basePrice)}</span>
                    )}
                  </div>
                  <div className="mt-1 text-xs font-semibold">
                    {room.leadingTeamId ? (
                      <span className={isLeading ? 'text-secondary' : 'text-primary'}>
                        {isLeading ? '✓ You are leading this bid!' : `${room.leadingTeamName} is leading`}
                      </span>
                    ) : (
                      <span className="text-zinc-400">Tap below to place the Initial Opening Bid</span>
                    )}
                  </div>
                  <progress
                    className={`progress mt-2.5 h-2 w-full ${timerSecs <= 3 ? 'progress-error' : 'progress-primary'}`}
                    value={timerPct}
                    max={100}
                  />
                </div>

                <div className="flex flex-col items-center gap-1 shrink-0">
                  <div
                    className={`radial-progress font-mono-num text-lg font-black ${
                      timerSecs <= 3 ? 'text-error urgent-pulse rounded-full' : 'text-primary'
                    }`}
                    style={
                      {
                        '--value': timerPct,
                        '--size': '4.4rem',
                        '--thickness': '5px',
                      } as React.CSSProperties
                    }
                    role="progressbar"
                  >
                    {String(timerSecs).padStart(2, '0')}s
                  </div>
                  <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                    {room.stage === 'INITIAL_BIDDING' ? 'Initial' : 'Window'}
                  </span>
                </div>
              </div>

              {/* Bidding Action Paddles */}
              <div className="mt-4 space-y-2.5">
                {bidError && (
                  <div className="alert alert-error alert-soft rounded-xl py-2 px-3 text-xs font-medium">
                    <span>{bidError}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {quickIncrements.map((q) => {
                    const disabled = !canBidNow || q.amount > maxAllowed;
                    return (
                      <button
                        key={q.label}
                        disabled={disabled}
                        onClick={() => submitBid(q.amount)}
                        className={`btn h-auto flex-col py-2.5 px-2 rounded-xl border ${
                          q.primary
                            ? 'btn-primary shadow-md shadow-primary/20'
                            : 'bg-base-300 border-white/10 text-white hover:border-primary hover:text-primary'
                        }`}
                      >
                        <span className="font-mono-num text-sm font-bold">{q.label}</span>
                        {room.currentBid > 0 && (
                          <span className="text-[10px] font-medium opacity-75 font-mono-num">
                            {formatLakhs(q.amount)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Custom Bid + Pass + Reactions */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="join flex-1 min-w-[190px]">
                    <input
                      type="number"
                      min={minNextBid}
                      step={5}
                      value={customBidInput}
                      onChange={(e) => setCustomBidInput(e.target.value)}
                      placeholder={`Custom Lakhs (min ${minNextBid}L)`}
                      className="input input-bordered input-sm join-item w-full bg-base-100 border-white/15 font-mono-num text-xs focus:border-primary"
                    />
                    <button
                      disabled={!canBidNow || !customBidInput}
                      onClick={() => {
                        const n = Number(customBidInput);
                        if (Number.isFinite(n) && n > 0) {
                          submitBid(n);
                          setCustomBidInput('');
                        }
                      }}
                      className="btn btn-sm join-item border-primary/40 bg-primary/15 text-primary font-bold"
                    >
                      Bid
                    </button>
                  </div>

                  <button
                    disabled={
                      !myTeam ||
                      isLeading ||
                      myTeam.passedCurrent ||
                      (room.stage !== 'INITIAL_BIDDING' && room.stage !== 'LIVE_BIDDING')
                    }
                    onClick={onPass}
                    className="btn btn-sm btn-error btn-soft font-bold px-4"
                  >
                    {myTeam?.passedCurrent ? 'Passed' : 'Pass'}
                  </button>

                  <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-base-100 px-2 py-1">
                    {['🔥', '🔨', '💰', '😱', '👏'].map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => onSendReaction(em)}
                        className="rounded-lg p-1 text-sm transition hover:scale-125 hover:bg-base-300"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {/* Up Next Queue Strip */}
          {room.upcomingPlayers.length > 0 && room.stage !== 'COMPLETED' && (
            <div className="card card-surface rounded-2xl p-3.5">
              <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-zinc-400">
                <span>On Deck · Next Players</span>
                <button
                  onClick={() => setScoutOpen(true)}
                  className="link link-primary text-[11px] font-semibold"
                >
                  {isHost ? 'Nominate / Set Initial Bid →' : 'Scout / Set Initial Bid →'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {room.upcomingPlayers.slice(0, 4).map((up) => (
                  <div
                    key={up.id}
                    className="rounded-xl border border-white/10 bg-base-100/80 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate font-semibold text-white">
                        {countryFlag(up.country)} {up.name}
                      </span>
                      <span className={`font-mono-num text-[10px] font-bold ${TIER_META[up.tier].textClass}`}>
                        {up.tier}·{up.ovr}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between text-[10px] text-zinc-400">
                      <span>{up.role}</span>
                      <span className="font-mono-num text-primary">{formatLakhs(up.basePrice)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* RIGHT COLUMN: Live Feed + Chat / Squads / Sold & Unsold */}
        <section className="card card-surface flex flex-col rounded-2xl lg:col-span-3">
          <div role="tablist" className="tabs tabs-border grid grid-cols-3 border-b border-white/10 bg-base-200/80 text-xs font-bold">
            {[
              { id: 'activity', label: 'Feed & Chat' },
              { id: 'squads', label: 'Squads' },
              { id: 'ledger', label: `Log (${room.soldHistory.length})` },
            ].map((t) => (
              <button
                key={t.id}
                role="tab"
                onClick={() => setRightTab(t.id as typeof rightTab)}
                className={`tab h-11 text-xs font-bold ${
                  rightTab === t.id ? 'tab-active text-primary' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {rightTab === 'activity' && (
            <div className="flex flex-1 flex-col justify-between p-3 max-h-[560px] lg:max-h-[calc(100vh-170px)]">
              <div className="space-y-1.5 border-b border-white/10 pb-3">
                <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  Live Bid Activity
                </div>
                {room.bidHistory.length === 0 ? (
                  <div className="text-xs text-zinc-500">No bids on current player yet.</div>
                ) : (
                  <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
                    {room.bidHistory.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center justify-between rounded-lg bg-base-100/90 px-2.5 py-1.5 text-xs"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: b.teamColor }}
                          />
                          <span className="truncate font-semibold text-zinc-200">{b.teamName}</span>
                          {b.isInitial && <span className="badge badge-info badge-soft badge-xs text-[9px]">INIT</span>}
                          {b.isAutoProxy && (
                            <span className="badge badge-success badge-soft badge-xs text-[9px]">AUTO</span>
                          )}
                        </div>
                        <span className="ml-2 shrink-0 font-mono-num font-bold text-primary">
                          {formatLakhs(b.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Room Chat */}
              <div className="mt-2 flex flex-1 flex-col overflow-hidden">
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  <MessageSquare className="h-3.5 w-3.5" /> Room Chat
                </div>
                <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
                  {room.chat.map((c) => (
                    <div
                      key={c.id}
                      className={`rounded-lg px-2.5 py-1.5 text-xs ${
                        c.type === 'system'
                          ? 'border border-white/10 bg-base-100/80 text-zinc-300'
                          : 'bg-base-300/75 text-zinc-200'
                      }`}
                    >
                      <span className="font-bold" style={{ color: c.senderColor }}>
                        {c.senderName}:{' '}
                      </span>
                      <span>{c.text}</span>
                    </div>
                  ))}
                  <div ref={chatEndRef} />
                </div>

                <form onSubmit={handleChatSubmit} className="join mt-2 w-full">
                  <input
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Banter with the room..."
                    maxLength={240}
                    className="input input-bordered input-sm join-item w-full bg-base-100 border-white/15 text-xs focus:border-primary"
                  />
                  <button type="submit" className="btn btn-sm btn-primary join-item px-3">
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </form>
              </div>
            </div>
          )}

          {rightTab === 'squads' && inspectedTeam && (
            <div className="flex flex-1 flex-col p-3 max-h-[560px] lg:max-h-[calc(100vh-170px)]">
              <select
                value={inspectedTeam.id}
                onChange={(e) => setInspectTeamId(e.target.value)}
                className="select select-bordered select-sm w-full bg-base-100 border-white/15 text-xs font-semibold"
              >
                {room.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.squad.length}/{room.settings.maxSquadSize}) · {formatLakhs(t.purseRemaining)}
                  </option>
                ))}
              </select>

              <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto pr-1">
                {inspectedTeam.squad.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-xs text-zinc-500">
                    {inspectedTeam.name} hasn&apos;t bought any players yet.
                  </div>
                ) : (
                  inspectedTeam.squad.map((s) => (
                    <div
                      key={s.player.id}
                      className="flex items-center justify-between rounded-xl border border-white/10 bg-base-100/85 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-white">
                          {countryFlag(s.player.country)} {s.player.name}
                        </div>
                        <div className="text-[10px] text-zinc-400">
                          {s.player.role} · {s.player.tier} ({s.player.ovr} OVR)
                        </div>
                      </div>
                      <span className="ml-2 shrink-0 font-mono-num font-bold text-primary">
                        {formatLakhs(s.soldPrice)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {rightTab === 'ledger' && (
            <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3 max-h-[560px] lg:max-h-[calc(100vh-170px)]">
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-success">
                  <span>Sold Players ({room.soldHistory.length})</span>
                </div>
                {room.soldHistory.length === 0 ? (
                  <div className="text-xs text-zinc-500">No players sold yet.</div>
                ) : (
                  <div className="space-y-1.5">
                    {room.soldHistory.slice(0, 25).map((s) => (
                      <div
                        key={s.player.id}
                        className="flex items-center justify-between rounded-lg border border-white/10 bg-base-100/85 px-2.5 py-1.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-white">{s.player.name}</div>
                          <div className="text-[10px] text-zinc-400">→ {s.teamName}</div>
                        </div>
                        <span className="font-mono-num font-bold text-primary">
                          {formatLakhs(s.soldPrice)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="border-t border-white/10 pt-3">
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-error">
                  <span>Unsold ({room.unsoldPlayers.length})</span>
                  {isHost && room.unsoldPlayers.length > 0 && (
                    <button
                      onClick={onReauctionUnsold}
                      className="btn btn-xs border-primary/35 bg-primary/15 text-primary gap-1"
                    >
                      <Hammer className="h-3 w-3" /> Re-Auction All
                    </button>
                  )}
                </div>
                <div className="space-y-1">
                  {room.unsoldPlayers.slice(0, 20).map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center justify-between rounded-lg bg-base-100/85 px-2.5 py-1.5 text-xs"
                    >
                      <span className="truncate text-zinc-300">
                        {u.name} ({u.tier}·{u.ovr})
                      </span>
                      {isHost && (
                        <button
                          onClick={() => onNominatePlayer(u.id)}
                          className="link link-primary ml-2 shrink-0 text-[10px] font-bold"
                        >
                          Nominate
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      </main>

      {/* Modals */}
      <PlayerScoutModal
        open={scoutOpen}
        onClose={() => setScoutOpen(false)}
        format={room.settings.format}
        countries={countries}
        roomCode={room.roomCode}
        canNominate={isHost}
        allowProxy={room.settings.allowProxyAutoBid}
        soldPlayerIds={soldPlayerIds}
        preBids={preBids}
        onNominate={(pid) => {
          onNominatePlayer(pid);
          setScoutOpen(false);
        }}
        onSavePreBid={onSavePreBid}
        onRemovePreBid={onRemovePreBid}
      />

      <SquadPowerModal open={powerOpen} onClose={() => setPowerOpen(false)} room={room} />

      <TradeModal
        open={tradeOpen}
        onClose={() => setTradeOpen(false)}
        room={room}
        myTeamId={myTeamId}
        canPauseForTrade={canPauseForTrade}
        canResumeFromTrade={canResumeFromTrade}
        onPauseAuction={onPauseAuction}
        onResumeAuction={onResumeAuction}
        onProposeTrade={onProposeTrade}
        onRespondTrade={onRespondTrade}
        onCancelTrade={onCancelTrade}
      />

      {endModalOpen && isHost && (
        <div className="modal modal-open z-50 bg-black/75 backdrop-blur-sm p-4">
          <div className="modal-box card-elevated w-full max-w-md rounded-2xl p-6 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-error/15 text-error border border-error/30">
                <Flag className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-white">End Auction Early?</h3>
                <p className="text-xs text-zinc-400">Host-only action · Applies to all players in {room.roomCode}</p>
              </div>
            </div>
            <p className="mt-4 text-xs leading-relaxed text-zinc-300">
              This will immediately finish the live auction, skip any player currently on the block, and move every
              franchise to the <strong>Final Squads, Trade Desk &amp; XI Power Rankings</strong> view.
            </p>
            <div className="modal-action mt-5">
              <button onClick={() => setEndModalOpen(false)} className="btn btn-sm btn-ghost">
                Keep Bidding
              </button>
              <button
                onClick={() => {
                  setEndModalOpen(false);
                  onEndAuction();
                }}
                className="btn btn-sm btn-error font-bold gap-1.5"
              >
                <Flag className="h-3.5 w-3.5" /> End Auction Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
