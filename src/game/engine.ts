import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CSM } from 'three/addons/csm/CSM.js';
import {
  PHYSICS,
  createInitialPlayerState,
  horizontalSpeed,
  stepPlayerPhysics,
  type MovementInput,
  type PlayerPhysicsState,
} from './physics';
import {
  WEAPONS,
  applyWeaponRecoil,
  computeHitDamage,
  createRecoilState,
  filterRawMouseDelta,
  horizontalToVerticalFov,
  mouseDeltaToRadians,
  stepRecoilSpring,
  type RecoilSpringState,
} from './weapons';
import {
  computeAccuracyPct,
  computeAvgTtkMs,
  computeKpm,
  createSessionMetrics,
  loadBestScores,
  recordHit,
  recordShotFired,
  recordShotMiss,
  saveBestScore,
  type SessionMetrics,
} from './metrics';
import { buildBrutalistArena, type BuiltArena } from './levelBuilder';
import { buildWeaponArsenal, type WeaponArsenal } from './weaponModels';
import { buildParkourCourse, type BuiltParkourCourse } from './parkourCourse';
import { PARKOUR_START_SPAWN, ParkourRunController } from './parkour';
import { buildDuelArenaScene, type BuiltDuelArena } from './duelArena';
import { pickDistantSpawnPair } from './duelArenaData';
import {
  OnlineDuelClient,
  SnapshotInterpolator,
  computeDuelZoneDamage,
  type MatchEventPayload,
  type RemoteHitEvent,
  type RemotePoseSnapshot,
  type RemoteShotEvent,
} from './onlineDuelNet';
import { RemoteDuelistRig } from './remotePlayer';
import { TargetManager } from './targets';
import { SoundEngine } from './audio';
import { BreakcoreMusicEngine, type MusicTrackId } from './breakcoreMusic';
import { VolumetricAtmosphere } from './atmosphere';
import { GpuVfxSystem } from './vfx';
import { PostProcessPipeline } from './postProcess';
import {
  LIGHTING_PRESETS,
  kelvinToRgb,
  lumensToPointIntensity,
  luxToThreeIntensity,
  type GraphicsConfig,
} from './graphicsConfig';
import {
  SCENARIOS,
  createInactiveOnlineDuelSnapshot,
  type DamagePopup,
  type GamePhase,
  type HitZone,
  type HudSnapshot,
  type OnlineDuelHudSnapshot,
  type RoundsToWinOption,
  type ScenarioId,
  type SettingsConfig,
  type WeaponId,
} from './types';

interface ParticleSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  scale: number;
  life: number;
  maxLife: number;
}

interface BeamTracer {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface WorldDamagePopup {
  id: number;
  amount: number;
  isHeadshot: boolean;
  worldPos: THREE.Vector3;
  velY: number;
  age: number;
  maxAge: number;
}

const MAX_PARTICLES = 220;
const DUEL_TARGET_KILLS = 12;

export class KinetaEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private isSoftwareGl: boolean;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private vmScene: THREE.Scene;
  private vmCamera: THREE.PerspectiveCamera;
  private vmRoot: THREE.Group;
  private weaponArsenal: WeaponArsenal;
  private viewmodels: Record<WeaponId, THREE.Group>;
  private arena: BuiltArena;
  private parkourCourse: BuiltParkourCourse;
  private parkour: ParkourRunController;
  private duelArena: BuiltDuelArena | null = null;
  private remoteRig: RemoteDuelistRig | null = null;
  private duelNet: OnlineDuelClient | null = null;
  private remoteInterp = new SnapshotInterpolator(85, 90);
  private onlineDuel: OnlineDuelHudSnapshot = createInactiveOnlineDuelSnapshot();
  private duelPhaseTimer = 0;
  private lastPoseSendMs = 0;
  private activeMusicTrack: MusicTrackId = 'concrete-static';
  private targets: TargetManager;
  private sound: SoundEngine;
  private music: BreakcoreMusicEngine;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private csm: CSM | null = null;
  private atmosphere: VolumetricAtmosphere;
  private vfx: GpuVfxSystem;
  private postProcess: PostProcessPipeline;
  private vhsJitterTimer = 0;

  // Pooled debris InstancedMesh (zero GC in loop)
  private particleMesh: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];
  private particleCursor = 0;
  private beams: BeamTracer[] = [];
  private beamGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);

  // World-space floating damage numbers
  private popups: WorldDamagePopup[] = [];
  private nextPopupId = 1;

  // Game State
  private phase: GamePhase = 'title';
  private scenario: ScenarioId = 'strafe-flick';
  private weapon: WeaponId = 'revolver';
  private settings: SettingsConfig;
  private graphics: GraphicsConfig;
  private player: PlayerPhysicsState;
  private recoil: RecoilSpringState = createRecoilState();
  private metrics: SessionMetrics;
  private bestScores: Record<ScenarioId, number>;
  private timeRemaining: number = SCENARIOS['strafe-flick'].durationSeconds;
  private simTimeSec = 0;
  private worldElapsedSec = 0;
  private prevYaw = 0;
  private fireCooldown = 0;
  private hitstopTimer = 0;
  private trauma = 0;
  private playerHp = 100;
  private readonly maxPlayerHp = 100;
  private damageFlash = 0;
  private hitmarkerTimer = 0;
  private hitmarkerCrit = false;
  private hitmarkerKill = false;
  private outcome: 'none' | 'victory' | 'defeat' | 'complete' = 'none';
  private titleOrbitAngle = 0.42;
  private weaponBobPhase = 0;
  private lastHudPushTime = 0;

  // Input state (edge-triggered + held)
  private keys = new Set<string>();
  private justPressed = new Set<string>();
  private mouseDown = false;
  private mouseJustPressed = false;
  private pointerLocked = false;
  private pointerLockedAtMs = 0;
  private lastRawPointerMs = -1000;
  private isDraggingLook = false;
  private lastDragX = 0;
  private lastDragY = 0;

  // Callbacks & Loop Control
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private onVhsToggle?: (enabled: boolean) => void;
  private onFullscreenChange?: (isFullscreen: boolean) => void;
  private frameId = 0;
  private lastFrameMs = 0;
  private disposed = false;

  // Pre-allocated scratch math objects (zero GC)
  private _raycaster = new THREE.Raycaster();
  private _centerNdc = new THREE.Vector2(0, 0);
  private _dummyMat = new THREE.Matrix4();
  private _dummyQuat = new THREE.Quaternion();
  private _dummyScale = new THREE.Vector3();
  private _color = new THREE.Color();
  private _vecA = new THREE.Vector3();
  private _vecB = new THREE.Vector3();
  private _vecC = new THREE.Vector3();
  private _upAxis = new THREE.Vector3(0, 1, 0);
  private _euler = new THREE.Euler(0, 0, 0, 'YXZ');

  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    initialSettings: SettingsConfig,
    initialGraphics: GraphicsConfig,
    onHudUpdate: (snapshot: HudSnapshot) => void,
    onVhsToggle?: (enabled: boolean) => void,
    onFullscreenChange?: (isFullscreen: boolean) => void
  ) {
    this.container = container;
    this.settings = { ...initialSettings };
    this.graphics = { ...initialGraphics };
    this.onHudUpdate = onHudUpdate;
    this.onVhsToggle = onVhsToggle;
    this.onFullscreenChange = onFullscreenChange;
    this.bestScores = loadBestScores();
    this.sound = new SoundEngine();
    this.sound.setVolume(initialSettings.volume, initialSettings.muted);
    this.music = new BreakcoreMusicEngine();
    this.music.setEnabled(initialSettings.musicEnabled);
    this.music.setVolume(initialSettings.musicVolume);
    this.music.setTrackSelection(initialSettings.musicTrack);
    this.activeMusicTrack = this.music.getActiveTrack();
    this.music.setOnTrackChange((trackId) => {
      this.activeMusicTrack = trackId;
      this.pushHudSnapshot(true);
    });
    this.parkour = new ParkourRunController();
    this.parkour.setModes(initialSettings.parkourPracticeMode, initialSettings.parkourGhostEnabled);

    // 1. Detect Software WebGL (SwiftShader / llvmpipe) strictly for rendering cost
    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    // 2. Renderer configuration (sRGB + HDR ACES/AgX tone mapping)
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping =
      this.graphics.toneMapping === 'AgX' ? THREE.AgXToneMapping : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && this.graphics.preset !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.autoClear = false;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    // 3. World Scene + RoomEnvironment IBL
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xd9cbb8);
    this.scene.fog = new THREE.FogExp2(0xd4c9bc, 0.0085);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    pmrem.dispose();

    // 4. Main Camera (KovaaK's horizontal FOV converted cleanly to vertical FOV)
    const w = Math.max(container.clientWidth, 320);
    const h = Math.max(container.clientHeight, 240);
    const aspect = w / h;
    this.camera = new THREE.PerspectiveCamera(
      horizontalToVerticalFov(this.settings.horizontalFov, aspect),
      aspect,
      0.08,
      360
    );

    // Physically based lights (Kelvin color temperature & lux illuminance)
    this.hemiLight = new THREE.HemisphereLight(0xdce8f5, 0x454a52, 0.65);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1dc, 1.85);
    this.sunLight.position.set(24, 42, 22);
    this.sunLight.castShadow = false;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0x9bc4e8, 0.35);
    this.rimLight.position.set(-28, 18, -30);
    this.scene.add(this.rimLight);

    // 5. Build Brutalist Arena & Dedicated Brutalist Run Parkour Course (shared STRAFTAT PBR textures)
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.arena = buildBrutalistArena(maxAniso, !this.isSoftwareGl, this.isSoftwareGl);
    this.scene.add(this.arena.group);
    this.parkourCourse = buildParkourCourse(this.arena.textures, !this.isSoftwareGl);
    this.scene.add(this.parkourCourse.group);

    // 6. Independent Weapon Viewmodel Scene & Fixed-FOV Camera (bespoke per-weapon PBR materials & textures)
    this.vmScene = new THREE.Scene();
    this.vmScene.environment = this.envRT.texture;
    this.vmScene.add(new THREE.HemisphereLight(0xeef5ff, 0x3b4048, 0.95));
    const vmKey = new THREE.DirectionalLight(0xfff3e0, 1.65);
    vmKey.position.set(3, 5, 4);
    this.vmScene.add(vmKey);
    const vmRim = new THREE.DirectionalLight(0x9ecaff, 0.85);
    vmRim.position.set(-3, 2.5, -2.5);
    this.vmScene.add(vmRim);

    this.vmCamera = new THREE.PerspectiveCamera(62, aspect, 0.02, 10);
    this.vmRoot = new THREE.Group();
    this.vmRoot.position.set(0.25, -0.18, -0.48);
    this.vmScene.add(this.vmRoot);

    this.weaponArsenal = buildWeaponArsenal(maxAniso);
    this.viewmodels = this.weaponArsenal.models;
    this.vmRoot.add(this.viewmodels.revolver, this.viewmodels.railgun, this.viewmodels.smg);
    this.syncViewmodelVisibility();

    // Cascaded Shadow Maps (CSM) on hardware GPUs
    if (!this.isSoftwareGl) {
      this.csm = new CSM({
        maxFar: 82,
        cascades: 3,
        mode: 'practical',
        parent: this.scene,
        shadowMapSize: 1024,
        shadowBias: -0.0004,
        lightDirection: new THREE.Vector3(-0.45, -0.75, -0.48).normalize(),
        lightIntensity: 1.85,
        camera: this.camera,
      });
      this.csm.fade = true;
      this.csm.setupMaterial(this.arena.floorMaterial);
      for (const mat of this.arena.concreteMaterials) {
        this.csm.setupMaterial(mat);
      }
      for (const mat of this.parkourCourse.concreteMaterials) {
        this.csm.setupMaterial(mat);
      }
      this.sunLight.visible = false;
    }

    // Volumetric Atmosphere (Froxel fog slices + distance-clamped Mie god rays + overcast FBM cloud sky)
    this.atmosphere = new VolumetricAtmosphere(LIGHTING_PRESETS[this.graphics.lightingMode]);
    this.scene.add(this.atmosphere.group);

    // GPU Particle VFX (Rain, backlit dust, fire embers, flipbook smoke, heat shimmer)
    this.vfx = new GpuVfxSystem(this.arena.brazierPositions);
    this.vfx.setPixelRatio(this.renderer.getPixelRatio());
    this.scene.add(this.vfx.group);

    // Targets (with STRAFTAT weathered armor/metal textures + per-object motion blur streaks)
    this.targets = new TargetManager();
    this.targets.applyStrafatTextures(this.arena.textures);
    this.scene.add(this.targets.group);

    // HDR Post-Processing Pipeline (HalfFloat + Restrained Bloom + Peripheral Motion Blur + OutputPass)
    this.postProcess = new PostProcessPipeline(
      this.renderer,
      this.scene,
      this.camera,
      w,
      h,
      this.isSoftwareGl
    );

    // 7. Zero-GC Pooled Particle Shards InstancedMesh
    const shardGeo = new THREE.OctahedronGeometry(0.14, 0);
    const shardMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.35,
      metalness: 0.2,
    });
    this.particleMesh = new THREE.InstancedMesh(shardGeo, shardMat, MAX_PARTICLES);
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        scale: 0,
        life: 0,
        maxLife: 0.5,
      });
      this._dummyMat.makeScale(0, 0, 0);
      this.particleMesh.setMatrixAt(i, this._dummyMat);
      this.particleMesh.setColorAt(i, this._color.setHex(0xff5a1f));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.particleMesh);

    // 8. Initialize Player, Default Scenario & Apply Graphics Preset
    this.player = createInitialPlayerState({ x: 0, y: 0, z: 16 }, 0);
    this.metrics = createSessionMetrics(this.scenario);
    this.targets.setupScenario(this.scenario, 0);
    this.applyGraphicsConfig();
    this.stepTitleFlyover(0);
    this.handleResize();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 9. Listeners
    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    // Mirror initial state on body and draw first frame immediately
    document.body.dataset.state = this.phase;
    this.renderFrame();
    this.pushHudSnapshot(true);

    // Start render loop
    this.lastFrameMs = performance.now();
    this.scheduleNextFrame();
  }

  private unlockAudioAndMusic(): void {
    this.sound.unlock();
    const nodes = this.sound.getAudioNodes();
    if (nodes) {
      this.music.attach(nodes.ctx, nodes.masterGain, nodes.noiseBuffer);
      this.music.setGameplayState(
        this.phase === 'playing',
        Math.min(1, horizontalSpeed(this.player.velocity) / 22)
      );
    }
  }

  public startScenario(scenario?: ScenarioId): void {
    this.unlockAudioAndMusic();
    const targetScenario = scenario ?? this.scenario;
    if (targetScenario === 'online-1v1') {
      this.enterOnlineDuelMenu();
      return;
    }
    this.unloadDuelArena(true);
    if (scenario) {
      this.scenario = scenario;
      this.weapon = SCENARIOS[scenario].recommendedWeapon;
      this.syncViewmodelVisibility();
    }
    this.resetScenarioInternal('playing');
    this.requestPointerLock();
  }

  public restartScenario(): void {
    if (this.scenario === 'online-1v1') return;
    this.unlockAudioAndMusic();
    this.resetScenarioInternal('playing');
    this.requestPointerLock();
  }

  public setPhase(next: GamePhase): void {
    if (this.phase === next) return;
    this.phase = next;
    document.body.dataset.state = next;
    if (next === 'title' && this.scenario === 'online-1v1') {
      this.unloadDuelArena(true);
    }
    if (next !== 'playing') {
      this.clearHeldInputs();
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
    } else {
      this.unlockAudioAndMusic();
      this.clearHeldInputs();
      if (this.scenario !== 'online-1v1' || this.onlineDuel.phase === 'countdown' || this.onlineDuel.phase === 'active') {
        this.requestPointerLock();
      }
    }
    this.pushHudSnapshot(true);
  }

  public selectScenario(scenario: ScenarioId, startImmediately = false): void {
    if (scenario === 'online-1v1') {
      this.scenario = 'online-1v1';
      this.weapon = SCENARIOS['online-1v1'].recommendedWeapon;
      this.syncViewmodelVisibility();
      if (startImmediately) {
        this.enterOnlineDuelMenu();
      } else {
        this.ensureDuelArenaLoaded();
        this.syncScenarioWorldVisibility();
        this.stepTitleFlyover(0);
        this.renderFrame();
        this.pushHudSnapshot(true);
      }
      return;
    }
    this.unloadDuelArena(true);
    this.scenario = scenario;
    this.weapon = SCENARIOS[scenario].recommendedWeapon;
    this.syncViewmodelVisibility();
    this.resetScenarioInternal(startImmediately ? 'playing' : this.phase === 'title' ? 'title' : 'paused');
    if (startImmediately) {
      this.requestPointerLock();
    }
  }

  public selectWeapon(weapon: WeaponId): void {
    if (this.isUnarmedScenario()) return;
    if (this.weapon === weapon) return;
    this.weapon = weapon;
    this.fireCooldown = 0.08;
    this.syncViewmodelVisibility();
    this.renderFrame();
    this.pushHudSnapshot(true);
  }

  public updateSettings(next: SettingsConfig): void {
    this.settings = { ...next };
    this.sound.setVolume(next.volume, next.muted);
    this.music.setEnabled(next.musicEnabled);
    this.music.setVolume(next.musicVolume);
    this.music.setTrackSelection(next.musicTrack);
    this.activeMusicTrack = this.music.getActiveTrack();
    this.parkour.setModes(next.parkourPracticeMode, next.parkourGhostEnabled);
    this.updateCameraFov(0);
    this.pushHudSnapshot(true);
  }

  public updateGraphics(next: GraphicsConfig): void {
    this.graphics = { ...next };
    this.applyGraphicsConfig();
    this.renderFrame();
  }

  // ==================== ONLINE 1v1 DUEL (ISOLATED MEGASTRUCTURE COMPLEX) ====================

  private ensureDuelArenaLoaded(): void {
    if (!this.duelArena) {
      this.duelArena = buildDuelArenaScene(this.arena.textures, !this.isSoftwareGl);
      this.scene.add(this.duelArena.group);
      if (this.csm) {
        for (const mat of this.duelArena.concreteMaterials) {
          this.csm.setupMaterial(mat);
        }
      }
    }
    if (!this.remoteRig) {
      this.remoteRig = new RemoteDuelistRig();
      this.scene.add(this.remoteRig.root);
    }
  }

  private unloadDuelArena(disconnectNet: boolean): void {
    if (disconnectNet && this.duelNet) {
      this.duelNet.disconnect();
      this.duelNet = null;
    }
    this.remoteInterp.clear();
    this.onlineDuel = createInactiveOnlineDuelSnapshot();
    this.duelPhaseTimer = 0;

    if (this.remoteRig) {
      this.scene.remove(this.remoteRig.root);
      this.remoteRig.dispose();
      this.remoteRig = null;
    }
    if (this.duelArena) {
      this.scene.remove(this.duelArena.group);
      this.duelArena.dispose();
      this.duelArena = null;
    }
  }

  private ensureDuelNetClient(): OnlineDuelClient {
    if (this.duelNet) {
      this.duelNet.disconnect();
      this.duelNet = null;
    }
    const client = new OnlineDuelClient({
      onRoomJoined: (roomCode, role, roundsToWin) => {
        this.onlineDuel = {
          ...this.onlineDuel,
          active: true,
          role,
          phase: 'lobby',
          roomCode,
          roundsToWin,
          errorMessage: null,
        };
        this.pushHudSnapshot(true);
      },
      onRoomState: (state) => {
        this.onlineDuel = {
          ...this.onlineDuel,
          roomCode: state.roomCode,
          hostConnected: state.hostConnected,
          clientConnected: state.clientConnected,
          hostName: state.hostName,
          clientName: state.clientConnected ? state.clientName : 'WAITING FOR P2...',
          roundsToWin: state.roundsToWin,
          errorMessage: null,
        };
        this.pushHudSnapshot(true);
      },
      onRoomError: (message) => {
        this.onlineDuel = {
          ...this.onlineDuel,
          errorMessage: message,
        };
        this.pushHudSnapshot(true);
      },
      onPeerLeft: (leftRole, reason) => {
        if (this.onlineDuel.phase !== 'menu' && this.onlineDuel.phase !== 'lobby') {
          if (document.pointerLockElement === this.renderer.domElement) {
            document.exitPointerLock?.();
          }
          this.clearHeldInputs();
          if (this.remoteRig) this.remoteRig.root.visible = false;
          this.remoteInterp.clear();
          this.onlineDuel = {
            ...this.onlineDuel,
            phase: this.onlineDuel.role === 'host' ? 'lobby' : 'menu',
            clientConnected: false,
            clientName: 'WAITING FOR P2...',
            errorMessage: reason,
          };
          this.pushHudSnapshot(true);
        } else if (this.onlineDuel.phase === 'lobby' && leftRole === 'host' && this.onlineDuel.role === 'client') {
          this.onlineDuel = {
            ...this.onlineDuel,
            phase: 'menu',
            role: 'none',
            hostConnected: false,
            clientConnected: false,
            errorMessage: reason,
          };
          this.pushHudSnapshot(true);
        }
      },
      onPose: (pose: RemotePoseSnapshot) => {
        this.remoteInterp.push(pose);
      },
      onShot: (shot: RemoteShotEvent) => {
        this.handleRemoteShot(shot);
      },
      onHit: (hit: RemoteHitEvent) => {
        this.handleIncomingDuelHit(hit);
      },
      onMatchEvent: (ev: MatchEventPayload) => {
        this.applyOnlineDuelMatchEvent(ev);
      },
      onPingUpdate: (pingMs) => {
        this.onlineDuel = { ...this.onlineDuel, pingMs };
        this.pushHudSnapshot(false);
      },
      onConnectionClosed: () => {
        if (this.onlineDuel.active && this.onlineDuel.phase !== 'menu') {
          this.onlineDuel = {
            ...this.onlineDuel,
            phase: 'menu',
            hostConnected: false,
            clientConnected: false,
            errorMessage: 'Connection closed.',
          };
          this.pushHudSnapshot(true);
        }
      },
    });
    this.duelNet = client;
    return client;
  }

  public enterOnlineDuelMenu(): void {
    this.unlockAudioAndMusic();
    this.scenario = 'online-1v1';
    this.weapon = SCENARIOS['online-1v1'].recommendedWeapon;
    this.syncViewmodelVisibility();
    this.ensureDuelArenaLoaded();
    this.syncScenarioWorldVisibility();

    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    this.clearHeldInputs();
    this.phase = 'title';
    document.body.dataset.state = 'title';

    this.onlineDuel = {
      ...createInactiveOnlineDuelSnapshot(),
      active: true,
      phase: 'menu',
    };
    this.stepTitleFlyover(0);
    this.renderFrame();
    this.pushHudSnapshot(true);
  }

  public hostOnlineDuel(roundsToWin: RoundsToWinOption, name = 'HOST P1'): void {
    this.unlockAudioAndMusic();
    this.ensureDuelArenaLoaded();
    this.syncScenarioWorldVisibility();
    this.onlineDuel = {
      ...createInactiveOnlineDuelSnapshot(),
      active: true,
      role: 'host',
      phase: 'lobby',
      roundsToWin,
      hostName: name.trim().slice(0, 14) || 'HOST P1',
      hostConnected: true,
      clientConnected: false,
      clientName: 'WAITING FOR P2...',
      errorMessage: null,
    };
    const net = this.ensureDuelNetClient();
    net.hostLobby(roundsToWin, this.onlineDuel.hostName);
    this.pushHudSnapshot(true);
  }

  public joinOnlineDuel(roomCode: string, name = 'CLIENT P2', customHost?: string): void {
    const cleanCode = roomCode.trim().toUpperCase();
    if (!cleanCode) {
      this.onlineDuel = { ...this.onlineDuel, errorMessage: 'Enter a valid Room Code.' };
      this.pushHudSnapshot(true);
      return;
    }
    this.unlockAudioAndMusic();
    this.ensureDuelArenaLoaded();
    this.syncScenarioWorldVisibility();
    this.onlineDuel = {
      ...createInactiveOnlineDuelSnapshot(),
      active: true,
      role: 'client',
      phase: 'menu',
      roomCode: cleanCode,
      clientName: name.trim().slice(0, 14) || 'CLIENT P2',
      errorMessage: null,
    };
    const net = this.ensureDuelNetClient();
    net.joinLobby(cleanCode, this.onlineDuel.clientName, customHost);
    this.pushHudSnapshot(true);
  }

  public setOnlineDuelRoundsToWin(roundsToWin: RoundsToWinOption): void {
    if (this.onlineDuel.role !== 'host') return;
    this.onlineDuel = { ...this.onlineDuel, roundsToWin };
    this.duelNet?.setRoundsToWin(roundsToWin);
    this.pushHudSnapshot(true);
  }

  public startOnlineDuelMatch(): void {
    if (this.onlineDuel.role !== 'host' || !this.onlineDuel.clientConnected) return;
    this.unlockAudioAndMusic();
    this.metrics = createSessionMetrics('online-1v1');
    this.beginHostDuelRound(1, 0, 0);
  }

  public rematchOnlineDuel(): void {
    if (this.onlineDuel.role !== 'host' || !this.onlineDuel.clientConnected) return;
    this.unlockAudioAndMusic();
    this.metrics = createSessionMetrics('online-1v1');
    this.beginHostDuelRound(1, 0, 0);
  }

  public leaveOnlineDuelToMenu(): void {
    this.unloadDuelArena(true);
    this.scenario = 'strafe-flick';
    this.weapon = SCENARIOS['strafe-flick'].recommendedWeapon;
    this.syncViewmodelVisibility();
    this.resetScenarioInternal('title');
  }

  private beginHostDuelRound(roundNumber: number, hostScore: number, clientScore: number): void {
    const { hostSpawn, clientSpawn } = pickDistantSpawnPair(roundNumber);
    const ev: MatchEventPayload = {
      action: 'countdown',
      roundNumber,
      roundsToWin: this.onlineDuel.roundsToWin,
      hostScore,
      clientScore,
      hostSpawn: { position: { ...hostSpawn.position }, yaw: hostSpawn.yaw },
      clientSpawn: { position: { ...clientSpawn.position }, yaw: clientSpawn.yaw },
    };
    this.duelNet?.sendMatchEvent(ev);
    this.applyOnlineDuelMatchEvent(ev);
  }

  private applyOnlineDuelMatchEvent(ev: MatchEventPayload): void {
    this.ensureDuelArenaLoaded();
    this.syncScenarioWorldVisibility();

    if (ev.action === 'countdown') {
      const isHost = this.onlineDuel.role === 'host';
      const mySpawn = isHost ? ev.hostSpawn : ev.clientSpawn;
      const oppSpawn = isHost ? ev.clientSpawn : ev.hostSpawn;

      this.player = createInitialPlayerState(
        mySpawn ? mySpawn.position : { x: -46, y: 0, z: -46 },
        mySpawn ? mySpawn.yaw : 0
      );
      this.recoil = createRecoilState();
      this.playerHp = this.maxPlayerHp;
      this.damageFlash = 0;
      this.hitmarkerTimer = 0;
      this.fireCooldown = 0;
      this.trauma = 0;
      this.clearHeldInputs();
      this.remoteInterp.clear();

      if (this.remoteRig && oppSpawn) {
        this.remoteRig.root.visible = true;
        this.remoteRig.resetPose(oppSpawn.position, oppSpawn.yaw);
      }

      this.duelPhaseTimer = 3.0;
      this.onlineDuel = {
        ...this.onlineDuel,
        active: true,
        phase: 'countdown',
        roundsToWin: ev.roundsToWin,
        roundNumber: ev.roundNumber,
        hostScore: ev.hostScore,
        clientScore: ev.clientScore,
        remoteHp: 100,
        countdownSec: 3,
        roundBannerText: '',
        roundBannerSub: '',
        matchWinner: null,
        errorMessage: null,
      };
      this.phase = 'playing';
      document.body.dataset.state = 'playing';
      this.syncCameraToPlayer(0, false);
      this.requestPointerLock();
      this.sound.playStartGate();
      this.pushHudSnapshot(true);
      return;
    }

    if (ev.action === 'round_start') {
      this.onlineDuel = {
        ...this.onlineDuel,
        phase: 'active',
        countdownSec: 0,
      };
      this.sound.playCheckpointChime(true);
      this.pushHudSnapshot(true);
      return;
    }

    if (ev.action === 'round_end') {
      const iWon = ev.roundWinner === this.onlineDuel.role;
      const winnerLabel =
        ev.roundWinner === 'host'
          ? `${this.onlineDuel.hostName} TAKES ROUND ${ev.roundNumber}`
          : `${this.onlineDuel.clientName} TAKES ROUND ${ev.roundNumber}`;
      this.duelPhaseTimer = 2.4;
      this.onlineDuel = {
        ...this.onlineDuel,
        phase: 'round_end',
        roundNumber: ev.roundNumber,
        hostScore: ev.hostScore,
        clientScore: ev.clientScore,
        roundBannerText: iWon ? 'ROUND SECURED' : 'ELIMINATED',
        roundBannerSub: winnerLabel,
      };
      this.sound.playScenarioFinish(iWon);
      this.pushHudSnapshot(true);
      return;
    }

    if (ev.action === 'match_end') {
      const iWon = ev.matchWinner === this.onlineDuel.role;
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
      this.clearHeldInputs();
      this.onlineDuel = {
        ...this.onlineDuel,
        phase: 'match_end',
        roundNumber: ev.roundNumber,
        hostScore: ev.hostScore,
        clientScore: ev.clientScore,
        matchWinner: ev.matchWinner ?? null,
        roundBannerText: iWon ? 'VICTORY' : 'DEFEAT',
        roundBannerSub: `${ev.hostScore} — ${ev.clientScore}`,
      };
      this.sound.playScenarioFinish(iWon);
      this.pushHudSnapshot(true);
    }
  }

  private handleRemoteShot(shot: RemoteShotEvent): void {
    if (this.scenario !== 'online-1v1') return;
    const spec = WEAPONS[shot.weapon] ?? WEAPONS.revolver;
    this._vecA.set(shot.origin.x, shot.origin.y, shot.origin.z);
    if (this.remoteRig && this.remoteRig.root.visible) {
      this.remoteRig.getMuzzleWorldPos(this._vecA);
    }
    this._vecC.set(shot.hitPos.x, shot.hitPos.y, shot.hitPos.z);
    this.spawnBeamTracer(this._vecA, this._vecC, '#ff3b5c', spec.beamRadius * 1.15, spec.beamDurationSec * 1.25);
    this.spawnParticleBurst(this._vecC, 0xff5a1f, 4, 4.2);
  }

  private handleIncomingDuelHit(hit: RemoteHitEvent): void {
    if (this.scenario !== 'online-1v1' || this.onlineDuel.phase !== 'active') return;
    this.playerHp = Math.max(0, this.playerHp - hit.damage);
    this.damageFlash = hit.zone === 'head' ? 0.95 : 0.72;
    this.trauma = Math.min(1, this.trauma + (hit.zone === 'head' ? 0.55 : 0.34));
    this.sound.playPlayerHurt();

    // Host is authoritative for round resolution when Host is eliminated by Client
    if (this.onlineDuel.role === 'host' && this.playerHp <= 0) {
      this.resolveHostRoundWinner('client');
    } else {
      this.pushHudSnapshot(true);
    }
  }

  private resolveHostRoundWinner(winner: 'host' | 'client'): void {
    if (this.onlineDuel.role !== 'host' || this.onlineDuel.phase !== 'active') return;
    const nextHostScore = this.onlineDuel.hostScore + (winner === 'host' ? 1 : 0);
    const nextClientScore = this.onlineDuel.clientScore + (winner === 'client' ? 1 : 0);
    const matchOver =
      nextHostScore >= this.onlineDuel.roundsToWin || nextClientScore >= this.onlineDuel.roundsToWin;

    const ev: MatchEventPayload = matchOver
      ? {
          action: 'match_end',
          roundNumber: this.onlineDuel.roundNumber,
          roundsToWin: this.onlineDuel.roundsToWin,
          hostScore: nextHostScore,
          clientScore: nextClientScore,
          roundWinner: winner,
          matchWinner: nextHostScore >= this.onlineDuel.roundsToWin ? 'host' : 'client',
        }
      : {
          action: 'round_end',
          roundNumber: this.onlineDuel.roundNumber,
          roundsToWin: this.onlineDuel.roundsToWin,
          hostScore: nextHostScore,
          clientScore: nextClientScore,
          roundWinner: winner,
        };

    this.duelNet?.sendMatchEvent(ev);
    this.applyOnlineDuelMatchEvent(ev);
  }

  private isUnarmedScenario(): boolean {
    return Boolean(SCENARIOS[this.scenario].unarmed);
  }

  private syncScenarioWorldVisibility(): void {
    const isParkour = this.scenario === 'brutalist-run';
    const isOnlineDuel = this.scenario === 'online-1v1';
    this.arena.group.visible = !isParkour && !isOnlineDuel;
    this.targets.group.visible = !isParkour && !isOnlineDuel;
    this.parkourCourse.group.visible = isParkour;
    if (this.duelArena) {
      this.duelArena.group.visible = isOnlineDuel;
    }
    if (this.remoteRig && !isOnlineDuel) {
      this.remoteRig.root.visible = false;
    }
  }

  private applyGraphicsConfig(): void {
    const preset = LIGHTING_PRESETS[this.graphics.lightingMode];

    // 1. HDR Tone Mapping (AgX vs ACES Filmic)
    this.renderer.toneMapping =
      this.graphics.toneMapping === 'AgX' ? THREE.AgXToneMapping : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure =
      this.graphics.toneMapping === 'AgX' ? preset.exposureAgX : preset.exposureACES;

    // 2. Physically-based Kelvin & Lux Directional + Hemisphere Lighting
    const sunRgb = kelvinToRgb(preset.sunKelvin);
    const skyRgb = kelvinToRgb(preset.skyKelvin);
    const sunIntensity = luxToThreeIntensity(preset.sunLux);
    const skyIntensity = luxToThreeIntensity(preset.skyLux);

    const elevRad = THREE.MathUtils.degToRad(preset.sunElevationDeg);
    const azimRad = THREE.MathUtils.degToRad(preset.sunAzimuthDeg);
    const sunDirToSky = new THREE.Vector3(
      Math.cos(elevRad) * Math.sin(azimRad),
      Math.sin(elevRad),
      Math.cos(elevRad) * Math.cos(azimRad)
    ).normalize();

    this.hemiLight.color.setRGB(skyRgb.r, skyRgb.g, skyRgb.b);
    this.hemiLight.groundColor.setHex(preset.groundHex);
    this.hemiLight.intensity = Math.max(0.28, skyIntensity * 1.15);

    this.sunLight.color.setRGB(sunRgb.r, sunRgb.g, sunRgb.b);
    this.sunLight.intensity = sunIntensity;
    this.sunLight.position.copy(sunDirToSky).multiplyScalar(55);

    this.rimLight.color.setRGB(skyRgb.r, skyRgb.g, skyRgb.b);
    this.rimLight.intensity = Math.max(0.18, skyIntensity * 0.6);

    const shadowsOn = !this.isSoftwareGl && this.graphics.preset !== 'low';
    this.renderer.shadowMap.enabled = shadowsOn;
    if (this.csm) {
      this.csm.lightDirection.copy(sunDirToSky).negate();
      this.csm.lightIntensity = sunIntensity;
      for (const light of this.csm.lights) {
        light.color.setRGB(sunRgb.r, sunRgb.g, sunRgb.b);
        light.intensity = sunIntensity / this.csm.cascades;
        light.castShadow = shadowsOn;
      }
      this.csm.update();
    }

    // 3. Atmosphere, Volumetric Fog & Distance-Clamped Mie God Rays
    this.scene.background = new THREE.Color(preset.skyHorizonHex);
    this.scene.fog = new THREE.FogExp2(
      preset.fogHex,
      this.graphics.volumetricFog ? preset.fogDensity : preset.fogDensity * 0.35
    );
    this.atmosphere.applyPreset(preset, this.graphics.volumetricFog);

    // 4. GPU VFX (Rain, Dust, Embers, Flipbook Smoke, Heat Shimmer)
    this.vfx.setEnabled(this.graphics.gpuParticles);
    this.vfx.setSunTint(this._color.setRGB(sunRgb.r, sunRgb.g, sunRgb.b));

    // 5. PBR Surfaces, Wet Puddles / Planar Reflections, Crevice AO & Per-Object Motion Blur
    this.arena.setWetReflections(this.graphics.wetReflections);
    this.arena.setAmbientOcclusion(this.graphics.ambientOcclusion);
    this.targets.setMotionBlurEnabled(this.graphics.motionBlur);

    // 6. VHS Audio Tape Character (clean lo-fi bandpass EQ on world/movement bus only, zero hiss)
    this.sound.setVhsTapeCharacter(
      this.graphics.vhsEnabled && this.graphics.vhsAudioFilter,
      this.graphics.vhsIntensity
    );
  }

  public requestPointerLock(): void {
    try {
      const el = this.renderer.domElement as HTMLCanvasElement & {
        requestPointerLock?: (options?: { unadjustedMovement?: boolean }) => Promise<void> | void;
      };
      if (document.pointerLockElement !== el && typeof el.requestPointerLock === 'function') {
        const requestStandard = () => {
          try {
            const fallback = el.requestPointerLock?.();
            if (fallback && typeof fallback.catch === 'function') {
              fallback.catch(() => {});
            }
          } catch {
            // Fallback drag/keyboard look remains active
          }
        };

        if (this.settings.rawInput) {
          try {
            // OS-level Raw Input: bypasses Windows Enhanced Pointer Precision / macOS accel
            const res = el.requestPointerLock({ unadjustedMovement: true });
            if (res && typeof res.catch === 'function') {
              res.catch(() => {
                // Gracefully fall back if browser/OS rejects unadjustedMovement
                requestStandard();
              });
            }
            return;
          } catch {
            requestStandard();
            return;
          }
        }
        requestStandard();
      }
    } catch {
      // Fallback drag/keyboard look remains active
    }
  }

  /** Toggle browser Fullscreen + Chromium Keyboard Lock so Ctrl+W stays trapped in-game. */
  public toggleFullscreen(): void {
    try {
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      } else {
        const target = document.documentElement;
        const req = target.requestFullscreen?.();
        if (req && typeof req.then === 'function') {
          req
            .then(() => {
              this.lockGameKeys();
              if (this.phase === 'playing') {
                this.requestPointerLock();
              }
            })
            .catch(() => {});
        }
      }
    } catch {
      // Fullscreen unavailable in restricted iframe
    }
  }

  private lockGameKeys(): void {
    try {
      const kb = (
        navigator as unknown as {
          keyboard?: { lock?: (keys?: string[]) => Promise<void>; unlock?: () => void };
        }
      ).keyboard;
      if (kb && typeof kb.lock === 'function') {
        kb.lock([
          'KeyW',
          'KeyA',
          'KeyS',
          'KeyD',
          'ControlLeft',
          'ControlRight',
          'KeyC',
          'KeyQ',
          'KeyE',
          'KeyR',
          'ShiftLeft',
          'Space',
        ]).catch(() => {});
      }
    } catch {
      // Keyboard Lock API unsupported on this browser
    }
  }

  private unlockGameKeys(): void {
    try {
      const kb = (navigator as unknown as { keyboard?: { unlock?: () => void } }).keyboard;
      kb?.unlock?.();
    } catch {
      // Ignore
    }
  }

  private resetScenarioInternal(targetPhase: GamePhase): void {
    this.phase = targetPhase;
    document.body.dataset.state = targetPhase;
    this.outcome = 'none';
    this.clearHeldInputs();
    this.syncScenarioWorldVisibility();

    const isParkour = this.scenario === 'brutalist-run';
    // Open-avenue spawn for combat arenas or Start Gate launch pad for Brutalist Run
    const spawnPos = isParkour
      ? { ...PARKOUR_START_SPAWN }
      : this.scenario === 'strafe-flick'
        ? { x: 0, y: 0, z: 4.5 }
        : this.scenario === 'volumetric-tracking'
          ? { x: 0, y: 0, z: 16 }
          : { x: 0, y: 0, z: 18 };
    this.player = createInitialPlayerState(spawnPos, 0);
    this.recoil = createRecoilState();
    this.metrics = createSessionMetrics(this.scenario);
    this.timeRemaining = SCENARIOS[this.scenario].durationSeconds;
    this.simTimeSec = 0;
    this.fireCooldown = 0;
    this.hitstopTimer = 0;
    this.trauma = 0;
    this.vhsJitterTimer = 0;
    this.playerHp = this.maxPlayerHp;
    this.damageFlash = 0;
    this.hitmarkerTimer = 0;
    this.popups = [];

    if (isParkour) {
      this.parkour.reset();
      const ghostPose = this.parkour.getGhostPose();
      if (ghostPose) {
        this.parkourCourse.ghostGroup.visible = true;
        this.parkourCourse.ghostGroup.position.set(ghostPose.x, ghostPose.y, ghostPose.z);
        this.parkourCourse.ghostGroup.rotation.y = ghostPose.yaw;
      } else {
        this.parkourCourse.ghostGroup.visible = false;
      }
    } else {
      this.parkourCourse.ghostGroup.visible = false;
    }

    // Clear active beams & debris
    for (const b of this.beams) {
      this.scene.remove(b.mesh);
      b.mat.dispose();
    }
    this.beams = [];
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles[i].active = false;
      this._dummyMat.makeScale(0, 0, 0);
      this.particleMesh.setMatrixAt(i, this._dummyMat);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;

    if (!isParkour) {
      this.targets.setupScenario(this.scenario, 0);
    }
    if (targetPhase === 'title') {
      this.stepTitleFlyover(0);
    } else {
      this.syncCameraToPlayer(0);
    }
    this.renderFrame();
    this.pushHudSnapshot(true);
  }

  private syncViewmodelVisibility(): void {
    this.viewmodels.revolver.visible = this.weapon === 'revolver';
    this.viewmodels.railgun.visible = this.weapon === 'railgun';
    this.viewmodels.smg.visible = this.weapon === 'smg';
  }

  private clearHeldInputs(): void {
    this.keys.clear();
    this.justPressed.clear();
    this.mouseDown = false;
    this.mouseJustPressed = false;
    this.isDraggingLook = false;
  }

  private handleResize(): void {
    const w = Math.max(this.container.clientWidth, 320);
    const h = Math.max(this.container.clientHeight, 240);
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.vmCamera.aspect = aspect;
    this.vmCamera.updateProjectionMatrix();
    this.updateCameraFov(0);
    const pr = this.renderer.getPixelRatio();
    this.postProcess.setSize(w, h, pr);
    this.vfx.setPixelRatio(pr);
    this.csm?.updateFrustums();
    this.renderFrame();
  }

  private updateCameraFov(dt: number): void {
    const speed = horizontalSpeed(this.player.velocity);
    const speedBonus = speed > 10 ? Math.min(8, (speed - 10) * 0.45) : 0;
    const targetHorizontalFov = Math.min(132, this.settings.horizontalFov + this.player.dashFovPulse + speedBonus);
    const targetV = horizontalToVerticalFov(targetHorizontalFov, this.camera.aspect);
    if (dt <= 0) {
      this.camera.fov = targetV;
    } else {
      this.camera.fov += (targetV - this.camera.fov) * (1 - Math.exp(-16 * dt));
    }
    this.camera.updateProjectionMatrix();
  }

  private bindEvents(): void {
    window.addEventListener('pointerdown', this.onFirstUserGesture);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('beforeunload', this.onBeforeUnload);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    document.addEventListener('fullscreenchange', this.onFullscreenChangeEvent);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    window.addEventListener('pointerrawupdate', this.onPointerRawUpdate as EventListener);
    document.addEventListener('mousemove', this.onMouseMove);
    this.renderer.domElement.addEventListener('mousedown', this.onCanvasMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    this.renderer.domElement.addEventListener('wheel', this.onWheel, { passive: true });
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
  }

  private unbindEvents(): void {
    window.removeEventListener('pointerdown', this.onFirstUserGesture);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    document.removeEventListener('fullscreenchange', this.onFullscreenChangeEvent);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    window.removeEventListener('pointerrawupdate', this.onPointerRawUpdate as EventListener);
    document.removeEventListener('mousemove', this.onMouseMove);
    this.renderer.domElement.removeEventListener('mousedown', this.onCanvasMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.renderer.domElement.removeEventListener('wheel', this.onWheel);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
  }

  private onBeforeUnload = (e: BeforeUnloadEvent): void => {
    // Safety net when playing outside fullscreen: stops accidental Ctrl+W from silently closing tab
    if (this.phase === 'playing') {
      e.preventDefault();
      e.returnValue = '';
    }
  };

  private onFullscreenChangeEvent = (): void => {
    const isFs = Boolean(document.fullscreenElement);
    if (isFs) {
      this.lockGameKeys();
    } else {
      this.unlockGameKeys();
    }
    this.onFullscreenChange?.(isFs);
  };

  private onFirstUserGesture = (): void => {
    this.unlockAudioAndMusic();
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private onWindowBlur = (): void => {
    this.clearHeldInputs();
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearHeldInputs();
    }
  };

  private onPointerLockChange = (): void => {
    const locked = document.pointerLockElement === this.renderer.domElement;
    this.pointerLocked = locked;
    if (locked) {
      this.pointerLockedAtMs = performance.now();
    }
    this.pushHudSnapshot(true);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    this.unlockAudioAndMusic();
    // Allow inputs inside settings text/range controls if focused
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    // Instant Clean Mode toggle [V] works in every phase
    if (e.code === 'KeyV') {
      e.preventDefault();
      this.graphics.vhsEnabled = !this.graphics.vhsEnabled;
      this.applyGraphicsConfig();
      this.onVhsToggle?.(this.graphics.vhsEnabled);
      this.renderFrame();
      return;
    }

    // Fullscreen + Ctrl+W Keyboard Lock toggle [F]
    if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      this.toggleFullscreen();
      return;
    }

    // Prevent Ctrl+W / Ctrl+R / Ctrl+S browser shortcuts while actively playing
    if (
      this.phase === 'playing' &&
      e.ctrlKey &&
      (e.code === 'KeyW' || e.code === 'KeyR' || e.code === 'KeyS' || e.code === 'KeyA' || e.code === 'KeyD')
    ) {
      e.preventDefault();
    }

    if (this.phase === 'title') {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        this.startScenario();
      }
      return;
    }

    if (e.code === 'Escape' || e.code === 'KeyP') {
      e.preventDefault();
      if (this.phase === 'playing') {
        this.setPhase('paused');
      } else if (this.phase === 'paused') {
        this.setPhase('playing');
      }
      return;
    }

    if (e.code === 'KeyM') {
      this.settings.muted = !this.settings.muted;
      this.sound.setVolume(this.settings.volume, this.settings.muted);
      this.pushHudSnapshot(true);
      return;
    }

    // 1-key [R] instant restart works during active solo play AND end-of-run summary (disabled in Online 1v1)
    if (
      e.code === 'KeyR' &&
      this.scenario !== 'online-1v1' &&
      (this.phase === 'playing' || this.phase === 'gameover')
    ) {
      e.preventDefault();
      this.restartScenario();
      return;
    }

    if (this.phase !== 'playing') return;

    if (!this.isUnarmedScenario()) {
      if (e.code === 'Digit1') {
        this.selectWeapon('revolver');
        return;
      }
      if (e.code === 'Digit2') {
        this.selectWeapon('railgun');
        return;
      }
      if (e.code === 'Digit3') {
        this.selectWeapon('smg');
        return;
      }
    }

    if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      e.preventDefault();
    }

    // Use !e.repeat so a fresh physical keypress ALWAYS registers even if a prior modifier keyup was swallowed
    if (!e.repeat) {
      this.justPressed.add(e.code);
    }
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onCanvasMouseDown = (e: MouseEvent): void => {
    if (this.phase !== 'playing') return;
    if (e.button !== 0) return;

    this.unlockAudioAndMusic();
    if (!this.pointerLocked) {
      this.requestPointerLock();
      this.isDraggingLook = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    }

    this.mouseDown = true;
    this.mouseJustPressed = true;
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.mouseDown = false;
      this.isDraggingLook = false;
    }
  };

  private applyLookDelta(dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    // Raw deterministic input — zero mouse smoothing, zero acceleration!
    this.player.yaw -= mouseDeltaToRadians(dx, this.settings.sensitivity);
    this.player.pitch -= mouseDeltaToRadians(dy, this.settings.sensitivity);
    const maxPitch = (88.5 * Math.PI) / 180;
    this.player.pitch = THREE.MathUtils.clamp(this.player.pitch, -maxPitch, maxPitch);
  }

  /**
   * High-frequency HID Raw Input path (1000Hz–8000Hz native polling via pointerrawupdate)
   * Bypasses browser event coalescing and VSync deferral when Raw Input is enabled.
   */
  private onPointerRawUpdate = (e: PointerEvent): void => {
    if (this.phase !== 'playing' || !this.pointerLocked || !this.settings.rawInput) return;
    const now = performance.now();
    const samples =
      typeof e.getCoalescedEvents === 'function' && e.getCoalescedEvents().length > 0
        ? e.getCoalescedEvents()
        : [e];

    let sumX = 0;
    let sumY = 0;
    for (let i = 0; i < samples.length; i++) {
      sumX += samples[i].movementX;
      sumY += samples[i].movementY;
    }
    if (sumX === 0 && sumY === 0) return;

    // Mark raw channel active so the companion mousemove event in this frame is skipped
    this.lastRawPointerMs = now;
    const filtered = filterRawMouseDelta(sumX, sumY, true, now - this.pointerLockedAtMs);
    if (!filtered) return;
    this.applyLookDelta(filtered.dx, filtered.dy);
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (this.phase !== 'playing') return;

    let dx = 0;
    let dy = 0;
    if (this.pointerLocked) {
      const now = performance.now();
      // Skip mousemove when high-Hz pointerrawupdate is actively delivering raw HID samples
      if (this.settings.rawInput && now - this.lastRawPointerMs < 35) return;
      const filtered = filterRawMouseDelta(
        e.movementX,
        e.movementY,
        this.settings.rawInput,
        now - this.pointerLockedAtMs
      );
      if (!filtered) return;
      dx = filtered.dx;
      dy = filtered.dy;
    } else if (this.isDraggingLook) {
      dx = e.clientX - this.lastDragX;
      dy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    } else {
      return;
    }

    this.applyLookDelta(dx, dy);
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.phase !== 'playing' || this.isUnarmedScenario()) return;
    const order: WeaponId[] = ['revolver', 'railgun', 'smg'];
    const idx = order.indexOf(this.weapon);
    const nextIdx = (idx + (e.deltaY > 0 ? 1 : -1) + order.length) % order.length;
    this.selectWeapon(order[nextIdx]);
  };

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    if (this.disposed) return;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick(): void {
    if (this.disposed) return;
    const nowMs = performance.now();
    const rawDt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    this.worldElapsedSec += dt;

    // Animate spinning Kinetic Speed Poles, Launch Pad rings, wet rain ripples & 2300K fire braziers
    if (this.scenario === 'brutalist-run') {
      for (let i = 0; i < this.parkourCourse.poleRotors.length; i++) {
        this.parkourCourse.poleRotors[i].rotation.y += dt * (i % 2 === 0 ? 3.5 : -3.5);
      }
      for (let i = 0; i < this.parkourCourse.padRings.length; i++) {
        this.parkourCourse.padRings[i].position.y = 0.36 + Math.sin(nowMs * 0.007 + i) * 0.09;
      }
      this.parkourCourse.startLaserMat.opacity = 0.09 + Math.sin(this.worldElapsedSec * 5.0) * 0.035;
      this.parkourCourse.finishLaserMat.opacity = 0.14 + Math.sin(this.worldElapsedSec * 6.5) * 0.045;
    } else {
      for (let i = 0; i < this.arena.poleRotors.length; i++) {
        this.arena.poleRotors[i].rotation.y += dt * (i % 2 === 0 ? 3.2 : -3.2);
      }
      for (let i = 0; i < this.arena.padRings.length; i++) {
        this.arena.padRings[i].position.y = 0.34 + Math.sin(nowMs * 0.006 + i) * 0.08;
      }
      this.arena.rippleUniforms.uTime.value = this.worldElapsedSec;
      const baseBrazierInt = lumensToPointIntensity(1850);
      for (let i = 0; i < this.arena.brazierLights.length; i++) {
        const flicker =
          0.88 +
          0.08 * Math.sin(this.worldElapsedSec * 11.3 + i * 2.1) +
          0.05 * Math.sin(this.worldElapsedSec * 23.7 + i * 4.3);
        this.arena.brazierLights[i].intensity = baseBrazierInt * flicker;
      }
    }

    // Decay 100ms movement-triggered VHS tracking jitter pulse
    this.vhsJitterTimer = Math.max(0, this.vhsJitterTimer - dt);

    if (this.phase === 'title') {
      this.stepTitleFlyover(dt);
    } else if (this.phase === 'playing') {
      this.stepPlaying(dt, nowMs);
    }

    this.stepEffects(dt);

    // Update volumetric atmosphere, GPU particle systems, motion blur, VHS uniforms & CSM cascades
    this.atmosphere.update(this.worldElapsedSec, this.camera.position);
    this.vfx.update(this.worldElapsedSec, this.camera.position);
    const yawRate = this.phase === 'playing' ? (this.player.yaw - this.prevYaw) / Math.max(dt, 0.001) : 0;
    this.prevYaw = this.player.yaw;
    const playerSpd = horizontalSpeed(this.player.velocity);
    const inActiveCombat =
      this.phase === 'playing' &&
      (this.scenario !== 'online-1v1' || this.onlineDuel.phase === 'active');
    const preferAmbientMusic =
      this.phase === 'title' ||
      this.scenario === 'brutalist-run' ||
      (this.scenario === 'online-1v1' &&
        (this.onlineDuel.phase === 'menu' || this.onlineDuel.phase === 'lobby'));
    this.music.setContextHint(preferAmbientMusic);
    this.music.setGameplayState(inActiveCombat, Math.min(1, playerSpd / 22));
    this.postProcess.updateMotion(playerSpd, yawRate);
    this.postProcess.updateVhsUniforms(
      this.worldElapsedSec,
      this.graphics.vhsEnabled ? this.graphics.vhsIntensity : 0,
      Math.min(1, this.vhsJitterTimer / 0.1)
    );
    this.csm?.update();

    this.renderFrame();

    // Throttle React HUD state updates cleanly (~20Hz for smooth millisecond parkour clock)
    const hudIntervalMs = this.scenario === 'brutalist-run' ? 45 : 60;
    if (nowMs - this.lastHudPushTime > hudIntervalMs) {
      this.pushHudSnapshot(false);
      this.lastHudPushTime = nowMs;
    }

    this.scheduleNextFrame();
  }

  private stepTitleFlyover(dt: number): void {
    this.titleOrbitAngle += dt * 0.19;
    if (this.scenario === 'online-1v1') {
      const camX = Math.sin(this.titleOrbitAngle * 0.7) * 34.0;
      const camZ = Math.cos(this.titleOrbitAngle * 0.7) * 34.0;
      const camY = 17.5 + Math.sin(this.titleOrbitAngle * 1.1) * 4.0;
      this.camera.position.set(camX, camY, camZ);
      this.camera.lookAt(0, 7.5, 0);
      return;
    }
    if (this.scenario === 'brutalist-run') {
      const camX = Math.sin(this.titleOrbitAngle * 0.9) * 14.5;
      const camZ = 18.5 + Math.cos(this.titleOrbitAngle * 0.9) * 5.5;
      const camY = 14.2 + Math.sin(this.titleOrbitAngle * 1.2) * 1.8;
      this.camera.position.set(camX, camY, camZ);
      this.camera.lookAt(0, 5.8, -32.0);
      return;
    }
    const radius = 23.5;
    const camX = Math.sin(this.titleOrbitAngle) * radius;
    const camZ = Math.cos(this.titleOrbitAngle) * radius * 0.72 + 4.5;
    const camY = 9.5 + Math.sin(this.titleOrbitAngle * 1.4) * 2.2;
    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(0, 4.2, -10.5);
    this.targets.update(dt, this.simTimeSec, this.player.position, this.scenario, false, () => {}, () => {}, () => {});
  }

  private stepPlaying(dt: number, nowMs: number): void {
    const isParkour = this.scenario === 'brutalist-run';
    const isOnlineDuel = this.scenario === 'online-1v1';

    // Hitstop ticks down in real dt while simulation pauses for heavy-impact crispness
    let simDt = dt;
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      simDt = dt * 0.15;
    }

    this.simTimeSec += simDt;
    if (!isParkour && !isOnlineDuel) {
      this.metrics.elapsedSec += simDt;
      this.timeRemaining = Math.max(0, this.timeRemaining - simDt);
    }

    // Keyboard fallback look (Arrow keys for accessibility / non-PointerLock testing)
    const keyTurnSpeed = 2.1;
    if (this.keys.has('ArrowLeft')) this.player.yaw += keyTurnSpeed * dt;
    if (this.keys.has('ArrowRight')) this.player.yaw -= keyTurnSpeed * dt;
    if (this.keys.has('ArrowUp')) {
      this.player.pitch = Math.min((88.5 * Math.PI) / 180, this.player.pitch + keyTurnSpeed * 0.8 * dt);
    }
    if (this.keys.has('ArrowDown')) {
      this.player.pitch = Math.max((-88.5 * Math.PI) / 180, this.player.pitch - keyTurnSpeed * 0.8 * dt);
    }

    // Online 1v1 Duel isolated simulation loop (Megastructure Complex + 30Hz sync + interpolation)
    if (isOnlineDuel && this.duelArena) {
      const duelPhase = this.onlineDuel.phase;
      const canMove = duelPhase === 'active';

      const moveInput: MovementInput = canMove
        ? {
            forward: (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0),
            right: (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0),
            jumpHeld: this.keys.has('Space'),
            jumpJustPressed: this.justPressed.has('Space'),
            crouchHeld:
              this.keys.has('KeyC') || this.keys.has('ControlLeft') || this.keys.has('ControlRight'),
            crouchJustPressed:
              this.justPressed.has('KeyC') ||
              this.justPressed.has('ControlLeft') ||
              this.justPressed.has('ControlRight'),
            dashJustPressed: this.justPressed.has('ShiftLeft') || this.justPressed.has('ShiftRight'),
            leanLeft: this.keys.has('KeyQ'),
            leanRight: this.keys.has('KeyE'),
            interactJustPressed: this.justPressed.has('KeyE'),
          }
        : {
            forward: 0,
            right: 0,
            jumpHeld: false,
            jumpJustPressed: false,
            crouchHeld: false,
            crouchJustPressed: false,
            dashJustPressed: false,
            leanLeft: this.keys.has('KeyQ'),
            leanRight: this.keys.has('KeyE'),
            interactJustPressed: false,
          };

      const moveEvents = stepPlayerPhysics(this.player, moveInput, this.duelArena.geometry, simDt);
      if (canMove) {
        if (moveEvents.dashed) this.sound.playDash();
        if (moveEvents.slideStarted) this.sound.playSlide();
        if (moveEvents.jumped) this.sound.playJump(false);
        if (moveEvents.wallJumped) this.sound.playJump(true);
        if (moveEvents.poleSlingshot || moveEvents.launchPadTriggered) this.sound.playSlingshot();
        if (moveEvents.landed) this.sound.playLand(moveEvents.impactSpeed);
        if (
          moveEvents.dashed ||
          moveEvents.wallJumped ||
          moveEvents.poleSlingshot ||
          moveEvents.launchPadTriggered ||
          (moveEvents.landed && moveEvents.impactSpeed > 11.5)
        ) {
          this.vhsJitterTimer = 0.1;
        }
      }

      const spec = WEAPONS[this.weapon];
      stepRecoilSpring(this.recoil, spec, dt);
      this.fireCooldown = Math.max(0, this.fireCooldown - dt);
      if (canMove) {
        const wantsFire = spec.automatic ? this.mouseDown : this.mouseJustPressed;
        if (wantsFire && this.fireCooldown <= 0) {
          this.fireCurrentWeapon();
        }
      }
      this.justPressed.clear();
      this.mouseJustPressed = false;

      // Host-authoritative countdown & between-round transition timers
      if (duelPhase === 'countdown') {
        this.duelPhaseTimer = Math.max(0, this.duelPhaseTimer - dt);
        const nextSec = Math.ceil(this.duelPhaseTimer);
        if (nextSec !== this.onlineDuel.countdownSec) {
          this.onlineDuel = { ...this.onlineDuel, countdownSec: nextSec };
          if (nextSec > 0) this.sound.playTelegraph();
          this.pushHudSnapshot(true);
        }
        if (this.duelPhaseTimer <= 0 && this.onlineDuel.role === 'host') {
          const ev: MatchEventPayload = {
            action: 'round_start',
            roundNumber: this.onlineDuel.roundNumber,
            roundsToWin: this.onlineDuel.roundsToWin,
            hostScore: this.onlineDuel.hostScore,
            clientScore: this.onlineDuel.clientScore,
          };
          this.duelNet?.sendMatchEvent(ev);
          this.applyOnlineDuelMatchEvent(ev);
        }
      } else if (duelPhase === 'round_end') {
        this.duelPhaseTimer = Math.max(0, this.duelPhaseTimer - dt);
        if (this.duelPhaseTimer <= 0 && this.onlineDuel.role === 'host') {
          this.beginHostDuelRound(
            this.onlineDuel.roundNumber + 1,
            this.onlineDuel.hostScore,
            this.onlineDuel.clientScore
          );
        }
      }

      // Send local pose snapshot at ~30Hz (33ms interval)
      if (
        (duelPhase === 'countdown' || duelPhase === 'active' || duelPhase === 'round_end') &&
        nowMs - this.lastPoseSendMs >= 33
      ) {
        this.lastPoseSendMs = nowMs;
        this.duelNet?.sendPose({
          x: this.player.position.x,
          y: this.player.position.y,
          z: this.player.position.z,
          vx: this.player.velocity.x,
          vy: this.player.velocity.y,
          vz: this.player.velocity.z,
          yaw: this.player.yaw,
          pitch: this.player.pitch,
          capsuleHeight: this.player.capsuleHeight,
          leanDir: this.player.leanDir,
          isSliding: this.player.isSliding,
          isWallRunning: this.player.isWallRunning,
          wallSide: this.player.wallSide,
          weapon: this.weapon,
        });
      }

      // Smoothly interpolate & render remote duelist rig
      if (this.remoteRig) {
        const interpPose = this.remoteInterp.sample(nowMs);
        if (interpPose) {
          this.remoteRig.root.visible = true;
          this.remoteRig.applyPose(interpPose, dt);
        }
      }

      this.trauma = Math.max(0, this.trauma - dt * 2.4);
      this.damageFlash = Math.max(0, this.damageFlash - dt * 2.6);
      this.hitmarkerTimer = Math.max(0, this.hitmarkerTimer - dt);
      this.syncCameraToPlayer(dt);
      this.updateCameraFov(dt);
      this.animateViewmodel(dt, nowMs);
      return;
    }

    // 1. Step Quake/Source + STRAFTAT + VHOLUME Movement Physics (shared across combat & Brutalist Run!)
    const moveInput: MovementInput = {
      forward: (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0),
      right: (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0),
      jumpHeld: this.keys.has('Space'),
      jumpJustPressed: this.justPressed.has('Space'),
      crouchHeld: this.keys.has('KeyC') || this.keys.has('ControlLeft') || this.keys.has('ControlRight'),
      crouchJustPressed:
        this.justPressed.has('KeyC') || this.justPressed.has('ControlLeft') || this.justPressed.has('ControlRight'),
      dashJustPressed: this.justPressed.has('ShiftLeft') || this.justPressed.has('ShiftRight'),
      leanLeft: this.keys.has('KeyQ'),
      leanRight: this.keys.has('KeyE'),
      interactJustPressed: this.justPressed.has('KeyE'),
    };

    const activeGeometry = isParkour ? this.parkourCourse.geometry : this.arena.geometry;
    const moveEvents = stepPlayerPhysics(this.player, moveInput, activeGeometry, simDt);
    if (moveEvents.dashed) this.sound.playDash();
    if (moveEvents.slideStarted) this.sound.playSlide();
    if (moveEvents.jumped) this.sound.playJump(false);
    if (moveEvents.wallJumped) this.sound.playJump(true);
    if (moveEvents.poleSlingshot || moveEvents.launchPadTriggered) this.sound.playSlingshot();
    if (moveEvents.landed) this.sound.playLand(moveEvents.impactSpeed);

    // Trigger 100ms VHS tracking-jitter pulse on high-energy movement impulses
    if (
      moveEvents.dashed ||
      moveEvents.wallJumped ||
      moveEvents.poleSlingshot ||
      moveEvents.launchPadTriggered ||
      (moveEvents.landed && moveEvents.impactSpeed > 11.5)
    ) {
      this.vhsJitterTimer = 0.1;
    }

    // Consume single-frame edge triggers (in unarmed mode, mouse fire is completely ignored)
    if (!isParkour) {
      // 2. Step Recoil Spring & Weapon Firing
      const spec = WEAPONS[this.weapon];
      stepRecoilSpring(this.recoil, spec, dt);
      this.fireCooldown = Math.max(0, this.fireCooldown - dt);

      const wantsFire = spec.automatic ? this.mouseDown : this.mouseJustPressed;
      if (wantsFire && this.fireCooldown <= 0) {
        this.fireCurrentWeapon();
      }
    }
    this.justPressed.clear();
    this.mouseJustPressed = false;

    if (isParkour) {
      // 3. Step Brutalist Run Speedrun Timer, Checkpoints, OOB Respawn & Wireframe VHS Ghost
      const pkRes = this.parkour.step(
        this.player.position,
        this.player.yaw,
        horizontalSpeed(this.player.velocity),
        simDt
      );
      if (pkRes.started) {
        this.sound.playStartGate();
        this.pushHudSnapshot(true);
      }
      if (pkRes.checkpointReached) {
        const ahead =
          pkRes.checkpointReached.deltaMs === null || pkRes.checkpointReached.deltaMs <= 0;
        this.sound.playCheckpointChime(ahead);
        this.pushHudSnapshot(true);
      }
      if (pkRes.outOfBoundsRespawn) {
        const preservedPeak = pkRes.outOfBoundsRespawn.fullReset ? 0 : this.player.peakSpeed;
        this.player = createInitialPlayerState(
          pkRes.outOfBoundsRespawn.pos,
          pkRes.outOfBoundsRespawn.yaw
        );
        this.player.peakSpeed = preservedPeak;
        this.vhsJitterTimer = 0.1;
        this.sound.playOutOfBounds();
        this.pushHudSnapshot(true);
      }

      const ghostPose = this.parkour.getGhostPose();
      if (ghostPose) {
        this.parkourCourse.ghostGroup.visible = true;
        this.parkourCourse.ghostGroup.position.set(ghostPose.x, ghostPose.y, ghostPose.z);
        this.parkourCourse.ghostGroup.rotation.y = ghostPose.yaw;
      } else {
        this.parkourCourse.ghostGroup.visible = false;
      }

      // 4. Sync Camera & Dynamic Speed FOV (no weapon viewmodel)
      this.trauma = Math.max(0, this.trauma - dt * 2.4);
      this.syncCameraToPlayer(dt);
      this.updateCameraFov(dt);

      // 5. Finish Gate Completion
      if (pkRes.finished) {
        this.sound.playParkourFinish(pkRes.isNewRecord);
        this.outcome = 'complete';
        this.setPhase('gameover');
      }
      return;
    }

    // 3. Step Targets / Bots & Incoming Combat
    this.targets.update(
      simDt,
      this.simTimeSec,
      this.player.position,
      this.scenario,
      true,
      () => this.sound.playTelegraph(),
      (dmg) => this.handlePlayerDamaged(dmg),
      () => this.sound.playTargetSpawn()
    );

    // 4. Sync Camera, FOV, Trauma Shake, & Weapon Viewmodel
    this.trauma = Math.max(0, this.trauma - dt * 2.4);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.6);
    this.hitmarkerTimer = Math.max(0, this.hitmarkerTimer - dt);
    this.syncCameraToPlayer(dt);
    this.updateCameraFov(dt);
    this.animateViewmodel(dt, nowMs);

    // 5. Check Scenario Completion / Victory / Defeat
    if (this.scenario === 'duel-trial' && this.metrics.kills >= DUEL_TARGET_KILLS) {
      this.finishScenario('victory');
    } else if (this.timeRemaining <= 0) {
      this.finishScenario(this.scenario === 'duel-trial' ? 'victory' : 'complete');
    }
  }

  private fireCurrentWeapon(): void {
    const spec = WEAPONS[this.weapon];
    this.fireCooldown = spec.fireIntervalSec;
    recordShotFired(this.metrics);
    this.sound.playWeaponFire(this.weapon);

    // 1. Sync camera to the EXACT pre-shot aim orientation (zero new recoil, zero random shake)
    // so the bullet & tracer fire pixel-exact through the center crosshair!
    this.syncCameraToPlayer(0, false);
    this.camera.updateMatrixWorld(true);

    // Micro-spread for SMG only; Revolver & Railgun are 0-spread deterministic center raycasts!
    if (spec.spreadRad > 0) {
      this._centerNdc.set(
        (Math.random() * 2 - 1) * spec.spreadRad,
        (Math.random() * 2 - 1) * spec.spreadRad
      );
    } else {
      this._centerNdc.set(0, 0);
    }

    this._raycaster.setFromCamera(this._centerNdc, this.camera);
    this._raycaster.far = this.scenario === 'online-1v1' ? 190 : 140;

    // Dedicated Online 1v1 Duel hitscan against RemoteDuelistRig + Megastructure Complex walls
    if (this.scenario === 'online-1v1' && this.duelArena) {
      const worldHits = this._raycaster.intersectObjects(this.duelArena.collidableMeshes, false);
      const remoteHits =
        this.remoteRig && this.remoteRig.root.visible
          ? this._raycaster.intersectObjects(this.remoteRig.hitboxMeshes, false)
          : [];
      const closestWorldDist = worldHits.length > 0 ? worldHits[0].distance : Infinity;
      const hit =
        remoteHits.length > 0 && remoteHits[0].distance < closestWorldDist ? remoteHits[0] : null;

      this._vecA.copy(this.camera.position);
      this._vecB.set(0.19, -0.15, -0.92).applyQuaternion(this.camera.quaternion);
      this._vecA.add(this._vecB);

      if (hit) {
        this._vecC.copy(hit.point);
      } else if (worldHits.length > 0) {
        this._vecC.copy(worldHits[0].point);
      } else {
        this._vecC.copy(this._raycaster.ray.origin).addScaledVector(this._raycaster.ray.direction, 120);
      }
      this.spawnBeamTracer(this._vecA, this._vecC, spec.beamColor, spec.beamRadius, spec.beamDurationSec);

      // Replicate shot tracer to opponent
      this.duelNet?.sendShot({
        origin: { x: this._vecA.x, y: this._vecA.y, z: this._vecA.z },
        hitPos: { x: this._vecC.x, y: this._vecC.y, z: this._vecC.z },
        weapon: this.weapon,
      });

      applyWeaponRecoil(this.recoil, spec);
      this.trauma = Math.min(
        1,
        this.trauma + (this.weapon === 'railgun' ? 0.34 : this.weapon === 'revolver' ? 0.14 : 0.06)
      );

      if (!hit) {
        recordShotMiss(this.metrics);
        if (worldHits.length > 0) {
          this.spawnParticleBurst(worldHits[0].point, 0xd8dde3, 4, 4.5);
        }
        this.pushHudSnapshot(true);
        return;
      }

      const zone = ((hit.object.userData.hitZone as HitZone | undefined) ?? 'torso');
      const isHeadshot = zone === 'head';
      const damage = computeDuelZoneDamage(spec.baseDamage, zone);
      const nextRemoteHp = Math.max(0, this.onlineDuel.remoteHp - damage);
      const killed = nextRemoteHp <= 0;
      this.onlineDuel = { ...this.onlineDuel, remoteHp: nextRemoteHp };
      this.remoteRig?.triggerHitFlash();

      recordHit(this.metrics, damage, isHeadshot, killed);
      this.sound.playHitmarker(isHeadshot, killed, this.metrics.combo);

      this.hitmarkerTimer = isHeadshot || killed ? 0.2 : 0.13;
      this.hitmarkerCrit = isHeadshot;
      this.hitmarkerKill = killed;

      if (killed) {
        this.hitstopTimer = this.weapon === 'railgun' ? 0.045 : 0.025;
        this.spawnParticleBurst(hit.point, isHeadshot ? 0xffc42e : 0xff3b5c, 20, 10.5);
      } else {
        this.spawnParticleBurst(hit.point, isHeadshot ? 0xffd02f : 0xffffff, 7, 5.8);
      }

      this.duelNet?.sendHit({
        zone,
        damage,
        weapon: this.weapon,
        attackerRole: this.onlineDuel.role,
      });

      if (killed && this.onlineDuel.role === 'host') {
        this.resolveHostRoundWinner('host');
      } else {
        this.pushHudSnapshot(true);
      }
      return;
    }

    // Raycast against target hitboxes AND arena geometry so walls block shots cleanly
    const hitMeshes = this.targets.getRaycastHitMeshes();
    const targetHits = this._raycaster.intersectObjects(hitMeshes, false);
    const worldHits = this._raycaster.intersectObject(this.arena.group, true);

    const closestWorldDist = worldHits.length > 0 ? worldHits[0].distance : Infinity;
    const hit = targetHits.length > 0 && targetHits[0].distance < closestWorldDist ? targetHits[0] : null;

    // Compute tracer start (world-space muzzle offset) and exact crosshair impact point
    this._vecA.copy(this.camera.position);
    this._vecB.set(0.19, -0.15, -0.92).applyQuaternion(this.camera.quaternion);
    this._vecA.add(this._vecB);

    if (hit) {
      this._vecC.copy(hit.point);
    } else if (worldHits.length > 0) {
      this._vecC.copy(worldHits[0].point);
    } else {
      this._vecC.copy(this._raycaster.ray.origin).addScaledVector(this._raycaster.ray.direction, 80);
    }
    this.spawnBeamTracer(this._vecA, this._vecC, spec.beamColor, spec.beamRadius, spec.beamDurationSec);

    // 2. Apply post-shot camera recoil & trauma AFTER the deterministic center raycast completes
    applyWeaponRecoil(this.recoil, spec);
    this.trauma = Math.min(1, this.trauma + (this.weapon === 'railgun' ? 0.34 : this.weapon === 'revolver' ? 0.14 : 0.06));

    if (!hit) {
      recordShotMiss(this.metrics);
      if (worldHits.length > 0) {
        this.spawnParticleBurst(worldHits[0].point, 0xd8dde3, 4, 4.5);
      }
      this.pushHudSnapshot(true);
      return;
    }

    const meta = this.targets.getMetaForMesh(hit.object);
    if (!meta) return;
    const target = this.targets.findTarget(meta.targetId);
    if (!target) return;

    const isHeadshot = meta.zone === 'head';
    const damage = computeHitDamage(spec, meta.zone);
    const { killed, ttkMs } = this.targets.damageTarget(target, damage, this.simTimeSec);

    recordHit(this.metrics, damage, isHeadshot, killed, ttkMs);
    this.sound.playHitmarker(isHeadshot, killed, this.metrics.combo);

    this.hitmarkerTimer = isHeadshot || killed ? 0.19 : 0.12;
    this.hitmarkerCrit = isHeadshot;
    this.hitmarkerKill = killed;

    if (killed) {
      // Heavy impact hitstop + geometric explosion burst
      this.hitstopTimer = this.weapon === 'railgun' ? 0.045 : 0.025;
      const burstColor = target.kind === 'tracking-drone' ? 0x00f0ff : isHeadshot ? 0xffc42e : 0xff451a;
      this.spawnParticleBurst(hit.point, burstColor, 18, 9.5);
      // Slight health recovery on kill in Duel Trial
      if (this.scenario === 'duel-trial') {
        this.playerHp = Math.min(this.maxPlayerHp, this.playerHp + 15);
      }
    } else {
      this.spawnParticleBurst(hit.point, isHeadshot ? 0xffd02f : 0xffffff, 6, 5.5);
    }

    this.pushHudSnapshot(true);
  }

  private handlePlayerDamaged(damage: number): void {
    if (this.phase !== 'playing') return;
    this.playerHp = Math.max(0, this.playerHp - damage);
    this.damageFlash = 0.85;
    this.trauma = Math.min(1, this.trauma + 0.48);
    this.sound.playPlayerHurt();

    if (this.playerHp <= 0) {
      this.finishScenario('defeat');
    } else {
      this.pushHudSnapshot(true);
    }
  }

  private finishScenario(outcome: 'victory' | 'defeat' | 'complete'): void {
    this.outcome = outcome;
    this.bestScores[this.scenario] = saveBestScore(this.scenario, this.metrics.score);
    this.sound.playScenarioFinish(outcome !== 'defeat');
    this.setPhase('gameover');
  }

  private syncCameraToPlayer(dt: number, includeShake = true): void {
    const rightX = Math.cos(this.player.yaw);
    const rightZ = -Math.sin(this.player.yaw);

    // Subtle decaying trauma^2 camera shake (omitted during deterministic hitscan raycasts)
    const shakeAmt = includeShake ? this.trauma * this.trauma : 0;
    const shakeYaw = shakeAmt * (Math.random() * 2 - 1) * 0.018;
    const shakePitch = shakeAmt * (Math.random() * 2 - 1) * 0.018;

    this.camera.position.set(
      this.player.position.x + rightX * this.player.leanOffset,
      this.player.position.y + this.player.eyeHeight,
      this.player.position.z + rightZ * this.player.leanOffset
    );

    const recoilPitchRad = (this.recoil.pitchDeg * Math.PI) / 180;
    const rollRad = (this.player.cameraRollDeg * Math.PI) / 180;

    this._euler.set(
      THREE.MathUtils.clamp(this.player.pitch + recoilPitchRad + shakePitch, -1.54, 1.54),
      this.player.yaw + shakeYaw,
      rollRad,
      'YXZ'
    );
    this.camera.quaternion.setFromEuler(this._euler);
    void dt;
  }

  private animateViewmodel(dt: number, nowMs: number): void {
    const speed = horizontalSpeed(this.player.velocity);
    if (this.player.grounded && !this.player.isSliding && speed > 1.0) {
      this.weaponBobPhase += dt * Math.min(speed * 1.35, 13);
    }
    const bobX = Math.cos(this.weaponBobPhase) * 0.008 * Math.min(speed / 7.5, 1.2);
    const bobY = Math.abs(Math.sin(this.weaponBobPhase)) * 0.009 * Math.min(speed / 7.5, 1.2);
    const slideDrop = this.player.isSliding ? -0.045 : 0;

    this.vmRoot.position.set(
      0.25 + bobX + this.player.leanDir * 0.04,
      -0.18 - bobY + slideDrop,
      -0.48 + this.recoil.kickZ
    );
    this.vmRoot.rotation.set(
      (this.recoil.pitchDeg * Math.PI) / 180 * 2.0,
      0.055,
      ((this.player.cameraRollDeg * 0.4) * Math.PI) / 180
    );
    void nowMs;
  }

  private spawnParticleBurst(origin: THREE.Vector3, hexColor: number, count: number, speed: number): void {
    this._color.setHex(hexColor);
    for (let i = 0; i < count; i++) {
      const idx = this.particleCursor;
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      const p = this.particles[idx];
      p.active = true;
      p.pos.copy(origin);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI - Math.PI * 0.35;
      const spd = speed * (0.45 + Math.random() * 0.75);
      p.vel.set(
        Math.cos(theta) * Math.cos(phi) * spd,
        Math.sin(phi) * spd + 2.4,
        Math.sin(theta) * Math.cos(phi) * spd
      );
      p.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      p.rotVel.set(Math.random() * 14 - 7, Math.random() * 14 - 7, Math.random() * 14 - 7);
      p.scale = 0.7 + Math.random() * 0.9;
      p.life = 0.38 + Math.random() * 0.28;
      p.maxLife = p.life;
      this.particleMesh.setColorAt(idx, this._color);
    }
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private spawnBeamTracer(
    start: THREE.Vector3,
    end: THREE.Vector3,
    colorHex: string,
    radius: number,
    duration: number
  ): void {
    const dir = this._vecB.subVectors(end, start);
    const len = dir.length();
    if (len < 0.05) return;

    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex),
      transparent: true,
      opacity: 0.95,
    });
    const mesh = new THREE.Mesh(this.beamGeo, mat);
    mesh.position.copy(start).addScaledVector(dir, 0.5);
    mesh.scale.set(radius, len, radius);
    mesh.quaternion.setFromUnitVectors(this._upAxis, dir.normalize());
    this.scene.add(mesh);

    this.beams.push({ mesh, mat, life: duration, maxLife: duration });
  }

  private stepEffects(dt: number): void {
    // Update pooled geometric explosion shards
    let dirtyParticles = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      dirtyParticles = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this._dummyMat.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, this._dummyMat);
        continue;
      }
      p.vel.y -= 18.0 * dt;
      p.pos.addScaledVector(p.vel, dt);
      if (p.pos.y < 0.08) {
        p.pos.y = 0.08;
        p.vel.y *= -0.35;
      }
      p.rot.x += p.rotVel.x * dt;
      p.rot.y += p.rotVel.y * dt;
      p.rot.z += p.rotVel.z * dt;
      const s = p.scale * (p.life / p.maxLife);
      this._dummyQuat.setFromEuler(p.rot);
      this._dummyScale.set(s, s, s);
      this._dummyMat.compose(p.pos, this._dummyQuat, this._dummyScale);
      this.particleMesh.setMatrixAt(i, this._dummyMat);
    }
    if (dirtyParticles) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }

    // Update weapon beam tracers
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.scene.remove(b.mesh);
        b.mat.dispose();
        this.beams.splice(i, 1);
      } else {
        b.mat.opacity = Math.max(0, b.life / b.maxLife);
      }
    }

    // Update floating 3D damage popups
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.age += dt;
      pop.velY -= 6.5 * dt;
      pop.worldPos.y += pop.velY * dt;
      if (pop.age >= pop.maxAge) {
        this.popups.splice(i, 1);
      }
    }
  }

  private renderFrame(): void {
    this.renderer.clear();
    this.postProcess.render({
      bloom: this.graphics.bloom,
      motionBlur: this.graphics.motionBlur && this.phase === 'playing',
      vhsEnabled: this.graphics.vhsEnabled,
      vhsIntensity: this.graphics.vhsIntensity,
      vhsDownsample: this.graphics.vhsDownsample,
    });
    if ((this.phase === 'playing' || this.phase === 'paused') && !this.isUnarmedScenario()) {
      this.renderer.clearDepth();
      this.renderer.render(this.vmScene, this.vmCamera);
    }
  }

  private projectDamagePopups(): DamagePopup[] {
    if (this.popups.length === 0) return [];
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const out: DamagePopup[] = [];
    for (let i = 0; i < this.popups.length; i++) {
      const p = this.popups[i];
      this._vecA.copy(p.worldPos).project(this.camera);
      // Guard world-to-screen projection strictly inside frustum
      if (this._vecA.z < -1 || this._vecA.z > 1) continue;
      const sx = ((this._vecA.x + 1) * 0.5) * w;
      const sy = (-(this._vecA.y - 1) * 0.5) * h;
      const t = p.age / p.maxAge;
      const opacity = t < 0.7 ? 1 : Math.max(0, 1 - (t - 0.7) / 0.3);
      const scale = p.isHeadshot ? 1.18 + Math.max(0, (0.15 - t) * 2.2) : 1.0;
      out.push({
        id: p.id,
        amount: p.amount,
        isHeadshot: p.isHeadshot,
        screenX: sx,
        screenY: sy,
        opacity,
        scale,
      });
    }
    return out;
  }

  private pushHudSnapshot(force: boolean): void {
    void force;
    const speed = horizontalSpeed(this.player.velocity);
    let movementState: HudSnapshot['movementState'] = 'GROUND';
    if (this.player.slingshotTimer > 0) movementState = 'SLINGSHOT';
    else if (this.player.dashFovPulse > 5.0) movementState = 'DASH';
    else if (this.player.isWallRunning) movementState = 'WALLRUN';
    else if (this.player.isSliding) movementState = 'SLIDE';
    else if (!this.player.grounded) movementState = 'AIR';

    const dynamicSpreadPx = Math.min(
      18,
      (!this.player.grounded ? 5 : 0) + Math.min(speed * 0.45, 9) + this.recoil.pitchDeg * 1.4
    );

    const snapshot: HudSnapshot = {
      phase: this.phase,
      scenario: this.scenario,
      weapon: this.weapon,
      unarmed: this.isUnarmedScenario(),
      timeRemaining: this.timeRemaining,
      score: this.metrics.score,
      bestScore: Math.max(this.bestScores[this.scenario], this.metrics.score),
      kills: this.metrics.kills,
      shotsFired: this.metrics.shotsFired,
      shotsHit: this.metrics.shotsHit,
      headshots: this.metrics.headshots,
      accuracy: computeAccuracyPct(this.metrics),
      avgTtkMs: computeAvgTtkMs(this.metrics),
      kpm: computeKpm(this.metrics),
      combo: this.metrics.combo,
      speed,
      peakSpeed: this.player.peakSpeed,
      movementState,
      dashCooldownRatio: Math.max(0, Math.min(1, 1 - this.player.dashCooldown / PHYSICS.DASH_COOLDOWN)),
      nearPole: this.player.nearPoleId !== null,
      isGrounded: this.player.grounded,
      isSliding: this.player.isSliding,
      isWallRunning: this.player.isWallRunning,
      leanDir: this.player.leanDir,
      playerHp: this.playerHp,
      maxPlayerHp: this.maxPlayerHp,
      duelTargetKills: DUEL_TARGET_KILLS,
      pointerLocked: this.pointerLocked,
      dynamicSpreadPx,
      hitmarker: {
        active: this.hitmarkerTimer > 0,
        isCrit: this.hitmarkerCrit,
        isKill: this.hitmarkerKill,
        intensity: Math.min(1, this.hitmarkerTimer / 0.16),
      },
      damagePopups: this.projectDamagePopups(),
      damageFlash: this.damageFlash,
      outcome: this.outcome,
      parkour: this.parkour.getSnapshot(this.scenario === 'brutalist-run'),
      onlineDuel: { ...this.onlineDuel },
      activeMusicTrack: this.activeMusicTrack,
    };

    this.onHudUpdate(snapshot);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    this.unbindEvents();

    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }

    this.unloadDuelArena(true);
    this.unlockGameKeys();
    this.music.dispose();
    this.sound.dispose();
    this.targets.dispose();
    this.atmosphere.dispose();
    this.vfx.dispose();
    this.postProcess.dispose();
    if (this.csm) {
      this.csm.remove();
      this.csm.dispose();
    }
    this.beamGeo.dispose();
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();

    for (const b of this.beams) {
      b.mat.dispose();
    }
    for (const g of this.arena.disposables.geometries) g.dispose();
    for (const m of this.arena.disposables.materials) m.dispose();
    for (const t of this.arena.disposables.textures) t.dispose();
    for (const g of this.parkourCourse.disposables.geometries) g.dispose();
    for (const m of this.parkourCourse.disposables.materials) m.dispose();
    for (const t of this.parkourCourse.disposables.textures) t.dispose();
    this.weaponArsenal.dispose();
    this.envRT?.dispose();

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
