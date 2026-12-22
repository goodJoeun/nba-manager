// Steam 판 꾸리기 (electron-builder). `npm run build:steam`이 out/을 만들고 이 설정으로 dist-steam/에 낸다.
// appId·productName은 src/platform/brand.ts의 임시 이름과 같게 둔다.
// Steam에 올릴 때는 dist-steam/win-unpacked(맥은 mac-universal, 리눅스는 linux-unpacked) 폴더를 SteamPipe의 내용 폴더로 쓴다 (docs/RELEASE_PLAN.md 7절).
// 설치 프로그램은 만들지 않는다: Steam이 설치를 맡는다
module.exports = {
  appId: 'com.hoopgm.app',
  productName: 'BASKETBALL MANAGER',
  directories: { output: 'dist-steam', buildResources: 'electron/res' },
  // 화면은 out/에 이미 다 묶여 있다: node_modules는 싣지 않는다 (steamworks.js를 설치했으면 그것만 싣는다)
  files: ['electron/main.cjs', 'electron/preload.cjs', 'out/**/*', 'package.json', '!node_modules/**/*', 'node_modules/steamworks.js/**/*'],
  // steamworks.js의 네이티브 모듈은 asar 밖에 둔다
  asarUnpack: ['node_modules/steamworks.js/**/*'],
  extraMetadata: { main: 'electron/main.cjs' },
  asar: true,
  npmRebuild: false,
  win: { icon: 'electron/res/icon.ico', target: [{ target: 'dir', arch: ['x64'] }] },
  mac: { icon: 'electron/res/icon.png', target: [{ target: 'dir', arch: ['universal'] }], category: 'public.app-category.sports-games' },
  linux: { icon: 'electron/res/icon.png', target: [{ target: 'dir', arch: ['x64'] }], category: 'Game' },
};
