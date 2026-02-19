import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';

// --- FIREBASE INITIALIZATION ---
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getDatabase, ref, onValue, onDisconnect, update as fbUpdate, push, set, remove } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

const firebaseConfig = {
    apiKey: "AIzaSyAkd34R17_n5k5Q38sqWJPiHV8Y4sJ0apc",
    authDomain: "fantasy-game-35d71.firebaseapp.com",
    databaseURL: "https://fantasy-game-35d71-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "fantasy-game-35d71",
    storageBucket: "fantasy-game-35d71.firebasestorage.app",
    messagingSenderId: "770469251556",
    appId: "1:770469251556:web:71a9b8c8abc0ed51855ff1",
    measurementId: "G-60HYLY5L19"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

const myId = "ID_" + Math.floor(Math.random() * 1000000);
const myUsername = "Player_" + Math.floor(Math.random() * 999);

let scene, camera, renderer, labelRenderer, playerGroup, character, controls;
let myCar = null, isDriving = false;
let worldMeshes = [];
let otherPlayers = new Map(), playerCars = new Map();
let isStarted = false;

const keys = { w: false, a: false, s: false, d: false, space: false };
let velocityY = 0;
const gravity = -0.015, jumpForce = 0.35, carSpeed = 0.6, walkSpeed = 0.18;
let isGrounded = false;

// ─── PLAYER STATS ────────────────────────────────────────────────────────────
let playerHealth = 100;
const playerMaxHealth = 100;
let playerOnline = 1; // will update from multiplayer count
const ray = new THREE.Raycaster();
const loader = new GLTFLoader();

// ─── MOBILE DETECTION ───────────────────────────────────────────────────────
const isMobile = /Android|iPhone|iPad|iPod|Touch/i.test(navigator.userAgent) || ('ontouchstart' in window);

// ─── JOYSTICK STATE ─────────────────────────────────────────────────────────
const joystick = {
    active: false,
    touchId: null,
    maxRadius: 50
};

// ─── TOUCH CAMERA STATE ─────────────────────────────────────────────────────
const touchCam = {
    active: false,
    touchId: null,
    lastX: 0,
    lastY: 0
};

// Manual camera spherical coords (used on mobile)
let camTheta = Math.PI / 6;   // horizontal angle around player
let camPhi   = Math.PI / 5;   // vertical angle
const camRadius = 25;
const CAM_SENSITIVITY = 0.006;

// ─── 15 MINUTE RESET LOGIC ──────────────────────────────────────────────────
const RESET_INTERVAL = 15 * 60 * 1000;

function startResetTimer() {
    const serverRef = ref(db, 'server_info/last_reset');
    onValue(serverRef, (snapshot) => {
        const lastReset = snapshot.val() || Date.now();
        const checkTimer = setInterval(() => {
            const timeLeft = RESET_INTERVAL - (Date.now() - lastReset);
            if (timeLeft <= 0)                          { clearInterval(checkTimer); triggerServerReset(); }
            else if (Math.abs(timeLeft - 300000) < 2000) sendSystemMessage("SERVER: Reset in 5 minutes!");
            else if (Math.abs(timeLeft - 60000)  < 2000) sendSystemMessage("SERVER: Reset in 1 minute!");
            else if (Math.abs(timeLeft - 10000)  < 2000) sendSystemMessage("SERVER: Reset in 10 seconds! Saving...");
        }, 5000);
    });
}

function sendSystemMessage(text) {
    const d = document.getElementById('chat-display');
    if (d) { d.innerHTML += `<div class="chat-msg" style="color:red"><b>${text}</b></div>`; d.scrollTop = d.scrollHeight; }
}

async function triggerServerReset() {
    await remove(ref(db, 'players'));
    await remove(ref(db, 'chat'));
    await set(ref(db, 'server_info/last_reset'), Date.now());
    window.location.reload();
}

// ─── LOADING SCREEN ──────────────────────────────────────────────────────────
function createLoadingScreen() {
    const loadingEl = document.createElement('div');
    loadingEl.id = 'loading-screen';
    loadingEl.innerHTML = `
        <div id="loading-inner">
            <div id="loading-logo">🌍</div>
            <div id="loading-title">Loading World...</div>
            <div id="loading-bar-wrap">
                <div id="loading-bar"></div>
            </div>
            <div id="loading-tip">Tip: Press <b>F</b> near the car to drive!</div>
        </div>
    `;
    document.body.appendChild(loadingEl);

    // Inject loading styles
    const style = document.createElement('style');
    style.textContent = `
        #loading-screen {
            position: fixed;
            inset: 0;
            background: linear-gradient(160deg, #0a0f2e 0%, #0d2157 50%, #0a3d62 100%);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 9999;
            transition: opacity 0.6s ease;
        }
        #loading-screen.fade-out {
            opacity: 0;
            pointer-events: none;
        }
        #loading-inner {
            text-align: center;
            color: #fff;
            font-family: 'Segoe UI', Arial, sans-serif;
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 18px;
        }
        #loading-logo {
            font-size: 72px;
            animation: floatBounce 2s ease-in-out infinite;
            filter: drop-shadow(0 0 24px rgba(100,180,255,0.7));
        }
        @keyframes floatBounce {
            0%, 100% { transform: translateY(0px) rotate(-5deg); }
            50%       { transform: translateY(-14px) rotate(5deg); }
        }
        #loading-title {
            font-size: clamp(20px, 5vw, 32px);
            font-weight: 800;
            letter-spacing: 2px;
            text-shadow: 0 0 20px rgba(100,180,255,0.8);
            color: #a8d8ff;
        }
        #loading-bar-wrap {
            width: clamp(220px, 50vw, 380px);
            height: 10px;
            background: rgba(255,255,255,0.12);
            border-radius: 99px;
            overflow: hidden;
            border: 1px solid rgba(255,255,255,0.2);
        }
        #loading-bar {
            height: 100%;
            width: 0%;
            background: linear-gradient(90deg, #4fc3f7, #81d4fa, #b3e5fc);
            border-radius: 99px;
            box-shadow: 0 0 12px rgba(79,195,247,0.8);
            transition: width 0.3s ease;
            animation: shimmer 1.5s infinite;
            background-size: 200% 100%;
        }
        @keyframes shimmer {
            0%   { background-position: 200% center; }
            100% { background-position: -200% center; }
        }
        #loading-tip {
            font-size: clamp(12px, 3vw, 15px);
            color: rgba(200,230,255,0.65);
            letter-spacing: 0.5px;
        }
        #loading-tip b { color: rgba(200,230,255,0.9); }
    `;
    document.head.appendChild(style);
    return loadingEl;
}

// Track how many of the key assets have loaded
let assetsTotal = 0;
let assetsLoaded = 0;
let loadingBarEl = null;

function trackAsset() {
    assetsLoaded++;
    const pct = Math.min(100, Math.round((assetsLoaded / assetsTotal) * 100));
    if (loadingBarEl) loadingBarEl.style.width = pct + '%';
    if (assetsLoaded >= assetsTotal) {
        // Small delay so bar visually hits 100% before fading
        setTimeout(hideLoadingScreen, 400);
    }
}

function hideLoadingScreen() {
    isStarted = true;
    const chat = document.getElementById('chat-container');
    if (chat) chat.style.display = 'block';
    const ls = document.getElementById('loading-screen');
    if (ls) {
        ls.classList.add('fade-out');
        setTimeout(() => ls.remove(), 650);
    }
    buildPlayerBar();
    startResetTimer();
}

// ─── PLAYER BAR ───────────────────────────────────────────────────────────────
function buildPlayerBar() {
    // Styles
    const style = document.createElement('style');
    style.textContent = `
        #player-bar {
            position: fixed;
            top: 16px;
            right: 16px;
            z-index: 500;
            display: flex;
            flex-direction: column;
            align-items: flex-end;
            gap: 8px;
            pointer-events: none;
            font-family: 'Segoe UI', Arial, sans-serif;
        }

        /* ── Name card ── */
        #pb-card {
            display: flex;
            align-items: center;
            gap: 10px;
            background: rgba(10, 15, 46, 0.72);
            border: 1px solid rgba(255,255,255,0.18);
            border-radius: 14px;
            padding: 8px 14px 8px 10px;
            backdrop-filter: blur(10px);
            box-shadow: 0 4px 24px rgba(0,0,0,0.45);
        }
        #pb-avatar {
            width: 36px;
            height: 36px;
            border-radius: 50%;
            background: linear-gradient(135deg, #4fc3f7, #0288d1);
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 18px;
            flex-shrink: 0;
            box-shadow: 0 0 10px rgba(79,195,247,0.5);
        }
        #pb-info {
            display: flex;
            flex-direction: column;
            gap: 1px;
        }
        #pb-name {
            color: #e0f4ff;
            font-size: clamp(11px, 2.5vw, 14px);
            font-weight: 700;
            letter-spacing: 0.5px;
            white-space: nowrap;
        }
        #pb-status {
            color: rgba(160,210,255,0.7);
            font-size: clamp(9px, 2vw, 11px);
            font-weight: 500;
            letter-spacing: 0.3px;
        }
        #pb-status.driving { color: #ffd54f; }

        /* ── Health bar ── */
        #pb-health-wrap {
            width: 100%;
            min-width: 160px;
            background: rgba(10,15,46,0.72);
            border: 1px solid rgba(255,255,255,0.15);
            border-radius: 10px;
            padding: 7px 12px;
            backdrop-filter: blur(10px);
            box-shadow: 0 4px 24px rgba(0,0,0,0.4);
        }
        #pb-health-label {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 5px;
        }
        #pb-health-label span:first-child {
            color: rgba(160,210,255,0.75);
            font-size: 10px;
            font-weight: 700;
            letter-spacing: 1px;
            text-transform: uppercase;
        }
        #pb-health-val {
            color: #a5d6a7;
            font-size: 11px;
            font-weight: 800;
        }
        #pb-health-track {
            width: 100%;
            height: 8px;
            background: rgba(255,255,255,0.1);
            border-radius: 99px;
            overflow: hidden;
        }
        #pb-health-fill {
            height: 100%;
            width: 100%;
            background: linear-gradient(90deg, #66bb6a, #a5d6a7);
            border-radius: 99px;
            box-shadow: 0 0 8px rgba(102,187,106,0.6);
            transition: width 0.4s ease, background 0.4s ease;
        }

        /* ── Online badge ── */
        #pb-online {
            display: flex;
            align-items: center;
            gap: 6px;
            background: rgba(10,15,46,0.72);
            border: 1px solid rgba(255,255,255,0.13);
            border-radius: 99px;
            padding: 5px 12px;
            backdrop-filter: blur(10px);
            box-shadow: 0 4px 16px rgba(0,0,0,0.35);
        }
        #pb-dot {
            width: 8px; height: 8px;
            border-radius: 50%;
            background: #69f0ae;
            box-shadow: 0 0 6px #69f0ae;
            animation: dotPulse 2s ease-in-out infinite;
        }
        @keyframes dotPulse {
            0%,100% { opacity: 1; transform: scale(1); }
            50%      { opacity: 0.5; transform: scale(0.7); }
        }
        #pb-online-text {
            color: rgba(200,240,220,0.85);
            font-size: clamp(10px, 2vw, 12px);
            font-weight: 600;
            letter-spacing: 0.3px;
        }

        /* Mobile tweaks */
        @media (max-width: 480px) {
            #player-bar { top: 10px; right: 10px; gap: 6px; }
            #pb-card    { padding: 6px 10px 6px 8px; border-radius: 10px; }
            #pb-avatar  { width: 30px; height: 30px; font-size: 15px; }
        }
    `;
    document.head.appendChild(style);

    // Pick a random emoji avatar
    const avatars = ['🧑','👦','👧','🧔','👩','🧑‍🦱','🧑‍🦰','🧑‍🦳'];
    const avatar = avatars[Math.floor(Math.random() * avatars.length)];

    // Build DOM
    const bar = document.createElement('div'); bar.id = 'player-bar';
    bar.innerHTML = `
        <div id="pb-card">
            <div id="pb-avatar">${avatar}</div>
            <div id="pb-info">
                <div id="pb-name">${myUsername}</div>
                <div id="pb-status">🟢 On Foot</div>
            </div>
        </div>
        <div id="pb-health-wrap">
            <div id="pb-health-label">
                <span>❤️ Health</span>
                <span id="pb-health-val">100 / 100</span>
            </div>
            <div id="pb-health-track">
                <div id="pb-health-fill"></div>
            </div>
        </div>
        <div id="pb-online">
            <div id="pb-dot"></div>
            <span id="pb-online-text">1 Online</span>
        </div>
    `;
    document.body.appendChild(bar);
}

// Called each frame to keep the bar in sync
function updatePlayerBar() {
    const fill   = document.getElementById('pb-health-fill');
    const val    = document.getElementById('pb-health-val');
    const status = document.getElementById('pb-status');
    const onlineTxt = document.getElementById('pb-online-text');
    if (!fill) return;

    // Health bar
    const pct = Math.max(0, Math.min(100, (playerHealth / playerMaxHealth) * 100));
    fill.style.width = pct + '%';
    val.textContent  = `${Math.round(playerHealth)} / ${playerMaxHealth}`;

    // Color shifts: green → yellow → red
    if (pct > 60) {
        fill.style.background = 'linear-gradient(90deg, #66bb6a, #a5d6a7)';
        fill.style.boxShadow  = '0 0 8px rgba(102,187,106,0.6)';
    } else if (pct > 30) {
        fill.style.background = 'linear-gradient(90deg, #ffa726, #ffcc80)';
        fill.style.boxShadow  = '0 0 8px rgba(255,167,38,0.6)';
    } else {
        fill.style.background = 'linear-gradient(90deg, #ef5350, #ff8a80)';
        fill.style.boxShadow  = '0 0 8px rgba(239,83,80,0.7)';
    }

    // Driving status
    if (isDriving) {
        status.textContent = '🚗 Driving';
        status.className   = 'driving';
    } else {
        status.textContent = '🟢 On Foot';
        status.className   = '';
    }

    // Online count = other players + self
    const count = otherPlayers.size + 1;
    onlineTxt.textContent = count === 1 ? '1 Online' : `${count} Online`;
}

// ─── START ───────────────────────────────────────────────────────────────────
document.getElementById('start-btn').onclick = () => {
    document.getElementById('overlay').style.display = 'none';
    const ls = createLoadingScreen();
    loadingBarEl = document.getElementById('loading-bar');
    init();
    animate();
};

// ─── INIT ────────────────────────────────────────────────────────────────────
function init() {
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x87ceeb);

    camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 5000);
    camera.position.set(0, 15, 25);

    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    document.body.appendChild(renderer.domElement);

    labelRenderer = new CSS2DRenderer();
    labelRenderer.setSize(window.innerWidth, window.innerHeight);
    labelRenderer.domElement.style.position = 'absolute';
    labelRenderer.domElement.style.top = '0px';
    labelRenderer.domElement.style.pointerEvents = 'none';
    document.body.appendChild(labelRenderer.domElement);

    // OrbitControls used only on desktop
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    if (isMobile) controls.enabled = false;

    scene.add(new THREE.AmbientLight(0xffffff, 0.7));
    const sun = new THREE.DirectionalLight(0xffffff, 1.0);
    sun.position.set(50, 100, 50);
    scene.add(sun);

    playerGroup = new THREE.Group();
    playerGroup.position.set(0, 10, 5);
    scene.add(playerGroup);

    // 4 assets to track: world, island2, character, car
    assetsTotal = 4;
    assetsLoaded = 0;

    loader.load('world.glb', (gltf) => {
        gltf.scene.scale.setScalar(0.2);
        scene.add(gltf.scene);
        gltf.scene.traverse(c => { if (c.isMesh) worldMeshes.push(c); });
        trackAsset(); // world done
        loader.load('island2.glb', (g2) => {
            g2.scene.position.set(0, 0, -150);
            g2.scene.scale.setScalar(0.2);
            scene.add(g2.scene);
            g2.scene.traverse(c => { if (c.isMesh) worldMeshes.push(c); });
            trackAsset(); // island2 done
        });
    });

    const bridge = new THREE.Mesh(
        new THREE.BoxGeometry(12, 0.8, 140),
        new THREE.MeshPhongMaterial({ color: 0x333333 })
    );
    bridge.position.set(0, -0.4, -75);
    scene.add(bridge);
    worldMeshes.push(bridge);

    loader.load('character.glb', (g) => {
        character = g.scene;
        playerGroup.add(character);
        trackAsset(); // character done
    });
    loader.load('car.glb', (g) => {
        myCar = g.scene;
        myCar.scale.setScalar(0.5);
        myCar.position.set(0, 2, -10);
        scene.add(myCar);
        trackAsset(); // car done
    });

    setupMultiplayer();
    setupChat();

    if (isMobile) {
        injectMobileStyles();
        buildMobileUI();
        setupTouchControls();
    }

    window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
        labelRenderer.setSize(window.innerWidth, window.innerHeight);
    });
}

// ─── MOBILE STYLES ───────────────────────────────────────────────────────────
function injectMobileStyles() {
    const style = document.createElement('style');
    style.textContent = `
        /* Prevent default touch behaviours on the canvas */
        canvas { touch-action: none; }

        /* ── Joystick ── */
        #joystick-zone {
            position: fixed;
            bottom: 28px;
            left: 28px;
            width: 130px;
            height: 130px;
            z-index: 1000;
            touch-action: none;
            user-select: none;
        }
        #joystick-base {
            width: 130px;
            height: 130px;
            border-radius: 50%;
            background: rgba(255,255,255,0.12);
            border: 2.5px solid rgba(255,255,255,0.45);
            backdrop-filter: blur(6px);
            box-sizing: border-box;
            position: relative;
        }
        #joystick-knob {
            position: absolute;
            width: 52px;
            height: 52px;
            border-radius: 50%;
            background: radial-gradient(circle at 35% 35%, rgba(255,255,255,0.95), rgba(180,220,255,0.8));
            border: 2.5px solid rgba(255,255,255,0.9);
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            box-shadow: 0 4px 18px rgba(0,0,0,0.35);
            pointer-events: none;
            transition: transform 0.05s;
        }

        /* ── Jump button ── */
        #jump-btn {
            position: fixed;
            bottom: 50px;
            right: 28px;
            width: 70px;
            height: 70px;
            border-radius: 50%;
            background: rgba(80,160,255,0.78);
            border: 2.5px solid rgba(255,255,255,0.75);
            color: #fff;
            font-size: 11px;
            font-weight: 800;
            letter-spacing: 0.5px;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 2px;
            z-index: 1000;
            touch-action: none;
            user-select: none;
            box-shadow: 0 4px 18px rgba(0,0,0,0.35);
            backdrop-filter: blur(6px);
            cursor: pointer;
        }
        #jump-btn span { font-size: 20px; line-height: 1; }

        /* ── Drive button ── */
        #drive-btn {
            position: fixed;
            bottom: 138px;
            right: 28px;
            min-width: 90px;
            padding: 13px 18px;
            border-radius: 28px;
            background: linear-gradient(135deg, rgba(255,190,30,0.95), rgba(255,130,0,0.9));
            border: 2.5px solid rgba(255,255,255,0.8);
            color: #fff;
            font-size: 14px;
            font-weight: 800;
            letter-spacing: 0.8px;
            display: none;
            align-items: center;
            justify-content: center;
            gap: 6px;
            z-index: 1000;
            touch-action: none;
            user-select: none;
            box-shadow: 0 5px 22px rgba(255,140,0,0.5);
            backdrop-filter: blur(6px);
            cursor: pointer;
            animation: drivePopIn 0.22s cubic-bezier(0.34,1.56,0.64,1);
        }
        @keyframes drivePopIn {
            from { transform: scale(0.4) translateY(20px); opacity: 0; }
            to   { transform: scale(1)   translateY(0);    opacity: 1; }
        }
        #drive-btn.visible { display: flex; }

        /* ── Mobile chat tweaks ── */
        #chat-container {
            max-width: min(300px, calc(100vw - 20px)) !important;
            top: 10px !important;
            right: 10px !important;
            font-size: 12px !important;
        }
    `;
    document.head.appendChild(style);
}

// ─── BUILD MOBILE UI ELEMENTS ────────────────────────────────────────────────
function buildMobileUI() {
    // Joystick
    const zone = document.createElement('div'); zone.id = 'joystick-zone';
    const base = document.createElement('div'); base.id = 'joystick-base';
    const knob = document.createElement('div'); knob.id = 'joystick-knob';
    base.appendChild(knob);
    zone.appendChild(base);
    document.body.appendChild(zone);

    // Jump button
    const jumpBtn = document.createElement('div'); jumpBtn.id = 'jump-btn';
    jumpBtn.innerHTML = '<span>⬆</span>JUMP';
    document.body.appendChild(jumpBtn);
    jumpBtn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        if (!isDriving && isGrounded) {
            velocityY = jumpForce;
            isGrounded = false;
        }
    }, { passive: false });

    // Drive button (hidden until in range)
    const driveBtn = document.createElement('div'); driveBtn.id = 'drive-btn';
    driveBtn.innerHTML = '🚗 DRIVE';
    document.body.appendChild(driveBtn);
    driveBtn.addEventListener('touchstart', (e) => { e.preventDefault(); toggleDriving(); }, { passive: false });
}

// ─── TOUCH CONTROLS ──────────────────────────────────────────────────────────
function setupTouchControls() {
    const zone = document.getElementById('joystick-zone');
    const knob = document.getElementById('joystick-knob');
    const BASE_RADIUS = 65; // half of 130px zone width

    // Joystick: touchstart
    zone.addEventListener('touchstart', (e) => {
        e.preventDefault();
        if (joystick.active) return;
        const t = e.changedTouches[0];
        const rect = zone.getBoundingClientRect();
        joystick.touchId = t.identifier;
        joystick.active  = true;
        joystick.baseX   = rect.left + BASE_RADIUS;
        joystick.baseY   = rect.top  + BASE_RADIUS;
    }, { passive: false });

    // Global touchmove — handle both joystick + camera in one listener
    window.addEventListener('touchmove', (e) => {
        e.preventDefault();
        for (const t of e.changedTouches) {
            // ── Joystick movement
            if (joystick.active && t.identifier === joystick.touchId) {
                let dx = t.clientX - joystick.baseX;
                let dy = t.clientY - joystick.baseY;
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (dist > joystick.maxRadius) {
                    dx = (dx / dist) * joystick.maxRadius;
                    dy = (dy / dist) * joystick.maxRadius;
                }
                // Move knob visually
                knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
                // Map to virtual keys (with small deadzone)
                const dead = 10;
                keys.w = dy < -dead;
                keys.s = dy > dead;
                keys.a = dx < -dead;
                keys.d = dx > dead;
            }

            // ── Camera rotation
            if (touchCam.active && t.identifier === touchCam.touchId) {
                const ddx = t.clientX - touchCam.lastX;
                const ddy = t.clientY - touchCam.lastY;
                touchCam.lastX = t.clientX;
                touchCam.lastY = t.clientY;
                camTheta -= ddx * CAM_SENSITIVITY;
                camPhi   -= ddy * CAM_SENSITIVITY;
                // Clamp vertical so camera never flips under ground
                camPhi = Math.max(0.1, Math.min(Math.PI / 2.1, camPhi));
            }
        }
    }, { passive: false });

    // Global touchend
    window.addEventListener('touchend', (e) => {
        for (const t of e.changedTouches) {
            if (joystick.active && t.identifier === joystick.touchId) {
                joystick.active  = false;
                joystick.touchId = null;
                knob.style.transform = 'translate(-50%, -50%)';
                keys.w = keys.a = keys.s = keys.d = false;
            }
            if (touchCam.active && t.identifier === touchCam.touchId) {
                touchCam.active  = false;
                touchCam.touchId = null;
            }
        }
    }, { passive: false });

    // Camera drag starts on the right portion of the canvas
    renderer.domElement.addEventListener('touchstart', (e) => {
        for (const t of e.changedTouches) {
            const isRight   = t.clientX > window.innerWidth * 0.38;
            const isAboveUI = t.clientY < window.innerHeight - 165;
            if (isRight && isAboveUI && !touchCam.active) {
                touchCam.active  = true;
                touchCam.touchId = t.identifier;
                touchCam.lastX   = t.clientX;
                touchCam.lastY   = t.clientY;
            }
        }
    }, { passive: true });
}

// ─── MOBILE CAMERA UPDATE ────────────────────────────────────────────────────
function updateMobileCamera() {
    if (!playerGroup) return;
    const px = playerGroup.position.x;
    const py = playerGroup.position.y;
    const pz = playerGroup.position.z;
    camera.position.set(
        px + camRadius * Math.sin(camTheta) * Math.cos(camPhi),
        py + camRadius * Math.sin(camPhi) + 2,
        pz + camRadius * Math.cos(camTheta) * Math.cos(camPhi)
    );
    camera.lookAt(px, py + 2, pz);
}

// ─── DRIVE BUTTON VISIBILITY ─────────────────────────────────────────────────
function updateDriveButton() {
    const btn = document.getElementById('drive-btn');
    if (!btn || !myCar) return;
    const nearCar = playerGroup.position.distanceTo(myCar.position) < 10;
    if (isDriving) {
        btn.classList.add('visible');
        btn.innerHTML = '🚪 EXIT';
    } else if (nearCar) {
        btn.classList.add('visible');
        btn.innerHTML = '🚗 DRIVE';
    } else {
        btn.classList.remove('visible');
    }
}

// ─── MULTIPLAYER ─────────────────────────────────────────────────────────────
function setupMultiplayer() {
    onDisconnect(ref(db, 'players/' + myId)).remove();
    onValue(ref(db, 'players/'), (snapshot) => {
        const data = snapshot.val() || {};
        const activeIds = Object.keys(data);

        for (const [id, obj] of otherPlayers) {
            if (!activeIds.includes(id)) { scene.remove(obj); otherPlayers.delete(id); }
        }
        for (const [id, car] of playerCars) {
            if (!activeIds.includes(id)) { scene.remove(car); playerCars.delete(id); }
        }

        activeIds.forEach(id => {
            if (id === myId) return;
            const p = data[id];
            if (!otherPlayers.has(id)) {
                const ghost = new THREE.Group();
                scene.add(ghost);
                otherPlayers.set(id, ghost);
                loader.load('character.glb', (g) => ghost.add(g.scene));
                const remoteCar = new THREE.Group();
                scene.add(remoteCar);
                playerCars.set(id, remoteCar);
                loader.load('car.glb', (g) => { g.scene.scale.setScalar(0.5); remoteCar.add(g.scene); });
            } else {
                const ghost = otherPlayers.get(id);
                const car   = playerCars.get(id);
                if (p.isDriving && car) {
                    car.position.lerp(new THREE.Vector3(p.x, p.y, p.z), 0.2);
                    car.rotation.y = p.ry;
                    ghost.visible = false; car.visible = true;
                } else if (ghost) {
                    ghost.position.lerp(new THREE.Vector3(p.x, p.y, p.z), 0.2);
                    ghost.rotation.y = p.ry;
                    ghost.visible = true;
                    if (car) { car.position.set(p.cx, p.cy, p.cz); car.rotation.y = p.cry; }
                }
            }
        });
    });
}

// ─── KEYBOARD INPUT (desktop) ────────────────────────────────────────────────
window.addEventListener('keydown', (e) => {
    if (document.activeElement.tagName === 'INPUT') return;
    if (e.code === 'Space') keys.space = true;
    const key = e.key.toLowerCase();
    if (key === 'f') toggleDriving();
    if (key in keys) keys[key] = true;
});
window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') keys.space = false;
    const key = e.key.toLowerCase();
    if (key in keys) keys[key] = false;
});

function toggleDriving() {
    if (!myCar || !character) return;
    if (!isDriving && playerGroup.position.distanceTo(myCar.position) < 10) {
        isDriving = true;
        character.visible = false;
    } else if (isDriving) {
        isDriving = false;
        character.visible = true;
        playerGroup.position.y += 2;
        velocityY = 0;
    }
}

// ─── MAIN UPDATE ─────────────────────────────────────────────────────────────
function update() {
    if (!isStarted) return;

    const target = (isDriving && myCar) ? myCar : playerGroup;
    const speed  = isDriving ? carSpeed : walkSpeed;

    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);
    camDir.y = 0; camDir.normalize();
    const camRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), camDir);

    const move = new THREE.Vector3();
    if (keys.w) move.add(camDir);
    if (keys.s) move.sub(camDir);
    if (keys.a) move.add(camRight);
    if (keys.d) move.sub(camRight);

    if (move.length() > 0) {
        move.normalize();
        const targetRot = Math.atan2(move.x, move.z);
        let diff = targetRot - target.rotation.y;
        while (diff < -Math.PI) diff += Math.PI * 2;
        while (diff >  Math.PI) diff -= Math.PI * 2;
        target.rotation.y += diff * 0.15;
        target.position.addScaledVector(move, speed);
    }

    if (keys.space && isGrounded && !isDriving) {
        velocityY = jumpForce;
        isGrounded = false;
    }

    ray.set(new THREE.Vector3(target.position.x, target.position.y + 1.5, target.position.z), new THREE.Vector3(0, -1, 0));
    const hits = ray.intersectObjects(worldMeshes);
    if (hits.length > 0) {
        const gY = hits[0].point.y;
        if (target.position.y <= gY + 0.6) {
            target.position.y = gY;
            velocityY = 0;
            isGrounded = true;
        } else { isGrounded = false; }
    } else { isGrounded = false; }

    if (!isGrounded) {
        if (!isDriving) {
            velocityY += gravity;
            target.position.y += velocityY;
        } else {
            target.position.y = THREE.MathUtils.lerp(target.position.y, -0.4, 0.05);
        }
    }

    if (target.position.y < -30) target.position.set(0, 20, 5);
    if (isDriving && myCar) playerGroup.position.copy(myCar.position);

    fbUpdate(ref(db, 'players/' + myId), {
        x: target.position.x, y: target.position.y, z: target.position.z,
        ry: target.rotation.y, isDriving,
        cx: myCar ? myCar.position.x : 0,
        cy: myCar ? myCar.position.y : 0,
        cz: myCar ? myCar.position.z : 0,
        cry: myCar ? myCar.rotation.y : 0
    });

    // Camera & drive button
    if (isMobile) {
        updateMobileCamera();
        updateDriveButton();
    } else {
        controls.target.copy(playerGroup.position).add(new THREE.Vector3(0, 1.5, 0));
        controls.update();
    }

    // Player HUD bar
    updatePlayerBar();
}

function animate() {
    requestAnimationFrame(animate);
    update();
    renderer.render(scene, camera);
    if (labelRenderer) labelRenderer.render(scene, camera);
}

// ─── CHAT ─────────────────────────────────────────────────────────────────────
function setupChat() {
    const input   = document.getElementById('chat-input');
    const display = document.getElementById('chat-display');
    if (!input || !display) return;
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && input.value.trim() !== '') {
            push(ref(db, 'chat'), { user: myUsername, text: input.value });
            input.value = '';
            input.blur();
        }
    });
    onValue(ref(db, 'chat'), (s) => {
        display.innerHTML = '';
        const d = s.val() || {};
        Object.values(d).slice(-10).forEach(m => {
            display.innerHTML += `<div class="chat-msg"><b>${m.user}:</b> ${m.text}</div>`;
        });
        display.scrollTop = display.scrollHeight;
    });
}
