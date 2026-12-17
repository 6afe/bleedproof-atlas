'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const cli = path.join(__dirname, '..', 'bin', 'cli.cjs');
const example = path.join(__dirname, '..', 'examples', 'atlas.json');
test('CLI validates example atlas', () => {
  const out = execFileSync(process.execPath, [cli, example, '--profile', 'mobile'], { encoding: 'utf8' });
  assert.match(out, /Atlas 256x256/);
});
test('CLI exits 1 on overlapping atlas in strict gate', () => {
  const tmp = path.join(os.tmpdir(), `bleedproof-${process.pid}.json`);
  fs.writeFileSync(tmp, JSON.stringify({ frames: {
    'a.png': { frame: { x: 0, y: 0, w: 64, h: 64 } },
    'b.png': { frame: { x: 10, y: 10, w: 64, h: 64 } },
  }, meta: { size: { w: 256, h: 256 } } }));
  try {
    const r = spawnSync(process.execPath, [cli, tmp], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /OVERLAP/);
  } finally { fs.unlinkSync(tmp); }
});
test('CLI JSON output parses', () => {
  const out = execFileSync(process.execPath, [cli, example, '--json'], { encoding: 'utf8' });
  assert.equal(JSON.parse(out).frameCount, 3);
});
test('ESM entry exposes named exports', async () => {
  const m = await import('../src/index.mjs');
  assert.equal(typeof m.validateAtlas, 'function');
  assert.equal(typeof m.default.parseAtlas, 'function');
});
