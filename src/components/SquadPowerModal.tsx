import React from 'react';
import { Award, ShieldCheck, Trophy, X } from 'lucide-react';
import type { AuctionRoomState, TeamState } from '../../shared/types.ts';
import { countryFlag, formatLakhs, ROLE_META, TIER_META } from '../../shared/utils.ts';

interface Props {
  open: boolean;
  onClose: () => void;
  room: AuctionRoomState;
}

function evaluateTeam(team: TeamState) {
  const sorted = [...team.squad].sort((a, b) => b.player.ovr - a.player.ovr);
  const xi = sorted.slice(0, 11);
  const avgXiOvr = xi.length ? Math.round(xi.reduce((acc, s) => acc + s.player.ovr, 0) / xi.length) : 0;
  const totalOvr = sorted.reduce((acc, s) => acc + s.player.ovr, 0);
  const roles = { BAT: 0, BOWL: 0, AR: 0, WK: 0 };
  for (const s of team.squad) roles[s.player.role] += 1;

  // Balance bonus if team has >=1 WK, >=3 BAT, >=3 BOWL, >=1 AR
  let balanceBonus = 0;
  if (roles.WK >= 1) balanceBonus += 40;
  if (roles.BAT >= 3) balanceBonus += 40;
  if (roles.BOWL >= 3) balanceBonus += 40;
  if (roles.AR >= 1) balanceBonus += 30;

  const projectedPoints = xi.reduce((acc, s) => acc + s.player.ovr * 8, 0) + balanceBonus;
  const totalSpent = team.squad.reduce((acc, s) => acc + s.soldPrice, 0);

  return { avgXiOvr, totalOvr, roles, projectedPoints, totalSpent, sorted };
}

export const SquadPowerModal: React.FC<Props> = ({ open, onClose, room }) => {
  if (!open) return null;

  const ranked = room.teams
    .map((t) => ({ team: t, metrics: evaluateTeam(t) }))
    .sort((a, b) => b.metrics.projectedPoints - a.metrics.projectedPoints);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm md:p-6">
      <div className="card-surface flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#262932] bg-[#141519] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Trophy className="h-5 w-5 text-[#e8c547]" />
            <div>
              <h2 className="text-lg font-bold text-white">Squad Standings &amp; XI Power Rankings</h2>
              <p className="text-xs text-zinc-400">
                Projected fantasy matchday score based on each franchise&apos;s Best XI OVR and role balance.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-[#2c303a] bg-[#1c1e24] p-2 text-zinc-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {ranked.map(({ team, metrics }, idx) => (
            <div
              key={team.id}
              className="card-elevated rounded-2xl p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-9 w-9 items-center justify-center rounded-xl text-sm font-bold font-mono-num ${
                      idx === 0
                        ? 'bg-[#e8c547] text-[#101113]'
                        : 'border border-[#2c303a] bg-[#101113] text-zinc-300'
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
                      {team.isBot && (
                        <span className="rounded bg-zinc-700/60 px-1.5 py-0.5 text-[10px] text-zinc-300">AI</span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                      <span>Squad: {team.squad.length}/{room.settings.maxSquadSize}</span>
                      <span>Spent: {formatLakhs(metrics.totalSpent)}</span>
                      <span>Purse Left: {formatLakhs(team.purseRemaining)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <div className="text-[11px] uppercase tracking-wider text-zinc-500">Best XI Avg OVR</div>
                    <div className="text-lg font-bold text-[#71b08c] font-mono-num">{metrics.avgXiOvr}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] uppercase tracking-wider text-zinc-500">Power Score</div>
                    <div className="flex items-center gap-1 text-lg font-bold text-[#e8c547] font-mono-num">
                      <Award className="h-4 w-4" />
                      {metrics.projectedPoints.toLocaleString()} pts
                    </div>
                  </div>
                </div>
              </div>

              {/* Role Breakdown */}
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                {(['BAT', 'WK', 'AR', 'BOWL'] as const).map((r) => (
                  <span key={r} className={`rounded-md border px-2 py-0.5 font-semibold ${ROLE_META[r].color}`}>
                    {r}: {metrics.roles[r]}
                  </span>
                ))}
                {metrics.roles.WK >= 1 && metrics.roles.BAT >= 3 && metrics.roles.BOWL >= 3 && (
                  <span className="ml-auto flex items-center gap-1 text-xs font-medium text-emerald-400">
                    <ShieldCheck className="h-3.5 w-3.5" /> Balanced XI Bonus (+120 pts)
                  </span>
                )}
              </div>

              {/* Squad Chips */}
              {metrics.sorted.length > 0 ? (
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {metrics.sorted.map((s) => (
                    <div
                      key={s.player.id}
                      className="flex items-center justify-between rounded-xl border border-[#262932] bg-[#121317] px-3 py-2 text-xs"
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
                        </div>
                      </div>
                      <span className="ml-2 shrink-0 font-bold text-[#e8c547] font-mono-num">
                        {formatLakhs(s.soldPrice)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mt-3 rounded-xl border border-dashed border-[#2b2f38] p-3 text-center text-xs text-zinc-500">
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
