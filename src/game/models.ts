import * as THREE from 'three';
import { BLADE_FORWARD_OFFSET, BUILDINGS, FOUNTAIN_OBSTACLE, PALETTE, PARKED_CARS, SHOP_ZONE, WORLD_HALF, isInsideObstacle, isPointOnClearableRoad } from './config';
import type { BuildingDef } from './types';
import type { ProceduralTextures } from './textures';

export interface TruckRig {
  root: THREE.Group;
  bodyTilt: THREE.Group;
  bladePivot: THREE.Group;
  bladeMeshGroup: THREE.Group;
  beaconGroup: THREE.Group;
  frontWheels: THREE.Group[];
  rearWheels: THREE.Group[];
  bodyMaterials: THREE.MeshStandardMaterial[];
  setBladeWidth: (widthMeters: number) => void;
}

export interface TownAssets {
  group: THREE.Group;
  chimneyAnchors: THREE.Vector3[];
  clockHourHand: THREE.Mesh | null;
  clockMinuteHand: THREE.Mesh | null;
  shopBeacon: THREE.Mesh;
  shopRing: THREE.Mesh;
  lampGlowMaterials: THREE.MeshStandardMaterial[];
  townCarRig: { group: THREE.Group; t: number; speed: number };
}

function makeRoundedBox(w: number, h: number, d: number, r = 0.08): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const hw = w / 2 - r;
  const hh = h / 2 - r;
  shape.moveTo(-hw, -hh - r);
  shape.lineTo(hw, -hh - r);
  shape.quadraticCurveTo(hw + r, -hh - r, hw + r, -hh);
  shape.lineTo(hw + r, hh);
  shape.quadraticCurveTo(hw + r, hh + r, hw, hh + r);
  shape.lineTo(-hw, hh + r);
  shape.quadraticCurveTo(-hw - r, hh + r, -hw - r, hh);
  shape.lineTo(-hw - r, -hh);
  shape.quadraticCurveTo(-hw - r, -hh - r, -hw, -hh - r);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: d - r * 2,
    bevelEnabled: true,
    bevelThickness: r,
    bevelSize: r,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geo.center();
  return geo;
}

function makeWheelMesh(radius: number, width: number): THREE.Group {
  const g = new THREE.Group();
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.88, metalness: 0.05 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xd9dce0, roughness: 0.25, metalness: 0.82 });
  const hubMat = new THREE.MeshStandardMaterial({ color: PALETTE.truckRed, roughness: 0.35, metalness: 0.3 });

  const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 16), tireMat);
  tire.rotation.z = Math.PI / 2;
  tire.castShadow = true;
  g.add(tire);

  const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width + 0.04, 12), rimMat);
  rim.rotation.z = Math.PI / 2;
  g.add(rim);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, width + 0.08, 8), hubMat);
  hub.rotation.z = Math.PI / 2;
  g.add(hub);

  return g;
}

export function createSnowplowTruck(textures: ProceduralTextures): TruckRig {
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);

  // Soft radial contact shadow directly beneath truck
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, 6.2),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.04;
  shadowPlane.position.z = 0.35;
  root.add(shadowPlane);

  const redPaint = new THREE.MeshStandardMaterial({ color: PALETTE.truckRed, roughness: 0.32, metalness: 0.25 });
  const creamPaint = new THREE.MeshStandardMaterial({ color: PALETTE.truckCream, roughness: 0.38, metalness: 0.15 });
  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x2b313a, roughness: 0.52, metalness: 0.72 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xe6eaf0, roughness: 0.18, metalness: 0.9 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x23384f, roughness: 0.12, metalness: 0.1, clearcoat: 0.9 });
  const yellowBlade = new THREE.MeshStandardMaterial({ color: PALETTE.plowYellow, roughness: 0.35, metalness: 0.35 });
  const amberGlow = new THREE.MeshStandardMaterial({
    color: 0xffb338,
    emissive: 0xff8c1a,
    emissiveIntensity: 1.8,
    roughness: 0.2,
    metalness: 0.1,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfff8dd,
    emissive: 0xffdf99,
    emissiveIntensity: 1.7,
    roughness: 0.15,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0xff3b2f,
    emissive: 0xd9261c,
    emissiveIntensity: 1.2,
    roughness: 0.3,
  });

  // Heavy steel chassis frame
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.36, 3.85), darkSteel);
  chassis.position.set(0, 0.62, -0.05);
  chassis.castShadow = true;
  bodyTilt.add(chassis);

  // Red rounded cab hood
  const hood = new THREE.Mesh(makeRoundedBox(1.88, 0.78, 1.38, 0.12), redPaint);
  hood.position.set(0, 1.12, 1.05);
  hood.castShadow = true;
  bodyTilt.add(hood);

  // Cream front grille trim + chrome bumper
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.42, 0.14), chrome);
  grille.position.set(0, 1.06, 1.73);
  bodyTilt.add(grille);

  const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.26, 0.28), darkSteel);
  bumper.position.set(0, 0.72, 1.82);
  bumper.castShadow = true;
  bodyTilt.add(bumper);

  // Cab main body & cream roof cap
  const cab = new THREE.Mesh(makeRoundedBox(1.94, 1.12, 1.34, 0.12), redPaint);
  cab.position.set(0, 1.66, 0.18);
  cab.castShadow = true;
  bodyTilt.add(cab);

  const roof = new THREE.Mesh(makeRoundedBox(2.02, 0.22, 1.44, 0.08), creamPaint);
  roof.position.set(0, 2.28, 0.16);
  roof.castShadow = true;
  bodyTilt.add(roof);

  // Windshield & side windows
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.56, 0.1), glass);
  windshield.position.set(0, 1.78, 0.84);
  windshield.rotation.x = -0.14;
  bodyTilt.add(windshield);

  const rearWin = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.44, 0.1), glass);
  rearWin.position.set(0, 1.78, -0.46);
  bodyTilt.add(rearWin);

  // Rear flatbed & salt spreader hopper
  const bed = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.42, 1.72), darkSteel);
  bed.position.set(0, 0.94, -1.25);
  bed.castShadow = true;
  bodyTilt.add(bed);

  const saltHopper = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.44, 0.78, 4), yellowBlade);
  saltHopper.rotation.y = Math.PI / 4;
  saltHopper.position.set(0, 1.46, -1.22);
  saltHopper.castShadow = true;
  bodyTilt.add(saltHopper);

  // Mound of sparkling white salt/snow inside hopper
  const saltMound = new THREE.Mesh(
    new THREE.ConeGeometry(0.56, 0.34, 8),
    new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 0.92 })
  );
  saltMound.position.set(0, 1.92, -1.22);
  bodyTilt.add(saltMound);

  // Chrome dual exhaust stacks behind cab
  for (const side of [-1, 1]) {
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.32, 8), chrome);
    stack.position.set(side * 0.92, 1.75, -0.48);
    stack.castShadow = true;
    bodyTilt.add(stack);

    // Side mirrors
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 0.1), darkSteel);
    mirror.position.set(side * 1.12, 1.72, 0.65);
    bodyTilt.add(mirror);

    // Headlights
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.2, 0.1), headlightMat);
    hl.position.set(side * 0.68, 1.12, 1.75);
    bodyTilt.add(hl);

    // Taillights
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.08), taillightMat);
    tl.position.set(side * 0.74, 0.96, -2.11);
    bodyTilt.add(tl);
  }

  // Roof rotating amber hazard beacon bar
  const beaconGroup = new THREE.Group();
  beaconGroup.position.set(0, 2.48, 0.25);
  const beaconBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.12, 10), darkSteel);
  beaconGroup.add(beaconBase);
  const beaconLens = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.22, 10), amberGlow);
  beaconLens.position.y = 0.14;
  beaconGroup.add(beaconLens);
  bodyTilt.add(beaconGroup);

  // Wheels (front steerable pivots, rear fixed)
  const frontWheels: THREE.Group[] = [];
  const rearWheels: THREE.Group[] = [];
  const wheelCoords: Array<[number, number, boolean]> = [
    [-0.98, 1.15, true],
    [0.98, 1.15, true],
    [-0.98, -1.25, false],
    [0.98, -1.25, false],
  ];

  for (const [wx, wz, isFront] of wheelCoords) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, 0.52, wz);
    const wheel = makeWheelMesh(0.52, 0.42);
    pivot.add(wheel);
    root.add(pivot);
    if (isFront) frontWheels.push(pivot);
    else rearWheels.push(pivot);
  }

  // Hydraulic plow push arms + curved steel blade group
  const bladePivot = new THREE.Group();
  bladePivot.position.set(0, 0.52, BLADE_FORWARD_OFFSET);
  root.add(bladePivot);

  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.95), darkSteel);
    arm.position.set(side * 0.58, 0.08, -0.45);
    arm.castShadow = true;
    bladePivot.add(arm);
  }

  const bladeMeshGroup = new THREE.Group();
  bladePivot.add(bladeMeshGroup);

  // Curved C-profile snowplow blade via ExtrudeGeometry rotated sideways
  const cShape = new THREE.Shape();
  cShape.moveTo(0, -0.45);
  cShape.lineTo(0.24, -0.45);
  cShape.quadraticCurveTo(0.52, 0, 0.18, 0.52);
  cShape.lineTo(0.02, 0.52);
  cShape.quadraticCurveTo(0.32, 0, 0, -0.45);

  const bladeGeo = new THREE.ExtrudeGeometry(cShape, {
    depth: 1, // scaled along X to match exact blade width!
    bevelEnabled: false,
    curveSegments: 8,
  });
  bladeGeo.rotateY(Math.PI / 2);
  bladeGeo.translate(-0.5, 0, 0); // center along X, length 1.0

  const mainBlade = new THREE.Mesh(bladeGeo, yellowBlade);
  mainBlade.castShadow = true;
  mainBlade.receiveShadow = true;
  bladeMeshGroup.add(mainBlade);

  const rubberLip = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.14, 0.14), new THREE.MeshStandardMaterial({ color: 0x1b1e24, roughness: 0.92 }));
  rubberLip.position.set(0, -0.4, 0.24);
  bladeMeshGroup.add(rubberLip);

  const backBrace = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.22, 0.16), darkSteel);
  backBrace.position.set(0, 0.02, 0.02);
  bladeMeshGroup.add(backBrace);

  // Orange marker poles on blade tips
  const markerLeft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.85, 6), amberGlow);
  const markerRight = markerLeft.clone();
  bladePivot.add(markerLeft);
  bladePivot.add(markerRight);

  const setBladeWidth = (widthMeters: number) => {
    bladeMeshGroup.scale.set(widthMeters, 1, 1);
    markerLeft.position.set(-widthMeters / 2 + 0.05, 0.55, 0.1);
    markerRight.position.set(widthMeters / 2 - 0.05, 0.55, 0.1);
  };
  setBladeWidth(3.2);

  return {
    root,
    bodyTilt,
    bladePivot,
    bladeMeshGroup,
    beaconGroup,
    frontWheels,
    rearWheels,
    bodyMaterials: [redPaint, creamPaint, yellowBlade],
    setBladeWidth,
  };
}

function createAlpineBuilding(
  def: BuildingDef,
  textures: ProceduralTextures,
  chimneyAnchors: THREE.Vector3[]
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(def.x, 0, def.z);
  g.rotation.y = def.rotationY;

  const stoneMat = new THREE.MeshStandardMaterial({ color: PALETTE.stone, roughness: 0.9, metalness: 0.02 });
  const wallMat = new THREE.MeshStandardMaterial({
    color: def.wallColor,
    roughness: 0.8,
    metalness: 0.03,
    bumpMap: textures.woodBump,
    bumpScale: 0.04,
  });
  const roofMat = new THREE.MeshStandardMaterial({ color: def.roofColor, roughness: 0.72, metalness: 0.08 });
  const snowMat = new THREE.MeshStandardMaterial({ color: PALETTE.snowBright, roughness: 0.92, metalness: 0.0 });
  const trimMat = new THREE.MeshStandardMaterial({ color: def.trimColor, roughness: 0.65, metalness: 0.05 });
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0xffe4a8,
    emissive: 0xffb347,
    emissiveIntensity: 1.05,
    roughness: 0.2,
  });
  const doorMat = new THREE.MeshStandardMaterial({ color: PALETTE.woodDark, roughness: 0.75 });

  // Stone foundation plinth grounded firmly
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(def.w + 0.4, 0.65, def.d + 0.4), stoneMat);
  plinth.position.y = 0.325;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  g.add(plinth);

  // Main timber/masonry walls
  const wallH = def.h - 0.65;
  const body = new THREE.Mesh(new THREE.BoxGeometry(def.w, wallH, def.d), wallMat);
  body.position.y = 0.65 + wallH / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Corner timber trims
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, wallH + 0.1, 0.32), trimMat);
      post.position.set(sx * (def.w / 2 - 0.06), 0.65 + wallH / 2, sz * (def.d / 2 - 0.06));
      g.add(post);
    }
  }

  // Pitched alpine gable roof with snow cap
  const roofH = Math.min(3.4, Math.max(2.1, def.d * 0.42));
  const roofShape = new THREE.Shape();
  const halfD = def.d / 2 + 0.75;
  roofShape.moveTo(-halfD, 0);
  roofShape.lineTo(0, roofH);
  roofShape.lineTo(halfD, 0);
  roofShape.closePath();

  const roofGeo = new THREE.ExtrudeGeometry(roofShape, {
    depth: def.w + 1.0,
    bevelEnabled: false,
  });
  roofGeo.rotateY(Math.PI / 2);
  roofGeo.translate(-(def.w + 1.0) / 2, 0, 0);

  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.y = def.h;
  roof.castShadow = true;
  roof.receiveShadow = true;
  g.add(roof);

  // Thick fluffy snow blanket sitting atop roof slopes (inset slightly so dark alpine eaves frame every cabin!)
  const snowShape = new THREE.Shape();
  snowShape.moveTo(-halfD + 0.35, 0.25);
  snowShape.lineTo(0, roofH + 0.32);
  snowShape.lineTo(halfD - 0.35, 0.25);
  snowShape.lineTo(halfD - 0.65, 0.08);
  snowShape.lineTo(0, roofH - 0.08);
  snowShape.lineTo(-halfD + 0.65, 0.08);
  snowShape.closePath();
  const snowRoofGeo = new THREE.ExtrudeGeometry(snowShape, { depth: def.w + 0.6, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.1, bevelSegments: 2 });
  snowRoofGeo.rotateY(Math.PI / 2);
  snowRoofGeo.translate(-(def.w + 0.6) / 2, 0, 0);
  const snowRoof = new THREE.Mesh(snowRoofGeo, snowMat);
  snowRoof.position.y = def.h + 0.22;
  snowRoof.receiveShadow = true;
  g.add(snowRoof);

  // Dark wooden ridge beam accent along roof peak
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(def.w + 1.1, 0.28, 0.3), trimMat);
  ridge.position.y = def.h + roofH + 0.32;
  g.add(ridge);

  // Front doorway & cozy glowing windows with dark frames
  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.56, 2.38, 0.18), trimMat);
  doorFrame.position.set(0, 1.82, def.d / 2 + 0.02);
  g.add(doorFrame);
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.26, 2.15, 0.22), doorMat);
  door.position.set(0, 1.72, def.d / 2 + 0.05);
  g.add(door);

  const winCols = Math.max(2, Math.floor(def.w / 3.0));
  for (let i = 0; i < winCols; i++) {
    const wx = -def.w / 2 + ((i + 0.5) * def.w) / winCols;
    if (Math.abs(wx) < 1.15 && def.kind !== 'garage') continue;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.26, 1.36, 0.14), trimMat);
    frame.position.set(wx, 2.45, def.d / 2 + 0.03);
    g.add(frame);
    const win = new THREE.Mesh(new THREE.BoxGeometry(1.02, 1.12, 0.18), windowMat);
    win.position.set(wx, 2.45, def.d / 2 + 0.06);
    g.add(win);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.18, 0.32), trimMat);
    sill.position.set(wx, 1.74, def.d / 2 + 0.12);
    g.add(sill);

    // Opposite side windows too so isometric rotation looks cozy from all angles
    const frameBack = frame.clone();
    frameBack.position.z = -def.d / 2 - 0.03;
    g.add(frameBack);
    const winBack = win.clone();
    winBack.position.z = -def.d / 2 - 0.06;
    g.add(winBack);
  }

  // Garage shop special bay door & illuminated sign
  if (def.kind === 'garage') {
    const bay = new THREE.Mesh(new THREE.BoxGeometry(4.6, 3.0, 0.24), new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.45, metalness: 0.45 }));
    bay.position.set(0, 2.0, def.d / 2 + 0.06);
    g.add(bay);

    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, 1.2, 0.24),
      new THREE.MeshStandardMaterial({ map: textures.garageSign, roughness: 0.4, metalness: 0.2, emissive: 0x2a1f10, emissiveIntensity: 0.5 })
    );
    sign.position.set(0, 4.4, def.d / 2 + 0.35);
    g.add(sign);
  }

  // Chimney with smoke anchor
  if (def.chimney) {
    const ch = new THREE.Mesh(new THREE.BoxGeometry(0.95, roofH + 1.4, 0.95), stoneMat);
    const lx = def.w * 0.28;
    const lz = -def.d * 0.12;
    ch.position.set(lx, def.h + roofH * 0.5 + 0.35, lz);
    ch.castShadow = true;
    g.add(ch);
    const chCap = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.25, 1.2), snowMat);
    chCap.position.set(lx, def.h + roofH + 1.05, lz);
    g.add(chCap);

    const anchor = new THREE.Vector3(lx, def.h + roofH + 1.35, lz);
    anchor.applyAxisAngle(new THREE.Vector3(0, 1, 0), def.rotationY);
    anchor.add(new THREE.Vector3(def.x, 0, def.z));
    chimneyAnchors.push(anchor);
  }

  return g;
}

function createClocktower(
  def: BuildingDef,
  textures: ProceduralTextures
): { group: THREE.Group; hourHand: THREE.Mesh; minuteHand: THREE.Mesh } {
  const g = new THREE.Group();
  g.position.set(def.x, 0, def.z);

  const stoneMat = new THREE.MeshStandardMaterial({ color: def.wallColor, roughness: 0.88 });
  const trimMat = new THREE.MeshStandardMaterial({ color: def.trimColor, roughness: 0.65 });
  const roofMat = new THREE.MeshStandardMaterial({ color: def.roofColor, roughness: 0.62, metalness: 0.15 });
  const snowMat = new THREE.MeshStandardMaterial({ color: PALETTE.snowBright, roughness: 0.92 });
  const goldMat = new THREE.MeshStandardMaterial({ color: PALETTE.brass, roughness: 0.28, metalness: 0.85 });

  const base = new THREE.Mesh(new THREE.BoxGeometry(def.w, 6, def.d), stoneMat);
  base.position.y = 3;
  base.castShadow = true;
  base.receiveShadow = true;
  g.add(base);

  const shaft = new THREE.Mesh(new THREE.BoxGeometry(def.w * 0.78, 9.5, def.d * 0.78), stoneMat);
  shaft.position.y = 9.5;
  shaft.castShadow = true;
  g.add(shaft);

  const cornice = new THREE.Mesh(new THREE.BoxGeometry(def.w * 0.92, 0.8, def.d * 0.92), trimMat);
  cornice.position.y = 14.4;
  g.add(cornice);

  const spire = new THREE.Mesh(new THREE.ConeGeometry(def.w * 0.56, 6.4, 4), roofMat);
  spire.rotation.y = Math.PI / 4;
  spire.position.y = 17.8;
  spire.castShadow = true;
  g.add(spire);

  const spireSnow = new THREE.Mesh(new THREE.ConeGeometry(def.w * 0.42, 3.8, 4), snowMat);
  spireSnow.rotation.y = Math.PI / 4;
  spireSnow.position.y = 19.2;
  g.add(spireSnow);

  const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.45), goldMat);
  finial.position.y = 21.4;
  g.add(finial);

  const faceMat = new THREE.MeshStandardMaterial({
    map: textures.clockFace,
    emissive: 0xffd584,
    emissiveIntensity: 0.45,
    roughness: 0.3,
  });
  const frontFace = new THREE.Mesh(new THREE.CircleGeometry(1.65, 24), faceMat);
  frontFace.position.set(0, 11.4, def.d * 0.39 + 0.08);
  g.add(frontFace);

  const handMat = new THREE.MeshStandardMaterial({ color: 0x1e1a16, roughness: 0.5 });
  const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.85, 0.08), handMat);
  hourHand.position.set(0, 11.4, def.d * 0.39 + 0.16);
  g.add(hourHand);

  const minuteHand = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.25, 0.08), handMat);
  minuteHand.position.set(0, 11.4, def.d * 0.39 + 0.2);
  g.add(minuteHand);

  // Side face
  const sideFace = frontFace.clone();
  sideFace.position.set(def.w * 0.39 + 0.08, 11.4, 0);
  sideFace.rotation.y = Math.PI / 2;
  g.add(sideFace);

  return { group: g, hourHand, minuteHand };
}

function createFountainPlazaMonument(): THREE.Group {
  const g = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x9b968d, roughness: 0.86 });
  const snowMat = new THREE.MeshStandardMaterial({ color: PALETTE.snowBright, roughness: 0.92 });
  const pineMat = new THREE.MeshStandardMaterial({ color: 0x2f5f47, roughness: 0.85 });
  const ornamentMat = new THREE.MeshStandardMaterial({ color: 0xd94b3b, roughness: 0.25, metalness: 0.5 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xf2c14e, emissive: 0xd98f1e, emissiveIntensity: 0.9, roughness: 0.25, metalness: 0.8 });

  // Stone planter ring
  const basin = new THREE.Mesh(new THREE.CylinderGeometry(FOUNTAIN_OBSTACLE.radius, FOUNTAIN_OBSTACLE.radius + 0.25, 0.72, 16), stoneMat);
  basin.position.y = 0.36;
  basin.castShadow = true;
  basin.receiveShadow = true;
  g.add(basin);

  const snowCap = new THREE.Mesh(new THREE.CylinderGeometry(FOUNTAIN_OBSTACLE.radius - 0.12, FOUNTAIN_OBSTACLE.radius - 0.05, 0.36, 16), snowMat);
  snowCap.position.y = 0.78;
  g.add(snowCap);

  // Festive central town evergreen tree!
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 1.4, 8), new THREE.MeshStandardMaterial({ color: 0x4e3524, roughness: 0.9 }));
  trunk.position.y = 1.4;
  g.add(trunk);

  const tiers = [
    { y: 2.3, r: 1.9, h: 2.1 },
    { y: 3.6, r: 1.45, h: 1.9 },
    { y: 4.8, r: 1.0, h: 1.6 },
    { y: 5.8, r: 0.58, h: 1.25 },
  ];
  for (const t of tiers) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(t.r, t.h, 8), pineMat);
    cone.position.y = t.y;
    cone.castShadow = true;
    g.add(cone);

    const snowRim = new THREE.Mesh(new THREE.ConeGeometry(t.r * 0.94, t.h * 0.42, 8), snowMat);
    snowRim.position.y = t.y + t.h * 0.32;
    g.add(snowRim);
  }

  // Baubles around the festive pine
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), i % 2 === 0 ? ornamentMat : goldMat);
    b.position.set(Math.cos(angle) * 1.28, 2.25 + (i % 2) * 1.1, Math.sin(angle) * 1.28);
    g.add(b);
  }

  const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.38), goldMat);
  star.position.y = 6.75;
  g.add(star);

  return g;
}

function createParkedCar(colorHex: number, textures: ProceduralTextures): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.3 });
  const winMat = new THREE.MeshStandardMaterial({ color: 0x26394c, roughness: 0.15, metalness: 0.15 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.88 });
  const snowMat = new THREE.MeshStandardMaterial({ color: PALETTE.snowBright, roughness: 0.92 });

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 4.4),
    new THREE.MeshBasicMaterial({ map: textures.contactShadow, transparent: true, depthWrite: false, opacity: 0.45 })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  g.add(shadow);

  const hull = new THREE.Mesh(makeRoundedBox(1.82, 0.72, 3.65, 0.12), bodyMat);
  hull.position.y = 0.68;
  hull.castShadow = true;
  g.add(hull);

  const cabin = new THREE.Mesh(makeRoundedBox(1.56, 0.66, 1.92, 0.12), winMat);
  cabin.position.set(0, 1.28, -0.15);
  cabin.castShadow = true;
  g.add(cabin);

  const snowCap = new THREE.Mesh(makeRoundedBox(1.48, 0.18, 1.65, 0.08), snowMat);
  snowCap.position.set(0, 1.62, -0.15);
  g.add(snowCap);

  const wGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.28, 12);
  wGeo.rotateZ(Math.PI / 2);
  for (const [wx, wz] of [[-0.86, 1.12], [0.86, 1.12], [-0.86, -1.12], [0.86, -1.12]]) {
    const w = new THREE.Mesh(wGeo, tireMat);
    w.position.set(wx, 0.34, wz);
    g.add(w);
  }
  return g;
}

function createStreetLamp(glowMat: THREE.MeshStandardMaterial, textures: ProceduralTextures): THREE.Group {
  const g = new THREE.Group();
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x222933, roughness: 0.5, metalness: 0.65 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.42, 8), ironMat);
  base.position.y = 0.21;
  g.add(base);

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 4.3, 8), ironMat);
  pole.position.y = 2.25;
  pole.castShadow = true;
  g.add(pole);

  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.52, 0.36, 6), ironMat);
  cap.position.y = 4.68;
  g.add(cap);

  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 10), glowMat);
  bulb.position.y = 4.32;
  g.add(bulb);

  // Soft warm amber light pool cast on the snow below each lamp!
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 5.6),
    new THREE.MeshBasicMaterial({
      map: textures.particleSoft,
      color: 0xffd080,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    })
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.38;
  g.add(pool);

  return g;
}

function createRoadMarkerStakes(): THREE.Group {
  const g = new THREE.Group();
  const stakeSpots: Array<[number, number]> = [];
  // Main St & Alpine Ave crisp orange/red alpine snow guide poles marking clearable road shoulders
  for (let x = -34; x <= 34; x += 6) {
    if (Math.abs(x) < 12) continue;
    stakeSpots.push([x, -5.25], [x, 5.25]);
  }
  for (let z = -22; z <= 22; z += 6) {
    if (Math.abs(z) < 12) continue;
    stakeSpots.push([-5.25, z], [5.25, z]);
  }
  // Outer ring corners
  for (const [x, z] of [
    [-27.5, -23.5], [27.5, -23.5], [-27.5, 23.5], [27.5, 23.5],
    [-36.5, -20], [-36.5, 20], [36.5, -20], [36.5, 20],
    [-16, -32.5], [16, -32.5], [-16, 32.5], [16, 32.5],
  ]) {
    stakeSpots.push([x, z]);
  }

  const count = stakeSpots.length;
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b3530, roughness: 0.85 });
  const tipMat = new THREE.MeshStandardMaterial({
    color: 0xf46036,
    emissive: 0xc83e1f,
    emissiveIntensity: 0.45,
    roughness: 0.35,
  });
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.075, 1.35, 6), poleMat, count);
  const tips = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.32, 0.16), tipMat, count);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < count; i++) {
    const [x, z] = stakeSpots[i];
    dummy.position.set(x, 0.68, z);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 1.28, z);
    dummy.updateMatrix();
    tips.setMatrixAt(i, dummy.matrix);
  }
  poles.computeBoundingSphere();
  tips.computeBoundingSphere();
  g.add(poles, tips);
  return g;
}

function createSnowyPineField(): THREE.Group {
  const g = new THREE.Group();
  const positions: Array<[number, number, number]> = [];

  // Ring of dense cozy forest surrounding town & tucked inside scenic lots
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 210; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = 42 + rand() * 58;
    const tx = Math.cos(angle) * dist;
    const tz = Math.sin(angle) * dist;
    if (isInsideObstacle(tx, tz, 2.2)) continue;
    positions.push([tx, tz, 0.85 + rand() * 0.68]);
  }

  // Interior ornamental pines tucked nicely in off-road snowy yards
  const interiorSpots: Array<[number, number, number]> = [
    [-24, -18, 0.9], [-11, -18, 0.85], [-10, -21, 0.72],
    [10, -18, 0.92], [25, -18, 0.8], [26, -12, 0.75],
    [-25, 19, 0.95], [-10, 19, 0.78], [10, 15, 0.88],
    [26, 15, 0.92], [-41, 0, 1.05], [41, 0, 1.05],
    [0, -40, 1.1], [0, 40, 1.0],
  ];
  for (const s of interiorSpots) {
    if (!isPointOnClearableRoad(s[0], s[1]) && !isInsideObstacle(s[0], s[1], 1.2)) {
      positions.push(s);
    }
  }

  const count = positions.length;
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3323, roughness: 0.92 });
  const pineMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
  const snowMat = new THREE.MeshStandardMaterial({ color: PALETTE.snowBright, roughness: 0.92 });

  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.24, 0.34, 1.8, 6), trunkMat, count);
  const tier1 = new THREE.InstancedMesh(new THREE.ConeGeometry(1.9, 2.9, 7), pineMat, count);
  const tier2 = new THREE.InstancedMesh(new THREE.ConeGeometry(1.38, 2.5, 7), pineMat, count);
  const snow1 = new THREE.InstancedMesh(new THREE.ConeGeometry(1.58, 1.25, 7), snowMat, count);
  const snow2 = new THREE.InstancedMesh(new THREE.ConeGeometry(1.08, 1.15, 7), snowMat, count);

  tier1.castShadow = true;
  tier2.castShadow = true;

  const dummy = new THREE.Object3D();
  const c = new THREE.Color();
  const tints = [0x1c4534, 0x245540, 0x2c6449, 0x183c2f];

  for (let i = 0; i < count; i++) {
    const [x, z, s] = positions[i];
    const yaw = rand() * Math.PI * 2;

    dummy.position.set(x, 0.9 * s, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 2.5 * s, z);
    dummy.updateMatrix();
    tier1.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 4.15 * s, z);
    dummy.updateMatrix();
    tier2.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 3.25 * s, z);
    dummy.updateMatrix();
    snow1.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 4.8 * s, z);
    dummy.updateMatrix();
    snow2.setMatrixAt(i, dummy.matrix);

    c.setHex(tints[i % tints.length]);
    tier1.setColorAt(i, c);
    tier2.setColorAt(i, c);
  }

  trunks.computeBoundingSphere();
  tier1.computeBoundingSphere();
  tier2.computeBoundingSphere();
  snow1.computeBoundingSphere();
  snow2.computeBoundingSphere();
  if (tier1.instanceColor) tier1.instanceColor.needsUpdate = true;
  if (tier2.instanceColor) tier2.instanceColor.needsUpdate = true;

  g.add(trunks, tier1, tier2, snow1, snow2);
  return g;
}

function createMountainBackdrop(): THREE.Group {
  const g = new THREE.Group();
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x73859a, roughness: 0.92, metalness: 0.04 });
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xeef5fc, roughness: 0.9 });

  // Outer snowfield terrain apron extending to horizon
  const outerGround = new THREE.Mesh(
    new THREE.CircleGeometry(185, 48),
    new THREE.MeshStandardMaterial({ color: 0xdbe8f5, roughness: 0.95 })
  );
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.06;
  outerGround.receiveShadow = true;
  g.add(outerGround);

  // Ring of sculpted alpine peaks forming natural mountain valley boundary
  const peakCount = 18;
  for (let i = 0; i < peakCount; i++) {
    const a = (i / peakCount) * Math.PI * 2 + 0.12;
    const dist = 108 + (i % 3) * 14;
    const h = 28 + (i % 4) * 11;
    const r = 24 + (i % 3) * 6;
    const peak = new THREE.Group();
    peak.position.set(Math.cos(a) * dist, 0, Math.sin(a) * dist);
    peak.rotation.y = a;

    const rock = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), rockMat);
    rock.position.y = h / 2 - 2;
    peak.add(rock);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.62, h * 0.56, 7), snowMat);
    cap.position.y = h * 0.74 - 2;
    peak.add(cap);

    g.add(peak);
  }

  return g;
}

export function buildTown(textures: ProceduralTextures): TownAssets {
  const group = new THREE.Group();
  const chimneyAnchors: THREE.Vector3[] = [];
  const lampGlowMaterials: THREE.MeshStandardMaterial[] = [];

  // Distant valley & mountains
  group.add(createMountainBackdrop());

  // Main town ground plane with crisp roads, crosswalks, plaza cobbles & curbs
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.townGroundMap,
    bumpMap: textures.townGroundBump,
    bumpScale: 0.04,
    roughness: 0.88,
    metalness: 0.04,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_HALF * 2, WORLD_HALF * 2), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0;
  ground.receiveShadow = true;
  group.add(ground);

  // Buildings & Clocktower
  let clockHourHand: THREE.Mesh | null = null;
  let clockMinuteHand: THREE.Mesh | null = null;

  for (const def of BUILDINGS) {
    if (def.kind === 'clocktower') {
      const ct = createClocktower(def, textures);
      group.add(ct.group);
      clockHourHand = ct.hourHand;
      clockMinuteHand = ct.minuteHand;
    } else {
      group.add(createAlpineBuilding(def, textures, chimneyAnchors));
    }
  }

  // Central Plaza festive evergreen monument
  group.add(createFountainPlazaMonument());

  // Alpine road-edge snow marker stakes so clearable lanes pop sharply
  group.add(createRoadMarkerStakes());

  // Warm streetlamps framing Central Plaza & Main Street
  const lampGlow = new THREE.MeshStandardMaterial({
    color: 0xffe49e,
    emissive: 0xffa833,
    emissiveIntensity: 1.9,
    roughness: 0.2,
  });
  lampGlowMaterials.push(lampGlow);

  const lampSpots: Array<[number, number]> = [
    [-11.8, -5.8], [-11.8, 5.8], [11.8, -5.8], [11.8, 5.8],
    [-5.8, -11.8], [5.8, -11.8], [-5.8, 11.8], [5.8, 11.8],
    [-27, -5.8], [-27, 5.8], [27, -5.8], [27, 5.8],
    [13.5, 21.5], [22.5, 21.5],
  ];
  for (const [lx, lz] of lampSpots) {
    const lamp = createStreetLamp(lampGlow, textures);
    lamp.position.set(lx, 0, lz);
    group.add(lamp);
  }

  // Glowing garage shop zone indicator ring
  const shopRing = new THREE.Mesh(
    new THREE.RingGeometry(3.4, 3.95, 32),
    new THREE.MeshBasicMaterial({
      color: 0xf4b942,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    })
  );
  shopRing.rotation.x = -Math.PI / 2;
  shopRing.position.set(SHOP_ZONE.x, 0.44, SHOP_ZONE.z);
  group.add(shopRing);

  const shopBeacon = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.62),
    new THREE.MeshStandardMaterial({ color: 0xffc857, emissive: 0xff9f1c, emissiveIntensity: 1.4, roughness: 0.2, metalness: 0.5 })
  );
  shopBeacon.position.set(SHOP_ZONE.x, 3.4, SHOP_ZONE.z);
  group.add(shopBeacon);

  // Parked winter cars on cozy shoulders (elevated slightly so tires sit cleanly above snow)
  for (const pc of PARKED_CARS) {
    const car = createParkedCar(pc.color, textures);
    car.position.set(pc.x, 0.26, pc.z);
    car.rotation.y = pc.rotY;
    group.add(car);
  }

  // Living miniature town shuttle car cruising the outer ring road smoothly
  const shuttleCar = createParkedCar(0x4b779b, textures);
  shuttleCar.position.y = 0.26;
  group.add(shuttleCar);

  // Snowy evergreen pine forest around town & lots
  group.add(createSnowyPineField());

  return {
    group,
    chimneyAnchors,
    clockHourHand,
    clockMinuteHand,
    shopBeacon,
    shopRing,
    lampGlowMaterials,
    townCarRig: { group: shuttleCar, t: 0, speed: 0.032 },
  };
}
