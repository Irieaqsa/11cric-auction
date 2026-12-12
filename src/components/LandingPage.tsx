import React, { useState } from 'react';
import {
  ArrowRight,
  Coins,
  Database,
  Flame,
  Gavel,
  Globe,
  Layers,
  Play,
  Plus,
  Radio,
  Search,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import type {
  CricketFormat,
  PoolOrderMode,
  PublicRoomSummary,
  QualityTier,
  RoomSettings,
} from '../../shared/types.ts';
import { FORMAT_META, formatLakhs, getMinRequiredPoolSize, TIER_META } from '../../shared/utils.ts';

export interface DatasetSummary {
  TEST: { total: number; tiers: Record<QualityTier, number>; countries: string[]; sets: string[] };
  ODI: { total: number; tiers: Record<QualityTier, number>; countries: string[]; sets: string[] };
  T20I: { total: number; tiers: Record<QualityTier, number>; countries: string[]; sets: string[] };
}

interface Props {
  summary: DatasetSummary | null;
  activeRooms: PublicRoomSummary[];
  initialJoinCode?: string;
  onCreateRoom: (payload: { roomName: string; hostName: string; settings: Partial<RoomSettings> }) => Promise<void>;
  onJoinRoom: (roomCode: string, managerName: string) => Promise<void>;
  onOpenScout: (format: CricketFormat) => void;
}

const ALL_TIERS: QualityTier[] = ['S', 'A', 'B', 'C', 'D', 'F'];

export const LandingPage: React.FC<Props> = ({
  summary,
  activeRooms,
  initialJoinCode = '',
  onCreateRoom,
  onJoinRoom,
  onOpenScout,
}) => {
  const [tab, setTab] = useState<'create' | 'join'>(initialJoinCode ? 'join' : 'create');

  // Create form
  const [hostName, setHostName] = useState(() => localStorage.getItem('cric11_name') || '');
  const [roomName, setRoomName] = useState('Midnight Mega Auction');
  const [format, setFormat] = useState<CricketFormat>('T20I');
  const [maxTeams, setMaxTeams] = useState(6);
  const [poolSize, setPoolSize] = useState<number | 'ALL'>(200);
  const [purse, setPurse] = useState(10000); // ₹100 Cr
  const [maxSquadSize, setMaxSquadSize] = useState(15);
  const [bidTimerSeconds, setBidTimerSeconds] = useState(12);
  const [poolOrder, setPoolOrder] = useState<PoolOrderMode>('TIER_MIX');
  const [tiersIncluded, setTiersIncluded] = useState<QualityTier[]>(ALL_TIERS);

  const minRequiredPool = getMinRequiredPoolSize(maxTeams, maxSquadSize);
  const totalSlotsNeeded = maxTeams * maxSquadSize;
  const formatTotal = summary?.[format]?.total || 3000;
  const effectivePoolCount =
    poolSize === 'ALL'
      ? formatTotal
      : Math.min(formatTotal, Math.max(poolSize, minRequiredPool));

  // Join form
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [joinName, setJoinName] = useState(() => localStorage.getItem('cric11_name') || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const toggleTier = (t: QualityTier) => {
    setTiersIncluded((prev) =>
      prev.includes(t) ? (prev.length > 1 ? prev.filter((x) => x !== t) : prev) : [...prev, t]
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const mgr = hostName.trim() || 'Captain XI';
    localStorage.setItem('cric11_name', mgr);
    setBusy(true);
    try {
      await onCreateRoom({
        roomName: roomName.trim() || `${format} Champions Room`,
        hostName: mgr,
        settings: {
          format,
          maxTeams,
          poolSize,
          startingPurse: purse,
          maxSquadSize,
          minSquadSize: Math.min(11, maxSquadSize),
          bidTimerSeconds,
          poolOrder,
          tiersIncluded,
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create room');
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!joinCode.trim()) {
      setError('Enter a 6-character room code');
      return;
    }
    const mgr = joinName.trim() || 'Challenger XI';
    localStorage.setItem('cric11_name', mgr);
    setBusy(true);
    try {
      await onJoinRoom(joinCode.trim().toUpperCase(), mgr);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join room');
    } finally {
      setBusy(false);
    }
  };

  const totalDbPlayers =
    (summary?.TEST.total || 0) + (summary?.ODI.total || 0) + (summary?.T20I.total || 0);

  return (
    <div className="stadium-glow min-h-screen">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-[#22252e] bg-[#101113]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 md:px-6">
          <div className="flex items-center gap-2.5">
            <div className="gold-gradient flex h-9 w-9 items-center justify-center rounded-xl text-[#101113] shadow-lg shadow-[#e8c547]/20">
              <Gavel className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-1.5 font-display text-lg font-bold tracking-tight text-white">
                <span>11Cric</span>
                <span className="text-[#e8c547]">Auction</span>
              </div>
              <p className="text-[11px] text-zinc-400">Live Men&apos;s Test · ODI · T20I Draft Arena</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => onOpenScout(format)}
              className="flex items-center gap-1.5 rounded-xl border border-[#2c303a] bg-[#181a20] px-3.5 py-2 text-xs font-semibold text-zinc-200 transition hover:border-[#e8c547]/50 hover:text-[#e8c547]"
            >
              <Database className="h-3.5 w-3.5 text-[#e8c547]" />
              Explore {totalDbPlayers > 0 ? totalDbPlayers.toLocaleString() : '11,000+'} Players
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 md:px-6 md:py-12">
        {/* Hero + Room Panel */}
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
          {/* Left Hero Column */}
          <div className="space-y-6 lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#e8c547]/30 bg-[#e8c547]/10 px-3.5 py-1 text-xs font-semibold text-[#f0d060]">
              <Flame className="h-3.5 w-3.5" />
              Free Multiplayer · Virtual Purse · Zero Real Money
            </div>

            <h1 className="font-display text-4xl font-bold leading-tight tracking-tight text-white md:text-5xl">
              Auction night,{' '}
              <span className="bg-gradient-to-r from-[#f0d060] via-[#e8c547] to-[#71b08c] bg-clip-text text-transparent">
                across all 3 formats.
              </span>
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-zinc-400">
              Create a live room, share one invite link, and battle friends (or smart AI rivals) through
              <strong className="text-zinc-200"> Initial Bidding</strong>,{' '}
              <strong className="text-zinc-200">Proxy Auto-Bids</strong>, and{' '}
              <strong className="text-zinc-200">Live 12s Gavel Wars</strong> on thousands of real men&apos;s
              cricketers — from ₹10L fringe rookies to ₹2 Cr legends.
            </p>

            {/* 3 Format Cards */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(['TEST', 'ODI', 'T20I'] as CricketFormat[]).map((fmt) => {
                const info = summary?.[fmt];
                const meta = FORMAT_META[fmt];
                const selected = format === fmt && tab === 'create';
                return (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => {
                      setFormat(fmt);
                      setTab('create');
                    }}
                    className={`rounded-2xl border p-4 text-left transition ${
                      selected
                        ? 'border-[#e8c547] bg-[#1b1c22] shadow-lg shadow-[#e8c547]/10'
                        : 'border-[#262932] bg-[#15171c] hover:border-[#383d4a]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${meta.accent}`}>
                        {fmt}
                      </span>
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenScout(fmt);
                        }}
                        className="text-[11px] font-medium text-zinc-400 underline-offset-2 hover:text-[#e8c547] hover:underline"
                      >
                        Scout →
                      </span>
                    </div>
                    <div className="mt-3 font-mono-num text-2xl font-bold text-white">
                      {info ? info.total.toLocaleString() : '2,000+'}
                    </div>
                    <div className="text-xs font-medium text-zinc-400">Men&apos;s Cricketers</div>
                    {info && (
                      <div className="mt-2 flex flex-wrap gap-1 text-[10px] text-zinc-400">
                        <span>S:{info.tiers.S}</span>
                        <span>·</span>
                        <span>A:{info.tiers.A}</span>
                        <span>·</span>
                        <span>B:{info.tiers.B}</span>
                        <span>·</span>
                        <span>C-F:{info.tiers.C + info.tiers.D + info.tiers.F}</span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* How a room works (11auction inspired) */}
            <div className="card-surface rounded-2xl p-5">
              <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#e8c547]">
                <Sparkles className="h-3.5 w-3.5" /> How Your Auction Room Works
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#242730] bg-[#121317] p-3">
                  <div className="text-xs font-bold text-white">01 · Initial Bidding &amp; Proxy</div>
                  <p className="mt-1 text-xs text-zinc-400">
                    Open the floor at Base Price (₹10L–₹2Cr) or pre-set your Initial Bid &amp; Max Auto-Bid in the Scout drawer.
                  </p>
                </div>
                <div className="rounded-xl border border-[#242730] bg-[#121317] p-3">
                  <div className="text-xs font-bold text-white">02 · Live 12s Gavel Reset</div>
                  <p className="mt-1 text-xs text-zinc-400">
                    Every valid bid resets the countdown clock. Outsmart friends or AI managers without blowing your purse reserve.
                  </p>
                </div>
                <div className="rounded-xl border border-[#242730] bg-[#121317] p-3">
                  <div className="text-xs font-bold text-white">03 · Worst-to-Best Quality Tiers</div>
                  <p className="mt-1 text-xs text-zinc-400">
                    Real ESPNcricinfo &amp; Cricsheet stats rate every player from Tier F (₹10L) up to Tier S Marquee Icons (₹2Cr).
                  </p>
                </div>
                <div className="rounded-xl border border-[#242730] bg-[#121317] p-3">
                  <div className="text-xs font-bold text-white">04 · Best XI Power Standings</div>
                  <p className="mt-1 text-xs text-zinc-400">
                    Draft a balanced XI (BAT/WK/AR/BOWL) and compare squad strength &amp; simulated matchday scores live.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right Action Panel: Create / Join */}
          <div className="lg:col-span-6">
            <div className="card-surface overflow-hidden rounded-2xl shadow-2xl">
              <div className="grid grid-cols-2 border-b border-[#262932] bg-[#13151a]">
                <button
                  type="button"
                  onClick={() => {
                    setTab('create');
                    setError('');
                  }}
                  className={`flex items-center justify-center gap-2 py-4 text-sm font-bold transition ${
                    tab === 'create'
                      ? 'border-b-2 border-[#e8c547] bg-[#181a20] text-[#e8c547]'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Plus className="h-4 w-4" /> Create Room
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('join');
                    setError('');
                  }}
                  className={`flex items-center justify-center gap-2 py-4 text-sm font-bold transition ${
                    tab === 'join'
                      ? 'border-b-2 border-[#e8c547] bg-[#181a20] text-[#e8c547]'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Globe className="h-4 w-4" /> Join Room
                </button>
              </div>

              {tab === 'create' ? (
                <form onSubmit={handleCreate} className="space-y-4 p-5 md:p-6">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-zinc-300">Your Franchise Name</label>
                      <input
                        value={hostName}
                        onChange={(e) => setHostName(e.target.value)}
                        placeholder="e.g. Royal Challengers"
                        maxLength={24}
                        className="mt-1.5 w-full rounded-xl border border-[#2c303a] bg-[#101113] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#e8c547] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-zinc-300">Room Title</label>
                      <input
                        value={roomName}
                        onChange={(e) => setRoomName(e.target.value)}
                        placeholder="Friday Night Draft"
                        maxLength={36}
                        className="mt-1.5 w-full rounded-xl border border-[#2c303a] bg-[#101113] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#e8c547] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Format selector */}
                  <div>
                    <label className="block text-xs font-semibold text-zinc-300">Cricket Format (2,000+ Real Men&apos;s Players Each)</label>
                    <div className="mt-1.5 grid grid-cols-3 gap-2">
                      {(['TEST', 'ODI', 'T20I'] as CricketFormat[]).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => setFormat(fmt)}
                          className={`rounded-xl border px-3 py-2.5 text-center text-xs font-bold transition ${
                            format === fmt
                              ? 'border-[#e8c547] bg-[#e8c547]/15 text-[#f0d060]'
                              : 'border-[#2c303a] bg-[#101113] text-zinc-400 hover:text-white'
                          }`}
                        >
                          <div>{fmt}</div>
                          <div className="mt-0.5 text-[10px] font-normal opacity-80">
                            {summary?.[fmt].total.toLocaleString() || '2,000+'} players
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Competing Players (2 to 6) & Pool Size (100, 200, 500, Full) */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="flex items-center justify-between text-xs font-semibold text-zinc-300">
                        <span>Competing Players (2–6)</span>
                        <span className="font-mono-num text-[#e8c547]">{maxTeams} Teams</span>
                      </label>
                      <div className="mt-1.5 grid grid-cols-5 gap-1.5">
                        {[2, 3, 4, 5, 6].map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => setMaxTeams(cnt)}
                            className={`rounded-xl border py-2 font-mono-num text-xs font-bold transition ${
                              maxTeams === cnt
                                ? 'border-[#e8c547] bg-[#e8c547]/15 text-[#f0d060]'
                                : 'border-[#2c303a] bg-[#101113] text-zinc-400 hover:text-white'
                            }`}
                          >
                            {cnt}P
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="flex items-center justify-between text-xs font-semibold text-zinc-300">
                        <span>Auction Pool Size</span>
                        <span className="font-mono-num text-emerald-400">{effectivePoolCount.toLocaleString()} Cricketers</span>
                      </label>
                      <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                        {([100, 200, 500, 'ALL'] as const).map((sz) => (
                          <button
                            key={String(sz)}
                            type="button"
                            onClick={() => setPoolSize(sz)}
                            className={`rounded-xl border py-2 font-mono-num text-xs font-bold transition ${
                              poolSize === sz
                                ? 'border-[#e8c547] bg-[#e8c547]/15 text-[#f0d060]'
                                : 'border-[#2c303a] bg-[#101113] text-zinc-400 hover:text-white'
                            }`}
                          >
                            {sz === 'ALL' ? 'All' : sz}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Pool Sufficiency Guard Indicator */}
                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
                    <span>
                      Max squad slots needed: <strong>{maxTeams} × {maxSquadSize} = {totalSlotsNeeded}</strong> ·{' '}
                      Pool guarantees <strong>{effectivePoolCount.toLocaleString()}</strong> cricketers
                      {poolSize !== 'ALL' && poolSize < minRequiredPool
                        ? ` (auto-expanded from ${poolSize} → ${minRequiredPool} so every team has surplus options)`
                        : ' (plenty of surplus options!)'}
                    </span>
                  </div>

                  {/* Purse, Squad, Timer */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="flex items-center gap-1 text-xs font-semibold text-zinc-300">
                        <Coins className="h-3.5 w-3.5 text-[#e8c547]" /> Purse
                      </label>
                      <select
                        value={purse}
                        onChange={(e) => setPurse(Number(e.target.value))}
                        className="mt-1.5 w-full rounded-xl border border-[#2c303a] bg-[#101113] px-2.5 py-2 text-xs text-white focus:border-[#e8c547] focus:outline-none"
                      >
                        <option value={5000}>₹50 Cr</option>
                        <option value={10000}>₹100 Cr (11auction)</option>
                        <option value={12000}>₹120 Cr</option>
                        <option value={15000}>₹150 Cr</option>
                      </select>
                    </div>
                    <div>
                      <label className="flex items-center gap-1 text-xs font-semibold text-zinc-300">
                        <Users className="h-3.5 w-3.5 text-[#71b08c]" /> Max Squad
                      </label>
                      <select
                        value={maxSquadSize}
                        onChange={(e) => setMaxSquadSize(Number(e.target.value))}
                        className="mt-1.5 w-full rounded-xl border border-[#2c303a] bg-[#101113] px-2.5 py-2 text-xs text-white focus:border-[#e8c547] focus:outline-none"
                      >
                        <option value={11}>11 Players</option>
                        <option value={15}>15 Players</option>
                        <option value={18}>18 Players</option>
                        <option value={25}>25 Players</option>
                      </select>
                    </div>
                    <div>
                      <label className="flex items-center gap-1 text-xs font-semibold text-zinc-300">
                        <Radio className="h-3.5 w-3.5 text-rose-400" /> Bid Clock
                      </label>
                      <select
                        value={bidTimerSeconds}
                        onChange={(e) => setBidTimerSeconds(Number(e.target.value))}
                        className="mt-1.5 w-full rounded-xl border border-[#2c303a] bg-[#101113] px-2.5 py-2 text-xs text-white focus:border-[#e8c547] focus:outline-none"
                      >
                        <option value={8}>8s Blitz</option>
                        <option value={12}>12s Standard</option>
                        <option value={15}>15s Tactical</option>
                        <option value={20}>20s Relaxed</option>
                      </select>
                    </div>
                  </div>

                  {/* Pool Order */}
                  <div>
                    <label className="flex items-center gap-1 text-xs font-semibold text-zinc-300">
                      <Layers className="h-3.5 w-3.5 text-[#e8c547]" /> Auction Pool Progression
                    </label>
                    <select
                      value={poolOrder}
                      onChange={(e) => setPoolOrder(e.target.value as PoolOrderMode)}
                      className="mt-1.5 w-full rounded-xl border border-[#2c303a] bg-[#101113] px-3 py-2 text-xs text-white focus:border-[#e8c547] focus:outline-none"
                    >
                      <option value="TIER_MIX">Balanced Quality Mix (Icons, Stars &amp; Budget Gems interleaved)</option>
                      <option value="MARQUEE_FIRST">Marquee Icons First (Tier S → A → B → C → D → F)</option>
                      <option value="BY_SET">By Auction Set (Marquee → Batters → WK → AR → Bowlers)</option>
                      <option value="WORST_TO_BEST">Zero to Hero (Worst Tier F ₹10L → Best Tier S ₹2Cr)</option>
                      <option value="RANDOM_FULL">Full Pool Shuffle (All 2,000+ Randomized)</option>
                    </select>
                  </div>

                  {/* Quality Tiers filter */}
                  <div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-zinc-300">Player Quality Tiers Included (Base Prices)</span>
                      <button
                        type="button"
                        onClick={() => setTiersIncluded(ALL_TIERS)}
                        className="text-[11px] text-[#e8c547] hover:underline"
                      >
                        Select All
                      </button>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                      {ALL_TIERS.map((t) => {
                        const active = tiersIncluded.includes(t);
                        const meta = TIER_META[t];
                        return (
                          <button
                            key={t}
                            type="button"
                            onClick={() => toggleTier(t)}
                            className={`rounded-xl border px-2 py-2 text-center transition ${
                              active
                                ? `${meta.badgeClass} shadow-sm`
                                : 'border-[#262932] bg-[#101113] text-zinc-500 opacity-60'
                            }`}
                          >
                            <div className="text-xs font-bold">Tier {t}</div>
                            <div className="text-[10px] font-mono-num">{formatLakhs(meta.baseLakhs)}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {error && (
                    <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-300">
                      {error}
                    </div>
                  )}

                  <button
                    disabled={busy}
                    type="submit"
                    className="gold-gradient flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-bold text-[#101113] shadow-lg shadow-[#e8c547]/20 transition hover:brightness-105 disabled:opacity-60"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    {busy ? 'Creating Room...' : 'Start Auction Room'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleJoin} className="space-y-4 p-5 md:p-6">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-300">Your Franchise Name</label>
                    <input
                      value={joinName}
                      onChange={(e) => setJoinName(e.target.value)}
                      placeholder="e.g. Mumbai Mavericks"
                      maxLength={24}
                      className="mt-1.5 w-full rounded-xl border border-[#2c303a] bg-[#101113] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#e8c547] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-zinc-300">6-Character Room Code</label>
                    <input
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      placeholder="e.g. 9UP6VX"
                      maxLength={8}
                      className="mt-1.5 w-full rounded-xl border border-[#2c303a] bg-[#101113] px-3.5 py-3 text-center font-mono-num text-xl font-bold uppercase tracking-[0.25em] text-[#e8c547] placeholder:text-zinc-600 focus:border-[#e8c547] focus:outline-none"
                    />
                  </div>

                  {error && (
                    <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-300">
                      {error}
                    </div>
                  )}

                  <button
                    disabled={busy}
                    type="submit"
                    className="gold-gradient flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-bold text-[#101113] shadow-lg shadow-[#e8c547]/20 transition hover:brightness-105 disabled:opacity-60"
                  >
                    <ArrowRight className="h-4 w-4" />
                    {busy ? 'Joining...' : 'Join Live Room'}
                  </button>

                  {/* Live public rooms list */}
                  <div className="border-t border-[#262932] pt-4">
                    <div className="mb-2 flex items-center justify-between text-xs font-semibold text-zinc-400">
                      <span>Active Rooms Online ({activeRooms.length})</span>
                    </div>
                    {activeRooms.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[#2b2f38] p-4 text-center text-xs text-zinc-500">
                        No active rooms right now. Create one to invite friends!
                      </div>
                    ) : (
                      <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                        {activeRooms.map((r) => (
                          <button
                            key={r.roomCode}
                            type="button"
                            onClick={() => setJoinCode(r.roomCode)}
                            className="flex w-full items-center justify-between rounded-xl border border-[#262932] bg-[#121317] px-3.5 py-2.5 text-left transition hover:border-[#e8c547]/50"
                          >
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-white text-sm">{r.roomName}</span>
                                <span className="rounded bg-[#e8c547]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#e8c547]">
                                  {r.format}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-zinc-400">
                                {r.teamCount}/{r.maxTeams} teams · {r.poolCount.toLocaleString()} pool · {formatLakhs(r.startingPurse)} · {r.stage}
                              </div>
                            </div>
                            <span className="font-mono-num text-sm font-bold text-[#e8c547]">{r.roomCode}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
