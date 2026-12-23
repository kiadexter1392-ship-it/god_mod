import * as THREE from 'three';
import { ROAD_RECTS, SHOP_ZONE, WORLD_HALF } from './config';

export interface ProceduralTextures {
  townGroundMap: THREE.CanvasTexture;
  townGroundBump: THREE.CanvasTexture;
  snowBump: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  particleSoft: THREE.CanvasTexture;
  clockFace: THREE.CanvasTexture;
  garageSign: THREE.CanvasTexture;
  dispose: () => void;
}

function worldToCanvas(wx: number, wz: number, size: number): [number, number] {
  const full = WORLD_HALF * 2;
  const cx = ((wx + WORLD_HALF) / full) * size;
  const cy = ((wz + WORLD_HALF) / full) * size;
  return [cx, cy];
}

function createTownGroundTexture(maxAniso: number): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 512;
  bumpCanvas.height = 512;
  const bctx = bumpCanvas.getContext('2d')!;

  // Base off-road ground (frosted alpine grass/snow base)
  ctx.fillStyle = '#dde9f4';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#a0a0a0';
  bctx.fillRect(0, 0, 512, 512);

  // Subtle ambient snow mottling
  for (let i = 0; i < 650; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 8 + Math.random() * 26;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.28)' : 'rgba(182,204,226,0.18)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Draw stone curbs slightly wider than roads
  const scale = size / (WORLD_HALF * 2);
  ctx.fillStyle = '#9aa3ae';
  for (const r of ROAD_RECTS) {
    const [x, y] = worldToCanvas(r.x1 - 0.85, r.z1 - 0.85, size);
    const w = (r.x2 - r.x1 + 1.7) * scale;
    const h = (r.z2 - r.z1 + 1.7) * scale;
    ctx.fillRect(x, y, w, h);
  }

  // Draw roads, plaza, and driveways
  for (const r of ROAD_RECTS) {
    const [x, y] = worldToCanvas(r.x1, r.z1, size);
    const w = (r.x2 - r.x1) * scale;
    const h = (r.z2 - r.z1) * scale;

    if (r.kind === 'asphalt') {
      ctx.fillStyle = '#3a424f';
      ctx.fillRect(x, y, w, h);
    } else if (r.kind === 'plaza') {
      ctx.fillStyle = '#7e786e';
      ctx.fillRect(x, y, w, h);
      // Warm alpine cobblestone radial pattern in plaza
      ctx.strokeStyle = 'rgba(232, 224, 206, 0.28)';
      ctx.lineWidth = 2;
      for (let gx = x; gx <= x + w; gx += 16) {
        ctx.beginPath();
        ctx.moveTo(gx, y);
        ctx.lineTo(gx, y + h);
        ctx.stroke();
      }
      for (let gy = y; gy <= y + h; gy += 16) {
        ctx.beginPath();
        ctx.moveTo(x, gy);
        ctx.lineTo(x + w, gy);
        ctx.stroke();
      }
      const [pcx, pcy] = worldToCanvas(0, 0, size);
      ctx.strokeStyle = '#d4cbb7';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(pcx, pcy, 6.2 * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(pcx, pcy, 9.2 * scale, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#5f646b';
      ctx.fillRect(x, y, w, h);
    }
  }

  // Asphalt micro-speckle for crisp texture
  for (let i = 0; i < 4200; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(15,20,28,0.08)';
    ctx.fillRect(px, py, 2, 2);
  }

  // Crisp dashed warm-yellow center lane markings on Main St, Alpine Ave & Ring
  ctx.save();
  ctx.strokeStyle = '#e6b84d';
  ctx.lineWidth = 3.5;
  ctx.setLineDash([16, 16]);

  const drawLine = (x1: number, z1: number, x2: number, z2: number) => {
    const [a, b] = worldToCanvas(x1, z1, size);
    const [c, d] = worldToCanvas(x2, z2, size);
    ctx.beginPath();
    ctx.moveTo(a, b);
    ctx.lineTo(c, d);
    ctx.stroke();
  };

  // Main street
  drawLine(-35, 0, -12, 0);
  drawLine(12, 0, 35, 0);
  // Alpine Ave
  drawLine(0, -35, 0, -12);
  drawLine(0, 12, 0, 35);
  // Outer ring loop
  drawLine(-32, -28, 32, -28);
  drawLine(-32, 28, 32, 28);
  drawLine(-32, -28, -32, 28);
  drawLine(32, -28, 32, 28);
  ctx.restore();

  // Subtle white zebra crosswalks entering Central Plaza
  ctx.fillStyle = 'rgba(244, 240, 232, 0.72)';
  for (let i = -3; i <= 3; i += 1.4) {
    const [wx1, wz1] = worldToCanvas(-11.2, i, size);
    ctx.fillRect(wx1, wz1 - 4, 18, 8);
    const [wx2, wz2] = worldToCanvas(11.2, i, size);
    ctx.fillRect(wx2 - 18, wz2 - 4, 18, 8);
    const [wx3, wz3] = worldToCanvas(i, -11.2, size);
    ctx.fillRect(wx3 - 4, wz3, 8, 18);
    const [wx4, wz4] = worldToCanvas(i, 11.2, size);
    ctx.fillRect(wx4 - 4, wz4 - 18, 8, 18);
  }

  // Painted Garage Shop service bay stripes at SHOP_ZONE
  const [sx, sy] = worldToCanvas(SHOP_ZONE.x - 4.2, SHOP_ZONE.z - 3.0, size);
  const sw = 8.4 * scale;
  const sh = 6.0 * scale;
  ctx.strokeStyle = '#f0b63a';
  ctx.lineWidth = 4;
  ctx.strokeRect(sx, sy, sw, sh);
  ctx.fillStyle = 'rgba(240, 182, 58, 0.2)';
  ctx.fillRect(sx, sy, sw, sh);

  // Subtle bump map grain for roads
  for (let i = 0; i < 6000; i++) {
    const v = 110 + Math.floor(Math.random() * 55);
    bctx.fillStyle = `rgb(${v},${v},${v})`;
    bctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAniso;
  map.needsUpdate = true;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.anisotropy = maxAniso;
  bump.needsUpdate = true;

  return { map, bump };
}

function createSnowBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 180; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 10 + Math.random() * 28;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const bright = i % 2 === 0 ? 185 : 95;
    g.addColorStop(0, `rgba(${bright},${bright},${bright},0.35)`);
    g.addColorStop(1, 'rgba(128,128,128,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Tiny ice sparkle dots
  for (let i = 0; i < 1400; i++) {
    const v = Math.random() > 0.92 ? 255 : 115 + Math.floor(Math.random() * 35);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.anisotropy = maxAniso;
  return tex;
}

function createWoodBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 16) {
    ctx.fillStyle = '#404040';
    ctx.fillRect(0, y, 256, 2);
    ctx.fillStyle = `rgb(${120 + (y % 3) * 14},${120 + (y % 3) * 14},${120 + (y % 3) * 14})`;
    ctx.fillRect(0, y + 2, 256, 13);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createRadialTexture(inner: string, outer: string, size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createClockFaceTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff5dc';
  ctx.beginPath();
  ctx.arc(128, 128, 122, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#3b332b';
  ctx.stroke();

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.save();
    ctx.translate(128, 128);
    ctx.rotate(a);
    ctx.fillStyle = '#26201a';
    ctx.fillRect(-4, -104, 8, i % 3 === 0 ? 22 : 12);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGarageSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#232e3c';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#e8b343';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = '#fff2cf';
  ctx.font = 'bold 46px Vazirmatn, Tahoma, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('گاراژ برف‌روبی', 256, 68);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createProceduralTextures(maxAniso: number): ProceduralTextures {
  const { map: townGroundMap, bump: townGroundBump } = createTownGroundTexture(maxAniso);
  const snowBump = createSnowBumpTexture(maxAniso);
  const woodBump = createWoodBumpTexture(maxAniso);
  const contactShadow = createRadialTexture('rgba(20, 32, 48, 0.58)', 'rgba(20, 32, 48, 0)');
  const particleSoft = createRadialTexture('rgba(255, 255, 255, 1)', 'rgba(235, 245, 255, 0)');
  const clockFace = createClockFaceTexture();
  const garageSign = createGarageSignTexture();

  return {
    townGroundMap,
    townGroundBump,
    snowBump,
    woodBump,
    contactShadow,
    particleSoft,
    clockFace,
    garageSign,
    dispose: () => {
      townGroundMap.dispose();
      townGroundBump.dispose();
      snowBump.dispose();
      woodBump.dispose();
      contactShadow.dispose();
      particleSoft.dispose();
      clockFace.dispose();
      garageSign.dispose();
    },
  };
}
