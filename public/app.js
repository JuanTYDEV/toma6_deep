const socket = io();

let state = {
  screen: 'login',
  myName: localStorage.getItem('toma6_name') || '',
  isHost: false,
  players: [],
  settings: { timer: 30, mode: 'first_ko', startingPoints: 100, roundLimit: 0 },
  hand: [],
  rows: [],
  scores: [],
  round: 0,
  timerSeconds: 0,
  timerRunning: false,
  selectedCard: null,
  gameOver: false,
};

const Sounds = {
  _ctx: null,
  _getCtx() {
    if (!this._ctx) {
      this._ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
    return this._ctx;
  },
  cardPlace() {
    try {
      const ctx = this._getCtx();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(800, ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(400, ctx.currentTime + 0.1);
      g.gain.setValueAtTime(0.15, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
      o.connect(g).connect(ctx.destination);
      o.start(); o.stop(ctx.currentTime + 0.15);
    } catch(e) {}
  },
  takeRow() {
    try {
      const ctx = this._getCtx();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(200, ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(80, ctx.currentTime + 0.5);
      g.gain.setValueAtTime(0.1, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
      o.connect(g).connect(ctx.destination);
      o.start(); o.stop(ctx.currentTime + 0.5);
    } catch(e) {}
  },
  turnStart() {
    try {
      const ctx = this._getCtx();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(660, ctx.currentTime);
      o.frequency.setValueAtTime(880, ctx.currentTime + 0.1);
      g.gain.setValueAtTime(0.12, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      o.connect(g).connect(ctx.destination);
      o.start(); o.stop(ctx.currentTime + 0.3);
    } catch(e) {}
  },
  gameOver() {
    try {
      const ctx = this._getCtx();
      const notes = [523, 659, 784, 1047];
      notes.forEach((freq, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = freq;
        g.gain.setValueAtTime(0.12, ctx.currentTime + i * 0.15);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.15 + 0.4);
        o.connect(g).connect(ctx.destination);
        o.start(ctx.currentTime + i * 0.15);
        o.stop(ctx.currentTime + i * 0.15 + 0.4);
      });
    } catch(e) {}
  },
  playerIn() {
    try {
      const ctx = this._getCtx();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(440, ctx.currentTime);
      o.frequency.setValueAtTime(660, ctx.currentTime + 0.08);
      g.gain.setValueAtTime(0.08, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
      o.connect(g).connect(ctx.destination);
      o.start(); o.stop(ctx.currentTime + 0.2);
    } catch(e) {}
  },
};

function $id(id) { return document.getElementById(id); }
function qs(sel) { return document.querySelector(sel); }

function showScreen(name) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  const el = document.querySelector(`.screen-${name}`);
  if (el) el.classList.add('active');
  state.screen = name;
}

function notify(msg, duration = 2500) {
  const existing = document.querySelector('.notification');
  if (existing) existing.remove();
  const el = document.createElement('div');
  el.className = 'notification';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), duration);
}

function renderLogin() {
  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="screen screen-login active">
      <div class="login-box">
        <h1>Toma 6</h1>
        <p class="subtitle">Juego de cartas multijugador en red local</p>
        <input type="text" id="name-input" maxlength="20" placeholder="Tu nombre" value="${state.myName}" autocomplete="off">
        <div class="error-msg" id="login-error"></div>
        <button class="btn btn-primary mt-16" id="join-btn">Unirse</button>
      </div>
    </div>
  `;
  const input = document.getElementById('name-input');
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') joinGame(); });
  document.getElementById('join-btn').addEventListener('click', joinGame);
  input.focus();
  input.select();
}

function joinGame() {
  const input = document.getElementById('name-input');
  const name = input.value.trim().substring(0, 20);
  if (!name) {
    document.getElementById('login-error').textContent = 'Escribe un nombre';
    return;
  }
  state.myName = name;
  localStorage.setItem('toma6_name', name);
  document.getElementById('join-btn').disabled = true;
  document.getElementById('join-btn').textContent = 'Conectando...';
  socket.emit('join', { name }, (res) => {
    if (res.error) {
      document.getElementById('login-error').textContent = res.error;
      document.getElementById('join-btn').disabled = false;
      document.getElementById('join-btn').textContent = 'Unirse';
      return;
    }
    state.isHost = res.isHost;
    if (res.rejoined) {
      showScreen('game');
    }
  });
}

function renderLobby(data) {
  state.players = data.players;
  state.settings = data.settings;
  showScreen('lobby');
  const app = document.getElementById('app');
  const isHost = state.isHost;

  const playersHtml = data.players.map((p, i) => `
    <div class="player-item">
      <span>${escHtml(p.name)}</span>
      ${p.isHost ? '<span class="host-badge">Host</span>' : ''}
      <span class="status-dot ${p.connected ? '' : 'disconnected'}"></span>
    </div>
  `).join('');

  const timerOpts = [
    { value: 30, label: '30s' },
    { value: 60, label: '1min' },
    { value: 90, label: '1:30' },
    { value: 120, label: '2min' },
    { value: -1, label: '∞' },
  ];
  const timerHtml = timerOpts.map(o =>
    `<button class="setting-btn ${data.settings.timer === o.value ? 'active' : ''}" data-timer="${o.value}">${o.label}</button>`
  ).join('');
  const timerCustom = data.settings.timer > 0 && ![30,60,90,120].includes(data.settings.timer);

  const modeOpts = [
    { value: 'first_ko', label: 'Primer KO' },
    { value: 'last_survivor', label: 'Último superviviente' },
  ];
  const modeHtml = modeOpts.map(o =>
    `<button class="setting-btn ${data.settings.mode === o.value ? 'active' : ''}" data-mode="${o.value}">${o.label}</button>`
  ).join('');

  const ptsOpts = [10, 40, 100, 200];
  const ptsHtml = ptsOpts.map(v =>
    `<button class="setting-btn ${data.settings.startingPoints === v ? 'active' : ''}" data-pts="${v}">${v}</button>`
  ).join('');
  const ptsCustom = ![10, 40, 100, 200].includes(data.settings.startingPoints);

  app.innerHTML = `
    <div class="screen screen-lobby active">
      <div class="lobby-container">
        <div class="lobby-header">
          <h1>Toma 6</h1>
          <p class="code-hint">Conectados: ${data.players.filter(p=>p.connected).length}/10</p>
        </div>
        <div class="lobby-players">
          <h3>Jugadores</h3>
          <div class="player-list">${playersHtml}</div>
        </div>
        <div class="lobby-settings">
          <h3>Configuración ${isHost ? '(tú eres el host)' : ''}</h3>
          <div class="setting-row">
            <label>Temporizador</label>
            <div class="setting-control" id="timer-control">
              ${timerHtml}
              <button class="setting-btn ${timerCustom ? 'active' : ''}" data-timer="custom">✏️</button>
            </div>
          </div>
          <div class="setting-row">
            <label>Modo de juego</label>
            <div class="setting-control" id="mode-control">
              ${modeHtml}
            </div>
          </div>
          <div class="setting-row">
            <label>Puntos inicio</label>
            <div class="setting-control" id="pts-control">
              ${ptsHtml}
              <button class="setting-btn ${ptsCustom ? 'active' : ''}" data-pts="custom">✏️</button>
            </div>
          </div>
          <div class="setting-row">
            <label>Rondas límite</label>
            <div class="setting-control" id="rounds-control">
              <button class="setting-btn ${data.settings.roundLimit === 0 ? 'active' : ''}" data-rounds="0">OFF</button>
              <button class="setting-btn ${data.settings.roundLimit > 0 ? 'active' : ''}" data-rounds="custom">ON</button>
              ${data.settings.roundLimit > 0 ? `<input type="number" class="setting-input" id="rounds-input" value="${data.settings.roundLimit}" min="1" max="100">` : ''}
            </div>
          </div>
        </div>
        ${isHost ? `
        <div class="host-actions">
          <button class="btn btn-success" id="start-btn" ${data.players.filter(p=>p.connected).length < 2 ? 'disabled' : ''}>Empezar partida</button>
          <button class="btn btn-ghost btn-small" id="host-transfer-btn">Pasar host</button>
        </div>
        ` : '<p style="text-align:center;color:var(--text2);font-size:0.85rem">Esperando al host...</p>'}
      </div>
    </div>
  `;

  if (isHost) {
    document.getElementById('start-btn').addEventListener('click', () => {
      document.getElementById('start-btn').disabled = true;
      document.getElementById('start-btn').textContent = 'Iniciando...';
      socket.emit('start_game', (res) => {
        if (res.error) {
          notify(res.error);
          document.getElementById('start-btn').disabled = false;
          document.getElementById('start-btn').textContent = 'Empezar partida';
        }
      });
    });

    document.getElementById('host-transfer-btn').addEventListener('click', () => {
      const names = state.players.filter(p => !p.isHost && p.connected).map(p => p.name);
      if (names.length === 0) { notify('No hay otros jugadores conectados'); return; }
      const name = prompt('¿A quién quieres pasar el host?', names[0]);
      if (name && names.includes(name)) {
        socket.emit('transfer_host', { targetName: name });
      }
    });

    setupLobbySettings(isHost);
  }

  updateLobbyRoundsUI();
}

function setupLobbySettings(isHost) {
  const timerBtns = document.querySelectorAll('#timer-control .setting-btn');
  timerBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      if (!isHost) return;
      const val = btn.dataset.timer;
      if (val === 'custom') {
        const custom = prompt('Temporizador personalizado (segundos):', '45');
        const num = parseInt(custom);
        if (num > 0 && num <= 300) {
          socket.emit('update_settings', { timer: num });
        }
      } else {
        socket.emit('update_settings', { timer: parseInt(val) });
      }
    });
  });

  document.querySelectorAll('#mode-control .setting-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!isHost) return;
      socket.emit('update_settings', { mode: btn.dataset.mode });
    });
  });

  document.querySelectorAll('#pts-control .setting-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!isHost) return;
      if (btn.dataset.pts === 'custom') {
        const custom = prompt('Puntos iniciales (1-1000):', '150');
        const num = parseInt(custom);
        if (num > 0 && num <= 1000) {
          socket.emit('update_settings', { startingPoints: num });
        }
      } else {
        socket.emit('update_settings', { startingPoints: parseInt(btn.dataset.pts) });
      }
    });
  });

  document.querySelectorAll('#rounds-control .setting-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!isHost) return;
      if (btn.dataset.rounds === '0') {
        socket.emit('update_settings', { roundLimit: 0 });
      } else {
        const custom = prompt('Número de rondas:', '10');
        const num = parseInt(custom);
        if (num > 0 && num <= 100) {
          socket.emit('update_settings', { roundLimit: num });
        }
      }
    });
  });
}

function updateLobbyRoundsUI() {
  const roundsInput = document.getElementById('rounds-input');
  if (roundsInput) {
    roundsInput.addEventListener('change', () => {
      const val = parseInt(roundsInput.value);
      if (val > 0 && val <= 100) {
        socket.emit('update_settings', { roundLimit: val });
      }
    });
  }
}

function renderGame(data) {
  state.round = data.round;
  state.hand = data.hand;
  state.rows = data.rows;
  state.scores = data.players;
  state.gameOver = false;
  state.selectedCard = null;
  showScreen('game');

  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="screen screen-game active">
      <div class="game-top">
        <div class="game-round">Ronda ${data.round}</div>
        <div class="game-timer" id="timer-display">--</div>
        <div style="font-size:0.8rem;color:var(--text2)" id="turn-status">Tu turno</div>
      </div>
      <div class="game-main">
        <div class="game-board" id="game-board">
          ${data.rows.map((row, i) => `
            <div class="row-container" id="row-${i}" data-row="${i}">
              <span class="row-label">F${i+1}</span>
              ${row.cards.map(c => cardHTML(c, 'sm')).join('')}
            </div>
          `).join('')}
        </div>
        <div class="game-sidebar" id="game-sidebar">
          ${data.players.map(p => scoreItemHTML(p)).join('')}
        </div>
      </div>
      <div class="player-hand" id="player-hand-section">
        <div class="hand-label">Tu mano (${data.hand.length} cartas) — haz clic para seleccionar</div>
        <div class="hand-cards" id="hand-cards">
          ${data.hand.map((c, i) => cardHTML(c, 'hand', i)).join('')}
        </div>
      </div>
    </div>
    <div class="modal-overlay" id="pick-modal">
      <div class="modal-box">
        <h2>Elige una fila</h2>
        <p>Tu carta es menor que todas. Elige qué fila tomas:</p>
        <div class="pick-row-options" id="pick-options"></div>
      </div>
    </div>
  `;

  setupHandClick();
  Sounds.turnStart();
}

function cardHTML(card, size, idx) {
  const bhClass = `bh-${card.bullheads}`;
  const bhStr = '•'.repeat(Math.min(card.bullheads, 5)) + (card.bullheads > 5 ? '+' : '');
  return `<div class="card card-${size} ${bhClass}" data-card="${card.number}" data-idx="${idx !== undefined ? idx : ''}">
    <span class="card-number">${card.number}</span>
    <span class="card-bullheads">${bhStr}</span>
  </div>`;
}

function scoreItemHTML(p) {
  const isMe = p.name === state.myName;
  const ptsClass = p.points < 0 ? 'negative' : '';
  return `<div class="score-item ${isMe ? 'is-me' : ''}">
    <span class="score-dot ${p.connected ? '' : 'disconnected'}"></span>
    <span class="score-name">${escHtml(p.name)}</span>
    <span class="score-cards">${p.chosenCard ? '✓' : p.cardCount}</span>
    <span class="score-pts ${ptsClass}">${p.points}</span>
  </div>`;
}

function escHtml(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

function setupHandClick() {
  document.querySelectorAll('.card-hand').forEach(el => {
    el.addEventListener('click', () => {
      if (state.gameOver) return;
      const cardNumber = parseInt(el.dataset.card);
      if (!cardNumber) return;
      document.querySelectorAll('.card-hand').forEach(c => c.classList.remove('selected'));
      el.classList.add('selected');
      state.selectedCard = cardNumber;
      socket.emit('play_card', { cardId: cardNumber }, (res) => {
        if (res.error) {
          notify(res.error);
          el.classList.remove('selected');
          state.selectedCard = null;
        }
      });
    });
  });
}

function updateGameBoard() {
  const board = document.getElementById('game-board');
  if (!board) return;

  board.innerHTML = state.rows.map((row, i) => `
    <div class="row-container" id="row-${i}" data-row="${i}">
      <span class="row-label">F${i+1}</span>
      ${row.cards.map(c => cardHTML(c, 'sm')).join('')}
    </div>
  `).join('');

  const sidebar = document.getElementById('game-sidebar');
  if (sidebar && state.scores) {
    sidebar.innerHTML = state.scores.map(p => scoreItemHTML(p)).join('');
  }
}

function updateScoresOnly() {
  const sidebar = document.getElementById('game-sidebar');
  if (sidebar && state.scores) {
    sidebar.innerHTML = state.scores.map(p => scoreItemHTML(p)).join('');
  }
}

function showPickModal(rows) {
  const modal = document.getElementById('pick-modal');
  if (!modal) return;
  const options = document.getElementById('pick-options');
  options.innerHTML = rows.map(r => `
    <button class="pick-row-btn" data-row="${r.index}">
      <strong>Fila ${r.index+1}</strong>
      <span class="pick-bullheads">${r.totalBullheads} toros (${r.count} cartas)</span>
    </button>
  `).join('');

  document.querySelectorAll('.pick-row-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const rowIdx = parseInt(btn.dataset.row);
      modal.classList.remove('active');
      socket.emit('pick_row', { rowIndex: rowIdx }, (res) => {
        if (res.error) notify(res.error);
      });
    });
  });

  modal.classList.add('active');
  Sounds.takeRow();
}

/* Socket Handlers */
socket.on('lobby_update', (data) => {
  if (state.screen === 'game' && !state.gameOver) return;
  renderLobby(data);
});

socket.on('game_started', () => {
  notify('¡La partida ha comenzado!');
});

socket.on('game_state', (data) => {
  renderGame(data);
});

socket.on('timer', (data) => {
  state.timerSeconds = data.seconds;
  state.timerRunning = data.running;
  const el = document.getElementById('timer-display');
  if (!el) return;
  if (!data.running) {
    el.textContent = '--';
    return;
  }
  const mins = Math.floor(data.seconds / 60);
  const secs = data.seconds % 60;
  el.textContent = mins > 0 ? `${mins}:${String(secs).padStart(2,'0')}` : `${secs}`;
  el.classList.toggle('urgent', data.seconds <= 10 && data.seconds > 0);
});

socket.on('player_played', (data) => {
  const status = document.getElementById('turn-status');
  if (status) status.textContent = `${data.name} jugó`;
});

socket.on('card_placed', (data) => {
  Sounds.cardPlace();
  const rowEl = document.getElementById(`row-${data.rowIndex}`);
  if (rowEl) {
    const cardEl = document.createElement('div');
    cardEl.innerHTML = cardHTML(data.card, 'sm');
    rowEl.insertBefore(cardEl.firstElementChild, rowEl.querySelector('.row-label').nextSibling);
    rowEl.classList.add('highlight');
    setTimeout(() => rowEl.classList.remove('highlight'), 500);
  }
  if (state.rows[data.rowIndex]) {
    state.rows[data.rowIndex].cards.push(data.card);
  }
  updateScoresOnly();
});

socket.on('card_placed_full', (data) => {
  Sounds.takeRow();
  notify(`${data.playerName} se comió la fila (${data.bullheads} toros!)`);
  const rowEl = document.getElementById(`row-${data.rowIndex}`);
  if (rowEl) {
    rowEl.innerHTML = `<span class="row-label">F${data.rowIndex+1}</span>${cardHTML(data.card, 'sm')}`;
    rowEl.classList.add('highlight');
    setTimeout(() => rowEl.classList.remove('highlight'), 500);
  }
  if (state.rows[data.rowIndex]) {
    state.rows[data.rowIndex].cards = [data.card];
  }
  updateScoresOnly();
});

socket.on('row_taken', (data) => {
  Sounds.takeRow();
  if (data.auto) {
    notify(`${data.playerName} (desconectado) eligió fila automáticamente`);
  }
  const rowEl = document.getElementById(`row-${data.rowIndex}`);
  if (rowEl && data.newCard) {
    rowEl.innerHTML = `<span class="row-label">F${data.rowIndex+1}</span>${cardHTML(data.newCard, 'sm')}`;
    rowEl.classList.add('highlight');
    setTimeout(() => rowEl.classList.remove('highlight'), 500);
  }
  if (state.rows[data.rowIndex] && data.newCard) {
    state.rows[data.rowIndex].cards = [data.newCard];
  }
  updateScoresOnly();
});

socket.on('pick_row', (data) => {
  if (data.playerName === state.myName) {
    showPickModal(data.rows);
  }
});

socket.on('player_picking_row', (data) => {
  if (data.playerName !== state.myName) {
    notify(`${data.playerName} está eligiendo fila...`);
  }
});

socket.on('player_disconnected', (data) => {
  notify(`${data.name} se desconectó (jugará automáticamente)`);
  if (state.scores) {
    const p = state.scores.find(s => s.name === data.name);
    if (p) p.connected = false;
    updateScoresOnly();
  }
});

socket.on('player_reconnected', (data) => {
  notify(`${data.name} se reconectó!`);
  if (state.scores) {
    const p = state.scores.find(s => s.name === data.name);
    if (p) p.connected = true;
    updateScoresOnly();
  }
});

socket.on('round_start_resolve', (data) => {
  const status = document.getElementById('turn-status');
  if (status) status.textContent = `Resolviendo ronda ${data.round}...`;
});

socket.on('deck_reshuffled', () => {
  notify('Se acabaron las cartas — se rebarajó el mazo');
});

socket.on('game_over', (data) => {
  state.gameOver = true;
  Sounds.gameOver();
  renderResults(data.results);
});

socket.on('return_to_lobby', () => {
  state.gameOver = false;
  showScreen('lobby');
});

function renderResults(results) {
  const app = document.getElementById('app');
  const medals = ['🥇', '🥈', '🥉'];
  app.innerHTML = `
    <div class="screen screen-results active">
      <div class="results-box">
        <h1>¡Partida terminada!</h1>
        <div class="podium">
          ${results.map((r, i) => `
            <div class="podium-item">
              <span class="podium-rank">${medals[i] || '#'+(i+1)}</span>
              <span class="podium-name">${escHtml(r.name)}</span>
              <div style="text-align:right">
                <div class="podium-pts ${r.points < 0 ? 'negative' : ''}">${r.points}</div>
                <div class="podium-bullheads">${r.totalBullheads} toros</div>
              </div>
            </div>
          `).join('')}
        </div>
        <button class="btn btn-primary" id="play-again-btn">Otra partida</button>
      </div>
    </div>
  `;

  document.getElementById('play-again-btn').addEventListener('click', () => {
    socket.emit('play_again', (res) => {
      if (res.error) notify(res.error);
    });
  });
}

/* Global keyboard shortcut */
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && state.screen === 'login') {
    joinGame();
  }
});

/* Init */
renderLogin();
