const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { Game } = require('./game');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
const game = new Game(io);

io.on('connection', (socket) => {
  let currentPlayer = null;

  socket.emit('connected', { id: socket.id });

  socket.on('join', (data, callback) => {
    const name = (data.name || '').trim().substring(0, 20);
    if (!name) {
      return callback?.({ error: 'Nombre inválido' });
    }

    const existing = game.findPlayerByName(name);
    if (existing && !existing.connected) {
      const rejoined = game.reconnectPlayer(socket.id, name);
      if (rejoined) {
        currentPlayer = rejoined;
        socket.join('game');
        rejoined.socketId = socket.id;
        callback?.({ success: true, rejoined: true });
        game.broadcastToGame('player_reconnected', { name });
        game._broadcastGameState();
        return;
      }
    }

    if (existing && existing.connected) {
      return callback?.({ error: 'Nombre ya en uso' });
    }

    const player = game.addPlayer(socket.id, name);
    if (!player) {
      return callback?.({ error: 'No se pudo unir (máx 10 jugadores)' });
    }

    currentPlayer = player;
    socket.join('lobby');
    callback?.({ success: true, isHost: player.isHost });
    game.broadcastLobby();
  });

  socket.on('update_settings', (settings, callback) => {
    if (!currentPlayer) return;
    const validKeys = ['timer', 'mode', 'startingPoints', 'roundLimit'];
    const filtered = {};
    for (const k of validKeys) {
      if (settings[k] !== undefined) filtered[k] = settings[k];
    }
    const ok = game.updateSettings(socket.id, filtered);
    if (ok) {
      game.broadcastLobby();
      callback?.({ success: true });
    } else {
      callback?.({ error: 'No tienes permisos' });
    }
  });

  socket.on('start_game', (callback) => {
    if (!currentPlayer) return;
    if (!currentPlayer.isHost) {
      return callback?.({ error: 'Solo el host puede empezar' });
    }
    const ok = game.start();
    if (!ok) {
      return callback?.({ error: 'No se puede empezar (mínimo 2 jugadores)' });
    }

    for (const p of game.players) {
      const sock = p.socketId ? io.sockets.sockets.get(p.socketId) : null;
      if (sock) {
        sock.leave('lobby');
        sock.join('game');
      }
    }

    game.broadcastToGame('game_started', {});
    game._broadcastGameState();
    game._startTimer();

    callback?.({ success: true });
  });

  socket.on('play_card', (data, callback) => {
    if (!currentPlayer) return;
    const ok = game.playCard(socket.id, data.cardId);
    if (ok) {
      game.broadcastToGame('player_played', { name: currentPlayer.name });
      callback?.({ success: true });
    } else {
      callback?.({ error: 'No puedes jugar esa carta ahora' });
    }
  });

  socket.on('pick_row', (data, callback) => {
    if (!currentPlayer) return;
    const ok = game.handlePickRow(socket.id, data.rowIndex);
    if (ok) {
      callback?.({ success: true });
    } else {
      callback?.({ error: 'No puedes elegir fila ahora' });
    }
  });

  socket.on('transfer_host', (data, callback) => {
    if (!currentPlayer) return;
    const ok = game.transferHost(socket.id, data.targetName);
    if (ok) {
      game.broadcastLobby();
      callback?.({ success: true });
    } else {
      callback?.({ error: 'No se pudo transferir' });
    }
  });

  socket.on('play_again', (callback) => {
    if (!currentPlayer) return;
    if (game.state !== 'GAME_OVER') return;
    game.resetForRematch();

    game.broadcastToGame('return_to_lobby', {});

    for (const p of game.players) {
      const sock = p.socketId ? io.sockets.sockets.get(p.socketId) : null;
      if (sock) {
        sock.leave('game');
        sock.join('lobby');
      }
    }

    game.broadcastLobby();
    callback?.({ success: true });
  });

  socket.on('disconnect', () => {
    if (!currentPlayer) return;
    const disc = game.disconnectPlayer(socket.id);
    if (disc) {
      if (game.state === 'LOBBY') {
        const wasHost = disc.isHost;
        game.removePlayer(socket.id);
        game.broadcastLobby();
      } else {
        game.broadcastToGame('player_disconnected', { name: disc.name });

        if (game.state === 'PLAYING') {
          game._autoPlay(disc);
          game._checkAllPlayed();
        }

        if (game.state === 'RESOLVING' && game.pendingPick &&
            game.pendingPick.player.name === disc.name) {
          const autoRow = game._autoPickRow(disc);
          game._applyPickRow(disc, game.pendingPick.card, autoRow);
          game.pendingPick = null;
          game._processResolveStep();
        }
      }
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Toma 6 server running on http://0.0.0.0:${PORT}`);
});
