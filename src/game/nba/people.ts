// 선수의 사람다움 (docs/NBA_PLAN.md 9절): 성격, 사기, 그리고 감독이 결정을 내려야 하는 사건.
// 고교 판 team/people.ts(커밋 59a5603)의 틀과 사기 식을 옮기고, 사건 내용을 NBA에 맞게 바꿨다.
//
//   성격(trait)  데이터의 실존 선수가 가진다 (없으면 꾸준함으로 본다). 경기(승부사), 성장(노력파·게으름·천재형), 몸(강철 체력)에는
//                이미 쓰고, 여기서는 사기와 사건의 반응이 갈린다.
//   사기(morale) 0~100, 60이 보통. 우리 구단 선수만 오르내린다 (AI 구단은 늘 보통). 경기력에 쓴다 (match/engine.ts moraleForm:
//                사기 40 차이당 ±2%). 고교 판은 훈련 효율에도 썼지만, NBA 판의 성장은 시즌이 끝날 때 한꺼번에 정해져 뺐다.
//   사건(event)  정규 시즌의 날이 끝난 밤에 가끔 생겨 다음 날 아침 감독에게 온다. 화면은 고르기 전에는 다음 날로 넘기지 않는다.
//                고르지 않고 하루를 넘기면(화면 밖의 스크립트) 무난한 쪽(safe)을 고른 것으로 한다.
//
// 결정이 성장에 주는 몫은 이번 시즌의 육성 배율에 더해 두었다가(extraDev) 시즌이 끝날 때 성장에 쓴다 (aging.ts devFactor).
// 4단계의 사건: 계약 연장 요청(합의하면 시즌이 끝날 때 그 조건으로 남는다, league.ts offseason), 트레이드 요구(마감까지 트레이드하겠다고
// 약속하면 keepPromise가 지켰는지 본다), 구단주의 압박(목표를 약속하면 owner.ts reviewSeason이 지켰는지 본다).
// 사건을 뽑고 푸는 난수는 리그의 난수 흐름과 따로 시드·시즌·날에서 만든다: 사건이 생겨도 리그의 다른 일은 바뀌지 않는다.
import { makeRng, type Rng } from '../rng.ts';
import { ovrOf } from './player.ts';
import { appeal, askNextOf, leaveChance, maxYears, PAY, payroll, restrictedFa } from './contracts.ts';
import { winPct } from './playoffs.ts';
import { capOf } from './rules.ts';
import { budgetOf, TRADE } from './trade.ts';
import { gamesPlayed, GOAL_LABEL, goalStatus, OWNER } from './owner.ts';
import type { TraitKey } from '../types.ts';
import type { CareerEvent, EventKey, NbaCareer, NbaPlayer, NbaTeam, Record82, TrainingIntensity } from './types.ts';

export const MORALE = {
  base: 60, // 보통 사기. 이 값일 때 경기력 보정이 0이다
  drift: 0.04, // 하루에 보통 사기 쪽으로 돌아가는 비율
  win: 3, loss: -3, // 반반인 경기의 승패. 82경기라 정규 시즌은 배율 1이고, 플레이오프는 고교 판 공식전처럼 크게
  playoffMult: 1.7,
  // 이길 확률의 예상: P = 1/(1+exp(-(±home + perOvr × (우리 전력 - 상대 전력)))), 전력은 상위 8명 종합 평균.
  // AI 리그 3시드 × 3시즌 8487경기에 맞췄다 (전력 차 0이면 홈 63%, 6이면 79%)
  expect: { home: 0.52, perOvr: 0.138 },
  played: 0.25, // 10분 이상 뛰었다 (고교 판 0.5. 82경기라 반으로)
  // 다치지 않았는데 한 번도 못 뛰었다. 로스터 상위 rotation명(종합 순)은 뛸 줄 알았으니 속상하고, 그 아래는 덜하다.
  // 베테랑(경력 veteranExp년 이상)과 주전급(상위 5명)은 두 배로 속상하다 (고교 판의 '3학년이 공식전에 못 뛰면')
  dnp: { rotation: -2, deep: -0.5, rotationSize: 10, veteranExp: 8, proudMult: 2 },
  // 우리 경기가 없는 날의 훈련 강도 (고교 판은 거의 날마다 훈련이라 -1.5·+0.5였다. 경기 사이의 날만 세므로 조금 줄였다)
  offDay: { light: 0.3, normal: 0, hard: -0.6 } as Record<TrainingIntensity, number>,
  eventChance: 0.08, // 정규 시즌의 날 밤에 사건이 생길 확률 (한 시즌 160일쯤에 열 번 안팎)
  eventCooldown: 4, // 사건 사이의 최소 간격(일)
  extraDevMax: 0.15, // 한 시즌에 결정으로 더할 수 있는 육성 배율의 합
};

export const TRAITS: Record<TraitKey, { label: string; info: string }> = {
  steady: { label: '꾸준함', info: '특별한 기복 없이 꾸준합니다.' },
  worker: { label: '노력파', info: '성장 +8%. 강한 훈련에도 사기가 떨어지지 않습니다.' },
  genius: { label: '천재형', info: '성장 +4%. 무엇이든 빨리 익힙니다.' },
  clutch: { label: '승부사', info: '4쿼터 막판 접전에서 능력이 5% 오릅니다.' },
  moody: { label: '기분파', info: '사기가 남들보다 두 배로 오르내립니다.' },
  leader: { label: '리더', info: '주전으로 뛰면 패배 뒤 팀 사기 하락이 절반으로 줄고, 갈등을 잘 풉니다.' },
  lazy: { label: '게으름', info: '성장 -10%. 강한 훈련을 특히 싫어합니다.' },
  ironman: { label: '강철 체력', info: '컨디션 소모 -20%, 부상 확률 절반, 하락이 느립니다.' },
};

export const traitOf = (p: Pick<NbaPlayer, 'trait'>): TraitKey => p.trait ?? 'steady';
export const moraleOf = (p: Pick<NbaPlayer, 'morale'>) => p.morale ?? MORALE.base;
export const teamMorale = (team: NbaTeam) => team.players.reduce((s, p) => s + moraleOf(p), 0) / Math.max(1, team.players.length);
export const moraleLabel = (m: number) => (m >= 80 ? '최고' : m >= 68 ? '좋음' : m >= 52 ? '보통' : m >= 38 ? '가라앉음' : '바닥');
export const moraleTone = (m: number) => (m >= 68 ? 'good' : m < 52 ? 'bad' : '');
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const jong = (w: string) => { const k = w.charCodeAt(w.length - 1) - 0xac00; return k >= 0 && k < 11172 ? k % 28 : 0; };
const josa = (w: string, withJong: string, without: string) => `${w}${jong(w) ? withJong : without}`;
const roOf = (w: string) => (jong(w) && jong(w) !== 8 ? '으로' : '로'); // 붙일 조사만 (ㄹ 받침도 '로')

export function addMorale(p: NbaPlayer, delta: number) {
  p.morale = clamp(moraleOf(p) + delta * (traitOf(p) === 'moody' ? 2 : 1), 0, 100);
}

// 결정이 이번 시즌 성장에 더하는 몫 (시즌 합 extraDevMax까지)
function addDev(p: NbaPlayer, x: number) { p.extraDev = Math.min(MORALE.extraDevMax, (p.extraDev ?? 0) + x); }

// 결장 사유가 부상이 아닌 날 (감독이 쉬게 했다, 출전 정지). 다음 우리 경기가 끝날 때까지 뛰지 않는다
export const ABSENCE = { rest: '휴식', ban: '출전 정지' } as const;
export const outLabel = (p: Pick<NbaPlayer, 'injuredDays' | 'absence'>) => (p.injuredDays > 0 ? `${p.absence ? ABSENCE[p.absence] : '부상'} ${p.injuredDays}일` : '');

// ---------- 사기의 변화 (우리 구단) ----------

// 로스터 자리: 다치지 않은 선수 가운데 종합 순
const healthyRank = (team: NbaTeam) => [...team.players].filter((p) => !p.injuredDays).sort((a, b) => ovrOf(b) - ovrOf(a));

// 이길 확률의 예상. gap = 우리 전력 - 상대 전력
export const winExpect = (gap: number, home: boolean) => 1 / (1 + Math.exp(-((home ? 1 : -1) * MORALE.expect.home + MORALE.expect.perOvr * gap)));

// secOf: 선수 id -> 뛴 시간(초). expect: 이길 확률의 예상 (winExpect). playoff: 플레이오프 경기
export function moraleAfterGame(team: NbaTeam, secOf: Map<string, number>, won: boolean, playoff: boolean, expect: number) {
  const mult = playoff ? MORALE.playoffMult : 1;
  const ranked = healthyRank(team);
  const leader = ranked.slice(0, 5).some((p) => traitOf(p) === 'leader');
  // 기대와 견준 결과만 사기를 움직인다: 반반인 경기는 승패에 ±3, 이길 만한 상대를 이긴 것과 질 만한 상대에게 진 것은 조금,
  // 강한 상대를 잡거나 약한 상대에게 지면 크게. 예상이 맞으면 한 시즌의 합은 0이다 (강팀이든 약팀이든 이기는 만큼 이기면 사기는 보통).
  // 고교 판은 전력 차를 곧게 잘라 썼는데, NBA 판에서는 강팀이 예상만큼 이겨도 사기가 가라앉았다 (54승 보스턴 46)
  let result = (won ? MORALE.win * 2 * (1 - expect) : MORALE.loss * 2 * expect) * mult;
  if (!won && leader) result /= 2;
  const D = MORALE.dnp;
  ranked.forEach((p, i) => {
    const sec = secOf.get(p.id) ?? 0;
    addMorale(p, result);
    if (sec >= 600) addMorale(p, MORALE.played);
    else if (sec === 0) addMorale(p, (i < D.rotationSize ? D.rotation : D.deep) * (p.exp >= D.veteranExp || i < 5 ? D.proudMult : 1));
  });
}

// 밤사이: 사기는 보통 쪽으로 조금씩 돌아간다 (사기가 있는 선수 모두. 우리 구단을 떠난 선수도 보통으로 돌아간다)
export function moraleDrift(players: NbaPlayer[]) {
  for (const p of players) if (p.morale !== undefined) p.morale = p.morale + (MORALE.base - p.morale) * MORALE.drift;
}

// 우리 경기가 없는 날의 훈련
export function moraleOffDay(team: NbaTeam) {
  const d = MORALE.offDay[team.training];
  if (!d) return;
  for (const p of team.players) {
    if (p.injuredDays) continue;
    const t = traitOf(p);
    addMorale(p, d < 0 && t === 'worker' ? 0 : d < 0 && t === 'lazy' ? d * 2 : d);
  }
}

// ---------- 사건 ----------

interface EventCtx { c: NbaCareer; team: NbaTeam; a: NbaPlayer; b: NbaPlayer | null; rng: Rng; out: string[] }
type Scene = Omit<EventCtx, 'rng' | 'out'>;
// hint: 함수면 그날의 형편(연봉, 확률)을 넣어 쓴다
interface EventOption { label: string; hint: string | ((x: Scene) => string); safe?: boolean; apply: (x: EventCtx) => void }
interface EventDef {
  from: string;
  title: (a: NbaPlayer, b: NbaPlayer | null) => string;
  body: (x: Scene) => string[];
  // 이 사건의 주인공이 될 수 있는 선수 (b가 필요한 사건은 pickB도 준다)
  pickA: (team: NbaTeam, c: NbaCareer) => NbaPlayer[];
  pickB?: (team: NbaTeam, a: NbaPlayer) => NbaPlayer[];
  options: EventOption[]; // safe가 붙은 것이 무난한 쪽 (고르지 않고 넘기면 이것)
}

const starters = (team: NbaTeam) => healthyRank(team).slice(0, 5);
const benchOf = (team: NbaTeam) => healthyRank(team).slice(5);
const everyone = (x: EventCtx, f: (p: NbaPlayer) => void) => healthyRank(x.team).forEach(f);
const cond = (p: NbaPlayer, d: number) => { p.condition = clamp(p.condition + d, 0, 100); };
const young = (p: NbaPlayer) => p.age <= 27; // 아직 클 나이 (성장 몫이 뜻이 있다)
const mpg = (p: NbaPlayer) => (p.stats.gp ? Math.round(p.stats.sec / 60 / p.stats.gp) : 0);
// 다음 우리 경기가 끝날 때까지 뛰지 않는다 (오늘 경기가 있으면 오늘)
function sitOut(x: EventCtx, p: NbaPlayer, why: 'rest' | 'ban') {
  const me = x.team.id;
  const next = x.c.schedule.filter((f) => !f.score && f.day >= x.c.dayIndex && (f.home === me || f.away === me)).reduce((m, f) => Math.min(m, f.day), Infinity);
  const days = Number.isFinite(next) ? next - x.c.dayIndex + 1 : 1;
  if (p.injuredDays >= days) return;
  p.injuredDays = days;
  p.absence = why;
}
// ---------- 4단계의 사건: 계약 연장 요청, 트레이드 요구 ----------

export const DEAL = {
  // 연장을 요청하는 선수는 리그가 어림하는 시즌 끝의 요구 연봉(askNextOf)의 이만큼을 부른다 (시장에 나가지 않는 값).
  // 어림은 평균으로 맞으니(1.00) 평균 10% 비싸다. 곧 클 선수를 알아보는 감독에게는 싸고, 곧 꺾일 선수에게는 더 비싸다
  premium: 1.1,
  counter: 0.97, // 낮춰 부를 때의 연봉 (어림 대비. 선수가 부른 연봉의 88%쯤)
  top: 8, // 사건의 주인공이 되는 로스터 자리 (종합 순)
  unhappy: 42, // 사기가 이 아래인 선수는 트레이드를 요구한다
  losing: 0.4, losingGp: 15, // 또는 이만큼 치르고 승률이 이 아래인 팀의 상위 3명(27세 이상, 경력 3년 이상)
  notice: 5, // 마감까지 이만큼의 날이 남아야 트레이드를 요구한다 (트레이드할 시간)
  broken: -20, brokenTeam: -2, // 약속한 날까지 트레이드하지 못했을 때 그 선수와 나머지 선수의 사기
};
const pct = (x: number) => `${Math.round(x * 100)}%`;
const round4 = (x: number) => Math.round(x * 10000) / 10000;
// 금액: 캡 대비 -> 그 시즌의 달러 (components/shared/nba.ts money와 같은 표기)
const dollars = (season: number, share: number) => { const m = share * capOf(season); return m >= 10 ? `$${m.toFixed(1)}M` : `$${m.toFixed(2)}M`; };
const planOf = (c: NbaCareer) => (c.resign?.season === c.season ? c.resign.plan : {});
const recordOf = (c: NbaCareer, team: NbaTeam) => c.standings[team.id] as Record82 | undefined;
const pctOf = (c: NbaCareer, team: NbaTeam) => { const r = recordOf(c, team); return r && r.w + r.l ? winPct(r) : 0.5; };
// 트레이드 마감 날 (league.ts tradeDay(c, 'deadline')와 같다. 감독은 그 전날까지 트레이드한다)
const deadlineOf = (c: NbaCareer) => Math.round(c.schedule.reduce((m, f) => Math.max(m, f.day), 0) * TRADE.windowAt.deadline);
// 연장 요구: 시즌 끝 요구 연봉 어림의 premium배, 시즌이 끝날 때의 나이로 받을 수 있는 가장 긴 연수 (재계약의 연수 상한과 같다)
export const extensionTerms = (p: NbaPlayer) => ({ salary: Math.min(PAY.max, round4(askNextOf(p) * DEAL.premium)), years: maxYears(p.age + 1) });
const counterOf = (p: NbaPlayer) => Math.min(PAY.max, round4(askNextOf(p) * DEAL.counter));
// 연장해도 연봉 총액이 구단주가 허락하는 선 안이다 (재계약과 같은 셈: 지금 연봉 총액에서 그 선수의 연봉을 바꾼다)
const fitsBudget = (team: NbaTeam, p: NbaPlayer, salary: number) => payroll(team) - p.contract.salary + salary <= budgetOf(team);
// 합의한 연장은 선수의 계약에 붙는다 (contract.ext, 감독이 먼저 꺼내는 연장과 같다). 정해 둔 재계약은 지운다
function agree(c: NbaCareer, p: NbaPlayer, salary: number, years: number) {
  p.contract.ext = { salary, years };
  if (c.resign?.season === c.season) delete c.resign.plan[p.id];
}
// 낮춘 연봉을 받아들일 확률: 선수가 보는 구단의 매력(팀 성적·구단 수준·뛸 자리)과 사기
const counterChance = (c: NbaCareer, team: NbaTeam, p: NbaPlayer) => clamp(0.15 + 0.5 * appeal(team, pctOf(c, team), p) + (moraleOf(p) - MORALE.base) / 100, 0.1, 0.85);
const losing = (c: NbaCareer, team: NbaTeam) => { const r = recordOf(c, team); return !!r && r.w + r.l >= DEAL.losingGp && winPct(r) < DEAL.losing; };
// 남아 달라는 설득이 먹힐 확률: 팀 성적, 주전의 리더, 사기
const stayChance = (c: NbaCareer, team: NbaTeam, p: NbaPlayer) => {
  const led = starters(team).some((q) => q !== p && traitOf(q) === 'leader');
  return clamp(0.3 + (pctOf(c, team) - 0.45) + (led ? 0.15 : 0) + (moraleOf(p) - 45) / 100, 0.1, 0.7);
};

// 구단주의 압박: 신임을 바꾼다 (0~100)
const addTrust = (c: NbaCareer, d: number) => { c.trust = clamp((c.trust ?? OWNER.start) + d, 0, 100); };
const youngCore = (team: NbaTeam) => healthyRank(team).slice(0, 8).filter((p) => p.age <= OWNER.call.young).length;
// 앞날을 위한 시즌이라는 설득이 먹힐 확률: 상위 여덟 명 가운데 젊은 선수가 많을수록
const pleaChance = (team: NbaTeam) => clamp(0.1 + 0.12 * youngCore(team), 0.1, 0.65);

// 트레이드 약속: 그 선수가 우리 구단을 떠나면 지킨 것이고, 마감 날이 되어도 남아 있으면 어긴 것이다. 하루가 끝날 때마다 본다 (league.ts playDay)
export function keepPromise(c: NbaCareer) {
  const pr = c.promise;
  if (!pr || pr.done || pr.season !== c.season) return;
  const team = c.userTeamId ? c.teams[c.userTeamId] : null;
  const p = team?.players.find((x) => x.id === pr.id);
  if (!team || !p) { pr.done = 'kept'; return; }
  if (c.phase === 'regular' && c.dayIndex < pr.until) return;
  pr.done = 'broken';
  addMorale(p, DEAL.broken);
  for (const q of team.players) if (q !== p) addMorale(q, DEAL.brokenTeam);
}

// 구단의 옛 스타 (은퇴한 선수 가운데 이 구단에서 가장 오래 뛴 사람 중 전성기가 가장 높은 사람)
function legendOf(c: NbaCareer, teamId: string) {
  const ours = c.retired.filter((r) => r.teams.includes(teamId) && r.peakOvr >= 80);
  return ours.sort((a, b) => b.peakOvr - a.peakOvr)[0]?.name ?? null;
}

const EVENTS: Record<EventKey, EventDef> = {
  benchTalk: {
    from: '선수 면담',
    title: (a) => `${a.name}의 면담 요청`,
    body: ({ a }) => [`${a.name}(${a.age}세, 경력 ${a.exp}년)${jong(a.name) ? '이' : '가'} 찾아왔습니다. "감독님, 이대로는 안 됩니다. 저도 코트에서 뛰고 싶습니다."`, `이번 시즌 ${a.stats.gp}경기, 경기당 ${mpg(a)}분을 뛰었습니다.`],
    pickA: (team) => benchOf(team).filter((p) => moraleOf(p) < 55 && !(p.minutesPromise?.team === team.id && p.minutesPromise.fulfilled == null)),
    options: [
      { label: '출전 시간을 늘려 주겠다고 약속한다', hint: '다음 정규 시즌 출전 가능 5경기에서 총 60분을 약속합니다. 어기면 사기와 잔류 의사가 떨어집니다.', apply: (x) => { x.a.minutesPromise = { team: x.team.id, games: 0, seconds: 0 }; addMorale(x.a, 6); x.out.push(`${x.a.name}의 표정이 밝아졌습니다.`); } },
      { label: '연습에서 실력으로 증명하라고 한다', hint: '노력파·승부사에게는 자극이 되어 이번 시즌 성장에 더해지지만, 다른 선수는 상처받습니다.', apply: (x) => {
        const t = traitOf(x.a);
        if (t === 'worker' || t === 'clutch') { addMorale(x.a, 5); addDev(x.a, 0.05); x.out.push(`${josa(x.a.name, '이', '가')} 이를 악물고 훈련에 매달립니다. 이번 시즌 성장에 더해집니다.`); }
        else { addMorale(x.a, -7); x.out.push(`${josa(x.a.name, '은', '는')} 말없이 고개를 숙이고 나갔습니다.`); }
      } },
      { label: '팀 사정을 차분히 설명한다', hint: '무난합니다.', safe: true, apply: (x) => { addMorale(x.a, 3); x.out.push(`${josa(x.a.name, '은', '는')} 수긍하고 돌아갔습니다.`); } },
    ],
  },
  extraWork: {
    from: '훈련장',
    title: (a) => `${a.name}의 경기 후 개인 훈련`,
    body: ({ a }) => [`경기가 끝난 밤에도 ${josa(a.name, '이', '가')} 훈련장에 남아 혼자 슛을 던지고 있습니다. 다음 경기까지 몸이 버틸지 걱정입니다.`],
    pickA: (team) => healthyRank(team).filter((p) => young(p) && p.condition >= 60),
    options: [
      { label: '훈련장 문을 열어 두라고 한다', hint: '이번 시즌 성장에 더해지지만 컨디션이 떨어집니다. 노력파는 더 큽니다.', apply: (x) => { addDev(x.a, traitOf(x.a) === 'worker' ? 0.08 : 0.05); cond(x.a, -12); addMorale(x.a, 4); x.out.push(`${josa(x.a.name, '은', '는')} 밤늦게까지 슛을 던졌습니다. 이번 시즌 성장에 더해집니다.`); } },
      { label: '코치를 붙여 약점을 봐 준다', hint: '성장에 조금 더해지고 사기가 오릅니다. 컨디션 소모는 적습니다.', apply: (x) => { addDev(x.a, 0.03); cond(x.a, -5); addMorale(x.a, 6); x.out.push(`코치와 함께 약점을 하나씩 짚었습니다.`); } },
      { label: '몸이 먼저라며 돌려보낸다', hint: '컨디션을 지킵니다. 노력파는 아쉬워합니다.', safe: true, apply: (x) => { cond(x.a, 6); addMorale(x.a, traitOf(x.a) === 'worker' ? -5 : -1); x.out.push(`${josa(x.a.name, '은', '는')} 아쉬운 얼굴로 공을 내려놓았습니다.`); } },
    ],
  },
  quarrel: {
    from: '라커룸',
    title: (a, b) => `${josa(a.name, '과', '와')} ${b!.name}의 충돌`,
    body: ({ a, b }) => [`경기가 끝난 라커룸에서 ${josa(a.name, '과', '와')} ${josa(b!.name, '이', '가')} 슛 선택을 두고 언성을 높였습니다. 다른 선수들이 눈치를 보고 있습니다.`],
    pickA: (team) => starters(team),
    pickB: (team, a) => healthyRank(team).slice(0, 8).filter((p) => p !== a),
    options: [
      { label: '둘을 불러 끝까지 이야기하게 한다', hint: '둘 다 풀립니다. 주전에 리더가 있으면 효과가 큽니다.', safe: true, apply: (x) => {
        const led = starters(x.team).some((p) => traitOf(p) === 'leader');
        addMorale(x.a, led ? 8 : 4); addMorale(x.b!, led ? 8 : 4);
        x.out.push(led ? '리더가 나서서 둘을 화해시켰습니다. 라커룸 분위기가 오히려 좋아졌습니다.' : '어색하지만 일단 악수는 했습니다.');
      } },
      { label: '연습에서 맞붙여 풀게 한다', hint: '둘 다 지치지만 이번 시즌 성장에 조금 더해집니다. 기분파가 끼어 있으면 감정이 남습니다.', apply: (x) => {
        for (const p of [x.a, x.b!]) { addDev(p, 0.02); cond(p, -8); addMorale(p, traitOf(p) === 'moody' ? -4 : 2); }
        x.out.push('둘은 땀범벅이 될 때까지 맞붙었습니다.');
      } },
      { label: '모른 척한다', hint: '시간이 해결해 주길 기다립니다.', apply: (x) => { addMorale(x.a, -4); addMorale(x.b!, -4); everyone(x, (p) => addMorale(p, -1)); x.out.push('며칠 동안 라커룸이 서먹했습니다.'); } },
    ],
  },
  media: {
    from: '홍보팀',
    title: (a) => `${a.name}에게 광고 촬영 제안`,
    body: ({ a }) => [`지역 방송사와 신발 회사가 ${josa(a.name, '을', '를')} 광고에 쓰고 싶다고 합니다. 촬영은 하루 종일 걸려 다음 경기 준비에 영향을 줍니다.`],
    pickA: (team) => healthyRank(team).slice(0, 3),
    options: [
      { label: '촬영을 허락한다', hint: '선수의 사기와 구단 수준이 조금 오르지만 컨디션이 떨어집니다.', apply: (x) => { addMorale(x.a, 6); cond(x.a, -10); x.team.prestige = Math.min(100, x.team.prestige + 0.5); x.out.push(`${x.a.name}의 광고가 지역 방송을 탔습니다. 구단의 인기가 조금 올랐습니다.`); } },
      { label: '시즌 중에는 경기에 집중하자고 거절한다', hint: '컨디션을 지킵니다. 선수는 조금 아쉬워합니다.', safe: true, apply: (x) => { addMorale(x.a, -3); x.out.push(`${josa(x.a.name, '은', '는')} 아쉽지만 받아들였습니다.`); } },
      { label: '구단 행사로 바꿔 선수단 모두 참여하게 한다', hint: '선수단 전체의 사기가 오르지만 모두 조금 지칩니다.', apply: (x) => { everyone(x, (p) => { addMorale(p, 3); cond(p, -4); }); x.out.push('선수단이 함께 팬 행사에 나섰습니다.'); } },
    ],
  },
  legend: {
    from: '구단 프런트',
    title: () => '구단 레전드의 방문',
    body: ({ c, team }) => { const who = legendOf(c, team.id); return [`${who ? `구단의 레전드 ${josa(who, '이', '가')}` : '구단의 옛 스타가'} 훈련장을 찾았습니다. 후배들에게 뭐든 도와주고 싶다고 합니다.`]; },
    pickA: (team) => healthyRank(team),
    options: [
      { label: '같이 뛰며 한 수 가르쳐 달라고 한다', hint: '젊은 선수들의 이번 시즌 성장에 조금 더해지고, 모두 조금 지칩니다.', apply: (x) => { everyone(x, (p) => { if (young(p)) addDev(p, 0.02); cond(p, -5); }); x.out.push('젊은 선수들이 레전드의 몸싸움과 슛 요령을 직접 겪었습니다. 이번 시즌 성장에 더해집니다.'); } },
      { label: '경험담을 들려 달라고 한다', hint: '선수단 전체의 사기가 오릅니다.', safe: true, apply: (x) => { everyone(x, (p) => addMorale(p, 5)); x.out.push('우승 시절 이야기에 선수들의 눈이 반짝였습니다.'); } },
    ],
  },
  slump: {
    from: '코치진',
    title: (a) => `${a.name}의 슬럼프`,
    body: ({ a }) => [`${josa(a.name, '이', '가')} 요즘 슛 감각을 잃었습니다. 연습에서도 공이 림을 외면하고, 본인도 초조해하는 기색입니다.`],
    pickA: (team) => starters(team),
    options: [
      { label: '될 때까지 특훈을 시킨다', hint: '성공하면 감을 되찾아 사기가 크게 오릅니다. 실패하면 더 깊이 빠집니다. 지칩니다.', apply: (x) => {
        cond(x.a, -12);
        if (x.rng.chance(traitOf(x.a) === 'worker' ? 0.8 : 0.55)) { addMorale(x.a, 10); x.out.push(`${josa(x.a.name, '이', '가')} 감을 되찾았습니다.`); }
        else { addMorale(x.a, -8); x.out.push(`${josa(x.a.name, '은', '는')} 끝내 감을 찾지 못하고 훈련장을 나섰습니다.`); }
      } },
      { label: '훈련을 쉬게 한다', hint: '경기에는 나갑니다. 컨디션과 사기가 회복됩니다.', apply: (x) => { cond(x.a, 15); addMorale(x.a, 5); x.out.push(`${josa(x.a.name, '은', '는')} 하루 푹 쉬고 돌아왔습니다.`); } },
      { label: '믿는다는 말만 건넨다', hint: '대부분에게는 힘이 되지만, 기분파는 방치로 느낍니다.', safe: true, apply: (x) => {
        const moody = traitOf(x.a) === 'moody';
        x.a.morale = clamp(moraleOf(x.a) + (moody ? -6 : 4), 0, 100);
        x.out.push(moody ? `${josa(x.a.name, '은', '는')} 건성으로 대답했습니다.` : `${josa(x.a.name, '이', '가')} 고개를 끄덕였습니다.`);
      } },
    ],
  },
  rookie: {
    from: '코치진',
    title: (a) => `신인 ${a.name}의 적응`,
    body: ({ a }) => [`신인 ${josa(a.name, '이', '가')} 프로 무대의 속도와 몸싸움에 좀처럼 적응하지 못하고 있습니다. 여든두 경기의 일정에 벌써 지친 기색입니다.`],
    pickA: (team) => healthyRank(team).filter((p) => p.exp === 0),
    options: [
      { label: '베테랑을 멘토로 붙인다', hint: '신인의 사기가 오르고 이번 시즌 성장에 조금 더해집니다. 경력 8년 이상의 베테랑이 있어야 합니다.', apply: (x) => {
        const mentor = healthyRank(x.team).filter((p) => p !== x.a && p.exp >= MORALE.dnp.veteranExp)[0];
        if (!mentor) { addMorale(x.a, 3); x.out.push('멘토로 붙일 베테랑이 없어 코치가 대신 맡았습니다.'); return; }
        addMorale(x.a, 7); addDev(x.a, 0.03); addMorale(mentor, traitOf(mentor) === 'leader' ? 4 : 2);
        x.out.push(`${josa(mentor.name, '이', '가')} ${josa(x.a.name, '을', '를')} 살뜰히 챙기기 시작했습니다.`);
      } },
      { label: '웨이트 트레이닝부터 다시 시킨다', hint: '이번 시즌 성장에 더해지지만 지칩니다. 게으른 선수는 반발합니다.', apply: (x) => { addDev(x.a, 0.04); cond(x.a, -10); addMorale(x.a, traitOf(x.a) === 'lazy' ? -8 : -1); x.out.push(`${josa(x.a.name, '은', '는')} 웨이트장에서 땀을 쏟았습니다.`); } },
      { label: '알아서 적응하게 둔다', hint: '아무 일도 일어나지 않을 수 있습니다.', safe: true, apply: (x) => { addMorale(x.a, x.rng.chance(0.5) ? -4 : 2); x.out.push(`${josa(x.a.name, '은', '는')} 혼자서 방법을 찾고 있습니다.`); } },
    ],
  },
  ache: {
    from: '의료진',
    title: (a) => `${a.name}의 무릎이 좋지 않습니다`,
    body: ({ a }) => [`${josa(a.name, '이', '가')} 훈련 중에 무릎을 자꾸 만집니다. 큰 부상은 아니지만 무리하면 탈이 날 수 있다고 합니다.`],
    pickA: (team) => healthyRank(team).slice(0, 8), // 컨디션은 밤사이 거의 다 돌아와 컨디션으로 고르면 좀처럼 생기지 않는다
    options: [
      { label: '다음 경기를 쉬게 한다', hint: '다음 경기에 빠지고 컨디션을 회복합니다.', safe: true, apply: (x) => { sitOut(x, x.a, 'rest'); cond(x.a, 20); x.out.push(`${josa(x.a.name, '은', '는')} 다음 경기를 쉬며 치료에 전념합니다.`); } },
      { label: '테이핑을 하고 뛰게 한다', hint: '경기에 나가지만, 30% 확률로 1~3주 부상을 입습니다. 강철 체력이면 덜합니다.', apply: (x) => {
        if (x.rng.chance(traitOf(x.a) === 'ironman' ? 0.12 : 0.3)) { x.a.injuredDays = x.rng.int(7, 21); delete x.a.absence; addMorale(x.a, -5); x.out.push(`${josa(x.a.name, '이', '가')} 결국 무릎을 다쳤습니다. ${x.a.injuredDays}일 결장합니다.`); }
        else { addMorale(x.a, 2); x.out.push(`${josa(x.a.name, '은', '는')} 별 탈 없이 훈련을 마쳤습니다.`); }
      } },
    ],
  },
  late: {
    from: '코치진',
    title: (a) => `${a.name}의 무단 지각`,
    body: ({ a, team }) => [a.lateWarning === team.id ? a.name + ' 선수가 지난 면담에서 한 약속을 어기고 또 지각했습니다.' : `${josa(a.name, '이', '가')} 팀 훈련에 늦었습니다.`],
    pickA: (team) => { const lazy = healthyRank(team).filter((p) => traitOf(p) === 'lazy'); return lazy.length ? lazy : healthyRank(team).filter((p) => moraleOf(p) < 50); },
    options: [
      { label: '벌금을 물리고 다음 경기 출전을 정지한다', hint: '본인의 사기는 크게 떨어지지만 팀의 기강이 섭니다.', apply: (x) => { sitOut(x, x.a, 'ban'); addMorale(x.a, -8); everyone(x, (p) => { if (p !== x.a) addMorale(p, 2); }); x.out.push(`${josa(x.a.name, '은', '는')} 다음 경기에 나오지 못합니다. 선수들이 훈련에 임하는 태도가 달라졌습니다.`); } },
      { label: '벌금만 물린다', hint: '본인의 사기가 조금 떨어지고, 기강은 그대로입니다.', safe: true, apply: (x) => { addMorale(x.a, -4); everyone(x, (p) => { if (p !== x.a) addMorale(p, 1); }); x.out.push(`${josa(x.a.name, '은', '는')} 벌금을 내고 고개를 숙였습니다.`); } },
      { label: '따로 불러 사정을 듣는다', hint: '사기가 오릅니다. 다만 다른 선수들이 봐준다고 느낄 수 있습니다.', apply: (x) => { const repeat = x.a.lateWarning === x.team.id; x.a.lateWarning = x.team.id;
        addMorale(x.a, repeat ? 1 : 6); everyone(x, (p) => { if (p !== x.a) addMorale(p, repeat ? -3 : -1); });
        if (repeat) x.out.push('거듭된 선처로 동료들의 불만이 커졌습니다.'); x.out.push(`${josa(x.a.name, '은', '는')} 다시는 늦지 않겠다고 약속했습니다.`); } },
    ],
  },
  extension: {
    from: '에이전트',
    title: (a) => `${a.name}의 계약 연장 요청`,
    body: ({ c, team, a }) => {
      const t = extensionTerms(a), next = c.season + 1;
      const stay = restrictedFa(a, next) ? '제한적 FA라 시즌이 끝나고 붙잡아도 남습니다.' : `연장하지 않고 시즌이 끝나 붙잡으면 남을 확률은 지금 성적으로 ${pct(1 - leaveChance(team, recordOf(c, team), a, next))}입니다.`;
      return [
        `${a.name}의 에이전트가 찾아왔습니다. "이번 시즌이 끝나면 계약이 끝납니다. 지금 연장해 주면 시장에 나가지 않겠습니다."`,
        `요구: ${t.years}년, 연봉 ${dollars(next, t.salary)}. 지금 연봉은 ${dollars(c.season, a.contract.salary)}이고, 시즌이 끝나면 부를 연봉을 리그는 ${dollars(next, askNextOf(a))}쯤으로 봅니다. ${stay}`,
      ];
    },
    pickA: (team, c) => healthyRank(team).slice(0, DEAL.top).filter((p) => {
      const d = planOf(c)[p.id];
      const talked = c.talks?.season === c.season && c.talks.tried.includes(p.id); // 감독이 이번 시즌에 먼저 꺼냈다 (league.ts talkExtension)
      return p.contract.years === 1 && p.exp >= 1 && !p.contract.ext && !talked && d?.keep !== false && fitsBudget(team, p, extensionTerms(p).salary);
    }),
    options: [
      { label: '요구대로 연장한다', hint: ({ c, a }) => { const t = extensionTerms(a); return `${t.years}년 ${dollars(c.season + 1, t.salary)}에 합의합니다. 시즌이 끝나면 시장에 나가지 않고 남습니다. 사기가 크게 오릅니다.`; }, apply: (x) => {
        const t = extensionTerms(x.a);
        agree(x.c, x.a, t.salary, t.years); addMorale(x.a, 10);
        x.out.push(`${josa(x.a.name, '과', '와')} ${t.years}년 연장에 합의했습니다. 다음 시즌부터 연봉 ${dollars(x.c.season + 1, t.salary)}입니다.`);
      } },
      { label: '연봉을 낮춰 다시 제안한다', hint: ({ c, team, a }) => `${dollars(c.season + 1, counterOf(a))}(부른 연봉의 ${pct(counterOf(a) / extensionTerms(a).salary)})에 같은 연수로 제안합니다. 받아들일 확률은 구단의 매력과 사기로 약 ${pct(counterChance(c, team, a))}입니다. 거절하면 서운해합니다.`, apply: (x) => {
        const t = extensionTerms(x.a), s = counterOf(x.a);
        if (x.rng.chance(counterChance(x.c, x.team, x.a))) { agree(x.c, x.a, s, t.years); addMorale(x.a, 4); x.out.push(`${josa(x.a.name, '이', '가')} 받아들였습니다. ${t.years}년, 다음 시즌부터 연봉 ${dollars(x.c.season + 1, s)}입니다.`); }
        else { addMorale(x.a, -6); x.out.push(`${josa(x.a.name, '은', '는')} 거절했습니다. "시즌이 끝나면 시장의 평가를 받아 보겠습니다."`); }
      } },
      { label: '시즌이 끝나고 이야기하자', hint: '지금은 정하지 않습니다. 재계약은 계약·FA 화면에서 정해 두거나 프런트에 맡깁니다. 선수는 조금 서운해합니다.', safe: true, apply: (x) => { addMorale(x.a, -3); x.out.push(`${josa(x.a.name, '은', '는')} 고개를 끄덕였지만 아쉬운 눈치입니다.`); } },
    ],
  },
  tradeRequest: {
    from: '에이전트',
    title: (a) => `${a.name}의 트레이드 요구`,
    body: ({ c, team, a }) => [
      `${a.name}의 에이전트가 트레이드를 요구했습니다. ${moraleOf(a) >= DEAL.unhappy ? '"우승을 다툴 수 있는 팀에서 뛰고 싶습니다. 이 팀에서는 시간이 없습니다."' : '"선수가 이 팀에서 더는 행복하지 않습니다. 새 출발이 필요합니다."'}`,
      `트레이드 마감까지 ${deadlineOf(c) - c.dayIndex}일 남았습니다. 계약은 ${a.contract.years}년 남았고 연봉은 ${dollars(c.season, a.contract.salary)}입니다.`,
    ],
    pickA: (team, c) => {
      if (c.dayIndex > deadlineOf(c) - DEAL.notice || c.promise?.season === c.season) return [];
      const lose = losing(c, team);
      return healthyRank(team).slice(0, DEAL.top).filter((p, i) => p.exp >= 3 && !p.contract.rookie && (moraleOf(p) < DEAL.unhappy || (lose && i < 3 && p.age >= 27)));
    },
    options: [
      { label: '마감 전까지 트레이드하겠다고 약속한다', hint: ({ c }) => `사기가 오릅니다. 마감(${deadlineOf(c) - c.dayIndex}일 뒤)까지 트레이드하지 못하면 크게 실망하고, 다른 선수들도 감독의 말을 덜 믿게 됩니다.`, apply: (x) => {
        addMorale(x.a, 8);
        x.c.promise = { id: x.a.id, name: x.a.name, season: x.c.season, until: deadlineOf(x.c) };
        x.out.push(`${josa(x.a.name, '은', '는')} 감독의 약속을 믿고 기다리기로 했습니다. 트레이드 화면에서 상대를 찾아보세요.`);
      } },
      { label: '남아 달라고 설득한다', hint: ({ c, team, a }) => `받아들이면(약 ${pct(stayChance(c, team, a))}) 요구를 거두고 사기가 오릅니다. 팀 성적이 좋거나 주전에 리더가 있으면 잘 먹힙니다. 아니면 더 서운해합니다.`, apply: (x) => {
        if (x.rng.chance(stayChance(x.c, x.team, x.a))) { addMorale(x.a, 10); x.out.push(`${josa(x.a.name, '이', '가')} 마음을 돌렸습니다. "한번 더 해 보겠습니다."`); }
        else { addMorale(x.a, -8); x.out.push(`${josa(x.a.name, '은', '는')} 설득을 듣지 않았습니다.`); }
      } },
      { label: '요구를 받아들이지 않는다', hint: '선수의 사기가 떨어집니다. 트레이드는 감독이 원할 때 합니다.', safe: true, apply: (x) => { addMorale(x.a, -10); x.out.push(`${josa(x.a.name, '은', '는')} 굳은 얼굴로 돌아갔습니다.`); } },
    ],
  },
  // 주인공(a)은 형식상 우리 구단의 가장 좋은 선수다. 화면은 이 사건에 선수의 상태를 붙이지 않는다
  ownerCall: {
    from: '구단주',
    title: () => '구단주의 전화',
    body: ({ c }) => {
      const r = c.standings[c.userTeamId!], s = goalStatus(c), g = c.goal;
      if (!r || !s || !g) return ['구단주가 직접 전화를 걸어 왔습니다. "성적이 이래서는 곤란합니다."'];
      return [
        `구단주가 직접 전화를 걸어 왔습니다. "${r.w}승 ${r.l}패, 콘퍼런스 ${s.rank}위입니다. 82경기로 치면 ${s.pace}승이에요. 올해 목표는 '${GOAL_LABEL[g.tier]}'${jong(GOAL_LABEL[g.tier]) ? '이었' : '였'}습니다. 어떻게 할 생각입니까?"`,
        `지금의 신임: ${Math.round(c.trust ?? OWNER.start)}`,
      ];
    },
    pickA: (team, c) => {
      const s = goalStatus(c), gp = gamesPlayed(c);
      if (c.ownerCall?.season === c.season || !c.goal || c.goal.tier < 1 || s?.tone !== 'bad' || gp < OWNER.call.from || gp > OWNER.call.to) return [];
      return healthyRank(team).slice(0, 1);
    },
    options: [
      { label: '목표를 꼭 이루겠다고 약속한다', hint: `신임이 ${OWNER.pledge.now} 오릅니다. 시즌이 끝나 목표에 못 미치면 평가에서 ${-OWNER.pledge.miss}이 더 깎입니다.`, apply: (x) => {
        addTrust(x.c, OWNER.pledge.now); x.c.ownerCall = { season: x.c.season, pledge: true };
        x.out.push(`"좋습니다. 그 말을 기억하겠습니다." 신임 +${OWNER.pledge.now}`);
      } },
      { label: '앞날을 위한 시즌이라고 설득한다', hint: ({ c, team }) => `받아들이면(약 ${pct(pleaChance(team))}) 목표가 한 단계 낮아집니다('${GOAL_LABEL[Math.max(0, (c.goal?.tier ?? 1) - 1)]}'). 아니면 신임이 5 깎입니다. 상위 여덟 명 가운데 ${OWNER.call.young}세 이하가 많을수록 잘 먹힙니다 (지금 ${youngCore(team)}명).`, apply: (x) => {
        x.c.ownerCall = { season: x.c.season };
        if (x.c.goal && x.c.goal.tier > 0 && x.rng.chance(pleaChance(x.team))) { x.c.goal = { ...x.c.goal, tier: x.c.goal.tier - 1 }; addTrust(x.c, -2); x.out.push(`"젊은 선수들을 믿어 보지요." 올해 목표가 '${GOAL_LABEL[x.c.goal.tier]}'${roOf(GOAL_LABEL[x.c.goal.tier])} 바뀌었습니다. 신임 -2`); }
        else { addTrust(x.c, -5); x.out.push('"변명으로 들립니다." 구단주는 목표를 바꾸지 않았습니다. 신임 -5'); }
      } },
      { label: '선수들을 다그치겠다고 한다', hint: '신임이 조금 오르지만, 선수단 전체의 사기가 떨어집니다.', apply: (x) => {
        x.c.ownerCall = { season: x.c.season }; addTrust(x.c, 2); everyone(x, (p) => addMorale(p, -3));
        x.out.push('감독이 라커룸에서 목소리를 높였습니다. 선수들의 표정이 굳었습니다. 신임 +2');
      } },
      { label: '묵묵히 듣는다', hint: '아무것도 바뀌지 않습니다.', safe: true, apply: (x) => { x.c.ownerCall = { season: x.c.season }; x.out.push('구단주는 할 말을 다 하고 전화를 끊었습니다.'); } },
    ],
  },
};

export const EVENT_KEYS = Object.keys(EVENTS) as EventKey[];
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const eventRng = (c: NbaCareer, what: string) => makeRng(hash(`${what}:${c.seed}:${c.season}:${c.dayIndex}`));

// 오늘 아침의 사건을 정한다 (없으면 null). 정규 시즌에만
export function rollEvent(c: NbaCareer): CareerEvent | null {
  const team = c.userTeamId ? c.teams[c.userTeamId] : null;
  if (!team || c.phase !== 'regular' || c.event) return null;
  if (!c.schedule.some((f) => !f.score && (f.home === team.id || f.away === team.id))) return null; // 우리 정규 시즌 경기가 끝났다
  const last = c.lastEvent?.season === c.season ? c.lastEvent : null;
  if (last && c.dayIndex - last.day < MORALE.eventCooldown) return null;
  const rng = eventRng(c, 'event');
  if (!rng.chance(MORALE.eventChance)) return null;
  for (let tries = 0; tries < 8; tries++) {
    const key = EVENT_KEYS[rng.int(0, EVENT_KEYS.length - 1)];
    if (key === last?.key) continue;
    const def = EVENTS[key];
    const as = def.pickA(team, c);
    if (!as.length) continue;
    const a = as[rng.int(0, as.length - 1)];
    const bs = def.pickB?.(team, a) ?? [];
    if (def.pickB && !bs.length) continue;
    return { key, a: a.id, b: def.pickB ? bs[rng.int(0, bs.length - 1)].id : undefined, day: c.dayIndex };
  }
  return null;
}

export interface EventView { key: EventKey; from: string; title: string; body: string[]; options: { label: string; hint: string; safe: boolean }[] }

function partsOf(c: NbaCareer, ev: CareerEvent) {
  const team = c.userTeamId ? c.teams[c.userTeamId] : null;
  const def = EVENTS[ev.key];
  const a = team?.players.find((p) => p.id === ev.a);
  const b = ev.b ? team?.players.find((p) => p.id === ev.b) ?? null : null;
  return team && def && a && (!ev.b || b) ? { team, def, a, b } : null;
}

// 화면에 보여 줄 사건 내용. 주인공이 구단을 떠났으면 null
export function describeEvent(c: NbaCareer, ev: CareerEvent): EventView | null {
  const x = partsOf(c, ev);
  if (!x) return null;
  const scene: Scene = { c, team: x.team, a: x.a, b: x.b };
  return {
    key: ev.key, from: x.def.from, title: x.def.title(x.a, x.b), body: x.def.body(scene),
    options: x.def.options.map((o) => ({ label: o.label, hint: typeof o.hint === 'function' ? o.hint(scene) : o.hint, safe: !!o.safe })),
  };
}

export const safeChoice = (key: EventKey) => Math.max(0, EVENTS[key].options.findIndex((o) => o.safe));

export interface EventOutcome extends EventView { chosen: string; result: string[]; day: number; season: number }

// 감독의 선택을 적용한다. 결과 문장을 돌려준다 (받은 소식에 남긴다). 주인공이 떠났으면 사건만 지우고 null
export function resolveEvent(c: NbaCareer, choice: number): EventOutcome | null {
  const ev = c.event;
  if (!ev) return null;
  const view = describeEvent(c, ev);
  const x = partsOf(c, ev);
  delete c.event;
  c.lastEvent = { season: c.season, day: ev.day, key: ev.key };
  if (!view || !x) return null;
  const option = x.def.options[choice] ?? x.def.options[safeChoice(ev.key)];
  const before = new Map(x.team.players.map((p) => [p, moraleOf(p)]));
  const ctx: EventCtx = { c, team: x.team, a: x.a, b: x.b, rng: eventRng(c, `resolve:${ev.key}:${choice}`), out: [] };
  option.apply(ctx);
  // 사기가 눈에 띄게 변한 선수를 덧붙인다
  const moved = x.team.players.map((p) => ({ p, d: Math.round(moraleOf(p) - before.get(p)!) })).filter((m) => Math.abs(m.d) >= 3);
  if (moved.length && moved.length <= 3) ctx.out.push(moved.map((m) => `${m.p.name} 사기 ${m.d > 0 ? '+' : ''}${m.d}`).join(' · '));
  else if (moved.length > 3) { const avg = Math.round(moved.reduce((s, m) => s + m.d, 0) / moved.length); ctx.out.push(`선수 ${moved.length}명의 사기 ${avg > 0 ? '+' : ''}${avg}`); }
  return { ...view, chosen: option.label, result: ctx.out, day: ev.day, season: c.season };
}
