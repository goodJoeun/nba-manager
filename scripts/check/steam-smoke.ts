// 사용법: node scripts/check/steam-smoke.ts [exe 경로]
// 꾸린 Steam 판(npm run build:steam → dist-steam/win-unpacked)을 띄워 표지·저장소·세계 고르기가 되는지 본다 (electron/main.cjs smoke).
// exe를 주지 않으면 꾸리지 않은 셸(electron electron/main.cjs)로 out/을 띄운다
import { spawnSync } from 'node:child_process';

const exe = process.argv[2];
const r = exe
  ? spawnSync(exe, [], { env: { ...process.env, HOOP_SMOKE: '1' }, encoding: 'utf8', timeout: 60000 })
  : spawnSync('npx', ['electron', 'electron/main.cjs'], { env: { ...process.env, HOOP_SMOKE: '1' }, encoding: 'utf8', timeout: 60000, shell: process.platform === 'win32' });
const line = `${r.stdout ?? ''}`.split('\n').find((x) => x.startsWith('SMOKE '));
if (!line) { console.log('실패  셸이 결과를 남기지 않았다'); console.log(r.stdout, r.stderr); process.exit(1); }
const res = JSON.parse(line.slice(6));
console.log(`${res.ok ? '통과' : '실패'}  표지 '${res.title ?? '-'}' · 저장소 ${res.store ? '쓰고 읽음' : '안 됨'} · 묶기 전 세이브 ${res.legacy ? '읽음' : '못 읽음'} · 묶어 씀 ${res.gzip ? '예' : '아니오'} · 세계 ${res.worlds ?? 0}개 · Steam ${res.steam ? '연결' : '없음'}${res.error ? ` · ${res.error}` : ''}`);
process.exit(res.ok ? 0 : 1);
