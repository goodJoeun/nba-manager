// 사용법: node scripts/app/build.ts <web|app> [--bench]
// 빌드 대상(NEXT_PUBLIC_TARGET)을 정해 정적 내보내기(out/)를 만든다 (RELEASE_PLAN 2.1절).
// app이면 이어서 `cap sync android`로 out/을 Android 프로젝트에 옮긴다. --bench는 표지에 '성능 재기'를 보인다.
// Windows에서도 환경 변수를 똑같이 넘기려고 npm 스크립트 대신 이 스크립트를 쓴다.
import { spawnSync } from 'node:child_process';

const target = process.argv[2];
if (target !== 'web' && target !== 'app') {
  console.error('빌드 대상을 web 또는 app으로 주십시오: node scripts/app/build.ts app');
  process.exit(1);
}
const env = { ...process.env, NEXT_PUBLIC_TARGET: target, NEXT_PUBLIC_BENCH: process.argv.includes('--bench') ? '1' : '' };
const run = (cmd: string, args: string[]) => {
  console.log(`> ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', env, shell: process.platform === 'win32' });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

run('npx', ['next', 'build']);
if (target === 'app') run('npx', ['cap', 'sync', 'android']);
