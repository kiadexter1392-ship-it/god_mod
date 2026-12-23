import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finishTex(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  return tex;
}

export function createMeadowTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#6f9c54';
  ctx.fillRect(0, 0, 512, 512);
  // Layered grass patches
  for (let i = 0; i < 900; i += 1) {
    const sx = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
    const sy = Math.abs(Math.sin(i * 78.233) * 19341.221) % 1;
    const x = sx * 512;
    const y = sy * 512;
    const r = 5 + (i % 16);
    ctx.fillStyle =
      i % 4 === 0
        ? 'rgba(84, 126, 62, 0.28)'
        : i % 4 === 1
          ? 'rgba(138, 174, 96, 0.24)'
          : 'rgba(104, 146, 74, 0.2)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Tiny grass strokes & wildflowers
  for (let i = 0; i < 240; i += 1) {
    const sx = Math.abs(Math.sin(i * 31.41) * 29341.7) % 1;
    const sy = Math.abs(Math.sin(i * 17.77) * 51923.1) % 1;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 244, 200, 0.5)' : 'rgba(244, 214, 118, 0.42)';
    ctx.beginPath();
    ctx.arc(sx * 512, sy * 512, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  return finishTex(c, 9, 9);
}

export function createCobblePlazaTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#92887b';
  ctx.fillRect(0, 0, 512, 512);
  const cx = 256;
  const cy = 256;
  // Concentric cobblestone rings
  const rings = 11;
  for (let rIdx = 2; rIdx <= rings; rIdx += 1) {
    const rad = rIdx * 22;
    const count = Math.floor(rIdx * 7.2);
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2 + (rIdx % 2) * 0.14;
      const x = cx + Math.cos(a) * rad;
      const y = cy + Math.sin(a) * rad;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);
      const tone = 166 + ((i * 13 + rIdx * 7) % 28);
      ctx.fillStyle = `rgb(${tone}, ${tone - 8}, ${tone - 18})`;
      ctx.strokeStyle = 'rgba(72, 64, 56, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(-8, -9, 16, 18, 3);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
  return finishTex(c, 1, 1);
}

export function createFlagstoneTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#8b8274';
  ctx.fillRect(0, 0, 256, 256);
  const rows = 8;
  const h = 256 / rows;
  for (let r = 0; r < rows; r += 1) {
    const cols = 4;
    const w = 256 / cols;
    const off = (r % 2) * (w * 0.5);
    for (let col = -1; col <= cols; col += 1) {
      const tone = 178 + (((r * 17 + col * 31) % 24) + 24) % 24;
      ctx.fillStyle = `rgb(${tone}, ${tone - 10}, ${tone - 22})`;
      ctx.beginPath();
      ctx.roundRect(col * w + off + 2, r * h + 2, w - 4, h - 4, 4);
      ctx.fill();
    }
  }
  return finishTex(c, 1, 6);
}

export function createRoofTileTexture(baseHex: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  const rows = 10;
  const cols = 8;
  const rh = 256 / rows;
  const cw = 256 / cols;
  for (let r = 0; r < rows; r += 1) {
    const off = (r % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col += 1) {
      ctx.fillStyle = (r + col) % 3 === 0 ? 'rgba(0,0,0,0.12)' : 'rgba(255,235,210,0.08)';
      ctx.beginPath();
      ctx.arc(col * cw + off + cw * 0.5, r * rh + rh * 0.5, cw * 0.48, 0, Math.PI, false);
      ctx.fill();
      ctx.strokeStyle = 'rgba(30, 14, 10, 0.24)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
  return finishTex(c, 2, 2);
}

export function createStuccoTexture(baseHex: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 420; i += 1) {
    const x = (Math.abs(Math.sin(i * 19.1) * 41231) % 1) * 256;
    const y = (Math.abs(Math.sin(i * 53.7) * 18421) % 1) * 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.045)';
    ctx.fillRect(x, y, 4 + (i % 8), 3 + (i % 6));
  }
  return finishTex(c, 1, 1);
}

export function createWaterTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#2c89b3');
  grad.addColorStop(0.5, '#3fa3c7');
  grad.addColorStop(1, '#26789e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(220, 246, 255, 0.28)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 16; i += 1) {
    const x = (i * 47) % 256;
    const y = (i * 71) % 256;
    ctx.beginPath();
    ctx.ellipse(x, y, 22 + (i % 14), 6 + (i % 4), 0.2, 0, Math.PI * 2);
    ctx.stroke();
  }
  return finishTex(c, 2, 2);
}

export function createWoodTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#754d32';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = y % 64 === 0 ? 'rgba(0,0,0,0.08)' : 'rgba(255,220,180,0.06)';
    ctx.fillRect(0, y, 256, 30);
    ctx.fillStyle = 'rgba(30, 18, 10, 0.35)';
    ctx.fillRect(0, y + 30, 256, 2);
  }
  return finishTex(c, 1, 1);
}

export function createAwningTexture(colorA: string, colorB: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 128);
  const stripes = 8;
  const w = 256 / stripes;
  for (let i = 0; i < stripes; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? colorA : colorB;
    ctx.fillRect(i * w, 0, w, 128);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(0, 114, 256, 14);
  return finishTex(c, 1, 1);
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  g.addColorStop(0, 'rgba(14, 22, 30, 0.45)');
  g.addColorStop(0.6, 'rgba(14, 22, 30, 0.18)');
  g.addColorStop(1, 'rgba(14, 22, 30, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
