export interface BinaryGrid {
  width: number;
  height: number;
  bits: Uint8Array; // 1 = dark module, 0 = light module
}

export interface FinderCenter {
  x: number;
  y: number;
  moduleSize: number;
}

export function toBinaryGrid(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): BinaryGrid {
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    gray[i] = Math.round(0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]);
  }

  // Integral image for fast local-window mean thresholding
  const stride = width + 1;
  const integral = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    const gOff = y * width;
    const iOff = (y + 1) * stride;
    const prevOff = y * stride;
    for (let x = 0; x < width; x++) {
      rowSum += gray[gOff + x];
      integral[iOff + x + 1] = integral[prevOff + x + 1] + rowSum;
    }
  }

  const radius = Math.max(8, Math.floor(Math.min(width, height) / 16));
  const bits = new Uint8Array(gray.length);

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        integral[(y1 + 1) * stride + (x1 + 1)] -
        integral[y0 * stride + (x1 + 1)] -
        integral[(y1 + 1) * stride + x0] +
        integral[y0 * stride + x0];
      const localMean = sum / area;
      bits[y * width + x] = gray[y * width + x] < localMean * 0.97 ? 1 : 0;
    }
  }

  return { width, height, bits };
}

function matchesFinderRatio(counts: number[]): boolean {
  const total = counts[0] + counts[1] + counts[2] + counts[3] + counts[4];
  if (total < 7) return false;
  const unit = total / 7;
  const tol = unit * 0.5;
  return (
    Math.abs(counts[0] - unit) < tol &&
    Math.abs(counts[1] - unit) < tol &&
    Math.abs(counts[2] - 3 * unit) < 3 * tol &&
    Math.abs(counts[3] - unit) < tol &&
    Math.abs(counts[4] - unit) < tol
  );
}

export function findHorizontalCandidates(grid: BinaryGrid): FinderCenter[] {
  const found: FinderCenter[] = [];

  for (let y = 0; y < grid.height; y++) {
    const counts = [0, 0, 0, 0, 0];
    let state = 0;
    const rowOffset = y * grid.width;

    for (let x = 0; x < grid.width; x++) {
      const dark = grid.bits[rowOffset + x] === 1;
      if (dark) {
        if (state === 1 || state === 3) state++;
        counts[state]++;
      } else {
        if (state === 0 || state === 2) {
          state++;
          counts[state]++;
        } else if (state === 4) {
          if (matchesFinderRatio(counts)) {
            const total = counts[0] + counts[1] + counts[2] + counts[3] + counts[4];
            const centerX = x - counts[4] - counts[3] - counts[2] / 2;
            found.push({ x: centerX, y, moduleSize: total / 7 });
          }
          counts[0] = counts[2];
          counts[1] = counts[3];
          counts[2] = counts[4];
          counts[3] = 1;
          counts[4] = 0;
          state = 3;
        } else {
          counts[state]++;
        }
      }
    }
  }

  return found;
}
export type EcLevel = 'L' | 'M' | 'Q' | 'H';

export interface ModuleMatrix {
  version: number;
  size: number;
  modules: Uint8Array; // 1 = dark, 0 = light (row-major, size * size)
}

export interface FormatInfo {
  ecLevel: EcLevel;
  mask: number; // 0..7
  hammingDistance: number;
}

// ISO/IEC 18004 Table C.1: 15-bit BCH(15,5) format strings already XORed with 0x5412 (101010000010010)
const FORMAT_TABLE: { bits: number; ecLevel: EcLevel; mask: number }[] = [
  { bits: 0x77c4, ecLevel: 'M', mask: 0 },
  { bits: 0x72f3, ecLevel: 'M', mask: 1 },
  { bits: 0x7daa, ecLevel: 'M', mask: 2 },
  { bits: 0x789d, ecLevel: 'M', mask: 3 },
  { bits: 0x662f, ecLevel: 'M', mask: 4 },
  { bits: 0x6318, ecLevel: 'M', mask: 5 },
  { bits: 0x6c41, ecLevel: 'M', mask: 6 },
  { bits: 0x6976, ecLevel: 'M', mask: 7 },
  { bits: 0x5412, ecLevel: 'L', mask: 0 },
  { bits: 0x5125, ecLevel: 'L', mask: 1 },
  { bits: 0x5e7c, ecLevel: 'L', mask: 2 },
  { bits: 0x5b4b, ecLevel: 'L', mask: 3 },
  { bits: 0x45f9, ecLevel: 'L', mask: 4 },
  { bits: 0x40ce, ecLevel: 'L', mask: 5 },
  { bits: 0x4f97, ecLevel: 'L', mask: 6 },
  { bits: 0x4aa0, ecLevel: 'L', mask: 7 },
  { bits: 0x355f, ecLevel: 'H', mask: 0 },
  { bits: 0x3068, ecLevel: 'H', mask: 1 },
  { bits: 0x3f31, ecLevel: 'H', mask: 2 },
  { bits: 0x3a06, ecLevel: 'H', mask: 3 },
  { bits: 0x24b4, ecLevel: 'H', mask: 4 },
  { bits: 0x2183, ecLevel: 'H', mask: 5 },
  { bits: 0x2eda, ecLevel: 'H', mask: 6 },
  { bits: 0x2bed, ecLevel: 'H', mask: 7 },
  { bits: 0x1689, ecLevel: 'Q', mask: 0 },
  { bits: 0x13be, ecLevel: 'Q', mask: 1 },
  { bits: 0x1ce7, ecLevel: 'Q', mask: 2 },
  { bits: 0x19d0, ecLevel: 'Q', mask: 3 },
  { bits: 0x0762, ecLevel: 'Q', mask: 4 },
  { bits: 0x0255, ecLevel: 'Q', mask: 5 },
  { bits: 0x0d0c, ecLevel: 'Q', mask: 6 },
  { bits: 0x083b, ecLevel: 'Q', mask: 7 },
];

// Stage 3: Affine sampling from the 3 finder centers (topLeft, topRight, bottomLeft).
// Finder centers sit at module coordinate (3.5, 3.5), (size - 3.5, 3.5), and (3.5, size - 3.5).
function refineBottomRightAlignment(
  grid: BinaryGrid,
  predX: number,
  predY: number,
  avgModule: number
): { x: number; y: number } {
  const radius = Math.max(4, Math.round(avgModule * 3.5));
  let bestX = predX;
  let bestY = predY;
  let bestScore = -Infinity;

  const isDark = (x: number, y: number) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= grid.width || iy < 0 || iy >= grid.height) return 0;
    return grid.bits[iy * grid.width + ix];
  };

  // 5x5 alignment pattern: dark center (0,0), light ring at ±1 mod, dark ring at ±2 mod
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const cx = predX + dx;
      const cy = predY + dy;
      let score = isDark(cx, cy) * 3;
      for (const oy of [-1, 0, 1]) {
        for (const ox of [-1, 0, 1]) {
          if (ox === 0 && oy === 0) continue;
          score += isDark(cx + ox * avgModule, cy + oy * avgModule) === 0 ? 1 : -1;
        }
      }
      for (const o of [-2, -1, 0, 1, 2]) {
        score += isDark(cx + o * avgModule, cy - 2 * avgModule) ? 0.5 : -0.5;
        score += isDark(cx + o * avgModule, cy + 2 * avgModule) ? 0.5 : -0.5;
        score += isDark(cx - 2 * avgModule, cy + o * avgModule) ? 0.5 : -0.5;
        score += isDark(cx + 2 * avgModule, cy + o * avgModule) ? 0.5 : -0.5;
      }
      if (score > bestScore) {
        bestScore = score;
        bestX = cx;
        bestY = cy;
      }
    }
  }

  return bestScore >= 6 ? { x: bestX, y: bestY } : { x: predX, y: predY };
}

export function sampleAlignedMatrix(
  grid: BinaryGrid,
  topLeft: FinderCenter,
  topRight: FinderCenter,
  bottomLeft: FinderCenter,
  forcedVersion?: number
): ModuleMatrix | null {
  const avgModule = (topLeft.moduleSize + topRight.moduleSize + bottomLeft.moduleSize) / 3;
  if (avgModule <= 0) return null;

  const spanX = Math.hypot(topRight.x - topLeft.x, topRight.y - topLeft.y);
  const spanY = Math.hypot(bottomLeft.x - topLeft.x, bottomLeft.y - topLeft.y);
  const rawDim = Math.round((spanX + spanY) / (2 * avgModule)) + 7;

  const version =
    forcedVersion ?? Math.max(1, Math.min(40, Math.round((rawDim - 17) / 4)));
  const size = 17 + 4 * version;
  const span = size - 7;

  // Affine estimate for bottom-right corner at module (size - 3.5, size - 3.5)
  const affineBR = {
    x: topRight.x + bottomLeft.x - topLeft.x,
    y: topRight.y + bottomLeft.y - topLeft.y,
  };

  let bottomRight = affineBR;
  if (version >= 2) {
    const alignCoord = size - 6.5;
    const t = (alignCoord - 3.5) / span;
    const predAlignX =
      topLeft.x + t * (topRight.x - topLeft.x) + t * (bottomLeft.x - topLeft.x);
    const predAlignY =
      topLeft.y + t * (topRight.y - topLeft.y) + t * (bottomLeft.y - topLeft.y);
    const found = refineBottomRightAlignment(grid, predAlignX, predAlignY, avgModule);
    const shiftX = (found.x - predAlignX) / t;
    const shiftY = (found.y - predAlignY) / t;
    bottomRight = { x: affineBR.x + shiftX, y: affineBR.y + shiftY };
  }

  const sampleBit = (px: number, py: number) => {
    if (px < 0 || px >= grid.width || py < 0 || py >= grid.height) return 0;
    return grid.bits[py * grid.width + px];
  };

  // Bilinear interpolation over module coordinates u, v in [0, 1] anchored at the 4 corners
  const modules = new Uint8Array(size * size);
  for (let row = 0; row < size; row++) {
    const v = (row + 0.5 - 3.5) / span;
    for (let col = 0; col < size; col++) {
      const u = (col + 0.5 - 3.5) / span;
      const topX = topLeft.x + u * (topRight.x - topLeft.x);
      const topY = topLeft.y + u * (topRight.y - topLeft.y);
      const botX = bottomLeft.x + u * (bottomRight.x - bottomLeft.x);
      const botY = bottomLeft.y + u * (bottomRight.y - bottomLeft.y);
      const px = Math.round(topX + v * (botX - topX));
      const py = Math.round(topY + v * (botY - topY));

      const votes =
        sampleBit(px, py) +
        sampleBit(px - 1, py) +
        sampleBit(px + 1, py) +
        sampleBit(px, py - 1) +
        sampleBit(px, py + 1);
      modules[row * size + col] = votes >= 3 ? 1 : 0;
    }
  }

  return { version, size, modules };
}

function popcount(n: number): number {
  let x = n;
  let bits = 0;
  while (x !== 0) {
    bits += x & 1;
    x >>>= 1;
  }
  return bits;
}

// Stage 4a: Read the 15-bit format strip around the top-left finder (tolerates up to 3 bit errors)
export function decodeFormatInfo(matrix: ModuleMatrix): FormatInfo | null {
  const { size, modules } = matrix;
  const at = (r: number, c: number) => modules[r * size + c] & 1;

  const coords: { r: number; c: number }[] = [
    { r: 8, c: 0 },
    { r: 8, c: 1 },
    { r: 8, c: 2 },
    { r: 8, c: 3 },
    { r: 8, c: 4 },
    { r: 8, c: 5 },
    { r: 8, c: 7 },
    { r: 8, c: 8 },
    { r: 7, c: 8 },
    { r: 5, c: 8 },
    { r: 4, c: 8 },
    { r: 3, c: 8 },
    { r: 2, c: 8 },
    { r: 1, c: 8 },
    { r: 0, c: 8 },
  ];

  let rawBits = 0;
  for (const pt of coords) {
    rawBits = (rawBits << 1) | at(pt.r, pt.c);
  }

  let best: FormatInfo | null = null;
  for (const entry of FORMAT_TABLE) {
    const dist = popcount(rawBits ^ entry.bits);
    if (dist <= 3 && (!best || dist < best.hammingDistance)) {
      best = { ecLevel: entry.ecLevel, mask: entry.mask, hammingDistance: dist };
    }
  }
  return best;
}

// Stage 4b: The 8 ISO/IEC 18004 data mask predicates (row = i, col = j)
export function isMasked(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return false;
  }
}

const ALIGNMENT_CENTERS = new Map<number, number[]>([
  [1, Array.of<number>()],
  [2, Array.of(6, 18)],
  [3, Array.of(6, 22)],
  [4, Array.of(6, 26)],
  [5, Array.of(6, 30)],
  [6, Array.of(6, 34)],
  [7, Array.of(6, 22, 38)],
  [8, Array.of(6, 24, 42)],
]);

function isAlignmentModule(size: number, row: number, col: number): boolean {
  const version = Math.round((size - 17) / 4);
  const centers = ALIGNMENT_CENTERS.get(version);
  if (!centers || centers.length === 0) return false;

  const last = centers.at(-1) ?? 6;
  for (const cy of centers) {
    for (const cx of centers) {
      if (cy === 6 && cx === 6) continue;
      if (cy === 6 && cx === last) continue;
      if (cy === last && cx === 6) continue;
      if (Math.abs(row - cy) <= 2 && Math.abs(col - cx) <= 2) {
        return true;
      }
    }
  }
  return false;
}

export function isFunctionModule(size: number, row: number, col: number): boolean {
  if (row <= 8 && col <= 8) return true;
  if (row <= 8 && col >= size - 8) return true;
  if (row >= size - 8 && col <= 8) return true;
  if (row === 6 || col === 6) return true;
  if (isAlignmentModule(size, row, col)) return true;
  if (size >= 45) {
    if (row <= 5 && col >= size - 11 && col <= size - 9) return true;
    if (col <= 5 && row >= size - 11 && row <= size - 9) return true;
  }
  return false;
}

export function unmaskMatrix(matrix: ModuleMatrix, mask: number): Uint8Array {
  const { size, modules } = matrix;
  const out = new Uint8Array(modules);
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (!isFunctionModule(size, row, col) && isMasked(mask, row, col)) {
        out[row * size + col] ^= 1;
      }
    }
  }
  return out;
}
export interface DecodedQrFrame {
  version: number;
  ecLevel: EcLevel;
  mask: number;
  rawCodewords: Uint8Array;
  ecValid: boolean;
  byteLength: number;
  payloadBytes: Uint8Array;
  text: string;
}

// Build GF(256) exp/log tables for QR primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

let gfVal = 1;
for (let i = 0; i < 255; i++) {
  GF_EXP.set(Uint8Array.of(gfVal), i);
  GF_LOG.set(Uint8Array.of(i), gfVal);
  gfVal <<= 1;
  if (gfVal & 0x100) {
    gfVal ^= 0x11d;
  }
}
for (let i = 255; i < 512; i++) {
  GF_EXP.set(Uint8Array.of(GF_EXP.at(i - 255) ?? 0), i);
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  const sum = (GF_LOG.at(a) ?? 0) + (GF_LOG.at(b) ?? 0);
  return GF_EXP.at(sum) ?? 0;
}

// Evaluate Reed-Solomon syndromes S_i = R(alpha^i) for i = 0 .. ecCodewords - 1.
// All syndromes equal 0 when the block has no transmission errors.
export function hasValidSyndromes(block: Uint8Array, ecCodewords: number): boolean {
  for (let i = 0; i < ecCodewords; i++) {
    const root = GF_EXP.at(i) ?? 1;
    let acc = 0;
    for (let j = 0; j < block.length; j++) {
      acc = gfMul(acc, root) ^ (block.at(j) ?? 0);
    }
    if (acc !== 0) return false;
  }
  return true;
}
function gfInv(a: number): number {
  if (a === 0) return 0;
  return GF_EXP[255 - GF_LOG[a]];
}

function polyMul(a: number[], b: number[]): number[] {
  const out = new Array<number>(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) {
    if (a[i] === 0) continue;
    for (let j = 0; j < b.length; j++) {
      out[i + j] ^= gfMul(a[i], b[j]);
    }
  }
  return out;
}

// Evaluate polynomial with highest-degree term at index 0
function polyEval(poly: number[], x: number): number {
  let acc = 0;
  for (let i = 0; i < poly.length; i++) {
    acc = gfMul(acc, x) ^ poly[i];
  }
  return acc;
}

// Repairs up to floor(ecCodewords / 2) byte errors in-place over GF(256).
// Returns true if the block is clean or repaired, false if errors exceed capacity.
export function correctReedSolomonBlock(block: Uint8Array, ecCodewords: number): boolean {
  const syndromes = new Array<number>(ecCodewords).fill(0);
  let hasError = false;

  for (let i = 0; i < ecCodewords; i++) {
    const root = GF_EXP[i];
    let acc = 0;
    for (let j = 0; j < block.length; j++) {
      acc = gfMul(acc, root) ^ block[j];
    }
    syndromes[i] = acc;
    if (acc !== 0) hasError = true;
  }

  if (!hasError) return true;

  // Berlekamp-Massey: error locator Lambda(x) stored constant-term-first (Lambda[0] = 1)
  let errLoc = [1];
  let oldLoc = [1];
  let errCount = 0;
  let shift = 1;

  for (let n = 0; n < ecCodewords; n++) {
    let delta = syndromes[n];
    for (let i = 1; i <= errCount; i++) {
      delta ^= gfMul(errLoc[i] ?? 0, syndromes[n - i]);
    }

    if (delta === 0) {
      shift++;
    } else {
      const prevLoc = errLoc.slice();
      const shifted = new Array<number>(shift).fill(0).concat(oldLoc);
      const nextLen = Math.max(errLoc.length, shifted.length);
      const nextLoc = new Array<number>(nextLen).fill(0);
      for (let i = 0; i < errLoc.length; i++) nextLoc[i] ^= errLoc[i];
      for (let i = 0; i < shifted.length; i++) nextLoc[i] ^= gfMul(delta, shifted[i]);
      errLoc = nextLoc;

      if (2 * errCount <= n) {
        errCount = n + 1 - errCount;
        const invDelta = gfInv(delta);
        oldLoc = prevLoc.map((c) => gfMul(c, invDelta));
        shift = 1;
      } else {
        shift++;
      }
    }
  }

  if (errCount === 0 || errCount > Math.floor(ecCodewords / 2)) {
    return false;
  }

  // Chien search: find byte indices in block whose locator root alpha^(-pos) zeroes Lambda(x)
  const errPositions: number[] = [];
  const errLocHighFirst = errLoc.slice().reverse();

  for (let pos = 0; pos < block.length; pos++) {
    const power = block.length - 1 - pos;
    const xInv = GF_EXP[(255 - (power % 255)) % 255];
    if (polyEval(errLocHighFirst, xInv) === 0) {
      errPositions.push(pos);
    }
  }

  if (errPositions.length !== errCount) {
    return false;
  }

  // Error evaluator Omega(x) = S(x) * Lambda(x) mod x^ecCodewords (constant-term-first)
  const omega = polyMul(syndromes, errLoc).slice(0, ecCodewords);
  const omegaHighFirst = omega.slice().reverse();

  // Formal derivative Lambda'(x) over GF(256) (even powers vanish in characteristic 2)
  const derivAsc = new Array<number>(Math.max(1, errLoc.length - 1)).fill(0);
  for (let i = 1; i < errLoc.length; i += 2) {
    derivAsc[i - 1] = errLoc[i];
  }
  const derivHighFirst = derivAsc.slice().reverse();

  // Forney magnitude formula for generator roots alpha^0 .. alpha^(ecCodewords - 1)
  const candidate = new Uint8Array(block);
  for (const pos of errPositions) {
    const power = block.length - 1 - pos;
    const x = GF_EXP[power % 255];
    const xInv = GF_EXP[(255 - (power % 255)) % 255];
    const num = gfMul(x, polyEval(omegaHighFirst, xInv));
    const den = polyEval(derivHighFirst, xInv);
    if (den === 0) return false;
    candidate[pos] ^= gfMul(num, gfInv(den));
  }

  if (!hasValidSyndromes(candidate, ecCodewords)) {
    return false;
  }

  block.set(candidate);
  return true;
}

// Stage 5a: Read 8-bit codewords in ISO/IEC 18004 2-column zigzag order from bottom-right to left,
// skipping vertical timing column 6 and function modules.
export function readZigzagCodewords(size: number, unmasked: Uint8Array): Uint8Array {
  const bytes: number[] = [];
  let currentByte = 0;
  let bitCount = 0;
  let upward = true;

  for (let rightCol = size - 1; rightCol > 0; rightCol -= 2) {
    if (rightCol === 6) rightCol -= 1;

    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (let offset = 0; offset < 2; offset++) {
        const col = rightCol - offset;
        if (col < 0 || isFunctionModule(size, row, col)) continue;

        const bit = (unmasked.at(row * size + col) ?? 0) & 1;
        currentByte = (currentByte << 1) | bit;
        bitCount++;

        if (bitCount === 8) {
          bytes.push(currentByte);
          currentByte = 0;
          bitCount = 0;
        }
      }
    }

    upward = !upward;
  }

  return Uint8Array.from(bytes);
}

class BitReader {
  private bitPos = 0;
  private readonly data: Uint8Array;

  constructor(data: Uint8Array) {
    this.data = data;
  }

  remaining(): number {
    return this.data.length * 8 - this.bitPos;
  }

  readBits(count: number): number | null {
    if (count < 0 || count > 24 || count > this.remaining()) return null;
    let out = 0;
    for (let i = 0; i < count; i++) {
      const byteIdx = this.bitPos >>> 3;
      const shift = 7 - (this.bitPos & 7);
      const bit = ((this.data.at(byteIdx) ?? 0) >>> shift) & 1;
      out = (out << 1) | bit;
      this.bitPos++;
    }
    return out;
  }
}

// Stage 5b: Parse Byte mode (0100) bitstream with strict bounds checks against Version 40-L max (2953 bytes).
const ALPHANUMERIC_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

export function decodeByteMode(
  dataCodewords: Uint8Array,
  version: number
): { bytes: Uint8Array; text: string } | null {
  const reader = new BitReader(dataCodewords);
  let mode = reader.readBits(4);

  if (mode === 0b0111) {
    if (reader.readBits(8) === null) return null;
    mode = reader.readBits(4);
  }

  if (mode === 0b0100) {
    const countBits = version <= 9 ? 8 : 16;
    const declaredLength = reader.readBits(countBits);
    if (declaredLength === null || declaredLength <= 0 || declaredLength > 2953) {
      return null;
    }
    if (declaredLength * 8 > reader.remaining()) return null;

    const out = new Uint8Array(declaredLength);
    for (let i = 0; i < declaredLength; i++) {
      const val = reader.readBits(8);
      if (val === null) return null;
      out[i] = val;
    }
    return {
      bytes: out,
      text: new TextDecoder('utf-8', { fatal: false }).decode(out),
    };
  }

  if (mode === 0b0001) {
    const countBits = version <= 9 ? 10 : 12;
    let remainingDigits = reader.readBits(countBits);
    if (remainingDigits === null || remainingDigits <= 0) return null;

    let digits = '';
    while (remainingDigits >= 3) {
      const triple = reader.readBits(10);
      if (triple === null || triple > 999) return null;
      digits += String(triple).padStart(3, '0');
      remainingDigits -= 3;
    }
    if (remainingDigits === 2) {
      const pair = reader.readBits(7);
      if (pair === null || pair > 99) return null;
      digits += String(pair).padStart(2, '0');
    } else if (remainingDigits === 1) {
      const single = reader.readBits(4);
      if (single === null || single > 9) return null;
      digits += String(single);
    }
    return { bytes: new TextEncoder().encode(digits), text: digits };
  }

  if (mode === 0b0010) {
    const countBits = version <= 9 ? 9 : 11;
    let remainingChars = reader.readBits(countBits);
    if (remainingChars === null || remainingChars <= 0) return null;

    let text = '';
    while (remainingChars >= 2) {
      const pair = reader.readBits(11);
      if (pair === null || pair >= 45 * 45) return null;
      text += ALPHANUMERIC_CHARS[Math.floor(pair / 45)] + ALPHANUMERIC_CHARS[pair % 45];
      remainingChars -= 2;
    }
    if (remainingChars === 1) {
      const single = reader.readBits(6);
      if (single === null || single >= 45) return null;
      text += ALPHANUMERIC_CHARS[single];
    }
    return { bytes: new TextEncoder().encode(text), text };
  }

  return null;
}

interface BlockLayout {
  ecPerBlock: number;
  g1Blocks: number;
  g1Data: number;
  g2Blocks: number;
  g2Data: number;
}

// ISO/IEC 18004 Table 9 exact block specs for Versions 1..6 (all EC levels)
const VERSION_LAYOUT = new Map<string, BlockLayout>([
  ['1-L', { ecPerBlock: 7, g1Blocks: 1, g1Data: 19, g2Blocks: 0, g2Data: 0 }],
  ['1-M', { ecPerBlock: 10, g1Blocks: 1, g1Data: 16, g2Blocks: 0, g2Data: 0 }],
  ['1-Q', { ecPerBlock: 13, g1Blocks: 1, g1Data: 13, g2Blocks: 0, g2Data: 0 }],
  ['1-H', { ecPerBlock: 17, g1Blocks: 1, g1Data: 9, g2Blocks: 0, g2Data: 0 }],
  ['2-L', { ecPerBlock: 10, g1Blocks: 1, g1Data: 34, g2Blocks: 0, g2Data: 0 }],
  ['2-M', { ecPerBlock: 16, g1Blocks: 1, g1Data: 28, g2Blocks: 0, g2Data: 0 }],
  ['2-Q', { ecPerBlock: 22, g1Blocks: 1, g1Data: 22, g2Blocks: 0, g2Data: 0 }],
  ['2-H', { ecPerBlock: 28, g1Blocks: 1, g1Data: 16, g2Blocks: 0, g2Data: 0 }],
  ['3-L', { ecPerBlock: 15, g1Blocks: 1, g1Data: 55, g2Blocks: 0, g2Data: 0 }],
  ['3-M', { ecPerBlock: 26, g1Blocks: 1, g1Data: 44, g2Blocks: 0, g2Data: 0 }],
  ['3-Q', { ecPerBlock: 18, g1Blocks: 2, g1Data: 17, g2Blocks: 0, g2Data: 0 }],
  ['3-H', { ecPerBlock: 22, g1Blocks: 2, g1Data: 13, g2Blocks: 0, g2Data: 0 }],
  ['4-L', { ecPerBlock: 20, g1Blocks: 1, g1Data: 80, g2Blocks: 0, g2Data: 0 }],
  ['4-M', { ecPerBlock: 18, g1Blocks: 2, g1Data: 32, g2Blocks: 0, g2Data: 0 }],
  ['4-Q', { ecPerBlock: 26, g1Blocks: 2, g1Data: 24, g2Blocks: 0, g2Data: 0 }],
  ['4-H', { ecPerBlock: 16, g1Blocks: 4, g1Data: 9, g2Blocks: 0, g2Data: 0 }],
  ['5-L', { ecPerBlock: 26, g1Blocks: 1, g1Data: 108, g2Blocks: 0, g2Data: 0 }],
  ['5-M', { ecPerBlock: 24, g1Blocks: 2, g1Data: 43, g2Blocks: 0, g2Data: 0 }],
  ['5-Q', { ecPerBlock: 18, g1Blocks: 2, g1Data: 15, g2Blocks: 2, g2Data: 16 }],
  ['5-H', { ecPerBlock: 22, g1Blocks: 2, g1Data: 11, g2Blocks: 2, g2Data: 12 }],
  ['6-L', { ecPerBlock: 18, g1Blocks: 2, g1Data: 68, g2Blocks: 0, g2Data: 0 }],
  ['6-M', { ecPerBlock: 16, g1Blocks: 4, g1Data: 27, g2Blocks: 0, g2Data: 0 }],
  ['6-Q', { ecPerBlock: 24, g1Blocks: 4, g1Data: 19, g2Blocks: 0, g2Data: 0 }],
  ['6-H', { ecPerBlock: 28, g1Blocks: 4, g1Data: 15, g2Blocks: 0, g2Data: 0 }],
  ['7-L', { ecPerBlock: 20, g1Blocks: 2, g1Data: 78, g2Blocks: 0, g2Data: 0 }],
  ['7-M', { ecPerBlock: 18, g1Blocks: 4, g1Data: 31, g2Blocks: 0, g2Data: 0 }],
  ['7-Q', { ecPerBlock: 18, g1Blocks: 2, g1Data: 14, g2Blocks: 4, g2Data: 15 }],
  ['7-H', { ecPerBlock: 26, g1Blocks: 4, g1Data: 13, g2Blocks: 1, g2Data: 14 }],
  ['8-L', { ecPerBlock: 24, g1Blocks: 2, g1Data: 97, g2Blocks: 0, g2Data: 0 }],
  ['8-M', { ecPerBlock: 22, g1Blocks: 2, g1Data: 38, g2Blocks: 2, g2Data: 39 }],
  ['8-Q', { ecPerBlock: 22, g1Blocks: 4, g1Data: 18, g2Blocks: 2, g2Data: 19 }],
  ['8-H', { ecPerBlock: 26, g1Blocks: 4, g1Data: 14, g2Blocks: 2, g2Data: 15 }],
]);

export let lastQrDiag = '';


function tryDecodeWithFormat(
  matrix: ModuleMatrix,
  ecLevel: EcLevel,
  mask: number
): DecodedQrFrame | null {
  const layout = VERSION_LAYOUT.get(`${matrix.version}-${ecLevel}`);
  if (!layout) return null;

  const totalBlocks = layout.g1Blocks + layout.g2Blocks;
  const totalData = layout.g1Blocks * layout.g1Data + layout.g2Blocks * layout.g2Data;
  const totalCodewords = totalData + totalBlocks * layout.ecPerBlock;

  const unmasked = unmaskMatrix(matrix, mask);
  const rawCodewords = readZigzagCodewords(matrix.size, unmasked);
  if (rawCodewords.length < totalCodewords) return null;

  const blocks = Array.from({ length: totalBlocks }, (_, b) => {
    const dataLen = b < layout.g1Blocks ? layout.g1Data : layout.g2Data;
    return { dataLen, buf: new Uint8Array(dataLen + layout.ecPerBlock) };
  });

  let cursor = 0;
  for (let i = 0; i < layout.g1Data; i++) {
    for (let b = 0; b < totalBlocks; b++) {
      blocks[b].buf[i] = rawCodewords[cursor++];
    }
  }
  if (layout.g2Blocks > 0) {
    for (let b = layout.g1Blocks; b < totalBlocks; b++) {
      blocks[b].buf[layout.g1Data] = rawCodewords[cursor++];
    }
  }
  for (let i = 0; i < layout.ecPerBlock; i++) {
    for (let b = 0; b < totalBlocks; b++) {
      blocks[b].buf[blocks[b].dataLen + i] = rawCodewords[cursor++];
    }
  }

  const dataStream = new Uint8Array(totalData);
  let outPos = 0;
  let ecValid = true;

  for (const blk of blocks) {
    if (!correctReedSolomonBlock(blk.buf, layout.ecPerBlock)) {
      ecValid = false;
    }
    dataStream.set(blk.buf.subarray(0, blk.dataLen), outPos);
    outPos += blk.dataLen;
  }

  if (!ecValid) return null;

  const decoded = decodeByteMode(dataStream, matrix.version);
  if (!decoded) return null;

  return {
    version: matrix.version,
    ecLevel,
    mask,
    rawCodewords,
    ecValid,
    byteLength: decoded.bytes.length,
    payloadBytes: decoded.bytes,
    text: decoded.text,
  };
}

export function decodeVersion1Matrix(matrix: ModuleMatrix): DecodedQrFrame | null {
  const fmt = decodeFormatInfo(matrix);
  if (fmt) {
    const direct = tryDecodeWithFormat(matrix, fmt.ecLevel, fmt.mask);
    if (direct) return direct;
  }

  for (const entry of FORMAT_TABLE) {
    if (fmt && entry.ecLevel === fmt.ecLevel && entry.mask === fmt.mask) continue;
    const hit = tryDecodeWithFormat(matrix, entry.ecLevel, entry.mask);
    if (hit) return hit;
  }

  lastQrDiag = `V${matrix.version}: no valid (ecLevel, mask) passed RS`;
  return null;
}

export async function startLocalCamera(video: HTMLVideoElement): Promise<MediaStream> {

  const stream = await navigator.mediaDevices.getUserMedia({
    video: true,
    audio: false,
  });
  video.srcObject = stream;
  await video.play();
  return stream;
}

export function stopLocalCamera(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

function hasVerticalFinderCore(grid: BinaryGrid, cx: number, cy: number, mod: number): boolean {
  const x = Math.round(cx);
  const y = Math.round(cy);
  if (x < 0 || x >= grid.width || y < 0 || y >= grid.height) return false;
  if (grid.bits[y * grid.width + x] !== 1) return false;

  const span = Math.max(2, Math.round(mod * 2));
  const top = Math.max(0, y - span);
  const bot = Math.min(grid.height - 1, y + span);
  return grid.bits[top * grid.width + x] === 0 && grid.bits[bot * grid.width + x] === 0;
}

function clusterFinders(grid: BinaryGrid, candidates: FinderCenter[]): FinderCenter[] {
  const groups: { sumX: number; sumY: number; sumSize: number; count: number }[] = [];

  for (const c of candidates) {
    const match = groups.find(
      (g) => Math.hypot(g.sumX / g.count - c.x, g.sumY / g.count - c.y) < c.moduleSize * 2.5
    );
    if (match) {
      match.sumX += c.x;
      match.sumY += c.y;
      match.sumSize += c.moduleSize;
      match.count += 1;
    } else {
      groups.push({ sumX: c.x, sumY: c.y, sumSize: c.moduleSize, count: 1 });
    }
  }

  return groups
    .filter((g) => g.count >= 3)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)
    .map((g) => ({
      x: g.sumX / g.count,
      y: g.sumY / g.count,
      moduleSize: g.sumSize / g.count,
    }));

}

function orderThreeFinders(
  pts: FinderCenter[]
): { topLeft: FinderCenter; topRight: FinderCenter; bottomLeft: FinderCenter } | null {
  if (pts.length !== 3) return null;
  const [a, b, c] = pts;
  const dAB = Math.hypot(a.x - b.x, a.y - b.y);
  const dBC = Math.hypot(b.x - c.x, b.y - c.y);
  const dCA = Math.hypot(c.x - a.x, c.y - a.y);

  let topLeft = a;
  let other1 = b;
  let other2 = c;
  if (dCA >= dAB && dCA >= dBC) {
    topLeft = b;
    other1 = a;
    other2 = c;
  } else if (dAB >= dBC && dAB >= dCA) {
    topLeft = c;
    other1 = a;
    other2 = b;
  }

  const cross =
    (other1.x - topLeft.x) * (other2.y - topLeft.y) -
    (other1.y - topLeft.y) * (other2.x - topLeft.x);

  return cross > 0
    ? { topLeft, topRight: other1, bottomLeft: other2 }
    : { topLeft, topRight: other2, bottomLeft: other1 };
}


export function scanVideoFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement
): DecodedQrFrame | null {
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    lastQrDiag = `video not ready (${video.videoWidth}x${video.videoHeight})`;
    return null;
  }

  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    lastQrDiag = '2d canvas context unavailable';
    return null;
  }

  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const grid = toBinaryGrid(imageData.data, canvas.width, canvas.height);
  const candidates = findHorizontalCandidates(grid);
  const centers = clusterFinders(grid, candidates);
  const ordered = orderThreeFinders(centers);
  if (!ordered) {
    lastQrDiag = `finders: ${centers.length}/3 (row hits: ${candidates.length}, ${canvas.width}x${canvas.height})`;
    return null;
  }

  const matrix = sampleAlignedMatrix(
    grid,
    ordered.topLeft,
    ordered.topRight,
    ordered.bottomLeft
  );
  if (!matrix) {
    lastQrDiag = 'matrix sampling failed';
    return null;
  }

    const candidatesToTry = [
    matrix.version,
    ...Array.of(1, 2, 3, 4, 5, 6, 7, 8).filter((v) => v !== matrix.version),
  ];

  let decoded: DecodedQrFrame | null = null;
  for (const v of candidatesToTry) {
    const testMatrix =
      v === matrix.version
        ? matrix
        : sampleAlignedMatrix(
            grid,
            ordered.topLeft,
            ordered.topRight,
            ordered.bottomLeft,
            v
          );
    if (!testMatrix) continue;
    decoded = decodeVersion1Matrix(testMatrix);
    if (decoded) break;
  }

  if (!decoded) return null;

  lastQrDiag = `ok V${decoded.version}-${decoded.ecLevel} mask ${decoded.mask}`;
  return decoded;
}