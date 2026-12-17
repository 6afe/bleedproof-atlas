#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const { validateAtlas, gate, formatReport, formatMarkdown, PROFILES } = require('../src/core.cjs');

const HELP = `bleedproof-atlas — texture atlas / sprite sheet verifier

Usage: bleedproof-atlas <atlas.json...> [options]

Options:
  --json               Machine-readable report
  --md                 Markdown report (for PR comments)
  --profile <name>     ${Object.keys(PROFILES).join(' | ')}
  --mip-levels <n>     Mip levels the atlas must survive (padding scales as 2^n)
  --min-padding <px>   Override required padding between frames
  --max-size <px>      Override maximum sheet side
  --require-pot        Fail on non-power-of-two sheets
  --no-rotation        Warn if the atlas contains rotated frames
  --strict             Warnings also fail the gate
  --min-score <0-100>  Fail if the score is below this
  -h, --help           This help

Exit codes: 0 pass, 1 gate failure, 2 usage or IO error.
Reads atlas metadata JSON (TexturePacker/Phaser/Pixi/Aseprite/generic),
not image pixels — extrude/alpha-bleed quality still needs a visual check.`;

function parseArgs(argv) {
  const opts = { files: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => { if (i + 1 >= argv.length) throw new Error(`${a} needs a value`); return argv[++i]; };
    switch (a) {
      case '-h': case '--help': opts.help = true; break;
      case '--json': opts.json = true; break;
      case '--md': opts.md = true; break;
      case '--strict': opts.strict = true; break;
      case '--require-pot': opts.requirePot = true; break;
      case '--no-rotation': opts.allowRotation = false; break;
      case '--profile': opts.profile = next(); break;
      case '--mip-levels': opts.mipLevels = Number(next()); break;
      case '--min-padding': opts.minPadding = Number(next()); break;
      case '--max-size': opts.maxSize = Number(next()); break;
      case '--min-score': opts.minScore = Number(next()); break;
      default:
        if (a.startsWith('-')) throw new Error(`unknown option: ${a}`);
        opts.files.push(a);
    }
  }
  if (opts.profile && !PROFILES[opts.profile]) throw new Error(`unknown profile: ${opts.profile}`);
  return opts;
}

function main() {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); }
  catch (e) { console.error(e.message + '\n\n' + HELP); process.exit(2); }
  if (opts.help) { console.log(HELP); return; }
  if (!opts.files.length) { console.error('error: no atlas JSON files given\n\n' + HELP); process.exit(2); }
  let failed = false;
  const jsonReports = [];
  for (const file of opts.files) {
    let report;
    try {
      report = validateAtlas(JSON.parse(fs.readFileSync(file, 'utf8')), opts);
    } catch (e) { console.error(`error: ${file}: ${e.message}`); process.exit(2); }
    if (opts.json) jsonReports.push({ file, ...report });
    else console.log((opts.files.length > 1 ? `${file}\n` : '') +
      (opts.md ? formatMarkdown(report) : formatReport(report)));
    const g = gate(report, opts);
    if (!g.pass) { failed = true; console.error(`Gate failed for ${file}: ${g.failures.join('; ')}`); }
  }
  if (opts.json) console.log(JSON.stringify(opts.files.length === 1 ? jsonReports[0] : jsonReports, null, 2));
  if (failed) process.exit(1);
}
main();
