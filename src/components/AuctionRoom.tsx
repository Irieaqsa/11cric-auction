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
  const [confirmEnd, setConfirmEnd] = useState(false);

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

  // Smooth countdown ticker
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 100);
    return () => clearInterval(id);
  }, []);

  // Scroll chat to bottom on new messages
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [room.chat.length]);

  // Sound & confetti triggers on state changes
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
  const timerPct = totalClockMs > 0 ? Math.min(100, Math.max(0, (timerMs / totalClockMs) * 100)) : 0;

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
      // Initial bidding options
      const b = player.basePrice;
      const opts = [
        { label: `Open @ ${formatLakhs(b)}`, amount: b, primary: true },
        { label: `+₹25L (${formatLakhs(b + 25)})`, amount: b + 25, primary: false },
        { label: `+₹50L (${formatLakhs(b + 50)})`, amount: b + 50, primary: false },
        { label: `+₹1Cr (${formatLakhs(b + 100)})`, amount: b + 100, primary: false },
      ];
      return opts;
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
      {/* Top Broadcast Bar */}
      <header className="sticky top-0 z-30 border-b border-[#22252e] bg-[#101113]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="gold-gradient flex h-9 w-9 items-center justify-center rounded-xl text-[#101113]">
              <Gavel className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-base font-bold text-white md:text-lg">{room.roomName}</h1>
                <span className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${FORMAT_META[room.settings.format].accent}`}>
                  {room.settings.format}
                </span>
                <span className="rounded-md border border-[#2c303a] bg-[#181a20] px-2 py-0.5 text-[11px] text-zinc-300 font-mono-num">
                  Rd {room.roundNumber} · {Math.max(0, room.currentIndex + 1)}/{room.totalPoolCount.toLocaleString()}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                    socketConnected
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                      : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${socketConnected ? 'bg-emerald-400' : 'bg-rose-400 animate-pulse'}`} />
                  {socketConnected ? 'Live' : 'Reconnecting'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={copyInviteLink}
              className="flex items-center gap-2 rounded-xl border border-[#e8c547]/40 bg-[#e8c547]/10 px-3 py-1.5 text-xs font-bold text-[#f0d060] transition hover:bg-[#e8c547]/20"
            >
              <span className="font-mono-num tracking-widest">{room.roomCode}</span>
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{copied ? 'Copied Link!' : 'Copy Invite'}</span>
            </button>

            <button
              onClick={() => setScoutOpen(true)}
              className="flex items-center gap-1.5 rounded-xl border border-[#2c303a] bg-[#181a20] px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-[#e8c547]/50 hover:text-[#e8c547]"
            >
              <Database className="h-3.5 w-3.5 text-[#e8c547]" />
              <span>Scout ({room.totalPoolCount.toLocaleString()})</span>
            </button>

            <button
              onClick={() => setPowerOpen(true)}
              className="flex items-center gap-1.5 rounded-xl border border-[#2c303a] bg-[#181a20] px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-emerald-400/50 hover:text-emerald-300"
            >
              <Trophy className="h-3.5 w-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Rankings</span>
            </button>

            {room.stage !== 'LOBBY' && (
              <button
                onClick={() => setTradeOpen(true)}
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  pendingIncomingTrades > 0
                    ? 'border-[#e8c547] bg-[#e8c547]/20 text-[#f0d060] animate-pulse'
                    : 'border-[#2c303a] bg-[#181a20] text-zinc-200 hover:border-[#e8c547]/50 hover:text-[#e8c547]'
                }`}
              >
                <ArrowLeftRight className="h-3.5 w-3.5 text-[#e8c547]" />
                <span>Trades{pendingIncomingTrades > 0 ? ` (${pendingIncomingTrades})` : ''}</span>
              </button>
            )}

            <button
              onClick={toggleMute}
              title={muted ? 'Unmute audio' : 'Mute audio'}
              className="rounded-xl border border-[#2c303a] bg-[#181a20] p-2 text-zinc-300 hover:text-white"
            >
              {muted ? <VolumeX className="h-4 w-4 text-rose-400" /> : <Volume2 className="h-4 w-4 text-[#e8c547]" />}
            </button>

            <button
              onClick={onLeave}
              title="Leave room"
              className="flex items-center gap-1 rounded-xl border border-[#2c303a] bg-[#181a20] px-2.5 py-1.5 text-xs font-semibold text-zinc-400 hover:border-rose-500/40 hover:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main 3-Column Arena */}
      {actionError && (
        <div className="mx-auto mt-3 w-full max-w-[1440px] px-4">
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-xs font-semibold text-rose-300">
            {actionError}
          </div>
        </div>
      )}
      <main className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-12">
        {/* LEFT COLUMN: Franchises & Purses */}
        <section className="card-surface flex flex-col rounded-2xl lg:col-span-3">
          <div className="flex items-center justify-between border-b border-[#262932] px-4 py-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-300">
              <Users className="h-4 w-4 text-[#e8c547]" />
              Franchises ({room.teams.length}/{room.settings.maxTeams})
            </div>
            {isHost && room.teams.length < room.settings.maxTeams && (
              <button
                onClick={onAddBot}
                className="flex items-center gap-1 rounded-lg border border-[#2c303a] bg-[#1c1e24] px-2 py-1 text-[11px] font-semibold text-[#e8c547] hover:border-[#e8c547]/50"
              >
                <Bot className="h-3 w-3" /> + AI Rival
              </button>
            )}
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto p-3 max-h-[540px] lg:max-h-[calc(100vh-180px)]">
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
                  className={`cursor-pointer rounded-xl border p-3 transition ${
                    leading
                      ? 'border-[#71b08c] bg-[#71b08c]/10 shadow-md shadow-[#71b08c]/10'
                      : isMe
                        ? 'border-[#e8c547]/50 bg-[#1a1c22]'
                        : 'border-[#252832] bg-[#131519] hover:border-[#363b47]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold text-[#101113]"
                        style={{ backgroundColor: t.color }}
                      >
                        {t.shortCode}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-bold text-white">
                            {t.name} {isMe ? '(You)' : ''}
                          </span>
                          {t.isHost && <Shield className="h-3 w-3 shrink-0 text-[#e8c547]" />}
                          {t.isBot && (
                            <span className="rounded bg-zinc-700/70 px-1 py-0.2 text-[9px] font-bold text-zinc-300">
                              AI
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-400">
                          <span className="font-mono-num">
                            Squad {t.squad.length}/{room.settings.maxSquadSize}
                          </span>
                          {!t.connected && !t.isBot && <span className="text-rose-400">· Offline</span>}
                          {t.passedCurrent && <span className="text-zinc-500">· Passed</span>}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono-num text-xs font-bold text-[#f0d060]">
                        {formatLakhs(t.purseRemaining)}
                      </div>
                      <div className="text-[10px] text-zinc-500 font-mono-num">
                        Max {formatLakhs(teamMax)}
                      </div>
                    </div>
                  </div>

                  {leading && (
                    <div className="mt-2 flex items-center justify-between rounded-md bg-[#71b08c]/20 px-2 py-0.5 text-[10px] font-bold text-[#8fd4ac]">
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
                      className="mt-2 flex items-center gap-1 text-[10px] text-rose-400 hover:underline"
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
                className="animate-float-up absolute bottom-0 flex items-center gap-1 rounded-full border border-[#2c303a] bg-[#181a20]/90 px-2.5 py-1 text-xs shadow-lg"
              >
                <span className="text-base">{r.emoji}</span>
                <span className="text-[10px] font-semibold text-zinc-300">{r.teamName}</span>
              </div>
            ))}
          </div>

          {room.stage === 'LOBBY' ? (
            <div className="card-surface flex flex-1 flex-col justify-between rounded-2xl p-6 text-center">
              <div className="mx-auto max-w-lg space-y-4 py-6">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-[#e8c547]/40 bg-[#e8c547]/10 text-[#e8c547]">
                  <Gavel className="h-8 w-8" />
                </div>
                <h2 className="font-display text-2xl font-bold text-white">Waiting Room · Ready to Draft</h2>
                <p className="text-sm text-zinc-400">
                  Share room code <strong className="font-mono-num text-[#e8c547]">{room.roomCode}</strong> with
                  friends to join online. While waiting, open the{' '}
                  <strong className="text-white">Scout</strong> drawer to set{' '}
                  <strong className="text-emerald-300">Initial Opening Bids &amp; Proxy Ceilings</strong> on your target stars!
                </p>

                <div className="grid grid-cols-2 gap-3 pt-2 text-left sm:grid-cols-4">
                  <div className="rounded-xl border border-[#262932] bg-[#121317] p-3">
                    <div className="text-[10px] uppercase text-zinc-500">Format</div>
                    <div className="mt-0.5 font-bold text-white">{room.settings.format}</div>
                  </div>
                  <div className="rounded-xl border border-[#262932] bg-[#121317] p-3">
                    <div className="text-[10px] uppercase text-zinc-500">Pool Size</div>
                    <div className="mt-0.5 font-bold text-[#e8c547] font-mono-num">
                      {room.totalPoolCount.toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#262932] bg-[#121317] p-3">
                    <div className="text-[10px] uppercase text-zinc-500">Purse</div>
                    <div className="mt-0.5 font-bold text-white font-mono-num">
                      {formatLakhs(room.settings.startingPurse)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#262932] bg-[#121317] p-3">
                    <div className="text-[10px] uppercase text-zinc-500">Teams Limit</div>
                    <div className="mt-0.5 font-bold text-white font-mono-num">
                      {room.teams.length}/{room.settings.maxTeams} (2–6)
                    </div>
                  </div>
                </div>

                {isHost && (
                  <div className="rounded-2xl border border-[#262932] bg-[#121317] p-3.5 text-left space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-zinc-300">Quick Host Setup</span>
                      <span className="text-[11px] text-emerald-400">
                        Min required: {getMinRequiredPoolSize(room.settings.maxTeams, room.settings.maxSquadSize)} players
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <div className="mb-1 text-[10px] uppercase text-zinc-500">Competing Players</div>
                        <div className="grid grid-cols-5 gap-1">
                          {[2, 3, 4, 5, 6].map((cnt) => (
                            <button
                              key={cnt}
                              type="button"
                              disabled={cnt < room.teams.length}
                              onClick={() => onUpdateSettings({ maxTeams: cnt })}
                              className={`rounded-lg border py-1.5 text-xs font-bold font-mono-num disabled:opacity-35 ${
                                room.settings.maxTeams === cnt
                                  ? 'border-[#e8c547] bg-[#e8c547]/15 text-[#f0d060]'
                                  : 'border-[#2c303a] bg-[#181a20] text-zinc-400'
                              }`}
                            >
                              {cnt}P
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="mb-1 text-[10px] uppercase text-zinc-500">Pool Size</div>
                        <div className="grid grid-cols-4 gap-1">
                          {([100, 200, 500, 'ALL'] as const).map((sz) => (
                            <button
                              key={String(sz)}
                              type="button"
                              onClick={() => onUpdateSettings({ poolSize: sz })}
                              className={`rounded-lg border py-1.5 text-xs font-bold font-mono-num ${
                                room.settings.poolSize === sz
                                  ? 'border-[#e8c547] bg-[#e8c547]/15 text-[#f0d060]'
                                  : 'border-[#2c303a] bg-[#181a20] text-zinc-400'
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

                <div className="flex flex-wrap items-center justify-center gap-3 pt-4">
                  <button
                    onClick={() => setScoutOpen(true)}
                    className="flex items-center gap-2 rounded-xl border border-[#2c303a] bg-[#1c1e24] px-4 py-3 text-sm font-semibold text-white hover:border-[#e8c547]/50"
                  >
                    <Database className="h-4 w-4 text-[#e8c547]" />
                    Scout &amp; Set Initial Bids ({preBids.length})
                  </button>

                  {isHost ? (
                    <>
                      <button
                        disabled={room.teams.length >= room.settings.maxTeams}
                        onClick={onAddBot}
                        className="flex items-center gap-2 rounded-xl border border-[#2c303a] bg-[#1c1e24] px-4 py-3 text-sm font-semibold text-zinc-200 hover:border-zinc-500 disabled:opacity-40"
                      >
                        <Bot className="h-4 w-4 text-sky-400" /> + Add AI Rival
                      </button>
                      <button
                        onClick={onStartAuction}
                        className="gold-gradient flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-bold text-[#101113] shadow-lg shadow-[#e8c547]/25 transition hover:brightness-105"
                      >
                        <Play className="h-4 w-4 fill-current" /> Start Live Auction
                      </button>
                    </>
                  ) : (
                    <div className="rounded-xl border border-[#2c303a] bg-[#14161b] px-4 py-3 text-xs text-zinc-400">
                      Waiting for host to start the gavel...
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : room.stage === 'COMPLETED' ? (
            <div className="card-surface flex flex-1 flex-col items-center justify-center rounded-2xl p-8 text-center">
              <Trophy className="h-14 w-14 text-[#e8c547]" />
              <h2 className="mt-4 font-display text-2xl font-bold text-white">Auction Round Complete!</h2>
              <p className="mt-2 max-w-md text-sm text-zinc-400">
                {room.soldHistory.length} players drafted · {room.unsoldPlayers.length} players unsold.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <button
                  onClick={() => setPowerOpen(true)}
                  className="gold-gradient flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold text-[#101113]"
                >
                  <Trophy className="h-4 w-4" /> View Final XI Power Rankings
                </button>
                <button
                  onClick={() => setTradeOpen(true)}
                  className="flex items-center gap-2 rounded-xl border border-[#2c303a] bg-[#181a20] px-5 py-3 text-sm font-bold text-[#f0d060] hover:border-[#e8c547]/50"
                >
                  <ArrowLeftRight className="h-4 w-4" /> Post-Auction Trade Desk
                </button>
                {isHost && room.unsoldPlayers.length > 0 && (
                  <button
                    onClick={onReauctionUnsold}
                    className="flex items-center gap-2 rounded-xl border border-[#e8c547]/40 bg-[#e8c547]/10 px-5 py-3 text-sm font-bold text-[#e8c547]"
                  >
                    <RotateCcw className="h-4 w-4" /> Accelerated Round ({room.unsoldPlayers.length} Unsold)
                  </button>
                )}
              </div>
            </div>
          ) : player ? (
            <div className="card-surface relative overflow-hidden rounded-2xl p-4 md:p-6">
              {/* SOLD / UNSOLD Overlay Stamp */}
              {(room.stage === 'SOLD_REVEAL' || room.stage === 'UNSOLD_REVEAL') && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/75 backdrop-blur-xs">
                  <div
                    className={`-rotate-6 rounded-2xl border-4 px-8 py-4 text-center shadow-2xl ${
                      room.stage === 'SOLD_REVEAL'
                        ? 'border-[#71b08c] bg-[#14261c]/95 text-[#8fd4ac]'
                        : 'border-rose-500 bg-[#261416]/95 text-rose-400'
                    }`}
                  >
                    <div className="font-display text-4xl font-black tracking-widest">
                      {room.stage === 'SOLD_REVEAL' ? 'SOLD!' : 'UNSOLD'}
                    </div>
                    <div className="mt-1 text-sm font-bold text-white">{room.lastRevealMessage}</div>
                  </div>
                </div>
              )}

              {/* Stage Pill + Set */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold uppercase tracking-wider ${
                      room.stage === 'INITIAL_BIDDING'
                        ? 'border-sky-400/40 bg-sky-400/15 text-sky-300'
                        : room.stage === 'PAUSED'
                          ? 'border-amber-400/40 bg-amber-400/15 text-amber-300'
                          : 'border-[#71b08c]/40 bg-[#71b08c]/15 text-[#8fd4ac]'
                    }`}
                  >
                    <Zap className="h-3 w-3" />
                    {room.stage === 'INITIAL_BIDDING'
                      ? 'Initial Bidding Open'
                      : room.stage === 'PAUSED'
                        ? 'Paused'
                        : 'Live Bidding'}
                  </span>
                  <span className="rounded-full border border-[#2c303a] bg-[#121317] px-3 py-1 text-[11px] font-medium text-zinc-300">
                    {player.set}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {room.stage === 'PAUSED' && (
                    <button
                      onClick={() => setTradeOpen(true)}
                      className="flex items-center gap-1 rounded-lg border border-[#e8c547]/40 bg-[#e8c547]/15 px-2.5 py-1 text-xs font-bold text-[#f0d060]"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" /> Open Trade Desk
                    </button>
                  )}
                  {isHost && (
                    <>
                      {room.stage === 'PAUSED' ? (
                        <button
                          onClick={onResumeAuction}
                          className="flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-300"
                        >
                          <Play className="h-3.5 w-3.5" /> Resume
                        </button>
                      ) : (
                        <button
                          onClick={onPauseAuction}
                          className="flex items-center gap-1 rounded-lg border border-[#2c303a] bg-[#181a20] px-2.5 py-1 text-xs font-semibold text-zinc-300"
                        >
                          <Pause className="h-3.5 w-3.5" /> Pause
                        </button>
                      )}
                      <button
                        onClick={onForceHammer}
                        className="flex items-center gap-1 rounded-lg border border-[#e8c547]/40 bg-[#e8c547]/15 px-2.5 py-1 text-xs font-semibold text-[#e8c547]"
                      >
                        <FastForward className="h-3.5 w-3.5" /> Hammer Now
                      </button>
                      {confirmEnd ? (
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => {
                              setConfirmEnd(false);
                              onEndAuction();
                            }}
                            className="flex items-center gap-1 rounded-lg border border-rose-500 bg-rose-500/25 px-2.5 py-1 text-xs font-bold text-rose-200"
                          >
                            <Flag className="h-3.5 w-3.5" /> Confirm End?
                          </button>
                          <button
                            onClick={() => setConfirmEnd(false)}
                            className="rounded-lg border border-[#2c303a] bg-[#181a20] px-2 py-1 text-xs text-zinc-400 hover:text-white"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setConfirmEnd(true)}
                          className="flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
                        >
                          <Flag className="h-3.5 w-3.5" /> End Auction
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Player Identity Hero */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#262932] bg-[#121317] p-4">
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
                          className="rounded-lg border border-[#2c303a] bg-[#181a20] p-1 text-zinc-400 hover:text-[#e8c547]"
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
                  <div className="text-center">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">OVR</div>
                    <div className="font-mono-num text-2xl font-black text-white">{player.ovr}</div>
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
                    className="rounded-xl border border-[#242730] bg-[#13151a] px-2 py-2 text-center"
                  >
                    <div className="text-[10px] font-semibold text-zinc-500">{st.label}</div>
                    <div className="mt-0.5 font-mono-num text-xs font-bold text-white">{st.val}</div>
                  </div>
                ))}
              </div>

              {/* Current Bid & Countdown Clock (11auction centerpiece!) */}
              <div className="mt-4 grid grid-cols-1 gap-3 rounded-2xl border border-[#2c303a] bg-[#13151a] p-4 sm:grid-cols-12 sm:items-center">
                <div className="sm:col-span-7">
                  <div className="flex items-center gap-2 text-xs text-zinc-400">
                    <span>Base Price:</span>
                    <span className="font-mono-num font-bold text-zinc-200">{formatLakhs(player.basePrice)}</span>
                    <span>·</span>
                    <span>{room.currentBid > 0 ? 'Current Bid' : 'Awaiting Initial Bid'}</span>
                  </div>
                  <div className="mt-1 font-mono-num text-3xl font-black tracking-tight text-white md:text-4xl">
                    {room.currentBid > 0 ? (
                      <span className="text-[#f0d060]">{formatLakhs(room.currentBid)}</span>
                    ) : (
                      <span className="text-sky-300">{formatLakhs(player.basePrice)}</span>
                    )}
                  </div>
                  <div className="mt-1 text-xs font-semibold">
                    {room.leadingTeamId ? (
                      <span className={isLeading ? 'text-[#71b08c]' : 'text-[#e8c547]'}>
                        {isLeading ? '✓ You are leading this bid!' : `${room.leadingTeamName} is leading`}
                      </span>
                    ) : (
                      <span className="text-zinc-400">Tap below to place the Initial Opening Bid</span>
                    )}
                  </div>
                </div>

                <div className="sm:col-span-5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-400">
                      {room.stage === 'INITIAL_BIDDING' ? 'Initial Window' : 'Bidding Window'}
                    </span>
                    <span
                      className={`font-mono-num text-2xl font-black ${
                        timerSecs <= 3 ? 'text-[#ff453a]' : 'text-white'
                      }`}
                    >
                      {String(timerSecs).padStart(2, '0')}s
                    </span>
                  </div>
                  <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[#22252e]">
                    <div
                      className={`h-full transition-all duration-100 ${
                        timerSecs <= 3 ? 'bg-[#ff453a]' : 'bg-[#e8c547]'
                      }`}
                      style={{ width: `${timerPct}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Bidding Action Paddles */}
              <div className="mt-4 space-y-2.5">
                {bidError && (
                  <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-300">
                    {bidError}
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
                        className={`flex flex-col items-center justify-center rounded-xl py-3 px-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-35 ${
                          q.primary
                            ? 'gold-gradient text-[#101113] shadow-md shadow-[#e8c547]/20 hover:brightness-105'
                            : 'border border-[#2e3340] bg-[#1a1d24] text-white hover:border-[#e8c547] hover:text-[#f0d060]'
                        }`}
                      >
                        <span className="font-mono-num text-sm">{q.label}</span>
                        {room.currentBid > 0 && (
                          <span className="mt-0.5 text-[10px] font-medium opacity-75 font-mono-num">
                            {formatLakhs(q.amount)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Custom Bid + Pass + Reactions */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex flex-1 items-center gap-1.5 min-w-[190px]">
                    <input
                      type="number"
                      min={minNextBid}
                      step={5}
                      value={customBidInput}
                      onChange={(e) => setCustomBidInput(e.target.value)}
                      placeholder={`Custom Lakhs (min ${minNextBid}L)`}
                      className="w-full rounded-xl border border-[#2c303a] bg-[#101113] px-3 py-2 text-xs text-white font-mono-num placeholder:text-zinc-500 focus:border-[#e8c547] focus:outline-none"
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
                      className="shrink-0 rounded-xl border border-[#e8c547]/50 bg-[#e8c547]/15 px-3 py-2 text-xs font-bold text-[#f0d060] disabled:opacity-40"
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
                    className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2 text-xs font-bold text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-35"
                  >
                    {myTeam?.passedCurrent ? 'Passed' : 'Pass'}
                  </button>

                  <div className="flex items-center gap-1 rounded-xl border border-[#262932] bg-[#121317] px-2 py-1">
                    {['🔥', '🔨', '💰', '😱', '👏'].map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => onSendReaction(em)}
                        className="rounded-lg p-1 text-sm transition hover:scale-125 hover:bg-[#1e2028]"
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
            <div className="card-surface rounded-2xl p-3.5">
              <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-zinc-400">
                <span>On Deck · Next Players</span>
                <button
                  onClick={() => setScoutOpen(true)}
                  className="text-[11px] font-semibold text-[#e8c547] hover:underline"
                >
                  {isHost ? 'Nominate / Set Initial Bid →' : 'Scout / Set Initial Bid →'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {room.upcomingPlayers.slice(0, 4).map((up) => (
                  <div
                    key={up.id}
                    className="rounded-xl border border-[#242730] bg-[#121317] px-3 py-2 text-xs"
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
                      <span className="font-mono-num text-[#e8c547]">{formatLakhs(up.basePrice)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* RIGHT COLUMN: Live Feed + Chat / Squads / Sold & Unsold */}
        <section className="card-surface flex flex-col rounded-2xl lg:col-span-3">
          <div className="grid grid-cols-3 border-b border-[#262932] bg-[#13151a] text-xs font-bold">
            {[
              { id: 'activity', label: 'Feed & Chat' },
              { id: 'squads', label: 'Squads' },
              { id: 'ledger', label: `Log (${room.soldHistory.length})` },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setRightTab(t.id as typeof rightTab)}
                className={`py-3 transition ${
                  rightTab === t.id
                    ? 'border-b-2 border-[#e8c547] text-[#e8c547]'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {rightTab === 'activity' && (
            <div className="flex flex-1 flex-col justify-between p-3 max-h-[560px] lg:max-h-[calc(100vh-180px)]">
              {/* Live Bid Ticker */}
              <div className="space-y-1.5 border-b border-[#242730] pb-3">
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
                        className="flex items-center justify-between rounded-lg bg-[#121317] px-2.5 py-1.5 text-xs"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: b.teamColor }}
                          />
                          <span className="truncate font-semibold text-zinc-200">{b.teamName}</span>
                          {b.isInitial && (
                            <span className="rounded bg-sky-500/20 px-1 text-[9px] font-bold text-sky-300">
                              INIT
                            </span>
                          )}
                          {b.isAutoProxy && (
                            <span className="rounded bg-emerald-500/20 px-1 text-[9px] font-bold text-emerald-300">
                              AUTO
                            </span>
                          )}
                        </div>
                        <span className="ml-2 shrink-0 font-mono-num font-bold text-[#f0d060]">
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
                          ? 'border border-[#262932] bg-[#14161b] text-zinc-300'
                          : 'bg-[#1a1c22] text-zinc-200'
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

                <form onSubmit={handleChatSubmit} className="mt-2 flex gap-1.5">
                  <input
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Banter with the room..."
                    maxLength={240}
                    className="w-full rounded-xl border border-[#2c303a] bg-[#101113] px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-[#e8c547] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-[#e8c547] px-3 text-[#101113] hover:brightness-105"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </form>
              </div>
            </div>
          )}

          {rightTab === 'squads' && inspectedTeam && (
            <div className="flex flex-1 flex-col p-3 max-h-[560px] lg:max-h-[calc(100vh-180px)]">
              <select
                value={inspectedTeam.id}
                onChange={(e) => setInspectTeamId(e.target.value)}
                className="w-full rounded-xl border border-[#2c303a] bg-[#101113] px-3 py-2 text-xs font-semibold text-white focus:border-[#e8c547] focus:outline-none"
              >
                {room.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.squad.length}/{room.settings.maxSquadSize}) · {formatLakhs(t.purseRemaining)}
                  </option>
                ))}
              </select>

              <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto pr-1">
                {inspectedTeam.squad.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#2b2f38] p-6 text-center text-xs text-zinc-500">
                    {inspectedTeam.name} hasn&apos;t bought any players yet.
                  </div>
                ) : (
                  inspectedTeam.squad.map((s) => (
                    <div
                      key={s.player.id}
                      className="flex items-center justify-between rounded-xl border border-[#242730] bg-[#121317] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-white">
                          {countryFlag(s.player.country)} {s.player.name}
                        </div>
                        <div className="text-[10px] text-zinc-400">
                          {s.player.role} · {s.player.tier} ({s.player.ovr} OVR)
                        </div>
                      </div>
                      <span className="ml-2 shrink-0 font-mono-num font-bold text-[#e8c547]">
                        {formatLakhs(s.soldPrice)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {rightTab === 'ledger' && (
            <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3 max-h-[560px] lg:max-h-[calc(100vh-180px)]">
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                  <span>Sold Players ({room.soldHistory.length})</span>
                </div>
                {room.soldHistory.length === 0 ? (
                  <div className="text-xs text-zinc-500">No players sold yet.</div>
                ) : (
                  <div className="space-y-1.5">
                    {room.soldHistory.slice(0, 25).map((s) => (
                      <div
                        key={s.player.id}
                        className="flex items-center justify-between rounded-lg border border-[#242730] bg-[#121317] px-2.5 py-1.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-white">{s.player.name}</div>
                          <div className="text-[10px] text-zinc-400">→ {s.teamName}</div>
                        </div>
                        <span className="font-mono-num font-bold text-[#e8c547]">
                          {formatLakhs(s.soldPrice)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="border-t border-[#242730] pt-3">
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-rose-400">
                  <span>Unsold ({room.unsoldPlayers.length})</span>
                  {isHost && room.unsoldPlayers.length > 0 && (
                    <button
                      onClick={onReauctionUnsold}
                      className="flex items-center gap-1 rounded bg-[#e8c547]/15 px-2 py-0.5 text-[10px] font-bold text-[#e8c547]"
                    >
                      <Hammer className="h-3 w-3" /> Re-Auction All
                    </button>
                  )}
                </div>
                <div className="space-y-1">
                  {room.unsoldPlayers.slice(0, 20).map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center justify-between rounded-lg bg-[#121317] px-2.5 py-1.5 text-xs"
                    >
                      <span className="truncate text-zinc-300">
                        {u.name} ({u.tier}·{u.ovr})
                      </span>
                      {isHost && (
                        <button
                          onClick={() => onNominatePlayer(u.id)}
                          className="ml-2 shrink-0 text-[10px] font-bold text-[#e8c547] hover:underline"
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
    </div>
  );
};
