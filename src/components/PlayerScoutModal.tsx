import React, { useEffect, useState } from 'react';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Gavel,
  Search,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import type { CricketFormat, Player, PlayerRole, PreBidWatch, QualityTier } from '../../shared/types.ts';
import { countryFlag, formatLakhs, ROLE_META, TIER_META } from '../../shared/utils.ts';

interface Props {
  open: boolean;
  onClose: () => void;
  format: CricketFormat;
  onChangeFormat?: (fmt: CricketFormat) => void;
  countries: string[];
  roomCode?: string;
  canNominate?: boolean;
  allowProxy?: boolean;
  soldPlayerIds?: Set<string>;
  preBids?: PreBidWatch[];
  onNominate?: (playerId: string) => void;
  onSavePreBid?: (watch: PreBidWatch) => void;
  onRemovePreBid?: (playerId: string) => void;
}

export const PlayerScoutModal: React.FC<Props> = ({
  open,
  onClose,
  format,
  onChangeFormat,
  countries,
  roomCode,
  canNominate,
  allowProxy,
  soldPlayerIds,
  preBids = [],
  onNominate,
  onSavePreBid,
  onRemovePreBid,
}) => {
  const [q, setQ] = useState('');
  const [role, setRole] = useState<PlayerRole | 'ALL'>('ALL');
  const [tier, setTier] = useState<QualityTier | 'ALL'>('ALL');
  const [country, setCountry] = useState('ALL');
  const [sortBy, setSortBy] = useState<'ovr_desc' | 'ovr_asc' | 'runs_desc' | 'wickets_desc' | 'matches_desc'>('ovr_desc');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<{ total: number; totalPages: number; players: Player[] }>({
    total: 0,
    totalPages: 1,
    players: [],
  });

  const [editingPreBid, setEditingPreBid] = useState<Player | null>(null);
  const [initAmt, setInitAmt] = useState(0);
  const [maxAmt, setMaxAmt] = useState(0);

  useEffect(() => {
    setPage(1);
  }, [format, q, role, tier, country, sortBy]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({
          format,
          q,
          role,
          tier,
          country,
          sortBy,
          page: String(page),
          limit: '24',
        });
        const res = await fetch(`/api/players?${qs.toString()}`);
        const json = await res.json();
        if (!cancelled) setData(json);
      } catch {
        // ignore transient errors
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 160);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, format, q, role, tier, country, sortBy, page]);

  if (!open) return null;

  const preBidMap = new Map(preBids.map((b) => [b.playerId, b]));

  return (
    <div className="modal modal-open z-50 bg-black/80 backdrop-blur-sm p-3 md:p-6">
      <div className="modal-box card-surface flex h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl p-0 shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-base-200 px-5 py-4">
          <div>
            <div className="flex items-center gap-2.5">
              <Sparkles className="h-5 w-5 text-primary" />
              <h2 className="font-display text-lg font-bold tracking-tight text-white">
                {format} Men&apos;s Cricketer Database &amp; Scout
              </h2>
              <span className="badge badge-primary badge-soft font-mono-num text-xs font-bold">
                {data.total.toLocaleString()} players
              </span>
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">
              {roomCode
                ? 'Search all players worst-to-best, set Initial Opening Bids / Auto-Proxy ceilings, or nominate (Host only).'
                : 'Explore real international career stats, quality tiers (S to F), and dynamic auction base prices.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {onChangeFormat && (
              <div className="join bg-base-100 p-0.5 rounded-xl border border-white/10">
                {(['TEST', 'ODI', 'T20I'] as CricketFormat[]).map((fmt) => (
                  <button
                    key={fmt}
                    onClick={() => onChangeFormat(fmt)}
                    className={`join-item btn btn-xs font-bold ${
                      format === fmt ? 'btn-primary text-primary-content' : 'btn-ghost text-zinc-400'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            )}
            <button onClick={onClose} className="btn btn-sm btn-square bg-base-300 border-white/10">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Filters Bar */}
        <div className="grid grid-cols-1 gap-2.5 border-b border-white/10 bg-base-200/60 px-5 py-3 md:grid-cols-12">
          <div className="relative md:col-span-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500 z-10" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, country, era..."
              className="input input-bordered input-sm w-full bg-base-100 border-white/15 pl-9 text-sm focus:border-primary"
            />
          </div>

          <div className="md:col-span-2">
            <select
              value={tier}
              onChange={(e) => setTier(e.target.value as QualityTier | 'ALL')}
              className="select select-bordered select-sm w-full bg-base-100 border-white/15 text-xs"
            >
              <option value="ALL">All Tiers (S → F)</option>
              <option value="S">Tier S · Marquee (₹2Cr)</option>
              <option value="A">Tier A · Elite (₹1.5Cr)</option>
              <option value="B">Tier B · Starter (₹1Cr)</option>
              <option value="C">Tier C · Solid (₹50L)</option>
              <option value="D">Tier D · Depth (₹20L)</option>
              <option value="F">Tier F · Rookie (₹10L)</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as PlayerRole | 'ALL')}
              className="select select-bordered select-sm w-full bg-base-100 border-white/15 text-xs"
            >
              <option value="ALL">All Roles</option>
              <option value="BAT">Batters</option>
              <option value="BOWL">Bowlers</option>
              <option value="AR">All-Rounders</option>
              <option value="WK">Wicketkeepers</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="select select-bordered select-sm w-full bg-base-100 border-white/15 text-xs"
            >
              <option value="ALL">All Countries</option>
              {countries.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <div className="relative">
              <ArrowUpDown className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500 z-10" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="select select-bordered select-sm w-full bg-base-100 border-white/15 pl-8 text-xs"
              >
                <option value="ovr_desc">Best → Worst (OVR)</option>
                <option value="ovr_asc">Worst → Best (OVR)</option>
                <option value="runs_desc">Most Runs</option>
                <option value="wickets_desc">Most Wickets</option>
                <option value="matches_desc">Most Matches</option>
              </select>
            </div>
          </div>
        </div>

        {/* Grid */}
        <div className="flex-1 overflow-y-auto p-4 md:p-5">
          {loading ? (
            <div className="flex h-64 items-center justify-center gap-2 text-sm text-zinc-400">
              <span className="loading loading-spinner loading-sm text-primary" />
              Scanning {format} database...
            </div>
          ) : data.players.length === 0 ? (
            <div className="flex h-64 flex-col items-center justify-center text-sm text-zinc-500">
              No players matched your filters.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {data.players.map((p) => {
                const tMeta = TIER_META[p.tier];
                const rMeta = ROLE_META[p.role];
                const isSold = soldPlayerIds?.has(p.id);
                const watch = preBidMap.get(p.id);

                return (
                  <div
                    key={p.id}
                    className={`card card-elevated flex flex-col justify-between rounded-xl p-3.5 transition hover:border-white/25 ${
                      isSold ? 'opacity-60' : ''
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-base">{countryFlag(p.country)}</span>
                            <h3 className="truncate font-semibold text-white">{p.name}</h3>
                            {p.cricinfoId && (
                              <a
                                href={`https://www.espncricinfo.com/ci/content/player/${p.cricinfoId}.html`}
                                target="_blank"
                                rel="noreferrer"
                                title="View on ESPNcricinfo"
                                className="text-zinc-500 hover:text-primary"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
                            <span>{p.country}</span>
                            <span>·</span>
                            <span>{p.span}</span>
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <div className="flex items-center gap-1.5">
                            <span className={`rounded-md border px-1.5 py-0.5 text-[11px] font-bold ${rMeta.color}`}>
                              {rMeta.label}
                            </span>
                            <span
                              className={`rounded-md border px-1.5 py-0.5 text-[11px] font-bold font-mono-num ${tMeta.badgeClass}`}
                            >
                              {p.tier} · {p.ovr}
                            </span>
                          </div>
                          <span className="text-xs font-bold text-primary font-mono-num">
                            Base {formatLakhs(p.basePrice)}
                          </span>
                        </div>
                      </div>

                      {/* Mini stats */}
                      <div className="mt-3 grid grid-cols-4 gap-1.5 rounded-lg border border-white/10 bg-base-100 p-2 text-center text-[11px]">
                        <div>
                          <div className="text-zinc-500">MAT</div>
                          <div className="font-bold text-white font-mono-num">{p.matches}</div>
                        </div>
                        <div>
                          <div className="text-zinc-500">RUNS</div>
                          <div className="font-bold text-white font-mono-num">{p.runs.toLocaleString()}</div>
                        </div>
                        <div>
                          <div className="text-zinc-500">AVG</div>
                          <div className="font-bold text-white font-mono-num">
                            {p.battingAvg > 0 ? p.battingAvg.toFixed(1) : '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">WKTS</div>
                          <div className="font-bold text-white font-mono-num">{p.wickets}</div>
                        </div>
                      </div>
                    </div>

                    {roomCode && (
                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/10 pt-2.5">
                        {isSold ? (
                          <span className="badge badge-success badge-soft badge-sm font-semibold">Already Drafted</span>
                        ) : (
                          <>
                            {allowProxy && onSavePreBid && (
                              <button
                                onClick={() => {
                                  setEditingPreBid(p);
                                  setInitAmt(watch?.initialBid || p.basePrice);
                                  setMaxAmt(watch?.maxAutoBid || p.basePrice * 2);
                                }}
                                className={`btn btn-xs gap-1 ${
                                  watch
                                    ? 'btn-success btn-soft'
                                    : 'bg-base-100 border-white/10 text-zinc-300 hover:border-primary/50 hover:text-primary'
                                }`}
                              >
                                <Target className="h-3.5 w-3.5" />
                                {watch
                                  ? `Initial ${formatLakhs(watch.initialBid)} / Max ${formatLakhs(watch.maxAutoBid)}`
                                  : 'Set Initial / Proxy'}
                              </button>
                            )}
                            {canNominate && onNominate && (
                              <button
                                onClick={() => onNominate(p.id)}
                                className="btn btn-xs ml-auto border-primary/35 bg-primary/15 text-primary hover:bg-primary hover:text-primary-content gap-1"
                              >
                                <Gavel className="h-3.5 w-3.5" />
                                Nominate Next
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Pagination Footer */}
        <div className="flex items-center justify-between border-t border-white/10 bg-base-200 px-5 py-3 text-xs text-zinc-400">
          <span>
            Page <strong className="text-white">{page}</strong> of{' '}
            <strong className="text-white">{data.totalPages}</strong> ({data.total.toLocaleString()} total)
          </span>
          <div className="join">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="join-item btn btn-xs bg-base-300 border-white/10 gap-1"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </button>
            <button
              disabled={page >= data.totalPages}
              onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
              className="join-item btn btn-xs bg-base-300 border-white/10 gap-1"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Pre-Bid / Proxy Sub-Modal */}
      {editingPreBid && (
        <div className="modal modal-open z-60 bg-black/75 p-4">
          <div className="modal-box card-elevated w-full max-w-md rounded-2xl p-5 shadow-2xl">
            <h3 className="font-display text-base font-bold text-white">
              Set Initial Bid &amp; Proxy Ceiling · {editingPreBid.name}
            </h3>
            <p className="mt-1 text-xs text-zinc-400">
              When {editingPreBid.name} enters the block, your Initial Bid opens automatically, and your Proxy
              will counter-bid up to your Max Auto-Bid ceiling.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-zinc-300">
                  Initial Opening Bid (Lakhs · Base {formatLakhs(editingPreBid.basePrice)})
                </label>
                <input
                  type="number"
                  min={editingPreBid.basePrice}
                  step={5}
                  value={initAmt}
                  onChange={(e) => setInitAmt(Number(e.target.value))}
                  className="input input-bordered input-sm mt-1 w-full bg-base-100 border-white/15 font-mono-num"
                />
                <div className="mt-1 text-xs font-semibold text-primary">{formatLakhs(initAmt)}</div>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300">Max Auto-Bid Ceiling (Lakhs)</label>
                <input
                  type="number"
                  min={initAmt}
                  step={10}
                  value={maxAmt}
                  onChange={(e) => setMaxAmt(Number(e.target.value))}
                  className="input input-bordered input-sm mt-1 w-full bg-base-100 border-white/15 font-mono-num"
                />
                <div className="mt-1 text-xs font-semibold text-success">{formatLakhs(maxAmt)}</div>
              </div>
            </div>
            <div className="modal-action justify-between">
              {preBidMap.has(editingPreBid.id) && onRemovePreBid ? (
                <button
                  onClick={() => {
                    onRemovePreBid(editingPreBid.id);
                    setEditingPreBid(null);
                  }}
                  className="btn btn-sm btn-error btn-soft"
                >
                  Clear Pre-Bid
                </button>
              ) : (
                <div />
              )}
              <div className="flex gap-2">
                <button onClick={() => setEditingPreBid(null)} className="btn btn-sm btn-ghost">
                  Cancel
                </button>
                <button
                  onClick={() => {
                    onSavePreBid?.({
                      playerId: editingPreBid.id,
                      initialBid: Math.max(editingPreBid.basePrice, initAmt),
                      maxAutoBid: Math.max(initAmt, maxAmt),
                    });
                    setEditingPreBid(null);
                  }}
                  className="btn btn-sm btn-primary font-bold"
                >
                  Save Initial Bid
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
