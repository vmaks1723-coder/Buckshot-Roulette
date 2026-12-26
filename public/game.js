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

const socket = typeof window.io === 'function' ? window.io({
  autoConnect: true,
  reconnection: true,
  reconnectionAttempts: 8,
  reconnectionDelay: 700,
  reconnectionDelayMax: 3500,
  timeout: 10000
}) : null;

const ROUND_HP = [2, 4, 5];
const TOOL_INFO = {
  lens: { name: 'ЛУПА', description: 'Показывает тип следующего заряда.', tint: 0x9bdce5 },
  med: { name: 'СИГАРЕТЫ', description: 'Восстанавливают 1 единицу энергии.', tint: 0xd8d0b4 },
  eject: { name: 'ПИВО', description: 'Позволяет выбросить следующий заряд из очереди.', tint: 0xc99a42 },
  boost: { name: 'НОЖОВКА', description: 'Усиливает следующий красный заряд.', tint: 0xb9c0b9 },
  lock: { name: 'НАРУЧНИКИ', description: 'Следующий игрок пропустит ход.', tint: 0xb3bac0 }
};

let scene, camera, renderer, clock;
let raycaster, pointer;
let tableObjects = [];
let itemMeshes = [];
let emitterPivot, emitterGroup, dealerGroup, lampGroup;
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
let emitterTargetY = 0;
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

try {
  roomSession = JSON.parse(sessionStorage.getItem('lastChargeRoom') || 'null');
} catch (_) {
  roomSession = null;
}

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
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
  roundLabel.textContent = `${String(round).padStart(2, '0')} / 03`;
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
    const name = document.createElement('div');
    name.className = 'roster-name';
    name.textContent = player.seat === onlineSeat ? `${player.name} · ВЫ` : player.name;
    const state = document.createElement('div');
    state.className = 'roster-state';
    state.textContent = player.eliminated ? 'ВЫБЫЛ' : (!player.connected ? 'СВЯЗЬ ПОТЕРЯНА' : (player.seat === currentTurnSeat ? 'ХОДИТ' : 'ЗА СТОЛОМ'));
    const bars = document.createElement('div');
    bars.className = 'roster-bars';
    const hp = Math.max(0, player.hp || 0);
    for (let i = 0; i < (player.maxHp || 2); i += 1) {
      const segment = document.createElement('i');
      if (i < hp) segment.className = 'on';
      bars.append(segment);
    }
    card.append(name, state, bars);
    multiplayerRoster.append(card);
  }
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

  camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.1, 80);
  camera.position.set(0, 2.45, 7.7);
  camera.lookAt(0, 1.15, -0.5);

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
  createEmitter();
  createSetDressing();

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
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x303635, roughness: .96, metalness: .12 });
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x202725, roughness: .95, metalness: .18 });
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(15, 8, .25), wallMat);
  backWall.position.set(0, 3.2, -4.8);
  backWall.receiveShadow = true;
  scene.add(backWall);
  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(.25, 8, 12), wallMat);
  leftWall.position.set(-7.4, 3.2, 0);
  leftWall.receiveShadow = true;
  scene.add(leftWall);
  const rightWall = leftWall.clone();
  rightWall.position.x = 7.4;
  scene.add(rightWall);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -.05;
  floor.receiveShadow = true;
  scene.add(floor);

  const ambient = new THREE.HemisphereLight(0xd0d8cf, 0x34322d, 1.05);
  scene.add(ambient);
  const fill = new THREE.PointLight(0x9da99c, 20, 19, 1.6);
  fill.position.set(-3.2, 3.7, 1.5);
  scene.add(fill);
  const tableFill = new THREE.PointLight(0xffd5a0, 17, 12, 1.45);
  tableFill.position.set(1.6, 3.8, 1.6);
  scene.add(tableFill);

  // Distant wall details.
  const pipeMat = new THREE.MeshStandardMaterial({ color: 0x303a38, metalness: .8, roughness: .55 });
  for (const x of [-5.9, 5.9]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(.055, .055, 5.8, 10), pipeMat);
    pipe.position.set(x, 2.5, -4.55);
    scene.add(pipe);
    const joint = new THREE.Mesh(new THREE.TorusGeometry(.09, .035, 8, 16), pipeMat);
    joint.rotation.x = Math.PI / 2;
    joint.position.set(x, .8, -4.5);
    scene.add(joint);
  }
  const wallPanel = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.05, .08), new THREE.MeshStandardMaterial({ color: 0x090e0e, roughness: .7, metalness: .6 }));
  wallPanel.position.set(-4.4, 2.7, -4.62);
  scene.add(wallPanel);
  const panelLight = new THREE.Mesh(new THREE.BoxGeometry(1.7, .035, .02), new THREE.MeshBasicMaterial({ color: 0x8c3d34 }));
  panelLight.position.set(-4.4, 2.93, -4.55);
  scene.add(panelLight);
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

function createLamp() {
  lampGroup = new THREE.Group();
  lampGroup.position.set(0, 4.7, -.1);
  scene.add(lampGroup);
  const cordMat = new THREE.MeshStandardMaterial({ color: 0x111515, metalness: .45, roughness: .8 });
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(.018, .018, 1.35, 8), cordMat);
  cord.position.y = -.68;
  lampGroup.add(cord);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(.16, .28, .2, 12), new THREE.MeshStandardMaterial({ color: 0x313936, metalness: .84, roughness: .4 }));
  cap.position.y = -1.35;
  lampGroup.add(cap);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(.52, .45, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0x39413c, metalness: .82, roughness: .4, side: THREE.DoubleSide }));
  shade.rotation.x = Math.PI;
  shade.position.y = -1.56;
  lampGroup.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(.13, 12, 12), new THREE.MeshBasicMaterial({ color: 0xffdf9a }));
  bulb.position.y = -1.72;
  lampGroup.add(bulb);
  const spot = new THREE.SpotLight(0xffe2b4, 165, 16, Math.PI / 4.7, .52, 1.15);
  spot.position.set(0, 3.1, -.1);
  spot.target.position.set(0, .75, -.15);
  spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.bias = -0.00015;
  scene.add(spot, spot.target);
  const bulbGlow = new THREE.PointLight(0xffd39b, 8, 6.5, 1.8);
  bulbGlow.position.copy(spot.position);
  scene.add(bulbGlow);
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

function createEmitter() {
  // Decorative, non-functional tabletop prop with a classic long-gun silhouette.
  // It intentionally has no moving or working mechanical details.
  emitterPivot = new THREE.Group();
  emitterPivot.position.set(0, 1.02, -.08);
  emitterPivot.rotation.y = 0;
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

function createSetDressing() {
  const crateMat = new THREE.MeshStandardMaterial({ color: 0x252c29, metalness: .72, roughness: .65 });
  const crate = new THREE.Mesh(new THREE.BoxGeometry(.72, .42, .5), crateMat);
  crate.position.set(-5.4, .22, -3.2);
  crate.rotation.y = -.18;
  scene.add(crate);
  const ventMat = new THREE.MeshStandardMaterial({ color: 0x39413d, metalness: .85, roughness: .55 });
  for (let i = 0; i < 5; i += 1) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(.85, .035, .055), ventMat);
    slat.position.set(5.2, 1.4 + i * .12, -4.56);
    scene.add(slat);
  }
}

function createToolMesh(type, x, z) {
  const group = new THREE.Group();
  group.position.set(x, 1.04, z);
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
    add(new THREE.CylinderGeometry(.14, .16, .43, 18), bottleGlass, [0, .24, 0]);
    add(new THREE.SphereGeometry(.15, 18, 12), bottleGlass, [0, .43, 0], null, [1, .5, 1]);
    add(new THREE.CylinderGeometry(.065, .09, .2, 16), bottleGlass, [0, .55, 0]);
    add(new THREE.CylinderGeometry(.071, .071, .035, 16), metal, [0, .67, 0]);
    add(new THREE.CylinderGeometry(.145, .145, .13, 18), paper, [0, .23, .0]);
    add(new THREE.BoxGeometry(.035, .08, .01), red, [0, .23, .151]);
    add(new THREE.CylinderGeometry(.05, .05, .055, 12), amber, [0, .36, 0]);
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
    [-2.8, 1.2], [-2.15, .12], [-2.75, -.92], [2.8, 1.2], [2.15, .12], [2.75, -.92], [-1.8, -1.28], [1.8, -1.28]
  ];
  playerTools.forEach((type, index) => {
    const [x, z] = positions[index] || [((index % 2) ? 2.8 : -2.8), .7];
    createToolMesh(type, x, z);
  });
}

function buildChargeRow() {
  chargeRow.innerHTML = '';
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
    token.position.set((index - (charges.length - 1) / 2) * spacing, 1.075, 1.22);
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
  onlineMode = false;
  onlineRoster = [];
  currentTurnSeat = -1;
  if (dealerGroup) dealerGroup.visible = true;
  started = true;
  gameOver = false;
  round = 1;
  playerMaxHp = ROUND_HP[0];
  dealerMaxHp = ROUND_HP[0];
  playerHp = playerMaxHp;
  dealerHp = dealerMaxHp;
  turn = 'player';
  playerBoost = false;
  dealerBoost = false;
  dealerSkip = false;
  playerSkip = false;
  updateHud();
  startModal.classList.add('hidden');
  addLog(`${participantName} подписал контракт. Дилер ждёт первого решения.`);
  await createMagazine();
  renderTurnStart();
}

async function startNextRound() {
  if (round >= 3) {
    finishGame(playerHp > 0, playerHp > 0 ? 'Ты прошёл все три стадии. Дилер отключён.' : 'Дилер оказался терпеливее. Сеанс завершён.');
    return;
  }
  round += 1;
  playerMaxHp = ROUND_HP[round - 1];
  dealerMaxHp = ROUND_HP[round - 1];
  playerHp = playerMaxHp;
  dealerHp = dealerMaxHp;
  playerBoost = false;
  dealerBoost = false;
  dealerSkip = false;
  playerSkip = false;
  turn = 'player';
  updateHud();
  addLog(`Стадия ${round}: лимит энергии повышен до ${playerMaxHp}.`);
  setPhase(`СТАДИЯ ${round}`, 'Новый раунд. Дилер снова напротив.');
  await sleep(1300);
  await createMagazine();
  renderTurnStart();
}

function finishGame(won, message) {
  gameOver = true;
  busy = false;
  hideChargeRow();
  endModal.classList.remove('hidden');
  document.querySelector('#endEyebrow').textContent = won ? 'СЕАНС ЗАВЕРШЁН · ДОСТУП РАЗРЕШЁН' : 'СЕАНС ЗАВЕРШЁН · ДОСТУП ЗАКРЫТ';
  document.querySelector('#endTitle').textContent = won ? 'ТЫ ВЫИГРАЛ' : 'ДИЛЕР ПОБЕДИЛ';
  document.querySelector('#endText').textContent = message;
  setPhase(won ? 'ДИЛЕР ОТКЛЮЧЁН' : 'СЕАНС ПРЕРВАН', 'Можно начать новую игру.');
  addLog(won ? 'Оператор прошёл все стадии.' : 'Энергия оператора исчерпана.');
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
    if (target === 'dealer') {
      dealerHp = Math.max(0, dealerHp - damage);
      addLog(`Красный заряд: Дилер теряет ${damage} энергии.`);
      dealerMood = 1;
    } else {
      playerHp = Math.max(0, playerHp - damage);
      addLog(`Красный заряд: ты теряешь ${damage} энергии.`);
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
    emitterTargetY = (index - (living.length - 1) / 2) * .32;
    emitterTargetX = -.08;
  } else {
    emitterTargetY = target === 'dealer' ? 0 : Math.PI;
    emitterTargetX = target === 'dealer' ? -.12 : .12;
  }
  await sleep(570);
}

async function emitterRecenter() {
  emitterTargetY = 0;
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
    if (target === 'player') {
      playerHp = Math.max(0, playerHp - damage);
      addLog(`Дилер отправил красный импульс: −${damage} энергии тебе.`);
    } else {
      dealerHp = Math.max(0, dealerHp - damage);
      addLog(`Дилер направил красный импульс на себя: −${damage} энергии.`);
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

  if (dealerHp < dealerMaxHp && dealerTools.includes('med')) toolIndex = dealerTools.indexOf('med');
  else if (playerHp <= 2 && current && dealerTools.includes('boost') && !dealerBoost) toolIndex = dealerTools.indexOf('boost');
  else if (playerHp <= 2 && dealerTools.includes('lock') && !playerSkip) toolIndex = dealerTools.indexOf('lock');
  else if (current && probability > .5 && dealerHp <= 2 && dealerTools.includes('eject')) toolIndex = dealerTools.indexOf('eject');
  else if (currentKnown === null && dealerTools.includes('lens') && Math.random() < .4) toolIndex = dealerTools.indexOf('lens');

  if (toolIndex < 0) return;
  const [tool] = dealerTools.splice(toolIndex, 1);
  await sleep(1200);
  if (tool === 'med') {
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
      }
    });
    return;
  }

  const index = playerTools.indexOf(type);
  if (index < 0) return;
  playerTools.splice(index, 1);
  showToolsOnTable();
  const current = getCurrentCharge();
  if (type === 'lens') {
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

function onResize() {
  if (!camera || !renderer) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
}

function animate() {
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();
  if (dealerGroup) {
    dealerGroup.position.y = .98 + Math.sin(t * 1.1) * .035;
    dealerGroup.rotation.y = Math.sin(t * .55) * .025 + (dealerMood ? .025 : 0);
    dealerGroup.rotation.z = Math.sin(t * .8) * .009;
  }
  if (lampGroup) lampGroup.rotation.z = Math.sin(t * .62) * .012;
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
      mesh.position.y = 1.075 + Math.sin(t * 2.2 + mesh.userData.floatOffset) * .018;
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
  hud?.classList.remove('online');
  if (dealerGroup) dealerGroup.visible = true;
}

async function createOnlineRoom() {
  const name = getParticipantName();
  if (!name) return;
  participantName = name;
  setRoomStatus('Подключаемся к серверу...');
  const result = await requestSocket('room:create', { name });
  if (!result.ok) {
    setRoomStatus(result.error || 'Не удалось создать комнату.', true);
    return;
  }
  onlineRoomCode = result.code;
  onlineSeat = result.seat;
  onlineIsHost = true;
  onlineMode = true;
  if (dealerGroup) dealerGroup.visible = false;
  hud?.classList.add('online');
  saveRoomSession({ code: result.code, token: result.token });
  roomSocketReady = true;
  showRoomLobby();
  setRoomStatus('Стол создан. Отправь код участникам и дождись их подключения.');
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
  hud?.classList.add('online');
  saveRoomSession({ code: result.code, token: result.token });
  roomSocketReady = true;
  showRoomLobby();
  setRoomStatus('Подключение успешно. Ожидаем старта от создателя стола.');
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
  roomCodeTextEl.textContent = data.code;
  if (netBadge) { netBadge.textContent = `ONLINE · ${data.code}`; netBadge.classList.add('visible'); }
  roomMembersEl.innerHTML = '';
  data.players.forEach((player, index) => {
    const row = document.createElement('span');
    const state = player.connected ? 'подключён' : 'переподключается...';
    row.textContent = `${index + 1}. ${player.name}${player.host ? ' · СОЗДАТЕЛЬ' : ''} · ${state}`;
    roomMembersEl.append(row);
  });
  hostStartBtn.style.display = data.isHost ? '' : 'none';
  hostStartBtn.disabled = !data.canStart;
  if (data.isHost) {
    setRoomStatus(data.canStart ? `За столом ${data.players.length} участника. Можно начинать.` : `Ожидаем участников. Подключено: ${data.players.filter(player => player.connected).length}.`);
  } else {
    setRoomStatus(`Ты за столом. Участников: ${data.players.length}. Ждём старта создателя.`);
  }
}

function finishOnlineGame(data) {
  gameOver = true;
  busy = false;
  clearActionButtons();
  hideChargeRow();
  const won = data.winner === onlineSeat;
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
  onlinePhase = data.phase;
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
  hud?.classList.remove('online');
  if (dealerGroup) dealerGroup.visible = true;
  opponentLabel.textContent = 'ДИЛЕР';
  const name = getParticipantName();
  if (!name) return;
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
setPhase('СТОЛ ГОТОВ', 'Начни одиночную игру или создай онлайн-комнату.');
