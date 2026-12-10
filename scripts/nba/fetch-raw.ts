// 사용법: node scripts/nba/fetch-raw.ts
// 선수 데이터의 원본 기록을 data-src/raw/ 에 내려받는다. 이 폴더는 git에 올리지 않는다 (.gitignore).
//
// 출처: https://github.com/sumitrodatta/bball-reference-datasets
//   Basketball-Reference의 기록을 CSV로 정리한 공개 저장소. 라이선스 표기가 없어 원본은 저장소에 두지 않고,
//   build-data.ts가 여기서 뽑아 만든 data-src/players.csv·seasons.csv만 저장소에 둔다.
// 다시 받아도 같은 결과가 나오게 커밋을 고정한다. 새 시즌을 넣을 때만 COMMIT을 올린다.
import { mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const COMMIT = '2193619c0ebb671b8a3ce495edfbeaa666726e5c'; // 2026-12-01
const BASE = `https://raw.githubusercontent.com/sumitrodatta/bball-reference-datasets/${COMMIT}/Data/`;
export const RAW_DIR = join(import.meta.dirname, '../../data-src/raw');

export const RAW_FILES = [
  'Player Totals.csv', // 시즌·구단별 합계 (경기 수, 출전 시간, 슛, 리바운드 …)
  'Advanced.csv', // 리바운드·어시스트·스틸·블록 비율, 사용률, 수비 기여
  'Player Career Info.csv', // 키, 몸무게, 생일, 데뷔
  'Draft Pick History.csv', // 연도별 지명 (순위, 구단)
  'Team Summaries.csv', // 구단별 승패 (확인용)
  'End of Season Teams.csv', // 올 NBA·올 디펜시브·올 루키 팀
  'Player Award Shares.csv', // MVP·올해의 수비 선수 등 투표 점유율
  'All-Star Selections.csv', // 올스타 선정
  'Player Shooting.csv', // 거리별 슛과 어시스트 받은 야투 비율 (1996-97부터. calibrate-ball.ts가 쓴다)
];

async function main() {
  mkdirSync(RAW_DIR, { recursive: true });
  const force = process.argv.includes('--force');
  for (const file of RAW_FILES) {
    const out = join(RAW_DIR, file);
    if (existsSync(out) && !force) { console.log(`있음  ${file}`); continue; }
    const res = await fetch(BASE + encodeURIComponent(file));
    if (!res.ok) throw new Error(`${file}: ${res.status} ${res.statusText}`);
    const text = await res.text();
    writeFileSync(out, text);
    console.log(`받음  ${file} (${(text.length / 1e6).toFixed(1)}MB)`);
  }
}

if (import.meta.main) await main();
