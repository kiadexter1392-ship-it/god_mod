import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { WORLD_RADIUS, getLocationById } from './config';
import {
  buildTownEnvironment,
  createHumanoidRig,
  type HumanoidRig,
  type TownAnimatedRefs,
} from './models';
import { buildInterior, type InteriorLayout } from './interiors';
import {
  createRigMotionState,
  stepMotionTowardsTarget,
  type LocomotionPose,
  type RigMotionState,
} from './locomotion';
import { clamp, distance2D, isNightTime } from './simulation';
import { createMeadowTexture } from './textures';
import type { LocationId, PlayerMode, RemotePeer, Resident, ResidentProjection, WorldState } from './types';

export interface PeerProjection {
  id: string;
  name: string;
  shirt: string;
  x: number;
  y: number;
  visible: boolean;
  speech: string;
}

export interface EngineCallbacks {
  onSelectResident: (id: string) => void;
  onMovePlayerTarget: (x: number, z: number) => void;
  onPlayerMoveTick: (x: number, z: number, heading: number) => void;
  onProjections: (items: ResidentProjection[]) => void;
  onPeerProjections?: (items: PeerProjection[]) => void;
  onThunder?: () => void;
}

export interface MoveInputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
}

const _vec3 = new THREE.Vector3();
const _targetTop = new THREE.Color();
const _targetHor = new THREE.Color();
const _dayTop = new THREE.Color('#3b7cc4');
const _dayHor = new THREE.Color('#c8e2f6');
const _sunsetTop = new THREE.Color('#5a4b85');
const _sunsetHor = new THREE.Color('#f2a66f');
const _nightTop = new THREE.Color('#091020');
const _nightHor = new THREE.Color('#1a2a47');
const _cloudyTop = new THREE.Color('#667788');
const _cloudyHor = new THREE.Color('#b4c0cb');
const _stormTop = new THREE.Color('#222a38');
const _stormHor = new THREE.Color('#445063');
const _snowTop = new THREE.Color('#96aec2');
const _snowHor = new THREE.Color('#dce8f2');
const _fogTop = new THREE.Color('#9fb0ba');
const _fogHor = new THREE.Color('#cad4da');

export class LivingWorldEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private isSoftwareGl: boolean;
  private callbacks: EngineCallbacks;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private sunOrb: THREE.Mesh;
  private groundMat: THREE.MeshStandardMaterial;
  private windowMats: THREE.MeshStandardMaterial[] = [];
  private lampMats: THREE.MeshStandardMaterial[] = [];
  private foliageMats: THREE.MeshStandardMaterial[] = [];
  private townGroup: THREE.Group;
  private townAnim: TownAnimatedRefs;

  private activeInteriorId: LocationId | null = null;
  private interiorCache = new Map<LocationId, InteriorLayout>();
  private interiorPlayerPos = { x: 0, z: 3.1, heading: Math.PI };
  private activeConversation: { aId: string; bId: string } | null = null;
  private talkArcLine: THREE.Line;

  private playerRig: HumanoidRig;
  private playerMotion: RigMotionState;
  private residentRigs = new Map<string, HumanoidRig>();
  private residentMotions = new Map<string, RigMotionState>();
  private residentHitboxes: THREE.Mesh[] = [];
  private groundPlaneMesh: THREE.Mesh;

  private rainPoints: THREE.Points;
  private rainPos: Float32Array;
  private activeWeatherMode = 'sunny';
  private guideBeacon: THREE.Mesh;

  // Stormy lightning bolt & sky flash impulse
  private lightningLine: THREE.Line;
  private lightningTimer = 0;
  private lightningCooldown = 5.5;
  private lightningFlash = 0;

  // Fading snow footprints ring buffer
  private snowPrints: Array<{ mesh: THREE.Mesh; age: number }> = [];
  private snowPrintCursor = 0;
  private lastFootprintPos = new Map<string, { x: number; z: number; left: boolean }>();

  // Optional First-Person camera state
  private cameraMode: 'third' | 'first' = 'third';
  private fpYaw = Math.PI;
  private fpPitch = 0;
  private isDraggingLook = false;
  private lastLookPos = { x: 0, y: 0 };

  // Remote multiplayer peers
  private remotePeers: RemotePeer[] = [];
  private remotePeerRigs = new Map<string, { rig: HumanoidRig; motion: RigMotionState; shirt: string }>();

  private worldRef: WorldState;
  private playerMode: PlayerMode = 'god';
  private selectedId: string | null = null;
  private moveInput: MoveInputState = { forward: false, backward: false, left: false, right: false };
  private joystickVec = { x: 0, y: 0 };

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private pointerDownPos = { x: 0, y: 0 };

  private frameId = 0;
  private disposed = false;
  private lastTs = 0;
  private elapsed = 0;
  private lastProjectionTs = 0;

  private onResizeBound: () => void;
  private onPointerDownBound: (e: PointerEvent) => void;
  private onPointerMoveBound: (e: PointerEvent) => void;
  private onPointerUpBound: (e: PointerEvent) => void;
  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;

  constructor(container: HTMLElement, initialWorld: WorldState, callbacks: EngineCallbacks) {
    this.container = container;
    this.worldRef = initialWorld;
    this.callbacks = callbacks;

    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = _dayHor.clone();
    this.scene.fog = new THREE.FogExp2('#c8e2f6', 0.0048);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const aspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(45, aspect, 0.5, 260);
    this.camera.position.set(0, 24, 34);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.07;
    this.controls.maxPolarAngle = Math.PI / 2.12;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 68;
    this.controls.target.set(0, 1.4, 2);
    this.controls.update();

    this.hemiLight = new THREE.HemisphereLight('#c4e1fa', '#5b7047', 0.96);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff0cf', 1.75);
    this.sunLight.position.set(30, 44, 24);
    this.sunLight.castShadow = !this.isSoftwareGl;
    if (this.sunLight.castShadow) {
      this.sunLight.shadow.mapSize.set(2048, 2048);
      this.sunLight.shadow.camera.left = -42;
      this.sunLight.shadow.camera.right = 42;
      this.sunLight.shadow.camera.top = 42;
      this.sunLight.shadow.camera.bottom = -42;
      this.sunLight.shadow.bias = -0.0005;
      this.sunLight.shadow.normalBias = 0.03;
    }
    this.scene.add(this.sunLight);

    this.sunOrb = new THREE.Mesh(
      new THREE.SphereGeometry(3.5, 16, 12),
      new THREE.MeshBasicMaterial({ color: '#fff3c4' })
    );
    this.sunOrb.position.set(42, 48, -42);
    this.scene.add(this.sunOrb);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const gTex = createMeadowTexture();
    gTex.anisotropy = maxAniso;
    this.groundMat = new THREE.MeshStandardMaterial({
      map: gTex,
      roughness: 0.95,
      metalness: 0.0,
      color: '#e5ecd8',
    });
    this.groundPlaneMesh = new THREE.Mesh(new THREE.CircleGeometry(115, 48), this.groundMat);
    this.groundPlaneMesh.rotation.x = -Math.PI / 2;
    this.groundPlaneMesh.receiveShadow = true;
    this.scene.add(this.groundPlaneMesh);

    const { town, anim } = buildTownEnvironment(
      !this.isSoftwareGl,
      maxAniso,
      this.windowMats,
      this.lampMats,
      this.foliageMats
    );
    this.townGroup = town;
    this.townAnim = anim;
    this.scene.add(town);

    const arcGeo = new THREE.BufferGeometry().setFromPoints(
      Array.from({ length: 17 }, () => new THREE.Vector3())
    );
    this.talkArcLine = new THREE.Line(
      arcGeo,
      new THREE.LineBasicMaterial({ color: '#f2c15a', transparent: true, opacity: 0.85 })
    );
    this.talkArcLine.visible = false;
    this.scene.add(this.talkArcLine);

    const count = 460;
    this.rainPos = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      this.rainPos[i * 3] = (Math.random() - 0.5) * 95;
      this.rainPos[i * 3 + 1] = Math.random() * 34;
      this.rainPos[i * 3 + 2] = (Math.random() - 0.5) * 95;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    this.rainPoints = new THREE.Points(
      rainGeo,
      new THREE.PointsMaterial({ color: '#dcebf7', size: 0.34, transparent: true, opacity: 0.82 })
    );
    this.rainPoints.visible = false;
    this.scene.add(this.rainPoints);

    this.playerRig = createHumanoidRig(initialWorld.player, true, !this.isSoftwareGl, 'player');
    this.playerMotion = createRigMotionState(
      initialWorld.player.x,
      initialWorld.player.z,
      initialWorld.player.heading,
      this.playerRig.baseBobPhase
    );
    this.playerRig.root.position.set(initialWorld.player.x, 0, initialWorld.player.z);
    this.scene.add(this.playerRig.root);

    this.guideBeacon = new THREE.Mesh(
      new THREE.RingGeometry(1.5, 2.2, 32),
      new THREE.MeshBasicMaterial({
        color: '#f2c15a',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
    );
    this.guideBeacon.rotation.x = -Math.PI / 2;
    this.guideBeacon.position.set(0, 0.14, 0);
    this.guideBeacon.visible = false;
    this.scene.add(this.guideBeacon);

    // Jagged 3D lightning bolt for stormy weather
    const boltGeo = new THREE.BufferGeometry().setFromPoints(
      Array.from({ length: 10 }, () => new THREE.Vector3())
    );
    this.lightningLine = new THREE.Line(
      boltGeo,
      new THREE.LineBasicMaterial({ color: '#eef8ff', transparent: true, opacity: 0.95 })
    );
    this.lightningLine.visible = false;
    this.scene.add(this.lightningLine);

    // Pool of soft fading snow footprint decals
    const printGeo = new THREE.CircleGeometry(0.14, 8);
    printGeo.rotateX(-Math.PI / 2);
    printGeo.scale(0.85, 1, 1.35);
    for (let i = 0; i < 48; i += 1) {
      const mesh = new THREE.Mesh(
        printGeo,
        new THREE.MeshBasicMaterial({
          color: '#9db4c9',
          transparent: true,
          opacity: 0,
          depthWrite: false,
        })
      );
      mesh.position.y = 0.025;
      mesh.visible = false;
      this.scene.add(mesh);
      this.snowPrints.push({ mesh, age: 99 });
    }

    this.syncResidents(initialWorld.residents);

    this.onResizeBound = () => this.handleResize();
    this.onPointerDownBound = (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.lastLookPos = { x: e.clientX, y: e.clientY };
      if (this.playerMode === 'human' && this.cameraMode === 'first') {
        this.isDraggingLook = true;
      }
    };
    this.onPointerMoveBound = (e) => {
      if (!this.isDraggingLook || this.playerMode !== 'human' || this.cameraMode !== 'first') return;
      const dx = e.clientX - this.lastLookPos.x;
      const dy = e.clientY - this.lastLookPos.y;
      this.lastLookPos = { x: e.clientX, y: e.clientY };
      this.fpYaw -= dx * 0.0055;
      this.fpPitch = clamp(this.fpPitch - dy * 0.0045, -0.58, 0.58);
    };
    this.onPointerUpBound = (e) => {
      this.isDraggingLook = false;
      this.handlePointerUp(e);
    };
    this.onKeyDownBound = (e) => this.handleKey(e, true);
    this.onKeyUpBound = (e) => this.handleKey(e, false);

    window.addEventListener('resize', this.onResizeBound);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    this.renderer.domElement.addEventListener('pointerup', this.onPointerUpBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);

    this.applyAtmosphere(0);
    this.animateEnvironment(0);
    this.renderer.render(this.scene, this.camera);
    this.emitProjections();

    this.lastTs = performance.now();
    this.scheduleNextTick();
  }

  public syncWorld(world: WorldState, playerMode: PlayerMode, selectedId: string | null) {
    this.worldRef = world;
    this.playerMode = playerMode;
    this.selectedId = selectedId;
    this.controls.enabled = playerMode === 'god';
    const hideHead = playerMode === 'human' && this.cameraMode === 'first';
    this.playerRig.headGroup.visible = !hideHead;
    if (this.playerRig.aura) {
      this.playerRig.aura.visible = playerMode === 'god' && !world.player.auraHidden;
    }
    this.playerRig.selectionRing.visible = playerMode === 'god' && !world.player.auraHidden;
    this.syncResidents(world.residents);
  }

  public setCameraMode(mode: 'third' | 'first') {
    if (this.cameraMode === mode) return;
    this.cameraMode = mode;
    if (mode === 'first') {
      const h = this.activeInteriorId ? this.interiorPlayerPos.heading : this.worldRef.player.heading;
      this.fpYaw = h;
      this.fpPitch = -0.04;
    }
    const hideHead = this.playerMode === 'human' && mode === 'first';
    this.playerRig.headGroup.visible = !hideHead;
    if (this.playerRig.aura) {
      this.playerRig.aura.visible = this.playerMode === 'god' && !this.worldRef.player.auraHidden;
    }
    this.playerRig.selectionRing.visible = this.playerMode === 'god' && !this.worldRef.player.auraHidden;
  }

  public syncRemotePeers(peers: RemotePeer[]) {
    this.remotePeers = peers;
    const activeIds = new Set<string>();
    for (const peer of peers) {
      activeIds.add(peer.id);
      const existing = this.remotePeerRigs.get(peer.id);
      if (!existing || existing.shirt !== peer.shirt) {
        if (existing) this.scene.remove(existing.rig.root);
        const rig = createHumanoidRig(
          {
            skin: '#e5bc98',
            hair: '#2a221d',
            shirt: peer.shirt || '#3c8bd4',
            pants: '#2c3340',
            accent: '#7ce8c3',
          },
          false,
          !this.isSoftwareGl,
          'peer'
        );
        const mat = rig.selectionRing.material as THREE.MeshBasicMaterial;
        mat.color.set('#5ee7b7');
        mat.opacity = 0.7;
        rig.root.position.set(peer.x, 0, peer.z);
        rig.root.rotation.y = peer.heading;
        this.scene.add(rig.root);
        this.remotePeerRigs.set(peer.id, {
          rig,
          motion: createRigMotionState(peer.x, peer.z, peer.heading, rig.baseBobPhase),
          shirt: peer.shirt,
        });
      }
    }
    for (const [id, entry] of this.remotePeerRigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.rig.root);
        this.remotePeerRigs.delete(id);
      }
    }
  }

  public setMoveInput(key: keyof MoveInputState, active: boolean) {
    this.moveInput[key] = active;
  }

  public setJoystickVector(x: number, y: number) {
    this.joystickVec.x = clamp(x, -1, 1);
    this.joystickVec.y = clamp(y, -1, 1);
  }

  public setActiveInterior(locationId: LocationId | null) {
    if (this.activeInteriorId === locationId) return;
    // Hide previous interior if any
    if (this.activeInteriorId) {
      const prev = this.interiorCache.get(this.activeInteriorId);
      if (prev) prev.group.visible = false;
    }
    this.activeInteriorId = locationId;

    if (locationId) {
      let layout = this.interiorCache.get(locationId);
      if (!layout) {
        layout = buildInterior(locationId, !this.isSoftwareGl);
        this.interiorCache.set(locationId, layout);
        this.scene.add(layout.group);
      }
      layout.group.visible = true;
      this.interiorPlayerPos = { x: layout.entryPos.x, z: layout.entryPos.z, heading: Math.PI };
      this.playerMotion = createRigMotionState(layout.entryPos.x, layout.entryPos.z, Math.PI, this.playerRig.baseBobPhase);
      let slotIdx = 0;
      for (const r of this.worldRef.residents) {
        if (r.currentLocationId !== locationId) continue;
        const slot = layout.residentSlots[slotIdx % layout.residentSlots.length];
        slotIdx += 1;
        const m = this.residentMotions.get(r.id);
        const rig = this.residentRigs.get(r.id);
        if (m) {
          m.x = slot.x;
          m.z = slot.z;
          m.heading = slot.heading;
          m.smoothSpeed = 0;
          m.walkWeight = 0;
        }
        if (rig) {
          rig.root.position.set(slot.x, 0, slot.z);
          rig.root.rotation.y = slot.heading;
        }
      }
      this.townGroup.visible = false;
      this.groundPlaneMesh.visible = false;
      this.sunOrb.visible = false;
      this.rainPoints.visible = false;
      this.guideBeacon.visible = false;
      this.scene.background = new THREE.Color(layout.bgColor);
      this.scene.fog = null;
      this.camera.position.set(0, 10.6, 12.2);
      this.controls.target.set(0, 1.0, -0.6);
      this.controls.update();
    } else {
      this.playerMotion = createRigMotionState(
        this.worldRef.player.x,
        this.worldRef.player.z,
        this.worldRef.player.heading,
        this.playerRig.baseBobPhase
      );
      for (const r of this.worldRef.residents) {
        const m = this.residentMotions.get(r.id);
        const rig = this.residentRigs.get(r.id);
        if (m) {
          m.x = r.x;
          m.z = r.z;
          m.heading = r.heading;
          m.smoothSpeed = 0;
          m.walkWeight = 0;
        }
        if (rig) {
          rig.root.position.set(r.x, 0, r.z);
          rig.root.rotation.y = r.heading;
        }
      }
      this.townGroup.visible = true;
      this.groundPlaneMesh.visible = true;
      this.scene.fog = new THREE.FogExp2('#c8e2f6', 0.0048);
      this.camera.position.set(this.worldRef.player.x, 22, this.worldRef.player.z + 30);
      this.controls.target.set(this.worldRef.player.x, 1.4, this.worldRef.player.z);
      this.controls.update();
      this.applyAtmosphere(0.1);
    }
    this.emitProjections();
  }

  public setActiveConversationPair(aId: string | null, bId: string | null) {
    this.activeConversation = aId && bId ? { aId, bId } : null;
  }

  public focusResident(id: string) {
    const r = this.worldRef.residents.find((x) => x.id === id);
    if (!r) return;
    if (this.playerMode === 'god' && !this.activeInteriorId) {
      this.controls.target.set(r.x, 1.4, r.z);
    }
  }

  public captureSnapshotDataUrl(): string {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/jpeg', 0.88);
  }

  public captureResidentPhoto(residentId: string): string {
    const photographer = this.worldRef.residents.find((r) => r.id === residentId);
    const p = this.worldRef.player;
    const savedPos = this.camera.position.clone();
    const savedTarget = this.controls.target.clone();
    const savedQuat = this.camera.quaternion.clone();

    if (this.activeInteriorId) {
      const rig = this.residentRigs.get(residentId);
      const px = this.playerRig.root.position.x;
      const pz = this.playerRig.root.position.z;
      if (rig && rig.root.visible) {
        let dx = px - rig.root.position.x;
        let dz = pz - rig.root.position.z;
        const dist = Math.max(0.5, Math.hypot(dx, dz));
        dx /= dist;
        dz /= dist;
        this.camera.position.set(rig.root.position.x - dx * 1.9, 2.3, rig.root.position.z - dz * 1.9);
        this.camera.lookAt(px, 1.4, pz);
      } else {
        this.camera.position.set(0, 4.5, 6.2);
        this.camera.lookAt(px, 1.3, pz);
      }
    } else if (photographer) {
      let dx = p.x - photographer.x;
      let dz = p.z - photographer.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.5) {
        dx = 0;
        dz = 1;
      } else {
        dx /= dist;
        dz /= dist;
      }
      // Position camera just behind/beside photographer's shoulder looking toward the player
      const camX = photographer.x - dx * 2.2 + -dz * 0.9;
      const camZ = photographer.z - dz * 2.2 + dx * 0.9;
      this.camera.position.set(camX, 2.55, camZ);
      this.camera.lookAt(p.x, 1.45, p.z);
    } else {
      this.camera.position.set(p.x + 3.5, 2.8, p.z + 5.0);
      this.camera.lookAt(p.x, 1.4, p.z);
    }

    this.renderer.render(this.scene, this.camera);

    // Downscale cleanly to a compact portrait JPEG so storage & sync stay fast
    const srcCanvas = this.renderer.domElement;
    const outW = 480;
    const outH = Math.max(240, Math.round((srcCanvas.height / Math.max(1, srcCanvas.width)) * outW));
    const thumb = document.createElement('canvas');
    thumb.width = outW;
    thumb.height = outH;
    const ctx = thumb.getContext('2d');
    if (ctx) {
      ctx.drawImage(srcCanvas, 0, 0, outW, outH);
    }
    const dataUrl = ctx ? thumb.toDataURL('image/jpeg', 0.78) : srcCanvas.toDataURL('image/jpeg', 0.72);

    this.camera.position.copy(savedPos);
    this.camera.quaternion.copy(savedQuat);
    this.controls.target.copy(savedTarget);
    this.renderer.render(this.scene, this.camera);

    return dataUrl;
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResizeBound);
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDownBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    this.renderer.domElement.removeEventListener('pointerup', this.onPointerUpBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private syncResidents(residents: Resident[]) {
    const seen = new Set<string>();
    for (const r of residents) {
      seen.add(r.id);
      if (!this.residentRigs.has(r.id)) {
        const rig = createHumanoidRig(r.appearance, false, !this.isSoftwareGl, r.job);
        const hitbox = new THREE.Mesh(
          new THREE.BoxGeometry(1.2, 2.3, 1.2),
          new THREE.MeshBasicMaterial({ visible: false })
        );
        hitbox.position.y = 1.15;
        hitbox.userData.residentId = r.id;
        rig.root.add(hitbox);
        this.residentHitboxes.push(hitbox);
        rig.root.position.set(r.x, 0, r.z);
        rig.root.rotation.y = r.heading;
        this.residentRigs.set(r.id, rig);
        this.residentMotions.set(r.id, createRigMotionState(r.x, r.z, r.heading, rig.baseBobPhase));
        this.scene.add(rig.root);
      }
      const rig = this.residentRigs.get(r.id)!;
      const mat = rig.selectionRing.material as THREE.MeshBasicMaterial;
      mat.opacity = r.id === this.selectedId ? 0.94 : 0;
      mat.color.set(r.believesPlayerIsGod ? '#e0a84b' : '#45c496');
    }

    for (const [id, rig] of this.residentRigs.entries()) {
      if (!seen.has(id)) {
        this.scene.remove(rig.root);
        this.residentRigs.delete(id);
        this.residentMotions.delete(id);
        this.residentHitboxes = this.residentHitboxes.filter((h) => h.userData.residentId !== id);
      }
    }
  }

  private handleResize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private handleKey(e: KeyboardEvent, down: boolean) {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        this.moveInput.forward = down;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.moveInput.backward = down;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.moveInput.left = down;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.moveInput.right = down;
        break;
      default:
        break;
    }
  }

  private handlePointerUp(e: PointerEvent) {
    const moved = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (moved > 8) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const visibleHitboxes = this.residentHitboxes.filter((h) => h.parent?.visible !== false);
    const hitRes = this.raycaster.intersectObjects(visibleHitboxes, false);
    if (hitRes.length > 0) {
      const id = String(hitRes[0].object.userData.residentId ?? '');
      if (id) {
        this.callbacks.onSelectResident(id);
        return;
      }
    }

    if (this.playerMode === 'human' && this.cameraMode === 'third') {
      const hitGround = this.raycaster.intersectObject(this.groundPlaneMesh, false);
      if (hitGround.length > 0) {
        const pt = hitGround[0].point;
        this.callbacks.onMovePlayerTarget(
          clamp(pt.x, -WORLD_RADIUS + 4, WORLD_RADIUS - 4),
          clamp(pt.z, -WORLD_RADIUS + 4, WORLD_RADIUS - 4)
        );
      }
    }
  }

  private scheduleNextTick() {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 8);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(() => this.tick(), 75);
        }
      };
      this.frameId = window.setTimeout(poll, 8);
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private applyAtmosphere(dt: number) {
    if (this.activeInteriorId) {
      this.sunLight.intensity = 1.05;
      this.sunLight.color.set('#fff1d4');
      this.hemiLight.intensity = 1.0;
      this.rainPoints.visible = false;
      this.sunOrb.visible = false;
      return;
    }
    const s = this.worldRef.settings;
    const h = (((s.timeMinutes % 1440) + 1440) % 1440) / 60;
    const sunAngle = ((h - 6) / 12) * Math.PI;
    const sunY = Math.sin(sunAngle) * 52;
    const sunX = Math.cos(sunAngle) * 56;
    this.sunOrb.position.set(sunX, Math.max(-20, sunY), -48);
    const night = isNightTime(s);

    if (s.weather === 'stormy') {
      _targetTop.copy(_stormTop);
      _targetHor.copy(_stormHor);
    } else if (s.weather === 'snowy') {
      _targetTop.copy(_snowTop);
      _targetHor.copy(_snowHor);
    } else if (s.weather === 'foggy') {
      _targetTop.copy(_fogTop);
      _targetHor.copy(_fogHor);
    } else if (s.weather === 'cloudy' || s.weather === 'rainy') {
      _targetTop.copy(night ? _nightTop : _cloudyTop);
      _targetHor.copy(night ? _nightHor : _cloudyHor);
    } else if (h >= 17.5 && h < 20.0) {
      _targetTop.copy(_sunsetTop);
      _targetHor.copy(_sunsetHor);
    } else if (h >= 5.2 && h < 7.2) {
      _targetTop.copy(_sunsetTop).lerp(_dayTop, 0.45);
      _targetHor.copy(_sunsetHor).lerp(_dayHor, 0.4);
    } else if (night) {
      _targetTop.copy(_nightTop);
      _targetHor.copy(_nightHor);
    } else {
      _targetTop.copy(_dayTop);
      _targetHor.copy(_dayHor);
    }

    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 2.8);
    }
    const flashBoost = Math.max(s.activeFlash, this.lightningFlash);
    if (flashBoost > 0.1) {
      _targetHor.lerp(new THREE.Color('#eef6ff'), Math.min(0.75, flashBoost));
    }
    const lerpRate = Math.min(1, dt * 3 + 0.12);
    this.townAnim.skyUniforms.topColor.value.lerp(_targetTop, lerpRate);
    this.townAnim.skyUniforms.horizonColor.value.lerp(_targetHor, lerpRate);
    (this.scene.background as THREE.Color).copy(this.townAnim.skyUniforms.horizonColor.value);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(this.townAnim.skyUniforms.horizonColor.value);
      this.scene.fog.density =
        s.weather === 'foggy' ? 0.02 : s.weather === 'stormy' ? 0.012 : night ? 0.009 : 0.0046;
    }

    // Stars fade in at night
    const starMat = this.townAnim.stars.material as THREE.PointsMaterial;
    const targetStarOp = night && s.weather !== 'stormy' && s.weather !== 'foggy' ? 0.9 : 0;
    starMat.opacity = THREE.MathUtils.damp(starMat.opacity, targetStarOp, 2, dt || 0.1);

    const dayFactor = clamp(Math.sin(sunAngle), 0, 1);
    this.sunLight.position.set(Math.cos(sunAngle) * 38, Math.max(12, dayFactor * 44 + 8), 24);
    this.sunLight.intensity =
      (s.weather === 'stormy' ? 0.6 : s.weather === 'cloudy' || s.weather === 'rainy' ? 0.95 : 0.5 + dayFactor * 1.4) +
      flashBoost * 1.8;
    this.sunLight.color.set(h >= 17 && h < 20 ? '#ffc580' : night ? '#8eb2eb' : '#fff2d0');
    this.hemiLight.intensity = night ? 0.45 : 0.98;
    this.sunOrb.visible = sunY > -4 && s.weather !== 'foggy' && s.weather !== 'stormy';
    (this.sunOrb.material as THREE.MeshBasicMaterial).color.set(night ? '#dce8ff' : '#fff3c4');

    const lampIntensity = s.lightsOn === true ? 2.4 : s.lightsOn === false ? 0.06 : night ? 2.3 : 0.12;
    for (const m of this.windowMats) m.emissiveIntensity = lampIntensity * 0.72;
    for (const m of this.lampMats) m.emissiveIntensity = lampIntensity;

    if (s.season === 'winter' || s.weather === 'snowy') {
      this.groundMat.color.set('#e8f1f8');
      this.foliageMats[0]?.color.set('#5a7a7c');
      this.foliageMats[1]?.color.set('#84a0a2');
    } else if (s.season === 'autumn') {
      this.groundMat.color.set('#e2d0ad');
      this.foliageMats[0]?.color.set('#bd712f');
      this.foliageMats[1]?.color.set('#d9993c');
    } else if (s.season === 'summer') {
      this.groundMat.color.set('#e2e4be');
      this.foliageMats[0]?.color.set('#387230');
      this.foliageMats[1]?.color.set('#548f40');
    } else {
      this.groundMat.color.set('#e5ecd8');
      this.foliageMats[0]?.color.set('#3b7336');
      this.foliageMats[1]?.color.set('#538e42');
    }

    const showPrecip = s.weather === 'rainy' || s.weather === 'snowy' || s.weather === 'stormy';
    this.rainPoints.visible = showPrecip;
    if (showPrecip) {
      const mat = this.rainPoints.material as THREE.PointsMaterial;
      const isSnow = s.weather === 'snowy';
      if (this.activeWeatherMode !== s.weather) {
        this.activeWeatherMode = s.weather;
        mat.size = isSnow ? 0.45 : 0.28;
        mat.color.set(isSnow ? '#ffffff' : '#b8d7f0');
      }
      const fallSpeed = isSnow ? 4.8 : s.weather === 'stormy' ? 30 : 22;
      const attr = this.rainPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.rainPos.length; i += 3) {
        this.rainPos[i + 1] -= fallSpeed * dt;
        if (isSnow) this.rainPos[i] += Math.sin(this.elapsed + i) * dt * 1.1;
        if (this.rainPos[i + 1] < 0) {
          this.rainPos[i + 1] = 30 + Math.random() * 8;
        }
      }
      attr.needsUpdate = true;
    }

    // Stormy jagged lightning bolt strikes
    if (s.weather === 'stormy' && !this.activeInteriorId) {
      if (this.lightningTimer > 0) {
        this.lightningTimer -= dt;
        this.lightningLine.visible = this.lightningTimer > 0;
      } else {
        this.lightningLine.visible = false;
        this.lightningCooldown -= dt;
        if (this.lightningCooldown <= 0) {
          this.lightningCooldown = 4.5 + Math.random() * 5.5;
          this.lightningTimer = 0.22;
          this.lightningFlash = 0.92;
          const bx = (Math.random() - 0.5) * 44;
          const bz = -18 - Math.random() * 24;
          const attr = this.lightningLine.geometry.getAttribute('position') as THREE.BufferAttribute;
          let cx = bx;
          let cz = bz;
          for (let i = 0; i < 10; i += 1) {
            const t = i / 9;
            if (i > 0) {
              cx += (Math.random() - 0.5) * 3.2;
              cz += (Math.random() - 0.5) * 1.4;
            }
            attr.setXYZ(i, cx, 36 * (1 - t), cz);
          }
          attr.needsUpdate = true;
          this.lightningLine.visible = true;
          this.callbacks.onThunder?.();
        }
      }
    } else {
      this.lightningLine.visible = false;
    }
  }

  private animateEnvironment(dt: number) {
    // Flowing water ripple UVs
    for (const tex of this.townAnim.waterTextures) {
      tex.offset.x += dt * 0.06;
      tex.offset.y += dt * 0.04;
    }

    // Drifting clouds
    for (const cg of this.townAnim.clouds) {
      cg.position.x += cg.userData.speed * dt;
      if (cg.position.x > 70) cg.position.x = -70;
    }

    // Circling flapping birds
    for (const bg of this.townAnim.birds) {
      bg.userData.angle += bg.userData.speed * dt;
      const a = bg.userData.angle;
      const rad = bg.userData.radius;
      bg.position.set(
        Math.cos(a) * rad,
        bg.userData.height + Math.sin(this.elapsed * 1.5 + a) * 0.8,
        Math.sin(a) * rad
      );
      bg.rotation.y = -a;
      const flap = Math.sin(this.elapsed * 8 + a * 3) * 0.55;
      bg.children[0].rotation.z = flap;
      bg.children[1].rotation.z = -flap;
    }

    // Rising bakery chimney smoke puffs
    for (const puff of this.townAnim.smokePuffs) {
      const cycle = (this.elapsed * 0.45 + puff.userData.phase) % 1;
      puff.position.set(
        puff.userData.baseX + Math.sin(this.elapsed + cycle * 4) * 0.4,
        puff.userData.baseY + cycle * 4.5,
        puff.userData.baseZ + cycle * 0.8
      );
      puff.scale.setScalar(0.6 + cycle * 1.4);
      (puff.material as THREE.MeshBasicMaterial).opacity = (1 - cycle) * 0.52;
    }

    // Fountain water arc droplets
    for (const drop of this.townAnim.fountainDrops) {
      const phase = (this.elapsed * 1.2 + drop.userData.phase / (Math.PI * 2)) % 1;
      const angle = drop.userData.phase;
      const r = 0.2 + phase * 1.65;
      const y = 1.95 + Math.sin(phase * Math.PI) * 1.15 - phase * 1.15;
      drop.position.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
    }
  }

  private applyPoseToRig(rig: HumanoidRig, pose: LocomotionPose, dt: number) {
    rig.leftLeg.rotation.x = THREE.MathUtils.damp(rig.leftLeg.rotation.x, pose.leftLegX, 18, dt);
    rig.rightLeg.rotation.x = THREE.MathUtils.damp(rig.rightLeg.rotation.x, pose.rightLegX, 18, dt);
    rig.leftArm.rotation.x = THREE.MathUtils.damp(rig.leftArm.rotation.x, pose.leftArmX, 16, dt);
    rig.rightArm.rotation.x = THREE.MathUtils.damp(rig.rightArm.rotation.x, pose.rightArmX, 16, dt);
    rig.body.position.y = THREE.MathUtils.damp(rig.body.position.y, pose.bodyY, 14, dt);
    rig.body.rotation.x = THREE.MathUtils.damp(rig.body.rotation.x, pose.bodyLeanX, 12, dt);
    rig.body.rotation.z = THREE.MathUtils.damp(rig.body.rotation.z, pose.bodySwayZ, 12, dt);
    if (rig.aura) {
      rig.aura.rotation.z += dt * 1.6;
    }
  }

  private updateFaceExpression(rig: HumanoidRig, mood: string, isTalking: boolean, elapsed: number) {
    const blinkWave = Math.sin(elapsed * 0.85 + rig.blinkOffset) * Math.sin(elapsed * 0.37 + rig.blinkOffset * 1.7);
    const blinking = blinkWave > 0.96;
    const eyeScaleY = blinking ? 0.12 : 1.0;
    rig.leftEye.scale.y = eyeScaleY;
    rig.rightEye.scale.y = eyeScaleY;

    const m = mood || '';
    const isAngry = /عصب|خشم|تنش|دلخور|ناراض|کلافه|جدی/.test(m);
    const isSad = /غم|ناراحت|خسته|ناامید|دلتنگ|ترس|نگران/.test(m);
    const isHappy = /شاد|خوشحال|ذوق|آرام|امید|هیجان|صمیمی|خند|سپاس/.test(m);
    const isSurprised = /متعجب|شوکه|شگفت|حیرت|کنجکاو/.test(m);

    if (isAngry) {
      rig.leftBrow.rotation.z = -0.35;
      rig.rightBrow.rotation.z = 0.35;
      rig.leftBrow.position.y = 0.085;
      rig.rightBrow.position.y = 0.085;
    } else if (isSad) {
      rig.leftBrow.rotation.z = 0.32;
      rig.rightBrow.rotation.z = -0.32;
      rig.leftBrow.position.y = 0.095;
      rig.rightBrow.position.y = 0.095;
    } else if (isSurprised) {
      rig.leftBrow.rotation.z = 0;
      rig.rightBrow.rotation.z = 0;
      rig.leftBrow.position.y = 0.135;
      rig.rightBrow.position.y = 0.135;
    } else if (isHappy) {
      rig.leftBrow.rotation.z = 0.08;
      rig.rightBrow.rotation.z = -0.08;
      rig.leftBrow.position.y = 0.112;
      rig.rightBrow.position.y = 0.112;
    } else {
      rig.leftBrow.rotation.z = 0;
      rig.rightBrow.rotation.z = 0;
      rig.leftBrow.position.y = 0.10;
      rig.rightBrow.position.y = 0.10;
    }

    if (isTalking) {
      const talkOpen = 0.9 + Math.abs(Math.sin(elapsed * 14 + rig.blinkOffset)) * 1.45;
      rig.mouth.scale.set(0.95, talkOpen, 1);
      rig.mouth.position.y = -0.102;
    } else if (isHappy) {
      rig.mouth.scale.set(1.32, 0.72, 1);
      rig.mouth.position.y = -0.095;
    } else if (isSurprised) {
      rig.mouth.scale.set(0.68, 1.5, 1);
      rig.mouth.position.y = -0.105;
    } else if (isSad || isAngry) {
      rig.mouth.scale.set(0.92, 0.58, 1);
      rig.mouth.position.y = -0.114;
    } else {
      rig.mouth.scale.set(1.0, 0.65, 1);
      rig.mouth.position.y = -0.102;
    }
  }

  private maybeDropSnowFootprint(entityId: string, x: number, z: number, heading: number) {
    if (this.activeInteriorId) return;
    const isSnowy = this.worldRef.settings.weather === 'snowy' || this.worldRef.settings.season === 'winter';
    if (!isSnowy) return;
    const prev = this.lastFootprintPos.get(entityId);
    if (!prev) {
      this.lastFootprintPos.set(entityId, { x, z, left: true });
      return;
    }
    const dist = Math.hypot(x - prev.x, z - prev.z);
    if (dist < 0.72) return;
    const side = prev.left ? -0.14 : 0.14;
    const px = x + Math.cos(heading) * side;
    const pz = z - Math.sin(heading) * side;
    const slot = this.snowPrints[this.snowPrintCursor];
    this.snowPrintCursor = (this.snowPrintCursor + 1) % this.snowPrints.length;
    slot.mesh.position.set(px, 0.025, pz);
    slot.mesh.rotation.y = heading;
    slot.mesh.visible = true;
    slot.age = 0;
    (slot.mesh.material as THREE.MeshBasicMaterial).opacity = 0.55;
    this.lastFootprintPos.set(entityId, { x, z, left: !prev.left });
  }

  private updateSnowFootprints(dt: number) {
    const showSnow = !this.activeInteriorId && (this.worldRef.settings.weather === 'snowy' || this.worldRef.settings.season === 'winter');
    for (const slot of this.snowPrints) {
      if (!slot.mesh.visible) continue;
      if (!showSnow) {
        slot.mesh.visible = false;
        slot.age = 99;
        continue;
      }
      slot.age += dt;
      if (slot.age > 14) {
        slot.mesh.visible = false;
      } else {
        (slot.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - slot.age / 14) * 0.52);
      }
    }
  }

  private updatePlayerMovement(dt: number) {
    if (!this.playerMotion) {
      this.playerMotion = createRigMotionState(
        this.worldRef.player.x,
        this.worldRef.player.z,
        this.worldRef.player.heading,
        this.playerRig.baseBobPhase
      );
    }

    if (this.activeInteriorId) {
      const layout = this.interiorCache.get(this.activeInteriorId);
      if (layout) {
        let vx = this.joystickVec.x;
        let vz = this.joystickVec.y;
        if (this.moveInput.forward) vz -= 1;
        if (this.moveInput.backward) vz += 1;
        if (this.moveInput.left) vx -= 1;
        if (this.moveInput.right) vx += 1;
        const mag = Math.hypot(vx, vz);
        let movedDist = 0;
        let targetHeading = this.interiorPlayerPos.heading;
        if (mag > 0.08 && this.playerMode === 'human') {
          vx = (vx / mag) * Math.min(1, mag);
          vz = (vz / mag) * Math.min(1, mag);
          let moveX = vx;
          let moveZ = vz;
          if (this.cameraMode === 'first') {
            const forwardX = Math.sin(this.fpYaw);
            const forwardZ = Math.cos(this.fpYaw);
            const rightX = -Math.cos(this.fpYaw);
            const rightZ = Math.sin(this.fpYaw);
            moveX = forwardX * (-vz) + rightX * vx;
            moveZ = forwardZ * (-vz) + rightZ * vx;
          }
          const nextX = clamp(this.interiorPlayerPos.x + moveX * 4.8 * dt, -layout.halfW, layout.halfW);
          const nextZ = clamp(this.interiorPlayerPos.z + moveZ * 4.8 * dt, -layout.halfD, layout.halfD);
          movedDist = Math.hypot(nextX - this.interiorPlayerPos.x, nextZ - this.interiorPlayerPos.z);
          this.interiorPlayerPos.x = nextX;
          this.interiorPlayerPos.z = nextZ;
          targetHeading = this.cameraMode === 'first' ? this.fpYaw : Math.atan2(moveX, moveZ);
          this.interiorPlayerPos.heading = targetHeading;
        }
        const pose = stepMotionTowardsTarget(
          this.playerMotion,
          this.interiorPlayerPos.x,
          this.interiorPlayerPos.z,
          targetHeading,
          dt,
          { maxSpeed: 4.8, directPosition: true, explicitDist: movedDist, gravity: 'normal' }
        );
        this.playerRig.root.position.set(this.playerMotion.x, 0, this.playerMotion.z);
        this.playerRig.root.rotation.y = this.playerMotion.heading;
        this.applyPoseToRig(this.playerRig, pose, dt);
        if (this.playerMode === 'human') {
          if (this.cameraMode === 'first') {
            this.camera.position.set(this.interiorPlayerPos.x, 1.62, this.interiorPlayerPos.z);
            const lookX = this.interiorPlayerPos.x + Math.sin(this.fpYaw) * Math.cos(this.fpPitch) * 6;
            const lookY = 1.62 + Math.sin(this.fpPitch) * 6;
            const lookZ = this.interiorPlayerPos.z + Math.cos(this.fpYaw) * Math.cos(this.fpPitch) * 6;
            this.camera.lookAt(lookX, lookY, lookZ);
          } else {
            this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.interiorPlayerPos.x * 0.4, 6, dt);
            this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, 8.8, 6, dt);
            this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.interiorPlayerPos.z * 0.35 + 10.6, 6, dt);
            this.camera.lookAt(this.interiorPlayerPos.x * 0.3, 1.0, this.interiorPlayerPos.z * 0.25 - 0.5);
          }
        }
      }
      return;
    }

    if (this.playerMode !== 'human') {
      const pose = stepMotionTowardsTarget(
        this.playerMotion,
        this.worldRef.player.x,
        this.worldRef.player.z,
        this.worldRef.player.heading,
        dt,
        { maxSpeed: 6.5, gravity: this.worldRef.settings.gravity }
      );
      this.playerRig.root.position.set(this.playerMotion.x, 0, this.playerMotion.z);
      this.playerRig.root.rotation.y = this.playerMotion.heading;
      this.applyPoseToRig(this.playerRig, pose, dt);
      return;
    }

    let vx = this.joystickVec.x;
    let vz = this.joystickVec.y;
    if (this.moveInput.forward) vz -= 1;
    if (this.moveInput.backward) vz += 1;
    if (this.moveInput.left) vx -= 1;
    if (this.moveInput.right) vx += 1;

    const mag = Math.hypot(vx, vz);
    let moving = false;
    let movedDist = 0;
    const baseSpeed = this.worldRef.settings.gravity === 'zero' ? 5.6 : 7.8;
    let { x, z, heading, targetX, targetZ } = this.worldRef.player;

    if (mag > 0.08) {
      const clampedMag = Math.min(1, mag);
      vx = (vx / mag) * clampedMag;
      vz = (vz / mag) * clampedMag;
      let moveX = vx;
      let moveZ = vz;
      if (this.cameraMode === 'first') {
        const forwardX = Math.sin(this.fpYaw);
        const forwardZ = Math.cos(this.fpYaw);
        const rightX = -Math.cos(this.fpYaw);
        const rightZ = Math.sin(this.fpYaw);
        moveX = forwardX * (-vz) + rightX * vx;
        moveZ = forwardZ * (-vz) + rightZ * vx;
      }
      const nextX = clamp(x + moveX * baseSpeed * dt, -WORLD_RADIUS + 4, WORLD_RADIUS - 4);
      const nextZ = clamp(z + moveZ * baseSpeed * dt, -WORLD_RADIUS + 4, WORLD_RADIUS - 4);
      movedDist = Math.hypot(nextX - x, nextZ - z);
      x = nextX;
      z = nextZ;
      heading = this.cameraMode === 'first' ? this.fpYaw : Math.atan2(moveX, moveZ);
      targetX = null;
      targetZ = null;
      moving = true;
    } else if (targetX !== null && targetZ !== null) {
      const dx = targetX - x;
      const dz = targetZ - z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.35) {
        const step = Math.min(dist, baseSpeed * dt);
        x = clamp(x + (dx / dist) * step, -WORLD_RADIUS + 4, WORLD_RADIUS - 4);
        z = clamp(z + (dz / dist) * step, -WORLD_RADIUS + 4, WORLD_RADIUS - 4);
        movedDist = step;
        heading = Math.atan2(dx, dz);
        moving = true;
      } else {
        targetX = null;
        targetZ = null;
      }
    }

    if (this.cameraMode === 'first') {
      heading = this.fpYaw;
    }

    if (moving || this.worldRef.player.targetX !== targetX) {
      this.worldRef.player.x = x;
      this.worldRef.player.z = z;
      this.worldRef.player.heading = heading;
      this.worldRef.player.targetX = targetX;
      this.worldRef.player.targetZ = targetZ;
      this.callbacks.onPlayerMoveTick(x, z, heading);
      if (moving) this.maybeDropSnowFootprint('player', x, z, heading);
    }

    const pose = stepMotionTowardsTarget(this.playerMotion, x, z, heading, dt, {
      maxSpeed: baseSpeed,
      directPosition: true,
      explicitDist: movedDist,
      gravity: this.worldRef.settings.gravity,
    });
    this.playerRig.root.position.set(this.playerMotion.x, 0, this.playerMotion.z);
    this.playerRig.root.rotation.y = this.playerMotion.heading;
    this.applyPoseToRig(this.playerRig, pose, dt);

    if (this.cameraMode === 'first') {
      const headBob = Math.sin(this.playerMotion.walkPhase * 2) * this.playerMotion.walkWeight * 0.04;
      const eyeY = 1.62 + headBob;
      this.camera.position.set(x, eyeY, z);
      const lookX = x + Math.sin(this.fpYaw) * Math.cos(this.fpPitch) * 10;
      const lookY = eyeY + Math.sin(this.fpPitch) * 10;
      const lookZ = z + Math.cos(this.fpYaw) * Math.cos(this.fpPitch) * 10;
      this.camera.lookAt(lookX, lookY, lookZ);
    } else {
      // Snappy smooth human chase camera
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, x, 7, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, 9.2, 7, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, z + 12.2, 7, dt);
      this.camera.lookAt(x, 1.4, z);
    }
  }

  private emitProjections() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const items: ResidentProjection[] = [];
    for (const r of this.worldRef.residents) {
      const rig = this.residentRigs.get(r.id);
      if (this.activeInteriorId && r.currentLocationId !== this.activeInteriorId) {
        continue;
      }
      const floatOffset =
        this.worldRef.settings.gravity === 'zero' && !this.activeInteriorId
          ? 3.8
          : this.worldRef.settings.gravity === 'low' && !this.activeInteriorId
            ? 2.85
            : 2.4;
      const px = this.activeInteriorId && rig ? rig.root.position.x : r.x;
      const pz = this.activeInteriorId && rig ? rig.root.position.z : r.z;
      _vec3.set(px, floatOffset, pz);
      _vec3.project(this.camera);
      const visible =
        _vec3.z > -1 && _vec3.z < 1 && _vec3.x > -1.05 && _vec3.x < 1.05 && _vec3.y > -1.05 && _vec3.y < 1.05;
      const distPlayer = this.activeInteriorId
        ? distance2D(this.interiorPlayerPos.x, this.interiorPlayerPos.z, px, pz)
        : distance2D(this.worldRef.player.x, this.worldRef.player.z, r.x, r.z);
      items.push({
        id: r.id,
        name: r.name,
        job: r.job,
        x: ((_vec3.x + 1) / 2) * w,
        y: ((-_vec3.y + 1) / 2) * h,
        visible,
        speech: r.speechTimer > 0 ? r.lastSpeech : '',
        mood: r.mood,
        believesPlayerIsGod: r.believesPlayerIsGod,
        isSelected: r.id === this.selectedId,
        isNearby: this.playerMode === 'human' && distPlayer <= 6.5,
      });
    }
    this.callbacks.onProjections(items);

    if (this.callbacks.onPeerProjections) {
      const peerItems: PeerProjection[] = [];
      for (const peer of this.remotePeers) {
        const entry = this.remotePeerRigs.get(peer.id);
        if (!entry || !entry.rig.root.visible) continue;
        _vec3.set(entry.rig.root.position.x, 2.45, entry.rig.root.position.z);
        _vec3.project(this.camera);
        const visible =
          _vec3.z > -1 && _vec3.z < 1 && _vec3.x > -1.05 && _vec3.x < 1.05 && _vec3.y > -1.05 && _vec3.y < 1.05;
        peerItems.push({
          id: peer.id,
          name: peer.name,
          shirt: peer.shirt,
          x: ((_vec3.x + 1) / 2) * w,
          y: ((-_vec3.y + 1) / 2) * h,
          visible,
          speech: peer.lastChat ?? '',
        });
      }
      this.callbacks.onPeerProjections(peerItems);
    }
  }

  private tick() {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0.001, (now - this.lastTs) / 1000));
    this.lastTs = now;
    this.elapsed += dt;

    this.applyAtmosphere(dt);
    this.animateEnvironment(dt);
    this.updatePlayerMovement(dt);

    const frozen = this.worldRef.settings.freezeAllResidents;
    const interiorLayout = this.activeInteriorId ? this.interiorCache.get(this.activeInteriorId) : null;
    let indoorSlotIdx = 0;
    for (const r of this.worldRef.residents) {
      const rig = this.residentRigs.get(r.id);
      if (!rig) continue;
      let motion = this.residentMotions.get(r.id);
      if (!motion) {
        motion = createRigMotionState(r.x, r.z, r.heading, rig.baseBobPhase);
        this.residentMotions.set(r.id, motion);
      }
      if (interiorLayout) {
        const insideHere = r.currentLocationId === this.activeInteriorId;
        rig.root.visible = insideHere;
        if (!insideHere) continue;
        const slot = interiorLayout.residentSlots[indoorSlotIdx % interiorLayout.residentSlots.length];
        indoorSlotIdx += 1;
        const pose = stepMotionTowardsTarget(motion, slot.x, slot.z, slot.heading, dt, {
          maxSpeed: 3.4,
          isTalking: r.speechTimer > 0,
          gravity: 'normal',
          frozen,
        });
        rig.root.position.set(motion.x, 0, motion.z);
        rig.root.rotation.y = motion.heading;
        this.applyPoseToRig(rig, pose, dt);
        this.updateFaceExpression(rig, r.mood, r.speechTimer > 0, this.elapsed);
      } else {
        rig.root.visible = true;
        const gravityFactor =
          this.worldRef.settings.gravity === 'zero'
            ? 0.65
            : this.worldRef.settings.gravity === 'low'
              ? 0.85
              : 1.0;
        const pose = stepMotionTowardsTarget(motion, r.x, r.z, r.heading, dt, {
          maxSpeed: r.speed * gravityFactor,
          isTalking: r.speechTimer > 0,
          gravity: this.worldRef.settings.gravity,
          frozen,
        });
        rig.root.position.set(motion.x, 0, motion.z);
        rig.root.rotation.y = motion.heading;
        this.applyPoseToRig(rig, pose, dt);
        this.updateFaceExpression(rig, r.mood, r.speechTimer > 0, this.elapsed);
        this.maybeDropSnowFootprint(r.id, motion.x, motion.z, motion.heading);
      }
    }

    // Update snow footprints fade
    this.updateSnowFootprints(dt);

    // Animate remote multiplayer peers smoothly
    for (const peer of this.remotePeers) {
      const entry = this.remotePeerRigs.get(peer.id);
      if (!entry) continue;
      const sameRoom = (peer.interiorId ?? null) === (this.activeInteriorId ?? null);
      entry.rig.root.visible = sameRoom;
      if (!sameRoom) continue;
      const pose = stepMotionTowardsTarget(entry.motion, peer.x, peer.z, peer.heading, dt, {
        maxSpeed: 8.5,
        gravity: this.worldRef.settings.gravity,
      });
      entry.rig.root.position.set(entry.motion.x, 0, entry.motion.z);
      entry.rig.root.rotation.y = entry.motion.heading;
      this.applyPoseToRig(entry.rig, pose, dt);
      this.updateFaceExpression(entry.rig, 'شاد', Boolean(peer.lastChat), this.elapsed);
    }

    // Active social conversation arc between two residents
    if (this.activeConversation) {
      const rigA = this.residentRigs.get(this.activeConversation.aId);
      const rigB = this.residentRigs.get(this.activeConversation.bId);
      if (rigA && rigB && rigA.root.visible && rigB.root.visible) {
        const attr = this.talkArcLine.geometry.getAttribute('position') as THREE.BufferAttribute;
        const p0 = rigA.root.position;
        const p2 = rigB.root.position;
        const midX = (p0.x + p2.x) / 2;
        const midZ = (p0.z + p2.z) / 2;
        const dist = Math.hypot(p2.x - p0.x, p2.z - p0.z);
        const arcH = 2.6 + Math.min(3.5, dist * 0.25) + Math.sin(this.elapsed * 5) * 0.14;
        for (let i = 0; i <= 16; i += 1) {
          const t = i / 16;
          const x = THREE.MathUtils.lerp(p0.x, p2.x, t);
          const z = THREE.MathUtils.lerp(p0.z, p2.z, t);
          const y = 2.1 + Math.sin(t * Math.PI) * (arcH - 1.5);
          attr.setXYZ(i, x, y, z);
        }
        void midX;
        void midZ;
        attr.needsUpdate = true;
        this.talkArcLine.visible = true;
      } else {
        this.talkArcLine.visible = false;
      }
    } else {
      this.talkArcLine.visible = false;
    }

    if (this.playerMode === 'god') {
      this.controls.update();
    }

    const activeGuide = this.worldRef.activeGuide;
    if (!this.activeInteriorId && activeGuide && activeGuide.mode === 'lead') {
      const dest = getLocationById(activeGuide.destinationId);
      this.guideBeacon.visible = true;
      this.guideBeacon.position.set(dest.x, 0.14, dest.z);
      const pulse = 1 + Math.sin(this.elapsed * 4) * 0.14;
      this.guideBeacon.scale.set(pulse, pulse, 1);
      (this.guideBeacon.material as THREE.MeshBasicMaterial).opacity =
        0.55 + Math.sin(this.elapsed * 4) * 0.25;
    } else {
      this.guideBeacon.visible = false;
    }

    if (this.worldRef.settings.activeShake > 0.05) {
      const amp = this.worldRef.settings.activeShake * 0.45;
      this.camera.position.x += (Math.random() - 0.5) * amp;
      this.camera.position.y += (Math.random() - 0.5) * amp;
    }

    this.renderer.render(this.scene, this.camera);

    if (now - this.lastProjectionTs > 60) {
      this.lastProjectionTs = now;
      this.emitProjections();
    }

    this.scheduleNextTick();
  }
}
