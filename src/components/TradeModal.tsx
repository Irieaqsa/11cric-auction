import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Check, Pause, Play, X, XCircle } from 'lucide-react';
import type { AuctionRoomState, TeamState } from '../../shared/types.ts';
import { countryFlag, formatLakhs, ROLE_META, TIER_META } from '../../shared/utils.ts';

interface Props {
  open: boolean;
  onClose: () => void;
  room: AuctionRoomState;
  myTeamId: string;
  canPauseForTrade: boolean;
  canResumeFromTrade: boolean;
  onPauseAuction: () => void;
  onResumeAuction: () => void;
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

export const TradeModal: React.FC<Props> = ({
  open,
  onClose,
  room,
  myTeamId,
  canPauseForTrade,
  canResumeFromTrade,
  onPauseAuction,
  onResumeAuction,
  onProposeTrade,
  onRespondTrade,
  onCancelTrade,
}) => {
  const myTeam = room.teams.find((t) => t.id === myTeamId);
  const rivals = useMemo(
    () => room.teams.filter((t) => t.id !== myTeamId && t.squad.length > 0),
    [room.teams, myTeamId]
  );

  const [partnerId, setPartnerId] = useState<string>('');
  const effectivePartnerId =
    rivals.find((r) => r.id === partnerId)?.id || rivals[0]?.id || '';
  const partner: TeamState | undefined = rivals.find((r) => r.id === effectivePartnerId);

  const [offeredIds, setOfferedIds] = useState<string[]>([]);
  const [requestedIds, setRequestedIds] = useState<string[]>([]);
  const [cashDirection, setCashDirection] = useState<'PAY' | 'REQUEST'>('PAY');
  const [cashLakhs, setCashLakhs] = useState<number>(100);
  const [note, setNote] = useState('');

  if (!open || !myTeam) return null;

  const isTradeStageOpen = room.stage === 'PAUSED' || room.stage === 'COMPLETED';

  const toggleId = (id: string, list: string[], setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const cashFromProposer = cashDirection === 'PAY' ? Math.max(0, cashLakhs) : 0;
  const cashFromRecipient = cashDirection === 'REQUEST' ? Math.max(0, cashLakhs) : 0;

  const myNewCount = myTeam.squad.length - offeredIds.length + requestedIds.length;
  const partnerNewCount = partner
    ? partner.squad.length - requestedIds.length + offeredIds.length
    : 0;

  const netCashToPartner = cashFromProposer - cashFromRecipient;
  const myNewPurse = myTeam.purseRemaining - netCashToPartner;
  const partnerNewPurse = partner ? partner.purseRemaining + netCashToPartner : 0;

  const canSend =
    isTradeStageOpen &&
    !!partner &&
    (offeredIds.length > 0 || requestedIds.length > 0) &&
    myNewCount <= room.settings.maxSquadSize &&
    partnerNewCount <= room.settings.maxSquadSize &&
    myNewPurse >= 0 &&
    partnerNewPurse >= 0;

  const handlePropose = () => {
    if (!canSend || !partner) return;
    onProposeTrade({
      toTeamId: partner.id,
      offeredPlayerIds: offeredIds,
      requestedPlayerIds: requestedIds,
      cashFromProposer,
      cashFromRecipient,
      note,
    });
    setOfferedIds([]);
    setRequestedIds([]);
    setNote('');
  };

  const findPlayerInfo = (teamId: string, pid: string) => {
    const t = room.teams.find((x) => x.id === teamId);
    return t?.squad.find((s) => s.player.id === pid)?.player;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm md:p-6">
      <div className="card-surface flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#262932] bg-[#141519] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <ArrowLeftRight className="h-5 w-5 text-[#e8c547]" />
            <div>
              <h2 className="text-lg font-bold text-white">Franchise Trade Desk (Players + Cash)</h2>
              <p className="text-xs text-zinc-400">
                Swap drafted players with desired money to fix squad roles or unlock surplus purse.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!isTradeStageOpen && canPauseForTrade && (
              <button
                onClick={onPauseAuction}
                className="flex items-center gap-1.5 rounded-xl bg-amber-500/20 border border-amber-400/40 px-3.5 py-2 text-xs font-bold text-amber-300 hover:bg-amber-500/30"
              >
                <Pause className="h-3.5 w-3.5" /> Pause Auction to Trade
              </button>
            )}
            {room.stage === 'PAUSED' && canResumeFromTrade && (
              <button
                onClick={onResumeAuction}
                className="flex items-center gap-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/40 px-3.5 py-2 text-xs font-bold text-emerald-300 hover:bg-emerald-500/30"
              >
                <Play className="h-3.5 w-3.5" /> Resume Auction
              </button>
            )}
            <button
              onClick={onClose}
              className="rounded-lg border border-[#2c303a] bg-[#1c1e24] p-2 text-zinc-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {!isTradeStageOpen && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              {canPauseForTrade
                ? 'Auction is live. Click "Pause Auction to Trade" above to freeze the clock and execute player + cash trades.'
                : 'Trades can be proposed when the auction is Paused (by Host or a full-squad franchise with purse remaining) or Completed.'}
            </div>
          )}

          {/* Propose New Trade */}
          {rivals.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#2c303a] p-6 text-center text-xs text-zinc-500">
              No other franchises have drafted players to trade with yet.
            </div>
          ) : (
            <div className="card-elevated rounded-2xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm font-bold text-white">Propose New Trade</div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-zinc-400">Trade Partner:</span>
                  <select
                    value={effectivePartnerId}
                    onChange={(e) => {
                      setPartnerId(e.target.value);
                      setRequestedIds([]);
                    }}
                    className="rounded-xl border border-[#2c303a] bg-[#101113] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    {rivals.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} {r.isBot ? '(AI)' : ''} · {r.squad.length}/{room.settings.maxSquadSize} ·{' '}
                        {formatLakhs(r.purseRemaining)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {/* My Squad Selection */}
                <div className="rounded-xl border border-[#262932] bg-[#121317] p-3">
                  <div className="mb-2 flex items-center justify-between text-xs font-bold text-zinc-300">
                    <span>You Send ({myTeam.name})</span>
                    <span className="font-mono-num text-[#e8c547]">Purse: {formatLakhs(myTeam.purseRemaining)}</span>
                  </div>
                  <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                    {myTeam.squad.length === 0 ? (
                      <div className="py-4 text-center text-xs text-zinc-500">No players in your squad</div>
                    ) : (
                      myTeam.squad.map((s) => {
                        const checked = offeredIds.includes(s.player.id);
                        return (
                          <button
                            key={s.player.id}
                            type="button"
                            onClick={() => toggleId(s.player.id, offeredIds, setOfferedIds)}
                            className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                              checked
                                ? 'border-[#e8c547] bg-[#e8c547]/15'
                                : 'border-[#252832] bg-[#171920] hover:border-[#393f4e]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-white">
                                {countryFlag(s.player.country)} {s.player.name}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-zinc-400">
                                <span className={`rounded border px-1 ${ROLE_META[s.player.role].color}`}>
                                  {s.player.role}
                                </span>
                                <span className={TIER_META[s.player.tier].textClass}>
                                  {s.player.tier}·{s.player.ovr}
                                </span>
                              </div>
                            </div>
                            <span className="ml-2 font-mono-num font-bold text-[#e8c547]">
                              {formatLakhs(s.soldPrice)}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Partner Squad Selection */}
                <div className="rounded-xl border border-[#262932] bg-[#121317] p-3">
                  <div className="mb-2 flex items-center justify-between text-xs font-bold text-zinc-300">
                    <span>You Receive ({partner?.name})</span>
                    <span className="font-mono-num text-emerald-400">
                      Purse: {formatLakhs(partner?.purseRemaining || 0)}
                    </span>
                  </div>
                  <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                    {partner?.squad.map((s) => {
                      const checked = requestedIds.includes(s.player.id);
                      return (
                        <button
                          key={s.player.id}
                          type="button"
                          onClick={() => toggleId(s.player.id, requestedIds, setRequestedIds)}
                          className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                            checked
                              ? 'border-emerald-400 bg-emerald-500/15'
                              : 'border-[#252832] bg-[#171920] hover:border-[#393f4e]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-white">
                              {countryFlag(s.player.country)} {s.player.name}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-zinc-400">
                              <span className={`rounded border px-1 ${ROLE_META[s.player.role].color}`}>
                                {s.player.role}
                              </span>
                              <span className={TIER_META[s.player.tier].textClass}>
                                {s.player.tier}·{s.player.ovr}
                              </span>
                            </div>
                          </div>
                          <span className="ml-2 font-mono-num font-bold text-[#e8c547]">
                            {formatLakhs(s.soldPrice)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Cash Adjustment + Note + Send */}
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#262932] bg-[#121317] p-3 md:grid-cols-12 md:items-center">
                <div className="flex gap-1.5 md:col-span-4">
                  <button
                    type="button"
                    onClick={() => setCashDirection('PAY')}
                    className={`flex-1 rounded-lg border py-2 text-xs font-bold ${
                      cashDirection === 'PAY'
                        ? 'border-[#e8c547] bg-[#e8c547]/15 text-[#f0d060]'
                        : 'border-[#2c303a] bg-[#181a20] text-zinc-400'
                    }`}
                  >
                    You Pay Cash
                  </button>
                  <button
                    type="button"
                    onClick={() => setCashDirection('REQUEST')}
                    className={`flex-1 rounded-lg border py-2 text-xs font-bold ${
                      cashDirection === 'REQUEST'
                        ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
                        : 'border-[#2c303a] bg-[#181a20] text-zinc-400'
                    }`}
                  >
                    You Request Cash
                  </button>
                </div>

                <div className="flex items-center gap-2 md:col-span-4">
                  <input
                    type="number"
                    min={0}
                    step={25}
                    value={cashLakhs}
                    onChange={(e) => setCashLakhs(Math.max(0, Number(e.target.value)))}
                    className="w-28 rounded-lg border border-[#2c303a] bg-[#101113] px-2.5 py-1.5 text-xs text-white font-mono-num"
                  />
                  <span className="text-xs font-bold text-[#e8c547] font-mono-num">{formatLakhs(cashLakhs)}</span>
                  <div className="flex gap-1">
                    {[0, 100, 300].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setCashLakhs(v)}
                        className="rounded border border-[#2c303a] bg-[#181a20] px-1.5 py-1 text-[10px] text-zinc-300 hover:text-white"
                      >
                        {v === 0 ? '₹0' : formatLakhs(v)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2 md:col-span-4">
                  <input
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Optional note..."
                    maxLength={100}
                    className="w-full rounded-lg border border-[#2c303a] bg-[#101113] px-2.5 py-1.5 text-xs text-white placeholder:text-zinc-500"
                  />
                  <button
                    type="button"
                    disabled={!canSend}
                    onClick={handlePropose}
                    className="gold-gradient shrink-0 rounded-xl px-4 py-2 text-xs font-bold text-[#101113] disabled:opacity-40"
                  >
                    Send Offer
                  </button>
                </div>
              </div>

              {partner && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                  <span>
                    After trade → <strong>{myTeam.name}</strong>: {myNewCount}/{room.settings.maxSquadSize} slots ·{' '}
                    <span className={myNewPurse >= 0 ? 'text-[#e8c547]' : 'text-rose-400'}>
                      {formatLakhs(myNewPurse)}
                    </span>
                  </span>
                  <span>
                    <strong>{partner.name}</strong>: {partnerNewCount}/{room.settings.maxSquadSize} slots ·{' '}
                    <span className={partnerNewPurse >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      {formatLakhs(partnerNewPurse)}
                    </span>
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Active & Past Trade Offers */}
          <div>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-400">
              Trade Offers ({room.tradeOffers.length})
            </h3>
            {room.tradeOffers.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#262932] p-4 text-center text-xs text-zinc-500">
                No trade offers yet.
              </div>
            ) : (
              <div className="space-y-2">
                {room.tradeOffers.map((o) => {
                  const isIncoming = o.toTeamId === myTeamId;
                  const isMine = o.fromTeamId === myTeamId;
                  const netToRecip = o.cashFromProposer - o.cashFromRecipient;
                  return (
                    <div
                      key={o.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#262932] bg-[#14161c] p-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-white">{o.fromTeamName}</span>
                          <ArrowLeftRight className="h-3.5 w-3.5 text-[#e8c547]" />
                          <span className="font-bold text-white">{o.toTeamName}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              o.status === 'ACCEPTED'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : o.status === 'PENDING'
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-zinc-700/60 text-zinc-400'
                            }`}
                          >
                            {o.status}
                          </span>
                        </div>
                        <div className="text-[11px] text-zinc-300">
                          <strong>{o.fromTeamName}</strong> sends:{' '}
                          {o.offeredPlayerIds
                            .map((id) => findPlayerInfo(o.fromTeamId, id)?.name || id)
                            .join(', ') || 'None'}
                          {' · '}
                          <strong>{o.toTeamName}</strong> sends:{' '}
                          {o.requestedPlayerIds
                            .map((id) => findPlayerInfo(o.toTeamId, id)?.name || id)
                            .join(', ') || 'None'}
                          {netToRecip !== 0 && (
                            <span className="ml-1.5 font-mono-num font-bold text-[#e8c547]">
                              ({netToRecip > 0
                                ? `+${formatLakhs(netToRecip)} to ${o.toTeamName}`
                                : `+${formatLakhs(-netToRecip)} to ${o.fromTeamName}`})
                            </span>
                          )}
                        </div>
                        {o.note && <div className="text-[11px] italic text-zinc-400">&ldquo;{o.note}&rdquo;</div>}
                      </div>

                      {o.status === 'PENDING' && (
                        <div className="flex items-center gap-2">
                          {isIncoming && (
                            <>
                              <button
                                onClick={() => onRespondTrade(o.id, true)}
                                className="flex items-center gap-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 px-3 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/30"
                              >
                                <Check className="h-3.5 w-3.5" /> Accept
                              </button>
                              <button
                                onClick={() => onRespondTrade(o.id, false)}
                                className="flex items-center gap-1 rounded-lg bg-rose-500/15 border border-rose-500/40 px-3 py-1.5 text-xs font-bold text-rose-300 hover:bg-rose-500/25"
                              >
                                <XCircle className="h-3.5 w-3.5" /> Reject
                              </button>
                            </>
                          )}
                          {isMine && (
                            <button
                              onClick={() => onCancelTrade(o.id)}
                              className="rounded-lg border border-[#2c303a] px-3 py-1.5 text-xs font-semibold text-zinc-300 hover:text-white"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
