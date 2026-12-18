#!/usr/bin/env node
// Usage: node generate.mjs [path/to/source.svg]
// Outputs icon.png, icon.icns, icon.ico and Linux PNG sizes to build/icons/
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import png2icons from 'png2icons';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = __dirname;
const svgPath = process.argv[2] ?? join(__dirname, 'candidates/option-a.svg');

const svg = readFileSync(svgPath, 'utf8');

// 1. Render SVG → 1024×1024 PNG
const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: 1024 } });
const pngData = resvg.render().asPng();
writeFileSync(join(outDir, 'icon.png'), pngData);
console.log('icon.png written');

// 2. PNG → icns (Mac)
const icns = png2icons.createICNS(pngData, png2icons.BILINEAR, 0);
if (icns) { writeFileSync(join(outDir, 'icon.icns'), icns); console.log('icon.icns written'); }

// 3. PNG → ico (Windows)
const ico = png2icons.createICO(pngData, png2icons.BILINEAR, 0, true);
if (ico) { writeFileSync(join(outDir, 'icon.ico'), ico); console.log('icon.ico written'); }

// 4. Linux sizes (electron-builder reads the directory)
const linuxSizes = [16, 24, 32, 48, 64, 96, 128, 256, 512];
for (const size of linuxSizes) {
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: size } });
  writeFileSync(join(outDir, `${size}x${size}.png`), r.render().asPng());
}
console.log('Linux PNGs written');
