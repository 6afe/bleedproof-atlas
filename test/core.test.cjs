'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const lib = require('../src/index.cjs');

const hash = (frames, w = 256, h = 256) => ({ frames, meta: { image: 'a.png', size: { w, h } } });
const fr = (x, y, w = 64, h = 64, extra = {}) => ({ frame: { x, y, w, h }, rotated: false, trimmed: false, ...extra });
const codes = r => r.issues.map(i => i.code);

test('power of two helpers', () => {
  assert.equal(lib.isPowerOfTwo(256), true);
  assert.equal(lib.isPowerOfTwo(250), false);
  assert.equal(lib.isPowerOfTwo(0), false);
  assert.equal(lib.nextPowerOfTwo(250), 256);
});
test('padding scales with mip levels', () => {
  assert.equal(lib.paddingForMipLevels(0), 2);
  assert.equal(lib.paddingForMipLevels(1), 2);
  assert.equal(lib.paddingForMipLevels(2), 4);
  assert.equal(lib.paddingForMipLevels(3), 8);
});
test('parses TexturePacker hash format', () => {
  const a = lib.parseAtlas(hash({ 'hero.png': fr(2, 2) }));
  assert.equal(a.width, 256);
  assert.equal(a.frames[0].name, 'hero.png');
  assert.equal(a.frames[0].w, 64);
});
test('parses array format and generic sprites format', () => {
  const a = lib.parseAtlas({ frames: [{ filename: 'a.png', frame: { x: 0, y: 0, w: 8, h: 8 } }], meta: { size: { w: 64, h: 64 } } });
  assert.equal(a.frames[0].name, 'a.png');
  const g = lib.parseAtlas({ width: 128, height: 128, sprites: [{ name: 's', x: 4, y: 4, width: 16, height: 16 }] });
  assert.equal(g.frames[0].w, 16);
});
test('clean atlas passes with high score', () => {
  const r = lib.validateAtlas(hash({ 'a.png': fr(4, 4, 120, 120), 'b.png': fr(132, 4, 120, 120) }));
  assert.equal(r.errors, 0);
  assert.equal(r.pass, true);
  assert.ok(r.score >= 95, `score ${r.score} ${JSON.stringify(r.issues)}`);
  assert.equal(r.powerOfTwo, true);
  assert.equal(r.minGap, 8);
});
test('overlap is an error with area', () => {
  const r = lib.validateAtlas(hash({ 'a.png': fr(0, 0), 'b.png': fr(32, 32) }));
  assert.ok(codes(r).includes('OVERLAP'));
  assert.equal(r.pass, false);
});
test('exact duplicate rect is a warning, duplicate name an error', () => {
  const dup = lib.validateAtlas({ frames: [
    { filename: 'a.png', frame: { x: 4, y: 4, w: 64, h: 64 } },
    { filename: 'a.png', frame: { x: 4, y: 4, w: 64, h: 64 } },
  ], meta: { size: { w: 256, h: 256 } } });
  assert.ok(codes(dup).includes('DUPLICATE_RECT'));
  assert.ok(codes(dup).includes('DUPLICATE_NAME'));
});
test('out of bounds and invalid rect are errors', () => {
  const r = lib.validateAtlas(hash({ 'a.png': fr(220, 0), 'b.png': fr(0, 100, 0, 10) }));
  assert.ok(codes(r).includes('OUT_OF_BOUNDS'));
  assert.ok(codes(r).includes('INVALID_RECT'));
});
test('tight gutter flagged at default 2px, stricter with mip levels', () => {
  const atlas = hash({ 'a.png': fr(4, 4), 'b.png': fr(70, 4) }); // 2px gap
  assert.ok(!codes(lib.validateAtlas(atlas)).includes('INSUFFICIENT_PADDING'));
  const mip = lib.validateAtlas(atlas, { mipLevels: 3 }); // needs 8px
  assert.ok(codes(mip).includes('INSUFFICIENT_PADDING'));
  assert.equal(mip.requiredPadding, 8);
});
test('edge padding warning', () => {
  const r = lib.validateAtlas(hash({ 'a.png': fr(0, 4), 'b.png': fr(100, 4) }));
  assert.ok(codes(r).includes('EDGE_PADDING'));
});
test('NPOT: error on webgl1, warning on mobile, ignored on desktop', () => {
  const atlas = hash({ 'a.png': fr(4, 4) }, 250, 250);
  const sev = r => r.issues.find(i => i.code === 'NOT_POWER_OF_TWO')?.severity;
  assert.equal(sev(lib.validateAtlas(atlas, { profile: 'webgl1' })), 'error');
  assert.equal(sev(lib.validateAtlas(atlas, { profile: 'mobile' })), 'warning');
  assert.equal(sev(lib.validateAtlas(atlas, { profile: 'desktop' })), undefined);
  assert.equal(sev(lib.validateAtlas(atlas, { requirePot: true })), 'error');
});
test('max size per profile', () => {
  const atlas = hash({ 'a.png': fr(4, 4) }, 4096, 4096);
  assert.ok(codes(lib.validateAtlas(atlas, { profile: 'mobile' })).includes('EXCEEDS_MAX_SIZE'));
  assert.ok(!codes(lib.validateAtlas(atlas, { profile: 'desktop' })).includes('EXCEEDS_MAX_SIZE'));
});
test('occupancy and low-occupancy info', () => {
  const r = lib.validateAtlas(hash({ 'a.png': fr(4, 4, 16, 16) }));
  assert.ok(r.occupancy < 0.01);
  assert.ok(codes(r).includes('LOW_OCCUPANCY'));
});
test('animation sequence gap detected', () => {
  const r = lib.validateAtlas(hash({ 'hero_01.png': fr(4, 4), 'hero_03.png': fr(76, 4) }));
  const issue = r.issues.find(i => i.code === 'SEQUENCE_GAP');
  assert.ok(issue && /02/.test(issue.message));
});
test('trim consistency checks', () => {
  const bad = lib.validateAtlas(hash({ 'a.png': fr(4, 4, 32, 32, {
    trimmed: true, sourceSize: { w: 64, h: 64 },
    spriteSourceSize: { x: 40, y: 0, w: 32, h: 32 } }) }));
  assert.ok(codes(bad).includes('TRIM_OUT_OF_SOURCE'));
  const mismatch = lib.validateAtlas(hash({ 'a.png': fr(4, 4, 32, 32, {
    trimmed: true, sourceSize: { w: 64, h: 64 },
    spriteSourceSize: { x: 0, y: 0, w: 16, h: 32 } }) }));
  assert.ok(codes(mismatch).includes('TRIM_SIZE_MISMATCH'));
});
test('rotated trim size accounts for rotation', () => {
  const r = lib.validateAtlas(hash({ 'a.png': { frame: { x: 4, y: 4, w: 32, h: 64 }, rotated: true, trimmed: true,
    sourceSize: { w: 80, h: 80 }, spriteSourceSize: { x: 0, y: 0, w: 64, h: 32 } } }));
  assert.ok(!codes(r).includes('TRIM_SIZE_MISMATCH'));
});
test('mip-too-small and block misalignment', () => {
  const r = lib.validateAtlas(hash({ 'a.png': fr(3, 4, 8, 8), 'b.png': fr(100, 4, 64, 64) }), { mipLevels: 4 });
  assert.ok(codes(r).includes('MIP_TOO_SMALL'));
  assert.ok(codes(r).includes('BLOCK_MISALIGNED'));
});
test('non-integer coords and size mismatch', () => {
  const r = lib.validateAtlas(hash({ 'a.png': fr(2.5, 4) }), { imageSize: { width: 512, height: 256 } });
  assert.ok(codes(r).includes('NON_INTEGER_RECT'));
  assert.ok(codes(r).includes('SIZE_MISMATCH'));
});
test('half-texel inset computed for UV correction', () => {
  const r = lib.validateAtlas(hash({ 'a.png': fr(4, 4) }, 256, 128));
  assert.equal(r.halfTexelInset.u, 0.001953);
  assert.equal(r.halfTexelInset.v, 0.003906);
});
test('gate: strict turns warnings into failures, minScore works', () => {
  const r = lib.validateAtlas(hash({ 'a.png': fr(0, 4), 'b.png': fr(100, 4) }));
  assert.equal(lib.gate(r, {}).pass, true);
  assert.equal(lib.gate(r, { strict: true }).pass, false);
  assert.equal(lib.gate(r, { minScore: 100 }).pass, false);
});
test('formatters and empty atlas', () => {
  const r = lib.validateAtlas(hash({}));
  assert.ok(codes(r).includes('EMPTY_ATLAS'));
  assert.match(lib.formatReport(r), /Atlas 256x256/);
  assert.match(lib.formatMarkdown(r), /## Atlas report/);
  assert.equal(JSON.parse(lib.formatReport(r, { format: 'json' })).frameCount, 0);
});
test('parseAtlas rejects garbage', () => {
  assert.throws(() => lib.parseAtlas(null), TypeError);
  assert.throws(() => lib.parseAtlas({ hello: 1 }), /no frames/);
});
