import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { Server } from 'socket.io';
import type { CricketFormat, PlayerRole, QualityTier } from '../shared/types.ts';
import {
  addBotTeam,
  addChatMessage,
  cancelTrade,
  createRoom,
  endAuction,
  forceHammerNow,
  getPreBidsForTeam,
  getPublicRooms,
  getRoomState,
  joinRoom,
  markDisconnected,
  nominatePlayer,
  passCurrentPlayer,
  pauseAuction,
  placeBid,
  proposeTrade,
  reauctionUnsold,
  removeTeam,
  respondTrade,
  resumeAuction,
  setPreBidWatch,
  setRoomBroadcaster,
  startAuction,
  startAuctionTickLoop,
  updateRoomSettings,
} from './auctionEngine.ts';
import { getDatasetSummary, preloadAllFormats, searchPlayers } from './playerStore.ts';

async function main() {
  preloadAllFormats();

  const app = express();
  app.use(express.json());

  const server = http.createServer(app);
  const io = new Server(server, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
  });

  setRoomBroadcaster((roomCode, state) => {
    io.to(roomCode).emit('room:state', state);
  });

  startAuctionTickLoop();

  // REST API
  app.get('/api/dataset/summary', (_req, res) => {
    res.json(getDatasetSummary());
  });

  app.get('/api/players', (req, res) => {
    const format = ((req.query.format as string) || 'T20I').toUpperCase() as CricketFormat;
    if (!['TEST', 'ODI', 'T20I'].includes(format)) {
      res.status(400).json({ error: 'Invalid format' });
      return;
    }
    const result = searchPlayers(format, {
      q: (req.query.q as string) || '',
      role: ((req.query.role as string) || 'ALL') as PlayerRole | 'ALL',
      tier: ((req.query.tier as string) || 'ALL') as QualityTier | 'ALL',
      country: (req.query.country as string) || 'ALL',
      sortBy: ((req.query.sortBy as string) || 'ovr_desc') as never,
      page: Number(req.query.page || 1),
      limit: Number(req.query.limit || 36),
    });
    res.json(result);
  });

  app.get('/api/rooms', (_req, res) => {
    res.json(getPublicRooms());
  });

  app.post('/api/rooms', (req, res) => {
    const { roomName, hostName, hostTeamId, settings } = req.body || {};
    if (!hostTeamId || typeof hostTeamId !== 'string') {
      res.status(400).json({ error: 'hostTeamId is required' });
      return;
    }
    const state = createRoom({
      roomName: roomName || 'Champions Auction Room',
      hostName: hostName || 'Host XI',
      hostTeamId,
      settings,
    });
    res.json({ state });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const state = getRoomState(req.params.code);
    if (!state) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    res.json({ state });
  });

  // Socket.IO Real-Time Auction Events
  io.on('connection', (socket) => {
    let activeRoomCode: string | null = null;
    let activeTeamId: string | null = null;

    socket.on('room:join', (payload: { roomCode: string; managerName: string; teamId: string }, ack?: Function) => {
      const code = (payload?.roomCode || '').trim().toUpperCase();
      const res = joinRoom({
        roomCode: code,
        managerName: payload?.managerName || 'Player',
        teamId: payload?.teamId || socket.id,
      });
      if (res.error) {
        ack?.({ ok: false, error: res.error });
        return;
      }
      if (activeRoomCode && activeRoomCode !== code) {
        socket.leave(activeRoomCode);
      }
      activeRoomCode = code;
      activeTeamId = payload.teamId;
      socket.join(code);
      socket.emit('room:state', res.state);
      socket.emit('room:prebids', getPreBidsForTeam(code, activeTeamId));
      ack?.({ ok: true, state: res.state });
    });

    const ensureRoomMembership = (payload: { roomCode?: string; teamId?: string }) => {
      const code = (payload?.roomCode || '').trim().toUpperCase();
      if (code && activeRoomCode !== code) {
        if (activeRoomCode) socket.leave(activeRoomCode);
        activeRoomCode = code;
        socket.join(code);
      }
      if (payload?.teamId && !activeTeamId) {
        activeTeamId = payload.teamId;
      }
      return code;
    };

    const replyWithState = (code: string, res: { ok: boolean; error?: string }, ack?: Function) => {
      if (res.ok && code) {
        const state = getRoomState(code);
        ack?.({ ...res, state });
      } else {
        ack?.(res);
      }
    };

    socket.on('room:update_settings', (payload, ack?: Function) => {
      const code = ensureRoomMembership(payload);
      replyWithState(code, updateRoomSettings(code, payload.teamId, payload.settings), ack);
    });

    socket.on('room:add_bot', (payload, ack?: Function) => {
      const code = ensureRoomMembership(payload);
      replyWithState(code, addBotTeam(code, payload.teamId), ack);
    });

    socket.on('room:remove_team', (payload, ack?: Function) => {
      const code = ensureRoomMembership(payload);
      replyWithState(code, removeTeam(code, payload.teamId, payload.targetTeamId), ack);
    });

    socket.on('room:start', (payload, ack?: Function) => {
      const code = ensureRoomMembership(payload);
      replyWithState(code, startAuction(code, payload.teamId), ack);
    });

    socket.on('room:pause', (payload, ack?: Function) => {
      const code = ensureRoomMembership(payload);
      replyWithState(code, pauseAuction(code, payload.teamId), ack);
    });

    socket.on('room:resume', (payload, ack?: Function) => {
      const code = ensureRoomMembership(payload);
      replyWithState(code, resumeAuction(code, payload.teamId), ack);
    });

    socket.on('room:end_auction', (payload, ack?: Function) => {
      const code = ensureRoomMembership(payload);
      replyWithState(code, endAuction(code, payload.teamId), ack);
    });

    socket.on('room:force_hammer', (payload, ack?: Function) => {
      const code = ensureRoomMembership(payload);
      replyWithState(code, forceHammerNow(code, payload.teamId), ack);
    });

    socket.on('room:reauction_unsold', (payload, ack?: Function) => {
      const code = ensureRoomMembership(payload);
      replyWithState(code, reauctionUnsold(code, payload.teamId), ack);
    });

    socket.on('room:nominate', (payload, ack?: Function) => {
      const code = ensureRoomMembership(payload);
      replyWithState(code, nominatePlayer(code, payload.teamId, payload.playerId), ack);
    });

    socket.on('room:prebid', (payload, ack?: Function) => {
      const code = ensureRoomMembership(payload);
      const res = setPreBidWatch(code, payload.teamId, payload.watch || null, payload.removePlayerId);
      if (res.ok) {
        socket.emit('room:prebids', getPreBidsForTeam(code, payload.teamId));
      }
      ack?.(res);
    });

    socket.on('auction:bid', (payload, ack?: Function) => {
      const code = ensureRoomMembership(payload);
      replyWithState(code, placeBid(code, payload.teamId, Number(payload.amount)), ack);
    });

    socket.on('auction:pass', (payload, ack?: Function) => {
      const code = ensureRoomMembership(payload);
      replyWithState(code, passCurrentPlayer(code, payload.teamId), ack);
    });

    socket.on('room:propose_trade', (payload, ack?: Function) => {
      const code = ensureRoomMembership(payload);
      replyWithState(
        code,
        proposeTrade(code, payload.teamId, {
          toTeamId: payload.toTeamId,
          offeredPlayerIds: payload.offeredPlayerIds || [],
          requestedPlayerIds: payload.requestedPlayerIds || [],
          cashFromProposer: Number(payload.cashFromProposer || 0),
          cashFromRecipient: Number(payload.cashFromRecipient || 0),
          note: payload.note,
        }),
        ack
      );
    });

    socket.on('room:respond_trade', (payload, ack?: Function) => {
      const code = ensureRoomMembership(payload);
      replyWithState(code, respondTrade(code, payload.teamId, payload.tradeId, Boolean(payload.accept)), ack);
    });

    socket.on('room:cancel_trade', (payload, ack?: Function) => {
      const code = ensureRoomMembership(payload);
      replyWithState(code, cancelTrade(code, payload.teamId, payload.tradeId), ack);
    });

    socket.on('room:chat', (payload) => {
      const code = ensureRoomMembership(payload);
      addChatMessage(code, payload.teamId, payload.text || '');
    });

    socket.on('room:reaction', (payload: { roomCode: string; teamId: string; teamName: string; emoji: string }) => {
      if (!payload?.roomCode || !payload?.emoji) return;
      io.to(payload.roomCode.toUpperCase()).emit('room:reaction', {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        teamName: payload.teamName || 'Manager',
        emoji: payload.emoji,
      });
    });

    socket.on('disconnect', () => {
      if (activeRoomCode && activeTeamId) {
        markDisconnected(activeRoomCode, activeTeamId);
      }
    });
  });

  // Serve Vite in dev OR static dist in production
  const isProd = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[cric11-auction] Server listening on http://localhost:${PORT} (and LAN 0.0.0.0:${PORT})`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
