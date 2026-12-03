import * as THREE from 'three';

export interface TexturePair {
  map: THREE.Texture;
  bumpMap: THREE.Texture;
}

export interface ProceduralTextureSet {
  brick: TexturePair;
  wood: TexturePair;
  plaster: TexturePair;
  stone: TexturePair;
  asphalt: TexturePair;
  cobblestone: TexturePair;
  sidewalk: TexturePair;
  grass: TexturePair;
  dirt: TexturePair;
}

function makeCanvas(size: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return c;
}

function toTexture(
  canvas: HTMLCanvasElement | null,
  repeatX: number,
  repeatY: number,
  isColor: boolean
): THREE.Texture {
  if (!canvas) {
    // Headless Node/Vitest fallback
    const data = new Uint8Array([180, 180, 180, 255]);
    const tex = new THREE.DataTexture(data, 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function addNoise(ctx: CanvasRenderingContext2D, size: number, amount: number): void {
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * amount;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
}

function createBrick(repeatX = 2, repeatY = 2): TexturePair {
  const size = 128;
  const c = makeCanvas(size);
  const b = makeCanvas(size);
  if (c && b) {
    const ctx = c.getContext('2d')!;
    const bctx = b.getContext('2d')!;
    ctx.fillStyle = '#c8bfb2'; // mortar
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#404040';
    bctx.fillRect(0, 0, size, size);

    const rows = 8;
    const cols = 4;
    const bh = size / rows;
    const bw = size / cols;
    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (bw * 0.5);
      for (let col = -1; col <= cols; col++) {
        const shade = 200 + Math.floor(Math.random() * 45);
        ctx.fillStyle = `rgb(${shade}, ${shade - 18}, ${shade - 28})`;
        ctx.fillRect(col * bw + offset + 2, r * bh + 2, bw - 4, bh - 4);
        bctx.fillStyle = '#d8d8d8';
        bctx.fillRect(col * bw + offset + 2, r * bh + 2, bw - 4, bh - 4);
      }
    }
    addNoise(ctx, size, 18);
  }
  return { map: toTexture(c, repeatX, repeatY, true), bumpMap: toTexture(b, repeatX, repeatY, false) };
}

function createPlanks(repeatX = 2, repeatY = 2): TexturePair {
  const size = 128;
  const c = makeCanvas(size);
  const b = makeCanvas(size);
  if (c && b) {
    const ctx = c.getContext('2d')!;
    const bctx = b.getContext('2d')!;
    const planks = 6;
    const ph = size / planks;
    for (let i = 0; i < planks; i++) {
      const v = 185 + Math.floor(Math.random() * 40);
      ctx.fillStyle = `rgb(${v}, ${v - 18}, ${v - 34})`;
      ctx.fillRect(0, i * ph, size, ph - 2);
      ctx.fillStyle = '#3a2d22';
      ctx.fillRect(0, (i + 1) * ph - 2, size, 2);

      bctx.fillStyle = '#c8c8c8';
      bctx.fillRect(0, i * ph, size, ph - 2);
      bctx.fillStyle = '#252525';
      bctx.fillRect(0, (i + 1) * ph - 2, size, 2);
    }
    addNoise(ctx, size, 20);
  }
  return { map: toTexture(c, repeatX, repeatY, true), bumpMap: toTexture(b, repeatX, repeatY, false) };
}

function createStone(repeatX = 2, repeatY = 2): TexturePair {
  const size = 128;
  const c = makeCanvas(size);
  const b = makeCanvas(size);
  if (c && b) {
    const ctx = c.getContext('2d')!;
    const bctx = b.getContext('2d')!;
    ctx.fillStyle = '#99968f';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#505050';
    bctx.fillRect(0, 0, size, size);

    for (let r = 0; r < 4; r++) {
      for (let col = 0; col < 2; col++) {
        const v = 205 + Math.floor(Math.random() * 35);
        ctx.fillStyle = `rgb(${v},${v - 3},${v - 8})`;
        ctx.fillRect(col * 64 + 2, r * 32 + 2, 60, 28);
        bctx.fillStyle = '#dcdcdc';
        bctx.fillRect(col * 64 + 2, r * 32 + 2, 60, 28);
      }
    }
    addNoise(ctx, size, 14);
  }
  return { map: toTexture(c, repeatX, repeatY, true), bumpMap: toTexture(b, repeatX, repeatY, false) };
}

function createCobblestone(repeatX = 6, repeatY = 6): TexturePair {
  const size = 128;
  const c = makeCanvas(size);
  const b = makeCanvas(size);
  if (c && b) {
    const ctx = c.getContext('2d')!;
    const bctx = b.getContext('2d')!;
    ctx.fillStyle = '#2d2a27';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#222222';
    bctx.fillRect(0, 0, size, size);

    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const v = 90 + Math.floor(Math.random() * 45);
        ctx.fillStyle = `rgb(${v},${v - 2},${v - 4})`;
        ctx.beginPath();
        ctx.roundRect(x * 16 + 2 + (y % 2) * 4, y * 16 + 2, 12, 12, 3);
        ctx.fill();

        bctx.fillStyle = '#d0d0d0';
        bctx.beginPath();
        bctx.roundRect(x * 16 + 2 + (y % 2) * 4, y * 16 + 2, 12, 12, 3);
        bctx.fill();
      }
    }
    addNoise(ctx, size, 14);
  }
  return { map: toTexture(c, repeatX, repeatY, true), bumpMap: toTexture(b, repeatX, repeatY, false) };
}

function createNoisySurface(baseHex: string, noiseAmt: number, repeatX: number, repeatY: number): TexturePair {
  const size = 128;
  const c = makeCanvas(size);
  const b = makeCanvas(size);
  if (c && b) {
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);
    addNoise(ctx, size, noiseAmt);

    const bctx = b.getContext('2d')!;
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);
    addNoise(bctx, size, noiseAmt * 1.4);
  }
  return { map: toTexture(c, repeatX, repeatY, true), bumpMap: toTexture(b, repeatX, repeatY, false) };
}

/**
 * Generates all procedural canvas textures (diffuse + bump) once at startup.
 */
export function createProceduralTextures(): ProceduralTextureSet {
  return {
    brick: createBrick(2, 3),
    wood: createPlanks(2, 2),
    plaster: createNoisySurface('#e0d8c8', 18, 2, 2),
    stone: createStone(2, 3),
    asphalt: createNoisySurface('#2e2e32', 24, 4, 16),
    cobblestone: createCobblestone(4, 12),
    sidewalk: createStone(2, 12),
    grass: createNoisySurface('#8ca06e', 28, 30, 30),
    dirt: createNoisySurface('#7c6145', 26, 4, 14)
  };
}
