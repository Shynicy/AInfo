/**
 * Pure ISO/IEC 18004 QR Code SVG generator (Byte mode, Error Correction Level M, Versions 1-10).
 * Zero external dependencies — works 100% offline.
 */

// [version, size, totalDataCodewords, ecPerBlock, [[groupCount, dataPerBlock], ...], alignmentCoords]
const VERSION_SPECS = [
  null,
  { v: 1,  size: 21, dataBytes: 16,  ecBytes: 10, groups: [[1, 16]],          align: [] },
  { v: 2,  size: 25, dataBytes: 28,  ecBytes: 16, groups: [[1, 28]],          align: [6, 18] },
  { v: 3,  size: 29, dataBytes: 44,  ecBytes: 26, groups: [[1, 44]],          align: [6, 22] },
  { v: 4,  size: 33, dataBytes: 64,  ecBytes: 18, groups: [[2, 32]],          align: [6, 26] },
  { v: 5,  size: 37, dataBytes: 86,  ecBytes: 24, groups: [[2, 43]],          align: [6, 30] },
  { v: 6,  size: 41, dataBytes: 108, ecBytes: 16, groups: [[4, 27]],          align: [6, 34] },
  { v: 7,  size: 45, dataBytes: 124, ecBytes: 18, groups: [[4, 31]],          align: [6, 22, 38] },
  { v: 8,  size: 49, dataBytes: 154, ecBytes: 22, groups: [[2, 38], [2, 39]], align: [6, 24, 42] },
  { v: 9,  size: 53, dataBytes: 182, ecBytes: 22, groups: [[3, 36], [2, 37]], align: [6, 26, 46] },
  { v: 10, size: 57, dataBytes: 216, ecBytes: 26, groups: [[4, 43], [1, 44]], align: [6, 28, 50] },
];

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j += 1) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function computeFormatBits(mask) {
  // EC Level M = 00 (2 bits), mask = 3 bits
  const data = (0b00 << 3) | (mask & 0b111);
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version) {
  let rem = version << 12;
  for (let i = 17; i >= 12; i -= 1) {
    if ((rem >> i) & 1) {
      rem ^= 0x1f25 << (i - 12);
    }
  }
  return (version << 12) | rem;
}

function buildCodewords(bytes, spec) {
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >> i) & 1);
    }
  };

  // Byte mode indicator (0100) + char count (8 bits for V1-9, 16 bits for V10+)
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.v <= 9 ? 8 : 16);
  for (const b of bytes) {
    pushBits(b, 8);
  }

  const maxBits = spec.dataBytes * 8;
  // Terminator (up to 4 zero bits)
  const termLen = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < termLen; i += 1) bits.push(0);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(spec.dataBytes);
  for (let i = 0; i < bits.length / 8; i += 1) {
    let byte = 0;
    for (let b = 0; b < 8; b += 1) {
      byte = (byte << 1) | bits[i * 8 + b];
    }
    data[i] = byte;
  }

  // Pad codewords 0xEC, 0x11 alternating
  let idx = bits.length / 8;
  let padToggle = 0;
  while (idx < spec.dataBytes) {
    data[idx++] = padToggle === 0 ? 0xec : 0x11;
    padToggle ^= 1;
  }

  // Split into RS blocks and interleave
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  let maxDataLen = 0;
  for (const [count, len] of spec.groups) {
    for (let i = 0; i < count; i += 1) {
      const blk = data.slice(offset, offset + len);
      offset += len;
      dataBlocks.push(blk);
      ecBlocks.push(rsEncode(blk, spec.ecBytes));
      if (len > maxDataLen) maxDataLen = len;
    }
  }

  const finalBytes = [];
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const blk of dataBlocks) {
      if (i < blk.length) finalBytes.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.ecBytes; i += 1) {
    for (const ec of ecBlocks) {
      finalBytes.push(ec[i]);
    }
  }
  return finalBytes;
}

function createBaseMatrix(spec) {
  const n = spec.size;
  const grid = Array.from({ length: n }, () => new Uint8Array(n));
  const isFunc = Array.from({ length: n }, () => new Uint8Array(n));

  const setFunc = (r, c, val) => {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    grid[r][c] = val ? 1 : 0;
    isFunc[r][c] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (tr, tc) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = tr + dr;
        const c = tc + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(r, c, inOuter && (onBorder || inCore));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i += 1) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const coords = spec.align;
  for (const r of coords) {
    for (const c of coords) {
      if ((r === 6 && c === 6) || (r === 6 && c === n - 7) || (r === n - 7 && c === 6)) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFunc(r + dr, c + dc, dark);
        }
      }
    }
  }

  // Reserve format info areas & dark module
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setFunc(8, i, 0);
      setFunc(i, 8, 0);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFunc(8, n - 1 - i, 0);
  }
  for (let i = 0; i < 7; i += 1) {
    setFunc(n - 1 - i, 8, 0);
  }
  setFunc(4 * spec.v + 9, 8, 1); // Dark module

  // Version info (V7+)
  if (spec.v >= 7) {
    const vBits = computeVersionBits(spec.v);
    for (let i = 0; i < 18; i += 1) {
      const bit = (vBits >> i) & 1;
      const a = Math.floor(i / 3);
      const b = n - 11 + (i % 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  return { grid, isFunc };
}

function writeFormatInfo(grid, mask) {
  const n = grid.length;
  const bits = computeFormatBits(mask);
  // Copy 1: around top-left finder
  const topLeftRow = [8, 8, 8, 8, 8, 8, 8, 8, 7, 5, 4, 3, 2, 1, 0];
  const topLeftCol = [0, 1, 2, 3, 4, 5, 7, 8, 8, 8, 8, 8, 8, 8, 8];
  for (let i = 0; i < 15; i += 1) {
    const bit = (bits >> (14 - i)) & 1;
    grid[topLeftRow[i]][topLeftCol[i]] = bit;
  }
  // Copy 2: bottom-left (bits 14..8) + top-right (bits 7..0)
  for (let i = 0; i < 7; i += 1) {
    grid[n - 1 - i][8] = (bits >> (14 - i)) & 1;
  }
  for (let i = 7; i < 15; i += 1) {
    grid[8][n - 15 + i] = (bits >> (14 - i)) & 1;
  }
}

function placeDataBits(grid, isFunc, codewords) {
  const n = grid.length;
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let col = n - 1; col >= 1; col -= 2) {
    if (col === 6) col -= 1; // Skip vertical timing column
    for (let step = 0; step < n; step += 1) {
      const row = upward ? n - 1 - step : step;
      for (let dc = 0; dc < 2; dc += 1) {
        const c = col - dc;
        if (isFunc[row][c]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          bit = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
          bitIdx += 1;
        }
        grid[row][c] = bit;
      }
    }
    upward = !upward;
  }
}

function maskCondition(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function penaltyScore(grid) {
  const n = grid.length;
  let score = 0;

  // Rule 1: Runs of 5+ same color in rows & cols
  for (let r = 0; r < n; r += 1) {
    let runColor = grid[r][0];
    let runLen = 1;
    for (let c = 1; c < n; c += 1) {
      if (grid[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = grid[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }
  for (let c = 0; c < n; c += 1) {
    let runColor = grid[0][c];
    let runLen = 1;
    for (let r = 1; r < n; r += 1) {
      if (grid[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = grid[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const v = grid[r][c];
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) {
        score += 3;
      }
    }
  }

  // Rule 3: Finder-like 1:1:3:1:1 patterns
  const matchPattern = (arr, i) => {
    const p1 = arr[i] === 1 && arr[i + 1] === 0 && arr[i + 2] === 1 && arr[i + 3] === 1 && arr[i + 4] === 1 && arr[i + 5] === 0 && arr[i + 6] === 1 && arr[i + 7] === 0 && arr[i + 8] === 0 && arr[i + 9] === 0 && arr[i + 10] === 0;
    const p2 = arr[i] === 0 && arr[i + 1] === 0 && arr[i + 2] === 0 && arr[i + 3] === 0 && arr[i + 4] === 1 && arr[i + 5] === 0 && arr[i + 6] === 1 && arr[i + 7] === 1 && arr[i + 8] === 1 && arr[i + 9] === 0 && arr[i + 10] === 1;
    return p1 || p2;
  };
  const colBuf = new Uint8Array(n);
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c <= n - 11; c += 1) {
      if (matchPattern(grid[r], c)) score += 40;
    }
  }
  for (let c = 0; c < n; c += 1) {
    for (let r = 0; r < n; r += 1) colBuf[r] = grid[r][c];
    for (let r = 0; r <= n - 11; r += 1) {
      if (matchPattern(colBuf, r)) score += 40;
    }
  }

  // Rule 4: Balance of dark modules
  let dark = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) dark += grid[r][c];
  }
  const pct = (dark * 100) / (n * n);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;

  return score;
}

export function generateQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  let spec = null;
  for (let v = 1; v < VERSION_SPECS.length; v += 1) {
    const s = VERSION_SPECS[v];
    const headerBits = 4 + (s.v <= 9 ? 8 : 16);
    if (headerBits + bytes.length * 8 <= s.dataBytes * 8) {
      spec = s;
      break;
    }
  }
  if (!spec) {
    throw new Error('Testo troppo lungo per il generatore QR locale.');
  }

  const codewords = buildCodewords(bytes, spec);
  const { grid: baseGrid, isFunc } = createBaseMatrix(spec);
  placeDataBits(baseGrid, isFunc, codewords);

  let bestMask = 0;
  let bestScore = Infinity;
  let bestGrid = null;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = baseGrid.map((row) => new Uint8Array(row));
    for (let r = 0; r < spec.size; r += 1) {
      for (let c = 0; c < spec.size; c += 1) {
        if (!isFunc[r][c] && maskCondition(mask, r, c)) {
          candidate[r][c] ^= 1;
        }
      }
    }
    writeFormatInfo(candidate, mask);
    const sc = penaltyScore(candidate);
    if (sc < bestScore) {
      bestScore = sc;
      bestMask = mask;
      bestGrid = candidate;
    }
  }

  return { matrix: bestGrid, size: spec.size, version: spec.v, mask: bestMask };
}

export function renderQrSvg(text, { margin = 4, darkColor = '#0B0F17', lightColor = '#FFFFFF' } = {}) {
  const { matrix, size } = generateQrMatrix(text);
  const full = size + margin * 2;
  const parts = [];
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (matrix[r][c]) {
        parts.push(`M${c + margin},${r + margin}h1v1h-1z`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" shape-rendering="crispEdges" role="img" aria-label="QR code per aprire AInfo">${
    lightColor ? `<rect width="${full}" height="${full}" fill="${lightColor}"/>` : ''
  }<path d="${parts.join('')}" fill="${darkColor}"/></svg>`;
}
