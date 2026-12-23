import * as THREE from 'three';
import { createStuccoTexture, createWoodTexture } from './textures';
import type { LocationId } from './types';

export const ENTERABLE_LOCATIONS: LocationId[] = [
  'cafe',
  'bakery',
  'library',
  'clinic',
  'home_north',
  'home_east',
  'home_south',
];

export function isEnterableLocation(id: LocationId | string): id is LocationId {
  return ENTERABLE_LOCATIONS.includes(id as LocationId);
}

export interface InteriorLayout {
  id: LocationId;
  halfW: number;
  halfD: number;
  entryPos: { x: number; z: number };
  residentSlots: Array<{ x: number; z: number; heading: number }>;
  group: THREE.Group;
  ambientColor: string;
  bgColor: string;
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();
function m(color: string | number, roughness = 0.8, metalness = 0.04): THREE.MeshStandardMaterial {
  const key = `${color}-${roughness}-${metalness}`;
  let found = matCache.get(key);
  if (!found) {
    found = new THREE.MeshStandardMaterial({ color, roughness, metalness });
    matCache.set(key, found);
  }
  return found;
}

function addWallShell(
  g: THREE.Group,
  w: number,
  d: number,
  h: number,
  floorMat: THREE.Material,
  wallColor: string,
  trimColor: string,
  isShadowEnabled: boolean
) {
  // Floor
  const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.25, d), floorMat);
  floor.position.y = -0.125;
  floor.receiveShadow = true;
  g.add(floor);

  // Back wall (full height)
  const wallMat = new THREE.MeshStandardMaterial({
    map: createStuccoTexture(wallColor),
    roughness: 0.88,
    metalness: 0.02,
  });
  const back = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.35), wallMat);
  back.position.set(0, h / 2, -d / 2);
  back.receiveShadow = true;
  back.castShadow = isShadowEnabled;
  g.add(back);

  // Left & Right cutaway side walls
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.35, h * 0.85, d), wallMat);
  left.position.set(-w / 2, (h * 0.85) / 2, 0);
  left.receiveShadow = true;
  const right = new THREE.Mesh(new THREE.BoxGeometry(0.35, h * 0.85, d), wallMat);
  right.position.set(w / 2, (h * 0.85) / 2, 0);
  right.receiveShadow = true;
  g.add(left, right);

  // Wainscoting / baseboard trim
  const trimMat = m(trimColor, 0.72);
  const backTrim = new THREE.Mesh(new THREE.BoxGeometry(w, 0.9, 0.42), trimMat);
  backTrim.position.set(0, 0.45, -d / 2 + 0.03);
  g.add(backTrim);

  // Front threshold exit mat
  const mat = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.06, 1.1), m('#b84c3d', 0.92));
  mat.position.set(0, 0.03, d / 2 - 0.7);
  g.add(mat);

  // Back window framing
  for (const wx of [-w * 0.27, w * 0.27]) {
    const winFrame = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.7, 0.16), m('#4a392a', 0.8));
    winFrame.position.set(wx, 2.7, -d / 2 + 0.22);
    const pane = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 1.4, 0.18),
      new THREE.MeshStandardMaterial({
        color: '#9fd0eb',
        emissive: '#f7d89c',
        emissiveIntensity: 0.35,
        roughness: 0.2,
      })
    );
    pane.position.set(wx, 2.7, -d / 2 + 0.24);
    g.add(winFrame, pane);
  }
}

function addPendantLight(g: THREE.Group, x: number, y: number, z: number, color = '#ffd994') {
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.3, 6), m('#252a30', 0.5, 0.7));
  cord.position.set(x, y + 0.65, z);
  const shade = new THREE.Mesh(
    new THREE.ConeGeometry(0.42, 0.28, 12),
    m('#3a424d', 0.5, 0.4)
  );
  shade.position.set(x, y + 0.08, z);
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 10, 8),
    new THREE.MeshBasicMaterial({ color })
  );
  bulb.position.set(x, y - 0.04, z);
  const pt = new THREE.PointLight(color, 1.6, 12, 1.6);
  pt.position.set(x, y - 0.1, z);
  g.add(cord, shade, bulb, pt);
}

function addBookshelf(g: THREE.Group, x: number, z: number, woodMat: THREE.Material, rotY = 0) {
  const sg = new THREE.Group();
  sg.position.set(x, 0, z);
  sg.rotation.y = rotY;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.9, 0.55), woodMat);
  frame.position.y = 1.45;
  sg.add(frame);
  const spineColors = ['#b84a3b', '#3a6f9c', '#4a7f4e', '#cf9c3b', '#76549c', '#c96f4b'];
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 6; col += 1) {
      const book = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.48, 0.4),
        m(spineColors[(row * 3 + col) % spineColors.length], 0.8)
      );
      book.position.set(-0.98 + col * 0.39, 0.55 + row * 0.62, 0.16);
      sg.add(book);
    }
  }
  g.add(sg);
}

export function buildInterior(id: LocationId, isShadowEnabled: boolean): InteriorLayout {
  const g = new THREE.Group();
  const woodTex = createWoodTexture();
  const woodMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.82, metalness: 0.03 });
  const darkWood = m('#4a3424', 0.78);
  const stoneFloor = m('#d6cbb8', 0.88);
  const tileFloor = m('#dfeceb', 0.62, 0.08);
  const metalMat = m('#2f3842', 0.35, 0.8);

  if (id === 'cafe') {
    const w = 13;
    const d = 10;
    addWallShell(g, w, d, 4.6, woodMat, '#f2e4ce', '#6b4a33', isShadowEnabled);

    // Warm Persian rug
    const rug = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.04, 3.6), m('#9e3f35', 0.94));
    rug.position.set(-1.5, 0.02, 1.3);
    g.add(rug);

    // Espresso counter
    const counter = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.12, 1.25), darkWood);
    counter.position.set(1.5, 0.56, -2.5);
    counter.castShadow = isShadowEnabled;
    const top = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.12, 1.45), m('#efe7d8', 0.45));
    top.position.set(1.5, 1.15, -2.5);
    // Espresso machine
    const machine = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.72, 0.65), metalMat);
    machine.position.set(0.5, 1.56, -2.55);
    // Cups
    for (let i = 0; i < 3; i += 1) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.16, 10), m('#f7f2e7', 0.3));
      cup.position.set(2.4 + i * 0.42, 1.29, -2.45);
      g.add(cup);
    }
    // Sara's cafe bookshelf!
    addBookshelf(g, -4.4, -3.9, darkWood, 0);

    // Cafe tables & chairs
    for (const [tx, tz] of [[-2.6, 1.2], [2.8, 1.4]]) {
      const tbl = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.1, 16), woodMat);
      tbl.position.set(tx, 0.85, tz);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.85, 10), metalMat);
      leg.position.set(tx, 0.425, tz);
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.08, 0.15, 8), m('#faf4ea', 0.3));
      cup.position.set(tx + 0.25, 0.97, tz - 0.1);
      for (const cx of [-1.25, 1.25]) {
        const chair = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.48, 0.5), m('#8a5235', 0.82));
        chair.position.set(tx + cx, 0.24, tz);
        g.add(chair);
      }
      g.add(tbl, leg, cup);
    }
    addPendantLight(g, -2.5, 3.8, 1.1);
    addPendantLight(g, 1.8, 3.8, -1.8);
    g.add(counter, top, machine);

    return {
      id,
      halfW: w / 2 - 1.0,
      halfD: d / 2 - 1.0,
      entryPos: { x: 0, z: 3.1 },
      residentSlots: [
        { x: 1.5, z: -1.1, heading: 0 },
        { x: -2.2, z: -0.4, heading: 0.4 },
        { x: 2.9, z: 0.1, heading: -0.5 },
        { x: -0.6, z: 0.8, heading: 0.2 },
      ],
      group: g,
      ambientColor: '#fff1d9',
      bgColor: '#231b15',
    };
  }

  if (id === 'bakery') {
    const w = 13;
    const d = 10;
    addWallShell(g, w, d, 4.6, stoneFloor, '#e8cfb1', '#8a5534', isShadowEnabled);

    // Traditional brick tandoor oven with warm glowing fire
    const oven = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.65, 2.3, 14), m('#9c5238', 0.92));
    oven.position.set(-3.4, 1.15, -2.4);
    const fire = new THREE.Mesh(
      new THREE.SphereGeometry(0.6, 12, 10),
      new THREE.MeshBasicMaterial({ color: '#ff8a36' })
    );
    fire.position.set(-3.4, 1.15, -1.2);
    const fireLight = new THREE.PointLight('#ff8c3a', 2.4, 12, 1.5);
    fireLight.position.set(-3.2, 1.5, -1.0);

    // Bread counter & sangak loaves
    const counter = new THREE.Mesh(new THREE.BoxGeometry(6.2, 1.05, 1.35), woodMat);
    counter.position.set(1.8, 0.525, -1.8);
    for (let i = 0; i < 4; i += 1) {
      const loaf = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.16, 0.52), m('#d49a55', 0.86));
      loaf.position.set(-0.3 + i * 1.25, 1.13, -1.8);
      g.add(loaf);
    }

    // Flour sacks
    for (const [fx, fz] of [[4.2, 1.2], [4.9, 1.9], [-4.5, 1.5]]) {
      const sack = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.58, 0.95, 10), m('#f0e6d2', 0.95));
      sack.position.set(fx, 0.475, fz);
      g.add(sack);
    }
    addPendantLight(g, 1.5, 3.8, -0.8, '#ffe0a8');
    g.add(oven, fire, fireLight, counter);

    return {
      id,
      halfW: w / 2 - 1.0,
      halfD: d / 2 - 1.0,
      entryPos: { x: 0, z: 3.1 },
      residentSlots: [
        { x: 1.5, z: -0.4, heading: 0 },
        { x: -1.8, z: 0.4, heading: 0.5 },
        { x: 2.9, z: 1.2, heading: -0.6 },
        { x: -0.5, z: 1.4, heading: 0.2 },
      ],
      group: g,
      ambientColor: '#ffe7c4',
      bgColor: '#261a12',
    };
  }

  if (id === 'library') {
    const w = 14;
    const d = 11;
    addWallShell(g, w, d, 5.2, m('#5f432c', 0.72), '#e3dac5', '#423022', isShadowEnabled);

    addBookshelf(g, -4.4, -4.4, darkWood, 0);
    addBookshelf(g, 0, -4.4, darkWood, 0);
    addBookshelf(g, 4.4, -4.4, darkWood, 0);
    addBookshelf(g, -6.1, 0, darkWood, Math.PI / 2);

    // Reading rug & big study table
    const rug = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.04, 4.0), m('#2b5c6e', 0.94));
    rug.position.set(0.4, 0.02, 0.8);
    const tbl = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.14, 1.9), darkWood);
    tbl.position.set(0.4, 0.86, 0.8);
    for (const [lx, lz] of [[-1.6, 0.1], [2.4, 0.1], [-1.6, 1.5], [2.4, 1.5]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.86, 0.16), darkWood);
      leg.position.set(lx, 0.43, lz);
      g.add(leg);
    }
    // Open ledger notebook on table
    const ledger = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 0.65), m('#f5efe0', 0.88));
    ledger.position.set(0.4, 0.96, 0.8);
    addPendantLight(g, 0.4, 4.1, 0.8, '#ffe7b3');
    g.add(rug, tbl, ledger);

    return {
      id,
      halfW: w / 2 - 1.0,
      halfD: d / 2 - 1.0,
      entryPos: { x: 0, z: 3.6 },
      residentSlots: [
        { x: 0.4, z: -1.1, heading: 0 },
        { x: -2.4, z: 0.6, heading: 0.8 },
        { x: 3.4, z: 0.9, heading: -0.7 },
        { x: -1.0, z: 2.3, heading: 0.2 },
      ],
      group: g,
      ambientColor: '#f0e7d4',
      bgColor: '#1a191f',
    };
  }

  if (id === 'clinic') {
    const w = 13;
    const d = 10;
    addWallShell(g, w, d, 4.6, tileFloor, '#f2f7f7', '#4a9e82', isShadowEnabled);

    // Reception desk
    const desk = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.05, 1.2), m('#dce8e6', 0.55));
    desk.position.set(-2.2, 0.525, -1.6);
    // Medicine cabinet with green cross
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.5, 0.7), m('#e6eff0', 0.5));
    cab.position.set(3.8, 1.25, -4.0);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.62, 0.08), m('#2f8f68', 0.4));
    crossV.position.set(3.8, 2.0, -3.62);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.18, 0.08), m('#2f8f68', 0.4));
    crossH.position.set(3.8, 2.0, -3.62);
    // Exam bed
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.7, 1.3), m('#f7fbfa', 0.65));
    bed.position.set(2.8, 0.35, 1.0);
    const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.2, 0.95), m('#a5d6c6', 0.85));
    pillow.position.set(3.75, 0.76, 1.0);
    addPendantLight(g, 0, 3.8, -0.2, '#f2ffff');
    g.add(desk, cab, crossV, crossH, bed, pillow);

    return {
      id,
      halfW: w / 2 - 1.0,
      halfD: d / 2 - 1.0,
      entryPos: { x: 0, z: 3.1 },
      residentSlots: [
        { x: -2.0, z: -0.3, heading: 0.2 },
        { x: 1.5, z: -0.5, heading: -0.4 },
        { x: 0.4, z: 1.6, heading: 0.1 },
        { x: -3.4, z: 1.1, heading: 0.5 },
      ],
      group: g,
      ambientColor: '#e8f7f5',
      bgColor: '#152124',
    };
  }

  // Cozy Persian Homes (home_north, home_east, home_south)
  const w = 11.5;
  const d = 9.5;
  const wallTint = id === 'home_east' ? '#e1ebe8' : id === 'home_south' ? '#eadbc5' : '#efe3d2';
  const rugColor = id === 'home_east' ? '#2c5c6e' : id === 'home_south' ? '#7b413c' : '#9c4338';
  addWallShell(g, w, d, 4.4, woodMat, wallTint, '#63442e', isShadowEnabled);

  const rug = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.04, 3.8), m(rugColor, 0.94));
  rug.position.set(0, 0.02, 0.6);
  // Bed
  const bedFrame = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.55, 1.8), darkWood);
  bedFrame.position.set(-3.4, 0.275, -2.5);
  const quilt = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.28, 1.68), m('#4a6e82', 0.88));
  quilt.position.set(-3.4, 0.62, -2.5);
  const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.22, 1.2), m('#f5efe3', 0.9));
  pillow.position.set(-4.2, 0.72, -2.5);
  // Tea table & samovar/teapot
  const teaTbl = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.52, 14), woodMat);
  teaTbl.position.set(0.4, 0.26, 0.7);
  const pot = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), m('#d4aa4c', 0.28, 0.75));
  pot.position.set(0.4, 0.64, 0.7);
  addBookshelf(g, 3.2, -3.7, darkWood, 0);
  addPendantLight(g, 0, 3.6, 0.3, '#ffe0a3');
  g.add(rug, bedFrame, quilt, pillow, teaTbl, pot);

  return {
    id,
    halfW: w / 2 - 1.0,
    halfD: d / 2 - 1.0,
    entryPos: { x: 0, z: 2.9 },
    residentSlots: [
      { x: 0.2, z: -1.1, heading: 0 },
      { x: -1.8, z: 0.8, heading: 0.6 },
      { x: 2.4, z: 0.6, heading: -0.6 },
      { x: 1.2, z: 1.8, heading: -0.2 },
    ],
    group: g,
    ambientColor: '#fff0d6',
    bgColor: '#211a16',
  };
}
