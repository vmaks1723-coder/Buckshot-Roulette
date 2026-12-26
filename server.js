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
const CONTRACTS = {
  standard: { name: 'Стандарт', stages: 3, hp: [2, 4, 5] },
  quick: { name: 'Короткий', stages: 1, hp: [2] },
  endurance: { name: 'Испытание', stages: 5, hp: [2, 3, 4, 4, 5] }
};
const TOOL_TYPES = ['lens', 'med', 'eject', 'boost', 'lock', 'shield'];
const VOTE_TYPES = ['standard', 'chaos', 'tactics'];
const QUICK_MESSAGES = ['Хороший ход.', 'Думаю...', 'Твоя очередь.', 'Удачи.'];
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
app.get('/health', (_req, res) => res.status(200).json({ status: 'ok', rooms: rooms.size }));
app.get('*', (_req, res) => res.sendFile(path.join(publicDir, 'index.html')));

function reply(ack, payload) { if (typeof ack === 'function') ack(payload); }
function cleanName(value) {
  const name = typeof value === 'string' ? value.replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 18) : '';
  return name || 'Игрок';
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
    seat, socketId: socket.id, token, name: cleanName(name), connected: true,
    tools: [], hp: 0, boost: false, shield: false, skip: false, eliminated: false, ready: false, lastChatAt: 0
  };
}
function roomForSocket(socket) {
  const code = socketRooms.get(socket.id);
  return code ? rooms.get(code) : null;
}
function alivePlayers(game) { return game.players.filter(player => player && !player.eliminated && player.hp > 0); }
function connectedAlivePlayers(game) { return alivePlayers(game).filter(player => player.connected); }
function findPlayer(game, seat) { return game.players.find(player => player && player.seat === seat) || null; }

function publicRoom(room, viewerSeat) {
  const voteCounts = Object.fromEntries(VOTE_TYPES.map(type => [type, [...room.votes.values()].filter(vote => vote === type).length]));
  const readyCount = room.players.filter(player => player.ready && player.connected).length;
  return {
    code: room.code,
    players: room.players.map(player => ({
      name: player.name, connected: player.connected, seat: player.seat,
      host: player.seat === room.hostSeat,
      eliminated: Boolean(player.eliminated), ready: Boolean(player.ready)
    })),
    canStart: room.players.length >= 2 && room.players.every(player => player.connected && player.ready) && (!room.game || room.game.phase === 'over'),
    readyCount, voteCounts, viewerVote: room.votes.get(viewerSeat) || null,
    contractType: room.contractType,
    ruleMode: VOTE_TYPES.map(type => [type, voteCounts[type]]).sort((a, b) => b[1] - a[1])[0][0],
    hostSeat: room.hostSeat,
    isHost: viewerSeat === room.hostSeat,
    started: Boolean(room.game && room.game.phase !== 'waiting')
  };
}
function emitRoom(room) {
  for (const player of room.players) {
    if (player.connected && player.socketId) {
      io.to(player.socketId).emit('room:update', publicRoom(room, player.seat));
    }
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
function randomTools(ruleMode = 'standard') {
  const count = 2 + crypto.randomInt(ruleMode === 'tactics' ? 4 : 3);
  const regular = TOOL_TYPES.filter(type => type !== 'shield');
  const tools = Array.from({ length: count }, () => regular[crypto.randomInt(regular.length)]);
  if (crypto.randomInt(100) < 12) tools[crypto.randomInt(tools.length)] = 'shield';
  if (ruleMode === 'tactics' && !tools.includes('lens')) tools[0] = 'lens';
  return tools.slice(0, 5);
}
function contractFor(room) { return CONTRACTS[room.contractType] || CONTRACTS.standard; }
function stageHp(game) { const values = game.contract.hp; return values[Math.min(game.round - 1, values.length - 1)]; }
function createMagazine(game, turnSeat) {
  const count = 2 + crypto.randomInt(7);
  const hotCount = 1 + crypto.randomInt(count - 1);
  game.charges = [...Array(hotCount).fill(true), ...Array(count - hotCount).fill(false)];
  game.chargeIndex = 0;
  game.magazineId = (game.magazineId || 0) + 1;
  game.phase = 'reveal';
  game.turn = turnSeat;
  game.known.clear();
  for (const player of alivePlayers(game)) player.tools = randomTools(game.ruleMode);
  const eventChance = game.ruleMode === 'chaos' ? 0.62 : 0.28;
  const eventRoll = crypto.randomInt(100) / 100;
  game.event = eventRoll < eventChance ? ['blackout', 'static', 'supply'][crypto.randomInt(3)] : null;
  if (game.event === 'supply') {
    for (const player of alivePlayers(game)) { if (player.tools.length < 5) player.tools.push('lens'); }
  }
}
function makeGame(room) {
  const players = room.players;
  const contract = contractFor(room);
  const votes = VOTE_TYPES.map(type => [type, [...room.votes.values()].filter(vote => vote === type).length]).sort((a, b) => b[1] - a[1]);
  const ruleMode = votes[0]?.[1] ? votes[0][0] : 'standard';
  const initialHp = contract.hp[0];
  for (const player of players) {
    player.hp = initialHp;
    player.tools = [];
    player.boost = false;
    player.shield = false;
    player.skip = false;
    player.eliminated = false;
  }
  const game = {
    phase: 'reveal', round: 1, turn: players[0].seat,
    charges: [], chargeIndex: 0, known: new Map(),
    lastPulse: null, winner: null, notice: 'Контракт принят. Игроки за столом.',
    eventId: 1, players, contract, ruleMode, event: null
  };
  createMagazine(game, players[0].seat);
  return game;
}
function privateGameState(room, seat) {
  const game = room.game;
  if (!game) return null;
  const self = findPlayer(game, seat);
  if (!self) return null;
  return {
    phase: game.phase,
    round: game.round,
    turn: game.turn,
    playerIndex: seat,
    self: {
      name: self.name, hp: self.hp, maxHp: stageHp(game),
      tools: self.tools.slice(), boost: self.boost, shield: self.shield
    },
    players: game.players.map(player => ({
      seat: player.seat,
      name: player.name,
      hp: player.hp,
      maxHp: stageHp(game),
      connected: player.connected,
      eliminated: Boolean(player.eliminated),
      isSelf: player.seat === seat,
      isTurn: player.seat === game.turn,
      toolsCount: player.seat === seat ? player.tools.length : undefined
    })),
    visibleCharges: game.phase === 'reveal' ? game.charges.slice() : [],
    remaining: Math.max(0, game.charges.length - game.chargeIndex),
    knownCurrent: game.known.has(seat) ? game.known.get(seat) : null,
    lastPulse: game.lastPulse,
    winner: game.winner,
    notice: game.notice,
    eventId: game.eventId, event: game.event, magazineId: game.magazineId, ruleMode: game.ruleMode,
    contract: { type: room.contractType, name: game.contract.name, stages: game.contract.stages }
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
    if (player.connected && player.socketId) {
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
function startMagazineReveal(room, turnSeat, notice, pulse = null) {
  createMagazine(room.game, turnSeat);
  emitGame(room, notice || 'Новая очередь зарядов. Запомните расклад.', pulse);
  scheduleShuffle(room);
}
function currentCharge(game) {
  return game.chargeIndex < game.charges.length ? game.charges[game.chargeIndex] : null;
}
function nextConnectedSeat(game, afterSeat) {
  const candidates = connectedAlivePlayers(game).sort((a, b) => a.seat - b.seat);
  if (!candidates.length) return null;
  const next = candidates.find(player => player.seat > afterSeat) || candidates[0];
  return next.seat;
}
function advanceTurn(game, nextSeat) {
  const maxChecks = Math.max(1, game.players.length + 1);
  let seat = nextSeat;
  for (let i = 0; i < maxChecks; i += 1) {
    const player = findPlayer(game, seat);
    if (!player || player.eliminated || player.hp <= 0 || !player.connected) {
      const fallback = nextConnectedSeat(game, seat);
      if (fallback === null) return { seat: null, notice: '' };
      seat = fallback;
      continue;
    }
    if (player.skip) {
      player.skip = false;
      const skippedName = player.name;
      const fallback = nextConnectedSeat(game, seat);
      if (fallback === null || fallback === seat) return { seat, notice: `${skippedName} пропускает ход.` };
      seat = fallback;
      return { seat, notice: `${skippedName} пропускает ход.` };
    }
    return { seat, notice: '' };
  }
  return { seat: nextConnectedSeat(game, Number.isInteger(nextSeat) ? nextSeat : -1), notice: '' };
}
function rejectAction(socket, ack, message) {
  reply(ack, { ok: false, error: message });
  socket.emit('action:error', { message });
}
function maybeFinishAfterElimination(room, actorSeat) {
  const game = room.game;
  const alive = alivePlayers(game);
  if (alive.length <= 1) {
    game.phase = 'over';
    game.winner = alive.length ? alive[0].seat : null;
    return { over: true, notice: alive.length ? `Контракт завершён. Победитель: ${alive[0].name}.` : 'Все игроки выбыли. Контракт закрыт.' };
  }
  if (game.round >= game.contract.stages) {
    const ranked = alive.slice().sort((a, b) => b.hp - a.hp || a.seat - b.seat);
    game.phase = 'over'; game.winner = ranked[0]?.seat ?? null;
    return { over: true, notice: `Все стадии пройдены. Победитель по оставшейся энергии: ${ranked[0]?.name || 'никто'}.` };
  }
  game.round += 1;
  const hp = stageHp({ ...game, round: game.round });
  for (const player of alive) {
    player.hp = hp;
    player.tools = [];
    player.boost = false;
    player.shield = false;
    player.skip = false;
  }
  const nextSeat = nextConnectedSeat(game, actorSeat);
  return { nextRound: true, nextSeat: nextSeat ?? alive[0].seat, notice: `Игрок выбыл. Стадия ${game.round}: энергия оставшихся восстановлена.` };
}
function handleGameAction(socket, payload, ack) {
  const room = roomForSocket(socket);
  if (!room || !room.game) return rejectAction(socket, ack, 'Комната или матч не найдены. Переподключись к комнате.');
  const game = room.game;
  const actor = room.players.find(player => player.socketId === socket.id && player.connected);
  if (!actor) return rejectAction(socket, ack, 'Сессия игрока не найдена.');
  if (game.phase !== 'playing') return rejectAction(socket, ack, 'Сейчас идёт показ зарядов или матч завершён.');
  if (game.turn !== actor.seat) return rejectAction(socket, ack, 'Сейчас ход другого игрока.');
  if (!payload || typeof payload !== 'object') return rejectAction(socket, ack, 'Некорректное действие.');
  let notice = '';

  if (payload.type === 'tool') {
    const tool = payload.tool;
    const toolIndex = actor.tools.indexOf(tool);
    if (!TOOL_TYPES.includes(tool) || toolIndex < 0) return rejectAction(socket, ack, 'Этого предмета нет в твоём наборе.');
    const charge = currentCharge(game);
    if ((tool === 'lens' || tool === 'eject') && charge === null) return rejectAction(socket, ack, 'Очередь зарядов пуста.');
    actor.tools.splice(toolIndex, 1);
    if (tool === 'shield') {
      actor.shield = true;
      notice = `${actor.name} активировал редкий изолятор: следующий урон будет поглощён.`;
    } else if (tool === 'lens') {
      game.known.set(actor.seat, charge);
      notice = `${actor.name} посмотрел в лупу.`;
    } else if (tool === 'med') {
      const before = actor.hp;
      actor.hp = Math.min(stageHp(game), actor.hp + 1);
      notice = before === actor.hp ? `${actor.name} использовал сигареты, но энергия уже максимальна.` : `${actor.name} восстановил 1 единицу энергии.`;
    } else if (tool === 'eject') {
      game.chargeIndex += 1;
      game.known.clear();
      notice = `${actor.name} использовал пиво и выбросил следующий заряд.`;
    } else if (tool === 'boost') {
      actor.boost = true;
      notice = `${actor.name} подготовил ножовку: следующий красный заряд усилен.`;
    } else if (tool === 'lock') {
      const nextSeat = nextConnectedSeat(game, actor.seat);
      const target = nextSeat === null ? null : findPlayer(game, nextSeat);
      if (target && target.seat !== actor.seat) {
        target.skip = true;
        notice = `${actor.name} надел наручники на ${target.name}.`;
      } else {
        notice = `${actor.name} использовал наручники.`;
      }
    }
    reply(ack, { ok: true });
    if (game.chargeIndex >= game.charges.length) {
      startMagazineReveal(room, actor.seat, `${notice} Очередь пуста — готовится новая.`);
    } else {
      emitGame(room, notice);
    }
    return;
  }

  if (payload.type !== 'fire') return rejectAction(socket, ack, 'Неизвестный тип действия.');
  const charge = currentCharge(game);
  if (charge === null) return rejectAction(socket, ack, 'Очередь пуста. Дождись новой загрузки.');
  const isSelf = payload.target === 'self';
  const targetSeat = isSelf ? actor.seat : Number(payload.targetSeat);
  const target = findPlayer(game, targetSeat);
  if (!target || target.eliminated || target.hp <= 0) return rejectAction(socket, ack, 'Выбери игрока, который ещё в игре.');
  if (!isSelf && target.seat === actor.seat) return rejectAction(socket, ack, 'Для себя выбери отдельную кнопку.');

  if (charge) {
    const damage = actor.boost ? 2 : 1;
    if (target.shield) {
      target.shield = false;
      notice = `${actor.name} выбрал ${target.name}, но изолятор поглотил импульс.`;
    } else {
      target.hp = Math.max(0, target.hp - damage);
      if (target.hp <= 0) { target.eliminated = true; target.tools = []; }
      notice = `${actor.name} выбрал ${target.name}: −${damage} энергии.`;
    }
    actor.boost = false;
  } else {
    notice = `${actor.name} получил безопасный голубой заряд. Никто не теряет энергию.`;
  }
  game.chargeIndex += 1;
  game.known.clear();
  const eliminated = target.hp <= 0;
  if (eliminated) {
    const outcome = maybeFinishAfterElimination(room, actor.seat);
    if (outcome.over) {
      reply(ack, { ok: true });
      emitGame(room, `${notice} ${outcome.notice}`, charge ? 'hot' : 'cold');
      emitRoom(room);
      return;
    }
    reply(ack, { ok: true });
    startMagazineReveal(room, outcome.nextSeat, `${notice} ${outcome.notice}`, charge ? 'hot' : 'cold');
    emitRoom(room);
    return;
  }

  let nextSeat = isSelf && !charge ? actor.seat : nextConnectedSeat(game, actor.seat);
  if (nextSeat === null) nextSeat = actor.seat;
  const advanced = advanceTurn(game, nextSeat);
  if (advanced.notice) notice += ` ${advanced.notice}`;
  if (advanced.seat !== null) game.turn = advanced.seat;
  reply(ack, { ok: true });

  if (game.chargeIndex >= game.charges.length) {
    startMagazineReveal(room, game.turn, `${notice} Очередь закончилась.` , charge ? 'hot' : 'cold');
  } else {
    emitGame(room, notice, charge ? 'hot' : 'cold');
  }
}

function transferHost(room) {
  if (room.players.some(player => player.seat === room.hostSeat && player.connected)) return;
  const nextHost = room.players.find(player => player.connected);
  room.hostSeat = nextHost ? nextHost.seat : null;
}
function deleteRoom(room) {
  clearTimeout(room.revealTimer);
  for (const timer of room.disconnectTimers.values()) clearTimeout(timer);
  for (const player of room.players) if (player.socketId) socketRooms.delete(player.socketId);
  rooms.delete(room.code);
}
function removePlayer(room, player, message) {
  const game = room.game;
  const removedSeat = player.seat;
  room.players = room.players.filter(item => item !== player);
  room.votes?.delete(removedSeat);
  if (game) {
    game.players = room.players;
    game.known.delete(removedSeat);
    if (!player.eliminated) player.eliminated = true;
    player.hp = 0;
    if (game.phase !== 'over') {
      const alive = alivePlayers(game);
      if (alive.length <= 1) {
        game.phase = 'over';
        game.winner = alive.length ? alive[0].seat : null;
        clearTimeout(room.revealTimer);
      } else if (game.turn === removedSeat) {
        game.turn = nextConnectedSeat(game, removedSeat) ?? alive[0].seat;
      }
      emitGame(room, message || `${player.name} покинул матч.`);
    }
  }
  transferHost(room);
  if (!room.players.length) return deleteRoom(room);
  emitRoom(room);
}
function leaveRoom(socket, explicit = false) {
  const room = roomForSocket(socket);
  if (!room) return;
  socketRooms.delete(socket.id);
  const player = room.players.find(item => item.socketId === socket.id);
  if (!player) return;
  clearTimeout(room.disconnectTimers.get(player.seat));
  room.disconnectTimers.delete(player.seat);
  if (explicit) {
    socket.leave(room.code);
    removePlayer(room, player, `${player.name} покинул комнату.`);
    return;
  }
  player.connected = false;
  player.socketId = null;
  socket.leave(room.code);
  transferHost(room);
  emitRoom(room);
  if (room.game && room.game.phase !== 'over' && room.game.turn === player.seat) {
    const nextSeat = nextConnectedSeat(room.game, player.seat);
    if (nextSeat !== null) room.game.turn = nextSeat;
  }
  if (room.game && room.game.phase !== 'over') emitGame(room, `${player.name} отключился. Ожидаем переподключение до 60 секунд.`);
  const timer = setTimeout(() => {
    const live = rooms.get(room.code);
    if (!live || live !== room) return;
    const current = live.players.find(item => item.seat === player.seat);
    if (current && !current.connected) removePlayer(live, current, `${current.name} не вернулся и выбыл.`);
  }, DISCONNECT_GRACE_MS);
  room.disconnectTimers.set(player.seat, timer);
}

io.on('connection', socket => {
  socket.emit('server:ready', { ok: true });

  socket.on('room:create', (payload = {}, ack) => {
    if (roomForSocket(socket)) return reply(ack, { ok: false, error: 'Ты уже находишься в комнате.' });
    const code = makeRoomCode();
    const host = makePlayer(socket, 0, payload.name);
    const contractType = Object.hasOwn(CONTRACTS, payload.contractType) ? payload.contractType : 'standard';
    const room = {
      code, players: [host], hostSeat: host.seat, nextSeat: 1,
      game: null, revealTimer: null, disconnectTimers: new Map(),
      contractType, votes: new Map(), chatCooldown: new Map()
    };
    rooms.set(code, room);
    socket.join(code);
    socketRooms.set(socket.id, code);
    reply(ack, { ok: true, code, token: host.token, seat: host.seat });
    emitRoom(room);
  });

  socket.on('room:join', (payload = {}, ack) => {
    if (roomForSocket(socket)) return reply(ack, { ok: false, error: 'Сначала выйди из текущей комнаты.' });
    const code = typeof payload.code === 'string' ? payload.code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) : '';
    const room = rooms.get(code);
    if (!room) return reply(ack, { ok: false, error: 'Комната не найдена. Проверь код.' });
    if (room.game && room.game.phase !== 'over') return reply(ack, { ok: false, error: 'Матч уже начался. Новые игроки могут войти только до старта.' });
    const player = makePlayer(socket, room.nextSeat++, payload.name);
    room.players.push(player);
    room.votes.set(player.seat, room.votes.get(player.seat) || null);
    socket.join(code);
    socketRooms.set(socket.id, code);
    room.votes.set(player.seat, null);
    reply(ack, { ok: true, code, token: player.token, seat: player.seat });
    emitRoom(room);
  });

  socket.on('room:resume', (payload = {}, ack) => {
    const code = typeof payload.code === 'string' ? payload.code.toUpperCase() : '';
    const room = rooms.get(code);
    if (!room || typeof payload.token !== 'string') return reply(ack, { ok: false, error: 'Сохранённая комната больше не существует.' });
    const player = room.players.find(item => item.token === payload.token);
    if (!player) return reply(ack, { ok: false, error: 'Сохранённая сессия игрока не найдена.' });
    clearTimeout(room.disconnectTimers.get(player.seat));
    room.disconnectTimers.delete(player.seat);
    if (player.socketId && player.socketId !== socket.id) {
      socketRooms.delete(player.socketId);
      io.to(player.socketId).emit('room:replaced', { message: 'Эта игровая сессия открыта в другой вкладке.' });
    }
    player.socketId = socket.id;
    player.connected = true;
    socket.join(code);
    socketRooms.set(socket.id, code);
    reply(ack, { ok: true, code, seat: player.seat });
    emitRoom(room);
    if (room.game) emitGame(room, `${player.name} вернулся в комнату.`);
  });

  socket.on('room:ready', (payload = {}, ack) => {
    const room = roomForSocket(socket);
    if (!room || (room.game && room.game.phase !== 'over')) return reply(ack, { ok: false, error: 'Готовность можно менять только в лобби.' });
    const player = room.players.find(item => item.socketId === socket.id);
    if (!player) return reply(ack, { ok: false, error: 'Игрок не найден.' });
    player.ready = Boolean(payload.ready);
    reply(ack, { ok: true, ready: player.ready });
    emitRoom(room);
  });

  socket.on('room:contract', (payload = {}, ack) => {
    const room = roomForSocket(socket);
    if (!room) return reply(ack, { ok: false, error: 'Комната не найдена.' });
    const player = room.players.find(item => item.socketId === socket.id);
    if (!player || player.seat !== room.hostSeat) return reply(ack, { ok: false, error: 'Контракт выбирает создатель комнаты.' });
    if (room.game && room.game.phase !== 'over') return reply(ack, { ok: false, error: 'Матч уже идёт.' });
    if (!Object.hasOwn(CONTRACTS, payload.type)) return reply(ack, { ok: false, error: 'Неизвестный тип контракта.' });
    room.contractType = payload.type;
    room.players.forEach(member => { member.ready = false; });
    reply(ack, { ok: true });
    emitRoom(room);
  });

  socket.on('room:vote', (payload = {}, ack) => {
    const room = roomForSocket(socket);
    if (!room || (room.game && room.game.phase !== 'over')) return reply(ack, { ok: false, error: 'Голосование доступно до начала матча.' });
    const player = room.players.find(item => item.socketId === socket.id);
    if (!player || !VOTE_TYPES.includes(payload.type)) return reply(ack, { ok: false, error: 'Некорректный голос.' });
    room.votes.set(player.seat, payload.type);
    reply(ack, { ok: true });
    emitRoom(room);
  });

  socket.on('room:chat', (payload = {}, ack) => {
    const room = roomForSocket(socket);
    const player = room?.players.find(item => item.socketId === socket.id && item.connected);
    if (!room || !player) return reply(ack, { ok: false, error: 'Комната не найдена.' });
    const message = typeof payload.message === 'string' ? payload.message.trim().slice(0, 80) : '';
    if (!QUICK_MESSAGES.includes(message)) return reply(ack, { ok: false, error: 'Доступны только быстрые сообщения.' });
    const now = Date.now();
    if (now - player.lastChatAt < 1200) return reply(ack, { ok: false, error: 'Не так быстро.' });
    player.lastChatAt = now;
    io.to(room.code).emit('room:chat-message', { name: player.name, message, seat: player.seat, at: now });
    reply(ack, { ok: true });
  });

  socket.on('room:leave', (_payload, ack) => {
    leaveRoom(socket, true);
    reply(ack, { ok: true });
  });

  socket.on('match:start', (_payload, ack) => {
    const room = roomForSocket(socket);
    if (!room) return reply(ack, { ok: false, error: 'Комната не найдена.' });
    if (room.hostSeat !== room.players.find(player => player.socketId === socket.id)?.seat) {
      return reply(ack, { ok: false, error: 'Начать матч может только создатель комнаты.' });
    }
    if (room.players.length < 2 || !room.players.every(player => player.connected)) {
      return reply(ack, { ok: false, error: 'Для начала нужны минимум два подключённых игрока.' });
    }
    if (!room.players.every(player => player.ready)) {
      return reply(ack, { ok: false, error: 'Сначала все участники должны подтвердить готовность.' });
    }
    if (room.game && room.game.phase !== 'over') return reply(ack, { ok: false, error: 'Матч уже идёт.' });
    clearTimeout(room.revealTimer);
    room.game = makeGame(room);
    reply(ack, { ok: true });
    emitGame(room, 'Контракт принят. Матч начинается — запомните расклад.');
    scheduleShuffle(room);
    emitRoom(room);
  });

  socket.on('game:action', (payload, ack) => handleGameAction(socket, payload, ack));
  socket.on('disconnect', () => leaveRoom(socket, false));
});

server.listen(PORT, '0.0.0.0', () => console.log(`LAST CHARGE server listening on 0.0.0.0:${PORT}`));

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
