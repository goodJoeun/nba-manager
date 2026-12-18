// node scripts/assets/icons.mjs — 공통 벡터 원본에서 배포용 아이콘 생성
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const art = readFileSync('src/app/icon.svg', 'utf8');
const foreground = art.replace(/<rect id="ground"[^>]+\/>/, '');
const mono = foreground.replace(/fill="#[0-9a-f]+"/g, 'fill="white"');
const res = 'android/app/src/main/res';
const desktop = 'electron/res';
mkdirSync(desktop, { recursive: true });

function png(svg, size) {
  return sharp(Buffer.from(svg), { density: 288 }).resize(size, size).png().toBuffer();
}

// ICO 디렉터리의 0은 너비와 높이 256을 뜻한다.
const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
const header = Buffer.alloc(6 + sizes.length * 16);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
const images = [];
let offset = header.length;
for (const size of sizes) {
  const image = await png(art, size);
  const pos = 6 + 16 * images.length;
  header[pos] = header[pos + 1] = size % 256;
  header.writeUInt16LE(1, pos + 4);
  header.writeUInt16LE(32, pos + 6);
  header.writeUInt32LE(image.length, pos + 8);
  header.writeUInt32LE(offset, pos + 12);
  images.push(image);
  offset += image.length;
}
writeFileSync(desktop + '/icon.ico', Buffer.concat([header, ...images]));
writeFileSync(desktop + '/icon.png', await png(art, 1024));
writeFileSync(desktop + '/steam.png', await png(art, 256));
writeFileSync(desktop + '/play-store.png', await sharp(await png(art.replace('rx="106"', 'rx="0"'), 512)).ensureAlpha().png().toBuffer());

for (const [density, scale] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
  const dir = res + '/mipmap-' + density + '/ic_launcher';
  writeFileSync(dir + '.png', await png(art, 48 * scale));
  writeFileSync(dir + '_round.png', await png(art.replace('rx="106"', 'rx="256"'), 48 * scale));
  // 108dp 레이어 중앙에 배치. 로고 지름은 약 60dp.
  for (const [suffix, svg] of [['foreground', foreground], ['monochrome', mono]]) {
    const pad = 18 * scale;
    const layer = await sharp(await png(svg, 72 * scale)).extend({
      top: pad, bottom: pad, left: pad, right: pad, background: '#00000000',
    }).png().toBuffer();
    writeFileSync(dir + '_' + suffix + '.png', layer);
  }
}
