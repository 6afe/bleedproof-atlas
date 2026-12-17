'use strict';
/**
 * bleedproof-atlas — verify an existing texture atlas / sprite sheet for
 * bleeding, padding, power-of-two and mip safety. Packers *generate*
 * atlases; this checks the artifact you actually ship, in CI.
 * It reads atlas metadata (JSON), not image pixels.
 */

const PROFILES = {
  // maxSize: largest texture side; pot: 'required' | 'warn' | 'ignore'
  webgl1:  { maxSize: 4096, pot: 'required', note: 'WebGL1 cannot mipmap or repeat NPOT textures' },
  mobile:  { maxSize: 2048, pot: 'warn',     note: '2048 is the safe floor for older mobile GPUs' },
  desktop: { maxSize: 8192, pot: 'ignore',   note: 'Modern desktop/console APIs accept NPOT' },
  webgl2:  { maxSize: 8192, pot: 'ignore',   note: 'WebGL2 mipmaps NPOT textures' },
};

function isPowerOfTwo(n) { return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0; }
function nextPowerOfTwo(n) { let p = 1; while (p < n) p *= 2; return p; }
/** Padding (px between frames) needed to survive `mipLevels` mip levels. */
function paddingForMipLevels(mipLevels) {
  if (!mipLevels || mipLevels < 1) return 2; // bilinear filtering alone
  return Math.max(2, 2 ** mipLevels);
}

function num(v) { const n = Number(v); return Number.isFinite(n) ? n : NaN; }

function normalizeFrame(name, raw) {
  const r = raw.frame || raw.rect || raw;
  const frame = {
    name: String(raw.filename ?? raw.name ?? name ?? '(unnamed)'),
    x: num(r.x), y: num(r.y),
    w: num(r.w ?? r.width), h: num(r.h ?? r.height),
    rotated: !!(raw.rotated ?? r.rotated),
    trimmed: !!(raw.trimmed ?? r.trimmed),
    sourceSize: raw.sourceSize ? { w: num(raw.sourceSize.w ?? raw.sourceSize.width), h: num(raw.sourceSize.h ?? raw.sourceSize.height) } : null,
    spriteSourceSize: raw.spriteSourceSize ? {
      x: num(raw.spriteSourceSize.x), y: num(raw.spriteSourceSize.y),
      w: num(raw.spriteSourceSize.w ?? raw.spriteSourceSize.width),
      h: num(raw.spriteSourceSize.h ?? raw.spriteSourceSize.height),
    } : null,
  };
  return frame;
}

/**
 * Accept TexturePacker / Phaser / PixiJS / Aseprite JSON (hash or array
 * frames), or a generic {width,height,sprites:[{name,x,y,width,height}]}.
 */
function parseAtlas(data) {
  if (!data || typeof data !== 'object') throw new TypeError('atlas data must be an object');
  const meta = data.meta || {};
  const size = meta.size || data.size || {};
  let width = num(size.w ?? size.width ?? data.width ?? meta.width);
  let height = num(size.h ?? size.height ?? data.height ?? meta.height);
  let frames = [];
  const rawFrames = data.frames ?? data.sprites ?? data.textures?.[0]?.frames;
  if (Array.isArray(rawFrames)) frames = rawFrames.map((f, i) => normalizeFrame(f.filename ?? f.name ?? `frame_${i}`, f));
  else if (rawFrames && typeof rawFrames === 'object')
    frames = Object.entries(rawFrames).map(([name, f]) => normalizeFrame(name, f));
  else throw new TypeError('no frames found: expected `frames` (hash or array) or `sprites`');
  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    // Infer sheet size from frame extents so geometry checks still run.
    width = Math.max(0, ...frames.map(f => f.x + f.w));
    height = Math.max(0, ...frames.map(f => f.y + f.h));
  }
  return { width, height, image: meta.image ?? data.image ?? null, frames, format: meta.format ?? null };
}

function overlapArea(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
/** Gap between two rects: 0 when overlapping/touching in projection. */
function rectGap(a, b) {
  const dx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
  const dy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
  if (dx < 0 && dy < 0) return 0;               // overlap
  if (dx < 0) return dy;                        // stacked vertically
  if (dy < 0) return dx;                        // side by side
  return Math.hypot(dx, dy);                    // diagonal
}

function validateAtlas(data, options = {}) {
  const atlas = data && Array.isArray(data.frames) && 'width' in data && data.frames[0] && 'w' in data.frames[0]
    ? data : parseAtlas(data);
  const profile = PROFILES[options.profile] || null;
  const mipLevels = options.mipLevels ?? 0;
  const minPadding = options.minPadding ?? paddingForMipLevels(mipLevels);
  const maxSize = options.maxSize ?? profile?.maxSize ?? 8192;
  const requirePot = options.requirePot ?? (profile?.pot === 'required');
  const warnPot = profile?.pot === 'warn';
  const blockSize = options.blockSize ?? 4; // BC/ETC compression blocks
  const issues = [];
  const add = (code, severity, message, frame) => issues.push({ code, severity, message, frame: frame ?? null });
  const { width, height, frames } = atlas;

  if (!frames.length) add('EMPTY_ATLAS', 'error', 'Atlas contains no frames');
  if (!(width > 0) || !(height > 0)) add('INVALID_SIZE', 'error', `Invalid sheet size ${width}x${height}`);
  if (width > maxSize || height > maxSize)
    add('EXCEEDS_MAX_SIZE', 'error', `Sheet ${width}x${height} exceeds max ${maxSize}px${options.profile ? ` for profile ${options.profile}` : ''}`);
  const pot = isPowerOfTwo(width) && isPowerOfTwo(height);
  if (!pot && (requirePot || warnPot))
    add('NOT_POWER_OF_TWO', requirePot ? 'error' : 'warning',
      `Sheet ${width}x${height} is not power-of-two (next: ${nextPowerOfTwo(width)}x${nextPowerOfTwo(height)})${profile ? ` — ${profile.note}` : ''}`);
  if (options.imageSize && (options.imageSize.width !== width || options.imageSize.height !== height))
    add('SIZE_MISMATCH', 'error', `Metadata size ${width}x${height} != image size ${options.imageSize.width}x${options.imageSize.height}`);

  const seen = new Map();
  for (const f of frames) {
    if (seen.has(f.name)) add('DUPLICATE_NAME', 'error', `Duplicate frame name "${f.name}"`, f.name);
    seen.set(f.name, f);
    if (![f.x, f.y, f.w, f.h].every(Number.isFinite) || f.w <= 0 || f.h <= 0)
      add('INVALID_RECT', 'error', `Frame "${f.name}" has invalid rect (${f.x},${f.y},${f.w}x${f.h})`, f.name);
    if (![f.x, f.y, f.w, f.h].every(Number.isInteger))
      add('NON_INTEGER_RECT', 'warning', `Frame "${f.name}" has non-integer coordinates — texel alignment is impossible`, f.name);
    if (f.x < 0 || f.y < 0 || f.x + f.w > width || f.y + f.h > height)
      add('OUT_OF_BOUNDS', 'error', `Frame "${f.name}" (${f.x},${f.y},${f.w}x${f.h}) extends outside ${width}x${height} sheet`, f.name);
    const edge = Math.min(f.x, f.y, width - (f.x + f.w), height - (f.y + f.h));
    if (edge >= 0 && edge < minPadding && frames.length > 1)
      add('EDGE_PADDING', 'warning', `Frame "${f.name}" is ${edge}px from sheet edge (< ${minPadding}px) — wrap/filter bleed risk`, f.name);
    if (blockSize > 1 && (f.x % blockSize !== 0 || f.y % blockSize !== 0))
      add('BLOCK_MISALIGNED', 'info', `Frame "${f.name}" at (${f.x},${f.y}) is not ${blockSize}px-block aligned — block compression will mix neighbours`, f.name);
    if (mipLevels > 0) {
      const minDim = Math.min(f.w, f.h);
      const survives = Math.floor(Math.log2(Math.max(1, minDim)));
      if (survives < mipLevels)
        add('MIP_TOO_SMALL', 'warning', `Frame "${f.name}" is ${f.w}x${f.h}: below one texel after ~${survives} mip level(s), atlas targets ${mipLevels}`, f.name);
    }
    if (f.trimmed && f.sourceSize && f.spriteSourceSize) {
      const s = f.spriteSourceSize;
      if (s.x < 0 || s.y < 0 || s.x + s.w > f.sourceSize.w || s.y + s.h > f.sourceSize.h)
        add('TRIM_OUT_OF_SOURCE', 'error', `Frame "${f.name}" trim rect exceeds its sourceSize`, f.name);
      const expectW = f.rotated ? f.h : f.w; const expectH = f.rotated ? f.w : f.h;
      if (s.w !== expectW || s.h !== expectH)
        add('TRIM_SIZE_MISMATCH', 'warning', `Frame "${f.name}" spriteSourceSize ${s.w}x${s.h} != stored frame ${expectW}x${expectH}${f.rotated ? ' (rotated)' : ''}`, f.name);
    }
  }

  // Pairwise: overlap, exact duplicates, insufficient gutter.
  let minGap = Infinity; let tightPairs = 0;
  for (let i = 0; i < frames.length; i++) for (let j = i + 1; j < frames.length; j++) {
    const a = frames[i]; const b = frames[j];
    if (![a.x, a.y, a.w, a.h, b.x, b.y, b.w, b.h].every(Number.isFinite)) continue;
    const ov = overlapArea(a, b);
    if (ov > 0) {
      const identical = a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
      add(identical ? 'DUPLICATE_RECT' : 'OVERLAP', identical ? 'warning' : 'error',
        identical ? `"${a.name}" and "${b.name}" share the exact same rect (aliasing?)`
                  : `"${a.name}" overlaps "${b.name}" by ${ov}px²`, a.name);
      continue;
    }
    const gap = rectGap(a, b);
    if (gap < minGap) minGap = gap;
    if (gap < minPadding) {
      tightPairs++;
      if (tightPairs <= (options.maxPairIssues ?? 20))
        add('INSUFFICIENT_PADDING', 'warning',
          `"${a.name}" and "${b.name}" are ${round2(gap)}px apart (< ${minPadding}px needed${mipLevels ? ` for ${mipLevels} mip level(s)` : ' for bilinear filtering'}) — bleeding risk`, a.name);
    }
  }
  if (tightPairs > (options.maxPairIssues ?? 20))
    add('INSUFFICIENT_PADDING', 'warning', `…and ${tightPairs - (options.maxPairIssues ?? 20)} more tight pair(s)`);

  // Animation sequence gaps: hero_01, hero_03 -> missing hero_02.
  const seqs = new Map();
  for (const f of frames) {
    const m = f.name.replace(/\.[a-z0-9]+$/i, '').match(/^(.*?)[_\-.]?(\d+)$/);
    if (!m) continue;
    const key = m[1]; const n = parseInt(m[2], 10);
    if (!seqs.has(key)) seqs.set(key, { nums: new Set(), width: m[2].length });
    seqs.get(key).nums.add(n);
  }
  for (const [key, { nums, width: w }] of seqs) {
    if (nums.size < 2) continue;
    const lo = Math.min(...nums); const hi = Math.max(...nums);
    const missing = [];
    for (let n = lo; n <= hi; n++) if (!nums.has(n)) missing.push(String(n).padStart(w, '0'));
    if (missing.length) add('SEQUENCE_GAP', 'warning', `Animation "${key}" is missing frame(s): ${missing.join(', ')}`);
  }

  const usedArea = frames.reduce((n, f) => n + Math.max(0, f.w) * Math.max(0, f.h), 0);
  const sheetArea = width * height;
  const occupancy = sheetArea > 0 ? usedArea / sheetArea : 0;
  if (frames.length && occupancy < (options.minOccupancy ?? 0.5))
    add('LOW_OCCUPANCY', 'info', `Occupancy ${(occupancy * 100).toFixed(1)}% — over half the sheet is empty (memory/download waste)`);
  if (frames.some(f => f.rotated) && options.allowRotation === false)
    add('ROTATED_FRAMES', 'warning', 'Atlas contains rotated frames but allowRotation is false — check your loader supports them');

  const errors = issues.filter(i => i.severity === 'error').length;
  const warnings = issues.filter(i => i.severity === 'warning').length;
  const infos = issues.filter(i => i.severity === 'info').length;
  const score = Math.max(0, Math.min(100, 100 - errors * 25 - warnings * 5 - infos * 1));

  return {
    width, height, image: atlas.image, frameCount: frames.length,
    powerOfTwo: pot, occupancy: round4(occupancy),
    minGap: minGap === Infinity ? null : round2(minGap),
    requiredPadding: minPadding, mipLevels,
    halfTexelInset: { u: width ? round6(0.5 / width) : null, v: height ? round6(0.5 / height) : null },
    issues, errors, warnings, infos, score,
    pass: errors === 0 && (!options.strict || warnings === 0),
  };
}

function round2(n) { return Math.round(n * 100) / 100; }
function round4(n) { return Math.round(n * 10000) / 10000; }
function round6(n) { return Math.round(n * 1e6) / 1e6; }

function gate(report, options = {}) {
  const failures = [];
  if (report.errors > 0) failures.push(`${report.errors} error(s)`);
  if (options.strict && report.warnings > 0) failures.push(`${report.warnings} warning(s) in strict mode`);
  if (options.minScore != null && report.score < options.minScore)
    failures.push(`score ${report.score} < ${options.minScore}`);
  return { pass: failures.length === 0, failures };
}

function formatReport(report, options = {}) {
  if (options.format === 'json') return JSON.stringify(report, null, 2);
  const lines = [
    `Atlas ${report.width}x${report.height} — ${report.frameCount} frame(s), score ${report.score}/100, ` +
    `occupancy ${(report.occupancy * 100).toFixed(1)}%, POT: ${report.powerOfTwo ? 'yes' : 'no'}, ` +
    `min gap: ${report.minGap ?? 'n/a'}px (need ${report.requiredPadding}px)`,
  ];
  for (const i of report.issues) lines.push(`  [${i.severity}] ${i.code}: ${i.message}`);
  if (!report.issues.length) lines.push('  No issues found. Bleed-proof at the requested settings.');
  return lines.join('\n');
}

function formatMarkdown(report) {
  const rows = report.issues.map(i => `| ${i.severity} | ${i.code} | ${i.message} |`).join('\n');
  return `## Atlas report — ${report.width}x${report.height}\n\nScore **${report.score}/100** · frames **${report.frameCount}** · occupancy **${(report.occupancy * 100).toFixed(1)}%** · power-of-two **${report.powerOfTwo ? 'yes' : 'no'}** · min gap **${report.minGap ?? 'n/a'}px** (need ${report.requiredPadding}px)\n\n${report.issues.length ? `| Severity | Code | Detail |\n|---|---|---|\n${rows}` : 'No issues found.'}\n`;
}

module.exports = { PROFILES, isPowerOfTwo, nextPowerOfTwo, paddingForMipLevels, parseAtlas, validateAtlas, gate, formatReport, formatMarkdown };
