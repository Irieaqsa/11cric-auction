import React, { useEffect, useRef, useState } from 'react';
import type {
  AuctionRoomState,
  CricketFormat,
  PreBidWatch,
  PublicRoomSummary,
  RoomSettings,
} from '../shared/types.ts';
import { AuctionRoom } from './components/AuctionRoom.tsx';
import { DatasetSummary, LandingPage } from './components/LandingPage.tsx';
import { PlayerScoutModal } from './components/PlayerScoutModal.tsx';
import { getOrCreateManagerId, getSocket } from './lib/socket.ts';

interface FloatingReaction {
  id: string;
  teamName: string;
  emoji: string;
  leftPct: number;
}

export default function App() {
  const [myTeamId] = useState(() => getOrCreateManagerId());
  const [summary, setSummary] = useState<DatasetSummary | null>(null);
  const [activeRooms, setActiveRooms] = useState<PublicRoomSummary[]>([]);
  const [room, setRoom] = useState<AuctionRoomState | null>(null);
  const [preBids, setPreBids] = useState<PreBidWatch[]>([]);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [scoutOpen, setScoutOpen] = useState(false);
  const [scoutFormat, setScoutFormat] = useState<CricketFormat>('T20I');
  const [socketConnected, setSocketConnected] = useState(() => getSocket().connected);
  const [actionError, setActionError] = useState('');

  const roomRef = useRef<AuctionRoomState | null>(null);
  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  const urlJoinCode =
    new URLSearchParams(window.location.search).get('room')?.toUpperCase() || '';

  const refreshMeta = async () => {
    try {
      const [sumRes, roomsRes] = await Promise.all([
        fetch('/api/dataset/summary'),
        fetch('/api/rooms'),
      ]);
      if (sumRes.ok) setSummary(await sumRes.json());
      if (roomsRes.ok) setActiveRooms(await roomsRes.json());
    } catch {
      // ignore transient network errors
    }
  };

  useEffect(() => {
    refreshMeta();
    const timer = setInterval(refreshMeta, 6000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const socket = getSocket();

    const onRoomState = (next: AuctionRoomState) => {
      setRoom(next);
    };
    const onPreBids = (list: PreBidWatch[]) => {
      setPreBids(list || []);
    };
    const onReaction = (ev: { id: string; teamName: string; emoji: string }) => {
      const item: FloatingReaction = {
        ...ev,
        leftPct: 12 + Math.floor(Math.random() * 76),
      };
      setReactions((prev) => [...prev.slice(-10), item]);
      setTimeout(() => {
        setReactions((prev) => prev.filter((r) => r.id !== item.id));
      }, 2200);
    };

    const onConnect = () => {
      setSocketConnected(true);
      const active = roomRef.current;
      const savedName = localStorage.getItem('cric11_name') || 'Manager';
      const code = active?.roomCode || urlJoinCode;
      if (code) {
        socket.emit(
          'room:join',
          { roomCode: code, managerName: savedName, teamId: myTeamId },
          (res: { ok: boolean; state?: AuctionRoomState }) => {
            if (res?.ok && res.state) setRoom(res.state);
          }
        );
      }
    };
    const onDisconnect = () => setSocketConnected(false);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('room:state', onRoomState);
    socket.on('room:prebids', onPreBids);
    socket.on('room:reaction', onReaction);

    if (socket.connected) {
      onConnect();
    }

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('room:state', onRoomState);
      socket.off('room:prebids', onPreBids);
      socket.off('room:reaction', onReaction);
    };
  }, [myTeamId, urlJoinCode]);

  const joinRoomSocket = (roomCode: string, managerName: string): Promise<void> => {
    return new Promise((resolve, reject) => {
      const socket = getSocket();
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Real-time connection timed out. Please refresh and try again.'));
        }
      }, 8000);

      socket.emit(
        'room:join',
        { roomCode, managerName, teamId: myTeamId },
        (res: { ok: boolean; state?: AuctionRoomState; error?: string }) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (!res?.ok || !res.state) {
            reject(new Error(res?.error || 'Failed to join room'));
            return;
          }
          setRoom(res.state);
          const url = new URL(window.location.href);
          url.searchParams.set('room', res.state.roomCode);
          window.history.replaceState({}, '', url.toString());
          resolve();
        }
      );
    });
  };

  const handleCreateRoom = async (payload: {
    roomName: string;
    hostName: string;
    settings: Partial<RoomSettings>;
  }) => {
    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomName: payload.roomName,
        hostName: payload.hostName,
        hostTeamId: myTeamId,
        settings: payload.settings,
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.state) {
      throw new Error(json.error || 'Could not create room');
    }
    setRoom(json.state);
    const url = new URL(window.location.href);
    url.searchParams.set('room', json.state.roomCode);
    window.history.replaceState({}, '', url.toString());
    try {
      await joinRoomSocket(json.state.roomCode, payload.hostName);
    } catch {
      // Room is already created & rendered; socket auto-joins on connect
    }
  };

  const handleLeave = () => {
    setRoom(null);
    setPreBids([]);
    setActionError('');
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
    refreshMeta();
  };

  const emitRoomAction = (event: string, extra: Record<string, unknown> = {}) => {
    if (!room) return;
    setActionError('');
    getSocket().emit(
      event,
      { roomCode: room.roomCode, teamId: myTeamId, ...extra },
      (res?: { ok?: boolean; error?: string; state?: AuctionRoomState }) => {
        if (res?.state) setRoom(res.state);
        if (res && res.ok === false && res.error) {
          setActionError(res.error);
          setTimeout(() => setActionError(''), 4000);
        }
      }
    );
  };

  const handlePlaceBid = (amount: number): Promise<string | null> => {
    return new Promise((resolve) => {
      if (!room) return resolve('Not in a room');
      getSocket().emit(
        'auction:bid',
        { roomCode: room.roomCode, teamId: myTeamId, amount },
        (res: { ok: boolean; error?: string; state?: AuctionRoomState }) => {
          if (res?.state) setRoom(res.state);
          resolve(res?.ok ? null : res?.error || 'Bid rejected');
        }
      );
    });
  };

  if (room) {
    const countries = summary?.[room.settings.format]?.countries || [];
    const myTeam = room.teams.find((t) => t.id === myTeamId);
    return (
      <AuctionRoom
        room={room}
        myTeamId={myTeamId}
        countries={countries}
        preBids={preBids}
        reactions={reactions}
        socketConnected={socketConnected}
        actionError={actionError}
        onLeave={handleLeave}
        onUpdateSettings={(settings) => emitRoomAction('room:update_settings', { settings })}
        onAddBot={() => emitRoomAction('room:add_bot')}
        onRemoveTeam={(targetTeamId) => emitRoomAction('room:remove_team', { targetTeamId })}
        onStartAuction={() => emitRoomAction('room:start')}
        onPauseAuction={() => emitRoomAction('room:pause')}
        onResumeAuction={() => emitRoomAction('room:resume')}
        onEndAuction={() => emitRoomAction('room:end_auction')}
        onForceHammer={() => emitRoomAction('room:force_hammer')}
        onReauctionUnsold={() => emitRoomAction('room:reauction_unsold')}
        onNominatePlayer={(playerId) => emitRoomAction('room:nominate', { playerId })}
        onSavePreBid={(watch) => emitRoomAction('room:prebid', { watch })}
        onRemovePreBid={(removePlayerId) => emitRoomAction('room:prebid', { removePlayerId })}
        onPlaceBid={handlePlaceBid}
        onPass={() => emitRoomAction('auction:pass')}
        onSendChat={(text) => emitRoomAction('room:chat', { text })}
        onSendReaction={(emoji) =>
          emitRoomAction('room:reaction', { emoji, teamName: myTeam?.name || 'Manager' })
        }
        onProposeTrade={(trade) => emitRoomAction('room:propose_trade', trade)}
        onRespondTrade={(tradeId, accept) => emitRoomAction('room:respond_trade', { tradeId, accept })}
        onCancelTrade={(tradeId) => emitRoomAction('room:cancel_trade', { tradeId })}
      />
    );
  }

  return (
    <>
      <LandingPage
        summary={summary}
        activeRooms={activeRooms}
        initialJoinCode={urlJoinCode}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={joinRoomSocket}
        onOpenScout={(fmt) => {
          setScoutFormat(fmt);
          setScoutOpen(true);
        }}
      />
      <PlayerScoutModal
        open={scoutOpen}
        onClose={() => setScoutOpen(false)}
        format={scoutFormat}
        onChangeFormat={setScoutFormat}
        countries={summary?.[scoutFormat]?.countries || []}
      />
    </>
  );
}
