import React from 'react';
import { AlertTriangle, Award, ShieldCheck, Sparkles, Trophy, X } from 'lucide-react';
import type { AuctionRoomState } from '../../shared/types.ts';
import {
  countryFlag,
  evaluateTeamSquad,
  formatLakhs,
  getPlayerStarBonus,
  ROLE_META,
  TIER_META,
} from '../../shared/utils.ts';

interface Props {
  open: boolean;
  onClose: () => void;
  room: AuctionRoomState;
}

export const SquadPowerModal: React.FC<Props> = ({ open, onClose, room }) => {
  if (!open) return null;

  const ranked = room.teams
    .map((t) => ({ team: t, metrics: evaluateTeamSquad(t) }))
    .sort((a, b) => b.metrics.projectedPoints - a.metrics.projectedPoints);

  return (
    <div className="modal modal-open z-50 bg-black/80 backdrop-blur-sm p-3 md:p-6">
      <div className="modal-box card-surface flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl p-0 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 bg-base-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Trophy className="h-5 w-5 text-primary" />
            <div>
              <h2 className="font-display text-lg font-bold text-white">Squad Standings &amp; XI Power Rankings</h2>
              <p className="text-xs text-zinc-400">
                Base XI (OVR × 8) + Tier &amp; High-OVR Star Bonus (S:+120, A:+65, B:+30, C:+10 + OVR&gt;70 scaling) + Balanced XI (requires ≥1 WK &amp; 5+ Bowlers).
              </p>
            </div>
          </div>
          <button onClick={onClose} className="btn btn-sm btn-square bg-base-300 border-white/10">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {ranked.map(({ team, metrics }, idx) => (
            <div key={team.id} className="card card-elevated rounded-2xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-9 w-9 items-center justify-center rounded-xl text-sm font-bold font-mono-num ${
                      idx === 0
                        ? 'bg-primary text-primary-content shadow-md shadow-primary/25'
                        : 'border border-white/10 bg-base-100 text-zinc-300'
                    }`}
                  >
                    #{idx + 1}
                  </div>
                  <div
                    className="flex h-10 w-10 items-center justify-center rounded-xl text-xs font-bold text-[#101113]"
                    style={{ backgroundColor: team.color }}
                  >
                    {team.shortCode}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-white">{team.name}</h3>
                      {team.isBot && <span className="badge badge-neutral badge-xs">AI</span>}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                      <span>Squad: {team.squad.length}/{room.settings.maxSquadSize}</span>
                      <span>Spent: {formatLakhs(metrics.totalSpent)}</span>
                      <span>Purse Left: {formatLakhs(team.purseRemaining)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <div className="text-right">
                    <div className="text-[11px] uppercase tracking-wider text-zinc-500">Best XI Avg OVR</div>
                    <div className="text-lg font-bold text-secondary font-mono-num">{metrics.avgXiOvr}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] uppercase tracking-wider text-zinc-500">Power Score</div>
                    <div className="flex items-center gap-1 text-lg font-bold text-primary font-mono-num">
                      <Award className="h-4 w-4" />
                      {metrics.projectedPoints.toLocaleString()} pts
                    </div>
                  </div>
                </div>
              </div>

              {/* Score Breakdown Strip */}
              <div className="stats stats-vertical sm:stats-horizontal mt-3 w-full border border-white/10 bg-base-100 rounded-xl">
                <div className="stat py-2 px-3">
                  <div className="stat-title text-[10px] uppercase text-zinc-500">Base XI (OVR×8)</div>
                  <div className="stat-value text-sm font-mono-num text-white">
                    {metrics.baseXiPoints.toLocaleString()} pts
                  </div>
                </div>
                <div className="stat py-2 px-3">
                  <div className="stat-title flex items-center gap-1 text-[10px] uppercase text-zinc-500">
                    <Sparkles className="h-3 w-3 text-primary" /> Tier &amp; OVR Bonus
                  </div>
                  <div className="stat-value text-sm font-mono-num text-primary">
                    +{metrics.tierAndOvrBonus.toLocaleString()} pts
                  </div>
                </div>
                <div className="stat py-2 px-3">
                  <div className="stat-title text-[10px] uppercase text-zinc-500">Balance XI Bonus</div>
                  <div
                    className={`stat-value text-sm font-mono-num ${
                      metrics.balanceBonus >= 120
                        ? 'text-success'
                        : metrics.balanceBonus > 0
                          ? 'text-warning'
                          : 'text-error'
                    }`}
                  >
                    {metrics.balanceBonus >= 0 ? `+${metrics.balanceBonus}` : metrics.balanceBonus} pts
                  </div>
                </div>
              </div>

              {/* Role Breakdown & Balance Warnings */}
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                {(['BAT', 'WK', 'AR', 'BOWL'] as const).map((r) => (
                  <span key={r} className={`rounded-md border px-2 py-0.5 font-semibold ${ROLE_META[r].color}`}>
                    {r}: {metrics.roles[r]}
                  </span>
                ))}
                {metrics.hasWicketkeeper && metrics.hasFiveBowlers && metrics.roles.BAT >= 3 ? (
                  <span className="ml-auto flex items-center gap-1 text-xs font-medium text-success">
                    <ShieldCheck className="h-3.5 w-3.5" /> Full Balanced XI (≥1 WK, 5+ Bowlers, ≥3 BAT)
                  </span>
                ) : (
                  team.squad.length > 0 &&
                  metrics.warnings.length > 0 && (
                    <span className="ml-auto flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-error">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      {metrics.warnings.join(' · ')}
                    </span>
                  )
                )}
              </div>

              {/* Squad Chips */}
              {metrics.sorted.length > 0 ? (
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {metrics.sorted.map((s) => {
                    const starBonus = getPlayerStarBonus(s.player.ovr, s.player.tier);
                    return (
                      <div
                        key={s.player.id}
                        className="flex items-center justify-between rounded-xl border border-white/10 bg-base-100 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span>{countryFlag(s.player.country)}</span>
                            <span className="truncate font-semibold text-white">{s.player.name}</span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-400">
                            <span>{s.player.role}</span>
                            <span>·</span>
                            <span className={TIER_META[s.player.tier].textClass}>
                              {s.player.tier} ({s.player.ovr})
                            </span>
                            {starBonus > 0 && (
                              <span className="badge badge-success badge-soft badge-xs font-mono-num">
                                +{starBonus}
                              </span>
                            )}
                          </div>
                        </div>
                        <span className="ml-2 shrink-0 font-mono-num font-bold text-primary">
                          {formatLakhs(s.soldPrice)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-3 rounded-xl border border-dashed border-white/10 p-3 text-center text-xs text-zinc-500">
                  No players drafted yet.
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
