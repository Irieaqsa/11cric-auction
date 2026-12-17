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
  ShieldCheck,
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
    <div className="stadium-glow min-h-screen flex flex-col">
      {/* Top Navbar (daisyUI navbar) */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0e1014]/85 backdrop-blur-md">
        <div className="navbar mx-auto max-w-7xl px-4 md:px-6 min-h-16">
          <div className="navbar-start gap-3">
            <div className="gold-gradient flex h-10 w-10 items-center justify-center rounded-xl text-[#101113] shadow-lg shadow-primary/25">
              <Gavel className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-1.5 font-display text-xl font-bold tracking-tight text-white">
                <span>11Cric</span>
                <span className="text-primary">Auction</span>
                <span className="badge badge-primary badge-soft badge-xs font-mono-num ml-1 hidden sm:inline-flex">
                  LIVE
                </span>
              </div>
              <p className="text-[11px] text-zinc-400">Men&apos;s Test · ODI · T20I Real-Time Draft</p>
            </div>
          </div>

          <div className="navbar-end gap-2">
            {activeRooms.length > 0 && (
              <button
                type="button"
                onClick={() => setTab('join')}
                className="btn btn-sm btn-ghost border border-white/10 hidden sm:inline-flex gap-1.5 text-xs"
              >
                <span className="status status-success animate-pulse" />
                {activeRooms.length} Active Room{activeRooms.length > 1 ? 's' : ''}
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenScout(format)}
              className="btn btn-sm btn-outline border-primary/40 text-primary hover:bg-primary hover:text-primary-content gap-1.5"
            >
              <Database className="h-3.5 w-3.5" />
              Explore {totalDbPlayers > 0 ? totalDbPlayers.toLocaleString() : '11,400+'} Players
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 md:px-6 md:py-10">
        {/* Hero + Room Panel */}
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
          {/* Left Hero Column */}
          <div className="space-y-6 lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3.5 py-1.5 text-xs font-semibold text-primary">
              <Flame className="h-3.5 w-3.5" />
              Free Multiplayer · Virtual Purse · Zero Real Money
            </div>

            <h1 className="font-display text-4xl font-bold leading-[1.1] tracking-tight text-white md:text-5xl">
              Auction night,{' '}
              <span className="bg-gradient-to-r from-[#f5d870] via-[#e8c547] to-[#71b08c] bg-clip-text text-transparent">
                across all 3 formats.
              </span>
            </h1>

            <p className="max-w-xl text-sm md:text-base leading-relaxed text-zinc-400">
              Create a private room, share one invite link, and battle 2–6 friends (or AI rivals) through{' '}
              <strong className="text-zinc-200">Initial Bidding</strong>,{' '}
              <strong className="text-zinc-200">Proxy Auto-Bids</strong>, and{' '}
              <strong className="text-zinc-200">Live Gavel Wars</strong> on thousands of real men&apos;s
              cricketers — from ₹10L rookies to ₹2 Cr legends.
            </p>

            {/* Quick Key Metrics (daisyUI stats) */}
            <div className="stats stats-horizontal w-full border border-white/10 bg-base-200/80 shadow-lg rounded-2xl">
              <div className="stat py-3 px-4">
                <div className="stat-title text-[11px] text-zinc-400">Total Cricketers</div>
                <div className="stat-value text-xl md:text-2xl font-mono-num text-primary">
                  {totalDbPlayers > 0 ? totalDbPlayers.toLocaleString() : '11,427'}
                </div>
                <div className="stat-desc text-[10px] text-zinc-500">Test · ODI · T20I</div>
              </div>
              <div className="stat py-3 px-4">
                <div className="stat-title text-[11px] text-zinc-400">Room Size</div>
                <div className="stat-value text-xl md:text-2xl font-mono-num text-white">2–6</div>
                <div className="stat-desc text-[10px] text-zinc-500">Friends or AI</div>
              </div>
              <div className="stat py-3 px-4">
                <div className="stat-title text-[11px] text-zinc-400">Base Tiers</div>
                <div className="stat-value text-xl md:text-2xl font-mono-num text-secondary">S → F</div>
                <div className="stat-desc text-[10px] text-zinc-500">₹10L to ₹2 Cr</div>
              </div>
            </div>

            {/* 3 Format Cards */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(['TEST', 'ODI', 'T20I'] as CricketFormat[]).map((fmt) => {
                const info = summary?.[fmt];
                const meta = FORMAT_META[fmt];
                const selected = format === fmt && tab === 'create';
                return (
                  <div
                    key={fmt}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setFormat(fmt);
                      setTab('create');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        setFormat(fmt);
                        setTab('create');
                      }
                    }}
                    className={`card cursor-pointer rounded-2xl border p-4 text-left transition-all duration-150 ${
                      selected
                        ? 'border-primary bg-base-300/80 shadow-lg shadow-primary/15 -translate-y-0.5'
                        : 'border-white/10 bg-base-200/70 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${meta.accent}`}>
                        {fmt}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenScout(fmt);
                        }}
                        className="link link-hover text-[11px] font-semibold text-zinc-400 hover:text-primary"
                      >
                        Scout →
                      </button>
                    </div>
                    <div className="mt-3 font-mono-num text-2xl font-bold text-white">
                      {info ? info.total.toLocaleString() : '3,000+'}
                    </div>
                    <div className="text-xs font-medium text-zinc-400">Men&apos;s Cricketers</div>
                    {info && (
                      <div className="mt-2 flex flex-wrap gap-1 text-[10px] text-zinc-400 font-mono-num">
                        <span className="text-amber-300">S:{info.tiers.S}</span>
                        <span>·</span>
                        <span className="text-emerald-300">A:{info.tiers.A}</span>
                        <span>·</span>
                        <span className="text-sky-300">B:{info.tiers.B}</span>
                        <span>·</span>
                        <span>C-F:{info.tiers.C + info.tiers.D + info.tiers.F}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* How a room works (daisyUI card + steps) */}
            <div className="card card-surface rounded-2xl p-5">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-primary">
                  <Sparkles className="h-3.5 w-3.5" /> How Your Auction Room Works
                </div>
                <span className="badge badge-ghost badge-xs text-zinc-400">4-Stage Flow</span>
              </div>
              <ul className="steps steps-vertical sm:steps-horizontal w-full text-xs mb-4">
                <li className="step step-primary font-semibold">Create &amp; Share</li>
                <li className="step step-primary font-semibold">Initial / Proxy</li>
                <li className="step step-primary font-semibold">Live Gavel</li>
                <li className="step step-secondary font-semibold">Trade &amp; XI Rank</li>
              </ul>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-base-100/80 p-3">
                  <div className="text-xs font-bold text-white">01 · Initial Bidding &amp; Proxy</div>
                  <p className="mt-1 text-xs text-zinc-400">
                    Open at Base Price (₹10L–₹2Cr) or pre-set Initial &amp; Max Auto-Bids in Scout.
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-base-100/80 p-3">
                  <div className="text-xs font-bold text-white">02 · 12s Gavel Reset</div>
                  <p className="mt-1 text-xs text-zinc-400">
                    Every valid bid resets the clock while protecting your mandatory slot reserve.
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-base-100/80 p-3">
                  <div className="text-xs font-bold text-white">03 · Unbiased Quality Tiers</div>
                  <p className="mt-1 text-xs text-zinc-400">
                    Real career stats rate every player uniformly from Tier F (₹10L) to Tier S (₹2Cr).
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-base-100/80 p-3">
                  <div className="text-xs font-bold text-white">04 · Balanced XI &amp; Trades</div>
                  <p className="mt-1 text-xs text-zinc-400">
                    Earn Star &amp; High-OVR bonuses, hit ≥1 WK + 5 Bowlers, and swap via the Trade Desk.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right Action Panel: Create / Join */}
          <div className="lg:col-span-6">
            <div className="card card-surface overflow-hidden rounded-2xl shadow-2xl">
              <div className="border-b border-white/10 bg-base-200/90 p-2">
                <div role="tablist" className="tabs tabs-box grid grid-cols-2 bg-base-100 p-1 rounded-xl">
                  <button
                    type="button"
                    role="tab"
                    onClick={() => {
                      setTab('create');
                      setError('');
                    }}
                    className={`tab h-10 gap-2 text-sm font-bold rounded-lg transition ${
                      tab === 'create' ? 'tab-active bg-primary text-primary-content' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Plus className="h-4 w-4" /> Create Room
                  </button>
                  <button
                    type="button"
                    role="tab"
                    onClick={() => {
                      setTab('join');
                      setError('');
                    }}
                    className={`tab h-10 gap-2 text-sm font-bold rounded-lg transition ${
                      tab === 'join' ? 'tab-active bg-primary text-primary-content' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Globe className="h-4 w-4" /> Join Room
                  </button>
                </div>
              </div>

              {tab === 'create' ? (
                <form onSubmit={handleCreate} className="space-y-4 p-5 md:p-6">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="form-control w-full">
                      <span className="label-text text-xs font-semibold text-zinc-300">Your Franchise Name</span>
                      <input
                        value={hostName}
                        onChange={(e) => setHostName(e.target.value)}
                        placeholder="e.g. Royal Challengers"
                        maxLength={24}
                        className="input input-bordered mt-1.5 w-full bg-base-100 border-white/15 focus:border-primary text-sm"
                      />
                    </label>
                    <label className="form-control w-full">
                      <span className="label-text text-xs font-semibold text-zinc-300">Room Title</span>
                      <input
                        value={roomName}
                        onChange={(e) => setRoomName(e.target.value)}
                        placeholder="Friday Night Draft"
                        maxLength={36}
                        className="input input-bordered mt-1.5 w-full bg-base-100 border-white/15 focus:border-primary text-sm"
                      />
                    </label>
                  </div>

                  {/* Format selector */}
                  <div>
                    <label className="block text-xs font-semibold text-zinc-300">
                      Cricket Format (3,000+ Real Men&apos;s Players Each)
                    </label>
                    <div className="mt-1.5 grid grid-cols-3 gap-2">
                      {(['TEST', 'ODI', 'T20I'] as CricketFormat[]).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => setFormat(fmt)}
                          className={`btn h-auto flex-col py-2.5 rounded-xl border ${
                            format === fmt
                              ? 'border-primary bg-primary/15 text-primary'
                              : 'border-white/10 bg-base-100 text-zinc-400 hover:text-white hover:border-white/25'
                          }`}
                        >
                          <span className="text-xs font-bold">{fmt}</span>
                          <span className="text-[10px] font-normal opacity-80 font-mono-num">
                            {summary?.[fmt].total.toLocaleString() || '3,000+'} players
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Competing Players (2 to 6) & Pool Size (100, 200, 500, Full) */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <div className="flex items-center justify-between text-xs font-semibold text-zinc-300">
                        <span>Competing Players (2–6)</span>
                        <span className="badge badge-primary badge-soft badge-sm font-mono-num">
                          {maxTeams} Teams
                        </span>
                      </div>
                      <div className="join mt-1.5 grid grid-cols-5 w-full">
                        {[2, 3, 4, 5, 6].map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => setMaxTeams(cnt)}
                            className={`join-item btn btn-sm font-mono-num text-xs ${
                              maxTeams === cnt
                                ? 'btn-primary text-primary-content'
                                : 'bg-base-100 border-white/10 text-zinc-400 hover:text-white'
                            }`}
                          >
                            {cnt}P
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs font-semibold text-zinc-300">
                        <span>Auction Pool Size</span>
                        <span className="badge badge-secondary badge-soft badge-sm font-mono-num">
                          {effectivePoolCount.toLocaleString()}
                        </span>
                      </div>
                      <div className="join mt-1.5 grid grid-cols-4 w-full">
                        {([100, 200, 500, 'ALL'] as const).map((sz) => (
                          <button
                            key={String(sz)}
                            type="button"
                            onClick={() => setPoolSize(sz)}
                            className={`join-item btn btn-sm font-mono-num text-xs ${
                              poolSize === sz
                                ? 'btn-primary text-primary-content'
                                : 'bg-base-100 border-white/10 text-zinc-400 hover:text-white'
                            }`}
                          >
                            {sz === 'ALL' ? 'All' : sz}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Pool Sufficiency Guard Alert */}
                  <div className="alert alert-success alert-soft rounded-xl py-2.5 px-3 text-[11px]">
                    <ShieldCheck className="h-4 w-4 shrink-0" />
                    <span>
                      Max squad slots needed: <strong>{maxTeams} × {maxSquadSize} = {totalSlotsNeeded}</strong> ·{' '}
                      Pool guarantees <strong>{effectivePoolCount.toLocaleString()}</strong> cricketers
                      {poolSize !== 'ALL' && poolSize < minRequiredPool
                        ? ` (auto-expanded from ${poolSize} → ${minRequiredPool})`
                        : ' (surplus guaranteed)'}
                    </span>
                  </div>

                  {/* Purse, Squad, Timer */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="flex items-center gap-1 text-xs font-semibold text-zinc-300">
                        <Coins className="h-3.5 w-3.5 text-primary" /> Purse
                      </label>
                      <select
                        value={purse}
                        onChange={(e) => setPurse(Number(e.target.value))}
                        className="select select-bordered select-sm mt-1.5 w-full bg-base-100 border-white/15 text-xs"
                      >
                        <option value={5000}>₹50 Cr</option>
                        <option value={10000}>₹100 Cr (11auction)</option>
                        <option value={12000}>₹120 Cr</option>
                        <option value={15000}>₹150 Cr</option>
                      </select>
                    </div>
                    <div>
                      <label className="flex items-center gap-1 text-xs font-semibold text-zinc-300">
                        <Users className="h-3.5 w-3.5 text-secondary" /> Max Squad
                      </label>
                      <select
                        value={maxSquadSize}
                        onChange={(e) => setMaxSquadSize(Number(e.target.value))}
                        className="select select-bordered select-sm mt-1.5 w-full bg-base-100 border-white/15 text-xs"
                      >
                        <option value={11}>11 Players</option>
                        <option value={15}>15 Players</option>
                        <option value={18}>18 Players</option>
                        <option value={25}>25 Players</option>
                      </select>
                    </div>
                    <div>
                      <label className="flex items-center gap-1 text-xs font-semibold text-zinc-300">
                        <Radio className="h-3.5 w-3.5 text-error" /> Bid Clock
                      </label>
                      <select
                        value={bidTimerSeconds}
                        onChange={(e) => setBidTimerSeconds(Number(e.target.value))}
                        className="select select-bordered select-sm mt-1.5 w-full bg-base-100 border-white/15 text-xs"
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
                      <Layers className="h-3.5 w-3.5 text-primary" /> Auction Pool Progression
                    </label>
                    <select
                      value={poolOrder}
                      onChange={(e) => setPoolOrder(e.target.value as PoolOrderMode)}
                      className="select select-bordered select-sm mt-1.5 w-full bg-base-100 border-white/15 text-xs"
                    >
                      <option value="TIER_MIX">Balanced Quality Mix (Icons, Stars &amp; Budget Gems interleaved)</option>
                      <option value="MARQUEE_FIRST">Marquee Icons First (Tier S → A → B → C → D → F)</option>
                      <option value="BY_SET">By Auction Set (Marquee → Batters → WK → AR → Bowlers)</option>
                      <option value="WORST_TO_BEST">Zero to Hero (Worst Tier F ₹10L → Best Tier S ₹2Cr)</option>
                      <option value="RANDOM_FULL">Full Pool Shuffle (All Randomized)</option>
                    </select>
                  </div>

                  {/* Quality Tiers filter */}
                  <div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-zinc-300">Player Quality Tiers Included</span>
                      <button
                        type="button"
                        onClick={() => setTiersIncluded(ALL_TIERS)}
                        className="link link-primary text-[11px]"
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
                                : 'border-white/10 bg-base-100 text-zinc-500 opacity-55'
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
                    <div className="alert alert-error alert-soft rounded-xl py-2 px-3 text-xs">
                      <span>{error}</span>
                    </div>
                  )}

                  <button
                    disabled={busy}
                    type="submit"
                    className="btn btn-primary w-full h-12 rounded-xl text-sm font-bold shadow-lg shadow-primary/20"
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
                      className="input input-bordered mt-1.5 w-full bg-base-100 border-white/15 focus:border-primary text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-zinc-300">6-Character Room Code</label>
                    <input
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      placeholder="9UP6VX"
                      maxLength={8}
                      className="input input-bordered mt-1.5 w-full h-14 bg-base-100 border-white/15 focus:border-primary text-center font-mono-num text-2xl font-bold uppercase tracking-[0.25em] text-primary"
                    />
                  </div>

                  {error && (
                    <div className="alert alert-error alert-soft rounded-xl py-2 px-3 text-xs">
                      <span>{error}</span>
                    </div>
                  )}

                  <button
                    disabled={busy}
                    type="submit"
                    className="btn btn-primary w-full h-12 rounded-xl text-sm font-bold shadow-lg shadow-primary/20"
                  >
                    <ArrowRight className="h-4 w-4" />
                    {busy ? 'Joining...' : 'Join Live Room'}
                  </button>

                  {/* Live public rooms list */}
                  <div className="divider text-[11px] text-zinc-500 my-2">
                    Active Rooms Online ({activeRooms.length})
                  </div>
                  {activeRooms.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-white/10 p-5 text-center text-xs text-zinc-500">
                      No active rooms right now. Create one to invite friends!
                    </div>
                  ) : (
                    <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                      {activeRooms.map((r) => (
                        <button
                          key={r.roomCode}
                          type="button"
                          onClick={() => setJoinCode(r.roomCode)}
                          className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-base-100 px-3.5 py-2.5 text-left transition hover:border-primary/50"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-white text-sm">{r.roomName}</span>
                              <span className="badge badge-primary badge-soft badge-xs font-bold">
                                {r.format}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-zinc-400">
                              {r.teamCount}/{r.maxTeams} teams · {r.poolCount.toLocaleString()} pool · {formatLakhs(r.startingPurse)} · {r.stage}
                            </div>
                          </div>
                          <span className="badge badge-outline badge-primary font-mono-num text-xs font-bold">
                            {r.roomCode}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </form>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
