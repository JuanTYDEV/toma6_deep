class Card {
  constructor(number) {
    this.number = number;
    this.bullheads = this._calcBullheads();
  }

  _calcBullheads() {
    const n = this.number;
    if (n === 55) return 7;
    if (n % 10 === 5) return 2;
    if (n % 10 === 0) return 3;
    if (n % 11 === 0) return 5;
    return 1;
  }
}

class Deck {
  constructor() {
    this.cards = [];
    for (let i = 1; i <= 104; i++) {
      this.cards.push(new Card(i));
    }
  }

  shuffle() {
    for (let i = this.cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.cards[i], this.cards[j]] = [this.cards[j], this.cards[i]];
    }
  }

  deal(count) {
    return this.cards.splice(0, count);
  }

  get remaining() {
    return this.cards.length;
  }

  reset() {
    this.cards = [];
    for (let i = 1; i <= 104; i++) {
      this.cards.push(new Card(i));
    }
    this.shuffle();
  }
}

class Row {
  constructor() {
    this.cards = [];
  }

  get lastCard() {
    return this.cards.length > 0 ? this.cards[this.cards.length - 1] : null;
  }

  get lastNumber() {
    return this.lastCard ? this.lastCard.number : 0;
  }

  get totalBullheads() {
    return this.cards.reduce((s, c) => s + c.bullheads, 0);
  }

  get length() {
    return this.cards.length;
  }

  addCard(card) {
    this.cards.push(card);
  }

  takeAll() {
    const taken = [...this.cards];
    this.cards = [];
    return taken;
  }

  takeAllButLast() {
    if (this.cards.length <= 1) return [];
    const taken = this.cards.slice(0, -1);
    this.cards = [this.cards[this.cards.length - 1]];
    return taken;
  }
}

class Player {
  constructor(name, socketId) {
    this.name = name;
    this.socketId = socketId;
    this.connected = true;
    this.hand = [];
    this.points = 0;
    this.chosenCard = null;
    this.isHost = false;
    this.totalBullheadsTaken = 0;
  }
}

class Game {
  constructor(io) {
    this.io = io;
    this.state = 'LOBBY';
    this.players = [];
    this.rows = [new Row(), new Row(), new Row(), new Row()];
    this.deck = new Deck();
    this.currentRound = 0;
    this.settings = {
      timer: 30,
      mode: 'first_ko',
      startingPoints: 100,
      roundLimit: 0,
    };
    this.resolveQueue = [];
    this.pendingPick = null;
    this.currentPickResolve = null;
    this.autoPlayTimer = null;
    this.timerInterval = null;
    this.timerSeconds = 0;
  }

  get playersWithCards() {
    return this.players.filter(p => p.hand.length > 0);
  }

  findPlayerBySocket(socketId) {
    return this.players.find(p => p.socketId === socketId);
  }

  findPlayerByName(name) {
    return this.players.find(p => p.name === name);
  }

  addPlayer(socketId, name) {
    if (this.state !== 'LOBBY') return null;
    if (this.findPlayerByName(name)) return null;
    if (this.players.length >= 10) return null;

    const player = new Player(name, socketId);
    if (this.players.length === 0) player.isHost = true;
    this.players.push(player);
    return player;
  }

  removePlayer(socketId) {
    const idx = this.players.findIndex(p => p.socketId === socketId);
    if (idx === -1) return;
    const wasHost = this.players[idx].isHost;
    this.players.splice(idx, 1);
    if (wasHost && this.players.length > 0) {
      this.players[0].isHost = true;
    }
  }

  transferHost(socketId, targetName) {
    const from = this.findPlayerBySocket(socketId);
    const to = this.findPlayerByName(targetName);
    if (!from || !to || !from.isHost) return false;
    from.isHost = false;
    to.isHost = true;
    return true;
  }

  disconnectPlayer(socketId) {
    const player = this.findPlayerBySocket(socketId);
    if (!player) return null;
    player.connected = false;
    player.socketId = null;
    return player;
  }

  reconnectPlayer(socketId, name) {
    const player = this.findPlayerByName(name);
    if (!player) return null;
    player.socketId = socketId;
    player.connected = true;
    return player;
  }

  start() {
    if (this.state !== 'LOBBY') return false;
    if (this.players.filter(p => p.connected).length < 2) return false;
    this.state = 'DEALING';
    this._dealCards();
    this.state = 'PLAYING';
    this.currentRound = 1;
    return true;
  }

  _dealCards() {
    this.deck.reset();
    this.rows = [new Row(), new Row(), new Row(), new Row()];

    const initialCards = this.deck.deal(4);
    initialCards.sort((a, b) => a.number - b.number);
    for (let i = 0; i < 4; i++) {
      this.rows[i].addCard(initialCards[i]);
    }

    for (const p of this.players) {
      p.points = this.settings.startingPoints;
      p.totalBullheadsTaken = 0;
      p.hand = this.deck.deal(10);
      p.hand.sort((a, b) => a.number - b.number);
      p.chosenCard = null;
    }
  }

  playCard(socketId, cardId) {
    if (this.state !== 'PLAYING') return false;
    const player = this.findPlayerBySocket(socketId);
    if (!player) return false;
    if (player.chosenCard !== null) return false;

    const card = player.hand.find(c => c.number === cardId);
    if (!card) return false;

    player.chosenCard = card;
    player.hand = player.hand.filter(c => c.number !== cardId);

    this._checkAllPlayed();
    return true;
  }

  _checkAllPlayed() {
    if (this.state !== 'PLAYING') return;
    const allPlayed = this.players.every(p => {
      return p.hand.length === 0 || p.chosenCard !== null;
    });
    if (allPlayed) {
      this._stopTimer();
      this._beginResolution();
    }
  }

  autoPlayRemaining() {
    for (const p of this.players) {
      if (p.connected && p.chosenCard === null && p.hand.length > 0) {
        this._autoPlay(p);
      }
    }
    this._checkAllPlayed();
  }

  _autoPlay(player) {
    if (player.chosenCard !== null) return;
    if (player.hand.length === 0) return;
    player.chosenCard = player.hand.shift();
  }

  _autoPickRow(player) {
    let bestRow = 0;
    let minBullheads = Infinity;
    for (let i = 0; i < this.rows.length; i++) {
      const bh = this.rows[i].totalBullheads;
      if (bh < minBullheads) {
        minBullheads = bh;
        bestRow = i;
      }
    }
    return bestRow;
  }

  _beginResolution() {
    this.state = 'RESOLVING';

    const played = [];
    for (const p of this.players) {
      if (p.chosenCard !== null) {
        played.push({ player: p, card: p.chosenCard });
      }
    }
    played.sort((a, b) => a.card.number - b.card.number);

    this.resolveQueue = played;
    this.pendingPick = null;
    this.currentPickResolve = null;

    this.io.to('game').emit('round_start_resolve', {
      round: this.currentRound,
      totalCards: played.length,
    });

    this._processResolveStep();
  }

  _processResolveStep() {
    if (this.pendingPick) return;

    while (this.resolveQueue.length > 0) {
      const entry = this.resolveQueue.shift();
      const { player, card } = entry;

      const result = this._tryPlaceCard(player, card);
      if (result.needsPick) {
        if (!player.connected) {
          const autoRow = this._autoPickRow(player);
          this._applyPickRow(player, card, autoRow, true);
          continue;
        }
        this.pendingPick = {
          player: player,
          card: card,
          rows: this.rows.map(r => ({
            index: this.rows.indexOf(r),
            lastNumber: r.lastNumber,
            cards: r.cards.map(c => ({ number: c.number, bullheads: c.bullheads })),
            totalBullheads: r.totalBullheads,
            count: r.length,
          })),
        };
        this.currentPickResolve = entry;
        const socketData = { rows: this.pendingPick.rows, playerName: player.name };
        this.io.to(player.socketId).emit('pick_row', socketData);
        this.io.to('game').emit('player_picking_row', { playerName: player.name });
        return;
      } else {
        this._broadcastPlacement(result);
      }
    }

    this._finishResolution();
  }

  _tryPlaceCard(player, card) {
    const candidates = [];
    for (let i = 0; i < this.rows.length; i++) {
      if (this.rows[i].lastNumber < card.number) {
        candidates.push({ index: i, lastNumber: this.rows[i].lastNumber });
      }
    }

    if (candidates.length === 0) {
      return { needsPick: true, player, card };
    }

    candidates.sort((a, b) => b.lastNumber - a.lastNumber);
    const rowIdx = candidates[0].index;
    const row = this.rows[rowIdx];

    row.addCard(card);

    let taken = [];
    if (row.length > 5) {
      taken = row.takeAllButLast();
    }

    const bullheads = taken.reduce((s, c) => s + c.bullheads, 0);
    player.points -= bullheads;
    player.totalBullheadsTaken += bullheads;

    return {
      needsPick: false,
      player,
      card,
      rowIndex: rowIdx,
      rowFilled: row.length === 5 ? false : row.length <= 5 && taken.length > 0,
      rowFull: taken.length > 0,
      takenCards: taken.map(c => ({ number: c.number, bullheads: c.bullheads })),
      bullheads,
    };
  }

  handlePickRow(socketId, rowIndex) {
    if (!this.pendingPick) return false;
    if (this.pendingPick.player.socketId !== socketId) return false;
    if (rowIndex < 0 || rowIndex >= 4) return false;

    const { player, card } = this.pendingPick;
    this._applyPickRow(player, card, rowIndex);
    this.pendingPick = null;
    this._processResolveStep();
    return true;
  }

  _applyPickRow(player, card, rowIndex, auto = false) {
    const row = this.rows[rowIndex];
    const taken = row.takeAll();
    row.addCard(card);
    const bullheads = taken.reduce((s, c) => s + c.bullheads, 0);
    player.points -= bullheads;
    player.totalBullheadsTaken += bullheads;

    this.io.to('game').emit('row_taken', {
      playerName: player.name,
      rowIndex,
      newCard: { number: card.number, bullheads: card.bullheads },
      takenCards: taken.map(c => ({ number: c.number, bullheads: c.bullheads })),
      bullheads,
      playerPoints: player.points,
      auto,
    });
  }

  _broadcastPlacement(result) {
    if (result.rowFull) {
      this.io.to('game').emit('card_placed_full', {
        playerName: result.player.name,
        card: { number: result.card.number, bullheads: result.card.bullheads },
        rowIndex: result.rowIndex,
        takenCards: result.takenCards,
        bullheads: result.bullheads,
        playerPoints: result.player.points,
      });
    } else {
      this.io.to('game').emit('card_placed', {
        playerName: result.player.name,
        card: { number: result.card.number, bullheads: result.card.bullheads },
        rowIndex: result.rowIndex,
      });
    }
  }

  _finishResolution() {
    for (const p of this.players) {
      p.chosenCard = null;
    }

    this._refillHandsIfNeeded();

    const gameOver = this._checkGameOver();
    if (gameOver) {
      this._endGame();
      return;
    }

    this.state = 'PLAYING';
    this.currentRound++;

    this._broadcastGameState();
    this._startTimer();
  }

  _refillHandsIfNeeded() {
    const anyEmpty = this.players.some(p => p.hand.length === 0);
    if (!anyEmpty) return;

    const needed = this.players.length * 10;
    if (this.deck.remaining < needed) {
      this.deck.reset();
    }
    for (const p of this.players) {
      p.hand = this.deck.deal(10);
      p.hand.sort((a, b) => a.number - b.number);
    }
    this.io.to('game').emit('deck_reshuffled', {});
  }

  _checkGameOver() {
    if (this.settings.mode === 'first_ko') {
      const someoneWentUnder = this.players.some(p => p.points <= 0);
      if (someoneWentUnder) return true;
      if (this.settings.roundLimit > 0 && this.currentRound >= this.settings.roundLimit) {
        return true;
      }
    }

    if (this.settings.mode === 'last_survivor') {
      const positive = this.players.filter(p => p.points > 0);
      if (positive.length <= 1) return true;
      if (this.settings.roundLimit > 0 && this.currentRound >= this.settings.roundLimit) {
        return true;
      }
    }

    return false;
  }

  _endGame() {
    this.state = 'GAME_OVER';
    this._stopTimer();

    const alive = this.players.filter(p => p.connected);
    const sorted = [...alive].sort((a, b) => b.points - a.points);
    const results = sorted.map((p, i) => ({
      position: i + 1,
      name: p.name,
      points: p.points,
      totalBullheads: p.totalBullheadsTaken,
    }));

    this.io.to('game').emit('game_over', { results });
  }

  _broadcastGameState() {
    for (const p of this.players) {
      if (!p.socketId) continue;
      const state = this._getPlayerState(p);
      this.io.to(p.socketId).emit('game_state', state);
    }
  }

  _getPlayerState(viewer) {
    return {
      round: this.currentRound,
      hand: viewer.hand.map(c => ({ number: c.number, bullheads: c.bullheads })),
      rows: this.rows.map(r => ({
        cards: r.cards.map(c => ({ number: c.number, bullheads: c.bullheads })),
        lastNumber: r.lastNumber,
        count: r.length,
      })),
      players: this.players.map(p => ({
        name: p.name,
        points: p.points,
        connected: p.connected,
        cardCount: p.hand.length,
        totalBullheads: p.totalBullheadsTaken,
        chosenCard: p.connected && p.chosenCard !== null,
        isHost: p.isHost,
      })),
    };
  }

  getLobbyState() {
    return {
      players: this.players.map(p => ({
        name: p.name,
        connected: p.connected,
        isHost: p.isHost,
      })),
      settings: { ...this.settings },
      state: this.state,
    };
  }

  _stopTimer() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }

  _startTimer() {
    this._stopTimer();
    if (this.settings.timer <= 0) return;

    this.timerSeconds = this.settings.timer;
    this.io.to('game').emit('timer', { seconds: this.timerSeconds, running: true });

    this.timerInterval = setInterval(() => {
      this.timerSeconds--;
      this.io.to('game').emit('timer', { seconds: this.timerSeconds, running: true });

      if (this.timerSeconds <= 0) {
        this._stopTimer();
        this.io.to('game').emit('timer', { seconds: 0, running: false });
        this.autoPlayRemaining();
      }
    }, 1000);
  }

  updateSettings(socketId, newSettings) {
    const player = this.findPlayerBySocket(socketId);
    if (!player || !player.isHost || this.state !== 'LOBBY') return false;
    Object.assign(this.settings, newSettings);
    return true;
  }

  broadcastLobby() {
    this.io.to('lobby').emit('lobby_update', this.getLobbyState());
  }

  broadcastToGame(event, data) {
    this.io.to('game').emit(event, data);
  }

  resetForRematch() {
    this.state = 'LOBBY';
    this.rows = [new Row(), new Row(), new Row(), new Row()];
    this.deck = new Deck();
    this.currentRound = 0;
    this.resolveQueue = [];
    this.pendingPick = null;
    this.currentPickResolve = null;
    this._stopTimer();

    for (const p of this.players) {
      p.hand = [];
      p.points = 0;
      p.chosenCard = null;
      p.totalBullheadsTaken = 0;
    }
  }
}

module.exports = { Game, Card, Deck, Row, Player };
