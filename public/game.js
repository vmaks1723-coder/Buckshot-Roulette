import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

// LAST CHARGE is an arcade-style, fictional energy game. All props are procedural.
const canvas = document.querySelector('#scene');
const phaseEl = document.querySelector('#phase');
const subphaseEl = document.querySelector('#subphase');
const roundLabel = document.querySelector('#roundLabel');
const playerHpText = document.querySelector('#playerHpText');
const dealerHpText = document.querySelector('#dealerHpText');
const playerHpBars = document.querySelector('#playerHpBars');
const dealerHpBars = document.querySelector('#dealerHpBars');
const chargeRow = document.querySelector('#chargeRow');
const logLines = document.querySelector('#logLines');
const controls = document.querySelector('#controls');
const itemHint = document.querySelector('#itemHint');
const startModal = document.querySelector('#startModal');
const endModal = document.querySelector('#endModal');
const flashEl = document.querySelector('#flash');
const roomStatusEl = document.querySelector('#roomStatus');
const roomLobbyEl = document.querySelector('#roomLobby');
const roomCodeTextEl = document.querySelector('#roomCodeText');
const roomMembersEl = document.querySelector('#roomMembers');
const hostStartBtn = document.querySelector('#hostStartBtn');
const netBadge = document.querySelector('#netBadge');
const opponentLabel = document.querySelector('#opponentLabel');
const hud = document.querySelector('#hud');
const multiplayerRoster = document.querySelector('#multiplayerRoster');
const contractNameInput = document.querySelector('#contractName');
const contractTypeSelect = document.querySelector('#contractType');
const contractGoalSelect = document.querySelector('#contractGoal');
const contractInfoEl = document.querySelector('#contractInfo');
const readyBtn = document.querySelector('#readyBtn');
const readyStatusEl = document.querySelector('#readyStatus');
const voteRowEl = document.querySelector('#voteRow');
const quickChatEl = document.querySelector('#quickChat');
const chatToastEl = document.querySelector('#chatToast');
const eventOverlayEl = document.querySelector('#eventOverlay');
const eventTitleEl = document.querySelector('#eventTitle');
const achievementToastEl = document.querySelector('#achievementToast');
const achievementStripEl = document.querySelector('#achievementStrip');

const socket = typeof window.io === 'function' ? window.io({
  autoConnect: true,
  reconnection: true,
  reconnectionAttempts: 8,
  reconnectionDelay: 700,
  reconnectionDelayMax: 3500,
  timeout: 10000
}) : null;

const ROUND_HP = [2, 4, 5];
const CONTRACTS = {
  standard: { name: 'Стандарт', stages: 3, hp: [2, 4, 5], description: 'Три стадии, обычная сложность.' },
  quick: { name: 'Короткий', stages: 1, hp: [2], description: 'Одна короткая стадия для быстрой партии.' },
  endurance: { name: 'Испытание', stages: 5, hp: [2, 3, 4, 4, 5], description: 'Пять стадий и более длинная партия.' }
};
const ACHIEVEMENTS = {
  first: 'Первый контракт',
  tools: 'Инструмент в деле',
  perfect: 'Без потерь',
  online: 'Связь установлена',
  endurance: 'Долгая смена'
};
const TOOL_INFO = {
  lens: { name: 'ЛУПА', description: 'Показывает тип следующего заряда.', tint: 0x9bdce5 },
  med: { name: 'СИГАРЕТЫ', description: 'Восстанавливают 1 единицу энергии.', tint: 0xd8d0b4 },
  eject: { name: 'ПИВО', description: 'Позволяет выбросить следующий заряд из очереди.', tint: 0xc99a42 },
  boost: { name: 'НОЖОВКА', description: 'Усиливает следующий красный заряд.', tint: 0xb9c0b9 },
  lock: { name: 'НАРУЧНИКИ', description: 'Следующий участник пропустит ход.', tint: 0xb3bac0 },
  shield: { name: 'ИЗОЛЯТОР', description: 'Редкий предмет: поглощает следующий импульс урона.', tint: 0xd8b66d }
};

let scene, camera, renderer, clock;
let raycaster, pointer;
let tableObjects = [];
let itemMeshes = [];
let emitterPivot, emitterGroup, dealerGroup, dealerMarker, lampGroup;
let onlineSeatMarkers = [];
let hoverObject = null;
let audioContext = null;
let masterGain = null;
let humOsc = null;
let soundEnabled = false;
let started = false;
let gameOver = false;
let busy = false;
let phase = 'intro';
let round = 1;
let playerHp = 2;
let dealerHp = 2;
let playerMaxHp = 2;
let dealerMaxHp = 2;
let turn = 'player';
let charges = [];
let chargeIndex = 0;
let currentKnown = null;
let playerTools = [];
let dealerTools = [];
let playerBoost = false;
let dealerBoost = false;
let dealerSkip = false;
let playerSkip = false;
let turnToken = 0;
let revealTimer = null;
let emitterTargetY = Math.PI / 2;
let emitterBaseY = Math.PI / 2;
let emitterTargetX = 0;
let emitterShake = 0;
let dealerMood = 0;
let activeToastUntil = 0;
let chargeMeshes = [];
let ejectedCores = [];
let onlineMode = false;
let onlineSeat = -1;
let onlineRoomCode = '';
let onlineIsHost = false;
let onlinePhase = '';
let lastOnlineEventId = 0;
let roomSession = null;
let roomSocketReady = false;
let onlineRoster = [];
let participantName = '';
let currentTurnSeat = -1;
let selectedContract = 'standard';
let selectedGoal = 'survive';
let contractStages = 3;
let contractHp = [2, 4, 5];
let playerShield = false;
let dealerShield = false;
let currentRandomEvent = null;
let lastAppliedEventId = 0;
let toolsUsedThisRun = 0;
let hitShakeUntil = 0;
let hitShakePower = 0;
let achievementData = { unlocked: [], stamps: 0 };
let chatToastTimer = null;
let onlineContractType = 'standard';
let lastEventMagazineId = 0;
let blackoutUntil = 0;

try {
  roomSession = JSON.parse(sessionStorage.getItem('lastChargeRoom') || 'null');
  const savedAchievements = JSON.parse(localStorage.getItem('lastChargeAchievements') || 'null');
  if (savedAchievements && Array.isArray(savedAchievements.unlocked)) achievementData = savedAchievements;
} catch (_) {
  roomSession = null;
}

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const nowWithin = deadline => performance.now() < deadline;
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function setPhase(title, detail = '') {
  phaseEl.textContent = title;
  subphaseEl.textContent = detail;
}

function addLog(message) {
  const item = document.createElement('div');
  item.className = 'log-entry';
  item.textContent = `› ${message}`;
  logLines.prepend(item);
  while (logLines.children.length > 4) logLines.lastElementChild.remove();
}

function showFlash() {
  flashEl.classList.remove('active');
  void flashEl.offsetWidth;
  flashEl.classList.add('active');
}

function updateHud() {
  roundLabel.textContent = `${String(round).padStart(2, '0')} / ${String(contractStages).padStart(2, '0')}`;
  if (onlineMode) {
    hud?.classList.add('online');
    renderMultiplayerRoster();
    return;
  }
  hud?.classList.remove('online');
  playerHpText.textContent = `${String(playerHp).padStart(2, '0')} / ${String(playerMaxHp).padStart(2, '0')}`;
  dealerHpText.textContent = `${String(dealerHp).padStart(2, '0')} / ${String(dealerMaxHp).padStart(2, '0')}`;
  const playerLabel = document.querySelector('#playerLabel');
  if (playerLabel) playerLabel.textContent = (participantName || 'ОПЕРАТОР').toUpperCase();
  renderHpBars(playerHpBars, playerHp, playerMaxHp);
  renderHpBars(dealerHpBars, dealerHp, dealerMaxHp);
}

function renderMultiplayerRoster() {
  if (!multiplayerRoster) return;
  multiplayerRoster.innerHTML = '';
  const sorted = onlineRoster.slice().sort((a, b) => a.seat - b.seat);
  for (const player of sorted) {
    const card = document.createElement('div');
    card.className = `roster-card${player.seat === onlineSeat ? ' self' : ''}${player.seat === currentTurnSeat ? ' turn' : ''}${player.eliminated ? ' out' : ''}`;
    const avatar = document.createElement('div');
    avatar.className = 'roster-avatar';
    avatar.textContent = (player.name || '?').trim().slice(0, 1).toUpperCase();
    const name = document.createElement('div');
    name.className = 'roster-name';
    name.textContent = player.seat === onlineSeat ? `${player.name} · ВЫ` : player.name;
    const state = document.createElement('div');
    state.className = 'roster-state';
    state.textContent = player.eliminated ? 'НАБЛЮДАЕТ' : (!player.connected ? 'СВЯЗЬ ПОТЕРЯНА' : (player.seat === currentTurnSeat ? 'ХОДИТ' : 'ЗА СТОЛОМ'));
    const bars = document.createElement('div');
    bars.className = 'roster-bars';
    const hp = Math.max(0, player.hp || 0);
    for (let i = 0; i < (player.maxHp || 2); i += 1) {
      const segment = document.createElement('i');
      if (i < hp) segment.className = 'on';
      bars.append(segment);
    }
    card.append(avatar, name, state, bars);
    multiplayerRoster.append(card);
  }
  renderOnlineSeatMarkers(sorted);
}

function clearOnlineSeatMarkers() {
  for (const marker of onlineSeatMarkers) {
    scene.remove(marker);
    marker.traverse(object => {
      if (object.geometry) object.geometry.dispose();
      if (object.material) {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach(material => {
          if (material.map) material.map.dispose();
          material.dispose();
        });
      }
    });
  }
  onlineSeatMarkers = [];
}

function renderOnlineSeatMarkers(players = []) {
  if (!scene) return;
  clearOnlineSeatMarkers();
  const active = players.slice().sort((a, b) => a.seat - b.seat);
  if (!onlineMode || !active.length) return;

  // Evenly distribute seat markers around the four edges of the same table.
  const halfWidth = 3.43;
  const halfDepth = 1.66;
  const topLength = halfWidth * 2;
  const sideLength = halfDepth * 2;
  const perimeter = 2 * (topLength + sideLength);
  const radius = clamp(Math.min(.13, perimeter / Math.max(active.length, 1) * .34), .045, .13);

  active.forEach((player, index) => {
    const distance = (((index + .5) / active.length) * perimeter + perimeter * .18) % perimeter;
    let x, z;
    if (distance < topLength) {
      x = -halfWidth + distance; z = -halfDepth;
    } else if (distance < topLength + sideLength) {
      x = halfWidth; z = -halfDepth + (distance - topLength);
    } else if (distance < topLength * 2 + sideLength) {
      x = halfWidth - (distance - topLength - sideLength); z = halfDepth;
    } else {
      x = -halfWidth; z = halfDepth - (distance - topLength * 2 - sideLength);
    }

    const isSelf = player.seat === onlineSeat;
    const isTurn = player.seat === currentTurnSeat;
    const inactive = player.eliminated || !player.connected || player.hp <= 0;
    const baseColor = inactive ? 0x454b47 : (isTurn ? 0xc49b50 : (isSelf ? 0x4f9a84 : 0x67736c));
    const glowColor = inactive ? 0x69716b : (isTurn ? 0xe7bd6e : (isSelf ? 0x75ddba : 0x9aa69c));
    const marker = new THREE.Group();
    marker.position.set(x, 1.018, z);
    marker.userData.isTurn = isTurn;
    marker.userData.baseRadius = radius;

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius * 1.08, .055, 22),
      new THREE.MeshStandardMaterial({ color: baseColor, metalness: .78, roughness: .34, emissive: glowColor, emissiveIntensity: isTurn ? .48 : .12 })
    );
    base.castShadow = true;
    marker.add(base);

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(radius * .88, Math.max(.009, radius * .1), 6, 24),
      new THREE.MeshStandardMaterial({ color: glowColor, metalness: .65, roughness: .28, emissive: glowColor, emissiveIntensity: isTurn ? 1.15 : .35 })
    );
    rim.rotation.x = -Math.PI / 2;
    rim.position.y = .031;
    marker.add(rim);

    const badgeCanvas = document.createElement('canvas');
    badgeCanvas.width = badgeCanvas.height = 96;
    const context = badgeCanvas.getContext('2d');
    context.clearRect(0, 0, 96, 96);
    context.fillStyle = inactive ? '#8b928c' : '#f1ead9';
    context.font = '700 54px Arial';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText((player.name || '?').trim().slice(0, 1).toUpperCase(), 48, 50);
    const badgeTexture = new THREE.CanvasTexture(badgeCanvas);
    badgeTexture.colorSpace = THREE.SRGBColorSpace;
    const badge = new THREE.Sprite(new THREE.SpriteMaterial({ map: badgeTexture, transparent: true, depthTest: true, depthWrite: false }));
    badge.scale.set(radius * 1.2, radius * 1.2, 1);
    badge.position.y = .067;
    marker.add(badge);

    scene.add(marker);
    onlineSeatMarkers.push(marker);
  });
}

function renderHpBars(container, hp, max) {
  container.innerHTML = '';
  for (let i = 0; i < max; i += 1) {
    const segment = document.createElement('i');
    if (i < hp) segment.className = 'on';
    container.append(segment);
  }
}

function clearActionButtons() {
  controls.innerHTML = '';
  const inspect = makeButton('Осмотреть стол', 'inspectBtn', () => inspectTable());
  const sound = makeButton(soundEnabled ? 'Звук: вкл.' : 'Звук: выкл.', 'soundBtn', () => toggleSound());
  controls.append(inspect, sound);
}

function makeButton(label, id, callback, className = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = id;
  button.textContent = label;
  if (className) button.className = className;
  button.addEventListener('click', callback);
  return button;
}

function showTargetButtons() {
  controls.innerHTML = '';
  if (onlineMode) {
    const targets = onlineRoster.filter(player => player.seat !== onlineSeat && player.connected && !player.eliminated && player.hp > 0);
    for (const player of targets) {
      const button = makeButton(`В ${player.name}`, `target-${player.seat}`, () => playerFire(player.seat), 'danger');
      controls.append(button);
    }
    const selfButton = makeButton('В себя', 'targetSelf', () => playerFire('self'), 'primary');
    const cancelButton = makeButton('Отмена', 'targetCancel', () => {
      clearActionButtons(); setPhase('ТВОЙ ХОД', 'Выбери предмет или кликни по реквизиту на столе.');
    });
    controls.append(selfButton, cancelButton);
    setPhase('ВЫБЕРИ ЦЕЛЬ', 'Выбери участника за общим столом или себя.');
    return;
  }
  const dealerButton = makeButton('В Дилера', 'targetDealer', () => playerFire('dealer'), 'danger');
  const selfButton = makeButton('В себя', 'targetSelf', () => playerFire('self'), 'primary');
  const cancelButton = makeButton('Отмена', 'targetCancel', () => {
    clearActionButtons(); setPhase('ТВОЙ ХОД', 'Выбери предмет или кликни по реквизиту на столе.');
  });
  controls.append(dealerButton, selfButton, cancelButton);
  setPhase('ВЫБЕРИ ЦЕЛЬ', 'Решение за тобой.');
}

function setControlsForTurn() {
  clearActionButtons();
  if (gameOver || !started) return;
  if (turn === 'player' && !busy) {
    setPhase('ТВОЙ ХОД', 'Кликни по реквизиту на столе или выбери предмет.');
  }
}

function inspectTable() {
  if (gameOver) return;
  if (onlineMode) {
    addLog(`В очереди осталось ${charges.length - chargeIndex} заряд(ов). Состав скрыт до сканирования.`);
    setPhase('СОСТОЯНИЕ ЯЧЕЙКИ', `Осталось ${charges.length - chargeIndex} заряд(ов).`);
    return;
  }
  const count = charges.length - chargeIndex;
  const hot = charges.slice(chargeIndex).filter(Boolean).length;
  const cold = count - hot;
  addLog(`В очереди: ${count} заряд(ов), красных ${hot}, голубых ${cold}.`);
  setPhase('СОСТОЯНИЕ ЯЧЕЙКИ', `Осталось ${count} заряд(ов). Состав известен, порядок — нет.`);
  if (turn === 'player' && !busy) {
    window.setTimeout(() => setPhase('ТВОЙ ХОД', 'Кликни по дробовику или выбери предмет на столе.'), 1900);
  }
}

function initThree() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x171b1a);
  scene.fog = new THREE.FogExp2(0x171b1a, 0.022);

  camera = new THREE.OrthographicCamera(-4, 4, 2.25, -2.25, 0.1, 40);
  camera.position.set(0, 11.5, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, .88, 0);

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.48;

  clock = new THREE.Clock();
  raycaster = new THREE.Raycaster();
  pointer = new THREE.Vector2(2, 2);

  createRoom();
  createTable();
  createLamp();
  createDealer();
  if (dealerGroup) dealerGroup.visible = false;
  createDealerMarker();
  createEmitter();
  createTableDecals();
  createChargeTray();
  updateCameraFrustum();

  window.addEventListener('resize', onResize);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerdown', onPointerDown);
  animate();
}

function makeMetalTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#303635';
  ctx.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 1900; i += 1) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = Math.random() * 12 + 1;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(130,67,42,${Math.random() * .24})` : `rgba(0,0,0,${Math.random() * .2})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (.1 + Math.random() * .4), Math.random() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 75; i += 1) {
    ctx.strokeStyle = `rgba(180,190,175,${Math.random() * .1})`;
    ctx.lineWidth = Math.random() * 2 + .3;
    ctx.beginPath();
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.random() * 60 - 30, y + Math.random() * 24 - 12);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(c);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createRoom() {
  // The camera is intentionally locked to a straight overhead tabletop view.
  // Room atmosphere is carried by lighting, table materials, and restrained vignette.
  scene.background = new THREE.Color(0x080a09);
  scene.fog = null;
  const ambient = new THREE.HemisphereLight(0xdce3d6, 0x27221d, 1.45);
  scene.add(ambient);
  scene.userData.ambientLight = ambient;
  const fill = new THREE.PointLight(0xb9c9b9, 28, 14, 1.55);
  fill.position.set(-2.8, 5.2, 1.4);
  scene.add(fill);
  const warm = new THREE.PointLight(0xffc887, 34, 12, 1.45);
  warm.position.set(2.2, 5.8, -1.2);
  scene.add(warm);
  const rim = new THREE.PointLight(0x8db3aa, 10, 9, 1.8);
  rim.position.set(0, 3.2, 2.4);
  scene.add(rim);
  scene.userData.fillLight = fill;
  scene.userData.flickerLights = [warm, rim];
}

function createTable() {
  const metalTexture = makeMetalTexture();
  const topMat = new THREE.MeshStandardMaterial({ map: metalTexture, color: 0xb0a99a, roughness: .72, metalness: .72 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x202827, roughness: .54, metalness: .88 });
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(7.5, .24, 3.75), topMat);
  tableTop.position.set(0, .86, -.05);
  tableTop.castShadow = true;
  tableTop.receiveShadow = true;
  scene.add(tableTop);

  const apron = new THREE.Mesh(new THREE.BoxGeometry(7.2, .38, 3.45), frameMat);
  apron.position.set(0, .58, -.05);
  apron.castShadow = true;
  scene.add(apron);

  for (const x of [-3.35, 3.35]) {
    for (const z of [-1.5, 1.42]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(.22, 1.25, .22), frameMat);
      leg.position.set(x, .05, z);
      leg.castShadow = true;
      scene.add(leg);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(.45, .08, .42), frameMat);
      foot.position.set(x, -.52, z);
      scene.add(foot);
    }
  }

  // Worn edge strips, bolts and inset seams.
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0x555c55, roughness: .5, metalness: .9 });
  for (const z of [-1.91, 1.81]) {
    const edge = new THREE.Mesh(new THREE.BoxGeometry(7.5, .055, .07), edgeMat);
    edge.position.set(0, .88, z - .05);
    scene.add(edge);
  }
  const boltMat = new THREE.MeshStandardMaterial({ color: 0x899087, metalness: .95, roughness: .25 });
  for (const x of [-3.55, -2.35, -1.15, 1.15, 2.35, 3.55]) {
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(.045, .045, .025, 12), boltMat);
    bolt.rotation.x = Math.PI / 2;
    bolt.position.set(x, .995, 1.71);
    scene.add(bolt);
  }
}

function createTableDecals() {
  const rust = new THREE.MeshStandardMaterial({ color: 0x7d422d, roughness: .96, metalness: .12, transparent: true, opacity: .48 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x141917, roughness: .9, metalness: .28, transparent: true, opacity: .62 });
  const brass = new THREE.MeshStandardMaterial({ color: 0x9b7848, metalness: .75, roughness: .4 });
  // Wear rings, scratches and service markings make the tabletop feel used.
  for (const [x, z, r] of [[-2.7, -.35, .28], [2.4, .58, .2], [-1.5, 1.35, .16]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, .018, 6, 28), rust);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, .994, z);
    scene.add(ring);
  }
  for (let i = 0; i < 34; i += 1) {
    const length = .08 + Math.random() * .28;
    const scratch = new THREE.Mesh(new THREE.BoxGeometry(length, .006, .012), i % 3 === 0 ? rust : dark);
    scratch.position.set((Math.random() - .5) * 6.8, .994, (Math.random() - .5) * 3.25);
    scratch.rotation.y = Math.random() * .9 - .45;
    scene.add(scratch);
  }
  // Small brass insets and an old maintenance plate sit on the table itself.
  for (const x of [-3.35, 3.35]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(.16, .025, .72), brass);
    plate.position.set(x, .999, -.04);
    scene.add(plate);
  }
  const plate = new THREE.Mesh(new THREE.BoxGeometry(.82, .025, .28), dark);
  plate.position.set(0, 1.0, 1.48);
  scene.add(plate);
  const plateLine = new THREE.Mesh(new THREE.BoxGeometry(.48, .012, .018), brass);
  plateLine.position.set(0, 1.017, 1.48);
  scene.add(plateLine);
}

function createLamp() {
  // The lamp itself is outside the camera crop; its warm spot remains on the tabletop.
  lampGroup = new THREE.Group();
  lampGroup.visible = false;
  scene.add(lampGroup);
  const spot = new THREE.SpotLight(0xffdfb0, 190, 12, Math.PI / 3.2, .62, 1.1);
  spot.position.set(0, 7.4, -.1);
  spot.target.position.set(0, .82, -.1);
  spot.castShadow = true;
  spot.shadow.mapSize.set(1536, 1536);
  spot.shadow.bias = -0.00012;
  scene.add(spot, spot.target);
  const bulbGlow = new THREE.PointLight(0xffd39b, 16, 7, 1.8);
  bulbGlow.position.copy(spot.position);
  scene.add(bulbGlow);
  scene.userData.keyLight = spot;
  scene.userData.bulbGlow = bulbGlow;
}

function createChargeTray() {
  // Dedicated loading strip near the far edge of the tabletop. The revealed
  // charge row sits clear of the decorative prop and remains readable overhead.
  const trayMat = new THREE.MeshStandardMaterial({ color: 0x151b19, metalness: .78, roughness: .5 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x8c704a, metalness: .82, roughness: .35 });
  const tray = new THREE.Mesh(new THREE.BoxGeometry(3.35, .035, .42), trayMat);
  tray.position.set(0, .995, -1.56);
  tray.receiveShadow = true;
  scene.add(tray);
  for (const z of [-1.77, -1.35]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(3.35, .025, .025), railMat);
    rail.position.set(0, 1.018, z);
    scene.add(rail);
  }
  for (const x of [-1.65, 1.65]) {
    const stop = new THREE.Mesh(new THREE.BoxGeometry(.025, .025, .42), railMat);
    stop.position.set(x, 1.018, -1.56);
    scene.add(stop);
  }
}

function createDealer() {
  dealerGroup = new THREE.Group();
  dealerGroup.position.set(0, .98, -2.5);
  scene.add(dealerGroup);
  const coatMat = new THREE.MeshStandardMaterial({ color: 0x090d0e, roughness: .96, metalness: .05 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0x111718, roughness: .9, metalness: .12 });
  const maskMat = new THREE.MeshStandardMaterial({ color: 0x222b29, roughness: .45, metalness: .7, emissive: 0x101c19 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(.56, .92, 5, 10), coatMat);
  torso.scale.set(1.4, 1, .72);
  torso.position.y = .3;
  torso.castShadow = true;
  dealerGroup.add(torso);
  const shoulder = new THREE.Mesh(new THREE.SphereGeometry(.76, 16, 12), coatMat);
  shoulder.scale.set(1.45, .52, .66);
  shoulder.position.set(0, .79, .02);
  shoulder.castShadow = true;
  dealerGroup.add(shoulder);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(.19, .23, .42, 12), headMat);
  neck.position.y = 1.1;
  dealerGroup.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(.48, 20, 16), headMat);
  head.scale.set(.91, 1.15, .84);
  head.position.y = 1.55;
  head.castShadow = true;
  dealerGroup.add(head);
  const mask = new THREE.Mesh(new THREE.SphereGeometry(.39, 20, 16), maskMat);
  mask.scale.set(.95, .74, .36);
  mask.position.set(0, 1.52, .36);
  dealerGroup.add(mask);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0xff6656, emissive: 0xff382d, emissiveIntensity: 3.2, roughness: .25 });
  for (const x of [-.145, .145]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(.055, 12, 12), eyeMat);
    eye.position.set(x, 1.61, .685);
    dealerGroup.add(eye);
    const glow = new THREE.PointLight(0xf13e36, 1.2, 1.4, 2);
    glow.position.copy(eye.position);
    dealerGroup.add(glow);
  }
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(.34, .27, .16, 12), new THREE.MeshStandardMaterial({ color: 0x1b2320, metalness: .5, roughness: .7 }));
  collar.position.y = 1.18;
  dealerGroup.add(collar);
  const forearmMat = coatMat;
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(.17, .7, 4, 8), forearmMat);
    arm.rotation.z = side * -.62;
    arm.position.set(side * .79, .1, .23);
    arm.castShadow = true;
    dealerGroup.add(arm);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(.18, 12, 10), headMat);
    hand.position.set(side * 1.1, -.23, .49);
    dealerGroup.add(hand);
  }
  const chairBack = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.8, .18), new THREE.MeshStandardMaterial({ color: 0x111615, roughness: .95 }));
  chairBack.position.set(0, .65, -.55);
  chairBack.castShadow = true;
  dealerGroup.add(chairBack);
}

function createDealerMarker() {
  // The Dealer is represented by a small tabletop token so the overhead-only framing stays intact.
  dealerMarker = new THREE.Group();
  dealerMarker.position.set(0, 1.005, -1.02);
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(.34, .38, .08, 32),
    new THREE.MeshStandardMaterial({ color: 0x171d1b, metalness: .82, roughness: .38 })
  );
  base.position.y = .035; base.castShadow = true; base.receiveShadow = true;
  dealerMarker.add(base);
  const face = new THREE.Mesh(
    new THREE.CircleGeometry(.255, 32),
    new THREE.MeshStandardMaterial({ color: 0x303a36, metalness: .55, roughness: .55, emissive: 0x101815 })
  );
  face.rotation.x = -Math.PI / 2; face.position.y = .081;
  dealerMarker.add(face);
  const eyeMaterial = new THREE.MeshStandardMaterial({ color: 0xff6457, emissive: 0xd52f26, emissiveIntensity: 2.4, roughness: .25 });
  for (const x of [-.105, .105]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(.052, 14, 12), eyeMaterial);
    eye.position.set(x, .105, -.018);
    dealerMarker.add(eye);
  }
  const brow = new THREE.Mesh(new THREE.BoxGeometry(.32, .025, .04), new THREE.MeshStandardMaterial({ color: 0x090d0c, metalness: .45, roughness: .75 }));
  brow.position.set(0, .115, -.13);
  dealerMarker.add(brow);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(.35, .018, 8, 36), new THREE.MeshStandardMaterial({ color: 0x9a7043, metalness: .8, roughness: .32 }));
  rim.rotation.x = Math.PI / 2; rim.position.y = .08;
  dealerMarker.add(rim);
  scene.add(dealerMarker);
}

function createEmitter() {
  // Decorative, non-functional tabletop prop with a classic long-gun silhouette.
  // It intentionally has no moving or working mechanical details.
  emitterPivot = new THREE.Group();
  emitterPivot.position.set(0, 1.02, -.02);
  emitterPivot.rotation.y = emitterBaseY;
  emitterPivot.rotation.z = 0;
  scene.add(emitterPivot);
  emitterGroup = new THREE.Group();
  emitterPivot.add(emitterGroup);

  const steel = new THREE.MeshStandardMaterial({ color: 0x4c514d, metalness: .82, roughness: .42 });
  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x222725, metalness: .74, roughness: .5 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x633d27, roughness: .72, metalness: .08 });
  const wornWood = new THREE.MeshStandardMaterial({ color: 0x80563a, roughness: .68, metalness: .05 });
  const parts = [];
  const add = (geometry, material, position, rotation = null, scale = null) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    if (rotation) mesh.rotation.set(...rotation);
    if (scale) mesh.scale.set(...scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    emitterGroup.add(mesh);
    parts.push(mesh);
    return mesh;
  };

  // Solid decorative body, paired barrel tubes and wooden furniture shapes.
  add(new THREE.BoxGeometry(.4, .18, .92), darkSteel, [0, .08, -.04]);
  for (const x of [-.105, .105]) {
    add(new THREE.CylinderGeometry(.065, .075, 1.5, 16), steel, [x, .11, -.83], [Math.PI / 2, 0, 0]);
    add(new THREE.CylinderGeometry(.078, .078, .025, 16), darkSteel, [x, .11, -1.59], [Math.PI / 2, 0, 0]);
    add(new THREE.TorusGeometry(.074, .012, 8, 20), steel, [x, .11, -1.56], [Math.PI / 2, 0, 0]);
  }
  add(new THREE.BoxGeometry(.48, .22, .55), wornWood, [0, .035, .48]);
  add(new THREE.BoxGeometry(.38, .2, .78), wood, [0, .02, 1.0], [0, 0, 0], [.9, 1, 1]);
  add(new THREE.BoxGeometry(.28, .12, .42), wood, [0, .02, .26], [0, .16, 0]);
  add(new THREE.BoxGeometry(.54, .12, .5), wornWood, [0, .02, -.38]);
  // Simple brass-colored decorative bands make the silhouette readable at a distance.
  const brass = new THREE.MeshStandardMaterial({ color: 0x9a7946, metalness: .68, roughness: .42 });
  for (const z of [-1.12, -.48]) {
    add(new THREE.BoxGeometry(.28, .035, .055), brass, [0, .205, z]);
  }
  const butt = new THREE.Mesh(new THREE.BoxGeometry(.43, .23, .13), darkSteel);
  butt.position.set(0, .02, 1.42);
  butt.castShadow = true;
  emitterGroup.add(butt);

  emitterGroup.userData.clickableEmitter = true;
  emitterGroup.traverse(obj => { if (obj.isMesh) obj.userData.clickableEmitter = true; });
}

function createToolMesh(type, x, z) {
  const group = new THREE.Group();
  group.position.set(x, 1.015, z);
  group.userData.toolType = type;
  group.userData.baseY = group.position.y;
  group.scale.setScalar(1.2);
  const metal = new THREE.MeshStandardMaterial({ color: 0xb0b4ad, metalness: .82, roughness: .34 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x343b38, metalness: .78, roughness: .46 });
  const paper = new THREE.MeshStandardMaterial({ color: 0xe5ddc8, roughness: .86 });
  const red = new THREE.MeshStandardMaterial({ color: 0x9f3028, roughness: .62 });
  const amber = new THREE.MeshStandardMaterial({ color: 0x9d6022, roughness: .28, metalness: .12 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x8ed9e4, roughness: .12, metalness: .1, transparent: true, opacity: .58, transmission: .35 });
  const add = (geometry, material, position, rotation = null, scale = null) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    if (rotation) mesh.rotation.set(...rotation);
    if (scale) mesh.scale.set(...scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  if (type === 'lens') {
    // Hand magnifier: broad glass ring and a long dark handle.
    add(new THREE.TorusGeometry(.22, .045, 12, 28), metal, [.05, .06, -.02], [Math.PI / 2, 0, 0]);
    add(new THREE.CircleGeometry(.185, 28), glass, [.05, .065, -.02], [Math.PI / 2, 0, 0]);
    add(new THREE.CylinderGeometry(.045, .052, .5, 12), darkMetal, [-.23, .055, .0], [0, 0, Math.PI / 2]);
    add(new THREE.CylinderGeometry(.058, .058, .09, 12), metal, [-.47, .055, .0], [0, 0, Math.PI / 2]);
    add(new THREE.SphereGeometry(.027, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), [.10, .09, -.12]);
  } else if (type === 'med') {
    // Original cigarette packet with two visible cigarettes.
    add(new THREE.BoxGeometry(.43, .13, .31), paper, [0, .05, 0]);
    add(new THREE.BoxGeometry(.435, .035, .315), red, [0, .133, 0]);
    add(new THREE.BoxGeometry(.34, .018, .22), paper, [0, .157, 0]);
    add(new THREE.BoxGeometry(.10, .012, .22), red, [-.1, .17, 0]);
    for (const z of [-.08, .02, .12]) {
      add(new THREE.CylinderGeometry(.025, .025, .42, 10), paper, [.24, .07, z], [0, 0, Math.PI / 2]);
      add(new THREE.CylinderGeometry(.026, .026, .06, 10), red, [.43, .07, z], [0, 0, Math.PI / 2]);
    }
  } else if (type === 'eject') {
    // Brown-green glass beer bottle with neck, shoulder, label and metal cap.
    const bottleGlass = new THREE.MeshStandardMaterial({ color: 0x31543a, metalness: .12, roughness: .2 });
    add(new THREE.CylinderGeometry(.14, .16, .43, 18), bottleGlass, [0, .24, 0], [Math.PI / 2, 0, 0]);
    add(new THREE.SphereGeometry(.15, 18, 12), bottleGlass, [0, .43, 0], [Math.PI / 2, 0, 0], [1, .5, 1]);
    add(new THREE.CylinderGeometry(.065, .09, .2, 16), bottleGlass, [0, .55, 0], [Math.PI / 2, 0, 0]);
    add(new THREE.CylinderGeometry(.071, .071, .035, 16), metal, [0, .67, 0], [Math.PI / 2, 0, 0]);
    add(new THREE.CylinderGeometry(.145, .145, .13, 18), paper, [0, .23, .0], [Math.PI / 2, 0, 0]);
    add(new THREE.BoxGeometry(.035, .08, .01), red, [0, .23, .151]);
    add(new THREE.CylinderGeometry(.05, .05, .055, 12), amber, [0, .36, 0], [Math.PI / 2, 0, 0]);
  } else if (type === 'boost') {
    // Compact hacksaw: arched bow, broad blade and contrasting grip.
    add(new THREE.BoxGeometry(.83, .045, .075), metal, [0, .07, 0]);
    add(new THREE.TorusGeometry(.29, .045, 9, 24, Math.PI), darkMetal, [0, .08, 0], [Math.PI / 2, 0, Math.PI]);
    add(new THREE.BoxGeometry(.19, .13, .12), red, [-.39, .07, 0]);
    for (let i = 0; i < 13; i += 1) {
      const tooth = add(new THREE.ConeGeometry(.025, .055, 3), metal, [-.35 + i * .058, .025, .05], [0, 0, Math.PI]);
      tooth.rotation.z = Math.PI;
    }
    add(new THREE.BoxGeometry(.11, .13, .13), darkMetal, [.39, .07, 0]);
  } else if (type === 'lock') {
    // Pair of linked steel cuffs, clearly recognizable from the top view.
    add(new THREE.TorusGeometry(.17, .032, 10, 24), metal, [-.18, .075, 0], [Math.PI / 2, 0, 0]);
    add(new THREE.TorusGeometry(.17, .032, 10, 24), metal, [.18, .075, 0], [Math.PI / 2, 0, 0]);
    add(new THREE.BoxGeometry(.23, .045, .12), darkMetal, [0, .07, 0]);
    add(new THREE.BoxGeometry(.10, .07, .08), metal, [-.18, .11, -.16]);
    add(new THREE.BoxGeometry(.10, .07, .08), metal, [.18, .11, -.16]);
    add(new THREE.BoxGeometry(.28, .025, .045), metal, [0, .06, -.22]);
  } else if (type === 'shield') {
    const gold = new THREE.MeshStandardMaterial({ color: 0xc49b50, metalness: .72, roughness: .32, emissive: 0x51320e, emissiveIntensity: .28 });
    const shape = new THREE.Shape();
    shape.moveTo(-.22, .18); shape.lineTo(.22, .18); shape.lineTo(.19, -.08); shape.lineTo(0, -.28); shape.lineTo(-.19, -.08); shape.closePath();
    const emblem = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: .055, bevelEnabled: true, bevelSegments: 2, steps: 1, bevelSize: .025, bevelThickness: .025 }), gold);
    emblem.rotation.x = -Math.PI / 2; emblem.position.set(0, .07, 0); group.add(emblem);
    add(new THREE.SphereGeometry(.075, 12, 10), metal, [0, .13, -.03]);
  }

  const shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(.36, 24), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: .22, depthWrite: false }));
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = -.018;
  group.add(shadowDisc);
  scene.add(group);
  itemMeshes.push(group);
  tableObjects.push(group);
  return group;
}

function removeToolMeshes() {
  for (const mesh of itemMeshes) {
    scene.remove(mesh);
    mesh.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
        materials.forEach(material => material.dispose());
      }
    });
  }
  itemMeshes = [];
  tableObjects = [];
}

function showToolsOnTable() {
  removeToolMeshes();
  const positions = [
    [-3.05, -1.12], [-3.05, -.34], [-3.05, .46], [-3.05, 1.18],
    [3.05, -1.12], [3.05, -.34], [3.05, .46], [3.05, 1.18]
  ];
  playerTools.forEach((type, index) => {
    const [x, z] = positions[index] || [((index % 2) ? 2.8 : -2.8), .7];
    createToolMesh(type, x, z);
  });
}

function buildChargeRow() {
  chargeRow.innerHTML = '<span class="charge-caption">РАСКЛАД</span>';
  for (const isHot of charges) {
    const chip = document.createElement('span');
    chip.className = `charge-chip ${isHot ? 'hot' : 'cold'}`;
    chargeRow.append(chip);
  }
  chargeRow.classList.add('visible');
  createChargeTokens();
}

function clearChargeTokens() {
  for (const mesh of chargeMeshes) {
    scene.remove(mesh);
    mesh.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
        materials.forEach(material => material.dispose());
      }
    });
  }
  chargeMeshes = [];
}

function createChargeTokens() {
  clearChargeTokens();
  const spacing = .34;
  charges.forEach((isHot, index) => {
    const token = new THREE.Group();
    token.position.set((index - (charges.length - 1) / 2) * spacing, 1.015, -1.58);
    const color = isHot ? 0xf0524f : 0x62cce3;
    const material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.25, metalness: .48, roughness: .26 });
    const darkMaterial = new THREE.MeshStandardMaterial({ color: 0x26302e, metalness: .85, roughness: .35 });
    const core = new THREE.Mesh(new THREE.CylinderGeometry(.062, .062, .23, 12), material);
    core.rotation.z = Math.PI / 2;
    token.add(core);
    for (const side of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(.062, 10, 10), darkMaterial);
      cap.position.x = side * .115;
      token.add(cap);
    }
    const band = new THREE.Mesh(new THREE.TorusGeometry(.065, .012, 6, 14), darkMaterial);
    band.rotation.y = Math.PI / 2;
    token.add(band);
    token.userData.floatOffset = index * .7;
    token.castShadow = true;
    scene.add(token);
    chargeMeshes.push(token);
  });
}

function hideChargeRow() {
  chargeRow.classList.remove('visible');
  const now = performance.now();
  for (const mesh of chargeMeshes) {
    mesh.userData.flyStart = now;
    mesh.userData.flyFrom = mesh.position.clone();
    mesh.userData.flyTo = new THREE.Vector3(0, 1.25, -.25);
  }
  window.setTimeout(() => { chargeRow.innerHTML = ''; }, 350);
}

function spawnEjectedCore() {
  const material = new THREE.MeshStandardMaterial({ color: 0x70d9e8, emissive: 0x2da8bb, emissiveIntensity: 1.8, metalness: .35, roughness: .2 });
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(.075, 1), material);
  core.position.set(.2, 1.26, .12);
  core.castShadow = true;
  core.userData.spawnTime = performance.now();
  core.userData.velocity = new THREE.Vector3((Math.random() - .5) * .9, 1.45 + Math.random() * .35, .9 + Math.random() * .45);
  scene.add(core);
  ejectedCores.push(core);
}

function getContract(type = selectedContract) {
  return CONTRACTS[type] || CONTRACTS.standard;
}

function renderContractInfo() {
  if (!contractTypeSelect) return;
  const contract = getContract(contractTypeSelect.value);
  if (contractInfoEl) {
    const objective = contractGoalSelect?.value === 'tools'
      ? 'Доп. цель: использовать не меньше трёх предметов.'
      : contractGoalSelect?.value === 'perfect'
        ? 'Доп. цель: завершить последнюю стадию без потери энергии.'
        : 'Основная цель: пройти все стадии.';
    contractInfoEl.textContent = `${contract.name}: ${contract.stages} стад. · ${contract.description} ${objective} Награда — печати прогресса, без ставок.`;
  }
  renderAchievements();
}

function persistAchievements() {
  try { localStorage.setItem('lastChargeAchievements', JSON.stringify(achievementData)); } catch (_) { /* Storage is optional. */ }
}

function renderAchievements() {
  if (!achievementStripEl) return;
  achievementStripEl.innerHTML = '';
  for (const [key, title] of Object.entries(ACHIEVEMENTS)) {
    const chip = document.createElement('span');
    const unlocked = achievementData.unlocked.includes(key);
    chip.className = `achievement-chip${unlocked ? '' : ' locked'}`;
    chip.textContent = `${unlocked ? '✓' : '·'} ${title}`;
    achievementStripEl.append(chip);
  }
  const stamps = document.createElement('span');
  stamps.className = 'achievement-chip';
  stamps.textContent = `ПЕЧАТИ: ${achievementData.stamps || 0}`;
  achievementStripEl.append(stamps);
}

function unlockAchievement(key) {
  if (!ACHIEVEMENTS[key] || achievementData.unlocked.includes(key)) return;
  achievementData.unlocked.push(key);
  persistAchievements();
  renderAchievements();
  if (achievementToastEl) {
    achievementToastEl.textContent = `ДОСТИЖЕНИЕ ОТКРЫТО · ${ACHIEVEMENTS[key]}`;
    achievementToastEl.classList.add('visible');
    window.setTimeout(() => achievementToastEl.classList.remove('visible'), 2600);
  }
}

function awardContractCompletion() {
  if (!achievementData.unlocked.includes('first')) unlockAchievement('first');
  achievementData.stamps = (achievementData.stamps || 0) + 1;
  persistAchievements();
  if (toolsUsedThisRun >= 3) unlockAchievement('tools');
  if (selectedContract === 'endurance') unlockAchievement('endurance');
  if (selectedGoal === 'perfect' && playerHp >= playerMaxHp) unlockAchievement('perfect');
  renderAchievements();
}

function triggerRandomEvent(eventType) {
  currentRandomEvent = eventType || null;
  if (!eventType || !eventOverlayEl || !eventTitleEl) return;
  const labels = {
    blackout: 'КРАТКОЕ ОТКЛЮЧЕНИЕ СВЕТА',
    static: 'РАДИОПОМЕХИ В СИСТЕМЕ',
    supply: 'АВАРИЙНАЯ ПОСТАВКА'
  };
  eventTitleEl.textContent = labels[eventType] || 'СЛУЧАЙНОЕ СОБЫТИЕ';
  eventOverlayEl.classList.add('visible');
  if (eventType === 'blackout') {
    showFlash();
    blackoutUntil = performance.now() + 720;
    hitShakeUntil = performance.now() + 260;
    hitShakePower = .018;
  } else if (eventType === 'static') {
    flashEl.style.background = '#97dce6';
    showFlash();
    window.setTimeout(() => { flashEl.style.background = ''; }, 500);
  }
  window.setTimeout(() => eventOverlayEl.classList.remove('visible'), 1700);
  addLog(labels[eventType] || 'Случайное событие.');
}

function registerToolUse() {
  toolsUsedThisRun += 1;
  if (toolsUsedThisRun >= 3) unlockAchievement('tools');
}

function showChatToast(name, message) {
  if (!chatToastEl) return;
  chatToastEl.textContent = `${name}: ${message}`;
  chatToastEl.classList.add('visible');
  clearTimeout(chatToastTimer);
  chatToastTimer = setTimeout(() => chatToastEl.classList.remove('visible'), 2600);
}

function createMagazine() {
  const count = 2 + Math.floor(Math.random() * 7);
  const hotCount = 1 + Math.floor(Math.random() * (count - 1));
  charges = [...Array(hotCount).fill(true), ...Array(count - hotCount).fill(false)];
  chargeIndex = 0;
  currentKnown = null;
  buildChargeRow();
  const toolsCount = Math.min(8, 2 + Math.floor(Math.random() * 3));
  const available = ['lens', 'med', 'eject', 'boost', 'lock'];
  playerTools = Array.from({ length: toolsCount }, () => pick(available));
  dealerTools = Array.from({ length: 2 + Math.floor(Math.random() * 3) }, () => pick(available));
  if (Math.random() < .12) playerTools.push('shield');
  if (Math.random() < .08) dealerTools.push('shield');
  currentRandomEvent = Math.random() < .28 ? pick(['blackout', 'static', 'supply']) : null;
  if (currentRandomEvent === 'supply' && playerTools.length < 8) playerTools.push('lens');
  triggerRandomEvent(currentRandomEvent);
  showToolsOnTable();
  addLog(`Новая ячейка: ${count} заряд(ов). Расклад показан на 3 секунды.`);
  setPhase('ЗАПОМНИ РАСКЛАД', `${count} заряд(ов) · через 3 секунды порядок будет скрыт.`);
  return sleep(3000).then(() => {
    // Shuffle only after the reveal. Counts stay the same.
    for (let i = charges.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [charges[i], charges[j]] = [charges[j], charges[i]];
    }
    hideChargeRow();
    addLog('Заряды перемешаны. Очередь активна.');
  });
}

function renderTurnStart() {
  if (gameOver) return;
  if (turn === 'player' && playerSkip) {
    playerSkip = false;
    addLog('Блокиратор сработал: твой следующий ход пропущен.');
    turn = 'dealer';
    clearActionButtons();
    dealerTurn();
    return;
  }
  if (turn === 'player') {
    busy = false;
    setControlsForTurn();
  } else {
    clearActionButtons();
    dealerTurn();
  }
}

async function startGame(name = participantName) {
  if (started) return;
  participantName = name || 'Оператор';
  const contract = getContract(selectedContract);
  contractStages = contract.stages;
  contractHp = contract.hp.slice();
  selectedGoal = contractGoalSelect?.value || 'survive';
  toolsUsedThisRun = 0;
  playerShield = false;
  dealerShield = false;
  onlineMode = false;
  onlineRoster = [];
  currentTurnSeat = -1;
  clearOnlineSeatMarkers();
  if (dealerGroup) dealerGroup.visible = false;
  if (dealerMarker) dealerMarker.visible = true;
  started = true;
  gameOver = false;
  round = 1;
  playerMaxHp = contractHp[0];
  dealerMaxHp = contractHp[0];
  playerHp = playerMaxHp;
  dealerHp = dealerMaxHp;
  turn = 'player';
  playerBoost = false;
  dealerBoost = false;
  dealerSkip = false;
  playerSkip = false;
  updateHud();
  startModal.classList.add('hidden');
  addLog(`${participantName} подписал контракт «${contract.name}». Дилер ждёт первого решения.`);
  await createMagazine();
  renderTurnStart();
}

async function startNextRound() {
  if (round >= contractStages) {
    finishGame(playerHp > 0, playerHp > 0 ? `Ты прошёл все ${contractStages} стадий контракта. Дилер отключён.` : 'Дилер оказался терпеливее. Сеанс завершён.');
    return;
  }
  round += 1;
  playerMaxHp = contractHp[Math.min(round - 1, contractHp.length - 1)];
  dealerMaxHp = playerMaxHp;
  playerHp = playerMaxHp;
  dealerHp = dealerMaxHp;
  playerBoost = false;
  dealerBoost = false;
  dealerSkip = false;
  playerSkip = false;
  playerShield = false;
  dealerShield = false;
  turn = 'player';
  updateHud();
  addLog(`Стадия ${round}: лимит энергии повышен до ${playerMaxHp}.`);
  setPhase(`СТАДИЯ ${round}`, 'Новый этап контракта. Дилер снова ждёт.');
  await sleep(1300);
  await createMagazine();
  renderTurnStart();
}

function finishGame(won, message) {
  gameOver = true;
  if (won) awardContractCompletion();
  busy = false;
  hideChargeRow();
  endModal.classList.remove('hidden');
  document.querySelector('#endEyebrow').textContent = won ? 'СЕАНС ЗАВЕРШЁН · ДОСТУП РАЗРЕШЁН' : 'СЕАНС ЗАВЕРШЁН · ДОСТУП ЗАКРЫТ';
  document.querySelector('#endTitle').textContent = won ? 'КОНТРАКТ ВЫПОЛНЕН' : 'ДИЛЕР ПОБЕДИЛ';
  document.querySelector('#endText').textContent = message;
  setPhase(won ? 'ДИЛЕР ОТКЛЮЧЁН' : 'СЕАНС ПРЕРВАН', 'Можно начать новый контракт.');
  addLog(won ? `Оператор прошёл контракт. Печати: ${achievementData.stamps || 0}.` : 'Энергия оператора исчерпана.');
  clearActionButtons();
}

function getCurrentCharge() {
  return chargeIndex < charges.length ? charges[chargeIndex] : null;
}

function remainingCounts() {
  const remaining = charges.slice(chargeIndex);
  const hot = remaining.filter(Boolean).length;
  return { hot, cold: remaining.length - hot, total: remaining.length };
}

function consumeCharge() {
  chargeIndex += 1;
  currentKnown = null;
  if (chargeIndex >= charges.length) {
    addLog('Ячейка пуста. Готовится новый расклад.');
    return true;
  }
  return false;
}

async function playerFire(target) {
  if (busy || gameOver || turn !== 'player' || !started) return;
  if (onlineMode) {
    busy = true;
    clearActionButtons();
    await animateEmitter(target === 'self' ? 'self' : Number(target));
    const result = await requestSocket('game:action', {
      type: 'fire',
      target: target === 'self' ? 'self' : 'player',
      targetSeat: target === 'self' ? onlineSeat : Number(target)
    });
    await emitterRecenter();
    if (!result.ok) {
      busy = false;
      addLog(result.error || 'Не удалось отправить ход.');
      setPhase('ОШИБКА ХОДА', result.error || 'Попробуй ещё раз.');
      if (turn === 'player') setControlsForTurn();
    }
    return;
  }

  busy = true;
  clearActionButtons();
  const isHot = getCurrentCharge();
  if (isHot === null) {
    await reloadMagazine('player');
    return;
  }
  await animateEmitter(target);
  await sleep(250);
  if (isHot) {
    playPulse(true);
    showFlash();
    const damage = playerBoost ? 2 : 1;
    playerBoost = false;
    hitShakeUntil = performance.now() + 280; hitShakePower = .025;
    if (target === 'dealer') {
      if (dealerShield) { dealerShield = false; addLog('Изолятор Дилера поглотил красный импульс.'); }
      else { dealerHp = Math.max(0, dealerHp - damage); addLog(`Красный заряд: Дилер теряет ${damage} энергии.`); }
      dealerMood = 1;
    } else {
      if (playerShield) { playerShield = false; addLog('Твой изолятор поглотил красный импульс.'); }
      else { playerHp = Math.max(0, playerHp - damage); addLog(`Красный заряд: ты теряешь ${damage} энергии.`); }
    }
  } else {
    playPulse(false);
    addLog('Голубой заряд: безопасный импульс.');
  }
  updateHud();
  const emptied = consumeCharge();
  await emitterRecenter();

  if (dealerHp <= 0) {
    addLog('Энергия Дилера исчерпана.');
    await sleep(1000);
    await startNextRound();
    return;
  }
  if (playerHp <= 0) {
    finishGame(false, 'Твоя энергия исчерпана до завершения трёх стадий.');
    return;
  }

  if (target === 'self' && !isHot) {
    turn = 'player';
    busy = false;
    if (emptied) await reloadMagazine('player');
    else renderTurnStart();
  } else {
    turn = 'dealer';
    busy = false;
    if (emptied) await reloadMagazine('dealer');
    else renderTurnStart();
  }
}

async function reloadMagazine(nextTurn) {
  busy = true;
  turn = nextTurn;
  setPhase('ПЕРЕЗАРЯДКА ЯЧЕЙКИ', 'Новый набор импульсов формируется...');
  await sleep(950);
  await createMagazine();
  turn = nextTurn;
  renderTurnStart();
}

async function animateEmitter(target) {
  if (onlineMode && Number.isInteger(target)) {
    const living = onlineRoster.filter(player => !player.eliminated && player.hp > 0).sort((a, b) => a.seat - b.seat);
    const index = Math.max(0, living.findIndex(player => player.seat === target));
    const offset = clamp((index - (living.length - 1) / 2) * .028, -.12, .12);
    emitterTargetY = emitterBaseY + offset;
    emitterTargetX = 0;
  } else {
    emitterTargetY = emitterBaseY + (target === 'dealer' ? -.11 : .11);
    emitterTargetX = 0;
  }
  await sleep(570);
}

async function emitterRecenter() {
  emitterTargetY = emitterBaseY;
  emitterTargetX = 0;
  await sleep(430);
}

async function dealerTurn() {
  if (gameOver || turn !== 'dealer') return;
  busy = true;
  clearActionButtons();
  if (dealerSkip) {
    dealerSkip = false;
    addLog('Дилер пропускает ход из-за наручников.');
    turn = 'player';
    busy = false;
    await sleep(500);
    renderTurnStart();
    return;
  }
  setPhase('ХОД ДИЛЕРА', 'Он считает оставшиеся заряды...');
  await sleep(1200);
  if (charges.length - chargeIndex <= 0) {
    await reloadMagazine('dealer');
    return;
  }

  await dealerUseToolIfUseful();
  if (gameOver || turn !== 'dealer') return;
  const counts = remainingCounts();
  const probability = counts.total ? counts.hot / counts.total : 0;
  const isHot = getCurrentCharge();
  const target = probability > .5 ? 'player' : 'self';
  // The Dealer uses the requested >50% decision rule; a revealed current charge
  // can influence tool usage, but not the target threshold.
  addLog(`Дилер оценивает риск: ${Math.round(probability * 100)}% красных.`);
  await sleep(750);
  await animateEmitter(target === 'player' ? 'self' : 'dealer');
  await sleep(250);
  if (isHot) {
    playPulse(true);
    showFlash();
    const damage = dealerBoost ? 2 : 1;
    dealerBoost = false;
    hitShakeUntil = performance.now() + 260; hitShakePower = .022;
    if (target === 'player') {
      if (playerShield) { playerShield = false; addLog('Твой изолятор поглотил импульс Дилера.'); }
      else { playerHp = Math.max(0, playerHp - damage); addLog(`Дилер отправил красный импульс: −${damage} энергии тебе.`); }
    } else {
      if (dealerShield) { dealerShield = false; addLog('Изолятор Дилера поглотил его собственный импульс.'); }
      else { dealerHp = Math.max(0, dealerHp - damage); addLog(`Дилер направил красный импульс на себя: −${damage} энергии.`); }
    }
  } else {
    playPulse(false);
    addLog('Дилер получил голубой заряд: урона нет.');
  }
  updateHud();
  const emptied = consumeCharge();
  await emitterRecenter();
  if (playerHp <= 0) {
    finishGame(false, 'Дилер довёл игру до конца.');
    return;
  }
  if (dealerHp <= 0) {
    await sleep(700);
    await startNextRound();
    return;
  }

  if (target === 'self' && !isHot) {
    turn = 'dealer';
    busy = false;
    if (emptied) await reloadMagazine('dealer');
    else dealerTurn();
  } else {
    turn = 'player';
    busy = false;
    if (emptied) await reloadMagazine('player');
    else renderTurnStart();
  }
}

async function dealerUseToolIfUseful() {
  if (!dealerTools.length || gameOver) return;
  const current = getCurrentCharge();
  const counts = remainingCounts();
  const probability = counts.total ? counts.hot / counts.total : 0;
  let toolIndex = -1;

  if (dealerHp <= 1 && dealerTools.includes('shield') && !dealerShield) toolIndex = dealerTools.indexOf('shield');
  else if (dealerHp < dealerMaxHp && dealerTools.includes('med')) toolIndex = dealerTools.indexOf('med');
  else if (playerHp <= 2 && current && dealerTools.includes('boost') && !dealerBoost) toolIndex = dealerTools.indexOf('boost');
  else if (playerHp <= 2 && dealerTools.includes('lock') && !playerSkip) toolIndex = dealerTools.indexOf('lock');
  else if (current && probability > .5 && dealerHp <= 2 && dealerTools.includes('eject')) toolIndex = dealerTools.indexOf('eject');
  else if (currentKnown === null && dealerTools.includes('lens') && Math.random() < .4) toolIndex = dealerTools.indexOf('lens');

  if (toolIndex < 0) return;
  const [tool] = dealerTools.splice(toolIndex, 1);
  await sleep(1200);
  if (tool === 'shield') {
    dealerShield = true;
    addLog('Дилер активировал редкий изолятор.');
  } else if (tool === 'med') {
    dealerHp = Math.min(dealerMaxHp, dealerHp + 1);
    updateHud();
    addLog('Дилер достал сигареты и восстановил 1 энергию.');
  } else if (tool === 'boost') {
    dealerBoost = true;
    addLog('Дилер использовал ножовку. Следующий красный импульс опаснее.');
  } else if (tool === 'lock') {
    playerSkip = true;
    addLog('Дилер надел наручники: твой следующий ход пропускается.');
  } else if (tool === 'eject') {
    const discarded = consumeCharge();
    spawnEjectedCore();
    addLog('Дилер использовал пиво и выбросил один заряд.');
    if (discarded) {
      await sleep(500);
      await createMagazine();
      turn = 'dealer';
    }
  } else if (tool === 'lens') {
    currentKnown = current;
    addLog(`Дилер посмотрел в лупу: ${current ? 'красный' : 'голубой'} заряд.`);
  }
  await sleep(1200);
}

function usePlayerTool(type) {
  if (busy || turn !== 'player' || gameOver) return;
  if (onlineMode) {
    busy = true;
    clearActionButtons();
    requestSocket('game:action', { type: 'tool', tool: type }).then(result => {
      if (!result.ok) {
        busy = false;
        addLog(result.error || 'Не удалось использовать предмет.');
        if (turn === 'player') setControlsForTurn();
      } else { registerToolUse(); }
    });
    return;
  }

  const index = playerTools.indexOf(type);
  if (index < 0) return;
  registerToolUse();
  playerTools.splice(index, 1);
  showToolsOnTable();
  const current = getCurrentCharge();
  if (type === 'shield') {
    playerShield = true;
    addLog('Редкий изолятор активирован: следующий импульс урона будет поглощён.');
    setPhase('ИЗОЛЯТОР АКТИВЕН', 'Следующий урон не снимет энергию.');
    playToolSound();
  } else if (type === 'lens') {
    if (current === null) {
      addLog('Лупа: очередь зарядов пуста.');
      setPhase('ЛУПА', 'В очереди нет зарядов.');
    } else {
      currentKnown = current;
      addLog(`Лупа показывает: ${current ? 'КРАСНЫЙ' : 'ГОЛУБОЙ'} заряд.`);
      setPhase(current ? 'КРАСНЫЙ ЗАРЯД' : 'ГОЛУБОЙ ЗАРЯД', 'Тип текущего заряда раскрыт.');
    }
    playToolSound();
  } else if (type === 'med') {
    const before = playerHp;
    playerHp = Math.min(playerMaxHp, playerHp + 1);
    updateHud();
    addLog(before === playerHp ? 'Сигареты не нужны: энергия уже на максимуме.' : 'Сигареты восстановили 1 энергию.');
    setPhase('ЭНЕРГИЯ ВОССТАНОВЛЕНА', `${playerHp} / ${playerMaxHp}`);
    playToolSound();
  } else if (type === 'eject') {
    if (current === null) {
      addLog('Пиво: очередь зарядов пуста.');
    } else {
      const discarded = current;
      consumeCharge();
      addLog(`Пиво выбросило ${discarded ? 'красный' : 'голубой'} заряд из очереди.`);
      spawnEjectedCore();
      playEjectSound();
      if (chargeIndex >= charges.length) {
        reloadMagazine('player');
        return;
      }
    }
    setPhase('ЗАРЯД СБРОШЕН', 'Следующий заряд уже в очереди.');
  } else if (type === 'boost') {
    playerBoost = true;
    addLog('Ножовка активирована: следующий красный заряд нанесёт двойной урон.');
    setPhase('НОЖОВКА ГОТОВА', 'Эффект действует до следующего красного импульса.');
    playToolSound();
  } else if (type === 'lock') {
    dealerSkip = true;
    addLog('Наручники активированы: Дилер пропустит следующий ход.');
    setPhase('ДИЛЕР В НАРУЧНИКАХ', 'Его следующий ход будет пропущен.');
    playToolSound();
  }
}

function onPointerMove(event) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects([...itemMeshes, emitterGroup], true);
  let foundTool = null;
  let foundEmitter = false;
  for (const hit of hits) {
    let node = hit.object;
    while (node && node !== scene) {
      if (node.userData.toolType) { foundTool = node; break; }
      if (node.userData.clickableEmitter) { foundEmitter = true; break; }
      node = node.parent;
    }
    if (foundTool || foundEmitter) break;
  }
  if (foundTool) {
    hoverObject = foundTool;
    const info = TOOL_INFO[foundTool.userData.toolType];
    itemHint.innerHTML = `<b>${info.name}</b>${info.description}<br><span style="color:#7d8b82">Нажми, чтобы использовать</span>`;
    itemHint.style.display = 'block';
    itemHint.style.left = `${Math.min(event.clientX + 16, window.innerWidth - 250)}px`;
    itemHint.style.top = `${Math.min(event.clientY + 16, window.innerHeight - 100)}px`;
    canvas.style.cursor = 'pointer';
  } else if (foundEmitter) {
    hoverObject = emitterGroup;
    itemHint.style.display = 'none';
    canvas.style.cursor = 'pointer';
  } else {
    hoverObject = null;
    itemHint.style.display = 'none';
    canvas.style.cursor = 'default';
  }
}

function onPointerDown(event) {
  if (!started || gameOver || busy || turn !== 'player') return;
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects([...itemMeshes, emitterGroup], true);
  for (const hit of hits) {
    let node = hit.object;
    while (node && node !== scene) {
      if (node.userData.toolType) {
        usePlayerTool(node.userData.toolType);
        return;
      }
      if (node.userData.clickableEmitter) {
        showTargetButtons();
        return;
      }
      node = node.parent;
    }
  }
}

function updateCameraFrustum() {
  if (!camera || !camera.isOrthographicCamera) return;
  const aspect = Math.max(.25, window.innerWidth / Math.max(1, window.innerHeight));
  const halfW = Math.max(4.0, 2.12 * aspect);
  const halfH = halfW / aspect;
  camera.left = -halfW; camera.right = halfW; camera.top = halfH; camera.bottom = -halfH;
  camera.position.set(0, 11.5, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, .88, 0);
  camera.updateProjectionMatrix();
}

function onResize() {
  if (!camera || !renderer) return;
  updateCameraFrustum();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
}

function animate() {
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();
  const shakeActive = performance.now() < hitShakeUntil;
  if (camera) {
    const amount = shakeActive ? hitShakePower : 0;
    camera.position.x = Math.sin(t * 48) * amount;
    camera.position.z = Math.cos(t * 41) * amount;
  }
  if (dealerGroup) {
    dealerGroup.position.y = .98 + Math.sin(t * 1.1) * .035;
    dealerGroup.rotation.y = Math.sin(t * .55) * .025 + (dealerMood ? .025 : 0);
    dealerGroup.rotation.z = Math.sin(t * .8) * .009;
  }
  if (dealerMarker?.visible) {
    dealerMarker.rotation.y = Math.sin(t * .7) * .05 + (dealerMood ? .08 : 0);
    dealerMarker.position.y = 1.005 + Math.sin(t * 1.6) * .008;
    dealerMarker.scale.setScalar(1 + dealerMood * .035);
    dealerMood = Math.max(0, dealerMood - .012);
  }
  onlineSeatMarkers.forEach(marker => {
    const pulse = marker.userData.isTurn ? 1 + Math.sin(t * 5.2) * .045 : 1;
    marker.scale.setScalar(pulse);
  });
  if (lampGroup) lampGroup.rotation.z = Math.sin(t * .62) * .012;
  const lights = scene.userData.flickerLights || [];
  const blackout = nowWithin(blackoutUntil);
  if (scene.userData.keyLight) scene.userData.keyLight.intensity = blackout ? 5 : 185 + Math.sin(t * 1.8) * 3 + (Math.random() < .0015 ? -45 : 0);
  if (scene.userData.ambientLight) scene.userData.ambientLight.intensity = blackout ? .24 : 1.45;
  if (scene.userData.fillLight) scene.userData.fillLight.intensity = blackout ? 1.2 : 28;
  lights.forEach((light, index) => { light.intensity = blackout ? .35 : (index === 0 ? 34 : 10) + Math.sin(t * (index ? 2.1 : 1.4)) * 1.6; });
  if (emitterPivot) {
    const currentY = emitterPivot.rotation.y;
    let delta = emitterTargetY - currentY;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    emitterPivot.rotation.y += delta * .11;
    emitterPivot.rotation.x += (emitterTargetX - emitterPivot.rotation.x) * .1;
    emitterPivot.position.y = 1.13 + Math.sin(t * 2.1) * .012;
    emitterPivot.position.x = Math.sin(t * 1.5) * .008;
  }
  itemMeshes.forEach((mesh, i) => {
    mesh.position.y = mesh.userData.baseY + Math.sin(t * 1.7 + i) * .018;
    mesh.rotation.y += .002 * (i % 2 ? 1 : -1);
  });
  const now = performance.now();
  chargeMeshes = chargeMeshes.filter(mesh => {
    if (mesh.userData.flyStart) {
      const progress = clamp((now - mesh.userData.flyStart) / 520, 0, 1);
      mesh.position.lerpVectors(mesh.userData.flyFrom, mesh.userData.flyTo, progress);
      mesh.scale.setScalar(1 - progress);
      if (progress >= 1) {
        scene.remove(mesh);
        mesh.traverse(obj => {
          if (obj.geometry) obj.geometry.dispose();
          if (obj.material) {
            const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
            materials.forEach(material => material.dispose());
          }
        });
        return false;
      }
    } else {
      mesh.position.y = 1.015 + Math.sin(t * 2.2 + mesh.userData.floatOffset) * .014;
    }
    return true;
  });
  ejectedCores = ejectedCores.filter(core => {
    const elapsed = (now - core.userData.spawnTime) / 1000;
    core.position.x += core.userData.velocity.x * .016;
    core.position.y += core.userData.velocity.y * .016;
    core.position.z += core.userData.velocity.z * .016;
    core.userData.velocity.y -= 3.2 * .016;
    core.rotation.x += .12;
    core.rotation.z += .17;
    if (elapsed > 1.2 || core.position.y < .9) {
      scene.remove(core);
      core.geometry.dispose();
      core.material.dispose();
      return false;
    }
    return true;
  });
  if (hoverObject && hoverObject.userData.toolType) {
    const scale = 1 + Math.sin(t * 7) * .025;
    hoverObject.scale.setScalar(scale);
  }
  renderer.render(scene, camera);
}

function ensureAudio() {
  if (!audioContext) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    audioContext = new AudioCtx();
    masterGain = audioContext.createGain();
    masterGain.gain.value = soundEnabled ? .55 : 0;
    masterGain.connect(audioContext.destination);
  }
  if (audioContext.state === 'suspended') audioContext.resume();
  return true;
}

function toggleSound() {
  soundEnabled = !soundEnabled;
  if (ensureAudio() && masterGain) {
    masterGain.gain.setTargetAtTime(soundEnabled ? .55 : 0, audioContext.currentTime, .08);
    if (soundEnabled && !humOsc) startRoomHum();
  }
  const button = document.querySelector('#soundBtn');
  if (button) button.textContent = soundEnabled ? 'Звук: вкл.' : 'Звук: выкл.';
  addLog(soundEnabled ? 'Звук включён.' : 'Звук выключен.');
}

function startRoomHum() {
  if (!ensureAudio() || humOsc) return;
  humOsc = audioContext.createOscillator();
  const humGain = audioContext.createGain();
  const lowpass = audioContext.createBiquadFilter();
  humOsc.type = 'sawtooth';
  humOsc.frequency.value = 42;
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 88;
  humGain.gain.value = .045;
  humOsc.connect(lowpass);
  lowpass.connect(humGain);
  humGain.connect(masterGain);
  humOsc.start();
}

function playPulse(isHot) {
  if (!soundEnabled || !ensureAudio()) return;
  const now = audioContext.currentTime;
  if (!isHot) {
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(72, now + .16);
    gain.gain.setValueAtTime(.42, now);
    gain.gain.exponentialRampToValueAtTime(.001, now + .19);
    osc.connect(gain); gain.connect(masterGain);
    osc.start(now); osc.stop(now + .2);
  } else {
    const length = Math.floor(audioContext.sampleRate * .34);
    const buffer = audioContext.createBuffer(1, length, audioContext.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const noise = audioContext.createBufferSource();
    noise.buffer = buffer;
    const filter = audioContext.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 740;
    const gain = audioContext.createGain();
    gain.gain.setValueAtTime(.8, now);
    gain.gain.exponentialRampToValueAtTime(.001, now + .35);
    noise.connect(filter); filter.connect(gain); gain.connect(masterGain);
    noise.start(now); noise.stop(now + .36);
    const bass = audioContext.createOscillator();
    const bassGain = audioContext.createGain();
    bass.type = 'sine'; bass.frequency.setValueAtTime(82, now); bass.frequency.exponentialRampToValueAtTime(31, now + .27);
    bassGain.gain.setValueAtTime(.5, now); bassGain.gain.exponentialRampToValueAtTime(.001, now + .3);
    bass.connect(bassGain); bassGain.connect(masterGain); bass.start(now); bass.stop(now + .31);
  }
}

function playToolSound() {
  if (!soundEnabled || !ensureAudio()) return;
  const now = audioContext.currentTime;
  const osc = audioContext.createOscillator();
  const gain = audioContext.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(610, now);
  osc.frequency.exponentialRampToValueAtTime(280, now + .11);
  gain.gain.setValueAtTime(.18, now);
  gain.gain.exponentialRampToValueAtTime(.001, now + .14);
  osc.connect(gain); gain.connect(masterGain);
  osc.start(now); osc.stop(now + .15);
}

function playEjectSound() {
  if (!soundEnabled || !ensureAudio()) return;
  const now = audioContext.currentTime;
  const osc = audioContext.createOscillator();
  const gain = audioContext.createGain();
  osc.type = 'square'; osc.frequency.setValueAtTime(320, now); osc.frequency.exponentialRampToValueAtTime(95, now + .13);
  gain.gain.setValueAtTime(.22, now); gain.gain.exponentialRampToValueAtTime(.001, now + .15);
  osc.connect(gain); gain.connect(masterGain); osc.start(now); osc.stop(now + .16);
}

// Socket.IO room flow. All match decisions are validated and stored server-side.
function setRoomStatus(message, isError = false) {
  if (!roomStatusEl) return;
  roomStatusEl.textContent = message;
  roomStatusEl.style.color = isError ? '#f08b7f' : '#b6c1b6';
}

function saveRoomSession(value) {
  roomSession = value;
  try {
    if (value) sessionStorage.setItem('lastChargeRoom', JSON.stringify(value));
    else sessionStorage.removeItem('lastChargeRoom');
  } catch (_) { /* Session storage may be disabled; the current connection still works. */ }
}

function waitForSocket() {
  if (!socket) return Promise.resolve(false);
  if (socket.connected) return Promise.resolve(true);
  socket.connect();
  return new Promise(resolve => {
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.off('connect', onConnect);
      socket.off('connect_error', onError);
      resolve(value);
    };
    const onConnect = () => finish(true);
    const onError = () => finish(false);
    const timer = setTimeout(() => finish(false), 11000);
    socket.once('connect', onConnect);
    socket.once('connect_error', onError);
  });
}

async function requestSocket(eventName, payload = {}) {
  const connected = await waitForSocket();
  if (!connected) return { ok: false, error: 'Нет связи с сервером. Проверь интернет и доступность Railway.' };
  return new Promise(resolve => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, error: 'Сервер не ответил за 10 секунд. Проверь, что Railway запустил приложение.' });
    }, 10500);
    socket.timeout(9000).emit(eventName, payload, (error, response) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(error ? { ok: false, error: 'Истекло время ожидания ответа сервера.' } : (response || { ok: false, error: 'Пустой ответ сервера.' }));
    });
  });
}

function showRoomLobby() {
  roomLobbyEl?.classList.add('visible');
}

function clearOnlineRoomUi() {
  onlineRoomCode = '';
  onlineSeat = -1;
  onlineIsHost = false;
  roomSocketReady = false;
  onlineMode = false;
  onlinePhase = '';
  lastOnlineEventId = 0;
  lastEventMagazineId = 0;
  saveRoomSession(null);
  roomLobbyEl?.classList.remove('visible');
  if (roomCodeTextEl) roomCodeTextEl.textContent = '------';
  if (hostStartBtn) {
    hostStartBtn.disabled = true;
    hostStartBtn.style.display = '';
  }
  netBadge?.classList.remove('visible');
  opponentLabel.textContent = 'ДИЛЕР';
  onlineRoster = [];
  currentTurnSeat = -1;
  clearOnlineSeatMarkers();
  quickChatEl?.classList.remove('visible');
  hud?.classList.remove('online');
  if (dealerGroup) dealerGroup.visible = false;
}

async function createOnlineRoom() {
  const name = getParticipantName();
  if (!name) return;
  participantName = name;
  setRoomStatus('Подключаемся к серверу...');
  selectedContract = contractTypeSelect?.value || selectedContract;
  const result = await requestSocket('room:create', { name, contractType: selectedContract });
  if (!result.ok) {
    setRoomStatus(result.error || 'Не удалось создать комнату.', true);
    return;
  }
  onlineRoomCode = result.code;
  onlineSeat = result.seat;
  onlineContractType = selectedContract;
  onlineIsHost = true;
  onlineMode = true;
  if (dealerGroup) dealerGroup.visible = false;
  if (dealerMarker) dealerMarker.visible = false;
  hud?.classList.add('online');
  saveRoomSession({ code: result.code, token: result.token });
  roomSocketReady = true;
  showRoomLobby();
  setRoomStatus('Стол создан. Отправь код участникам. Каждый должен подтвердить готовность.');
}

async function joinOnlineRoom() {
  const name = getParticipantName();
  if (!name) return;
  participantName = name;
  const input = document.querySelector('#roomCodeInput');
  const code = (input?.value || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) {
    setRoomStatus('Введи шестизначный код комнаты.', true);
    input?.focus();
    return;
  }
  setRoomStatus('Ищем комнату...');
  const result = await requestSocket('room:join', { code, name });
  if (!result.ok) {
    setRoomStatus(result.error || 'Не удалось войти в комнату.', true);
    return;
  }
  onlineRoomCode = result.code;
  onlineSeat = result.seat;
  onlineIsHost = false;
  onlineMode = true;
  if (dealerGroup) dealerGroup.visible = false;
  if (dealerMarker) dealerMarker.visible = false;
  hud?.classList.add('online');
  saveRoomSession({ code: result.code, token: result.token });
  roomSocketReady = true;
  showRoomLobby();
  setRoomStatus('Подключение успешно. Выбери модификатор правил и подтверди готовность.');
}

async function leaveOnlineRoom() {
  if (socket?.connected && onlineRoomCode) await requestSocket('room:leave', {});
  clearOnlineRoomUi();
  setRoomStatus('Ты вышел из комнаты. Можно создать новую или войти по коду.');
}

function renderRoomUpdate(data) {
  if (!data) return;
  onlineRoomCode = data.code;
  onlineIsHost = Boolean(data.isHost);
  onlineContractType = data.contractType || 'standard';
  if (contractTypeSelect && !started) contractTypeSelect.value = onlineContractType;
  roomCodeTextEl.textContent = data.code;
  if (netBadge) { netBadge.textContent = `ONLINE · ${data.code}`; netBadge.classList.add('visible'); }
  roomMembersEl.innerHTML = '';
  data.players.forEach((player, index) => {
    const row = document.createElement('span');
    const state = player.connected ? (player.ready ? 'ГОТОВ' : 'НЕ ГОТОВ') : 'переподключается...';
    row.textContent = `${index + 1}. ${player.name}${player.host ? ' · СОЗДАТЕЛЬ' : ''} · ${state}`;
    roomMembersEl.append(row);
  });
  const me = data.players.find(player => player.seat === onlineSeat);
  if (readyBtn) readyBtn.textContent = me?.ready ? 'Снять готовность' : 'Я готов';
  if (readyStatusEl) readyStatusEl.textContent = `Готовы ${data.readyCount || 0} / ${data.players.length}. Голоса: стандарт ${data.voteCounts?.standard || 0}, хаос ${data.voteCounts?.chaos || 0}, тактика ${data.voteCounts?.tactics || 0}.`;
  voteRowEl?.querySelectorAll('[data-vote]').forEach(button => {
    button.classList.toggle('selected', button.dataset.vote === data.viewerVote);
  });
  hostStartBtn.style.display = data.isHost ? '' : 'none';
  hostStartBtn.disabled = !data.canStart;
  if (data.isHost) {
    setRoomStatus(data.canStart ? `Все ${data.players.length} участника готовы. Можно начинать.` : `Ожидаем готовность: ${data.readyCount || 0} / ${data.players.length}.`);
  } else {
    setRoomStatus(`Ты за столом. Участников: ${data.players.length}. Ожидаем, пока все подтвердят готовность.`);
  }
}

function finishOnlineGame(data) {
  gameOver = true;
  unlockAchievement('online');
  busy = false;
  clearActionButtons();
  hideChargeRow();
  quickChatEl?.classList.remove('visible');
  const won = data.winner === onlineSeat;
  if (won) {
    if (!achievementData.unlocked.includes('first')) unlockAchievement('first');
    achievementData.stamps = (achievementData.stamps || 0) + 1;
    persistAchievements(); renderAchievements();
  }
  endModal.classList.remove('hidden');
  document.querySelector('#endEyebrow').textContent = 'ОНЛАЙН-МАТЧ ЗАВЕРШЁН';
  document.querySelector('#endTitle').textContent = won ? 'ТЫ ВЫИГРАЛ' : 'ТЫ ПРОИГРАЛ';
  document.querySelector('#endText').textContent = data.notice || (won
    ? 'Соперник исчерпал энергию. Победа за тобой.'
    : 'Матч завершён. Можно сыграть ещё раз в новой комнате.');
  setPhase(won ? 'ПОБЕДА' : 'МАТЧ ЗАВЕРШЁН', 'Создай новую комнату или вернись к одиночной игре.');
}

function applyOnlineGameState(data) {
  if (!data) return;
  onlineMode = true;
  if (dealerGroup) dealerGroup.visible = false;
  if (dealerMarker) dealerMarker.visible = false;
  onlinePhase = data.phase;
  if (data.contract?.type) onlineContractType = data.contract.type;
  contractStages = data.contract?.stages || 3;
  onlineSeat = data.playerIndex;
  onlineRoster = data.players || [];
  currentTurnSeat = data.turn;
  participantName = data.self.name || participantName;
  started = data.phase !== 'waiting';
  gameOver = data.phase === 'over';
  turn = data.turn === onlineSeat ? 'player' : 'dealer';
  busy = data.phase !== 'playing' || data.turn !== onlineSeat || !onlineRoster.find(player => player.seat === onlineSeat)?.connected;
  round = data.round;
  playerHp = data.self.hp;
  playerMaxHp = data.self.maxHp;
  playerTools = data.self.tools.slice();
  dealerTools = [];
  playerBoost = data.self.boost;
  currentKnown = data.knownCurrent;
  playerShield = Boolean(data.self.shield);
  updateHud();
  startModal.classList.add('hidden');
  netBadge.textContent = `ONLINE · ${onlineRoomCode || 'ROOM'}`;
  netBadge.classList.add('visible');
  if (data.eventId > lastOnlineEventId) {
    lastOnlineEventId = data.eventId;
    if (data.notice) addLog(data.notice);
    if (data.lastPulse === 'hot') { playPulse(true); showFlash(); }
    else if (data.lastPulse === 'cold') playPulse(false);
  }
  if (data.phase === 'reveal' && data.magazineId > lastEventMagazineId) {
    lastEventMagazineId = data.magazineId;
    if (data.event) triggerRandomEvent(data.event);
  }
  quickChatEl?.classList.toggle('visible', data.phase === 'playing' && !gameOver);
  if (data.phase === 'reveal') {
    charges = data.visibleCharges.slice();
    chargeIndex = 0;
    buildChargeRow();
    showToolsOnTable();
    clearActionButtons();
    setPhase('ЗАПОМНИ РАСКЛАД', `${charges.length} зарядов · через 3 секунды они перемешаются.`);
    return;
  }
  if (chargeRow.classList.contains('visible')) hideChargeRow();
  if (data.phase === 'playing') {
    charges = Array(data.remaining).fill(null);
    chargeIndex = 0;
    showToolsOnTable();
    const activeCount = onlineRoster.filter(player => !player.eliminated && player.hp > 0).length;
    if (turn === 'player') {
      setControlsForTurn();
      if (currentKnown !== null) setPhase(currentKnown ? 'КРАСНЫЙ ЗАРЯД' : 'ГОЛУБОЙ ЗАРЯД', 'Лупа раскрыла тип следующего заряда.');
    } else {
      clearActionButtons();
      const active = onlineRoster.find(player => player.seat === data.turn);
      setPhase('ХОД УЧАСТНИКА', `${active?.name || 'Участник'} принимает решение · за столом осталось ${activeCount}.`);
    }
    return;
  }
  if (data.phase === 'over') finishOnlineGame(data);
}

function getParticipantName() {
  const value = (contractNameInput?.value || '').trim().replace(/[<>]/g, '').slice(0, 18);
  if (!value) {
    setRoomStatus('Сначала впиши имя участника в контракт.', true);
    contractNameInput?.focus();
    return '';
  }
  return value;
}

const startBtn = document.querySelector('#startBtn');
startBtn.addEventListener('click', async () => {
  ensureAudio();
  if (onlineRoomCode) await leaveOnlineRoom();
  onlineMode = false;
  onlineRoster = [];
  currentTurnSeat = -1;
  quickChatEl?.classList.remove('visible');
  hud?.classList.remove('online');
  if (dealerGroup) dealerGroup.visible = false;
  opponentLabel.textContent = 'ДИЛЕР';
  const name = getParticipantName();
  if (!name) return;
  selectedContract = contractTypeSelect?.value || 'standard';
  selectedGoal = contractGoalSelect?.value || 'survive';
  startGame(name);
});
document.querySelector('#createRoomBtn').addEventListener('click', createOnlineRoom);
document.querySelector('#joinRoomBtn').addEventListener('click', joinOnlineRoom);
document.querySelector('#roomCodeInput').addEventListener('input', event => {
  event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
});
document.querySelector('#roomCodeInput').addEventListener('keydown', event => {
  if (event.key === 'Enter') joinOnlineRoom();
});
hostStartBtn.addEventListener('click', async () => {
  hostStartBtn.disabled = true;
  setRoomStatus('Запускаем матч...');
  const result = await requestSocket('match:start', {});
  if (!result.ok) {
    setRoomStatus(result.error || 'Не удалось начать матч.', true);
    hostStartBtn.disabled = false;
  }
});
document.querySelector('#leaveRoomBtn').addEventListener('click', leaveOnlineRoom);
readyBtn?.addEventListener('click', async () => {
  const lobbyReady = readyBtn.textContent === 'Снять готовность';
  const result = await requestSocket('room:ready', { ready: !lobbyReady });
  if (!result.ok) setRoomStatus(result.error || 'Не удалось изменить готовность.', true);
});
contractTypeSelect?.addEventListener('change', async () => {
  renderContractInfo();
  if (onlineRoomCode && onlineIsHost) {
    const result = await requestSocket('room:contract', { type: contractTypeSelect.value });
    if (!result.ok) setRoomStatus(result.error || 'Не удалось изменить контракт.', true);
  }
});
contractGoalSelect?.addEventListener('change', renderContractInfo);
voteRowEl?.querySelectorAll('[data-vote]').forEach(button => {
  button.addEventListener('click', async () => {
    if (!onlineRoomCode) return;
    const result = await requestSocket('room:vote', { type: button.dataset.vote });
    if (!result.ok) setRoomStatus(result.error || 'Голос не принят.', true);
  });
});
quickChatEl?.querySelectorAll('[data-chat]').forEach(button => {
  button.addEventListener('click', async () => {
    if (!onlineMode) return;
    const result = await requestSocket('room:chat', { message: button.dataset.chat });
    if (!result.ok) showChatToast('СИСТЕМА', result.error || 'Сообщение не отправлено.');
  });
});
document.querySelector('#howBtn').addEventListener('click', () => {
  const rules = document.querySelector('#rulesText');
  rules.style.display = rules.style.display === 'none' ? 'block' : 'none';
});
document.querySelector('#restartBtn').addEventListener('click', async () => {
  endModal.classList.add('hidden');
  started = false;
  gameOver = false;
  busy = false;
  clearActionButtons();
  await leaveOnlineRoom();
  startModal.classList.remove('hidden');
});

if (socket) {
  socket.on('connect', async () => {
    if (netBadge) { netBadge.textContent = onlineRoomCode ? `ONLINE · ${onlineRoomCode}` : 'SERVER ONLINE'; netBadge.classList.add('visible'); }
    if (roomSession?.code && roomSession?.token && !roomSocketReady) {
      setRoomStatus('Восстанавливаем подключение к комнате...');
      onlineMode = true;
      if (dealerGroup) dealerGroup.visible = false;
      hud?.classList.add('online');
      const result = await requestSocket('room:resume', roomSession);
      if (!result.ok) {
        saveRoomSession(null);
        setRoomStatus(result.error || 'Не удалось восстановить комнату.', true);
      } else {
        onlineRoomCode = result.code;
        onlineSeat = result.seat;
        onlineIsHost = result.seat === 0;
        roomSocketReady = true;
        showRoomLobby();
        setRoomStatus('Соединение с комнатой восстановлено.');
      }
    }
  });
  socket.on('disconnect', () => {
    roomSocketReady = false;
    netBadge?.classList.remove('visible');
    if (onlineRoomCode) {
      busy = true;
      clearActionButtons();
      setPhase('СВЯЗЬ ПОТЕРЯНА', 'Пробуем переподключиться к серверу...');
      setRoomStatus('Связь с сервером потеряна. Идёт автоматическое переподключение.', true);
    }
  });
  socket.on('connect_error', () => {
    setRoomStatus('Сервер недоступен. Проверь URL Railway и статус деплоя.', true);
  });
  socket.on('room:update', renderRoomUpdate);
  socket.on('room:chat-message', data => showChatToast(data?.name || 'Участник', data?.message || '')); 
  socket.on('game:update', applyOnlineGameState);
  socket.on('room:closed', data => {
    endModal.classList.add('hidden');
    clearOnlineRoomUi();
    setRoomStatus(data?.message || 'Комната закрыта.', true);
    startModal.classList.remove('hidden');
  });
  socket.on('room:replaced', data => {
    endModal.classList.add('hidden');
    clearOnlineRoomUi();
    setRoomStatus(data?.message || 'Сессия открыта в другой вкладке.', true);
    startModal.classList.remove('hidden');
  });
  socket.on('action:error', data => {
    busy = false;
    addLog(data?.message || 'Сервер отклонил действие.');
    if (onlineMode && turn === 'player' && !gameOver) setControlsForTurn();
  });
}

initThree();
clearActionButtons();
updateHud();
setPhase('ВИД СВЕРХУ', 'В кадре только стол. Начни одиночный контракт или собери онлайн-стол.');
renderContractInfo();
