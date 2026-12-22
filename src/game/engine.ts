import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GameAudio } from './audio';
import {
  BLADE_FORWARD_OFFSET,
  GRID_SIZE,
  PALETTE,
  ROAD_RECTS,
  SHOP_ZONE,
  WORLD_HALF,
  getBladeWidth,
  getComboGraceDuration,
  getStormConfig,
  getTopSpeed,
} from './config';
import { buildTown, createSnowplowTruck, type TownAssets, type TruckRig } from './models';
import {
  clearSnowDirtyRect,
  createSimulation,
  purchaseUpgrade,
  stepSimulation,
} from './simulation';
import { createProceduralTextures, type ProceduralTextures } from './textures';
import type {
  CameraMode,
  GameMode,
  HudSnapshot,
  InputState,
  SimulationState,
  UpgradeKey,
} from './types';

const STORAGE_BEST_KEY = 'pinecrest_plow_best_v1';

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _dummy = new THREE.Object3D();

interface PuffParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
  kind: 'snow' | 'smoke' | 'gold';
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
}

export class SnowplowEngine {
  private container: HTMLElement;
  private minimapCanvas: HTMLCanvasElement | null = null;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ProceduralTextures;
  private audio: GameAudio;
  private town: TownAssets;
  private truckRig: TruckRig;
  private sunLight: THREE.DirectionalLight;
  private sim: SimulationState;
  private cameraMode: CameraMode = 'isometric';

  // Dynamic snow blanket geometry
  private snowMesh: THREE.Mesh;
  private snowGeo: THREE.PlaneGeometry;
  private snowPosAttr: THREE.BufferAttribute;
  private snowColAttr: THREE.BufferAttribute;

  // Pooled particles (InstancedMesh for crisp GPU/CPU speed)
  private readonly MAX_PUFFS = 220;
  private puffs: PuffParticle[] = [];
  private puffCursor = 0;
  private puffMesh: THREE.InstancedMesh;
  private puffColor = new THREE.Color();

  // Falling ambient snowflakes
  private snowPoints: THREE.Points;
  private snowFlakePositions: Float32Array;
  private readonly FLAKE_COUNT = 520;

  // Loop & timing state
  private frameId = 0;
  private disposed = false;
  private lastTime = 0;
  private worldTime = 0;
  private hitstopTimer = 0;
  private shakeTrauma = 0;
  private smokeTimer = 0;
  private minimapTimer = 0;
  private hudTimer = 0;
  private titleAngle = 2.15;
  private toastSeq = 0;
  private lastToast: HudSnapshot['lastToast'] = null;
  private toastExpireAt = 0;
  private resizeObserver: ResizeObserver;
  private currentLookAt = new THREE.Vector3(-4, 1.2, 0);
  private currentCamPos = new THREE.Vector3(-34, 29, 32);

  // Input state
  private keys = new Set<string>();
  private justPressed = new Set<string>();
  private touchInput: Partial<InputState> = {};

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.tabIndex = 0;
    this.renderer.domElement.dataset.testid = 'game-canvas';
    container.appendChild(this.renderer.domElement);

    // Scene, alpine sky background & matching horizon fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PALETTE.fog);
    this.scene.fog = new THREE.FogExp2(PALETTE.fog, 0.0068);

    // Mandatory RoomEnvironment IBL
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Camera (angled 3D isometric feel via tight FOV perspective camera)
    this.camera = new THREE.PerspectiveCamera(36, width / height, 0.5, 340);
    this.camera.position.copy(this.currentCamPos);
    this.camera.lookAt(this.currentLookAt);

    // Crisp warm golden-afternoon sun vs cool alpine slate-blue sky contrast
    const hemi = new THREE.HemisphereLight(0x9bc4ee, 0x627791, 0.62);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xffd7a1, 1.48);
    this.sunLight.position.set(36, 32, 24);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    const d = 48;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 140;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const rim = new THREE.DirectionalLight(0xa3cbf2, 0.55);
    rim.position.set(-40, 22, -32);
    this.scene.add(rim);

    // Procedural textures & audio
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.audio = new GameAudio();

    // Load best score from localStorage
    let savedBest = 0;
    try {
      savedBest = Number(localStorage.getItem(STORAGE_BEST_KEY) || 0) || 0;
    } catch {
      savedBest = 0;
    }

    // Create initial simulation
    this.sim = createSimulation(1, 0, undefined, savedBest);

    // Build town & hero snowplow truck
    this.town = buildTown(this.textures);
    this.scene.add(this.town.group);

    this.truckRig = createSnowplowTruck(this.textures);
    this.scene.add(this.truckRig.root);
    this.syncTruckTransform();

    // Build dynamic snow blanket mesh covering (-WORLD_HALF..+WORLD_HALF)
    const segs = GRID_SIZE - 1;
    this.snowGeo = new THREE.PlaneGeometry(WORLD_HALF * 2, WORLD_HALF * 2, segs, segs);
    this.snowGeo.rotateX(-Math.PI / 2);
    this.snowPosAttr = this.snowGeo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(GRID_SIZE * GRID_SIZE * 3);
    this.snowColAttr = new THREE.BufferAttribute(colors, 3);
    this.snowGeo.setAttribute('color', this.snowColAttr);

    const snowMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      bumpMap: this.textures.snowBump,
      bumpScale: 0.055,
      roughness: 0.9,
      metalness: 0.02,
    });
    this.snowMesh = new THREE.Mesh(this.snowGeo, snowMat);
    this.snowMesh.receiveShadow = true;
    this.scene.add(this.snowMesh);
    this.syncSnowMesh(true);

    // Build pooled puff particles (InstancedMesh spheres)
    for (let i = 0; i < this.MAX_PUFFS; i++) {
      this.puffs.push({
        active: false,
        x: 0, y: -20, z: 0,
        vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1, scale: 0.2,
        kind: 'snow',
      });
    }
    const puffGeo = new THREE.IcosahedronGeometry(0.32, 1);
    const puffMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.85,
      metalness: 0.05,
    });
    this.puffMesh = new THREE.InstancedMesh(puffGeo, puffMat, this.MAX_PUFFS);
    this.puffMesh.frustumCulled = false;
    this.scene.add(this.puffMesh);
    for (let i = 0; i < this.MAX_PUFFS; i++) {
      _dummy.position.set(0, -30, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.puffMesh.setMatrixAt(i, _dummy.matrix);
      this.puffMesh.setColorAt(i, this.puffColor.setHex(0xffffff));
    }

    // Build ambient falling snow
    this.snowFlakePositions = new Float32Array(this.FLAKE_COUNT * 3);
    for (let i = 0; i < this.FLAKE_COUNT; i++) {
      this.snowFlakePositions[i * 3] = (Math.random() - 0.5) * 95;
      this.snowFlakePositions[i * 3 + 1] = Math.random() * 28;
      this.snowFlakePositions[i * 3 + 2] = (Math.random() - 0.5) * 95;
    }
    const flakeGeo = new THREE.BufferGeometry();
    flakeGeo.setAttribute('position', new THREE.BufferAttribute(this.snowFlakePositions, 3));
    const flakeMat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.52,
      map: this.textures.particleSoft,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(flakeGeo, flakeMat);
    this.scene.add(this.snowPoints);

    // Pre-warm shaders on GPU
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Attach listeners
    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    // Sync ?autostart=1
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      this.startShift(1);
    } else {
      this.syncBodyState('title');
      // Place camera cleanly over Central Plaza & Main Street on frame 0
      this.currentLookAt.set(-2, 1.5, -2);
      this.currentCamPos.set(
        Math.cos(this.titleAngle) * 44,
        28,
        Math.sin(this.titleAngle) * 44
      );
      this.camera.position.copy(this.currentCamPos);
      this.camera.lookAt(this.currentLookAt);
      this.pushHud();
    }

    // Paint frame 0 immediately so first paint is never an empty fog canvas
    this.renderer.render(this.scene, this.camera);

    this.lastTime = performance.now();
    this.scheduleNextFrame();
  }

  public setMinimapCanvas(canvas: HTMLCanvasElement | null): void {
    this.minimapCanvas = canvas;
    if (canvas) {
      this.drawMinimap();
    }
  }

  public startShift(stormLevel = 1): void {
    this.audio.unlock();
    const keepCoins = stormLevel > 1 ? Math.floor(this.sim.coins) : 0;
    const keepUpgrades = stormLevel > 1 ? { ...this.sim.upgrades } : undefined;
    const best = this.sim.bestScore;
    this.sim = createSimulation(stormLevel, keepCoins, keepUpgrades, best);
    this.sim.mode = 'playing';
    this.truckRig.setBladeWidth(getBladeWidth(this.sim.upgrades.bladeWidth));
    this.syncSnowMesh(true);
    this.syncTruckTransform();
    this.keys.clear();
    this.justPressed.clear();
    this.touchInput = {};
    this.hitstopTimer = 0;
    this.shakeTrauma = 0;
    if (stormLevel > 1) {
      this.pushToast(`Storm ${stormLevel}: ${getStormConfig(stormLevel).name}`, 'storm');
    }
    this.syncBodyState('playing');
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.renderer.domElement.focus();
    this.drawMinimap();
    this.pushHud();
  }

  public restartCurrentStorm(): void {
    this.startShift(this.sim.stormLevel);
  }

  public nextStorm(): void {
    const next = Math.min(3, this.sim.stormLevel + 1);
    this.startShift(next);
  }

  public returnToTitle(): void {
    this.sim = createSimulation(1, 0, undefined, this.sim.bestScore);
    this.sim.mode = 'title';
    this.truckRig.setBladeWidth(getBladeWidth(1));
    this.syncSnowMesh(true);
    this.syncTruckTransform();
    this.keys.clear();
    this.audio.updateContinuous(false, 0, false, false, 1);
    this.syncBodyState('title');
    this.pushHud();
  }

  public togglePause(): void {
    if (this.sim.mode === 'playing') {
      this.sim.mode = 'paused';
      this.keys.clear();
      this.audio.updateContinuous(false, 0, false, false, 1);
      this.syncBodyState('paused');
      this.pushHud();
    } else if (this.sim.mode === 'paused') {
      this.sim.mode = 'playing';
      this.syncBodyState('playing');
      this.renderer.domElement.focus();
      this.pushHud();
    } else if (this.sim.mode === 'shop') {
      this.closeShop();
    }
  }

  public openShop(): void {
    if (this.sim.mode !== 'playing') return;
    this.audio.unlock();
    this.sim.mode = 'shop';
    this.keys.clear();
    this.audio.updateContinuous(false, 0, false, false, 1);
    this.syncBodyState('shop');
    this.pushHud();
  }

  public closeShop(): void {
    if (this.sim.mode !== 'shop') return;
    this.sim.mode = 'playing';
    this.syncBodyState('playing');
    this.renderer.domElement.focus();
    this.pushHud();
  }

  public buyUpgrade(key: UpgradeKey): boolean {
    this.audio.unlock();
    const ok = purchaseUpgrade(this.sim, key);
    if (ok) {
      this.truckRig.setBladeWidth(getBladeWidth(this.sim.upgrades.bladeWidth));
      this.audio.playUpgrade();
      this.spawnBurst(this.sim.truck.x, 1.4, this.sim.truck.z, 14, 'gold');
      this.pushToast('Upgrade installed!', 'upgrade');
      this.pushHud();
    }
    return ok;
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.audio.toggleMute();
    this.pushHud();
  }

  public toggleCameraMode(): void {
    this.cameraMode = this.cameraMode === 'isometric' ? 'chase' : 'isometric';
    this.pushHud();
  }

  public setTouchControl(control: keyof InputState, active: boolean): void {
    this.touchInput[control] = active;
    if (active) this.audio.unlock();
  }

  private pushToast(text: string, tone: NonNullable<HudSnapshot['lastToast']>['tone']): void {
    this.toastSeq++;
    this.lastToast = { id: this.toastSeq, text, tone };
    this.toastExpireAt = this.worldTime + 2.3;
  }

  private syncBodyState(mode: GameMode): void {
    document.body.dataset.state = mode === 'shop' ? 'shop' : mode;
  }

  private handleResize(): void {
    const w = Math.max(this.container.clientWidth, 1);
    const h = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }
    this.audio.unlock();

    if (this.sim.mode === 'title') {
      if (code === 'Enter' || code === 'Space') {
        this.startShift(1);
      }
      return;
    }

    if (code === 'KeyM' && !e.repeat) {
      this.toggleMute();
      return;
    }
    if (code === 'KeyC' && !e.repeat) {
      this.toggleCameraMode();
      return;
    }
    if ((code === 'Escape' || code === 'KeyP') && !e.repeat) {
      if (this.sim.mode === 'shop') this.closeShop();
      else if (this.sim.mode === 'playing' || this.sim.mode === 'paused') this.togglePause();
      return;
    }
    if (code === 'KeyE' && !e.repeat) {
      if (this.sim.mode === 'playing') this.openShop();
      else if (this.sim.mode === 'shop') this.closeShop();
      return;
    }
    if (code === 'KeyR' && !e.repeat && (this.sim.mode === 'playing' || this.sim.mode === 'paused')) {
      this.restartCurrentStorm();
      return;
    }
    if (this.sim.mode === 'gameover' && (code === 'Enter' || code === 'Space') && !e.repeat) {
      if (this.sim.victory && this.sim.stormLevel < 3) this.nextStorm();
      else this.restartCurrentStorm();
      return;
    }

    if (!this.keys.has(code)) {
      this.justPressed.add(code);
    }
    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keys.clear();
    this.justPressed.clear();
    this.touchInput = {};
    this.audio.updateContinuous(false, 0, false, false, 1);
  };

  private handleVisibility = (): void => {
    if (document.hidden) {
      this.handleBlur();
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibility);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
  }

  private sampleInput(): InputState {
    return {
      forward: this.keys.has('KeyW') || this.keys.has('ArrowUp') || !!this.touchInput.forward,
      backward: this.keys.has('KeyS') || this.keys.has('ArrowDown') || !!this.touchInput.backward,
      left: this.keys.has('KeyA') || this.keys.has('ArrowLeft') || !!this.touchInput.left,
      right: this.keys.has('KeyD') || this.keys.has('ArrowRight') || !!this.touchInput.right,
      drift: this.keys.has('Space') || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || !!this.touchInput.drift,
      justPressedDrift: this.justPressed.has('Space'),
    };
  }

  private spawnPuff(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    scale: number,
    maxLife: number,
    kind: PuffParticle['kind']
  ): void {
    const p = this.puffs[this.puffCursor];
    this.puffCursor = (this.puffCursor + 1) % this.MAX_PUFFS;
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.life = 0;
    p.maxLife = maxLife;
    p.scale = scale;
    p.kind = kind;
  }

  private spawnBurst(x: number, y: number, z: number, count: number, kind: PuffParticle['kind']): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 2.2 + Math.random() * 5.2;
      this.spawnPuff(
        x + (Math.random() - 0.5) * 0.8,
        y + Math.random() * 0.4,
        z + (Math.random() - 0.5) * 0.8,
        Math.cos(a) * spd,
        2.5 + Math.random() * 3.8,
        Math.sin(a) * spd,
        kind === 'gold' ? 0.55 + Math.random() * 0.35 : 0.7 + Math.random() * 0.65,
        kind === 'gold' ? 0.55 + Math.random() * 0.3 : 0.55 + Math.random() * 0.4,
        kind
      );
    }
  }

  private syncSnowMesh(forceAll = false): void {
    const sim = this.sim;
    if (!sim.snowDirty && !forceAll) return;

    const minX = forceAll ? 0 : Math.max(0, sim.dirtyMinX - 1);
    const maxX = forceAll ? GRID_SIZE - 1 : Math.min(GRID_SIZE - 1, sim.dirtyMaxX + 1);
    const minZ = forceAll ? 0 : Math.max(0, sim.dirtyMinZ - 1);
    const maxZ = forceAll ? GRID_SIZE - 1 : Math.min(GRID_SIZE - 1, sim.dirtyMaxZ + 1);

    const posArr = this.snowPosAttr.array as Float32Array;
    const colArr = this.snowColAttr.array as Float32Array;

    for (let gz = minZ; gz <= maxZ; gz++) {
      for (let gx = minX; gx <= maxX; gx++) {
        const idx = gz * GRID_SIZE + gx;
        const depth = sim.snow[idx];
        const isClearable = sim.clearableMask[idx] === 1;
        const isBonus = sim.driftBonusCells[idx] === 1;

        let y: number;
        if (depth <= 0.04) {
          y = -0.14; // dipped cleanly below crisp asphalt road
        } else if (isClearable) {
          y = 0.03 + depth * 0.46;
        } else {
          // Soft fluffy roadside snowbanks
          y = 0.18 + Math.min(depth, 1.5) * 0.42;
        }
        posArr[idx * 3 + 1] = y;

        // Strong readable contrast between clearable cream road snow, cool-blue snowbanks, and golden bonus drifts!
        if (isBonus && depth > 0.2) {
          colArr[idx * 3] = 1.0;
          colArr[idx * 3 + 1] = 0.87;
          colArr[idx * 3 + 2] = 0.58;
        } else if (isClearable) {
          const shade = 0.86 + Math.min(0.1, depth * 0.08);
          colArr[idx * 3] = shade * 0.93;
          colArr[idx * 3 + 1] = shade * 0.96;
          colArr[idx * 3 + 2] = shade;
        } else {
          colArr[idx * 3] = 0.68;
          colArr[idx * 3 + 1] = 0.77;
          colArr[idx * 3 + 2] = 0.88;
        }
      }
    }

    this.snowPosAttr.needsUpdate = true;
    this.snowColAttr.needsUpdate = true;
    this.snowGeo.computeVertexNormals();
    clearSnowDirtyRect(sim);
  }

  private syncTruckTransform(): void {
    const t = this.sim.truck;
    this.truckRig.root.position.set(t.x, 0, t.z);
    this.truckRig.root.rotation.y = t.heading;

    // Tactile body roll during drifts + slight bounce while plowing snow
    const targetRoll = t.steerAngle * Math.min(t.speed / 12, 1) * (t.isDrifting ? 0.22 : 0.1);
    const bob = t.bladePlowing ? Math.sin(this.worldTime * 34) * 0.025 : Math.sin(this.worldTime * 6) * 0.008;
    this.truckRig.bodyTilt.rotation.z += (targetRoll - this.truckRig.bodyTilt.rotation.z) * 0.18;
    this.truckRig.bodyTilt.position.y = bob;

    // Spin & steer wheels
    for (const w of this.truckRig.frontWheels) {
      w.rotation.y = t.steerAngle;
      w.children[0].rotation.x = t.wheelSpin;
    }
    for (const w of this.truckRig.rearWheels) {
      w.children[0].rotation.x = t.wheelSpin;
    }

    // Subtle blade angle tilt while plowing
    this.truckRig.bladePivot.rotation.y = -t.steerAngle * 0.16;
    this.truckRig.beaconGroup.rotation.y = this.worldTime * 6.5;

    // Hit flash on solid bump
    const flash = t.hitFlash > 0 ? 0.45 : 0;
    for (const mat of this.truckRig.bodyMaterials) {
      mat.emissive.setHex(flash > 0 ? 0xffffff : 0x000000);
      mat.emissiveIntensity = flash;
    }
  }

  private updateTownAmbience(dt: number): void {
    // Rotating clocktower hands
    if (this.town.clockHourHand && this.town.clockMinuteHand) {
      this.town.clockMinuteHand.rotation.z = -this.worldTime * 0.18;
      this.town.clockHourHand.rotation.z = -this.worldTime * 0.025 - 0.8;
    }

    // Shop beacon bob & spin
    this.town.shopBeacon.rotation.y += dt * 1.9;
    this.town.shopBeacon.position.y = 3.15 + Math.sin(this.worldTime * 2.8) * 0.3;
    const pulseScale = 1 + Math.sin(this.worldTime * 3.2) * 0.06;
    this.town.shopRing.scale.set(pulseScale, pulseScale, 1);

    // Living shuttle car cruising along the North Ridge / Outer Ring perimeter loop
    const car = this.town.townCarRig;
    car.t = (car.t + dt * car.speed) % 1;
    const perim = car.t * 4;
    let cx = 0;
    let cz = 0;
    let rotY = 0;
    if (perim < 1) {
      cx = -32 + perim * 64;
      cz = -28;
      rotY = Math.PI / 2;
    } else if (perim < 2) {
      cx = 32;
      cz = -28 + (perim - 1) * 56;
      rotY = 0;
    } else if (perim < 3) {
      cx = 32 - (perim - 2) * 64;
      cz = 28;
      rotY = -Math.PI / 2;
    } else {
      cx = -32;
      cz = 28 - (perim - 3) * 56;
      rotY = Math.PI;
    }
    car.group.position.set(cx, 0.26, cz);
    car.group.rotation.y = rotY;

    // Gentle chimney smoke puffs
    this.smokeTimer += dt;
    if (this.smokeTimer > 0.32 && this.town.chimneyAnchors.length > 0) {
      this.smokeTimer = 0;
      const idx = Math.floor(Math.random() * this.town.chimneyAnchors.length);
      const a = this.town.chimneyAnchors[idx];
      this.spawnPuff(
        a.x,
        a.y,
        a.z,
        0.55 + Math.random() * 0.35,
        1.25 + Math.random() * 0.55,
        -0.3 + Math.random() * 0.6,
        0.75,
        2.6,
        'smoke'
      );
    }

    // Falling snow update
    const wind = getStormConfig(this.sim.stormLevel).windStrength;
    const pos = this.snowFlakePositions;
    for (let i = 0; i < this.FLAKE_COUNT; i++) {
      const i3 = i * 3;
      pos[i3] += (0.85 * wind + Math.sin(this.worldTime + i) * 0.35) * dt;
      pos[i3 + 1] -= (2.8 + (i % 5) * 0.35) * dt;
      pos[i3 + 2] += 0.45 * wind * dt;

      if (pos[i3 + 1] < 0) pos[i3 + 1] = 28;
      if (pos[i3] > 48) pos[i3] = -48;
      if (pos[i3 + 2] > 48) pos[i3 + 2] = -48;
    }
    this.snowPoints.geometry.attributes.position.needsUpdate = true;
  }

  private updatePuffs(dt: number): void {
    let anyChange = false;
    for (let i = 0; i < this.MAX_PUFFS; i++) {
      const p = this.puffs[i];
      if (!p.active) continue;
      anyChange = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _dummy.position.set(0, -30, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.puffMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      if (p.kind === 'smoke') {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
      } else {
        p.vy -= 9.8 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.y < 0.15) {
          p.y = 0.15;
          p.vy *= -0.25;
          p.vx *= 0.65;
          p.vz *= 0.65;
        }
      }

      const ratio = p.life / p.maxLife;
      const s = p.kind === 'smoke'
        ? p.scale * (0.6 + ratio * 1.65)
        : p.scale * (1 - ratio * 0.85);
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.scale.setScalar(Math.max(0.01, s));
      _dummy.rotation.set(p.life * 2, p.life * 1.4, 0);
      _dummy.updateMatrix();
      this.puffMesh.setMatrixAt(i, _dummy.matrix);

      if (p.kind === 'gold') {
        this.puffColor.setHex(0xffcf4f);
      } else if (p.kind === 'smoke') {
        this.puffColor.setRGB(0.86, 0.89, 0.94);
      } else {
        this.puffColor.setHex(0xffffff);
      }
      this.puffMesh.setColorAt(i, this.puffColor);
    }

    if (anyChange) {
      this.puffMesh.instanceMatrix.needsUpdate = true;
      if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true;
    }
  }

  private updateCamera(dt: number): void {
    const t = this.sim.truck;
    if (this.sim.mode === 'title') {
      this.titleAngle += dt * 0.11;
      const radius = 46;
      _camTarget.set(-2, 1.5, -2);
      _camPos.set(
        Math.cos(this.titleAngle) * radius,
        28 + Math.sin(this.titleAngle * 0.7) * 2.0,
        Math.sin(this.titleAngle) * radius
      );
    } else if (this.cameraMode === 'isometric') {
      // Steeper classic 3D isometric follow camera so cabin roofs never block Main Street sightline!
      _camTarget.set(t.x + t.vx * 0.22, 0.6, t.z + t.vz * 0.22);
      _camPos.set(_camTarget.x - 16, 29.5, _camTarget.z + 18.5);
    } else {
      // Dynamic trailing chase camera
      const backX = -Math.sin(t.heading);
      const backZ = -Math.cos(t.heading);
      _camTarget.set(t.x + Math.sin(t.heading) * 3.5, 1.8, t.z + Math.cos(t.heading) * 3.5);
      _camPos.set(t.x + backX * 14.5, 8.6, t.z + backZ * 14.5);
    }

    const alpha = 1 - Math.exp(-9.5 * dt);
    this.currentLookAt.lerp(_camTarget, alpha);
    this.currentCamPos.lerp(_camPos, alpha);

    // Decaying trauma shake
    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTrauma > 0) {
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.2);
      const mag = this.shakeTrauma * this.shakeTrauma * 0.85;
      shakeX = (Math.random() * 2 - 1) * mag;
      shakeY = (Math.random() * 2 - 1) * mag;
    }

    this.camera.position.set(
      this.currentCamPos.x + shakeX,
      this.currentCamPos.y + shakeY,
      this.currentCamPos.z
    );
    this.camera.lookAt(this.currentLookAt);

    // Keep shadow frustum centered near player for razor-sharp shadows
    if (!this.isSoftwareGl) {
      this.sunLight.position.set(t.x + 28, 46, t.z + 24);
      this.sunLight.target.position.set(t.x, 0, t.z);
    }
  }

  private drawMinimap(): void {
    const canvas = this.minimapCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const s = w / (WORLD_HALF * 2);
    const toX = (wx: number) => (wx + WORLD_HALF) * s;
    const toY = (wz: number) => (wz + WORLD_HALF) * s;

    ctx.fillStyle = '#dce8f3';
    ctx.fillRect(0, 0, w, h);

    // Draw road outlines
    ctx.fillStyle = '#9aa8b8';
    for (const r of ROAD_RECTS) {
      ctx.fillRect(toX(r.x1), toY(r.z1), (r.x2 - r.x1) * s, (r.z2 - r.z1) * s);
    }

    // Draw cleared road cells cleanly in dark asphalt
    ctx.fillStyle = '#33404f';
    const step = 2;
    const cellW = step * s + 0.5;
    for (let gz = 0; gz < GRID_SIZE; gz += step) {
      for (let gx = 0; gx < GRID_SIZE; gx += step) {
        const idx = gz * GRID_SIZE + gx;
        if (this.sim.clearableMask[idx] === 1 && this.sim.snow[idx] <= 0.12) {
          ctx.fillRect(gx * s, gz * s, cellW, cellW);
        }
      }
    }

    // Shop marker (warm gold square)
    ctx.fillStyle = '#f0b429';
    ctx.fillRect(toX(SHOP_ZONE.x) - 4, toY(SHOP_ZONE.z) - 4, 8, 8);
    ctx.strokeStyle = '#242d3a';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(toX(SHOP_ZONE.x) - 4, toY(SHOP_ZONE.z) - 4, 8, 8);

    // Player chevron
    const px = toX(this.sim.truck.x);
    const py = toY(this.sim.truck.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-this.sim.truck.heading + Math.PI);
    ctx.fillStyle = '#d63e30';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 4.5);
    ctx.lineTo(0, 2);
    ctx.lineTo(-4.5, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private pushHud(): void {
    const sim = this.sim;
    const storm = getStormConfig(sim.stormLevel);
    const graceDur = getComboGraceDuration(sim.upgrades.saltSpreader);
    if (this.lastToast && this.worldTime > this.toastExpireAt) {
      this.lastToast = null;
    }

    this.callbacks.onHudUpdate({
      mode: sim.mode,
      cameraMode: this.cameraMode,
      muted: this.audio.isMuted(),
      stormLevel: sim.stormLevel,
      stormName: storm.name,
      targetPercent: storm.targetPercent,
      coins: Math.floor(sim.coins),
      runCoins: Math.floor(sim.runCoins),
      totalScore: Math.floor(sim.totalScore),
      bestScore: Math.floor(sim.bestScore),
      clearedPercent: sim.clearedPercent,
      timeRemaining: sim.timeRemaining,
      speedKmh: Math.round(sim.truck.speed * 3.2),
      isDrifting: sim.truck.isDrifting,
      driftCombo: sim.truck.driftCombo,
      driftScore: Math.round(sim.truck.driftScore),
      comboGraceRatio: Math.max(0, Math.min(1, sim.truck.comboGraceTimer / graceDur)),
      maxCombo: sim.maxCombo,
      driftsBanked: sim.driftsBanked,
      inShopZone: sim.truck.inShopZone,
      victory: sim.victory,
      upgrades: { ...sim.upgrades },
      lastToast: this.lastToast,
    });
  }

  private saveBestScore(): void {
    try {
      localStorage.setItem(STORAGE_BEST_KEY, String(Math.floor(this.sim.bestScore)));
    } catch {
      // Ignore storage errors
    }
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    this.worldTime += dt;

    // Hitstop pauses simulation physics briefly on heavy snow drift bursts / bumps
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
    } else if (this.sim.mode === 'playing') {
      const input = this.sampleInput();
      const prevMode = this.sim.mode;
      const ev = stepSimulation(this.sim, input, dt);
      this.justPressed.clear();

      // Emit snow-spray particles off blade tips while plowing
      if (ev.snowClearedCells > 0) {
        const t = this.sim.truck;
        const bw = getBladeWidth(this.sim.upgrades.bladeWidth) / 2;
        const fwdX = Math.sin(t.heading);
        const fwdZ = Math.cos(t.heading);
        const rightX = Math.cos(t.heading);
        const rightZ = -Math.sin(t.heading);
        const bx = t.x + fwdX * BLADE_FORWARD_OFFSET;
        const bz = t.z + fwdZ * BLADE_FORWARD_OFFSET;
        const count = Math.min(6, 1 + Math.floor(ev.snowClearedCells / 2));
        for (let i = 0; i < count; i++) {
          const side = i % 2 === 0 ? 1 : -1;
          this.spawnPuff(
            bx + rightX * (side * (bw * 0.72)),
            0.45,
            bz + rightZ * (side * (bw * 0.72)),
            rightX * side * (2.6 + Math.random() * 2.4) + t.vx * 0.25,
            1.8 + Math.random() * 2.1,
            rightZ * side * (2.6 + Math.random() * 2.4) + t.vz * 0.25,
            0.55 + Math.random() * 0.35,
            0.45 + Math.random() * 0.25,
            'snow'
          );
        }
        if (ev.snowClearedCells >= 4) this.audio.playCoinPlink();
      }

      // Rear tire snow roost while drifting!
      if (this.sim.truck.isDrifting) {
        const t = this.sim.truck;
        const backX = -Math.sin(t.heading);
        const backZ = -Math.cos(t.heading);
        this.spawnPuff(
          t.x + backX * 1.45 + (Math.random() - 0.5) * 1.2,
          0.35,
          t.z + backZ * 1.45 + (Math.random() - 0.5) * 1.2,
          -t.vx * 0.22 + (Math.random() - 0.5) * 2.2,
          1.4 + Math.random() * 1.2,
          -t.vz * 0.22 + (Math.random() - 0.5) * 2.2,
          0.7 + Math.random() * 0.4,
          0.48,
          'snow'
        );
      }

      if (ev.driftBurstHit) {
        this.audio.playDriftPop();
        this.hitstopTimer = 0.032;
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.35);
        this.spawnBurst(ev.driftBurstHit.x, 0.9, ev.driftBurstHit.z, 16, 'snow');
        this.pushToast(`Deep Drift +$${ev.driftBurstHit.coins}`, 'bonus');
        this.pushHud();
      }

      if (ev.driftBanked) {
        this.audio.playComboBank(ev.driftBanked.combo);
        this.spawnBurst(ev.driftBanked.x, 1.4, ev.driftBanked.z, 12, 'gold');
        this.pushToast(`Drift x${ev.driftBanked.combo}  +$${ev.driftBanked.coins}`, 'combo');
        this.pushHud();
      }

      if (ev.collisionIntensity > 0) {
        this.audio.playBump(ev.collisionIntensity);
        this.shakeTrauma = Math.min(1, this.shakeTrauma + ev.collisionIntensity * 0.45);
        this.hitstopTimer = ev.collisionIntensity > 0.65 ? 0.04 : 0;
        _vec3A.set(this.sim.truck.x, 0.7, this.sim.truck.z);
        this.spawnBurst(_vec3A.x, _vec3A.y, _vec3A.z, 8, 'snow');
      }

      if (ev.shiftWon || ev.shiftTimedOut) {
        this.saveBestScore();
        if (this.sim.victory) this.audio.playVictory();
        this.audio.updateContinuous(false, 0, false, false, 1);
        this.syncBodyState('gameover');
        this.pushHud();
      } else if (prevMode !== this.sim.mode) {
        this.syncBodyState(this.sim.mode);
      }

      // Sync continuous synth
      const speedNorm = Math.min(1, this.sim.truck.speed / getTopSpeed(this.sim.upgrades.enginePower));
      this.audio.updateContinuous(
        this.sim.mode === 'playing',
        speedNorm,
        this.sim.truck.bladePlowing,
        this.sim.truck.isDrifting,
        this.sim.truck.driftCombo
      );
    }

    this.syncSnowMesh();
    this.syncTruckTransform();
    this.updateTownAmbience(dt);
    this.updatePuffs(dt);
    this.updateCamera(dt);

    this.renderer.render(this.scene, this.camera);

    // Throttled HUD & minimap updates (~10Hz)
    this.hudTimer += dt;
    if (this.hudTimer >= 0.1) {
      this.hudTimer = 0;
      if (this.sim.mode === 'playing') {
        this.pushHud();
      }
    }

    this.minimapTimer += dt;
    if (this.minimapTimer >= 0.18 && this.sim.mode === 'playing') {
      this.minimapTimer = 0;
      this.drawMinimap();
    }

    this.scheduleNextFrame();
  };

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (sync && state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(this.tick, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.resizeObserver.disconnect();
    this.audio.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
