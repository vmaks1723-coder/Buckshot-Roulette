'use strict';

const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  serveClient: true,
  cors: { origin: true, credentials: true },
  pingInterval: 25000,
  pingTimeout: 20000,
  maxHttpBufferSize: 1e5
});

const PORT = Number(process.env.PORT) || 3000;
const publicDir = path.join(__dirname, 'public');
const ROUND_HP = [2, 4, 5];
const TOOL_TYPES = ['lens', 'med', 'eject', 'boost', 'lock'];
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const rooms = new Map();
const socketRooms = new Map();
const DISCONNECT_GRACE_MS = 60_000;

app.disable('x-powered-by');
app.use(express.static(publicDir, {
  extensions: ['html'],
  maxAge: 0,
  setHeaders(res, filePath) {
    if (/\.(html|js)$/i.test(filePath)) res.setHeader('Cache-Control', 'no-store');
  }
}));
app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok', rooms: rooms.size } );
});
app.get('*', (_req, res) => res.sendFile(path.join(publicDir, 'index.html')));

function reply(ack, payload) {
  if (typeof ack === 'function') ack(payload);
}

function makeRoomCode() {
  let code;
  do {
    code = Array.from({ length: 6 }, () => ROOM_CODE_CHARS[crypto.randomInt(ROOM_CODE_CHARS.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function makePlayer(socket, seat, name, token = crypto.randomUUID()) {
  return {
    seat,
    socketId: socket.id,
    token,
    name: cleanName(name) || (seat === 0 ? 'Оператор 1' : 'Оператор 2'),
    connected: true,
    tools: [],
    hp: 0
  };
}

function cleanName(value) {
  return typeof value === 'string' ? value.replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 18) : '';
}

function roomForSocket(socket) {
  const code = socketRooms.get(socket.id);
  return code ? rooms.get(code) : null;
}

function publicRoom(room) {
  return {
    code: room.code,
    players: room.players.map(player => player ? {
      name: player.name,
      connected: player.connected,
      seat: player.seat
    } : null),
    canStart: Boolean(room.players[0] && room.players[1] && room.players.every(p => p && p.connected)),
    host: room.players[0]?.socketId || null,
    started: Boolean(room.game && room.game.phase !== 'waiting')
  };
}

function emitRoom(room) {
  const data = publicRoom(room);
  for (const player of room.players) {
    if (player?.connected && player.socketId) io.to(player.socketId).emit('room:update', {
      ...data,
      isHost: player.seat === 0
    });
  }
}

function shuffle(values) {
  const result = values.slice();
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function randomTools() {
  const count = 2 + crypto.randomInt(3);
  return Array.from({ length: count }, () => TOOL_TYPES[crypto.randomInt(TOOL_TYPES.length)]);
}

function createMagazine(game, turn) {
  const count = 2 + crypto.randomInt(7);
  const hotCount = 1 + crypto.randomInt(count - 1);
  game.charges = [...Array(hotCount).fill(true), ...Array(count - hotCount).fill(false)];
  game.chargeIndex = 0;
  game.phase = 'reveal';
  game.turn = turn;
  game.known = [null, null];
  game.players.forEach(player => { player.tools = randomTools(); });
}

function makeGame(room) {
  const players = room.players;
  const initialHp = ROUND_HP[0];
  const game = {
    phase: 'reveal',
    round: 1,
    turn: 0,
    charges: [],
    chargeIndex: 0,
    known: [null, null],
    lastPulse: null,
    boost: [false, false],
    skip: [false, false],
    winner: null,
    notice: 'Матч начался. Запомните показанный порядок зарядов.',
    eventId: 1,
    players
  };
  players.forEach(player => { player.hp = initialHp; player.tools = []; });
  createMagazine(game, 0);
  return game;
}

function privateGameState(room, seat) {
  const game = room.game;
  if (!game) return null;
  const self = game.players[seat];
  const opponent = game.players[1 - seat];
  return {
    phase: game.phase,
    round: game.round,
    turn: game.turn,
    playerIndex: seat,
    self: { name: self.name, hp: self.hp, maxHp: ROUND_HP[game.round - 1], tools: self.tools.slice(), boost: game.boost[seat] },
    opponent: { name: opponent.name, hp: opponent.hp, maxHp: ROUND_HP[game.round - 1], connected: opponent.connected },
    visibleCharges: game.phase === 'reveal' ? game.charges.slice() : [],
    remaining: Math.max(0, game.charges.length - game.chargeIndex),
    knownCurrent: game.known[seat],
    lastPulse: game.lastPulse,
    winner: game.winner,
    notice: game.notice,
    eventId: game.eventId
  };
}

function emitGame(room, notice, pulse = null) {
  const game = room.game;
  if (!game) return;
  game.lastPulse = pulse;
  if (notice) {
    game.notice = notice;
    game.eventId += 1;
  } else {
    game.notice = '';
  }
  for (const player of room.players) {
    if (player?.connected && player.socketId) {
      io.to(player.socketId).emit('game:update', privateGameState(room, player.seat));
    }
  }
}

function scheduleShuffle(room) {
  clearTimeout(room.revealTimer);
  room.revealTimer = setTimeout(() => {
    const liveRoom = rooms.get(room.code);
    if (!liveRoom || liveRoom !== room || !room.game || room.game.phase !== 'reveal') return;
    room.game.charges = shuffle(room.game.charges);
    room.game.phase = 'playing';
    emitGame(room, 'Заряды перемешаны. Ход активного игрока.');
  }, 3000);
}

function startMagazineReveal(room, turn, notice, pulse = null) {
  createMagazine(room.game, turn);
  emitGame(room, notice || 'Новая очередь зарядов. Запомните расклад.', pulse);
  scheduleShuffle(room);
}

function currentCharge(game) {
  return game.chargeIndex < game.charges.length ? game.charges[game.chargeIndex] : null;
}

function advanceTurn(game, nextSeat) {
  if (game.skip[nextSeat]) {
    game.skip[nextSeat] = false;
    game.turn = 1 - nextSeat;
    return `Блокиратор сработал: ${game.players[nextSeat].name} пропускает ход.`;
  }
  game.turn = nextSeat;
  return '';
}

function finishOrAdvanceRound(room, actorSeat) {
  const game = room.game;
  const otherSeat = 1 - actorSeat;
  if (game.players[actorSeat].hp <= 0) {
    game.phase = 'over';
    game.winner = otherSeat;
    return { over: true, notice: `${game.players[actorSeat].name} исчерпал энергию. Победитель: ${game.players[otherSeat].name}.` };
  }
  if (game.players[otherSeat].hp <= 0) {
    if (game.round >= 3) {
      game.phase = 'over';
      game.winner = actorSeat;
      return { over: true, notice: `${game.players[otherSeat].name} выбыл. ${game.players[actorSeat].name} выиграл матч!` };
    }
    game.round += 1;
    const hp = ROUND_HP[game.round - 1];
    game.players.forEach(player => { player.hp = hp; player.tools = []; });
    game.boost = [false, false];
    game.skip = [false, false];
    return { nextRound: true, notice: `Стадия ${game.round}. Энергия обоих игроков восстановлена.` };
  }
  return { over: false };
}

function rejectAction(socket, ack, message) {
  reply(ack, { ok: false, error: message });
  socket.emit('action:error', { message });
}

function handleGameAction(socket, payload, ack) {
  const room = roomForSocket(socket);
  if (!room || !room.game) return rejectAction(socket, ack, 'Комната или матч не найдены. Переподключись к комнате.');
  const seat = room.players.findIndex(player => player && player.socketId === socket.id && player.connected);
  const game = room.game;
  if (seat < 0) return rejectAction(socket, ack, 'Сессия игрока не найдена.');
  if (game.phase !== 'playing') return rejectAction(socket, ack, 'Сейчас нельзя выполнить действие: идёт показ зарядов или матч завершён.');
  if (game.turn !== seat) return rejectAction(socket, ack, 'Сейчас ход другого игрока.');
  if (!payload || typeof payload !== 'object') return rejectAction(socket, ack, 'Некорректное действие.');

  const player = game.players[seat];
  const otherSeat = 1 - seat;
  let notice = '';

  if (payload.type === 'tool') {
    const tool = payload.tool;
    const toolIndex = player.tools.indexOf(tool);
    if (!TOOL_TYPES.includes(tool) || toolIndex < 0) return rejectAction(socket, ack, 'Этого предмета нет в твоём наборе.');
    player.tools.splice(toolIndex, 1);
    const charge = currentCharge(game);
    if (tool === 'lens') {
      if (charge === null) return rejectAction(socket, ack, 'Очередь зарядов пуста.');
      game.known[seat] = charge;
      notice = `${player.name} использовал сканер.`;
    } else if (tool === 'med') {
      const before = player.hp;
      player.hp = Math.min(ROUND_HP[game.round - 1], player.hp + 1);
      notice = before === player.hp ? `${player.name} использовал мед-ячейку, но энергия уже максимальна.` : `${player.name} восстановил 1 единицу энергии.`;
    } else if (tool === 'eject') {
      if (charge === null) return rejectAction(socket, ack, 'Очередь зарядов пуста.');
      game.chargeIndex += 1;
      game.known = [null, null];
      notice = `${player.name} удалил следующий заряд из очереди.`;
    } else if (tool === 'boost') {
      game.boost[seat] = true;
      notice = `${player.name} активировал усилитель.`;
    } else if (tool === 'lock') {
      game.skip[otherSeat] = true;
      notice = `${player.name} активировал блокиратор соперника.`;
    }

    if (game.phase === 'over') return;
    if (game.chargeIndex >= game.charges.length && tool === 'eject') {
      reply(ack, { ok: true });
      startMagazineReveal(room, seat, `${notice} Очередь пуста — готовится новая.`);
      return;
    }
    reply(ack, { ok: true });
    emitGame(room, notice);
    return;
  }

  if (payload.type !== 'fire' || !['opponent', 'self'].includes(payload.target)) {
    return rejectAction(socket, ack, 'Неизвестный тип действия.');
  }

  const charge = currentCharge(game);
  if (charge === null) return rejectAction(socket, ack, 'Очередь пуста. Дождись новой загрузки.');
  const targetSeat = payload.target === 'self' ? seat : otherSeat;
  if (charge) {
    const damage = game.boost[seat] ? 2 : 1;
    game.players[targetSeat].hp = Math.max(0, game.players[targetSeat].hp - damage);
    notice = `${player.name} направил красный импульс: ${game.players[targetSeat].name} теряет ${damage} энергии.`;
    game.boost[seat] = false;
  } else {
    notice = `${player.name} получил голубой безопасный импульс.`;
  }
  game.chargeIndex += 1;
  game.known = [null, null];

  const outcome = finishOrAdvanceRound(room, seat);
  if (outcome.over) {
    reply(ack, { ok: true });
    emitGame(room, `${notice} ${outcome.notice}`, charge ? 'hot' : 'cold');
    return;
  }
  if (outcome.nextRound) {
    reply(ack, { ok: true });
    startMagazineReveal(room, seat, `${notice} ${outcome.notice}`, charge ? 'hot' : 'cold');
    return;
  }

  let nextSeat = (payload.target === 'self' && charge === false) ? seat : otherSeat;
  const skipNotice = advanceTurn(game, nextSeat);
  if (skipNotice) notice += ` ${skipNotice}`;
  reply(ack, { ok: true });

  if (game.chargeIndex >= game.charges.length) {
    startMagazineReveal(room, game.turn, `${notice} Очередь закончилась.`);
  } else {
    emitGame(room, notice, charge ? 'hot' : 'cold');
  }
}

function leaveRoom(socket, explicit = false) {
  const room = roomForSocket(socket);
  if (!room) return;
  socketRooms.delete(socket.id);
  const seat = room.players.findIndex(player => player && player.socketId === socket.id);
  if (seat < 0) return;
  const player = room.players[seat];
  clearTimeout(room.disconnectTimers.get(seat));
  room.disconnectTimers.delete(seat);

  if (explicit) {
    socket.leave(room.code);
    if (seat === 0 && room.players[1]) {
      if (room.players[1].connected && room.players[1].socketId) {
        io.to(room.players[1].socketId).emit('room:closed', { message: 'Создатель комнаты вышел. Комната закрыта.' });
      }
      for (const other of room.players) if (other?.socketId) socketRooms.delete(other.socketId);
      clearTimeout(room.revealTimer);
      rooms.delete(room.code);
      return;
    }
    if (room.game) {
      if (room.game.phase !== 'over') {
        room.game.phase = 'over';
        room.game.winner = 1 - seat;
        emitGame(room, `${player.name} покинул матч.`);
      }
      room.game = null;
    }
    room.players[seat] = null;
    if (!room.players.some(Boolean)) {
      clearTimeout(room.revealTimer);
      rooms.delete(room.code);
      return;
    }
    emitRoom(room);
    return;
  }

  player.connected = false;
  player.socketId = null;
  socket.leave(room.code);
  emitRoom(room);
  if (room.game && room.game.phase !== 'over') emitGame(room, `${player.name} отключился. Ожидаем переподключение до 60 секунд.`);

  const timer = setTimeout(() => {
    const live = rooms.get(room.code);
    if (!live || live !== room) return;
    const current = live.players[seat];
    if (current && !current.connected) {
      if (live.game && live.game.phase !== 'over') {
        live.game.phase = 'over';
        live.game.winner = live.players[1 - seat] ? 1 - seat : null;
        emitGame(live, 'Время на переподключение истекло. Матч завершён.');
        live.game = null;
      }
      if (seat === 0) {
        const guest = live.players[1];
        if (guest?.connected && guest.socketId) {
          io.to(guest.socketId).emit('room:closed', { message: 'Создатель не вернулся. Комната закрыта.' });
          socketRooms.delete(guest.socketId);
        }
        clearTimeout(live.revealTimer);
        rooms.delete(live.code);
        return;
      }
      live.players[seat] = null;
      if (live.players.some(Boolean)) emitRoom(live);
      else {
        clearTimeout(live.revealTimer);
        rooms.delete(live.code);
      }
    }
  }, DISCONNECT_GRACE_MS);
  room.disconnectTimers.set(seat, timer);
}

io.on('connection', socket => {
  socket.emit('server:ready', { ok: true });

  socket.on('room:create', (payload = {}, ack) => {
    if (roomForSocket(socket)) return reply(ack, { ok: false, error: 'Ты уже находишься в комнате.' });
    const code = makeRoomCode();
    const host = makePlayer(socket, 0, payload.name);
    const room = {
      code,
      players: [host, null],
      game: null,
      revealTimer: null,
      disconnectTimers: new Map()
    };
    rooms.set(code, room);
    socket.join(code);
    socketRooms.set(socket.id, code);
    reply(ack, { ok: true, code, token: host.token, seat: 0 });
    emitRoom(room);
  });

  socket.on('room:join', (payload = {}, ack) => {
    if (roomForSocket(socket)) return reply(ack, { ok: false, error: 'Сначала выйди из текущей комнаты.' });
    const code = typeof payload.code === 'string' ? payload.code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) : '';
    const room = rooms.get(code);
    if (!room) return reply(ack, { ok: false, error: 'Комната не найдена. Проверь код.' });
    if (room.game && room.game.phase !== 'waiting') return reply(ack, { ok: false, error: 'Матч уже начался. Войти можно только в комнату ожидания.' });
    if (room.players[1]) return reply(ack, { ok: false, error: 'В комнате уже два игрока.' });
    const guest = makePlayer(socket, 1, payload.name);
    room.players[1] = guest;
    socket.join(code);
    socketRooms.set(socket.id, code);
    reply(ack, { ok: true, code, token: guest.token, seat: 1 });
    emitRoom(room);
  });

  socket.on('room:resume', (payload = {}, ack) => {
    const code = typeof payload.code === 'string' ? payload.code.toUpperCase() : '';
    const room = rooms.get(code);
    if (!room || typeof payload.token !== 'string') return reply(ack, { ok: false, error: 'Сохранённая комната больше не существует.' });
    const seat = room.players.findIndex(player => player && player.token === payload.token);
    if (seat < 0) return reply(ack, { ok: false, error: 'Сохранённая сессия игрока не найдена.' });
    const player = room.players[seat];
    clearTimeout(room.disconnectTimers.get(seat));
    room.disconnectTimers.delete(seat);
    if (player.socketId && player.socketId !== socket.id) {
      socketRooms.delete(player.socketId);
      io.to(player.socketId).emit('room:replaced', { message: 'Эта игровая сессия открыта в другой вкладке.' });
    }
    player.socketId = socket.id;
    player.connected = true;
    socket.join(code);
    socketRooms.set(socket.id, code);
    reply(ack, { ok: true, code, seat });
    emitRoom(room);
    if (room.game) emitGame(room, `${player.name} вернулся в комнату.`);
  });

  socket.on('room:leave', (_payload, ack) => {
    leaveRoom(socket, true);
    reply(ack, { ok: true });
  });

  socket.on('match:start', (_payload, ack) => {
    const room = roomForSocket(socket);
    if (!room) return reply(ack, { ok: false, error: 'Комната не найдена.' });
    if (room.players[0]?.socketId !== socket.id) return reply(ack, { ok: false, error: 'Начать матч может только создатель комнаты.' });
    if (!room.players[0] || !room.players[1] || !room.players.every(player => player && player.connected)) {
      return reply(ack, { ok: false, error: 'Для начала нужны два подключённых игрока.' });
    }
    if (room.game && room.game.phase !== 'waiting' && room.game.phase !== 'over') {
      return reply(ack, { ok: false, error: 'Матч уже идёт.' });
    }
    clearTimeout(room.revealTimer);
    room.game = makeGame(room);
    reply(ack, { ok: true });
    emitGame(room, 'Матч начался. Запомните показанный порядок зарядов.');
    scheduleShuffle(room);
    emitRoom(room);
  });

  socket.on('game:action', (payload, ack) => handleGameAction(socket, payload, ack));

  socket.on('disconnect', () => leaveRoom(socket, false));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`LAST CHARGE server listening on 0.0.0.0:${PORT}`);
});

function shutdown() {
  for (const room of rooms.values()) {
    clearTimeout(room.revealTimer);
    for (const timer of room.disconnectTimers.values()) clearTimeout(timer);
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
