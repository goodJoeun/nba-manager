// 사용법: node scripts/app/build.ts <web|app|steam> [--bench]
// 빌드 대상(NEXT_PUBLIC_TARGET)을 정해 정적 내보내기(out/)를 만든다 (RELEASE_PLAN 2.1절).
// app이면 이어서 `cap sync`로 out/을 Android와 iOS 프로젝트에 옮긴다 (iOS의 컴파일과 서명은 Mac이 있어야 해서 Codemagic이 한다: codemagic.yaml). steam이면 electron-builder로 dist-steam/에 PC 판을 꾸린다 (electron/builder.cjs).
// --bench는 표지에 '성능 재기'를 보인다.
// Windows에서도 환경 변수를 똑같이 넘기려고 npm 스크립트 대신 이 스크립트를 쓴다.
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';

const target = process.argv[2];
if (target !== 'web' && target !== 'app' && target !== 'steam') {
  console.error('빌드 대상을 web, app, steam 가운데 하나로 주십시오: node scripts/app/build.ts app');
  process.exit(1);
}
const env = { ...process.env, NEXT_PUBLIC_TARGET: target, NEXT_PUBLIC_BENCH: process.argv.includes('--bench') ? '1' : '' };
const run = (cmd: string, args: string[]) => {
  console.log(`> ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', env, shell: process.platform === 'win32' });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

run('npx', ['next', 'build']);
// 가게 빌드에 실제 선수 데이터가 섞이지 않게: 개발용으로 public/에 만들어 둔 시험판 세계(public/trial, 저장소에 넣지 않는다)는 out/에서 뺀다
rmSync('out/trial', { recursive: true, force: true });
if (target === 'app') run('npx', ['cap', 'sync']);
if (target === 'steam') run('npx', ['electron-builder', '--config', 'electron/builder.cjs', ...(process.argv.includes('--all') ? ['--win', '--mac', '--linux'] : [])]);
