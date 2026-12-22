// Steam(PC) 판의 셸 (RELEASE_PLAN.md 7절, G단계). `next build`가 낸 out/을 창 하나에 띄운다.
// - out/은 app:// 주소로 읽는다 (정적 내보내기의 /_next/… 같은 절대 경로가 그대로 맞는다)
// - 세이브와 세계 팩은 사용자 데이터 폴더의 saves/에 gzip으로 묶은 JSON 파일(.json.gz)로 둔다. Steam 자동 클라우드가 이 폴더를 맞추게 Steamworks 설정에 적는다
//   (Windows: %APPDATA%/HOOP GM/saves, macOS: ~/Library/Application Support/HOOP GM/saves)
// - Steam 연동(steamworks.js)은 설치되어 있고 Steam이 켜져 있을 때만 쓴다. 없으면 조용히 넘어간다 (업적만 빠진다)
// CommonJS로 쓴 것은 빌드 단계 없이 electron이 바로 읽게 하려는 것이다
const { app, BrowserWindow, dialog, ipcMain, protocol, net, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const zlib = require('node:zlib');
const gzip = require('node:util').promisify(zlib.gzip);

const OUT = path.join(__dirname, '..', 'out');
// 기존 설치의 세이브와 음량 설정을 유지하고 테스트용 프로필은 분리한다.
if (app.isPackaged && !app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', path.join(app.getPath('appData'), 'HOOP GM'));
}
const SAVES = () => path.join(app.getPath('userData'), 'saves');
const isDev = process.argv.includes('--dev'); // 개발 서버(localhost:5174)를 띄운다

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

// ---------- Steam ----------
let steam = null;
function startSteam() {
  try {
    const steamworks = require('steamworks.js');
    const appId = Number(process.env.STEAM_APP_ID || readAppId());
    steam = appId ? steamworks.init(appId) : steamworks.init();
    steamworks.electronEnableSteamOverlay?.();
  } catch (e) {
    steam = null; // steamworks.js가 없거나 Steam이 꺼져 있다
  }
}
function readAppId() {
  try { return require('node:fs').readFileSync(path.join(process.cwd(), 'steam_appid.txt'), 'utf8').trim(); } catch { return ''; }
}

// ---------- 저장소 ----------
// 키를 파일 이름으로: 영문·숫자·-_.:만 남기고 :는 _로 (pack:custom-x → pack_custom-x.json.gz)
// 파일은 gzip으로 묶는다 (100시즌 세이브 4.0MB → 0.9MB, Steam 클라우드로 오가는 양도 준다). 묶기 전의 .json은 읽기만 한다
const baseOf = (key) => path.join(SAVES(), String(key).replace(/[^A-Za-z0-9._:-]/g, '_').replace(/:/g, '_'));
const fileOf = (key) => `${baseOf(key)}.json.gz`;
const oldFileOf = (key) => `${baseOf(key)}.json`;
// 파일 내용을 글로: 앞 두 바이트가 gzip 표시(1f 8b)면 푼다
const textOf = (buf) => (buf[0] === 0x1f && buf[1] === 0x8b ? zlib.gunzipSync(buf) : buf).toString('utf8');

// 읽지 못하거나 깨졌으면 .bak을 읽는다. 묶은 파일이 없으면 묶기 전의 파일을 읽는다
ipcMain.handle('store:read', async (_e, key) => {
  for (const f of [fileOf(key), `${fileOf(key)}.bak`, oldFileOf(key), `${oldFileOf(key)}.bak`]) {
    try { const s = textOf(await fs.readFile(f)); JSON.parse(s); return s; } catch { /* 다음 것 */ }
  }
  return null;
});
// 쓰다 끊겨도 앞의 세이브가 남게 임시 파일에 쓰고 바꿔 단다
ipcMain.handle('store:write', async (_e, key, json) => {
  try {
    await fs.mkdir(SAVES(), { recursive: true });
    const file = fileOf(key), tmp = `${file}.tmp`;
    await fs.writeFile(tmp, await gzip(Buffer.from(json, 'utf8')));
    // 직전 판 하나를 .bak으로 남긴다 (세이브만. 쓰다 깨진 세이브를 손으로 되살릴 수 있다)
    if (/^career-/.test(String(key))) await fs.copyFile(file, `${file}.bak`).catch(() => {});
    await fs.rename(tmp, file);
    // 묶기 전의 파일은 이제 지운다 (.bak은 남긴다: 묶은 파일이 깨졌을 때의 마지막 판)
    await fs.rm(oldFileOf(key), { force: true }).catch(() => {});
    return true;
  } catch {
    return false;
  }
});
ipcMain.handle('store:remove', async (_e, key) => {
  for (const f of [fileOf(key), `${fileOf(key)}.bak`, oldFileOf(key), `${oldFileOf(key)}.bak`]) await fs.rm(f, { force: true }).catch(() => {});
});

// ---------- 파일 창 ----------
ipcMain.handle('file:save', async (e, name, text) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return false;
  try { await fs.writeFile(r.filePath, text, 'utf8'); return true; } catch { return false; }
});
ipcMain.handle('file:open', async (e, extensions) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: '파일', extensions: extensions?.length ? extensions : ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  try { return { name: path.basename(r.filePaths[0]), text: await fs.readFile(r.filePaths[0], 'utf8') }; } catch { return null; }
});

ipcMain.on('app:quit', () => app.quit());
ipcMain.handle('win:fullscreen', (e, on) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win) return false;
  win.setFullScreen(typeof on === 'boolean' ? on : !win.isFullScreen());
  return win.isFullScreen();
});
ipcMain.handle('steam:available', () => !!steam);
ipcMain.on('steam:unlock', (_e, key) => {
  try { steam?.achievement.activate(String(key)); } catch { /* 업적이 등록되지 않았다 */ }
});

// ---------- 창 ----------
// 창 크기·위치·전체 화면을 사용자 데이터 폴더의 window.json에 기억한다 (saves/ 밖이라 Steam 클라우드로 오가지 않는다: 기기마다 화면이 다르다)
const WINDOW_FILE = () => path.join(app.getPath('userData'), 'window.json');
function readWindowState() {
  try { return JSON.parse(require('node:fs').readFileSync(WINDOW_FILE(), 'utf8')); } catch { return null; }
}
function writeWindowState(win) {
  try {
    const state = { bounds: win.getNormalBounds(), maximized: win.isMaximized(), fullscreen: win.isFullScreen() };
    require('node:fs').writeFileSync(WINDOW_FILE(), JSON.stringify(state));
  } catch { /* 기억하지 못해도 다음에 기본 크기로 뜰 뿐이다 */ }
}
// 기억한 자리가 지금 연결된 화면 안에 있는지 (모니터를 뺐으면 기본 자리로)
function onScreen(b) {
  const { screen } = require('electron');
  return screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return b.x + 80 > a.x && b.y + 40 > a.y && b.x + 80 < a.x + a.width && b.y + 40 < a.y + a.height;
  });
}

// 해상도별 글자 크기: 화면은 CSS 픽셀 1280~1700 폭에 맞춰 짰다. 창이 그보다 넓으면(1440p·4K에서 배율 100%) 페이지 배율을 키워
// 글자와 표가 작아지지 않게 한다. 운영체제의 배율(Windows 150% 등)은 이미 CSS 픽셀에 들어 있으므로 그 위에서만 잰다
const ZOOM = { width: 1600, height: 960, max: 2 };
function fitZoom(win) {
  const [w, h] = win.getContentSize();
  const z = Math.min(ZOOM.max, Math.max(1, Math.min(w / ZOOM.width, h / ZOOM.height)));
  win.webContents.setZoomFactor(Math.round(z * 20) / 20);
}

function createWindow() {
  const saved = readWindowState();
  const b = saved?.bounds && onScreen(saved.bounds) ? saved.bounds : null;
  const win = new BrowserWindow({
    width: b?.width ?? 1440, height: b?.height ?? 900, x: b?.x, y: b?.y, minWidth: 1024, minHeight: 640,
    backgroundColor: '#090c13', title: 'BASKETBALL MANAGER', autoHideMenuBar: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  if (saved?.maximized) win.maximize();
  if (saved?.fullscreen) win.setFullScreen(true);
  win.once('ready-to-show', () => { fitZoom(win); win.show(); });
  win.on('resize', () => fitZoom(win));
  win.webContents.on('did-finish-load', () => fitZoom(win));
  win.on('close', () => writeWindowState(win));
  // 게임 밖 주소(의견 보내기의 mailto 등)는 운영체제에 넘긴다
  win.webContents.setWindowOpenHandler(({ url }) => { void shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://') && !url.startsWith('http://localhost')) { e.preventDefault(); void shell.openExternal(url); } });
  // F11: 전체 화면. Ctrl+휠·Ctrl+=로 페이지 배율이 바뀌지 않게 한다 (창 크기에 맞춘 배율을 지킨다)
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') win.setFullScreen(!win.isFullScreen());
    if ((input.control || input.meta) && ['=', '+', '-', '0'].includes(input.key)) e.preventDefault();
  });
  win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
  void win.loadURL(isDev ? 'http://localhost:5174/' : 'app://game/index.html');
  if (process.env.HOOP_SMOKE) smoke(win);
}

// 꾸린 판이 뜨는지 확인한다 (HOOP_SMOKE=1, scripts/check/steam-smoke.ts): 표지가 그려지고, 저장소에 쓰고 읽고, 세계 고르기가 열리면 결과를 찍고 끝낸다
function smoke(win) {
  const done = (r) => { console.log(`SMOKE ${JSON.stringify(r)}`); app.exit(r.ok ? 0 : 1); };
  setTimeout(() => done({ ok: false, error: '30초 안에 표지가 뜨지 않았다' }), 30000);
  win.webContents.on('did-finish-load', async () => {
    try {
      // 묶기 전의 세이브(.json)를 하나 둔다: 읽히고, 다시 쓰면 묶은 파일(.json.gz)로 바뀌어야 한다
      await fs.mkdir(SAVES(), { recursive: true });
      await fs.writeFile(oldFileOf('smoke-old'), JSON.stringify({ old: 1 }), 'utf8');
      const r = await win.webContents.executeJavaScript(`(async () => {
        const wait = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { const x = f(); if (x) return x; await new Promise((r) => setTimeout(r, 100)); } return null; };
        const title = await wait(() => document.querySelector('.cover-title')?.textContent);
        const ok1 = await window.hoopNative.store.write('smoke-test', JSON.stringify({ a: 1 }));
        const back = JSON.parse(await window.hoopNative.store.read('smoke-test') || 'null');
        await window.hoopNative.store.remove('smoke-test');
        const old = JSON.parse(await window.hoopNative.store.read('smoke-old') || 'null');
        const ok2 = await window.hoopNative.store.write('smoke-old', JSON.stringify({ old: 2 }));
        const again = JSON.parse(await window.hoopNative.store.read('smoke-old') || 'null');
        [...document.querySelectorAll('.cover-item')].find((b) => b.textContent.includes('새로 시작'))?.click();
        const worlds = await wait(() => document.querySelectorAll('.world-card').length);
        return { title, store: ok1 && back?.a === 1, legacy: old?.old === 1 && ok2 && again?.old === 2, worlds, steam: await window.hoopNative.steam.available() };
      })()`);
      const gz = await fs.readFile(fileOf('smoke-old')).catch(() => Buffer.alloc(0));
      const oldGone = await fs.access(oldFileOf('smoke-old')).then(() => false, () => true);
      r.gzip = gz[0] === 0x1f && gz[1] === 0x8b && oldGone;
      for (const f of [fileOf('smoke-old'), oldFileOf('smoke-old')]) await fs.rm(f, { force: true }).catch(() => {});
      done({ ok: !!r.title && r.store && r.legacy && r.gzip && r.worlds > 0, ...r });
    } catch (e) { done({ ok: false, error: String(e) }); }
  });
}

app.whenReady().then(() => {
  // app://game/<경로> → out/<경로>. 폴더면 index.html, 확장자가 없으면 .html을 붙여 본다 (Next 정적 내보내기의 경로)
  protocol.handle('app', async (req) => {
    const { pathname } = new URL(req.url);
    let rel = decodeURIComponent(pathname).replace(/^\/+/, '');
    if (!rel || rel.endsWith('/')) rel += 'index.html';
    let file = path.normalize(path.join(OUT, rel));
    if (!file.startsWith(OUT)) return new Response('', { status: 403 });
    try { await fs.access(file); } catch { if (!path.extname(file)) file += '.html'; }
    return net.fetch(pathToFileURL(file).toString());
  });
  startSteam();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
