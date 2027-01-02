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

// iOS 아이콘: App Store는 투명한 곳이 있는 아이콘을 받지 않는다. 네모로 꽉 채우고 투명 채널을 뺀다 (모서리는 iOS가 둥글린다)
const ios = 'ios/App/App/Assets.xcassets';
const ground = '#091524'; // 아이콘의 바탕색 (icon.svg의 ground)
writeFileSync(ios + '/AppIcon.appiconset/AppIcon-512@2x.png', await sharp(await png(art.replace('rx="106"', 'rx="0"'), 1024)).flatten({ background: ground }).removeAlpha().png().toBuffer());

// 시작 화면: 바탕색 한가운데에 로고. iOS는 정사각형 하나를 화면에 맞춰 자르고, Android는 화면 모양마다 하나씩 쓴다
async function splash(width, height, logo) {
  return sharp({ create: { width, height, channels: 3, background: ground } })
    .composite([{ input: await png(foreground, logo), gravity: 'center' }]).removeAlpha().png().toBuffer();
}
const square = await splash(2732, 2732, 560);
for (const suffix of ['', '-1', '-2']) writeFileSync(ios + '/Splash.imageset/splash-2732x2732' + suffix + '.png', square);
for (const [density, [long, short]] of Object.entries({ mdpi: [480, 320], hdpi: [800, 480], xhdpi: [1280, 720], xxhdpi: [1600, 960], xxxhdpi: [1920, 1280] })) {
  const logo = Math.round(short * 0.36);
  writeFileSync(res + '/drawable-port-' + density + '/splash.png', await splash(short, long, logo));
  writeFileSync(res + '/drawable-land-' + density + '/splash.png', await splash(long, short, logo));
}
writeFileSync(res + '/drawable/splash.png', await splash(480, 320, 115));
