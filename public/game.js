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
  lens: { name: 'СКАНЕР', description: 'Показывает тип текущего заряда в ячейке.', tint: 0x80d8e8 },
  med: { name: 'МЕД-ЯЧЕЙКА', description: 'Восстанавливает 1 единицу энергии, не выше лимита.', tint: 0x8fe6ae },
  eject: { name: 'СБРОСНИК', description: 'Удаляет текущий заряд из очереди.', tint: 0x80c7c9 },
  boost: { name: 'УСИЛИТЕЛЬ', description: 'Следующий нестабильный импульс нанесёт двойной урон.', tint: 0xe7bd70 },
  lock: { name: 'БЛОКИРАТОР', description: 'Заставляет Дилера пропустить следующий ход.', tint: 0xc1a5e8 }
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
  playerHpText.textContent = `${String(playerHp).padStart(2, '0')} / ${String(playerMaxHp).padStart(2, '0')}`;
  dealerHpText.textContent = `${String(dealerHp).padStart(2, '0')} / ${String(dealerMaxHp).padStart(2, '0')}`;
  roundLabel.textContent = `${String(round).padStart(2, '0')} / 03`;
  renderHpBars(playerHpBars, playerHp, playerMaxHp);
  renderHpBars(dealerHpBars, dealerHp, dealerMaxHp);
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
  const dealerButton = makeButton(onlineMode ? 'Разрядить в соперника' : 'Разрядить в Дилера', 'targetDealer', () => playerFire('dealer'), 'danger');
  const selfButton = makeButton('Разрядить на себя', 'targetSelf', () => playerFire('self'), 'primary');
  const cancelButton = makeButton('Отмена', 'targetCancel', () => {
    clearActionButtons();
    setPhase('ТВОЙ ХОД', 'Выбери предмет или кликни по излучателю.');
  });
  controls.append(dealerButton, selfButton, cancelButton);
  setPhase('ВЫБЕРИ ЦЕЛЬ', 'Излучатель готов. Решение за тобой.');
}

function setControlsForTurn() {
  clearActionButtons();
  if (gameOver || !started) return;
  if (turn === 'player' && !busy) {
    setPhase('ТВОЙ ХОД', 'Кликни по излучателю или выбери предмет на столе.');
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
    window.setTimeout(() => setPhase('ТВОЙ ХОД', 'Кликни по излучателю или выбери предмет.'), 1900);
  }
}

function initThree() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x090d0e);
  scene.fog = new THREE.FogExp2(0x090d0e, 0.045);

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
  renderer.toneMappingExposure = 1.1;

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
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x171d1d, roughness: .96, metalness: .12 });
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x111515, roughness: .95, metalness: .18 });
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

  const ambient = new THREE.HemisphereLight(0x9ca9a2, 0x101212, .42);
  scene.add(ambient);
  const fill = new THREE.PointLight(0x71847b, 9, 13, 2);
  fill.position.set(-4, 2.4, 1.2);
  scene.add(fill);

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
  const spot = new THREE.SpotLight(0xffdba0, 105, 13, Math.PI / 5.8, .48, 1.35);
  spot.position.set(0, 3.1, -.1);
  spot.target.position.set(0, .75, -.15);
  spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.bias = -0.00015;
  scene.add(spot, spot.target);
  const bulbGlow = new THREE.PointLight(0xffbf75, 4.3, 4.5, 2);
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
  emitterPivot = new THREE.Group();
  emitterPivot.position.set(0, 1.13, -.05);
  emitterPivot.rotation.y = 0;
  scene.add(emitterPivot);
  emitterGroup = new THREE.Group();
  emitterPivot.add(emitterGroup);

  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1b2422, metalness: .92, roughness: .34 });
  const wornMetal = new THREE.MeshStandardMaterial({ color: 0x66716a, metalness: .88, roughness: .4 });
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x5bc5d6, emissive: 0x1b8996, emissiveIntensity: 1.5, metalness: .6, roughness: .22 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(.82, .18, 1.12), darkMetal);
  base.position.y = -.08;
  base.castShadow = true;
  emitterGroup.add(base);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(.22, .31, 1.18, 12), wornMetal);
  body.rotation.x = Math.PI / 2;
  body.position.set(0, .05, -.13);
  body.castShadow = true;
  emitterGroup.add(body);
  const forwardRing = new THREE.Mesh(new THREE.TorusGeometry(.265, .065, 10, 24), darkMetal);
  forwardRing.position.set(0, .05, -.76);
  emitterGroup.add(forwardRing);
  const innerRing = new THREE.Mesh(new THREE.TorusGeometry(.17, .026, 8, 20), coreMat);
  innerRing.position.set(0, .05, -.78);
  emitterGroup.add(innerRing);
  const rear = new THREE.Mesh(new THREE.CylinderGeometry(.31, .29, .22, 12), darkMetal);
  rear.rotation.x = Math.PI / 2;
  rear.position.set(0, .05, .45);
  emitterGroup.add(rear);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(.28, .6, .32), darkMetal);
  grip.position.set(0, -.34, .16);
  grip.rotation.x = -.16;
  emitterGroup.add(grip);
  const topRail = new THREE.Mesh(new THREE.BoxGeometry(.22, .09, .72), wornMetal);
  topRail.position.set(0, .32, -.08);
  emitterGroup.add(topRail);
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(.15, 1), coreMat);
  crystal.position.set(0, .06, -.15);
  emitterGroup.add(crystal);
  const crystalLight = new THREE.PointLight(0x58d6e8, 1.8, 2.3, 2);
  crystalLight.position.set(0, .1, -.3);
  emitterGroup.add(crystalLight);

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
  group.position.set(x, 1.03, z);
  group.userData.toolType = type;
  group.userData.baseY = group.position.y;
  const info = TOOL_INFO[type];
  const metal = new THREE.MeshStandardMaterial({ color: 0x424d48, metalness: .82, roughness: .36 });
  const accent = new THREE.MeshStandardMaterial({ color: info.tint, emissive: info.tint, emissiveIntensity: .32, metalness: .58, roughness: .28 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x17201e, metalness: .72, roughness: .56 });
  const add = (mesh) => { mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh); };

  if (type === 'lens') {
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(.045, .055, .48, 10), dark);
    handle.rotation.z = -.53;
    handle.position.set(-.12, -.11, .02);
    add(handle);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(.19, .055, 10, 24), metal);
    rim.position.set(.05, .12, 0);
    add(rim);
    const glass = new THREE.Mesh(new THREE.CircleGeometry(.15, 24), new THREE.MeshPhysicalMaterial({ color: 0x77d6e9, roughness: .12, metalness: .15, transparent: true, opacity: .7, transmission: .35 }));
    glass.position.set(.05, .12, .012);
    add(glass);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(.025, 8, 8), new THREE.MeshBasicMaterial({ color: 0xe5ffff }));
    glint.position.set(.02, .18, .04);
    add(glint);
  } else if (type === 'med') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(.16, .16, .36, 12), dark);
    body.rotation.z = Math.PI / 2;
    add(body);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(.17, .17, .07, 12), accent);
    cap.rotation.z = Math.PI / 2;
    cap.position.x = .21;
    add(cap);
    const plusV = new THREE.Mesh(new THREE.BoxGeometry(.07, .23, .045), accent);
    plusV.position.z = .17;
    add(plusV);
    const plusH = new THREE.Mesh(new THREE.BoxGeometry(.23, .07, .045), accent);
    plusH.position.z = .17;
    add(plusH);
  } else if (type === 'eject') {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(.11, .11, .4, 12), accent);
    tube.rotation.z = Math.PI / 2;
    add(tube);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(.13, .13, .07, 12), metal);
    top.rotation.z = Math.PI / 2;
    top.position.x = .22;
    add(top);
    const button = new THREE.Mesh(new THREE.SphereGeometry(.07, 10, 10), new THREE.MeshStandardMaterial({ color: 0xcde6df, emissive: 0x407f79, emissiveIntensity: .7 }));
    button.position.set(0, .15, 0);
    add(button);
  } else if (type === 'boost') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(.44, .12, .34), dark);
    add(base);
    for (let i = 0; i < 3; i += 1) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(.12, .035, 8, 16), accent);
      ring.rotation.y = Math.PI / 2;
      ring.position.set(-.13 + i * .13, .11, 0);
      add(ring);
    }
    const core = new THREE.Mesh(new THREE.SphereGeometry(.09, 10, 10), accent);
    core.position.set(0, .12, 0);
    add(core);
  } else if (type === 'lock') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(.32, .25, .18), accent);
    body.position.y = -.01;
    add(body);
    const loop = new THREE.Mesh(new THREE.TorusGeometry(.12, .035, 8, 18, Math.PI), metal);
    loop.position.y = .13;
    loop.rotation.z = Math.PI;
    add(loop);
    const keyhole = new THREE.Mesh(new THREE.CircleGeometry(.035, 8), dark);
    keyhole.position.set(0, -.01, .1);
    add(keyhole);
  }

  const shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(.29, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: .27 }));
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = -.1;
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

async function startGame() {
  if (started) return;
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
  addLog('Сеанс открыт. Дилер ждёт первого решения.');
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
    await animateEmitter(target === 'dealer' ? 'dealer' : 'self');
    const result = await requestSocket('game:action', {
      type: 'fire',
      target: target === 'dealer' ? 'opponent' : 'self'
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
  emitterTargetY = target === 'dealer' ? 0 : Math.PI;
  emitterTargetX = target === 'dealer' ? -.12 : .12;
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
    addLog('Дилер пропускает ход из-за блокиратора.');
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
    addLog('Дилер использовал мед-ячейку: +1 энергии.');
  } else if (tool === 'boost') {
    dealerBoost = true;
    addLog('Дилер активировал усилитель. Следующий красный импульс опаснее.');
  } else if (tool === 'lock') {
    playerSkip = true;
    addLog('Дилер включил блокиратор твоего следующего хода.');
  } else if (tool === 'eject') {
    const discarded = consumeCharge();
    spawnEjectedCore();
    addLog('Дилер сбросил один заряд из очереди.');
    if (discarded) {
      await sleep(500);
      await createMagazine();
      turn = 'dealer';
    }
  } else if (tool === 'lens') {
    currentKnown = current;
    addLog(`Дилер просканировал заряд: ${current ? 'красный' : 'голубой'}.`);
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
      addLog('Сканер: ячейка пуста.');
      setPhase('СКАНЕР', 'В ячейке нет зарядов.');
    } else {
      currentKnown = current;
      addLog(`Сканер показывает: ${current ? 'КРАСНЫЙ' : 'ГОЛУБОЙ'} заряд.`);
      setPhase(current ? 'КРАСНЫЙ ЗАРЯД' : 'ГОЛУБОЙ ЗАРЯД', 'Тип текущего заряда раскрыт.');
    }
    playToolSound();
  } else if (type === 'med') {
    const before = playerHp;
    playerHp = Math.min(playerMaxHp, playerHp + 1);
    updateHud();
    addLog(before === playerHp ? 'Мед-ячейка не нужна: энергия уже на максимуме.' : 'Мед-ячейка восстановила 1 энергию.');
    setPhase('ЭНЕРГИЯ ВОССТАНОВЛЕНА', `${playerHp} / ${playerMaxHp}`);
    playToolSound();
  } else if (type === 'eject') {
    if (current === null) {
      addLog('Сбросник: ячейка пуста.');
    } else {
      const discarded = current;
      consumeCharge();
      addLog(`Сбросник удалил ${discarded ? 'красный' : 'голубой'} заряд из очереди.`);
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
    addLog('Усилитель активирован: следующий красный импульс нанесёт двойной урон.');
    setPhase('УСИЛИТЕЛЬ АКТИВЕН', 'Эффект действует до следующего красного импульса.');
    playToolSound();
  } else if (type === 'lock') {
    dealerSkip = true;
    addLog('Блокиратор активирован: Дилер пропустит следующий ход.');
    setPhase('ДИЛЕР ЗАБЛОКИРОВАН', 'Его следующий ход будет пропущен.');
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
}

async function createOnlineRoom() {
  setRoomStatus('Подключаемся к серверу...');
  const result = await requestSocket('room:create', { name: 'Оператор' });
  if (!result.ok) {
    setRoomStatus(result.error || 'Не удалось создать комнату.', true);
    return;
  }
  onlineRoomCode = result.code;
  onlineSeat = result.seat;
  onlineIsHost = true;
  saveRoomSession({ code: result.code, token: result.token });
  roomSocketReady = true;
  showRoomLobby();
  setRoomStatus('Комната создана. Отправь код другу и дождись его подключения.');
}

async function joinOnlineRoom() {
  const input = document.querySelector('#roomCodeInput');
  const code = (input?.value || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) {
    setRoomStatus('Введи шестизначный код комнаты.', true);
    input?.focus();
    return;
  }
  setRoomStatus('Ищем комнату...');
  const result = await requestSocket('room:join', { code, name: 'Оператор' });
  if (!result.ok) {
    setRoomStatus(result.error || 'Не удалось войти в комнату.', true);
    return;
  }
  onlineRoomCode = result.code;
  onlineSeat = result.seat;
  onlineIsHost = false;
  saveRoomSession({ code: result.code, token: result.token });
  roomSocketReady = true;
  showRoomLobby();
  setRoomStatus('Подключение успешно. Ожидаем, пока создатель начнёт матч.');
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
    const name = player ? player.name : (index === 0 ? 'Создатель' : 'Второй игрок');
    const state = player ? (player.connected ? 'подключён' : 'переподключается...') : 'ожидается';
    row.textContent = `${index + 1}. ${name} · ${state}`;
    roomMembersEl.append(row);
  });
  hostStartBtn.style.display = data.isHost ? '' : 'none';
  hostStartBtn.disabled = !data.canStart;
  if (data.isHost) {
    setRoomStatus(data.canStart ? 'Оба игрока на месте. Можно начинать.' : 'Комната готова. Отправь код второму игроку.');
  } else {
    setRoomStatus(data.players[0]?.connected ? 'Ты в комнате. Ожидаем старта от создателя.' : 'Создатель комнаты переподключается...');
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
  onlinePhase = data.phase;
  onlineSeat = data.playerIndex;
  started = data.phase !== 'waiting';
  gameOver = data.phase === 'over';
  busy = data.phase !== 'playing' || data.turn !== onlineSeat || !data.opponent.connected;
  round = data.round;
  playerHp = data.self.hp;
  dealerHp = data.opponent.hp;
  playerMaxHp = data.self.maxHp;
  dealerMaxHp = data.opponent.maxHp;
  playerTools = data.self.tools.slice();
  dealerTools = [];
  playerBoost = data.self.boost;
  turn = data.turn === onlineSeat ? 'player' : 'dealer';
  currentKnown = data.knownCurrent;
  opponentLabel.textContent = (data.opponent.name || 'СОПЕРНИК').toUpperCase();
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
    setPhase('ЗАПОМНИ РАСКЛАД', `${charges.length} заряд(ов) · через 3 секунды они перемешаются.`);
    return;
  }

  if (chargeRow.classList.contains('visible')) hideChargeRow();
  if (data.phase === 'playing') {
    charges = Array(data.remaining).fill(null);
    chargeIndex = 0;
    showToolsOnTable();
    if (!data.opponent.connected) {
      clearActionButtons();
      setPhase('СОПЕРНИК ОТКЛЮЧЁН', 'Ожидаем переподключение до 60 секунд.');
      return;
    }
    if (turn === 'player') {
      setControlsForTurn();
      if (currentKnown !== null) setPhase(currentKnown ? 'КРАСНЫЙ ЗАРЯД' : 'ГОЛУБОЙ ЗАРЯД', 'Сканер раскрыл текущий заряд.');
    } else {
      clearActionButtons();
      setPhase('ХОД СОПЕРНИКА', `${data.opponent.name} принимает решение...`);
    }
    return;
  }

  if (data.phase === 'over') finishOnlineGame(data);
}

const startBtn = document.querySelector('#startBtn');
startBtn.addEventListener('click', async () => {
  ensureAudio();
  if (onlineRoomCode) await leaveOnlineRoom();
  onlineMode = false;
  opponentLabel.textContent = 'ДИЛЕР';
  startGame();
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
