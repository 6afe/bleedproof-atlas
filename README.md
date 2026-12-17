# bleedproof-atlas

Verify a texture atlas / sprite sheet for bleeding, padding, power-of-two
and mip safety — in CI, on the artifact you actually ship.
Zero dependencies, ESM + CJS.

Packers (TexturePacker, free-tex-packer, Phaser/Pixi pipelines) *generate*
atlases with the padding you asked for. Nothing checks the result after an
artist re-exports with different settings, a frame is hand-edited, or the
target platform changes. The failure mode is silent: neighbour colours
bleed into sprite edges under bilinear filtering, and mipmaps average
across frame boundaries — seams that only show up at distance, on device.

## Why this exists (gap evidence, checked 2026-12-17)

- GitHub repository search: "texture atlas validator bleeding" → 0 results;
  "sprite sheet mip padding validator" → 0 results.
- npm search surfaces packers/generators (`gamefroot-texture-packer`,
  `@galacean/tools-atlas`, font-atlas) — generation, not verification.
- Practitioner guidance is consistent that padding must grow with mip
  depth (2px for filtering, doubling per mip level) and that NPOT sheets
  break mipmapping on WebGL1 — rules that belong in a CI gate, not a wiki.

## Install

```sh
npm install --save-dev bleedproof-atlas
```

## CLI

```sh
npx bleedproof-atlas assets/atlas.json --profile mobile --mip-levels 2
npx bleedproof-atlas assets/*.json --strict --min-score 90
npx bleedproof-atlas assets/atlas.json --md >> "$GITHUB_STEP_SUMMARY"
```

Exit codes: `0` pass, `1` gate failure, `2` usage/IO error.

Profiles: `webgl1` (POT required, ≤4096), `mobile` (POT warned, ≤2048),
`webgl2` / `desktop` (NPOT fine, ≤8192). `--mip-levels n` sets required
padding to `2^n` px (2px minimum for bilinear filtering alone);
`--min-padding` overrides it directly.

## What it checks

Input: TexturePacker / Phaser / PixiJS / Aseprite JSON (hash or array
frames), or generic `{ width, height, sprites: [{name,x,y,width,height}] }`.

- **Geometry**: overlapping frames (with overlap area), out-of-bounds,
  invalid/non-integer rects, duplicate names, exact-duplicate rects.
- **Bleeding**: gutter between every frame pair vs required padding,
  edge padding vs sheet border, half-texel UV inset values for shaders.
- **Mip safety**: padding scaled by mip depth; frames that shrink below
  one texel before your target mip level.
- **Platform**: power-of-two (required/warned/ignored per profile),
  max texture size, 4px block-compression alignment (BC/ETC).
- **Metadata integrity**: trim rect vs `sourceSize` (rotation-aware),
  metadata size vs actual image size, animation sequence gaps
  (`hero_01`, `hero_03` → missing `02`), rotated frames vs loader support.
- **Efficiency**: occupancy / wasted sheet area, 0–100 score.

## API

```js
import { validateAtlas, gate, paddingForMipLevels } from 'bleedproof-atlas';
// or: const { validateAtlas } = require('bleedproof-atlas');

const report = validateAtlas(atlasJson, { profile: 'mobile', mipLevels: 2 });
console.log(report.score, report.minGap, report.issues);
const { pass, failures } = gate(report, { strict: true, minScore: 90 });
```

Also: `parseAtlas`, `isPowerOfTwo`, `nextPowerOfTwo`, `formatReport`,
`formatMarkdown`, `PROFILES`. TypeScript declarations included.

## Honest scope

- Reads atlas **metadata**, not image pixels. It cannot judge extrude /
  alpha-bleed quality, transparent-border content, or whether the PNG
  matches the JSON beyond the optional `imageSize` check — keep a visual
  pass for art, use this for the rules that must never regress.
- Padding requirements are the standard heuristic (2px filtering,
  `2^n` for n mip levels). Nearest-neighbour pixel-art pipelines can
  legitimately use `--min-padding 0`.
- Pairwise checks are O(n²); fine for typical atlases (thousands of
  frames), and tight-pair reporting is capped (`maxPairIssues`).

## License

MIT © Mohammed Alshehri
