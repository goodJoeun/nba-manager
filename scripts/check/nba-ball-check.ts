// 사용법: node scripts/check/nba-ball-check.ts
// 볼 점유 유형(src/game/nba/ball.ts)의 확인. 엔진은 이 값을 쓰지 않으므로 경기는 돌리지 않는다 (NBA_PLAN 5.1절).
//   1) 모든 명세에 [볼 점유 필요도, 오프볼 가치]가 0~1로 들어 있다
//   2) 유형의 분포가 한쪽으로 쏠리지 않는다: 독점형은 드물고, 간결형·오프볼형이 절반을 넘는다
//   3) 손으로 매긴 선수들이 한 칸 안에 든다
//   4) 이름난 짜임이 생각한 대로 읽힌다 (주도형이 셋 모인 팀은 '너무 많다', 주도형 하나에 슈터들은 '알맞다')
import '../lib/real-world.ts'; // 실제 팩의 세계를 연다 (HOOP_PACK으로 다른 팩)
import { DRAFT_CLASSES } from '../../data-real/draft-classes.ts';
import { ROSTERS_1984 } from '../../data-real/rosters-1984.ts';
import { BALL, BALL_TYPE_LABEL, ballLabel, ballType, lineupBall, type BallState, type BallType } from '../../src/game/nba/ball.ts';

const specs = [...ROSTERS_1984, ...Object.values(DRAFT_CLASSES).flatMap((d) => d.prospects)];
const byId = new Map(specs.map((s) => [s.id, s]));
let failed = 0;
const check = (ok: boolean, text: string) => { console.log(`${ok ? '통과' : '실패'}  ${text}`); if (!ok) failed++; };

// 1)
const bad = specs.filter((s) => !s.ball || s.ball.some((v) => !(v >= 0 && v <= 1)));
check(bad.length === 0, `명세 ${specs.length}명 모두에 값이 있다 (없거나 범위 밖 ${bad.length}명)`);

// 2) 전성기 80 이상(올스타급)과 전체
const ORDER: BallType[] = BALL.types.map(([t]) => t);
const share = (list: typeof specs) => ORDER.map((t) => list.filter((s) => ballType(s) === t).length / list.length);
const all = share(specs), stars = share(specs.filter((s) => s.peak >= 80));
const fmt = (xs: number[]) => ORDER.map((t, i) => `${BALL_TYPE_LABEL[t]} ${(100 * xs[i]).toFixed(0)}%`).join(' · ');
console.log(`      전체: ${fmt(all)}`);
console.log(`      전성기 80 이상 ${specs.filter((s) => s.peak >= 80).length}명: ${fmt(stars)}`);
check(all[0] < 0.03 && all[3] + all[4] > 0.5, '전체에서 독점형은 3% 아래, 간결형·오프볼형이 절반을 넘는다');
check(stars[0] + stars[1] > all[0] + all[1], '스타일수록 주도하는 선수가 많다');

// 3) 손으로 매긴 등급 (5 독점형 ~ 1 오프볼형). 어긋나도 한 칸까지
const HAND: [string, number][] = [
  ['hardeja01', 5], ['doncilu01', 5], ['westbru01', 5], ['youngtr01', 5], ['jamesle01', 4], ['jordami01', 4], ['bryanko01', 4], ['paulch01', 4],
  ['birdla01', 3], ['duranke01', 3], ['jokicni01', 3], ['duncati01', 3], ['malonka01', 3], ['pippesc01', 2], ['millere01', 2], ['boshch01', 2],
  ['thompkl01', 1], ['rodmade01', 1],
];
const grade = (id: string) => 5 - ORDER.indexOf(ballType(byId.get(id)!));
const off = HAND.filter(([id]) => byId.has(id)).map(([id, g]) => ({ id, g, got: grade(id) }));
console.log('      ' + off.map((x) => `${byId.get(x.id)!.name.kr} ${ballLabel(byId.get(x.id)!)}`).join(', '));
check(off.every((x) => Math.abs(x.g - x.got) <= 1), `손으로 매긴 ${off.length}명이 한 칸 안에 든다 (벗어난 선수: ${off.filter((x) => Math.abs(x.g - x.got) > 1).map((x) => x.id).join(', ') || '없음'})`);
check(off.filter((x) => x.g === x.got).length >= 0.6 * off.length, `그 가운데 ${off.filter((x) => x.g === x.got).length}명은 같은 칸이다 (60% 이상)`);

// 4) 이름난 짜임
const LINEUPS: [string, string[], BallState[]][] = [
  ['2021-22 레이커스 (웨스트브룩·르브론·데이비스)', ['westbru01', 'jamesle01', 'davisan02', 'anthoca01', 'monkma01'], ['crowded']],
  ['2019-20 휴스턴 (하든·웨스트브룩)', ['hardeja01', 'westbru01', 'gordoer01', 'tuckepj01', 'covinro01'], ['crowded']],
  ['2010-11 마이애미 (르브론·웨이드·보쉬)', ['jamesle01', 'wadedw01', 'boshch01', 'chalmma01', 'anthojo01'], ['crowded', 'tight']],
  ['2016-17 골든스테이트 (커리·듀랜트·클레이·그린)', ['curryst01', 'duranke01', 'thompkl01', 'greendr01', 'pachuza01'], ['ok']],
  ['1995-96 시카고 (조던·피펜·로드맨)', ['jordami01', 'pippesc01', 'rodmade01', 'harpero01', 'longllu01'], ['ok']],
  ['2007-08 보스턴 (피어스·가넷·앨런)', ['piercpa01', 'garneke01', 'allenra02', 'rondora01', 'perkike01'], ['ok']],
  ['1985-86 보스턴 (버드·맥헤일·패리시)', ['birdla01', 'mchalke01', 'parisro01', 'johnsde01', 'aingeda01'], ['ok']],
];
for (const [name, ids, want] of LINEUPS) {
  const five = ids.map((id) => byId.get(id)).filter((s) => s != null);
  const r = lineupBall(five);
  check(five.length === 5 && want.includes(r.state), `${name}: 상위 셋의 합 ${r.top3.toFixed(2)}, '${r.text}'${five.length < 5 ? ` (명세 없는 선수 ${ids.filter((id) => !byId.has(id)).join(', ')})` : ''}`);
}
// 1984-85 개막 로스터: 구단마다 수준(level) 상위 다섯
const states: Record<BallState, number> = { lack: 0, ok: 0, tight: 0, crowded: 0 };
for (const team of new Set(ROSTERS_1984.map((s) => s.teamId))) states[lineupBall(ROSTERS_1984.filter((s) => s.teamId === team).sort((a, b) => b.level - a.level).slice(0, 5)).state]++;
console.log(`      1984-85 개막 23구단의 상위 다섯: 부족 ${states.lack} · 알맞음 ${states.ok} · 조금 많음 ${states.tight} · 너무 많음 ${states.crowded}`);
check(states.crowded <= 2 && states.ok >= 12, '개막 구단 대부분은 알맞고, 너무 많은 구단은 둘 아래다');

console.log(failed ? `\n${failed}개 실패` : '\n모두 통과');
process.exit(failed ? 1 : 0);
