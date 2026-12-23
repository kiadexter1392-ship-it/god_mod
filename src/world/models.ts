import * as THREE from 'three';
import {
  createAwningTexture,
  createCobblePlazaTexture,
  createContactShadowTexture,
  createFlagstoneTexture,
  createRoofTileTexture,
  createStuccoTexture,
  createWaterTexture,
  createWoodTexture,
} from './textures';

export interface HumanoidRig {
  root: THREE.Group;
  body: THREE.Group;
  headGroup: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  leftEye: THREE.Mesh;
  rightEye: THREE.Mesh;
  leftBrow: THREE.Mesh;
  rightBrow: THREE.Mesh;
  mouth: THREE.Mesh;
  aura?: THREE.Mesh;
  selectionRing: THREE.Mesh;
  baseBobPhase: number;
  blinkOffset: number;
}

export interface HumanoidAppearance {
  skin: string;
  hair: string;
  shirt: string;
  pants: string;
  accent?: string;
}

export interface TownAnimatedRefs {
  waterTextures: THREE.CanvasTexture[];
  clouds: THREE.Group[];
  birds: THREE.Group[];
  smokePuffs: THREE.Mesh[];
  fountainDrops: THREE.Mesh[];
  stars: THREE.Points;
  skyUniforms: {
    topColor: { value: THREE.Color };
    horizonColor: { value: THREE.Color };
  };
}

let cachedContactTex: THREE.CanvasTexture | null = null;
function getContactTex(): THREE.CanvasTexture {
  if (!cachedContactTex) cachedContactTex = createContactShadowTexture();
  return cachedContactTex;
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();
function stdMat(color: string | number, roughness = 0.78, metalness = 0.04): THREE.MeshStandardMaterial {
  const key = `${color}-${roughness}-${metalness}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
    matCache.set(key, m);
  }
  return m;
}

export function createHumanoidRig(
  appearance: HumanoidAppearance,
  isPlayer = false,
  isShadowEnabled = true,
  roleHint = ''
): HumanoidRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Soft radial contact shadow grounded flush
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.35, 1.35),
    new THREE.MeshBasicMaterial({
      map: getContactTex(),
      transparent: true,
      depthWrite: false,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  root.add(shadow);

  // Selection ring
  const selectionRing = new THREE.Mesh(
    new THREE.RingGeometry(0.6, 0.74, 32),
    new THREE.MeshBasicMaterial({
      color: isPlayer ? 0xf2bd52 : 0x45c496,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: isPlayer ? 0.85 : 0,
      depthWrite: false,
    })
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.04;
  root.add(selectionRing);

  const skinMat = stdMat(appearance.skin, 0.65, 0.02);
  const hairMat = stdMat(appearance.hair, 0.82, 0.03);
  const shirtMat = stdMat(appearance.shirt, 0.74, 0.06);
  const pantsMat = stdMat(appearance.pants, 0.84, 0.03);
  const shoeMat = stdMat('#25201c', 0.56, 0.16);
  const accentMat = stdMat(appearance.accent ?? '#e0a84b', 0.52, 0.25);

  const legGeo = new THREE.BoxGeometry(0.19, 0.62, 0.19);
  legGeo.translate(0, -0.31, 0);
  const leftLeg = new THREE.Mesh(legGeo, pantsMat);
  leftLeg.position.set(-0.12, 0.68, 0);
  leftLeg.castShadow = isShadowEnabled;
  const leftShoe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.3), shoeMat);
  leftShoe.position.set(0, -0.62, 0.04);
  leftLeg.add(leftShoe);
  body.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, pantsMat);
  rightLeg.position.set(0.12, 0.68, 0);
  rightLeg.castShadow = isShadowEnabled;
  const rightShoe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.3), shoeMat);
  rightShoe.position.set(0, -0.62, 0.04);
  rightLeg.add(rightShoe);
  body.add(rightLeg);

  // Slightly tapered torso for richer silhouette
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.68, 0.31), shirtMat);
  torso.position.y = 1.04;
  torso.castShadow = isShadowEnabled;
  torso.receiveShadow = true;
  body.add(torso);

  // Collar / scarf accent
  const scarf = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.34), accentMat);
  scarf.position.y = 1.36;
  body.add(scarf);

  // Arms
  const armGeo = new THREE.BoxGeometry(0.15, 0.56, 0.15);
  armGeo.translate(0, -0.25, 0);
  const leftArm = new THREE.Mesh(armGeo, shirtMat);
  leftArm.position.set(-0.35, 1.32, 0);
  leftArm.castShadow = isShadowEnabled;
  const lHand = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), skinMat);
  lHand.position.set(0, -0.54, 0);
  leftArm.add(lHand);
  body.add(leftArm);

  const rightArm = new THREE.Mesh(armGeo, shirtMat);
  rightArm.position.set(0.35, 1.32, 0);
  rightArm.castShadow = isShadowEnabled;
  const rHand = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), skinMat);
  rHand.position.set(0, -0.54, 0);
  rightArm.add(rHand);
  body.add(rightArm);

  // Head group (hidden cleanly in First-Person camera mode)
  const headGroup = new THREE.Group();
  body.add(headGroup);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.39, 0.37), skinMat);
  head.position.y = 1.62;
  head.castShadow = isShadowEnabled;
  headGroup.add(head);

  // Clean hair cap
  const hairTop = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.14, 0.42), hairMat);
  hairTop.position.set(0, 1.81, -0.01);
  headGroup.add(hairTop);
  const hairBack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 0.12), hairMat);
  hairBack.position.set(0, 1.66, -0.18);
  headGroup.add(hairBack);

  // Role-specific props & silhouettes so every character is recognizable at a glance!
  if (roleHint.includes('باریستا') || roleHint.includes('کافه')) {
    const apron = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.04), stdMat('#f4ede0', 0.85));
    apron.position.set(0, 0.86, 0.17);
    body.add(apron);
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), hairMat);
    bun.position.set(0, 1.76, -0.25);
    headGroup.add(bun);
  } else if (roleHint.includes('نانوا')) {
    const apron = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.54, 0.04), stdMat('#f7f2e8', 0.9));
    apron.position.set(0, 0.86, 0.17);
    body.add(apron);
    const chefHat = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.24, 12), stdMat('#faf8f2', 0.9));
    chefHat.position.set(0, 1.97, 0);
    headGroup.add(chefHat);
  } else if (roleHint.includes('پزشک') || roleHint.includes('درمانگاه')) {
    const coat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.44, 0.33), stdMat('#f5f7f8', 0.78));
    coat.position.set(0, 0.68, 0);
    body.add(coat);
  } else if (roleHint.includes('عکاس') || roleHint.includes('دانشجو')) {
    const cam = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, 0.12), stdMat('#252a30', 0.4, 0.7));
    cam.position.set(0.08, 1.04, 0.2);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 10), stdMat('#7db9d6', 0.2, 0.9));
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0.08, 1.04, 0.27);
    body.add(cam, lens);
  } else if (roleHint.includes('کتابدار')) {
    const book = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.28, 0.22), stdMat('#8a3c35', 0.75));
    book.position.set(-0.36, 0.82, 0.12);
    body.add(book);
  } else if (roleHint.includes('باغبان')) {
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.42, 0.05, 14), stdMat('#d4b06a', 0.88));
    brim.position.set(0, 1.88, 0);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.18, 12), stdMat('#c7a059', 0.88));
    crown.position.set(0, 1.98, 0);
    headGroup.add(brim, crown);
  }

  // Expressive eyes, eyebrows, and animated mouth reacting to mood & talking
  const eyeMat = stdMat('#1c2026', 0.3, 0.1);
  const leftEye = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.058, 0.036), eyeMat);
  leftEye.position.set(-0.09, 1.64, 0.182);
  const rightEye = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.058, 0.036), eyeMat);
  rightEye.position.set(0.09, 1.64, 0.182);

  const leftBrow = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.022, 0.028), hairMat);
  leftBrow.position.set(-0.09, 1.705, 0.186);
  const rightBrow = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.022, 0.028), hairMat);
  rightBrow.position.set(0.09, 1.705, 0.186);

  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.026, 0.024), stdMat('#7a3b3b', 0.5, 0.05));
  mouth.position.set(0, 1.525, 0.186);
  headGroup.add(leftEye, rightEye, leftBrow, rightBrow, mouth);

  // Subtle golden halo in God mode (hidden in Human mode)
  let aura: THREE.Mesh | undefined;
  if (isPlayer) {
    aura = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.032, 10, 28),
      new THREE.MeshBasicMaterial({
        color: 0xf4c45d,
        transparent: true,
        opacity: 0.9,
      })
    );
    aura.rotation.x = Math.PI / 2;
    aura.position.y = 2.12;
    body.add(aura);
  }

  return {
    root,
    body,
    headGroup,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    leftEye,
    rightEye,
    leftBrow,
    rightBrow,
    mouth,
    aura,
    selectionRing,
    baseBobPhase: Math.random() * Math.PI * 2,
    blinkOffset: Math.random() * 5,
  };
}

export function buildTownEnvironment(
  isShadowEnabled: boolean,
  maxAniso: number,
  windowMats: THREE.MeshStandardMaterial[],
  lampLightMats: THREE.MeshStandardMaterial[],
  foliageMats: THREE.MeshStandardMaterial[]
): { town: THREE.Group; anim: TownAnimatedRefs } {
  const town = new THREE.Group();
  const waterTextures: THREE.CanvasTexture[] = [];

  // Atmospheric gradient Sky Dome
  const skyUniforms = {
    topColor: { value: new THREE.Color('#4a86c8') },
    horizonColor: { value: new THREE.Color('#c8e1f5') },
  };
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(175, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: skyUniforms,
      vertexShader: `
        varying vec3 vWorldPosition;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPosition = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        varying vec3 vWorldPosition;
        void main() {
          float h = clamp(normalize(vWorldPosition).y, 0.0, 1.0);
          vec3 col = mix(horizonColor, topColor, pow(h, 0.62));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  town.add(skyDome);

  // Twinkling Starfield (visible at dusk/night)
  const starCount = 320;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i += 1) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.random() * Math.PI * 0.42 + 0.08;
    const rad = 148;
    starPos[i * 3] = Math.sin(phi) * Math.cos(theta) * rad;
    starPos[i * 3 + 1] = Math.cos(phi) * rad;
    starPos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * rad;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const stars = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({ color: '#fff8de', size: 1.15, transparent: true, opacity: 0 })
  );
  town.add(stars);

  // Procedural textured materials
  const cobbleTex = createCobblePlazaTexture();
  cobbleTex.anisotropy = maxAniso;
  const flagTex = createFlagstoneTexture();
  flagTex.anisotropy = maxAniso;
  const woodTex = createWoodTexture();
  woodTex.anisotropy = maxAniso;
  const waterTex = createWaterTexture();
  waterTex.anisotropy = maxAniso;
  waterTextures.push(waterTex);

  const stoneMat = stdMat('#c8beae', 0.85, 0.04);
  const cobbleMat = new THREE.MeshStandardMaterial({ map: cobbleTex, roughness: 0.88, metalness: 0.04 });
  const pathMat = new THREE.MeshStandardMaterial({ map: flagTex, roughness: 0.9, metalness: 0.03 });
  const woodMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.86, metalness: 0.03 });
  const darkMetal = stdMat('#272e38', 0.42, 0.78);
  const waterMat = new THREE.MeshStandardMaterial({
    map: waterTex,
    roughness: 0.14,
    metalness: 0.35,
  });

  const leafMatA = new THREE.MeshStandardMaterial({ color: '#3b7336', roughness: 0.86, metalness: 0.0 });
  const leafMatB = new THREE.MeshStandardMaterial({ color: '#538e42', roughness: 0.84, metalness: 0.0 });
  const hedgeMat = new THREE.MeshStandardMaterial({ color: '#346631', roughness: 0.9, metalness: 0.0 });
  foliageMats.push(leafMatA, leafMatB, hedgeMat);

  // Central stone plaza disk + decorative outer curb
  const plazaCurb = new THREE.Mesh(new THREE.CylinderGeometry(8.95, 9.2, 0.18, 36), stoneMat);
  plazaCurb.position.y = 0.01;
  plazaCurb.receiveShadow = true;
  const plazaDisc = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.6, 0.16, 36), cobbleMat);
  plazaDisc.position.y = 0.04;
  plazaDisc.receiveShadow = true;
  town.add(plazaCurb, plazaDisc);

  // Flagstone walkways connecting seamlessly to plaza (all oriented along Z length so flagstones stay crisp & square)
  const makePath = (x: number, z: number, w: number, l: number, rot = 0) => {
    const p = new THREE.Mesh(new THREE.BoxGeometry(w, 0.09, l), pathMat);
    p.position.set(x, 0.04, z);
    p.rotation.y = rot;
    p.receiveShadow = true;
    town.add(p);
  };
  makePath(0, 0, 3.8, 44, 0);
  makePath(0, 0, 3.6, 52, Math.PI / 2);
  makePath(-10, -7, 3.2, 20, 0.93);
  makePath(10, -7, 3.2, 20, -0.93);
  makePath(-10.5, 8, 3.2, 21, -0.89);
  makePath(10.5, 8, 3.2, 21, 0.89);

  // Central Fountain (recessed basin + clean water surface + tiered bowl + animated water spray)
  const fountain = new THREE.Group();
  const baseFloor = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 2.75, 0.44, 24), stoneMat);
  baseFloor.position.y = 0.22;
  baseFloor.castShadow = isShadowEnabled;
  baseFloor.receiveShadow = true;
  const basinRim = new THREE.Mesh(new THREE.TorusGeometry(2.42, 0.2, 10, 28), stoneMat);
  basinRim.rotation.x = Math.PI / 2;
  basinRim.position.y = 0.56;
  basinRim.castShadow = isShadowEnabled;
  basinRim.receiveShadow = true;
  const water = new THREE.Mesh(new THREE.CylinderGeometry(2.26, 2.26, 0.08, 24), waterMat);
  water.position.y = 0.52;
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 1.65, 14), stoneMat);
  pillar.position.y = 1.1;
  pillar.castShadow = isShadowEnabled;
  const topBowl = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 0.42, 0.34, 16), stoneMat);
  topBowl.position.y = 1.78;
  const topWater = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.92, 0.05, 16), waterMat);
  topWater.position.y = 1.97;
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), stdMat('#d4aa4c', 0.3, 0.8));
  finial.position.y = 2.18;
  fountain.add(baseFloor, basinRim, water, pillar, topBowl, topWater, finial);

  const fountainDrops: THREE.Mesh[] = [];
  const dropMat = new THREE.MeshBasicMaterial({ color: '#d7f4ff', transparent: true, opacity: 0.85 });
  for (let i = 0; i < 12; i += 1) {
    const drop = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 6), dropMat);
    drop.userData.phase = (i / 12) * Math.PI * 2;
    fountain.add(drop);
    fountainDrops.push(drop);
  }
  town.add(fountain);

  // Plaza flowerbeds & trimmed hedges
  const flowerColors = ['#d95950', '#f0c14b', '#8d5bc7', '#f07fa1'];
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const fx = Math.cos(a) * 6.4;
    const fz = Math.sin(a) * 6.4;
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.28, 1.2), stoneMat);
    bed.position.set(fx, 0.14, fz);
    bed.rotation.y = -a + Math.PI / 2;
    bed.receiveShadow = true;
    const soil = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.12, 0.95), stdMat('#523a29', 0.95));
    soil.position.set(fx, 0.26, fz);
    soil.rotation.y = -a + Math.PI / 2;
    town.add(bed, soil);
    for (let k = -1; k <= 1; k += 1) {
      const bush = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.28, 0),
        k === 0 ? stdMat(flowerColors[i], 0.8) : hedgeMat
      );
      const tx = fx + Math.cos(a + Math.PI / 2) * k * 0.55;
      const tz = fz + Math.sin(a + Math.PI / 2) * k * 0.55;
      bush.position.set(tx, 0.44, tz);
      town.add(bush);
    }
  }

  // Warm glowing window & lamp mats
  const winMat = new THREE.MeshStandardMaterial({
    color: '#6e9eb8',
    emissive: '#f5b858',
    emissiveIntensity: 0.14,
    roughness: 0.18,
    metalness: 0.32,
  });
  windowMats.push(winMat);

  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: '#ffeec2',
    emissive: '#ffb84a',
    emissiveIntensity: 0.15,
    roughness: 0.18,
  });
  lampLightMats.push(lampBulbMat);

  // Rich composite building factory
  const smokePuffs: THREE.Mesh[] = [];
  const makeBuilding = (opts: {
    x: number;
    z: number;
    w: number;
    h: number;
    d: number;
    wall: string;
    roof: string;
    rot?: number;
    style: 'cafe' | 'bakery' | 'library' | 'clinic' | 'home';
  }) => {
    const g = new THREE.Group();
    g.position.set(opts.x, 0, opts.z);
    g.rotation.y = opts.rot ?? 0;

    // Stepped stone foundation
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(opts.w + 0.7, 0.42, opts.d + 0.7), stoneMat);
    plinth.position.y = 0.21;
    plinth.receiveShadow = true;
    g.add(plinth);

    // Textured stucco wall
    const wallTex = createStuccoTexture(opts.wall);
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(opts.w, opts.h, opts.d),
      new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.86, metalness: 0.02 })
    );
    wall.position.y = 0.42 + opts.h / 2;
    wall.castShadow = isShadowEnabled;
    wall.receiveShadow = true;
    g.add(wall);

    // Wood door + frame + entry step + warm wall lantern
    const step = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.18, 0.9), stoneMat);
    step.position.set(0, 0.09, opts.d / 2 + 0.4);
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.48, 2.24, 0.18), stdMat('#4d3829', 0.82));
    doorFrame.position.set(0, 1.5, opts.d / 2 + 0.04);
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.04, 0.14), woodMat);
    door.position.set(0, 1.44, opts.d / 2 + 0.1);
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), lampBulbMat);
    lantern.position.set(0.95, 2.32, opts.d / 2 + 0.28);
    g.add(step, doorFrame, door, lantern);

    // Framed windows with flower boxes
    const frameMat = stdMat('#473b32', 0.76);
    for (const wx of [-opts.w * 0.3, opts.w * 0.3]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.3, 0.14), frameMat);
      f.position.set(wx, opts.h * 0.56 + 0.28, opts.d / 2 + 0.05);
      const pane = new THREE.Mesh(new THREE.BoxGeometry(1.16, 1.06, 0.16), winMat);
      pane.position.set(wx, opts.h * 0.56 + 0.28, opts.d / 2 + 0.06);
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.24, 0.32), woodMat);
      box.position.set(wx, opts.h * 0.56 - 0.38, opts.d / 2 + 0.2);
      const blooms = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), stdMat('#d45d54', 0.85));
      blooms.position.set(wx - 0.2, opts.h * 0.56 - 0.22, opts.d / 2 + 0.22);
      const blooms2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.2, 0), stdMat('#ebb944', 0.85));
      blooms2.position.set(wx + 0.24, opts.h * 0.56 - 0.22, opts.d / 2 + 0.22);
      g.add(f, pane, box, blooms, blooms2);
    }

    // Roof styles with tiled procedural texture
    const roofTex = createRoofTileTexture(opts.roof);
    const roofMat = new THREE.MeshStandardMaterial({ map: roofTex, roughness: 0.82, metalness: 0.05 });
    if (opts.style === 'library') {
      const cornice = new THREE.Mesh(new THREE.BoxGeometry(opts.w + 0.9, 0.44, opts.d + 0.9), stoneMat);
      cornice.position.y = 0.42 + opts.h + 0.22;
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(2.25, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2),
        stdMat('#347a94', 0.35, 0.5)
      );
      dome.position.y = 0.42 + opts.h + 0.42;
      dome.castShadow = isShadowEnabled;
      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.9, 8), stdMat('#d9ad4c', 0.25, 0.85));
      spire.position.y = 0.42 + opts.h + 2.9;
      g.add(cornice, dome, spire);
      const colGeo = new THREE.CylinderGeometry(0.18, 0.22, opts.h * 0.86, 12);
      for (const cx of [-2.4, -1.2, 1.2, 2.4]) {
        const col = new THREE.Mesh(colGeo, stoneMat);
        col.position.set(cx, 0.42 + opts.h * 0.43, opts.d / 2 + 0.55);
        g.add(col);
      }
    } else if (opts.style === 'clinic') {
      const roof = new THREE.Mesh(new THREE.BoxGeometry(opts.w + 0.6, 0.48, opts.d + 0.6), roofMat);
      roof.position.y = 0.42 + opts.h + 0.24;
      const crossMat = stdMat('#2d8f68', 0.35, 0.15);
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.2, 0.16), crossMat);
      c1.position.set(0, opts.h + 0.12, opts.d / 2 + 0.16);
      const c2 = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.36, 0.16), crossMat);
      c2.position.set(0, opts.h + 0.12, opts.d / 2 + 0.16);
      g.add(roof, c1, c2);
    } else {
      const roofShape = new THREE.ConeGeometry(Math.max(opts.w, opts.d) * 0.78, 2.8, 4);
      const roof = new THREE.Mesh(roofShape, roofMat);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(opts.w / Math.max(opts.w, opts.d), 1, opts.d / Math.max(opts.w, opts.d));
      roof.position.y = 0.42 + opts.h + 1.32;
      roof.castShadow = isShadowEnabled;
      g.add(roof);
    }

    if (opts.style === 'cafe') {
      const awningTex = createAwningTexture('#b8453a', '#f6efe2');
      const awning = new THREE.Mesh(
        new THREE.BoxGeometry(opts.w * 0.94, 0.18, 2.4),
        new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.85 })
      );
      awning.position.set(0, 2.7, opts.d / 2 + 1.05);
      awning.rotation.x = 0.24;
      awning.castShadow = isShadowEnabled;
      g.add(awning);
      for (const tx of [-2.2, 2.2]) {
        const tbl = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.09, 14), woodMat);
        tbl.position.set(tx, 0.8, opts.d / 2 + 1.95);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.8, 8), darkMetal);
        leg.position.set(tx, 0.4, opts.d / 2 + 1.95);
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.16, 8), stdMat('#f8f3ea', 0.3));
        cup.position.set(tx + 0.15, 0.92, opts.d / 2 + 1.9);
        g.add(tbl, leg, cup);
      }
    }

    if (opts.style === 'bakery') {
      const chimney = new THREE.Mesh(new THREE.BoxGeometry(1.0, 3.0, 1.0), stdMat('#9b5239', 0.9, 0.02));
      chimney.position.set(opts.w * 0.32, 0.42 + opts.h + 1.6, -opts.d * 0.22);
      chimney.castShadow = isShadowEnabled;
      g.add(chimney);
      // Rising animated smoke puffs
      const smokeMat = new THREE.MeshBasicMaterial({ color: '#eef2f5', transparent: true, opacity: 0.55 });
      for (let s = 0; s < 5; s += 1) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(0.32 + s * 0.08, 8, 6), smokeMat.clone());
        puff.userData.baseX = opts.w * 0.32;
        puff.userData.baseY = 0.42 + opts.h + 3.2;
        puff.userData.baseZ = -opts.d * 0.22;
        puff.userData.phase = s * 0.2;
        g.add(puff);
        smokePuffs.push(puff);
      }
    }

    town.add(g);
  };

  makeBuilding({ x: -16, z: -11, w: 6.8, h: 4.1, d: 5.4, wall: '#f2e6d0', roof: '#b54c36', rot: 0.55, style: 'cafe' });
  makeBuilding({ x: 16, z: -11, w: 6.8, h: 4.0, d: 5.2, wall: '#ebd3b7', roof: '#9e4430', rot: -0.55, style: 'bakery' });
  makeBuilding({ x: -18, z: 14, w: 7.4, h: 4.8, d: 5.8, wall: '#e8e0cc', roof: '#345366', rot: 2.55, style: 'library' });
  makeBuilding({ x: 18, z: 14, w: 7.0, h: 4.2, d: 5.2, wall: '#eef2f3', roof: '#32695b', rot: -2.55, style: 'clinic' });
  makeBuilding({ x: -24, z: -20, w: 5.8, h: 3.6, d: 4.8, wall: '#ede2d1', roof: '#a65c3a', rot: 0.35, style: 'home' });
  makeBuilding({ x: 27, z: -2, w: 5.8, h: 3.8, d: 4.8, wall: '#dfe6e4', roof: '#446878', rot: -1.57, style: 'home' });
  makeBuilding({ x: -26, z: 24, w: 5.8, h: 3.6, d: 4.8, wall: '#e6d7c1', roof: '#8a5438', rot: 2.2, style: 'home' });
  makeBuilding({ x: 25, z: -21, w: 5.5, h: 3.6, d: 4.5, wall: '#ede0cf', roof: '#607651', rot: -0.4, style: 'home' });

  // Market stalls with produce crates & colorful canopies
  const stallColors = ['#c94d3b', '#2f738a', '#cc9031'];
  const produceColors = ['#e07c2e', '#d64541', '#5da649'];
  stallColors.forEach((col, i) => {
    const sg = new THREE.Group();
    sg.position.set(-4.8 + i * 4.8, 0, -19.5);
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.92, 1.5), woodMat);
    base.position.y = 0.46;
    base.castShadow = isShadowEnabled;
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.16, 2.3), stdMat(col, 0.82, 0.04));
    canopy.position.y = 2.48;
    canopy.rotation.x = 0.14;
    canopy.castShadow = isShadowEnabled;
    for (let k = -1; k <= 1; k += 1) {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.28, 0.62), stdMat('#9c6e44', 0.9));
      crate.position.set(k * 0.78, 1.04, 0);
      const pile = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), stdMat(produceColors[(i + k + 3) % 3], 0.75));
      pile.position.set(k * 0.78, 1.24, 0);
      sg.add(crate, pile);
    }
    const pGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.42, 6);
    for (const [px, pz] of [[-1.2, -0.7], [1.2, -0.7], [-1.2, 0.7], [1.2, 0.7]]) {
      const pole = new THREE.Mesh(pGeo, woodMat);
      pole.position.set(px, 1.21, pz);
      sg.add(pole);
    }
    sg.add(base, canopy);
    town.add(sg);
  });

  // Park pond + arched wooden bridge + lily pads
  const pondRim = new THREE.Mesh(new THREE.CylinderGeometry(6.15, 6.4, 0.16, 28), stoneMat);
  pondRim.position.set(0, 0.02, 22);
  const pond = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 5.8, 0.18, 28), waterMat);
  pond.position.set(0, 0.04, 22);
  town.add(pondRim, pond);

  // Wooden bridge over edge of pond
  const bridge = new THREE.Group();
  bridge.position.set(0, 0.22, 18.2);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.18, 2.6), woodMat);
  deck.castShadow = isShadowEnabled;
  deck.receiveShadow = true;
  const rLeft = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.85, 2.6), woodMat);
  rLeft.position.set(-1.5, 0.45, 0);
  const rRight = rLeft.clone();
  rRight.position.x = 1.5;
  bridge.add(deck, rLeft, rRight);
  town.add(bridge);

  // Lily pads on pond
  for (const [lx, lz, s] of [[-2.2, 22.8, 0.65], [1.9, 23.4, 0.55], [0.4, 24.5, 0.5]]) {
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(s, s, 0.04, 12), hedgeMat);
    pad.position.set(lx, 0.14, lz);
    town.add(pad);
  }

  // Park & plaza benches
  const benchPositions: Array<[number, number, number]> = [
    [-4.6, 1.2, 0.4],
    [4.6, 1.2, -0.4],
    [-6.6, 19.2, 1.2],
    [6.6, 19.2, -1.2],
  ];
  for (const [bx, bz, br] of benchPositions) {
    const b = new THREE.Group();
    b.position.set(bx, 0, bz);
    b.rotation.y = br;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.14, 0.6), woodMat);
    seat.position.y = 0.48;
    seat.castShadow = isShadowEnabled;
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.55, 0.1), woodMat);
    back.position.set(0, 0.85, -0.24);
    const l1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.48, 0.55), darkMetal);
    l1.position.set(-0.78, 0.24, 0);
    const l2 = l1.clone();
    l2.position.x = 0.78;
    b.add(seat, back, l1, l2);
    town.add(b);
  }

  // Streetlamps
  const lampCoords: Array<[number, number]> = [
    [-7, -4],
    [7, -4],
    [-7, 4],
    [7, 4],
    [-3.2, 14],
    [3.2, 14],
    [-9, -15],
    [9, -15],
  ];
  for (const [lx, lz] of lampCoords) {
    const lg = new THREE.Group();
    lg.position.set(lx, 0, lz);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.4, 8), darkMetal);
    base.position.y = 0.2;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 3.8, 8), darkMetal);
    post.position.y = 2.0;
    post.castShadow = isShadowEnabled;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.14, 0.18, 8), darkMetal);
    cap.position.y = 4.1;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), lampBulbMat);
    bulb.position.y = 3.85;
    lg.add(base, post, cap, bulb);
    town.add(lg);
  }

  // Lush varied trees
  const trunkMat = stdMat('#5f412d', 0.92, 0.02);
  const treeCoords: Array<[number, number, number]> = [
    [-8.5, 16, 1.15],
    [8.5, 16, 1.05],
    [-9.5, 25, 1.35],
    [9.5, 25, 1.25],
    [-19, -2, 1.2],
    [-20.5, 4, 1.0],
    [20, -2, 1.25],
    [22, 5, 1.05],
    [-12, -22, 1.3],
    [13, -22, 1.2],
    [-30, -10, 1.4],
    [-31, 12, 1.35],
    [31, -12, 1.4],
    [31, 14, 1.25],
    [0, 32, 1.45],
    [-15, 32, 1.35],
    [16, 32, 1.35],
    [0, -30, 1.45],
  ];
  treeCoords.forEach(([tx, tz, sc], idx) => {
    const t = new THREE.Group();
    t.position.set(tx, 0, tz);
    t.scale.setScalar(sc);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 2.3, 7), trunkMat);
    trunk.position.y = 1.15;
    trunk.castShadow = isShadowEnabled;
    const mat = idx % 2 === 0 ? leafMatA : leafMatB;
    if (idx % 3 === 0) {
      const c1 = new THREE.Mesh(new THREE.ConeGeometry(1.55, 2.9, 8), mat);
      c1.position.y = 3.0;
      c1.castShadow = isShadowEnabled;
      const c2 = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2.3, 8), mat);
      c2.position.y = 4.6;
      const c3 = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.6, 8), mat);
      c3.position.y = 5.9;
      t.add(trunk, c1, c2, c3);
    } else {
      const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.65, 1), mat);
      c1.position.set(0, 3.3, 0);
      c1.castShadow = isShadowEnabled;
      const c2 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 0), mat);
      c2.position.set(0.85, 2.8, 0.55);
      const c3 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.0, 0), mat);
      c3.position.set(-0.75, 2.9, -0.4);
      t.add(trunk, c1, c2, c3);
    }
    town.add(t);
  });

  // Layered rolling hills encircling the valley
  const hillMatA = stdMat('#5f8450', 0.94, 0.0);
  const hillMatB = stdMat('#4f7146', 0.95, 0.0);
  foliageMats.push(hillMatA, hillMatB);
  for (let i = 0; i < 16; i += 1) {
    const angle = (i / 16) * Math.PI * 2;
    const dist = 70 + (i % 3) * 14;
    const h = 13 + (i % 4) * 5.5;
    const r = 20 + (i % 3) * 7;
    const hill = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), i % 2 === 0 ? hillMatA : hillMatB);
    hill.scale.set(1.25, h / r, 1.0);
    hill.position.set(Math.cos(angle) * dist, -2.5, Math.sin(angle) * dist);
    town.add(hill);
  }

  // Drifting fluffy low-poly clouds
  const clouds: THREE.Group[] = [];
  const cloudMat = new THREE.MeshStandardMaterial({ color: '#fbfcfe', roughness: 0.96, metalness: 0 });
  for (let i = 0; i < 8; i += 1) {
    const cg = new THREE.Group();
    const parts = 3 + (i % 2);
    for (let p = 0; p < parts; p += 1) {
      const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(2.2 + (p === 1 ? 1.1 : 0), 1), cloudMat);
      puff.scale.set(1.3, 0.65, 1.0);
      puff.position.set((p - 1) * 2.4, (p % 2) * 0.5, (p % 2) * 0.4);
      cg.add(puff);
    }
    cg.position.set(-50 + i * 16, 26 + (i % 3) * 4, -40 + (i % 4) * 22);
    cg.userData.speed = 1.0 + (i % 3) * 0.45;
    town.add(cg);
    clouds.push(cg);
  }

  // Circling ambient birds above town
  const birds: THREE.Group[] = [];
  const birdMat = stdMat('#2e343d', 0.8);
  for (let i = 0; i < 6; i += 1) {
    const bg = new THREE.Group();
    const lWing = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.05, 0.18), birdMat);
    lWing.position.x = -0.28;
    const rWing = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.05, 0.18), birdMat);
    rWing.position.x = 0.28;
    bg.add(lWing, rWing);
    bg.userData.angle = (i / 6) * Math.PI * 2;
    bg.userData.radius = 18 + (i % 3) * 8;
    bg.userData.height = 14 + (i % 3) * 3;
    bg.userData.speed = 0.28 + (i % 2) * 0.1;
    town.add(bg);
    birds.push(bg);
  }

  return {
    town,
    anim: {
      waterTextures,
      clouds,
      birds,
      smokePuffs,
      fountainDrops,
      stars,
      skyUniforms,
    },
  };
}
