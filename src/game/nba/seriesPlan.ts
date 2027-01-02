import { composites, denyOutlook } from '../match/engine.ts';
import type { BoxTeam, EnginePlayer, EngineTeam, Tactics } from '../types.ts';
import type { NbaCareer, Series } from './types.ts';
import { seriesOver } from './playoffs.ts';

export type Counter = 'switch' | 'drop' | 'deny';
export function scouting(box: BoxTeam) {
  const top = box.players.reduce((a, b) => a.pts >= b.pts ? a : b);
  const made = box.players.reduce((n, p) => n + p.tpm, 0);
  const attempts = box.players.reduce((n, p) => n + p.tpa, 0);
  const usage = box.players.filter(p => p.fga).map(({ id, fga, tpa }) => ({ id, fga, tpa }));
  const fga = usage.reduce((n, p) => n + p.fga, 0);
  const seconds = Object.fromEntries(box.players.filter(p => p.sec > 0).map(p => [p.id, p.sec]));
  return { seconds, possessions: box.possessions, starters: box.players.filter(p => p.starter).map(p => p.id), usage, fga, assists: top.ast, id: top.id, points: top.pts, made, attempts, score: box.score,
    coverage: box.coverage, response: box.response, shots: box.attempts };
}
// 직전 두 경기의 슛 점유율을 합친다. 다친 선수의 기록을 대체 선수에게 넘기지 않는다.
export function tendencies(last: ReturnType<typeof scouting>, prev?: ReturnType<typeof scouting>) {
  const total = last.fga + (prev?.fga ?? 0);
  if (!total) return;
  const players = last.usage ?? [];
  const old = prev?.usage ?? [];
  const ids = new Set([...players, ...old].map(p => p.id));
  return Object.fromEntries([...ids].map(id => {
    const lines = [...players, ...old].filter(p => p.id === id);
    const attempts = lines.reduce((n, p) => n + p.fga, 0);
    const threes = lines.reduce((n, p) => n + p.tpa, 0);
    return [id, { share: attempts / total, outside: threes / total }];
  }));
}

// 같은 포지션을 우선하되 체력과 키, 발, 마크 때문에 생길 반대편 미스매치를 함께 본다.
export function markerFor<P extends EnginePlayer>(five: P[], target: EnginePlayer): P | undefined {
  const fit = (p: EnginePlayer) => {
    const { power, inside, slower, smaller, weaker } = denyOutlook(p, target);
    const skill = inside ? p.ratings.tdf : p.ratings.mdf;
    return power + (skill + p.ratings.diq - 140) / 130 - 0.09 * Math.abs(p.pos - target.pos)
      - (100 - (p.condition ?? 100)) / 120 - (slower || smaller || weaker ? 0.15 : 0);
  };
  return [...five].sort((a, b) => fit(b) - fit(a))[0];
}

export function currentSeries(c: NbaCareer, id = c.userTeamId) {
  const po = c.playoffs;
  if (!id || c.finished || c.phase !== 'playoffs' || !po) return;
  return po.series.find(s => s.round === po.round && !seriesOver(s) && (s.high === id || s.low === id));
}
export function reviewSeries(s: Series, box: BoxTeam[]) {
  s.previous = s.last;
  s.last = Object.fromEntries(box.map(b => [b.id!, scouting(b)]));
  delete s.counter;
  delete s.holdDefense;
  delete s.gameFocus;
}

// 정규 시즌 기록은 플레이오프 중 고정된다. 세이브에는 캐시를 남기지 않는다.
const rotationGaps = new WeakMap<NonNullable<NbaCareer['playoffs']>, number>();
function rotationGap(c: NbaCareer) {
  if (!c.playoffs) return;
  const cached = rotationGaps.get(c.playoffs);
  if (cached != null) return cached;
  let seconds = 0, gap = 0;
  for (const team of Object.values(c.teams)) {
    for (const p of team.players) {
      if (!p.stats.sec) continue;
      const { defPerimeter, defInterior } = composites(p);
      gap += (defPerimeter - defInterior) * p.stats.sec;
      seconds += p.stats.sec;
    }
  }
  if (!seconds) return c.averages?.soft;
  const value = gap / seconds;
  rotationGaps.set(c.playoffs, value);
  return value;
}

// 수비는 이번 지시가 아니라 이미 본 슛에 반응한다. 페이스와 무관하게 슛 비중으로 비교하고
// 중거리 위주의 팀에는 어느 쪽으로도 무리하게 도움을 보내지 않는다.
export function helpBias(last?: BoxTeam['attempts'], previous?: BoxTeam['attempts'], seasonThree = 0.42) {
  if (!last) return 0;
  const share = (shots: NonNullable<BoxTeam['attempts']>) => {
    const paint = shots.rim + shots.post;
    const total = paint + shots.mid + shots.three;
    if (total < 30) return 0;
    // 정규 시즌 2점 시도 비중을 골밑의 기준으로 쓰면 미들슛이 늘어난 경기는 제외된다.
    // 3점은 평소보다 4%p 이상 늘 때부터 밀착하며, 두 방향 모두 점진적으로 반응한다.
    const pressure = (excess: number) => Math.min(1, Math.max(0, excess / 0.16));
    return pressure(paint / total - (1 - seasonThree)) - pressure(shots.three / total - seasonThree - 0.04);
  };
  return previous ? (2 * share(last) + share(previous)) / 3 : share(last);
}

function expectedHelp(c: NbaCareer, s: Series, offense: string) {
  let threes = 0, attempts = 0;
  for (const p of c.teams[offense].players) {
    threes += p.stats.tpa;
    attempts += p.stats.fga;
  }
  return helpBias(s.last?.[offense]?.shots, s.previous?.[offense]?.shots, attempts ? threes / attempts : undefined);
}

// 직전 경기 출전 시간으로 가중한 수비 성향. 리그의 골밑·외곽 수비 격차를 기준으로 삼는다.
export function defenseProfile(c: NbaCareer, s: Series, id: string) {
  const opponent = s.high === id ? s.low : s.high;
  const last = s.last?.[opponent];
  if (!last) return;
  const baseline = rotationGap(c);
  if (baseline == null) return;
  let seconds = 0, gap = 0, injured = false;
  for (const p of c.teams[opponent].players) {
    const starter = last.starters?.includes(p.id);
    // 출전 시간이 없던 세이브는 직전 선발을 같은 비중으로 본다.
    const weight = last.seconds ? last.seconds[p.id] : Number(starter);
    if (!weight) continue;
    const { defPerimeter, defInterior } = composites(p);
    gap += (defPerimeter - defInterior) * weight;
    seconds += weight;
    if (starter && p.injuredDays) injured = true;
  }
  if (!seconds) return;
  const edge = gap / seconds - baseline;
  const strength = edge > 0.02 ? 'outside' : edge < -0.02 ? 'inside' : 'balanced';
  const help = expectedHelp(c, s, id);
  return { strength, coverage: last.coverage, injured, help } as const;
}

// 최근 두 경기와 건강한 로스터의 정규 시즌 기록으로 한 경기의 슛 기복을 완화한다.
export function matchup(c: NbaCareer, s: Series, id: string) {
  const opponent = s.high === id ? s.low : s.high;
  const last = s.last?.[opponent], prev = s.previous?.[opponent];
  const players = c.teams[opponent].players.filter(p => !p.injuredDays);
  const ace = players.find(p => p.id === last?.id);
  const lost = last && last.score > (s.last?.[id]?.score ?? Infinity);
  const rate = players.reduce((n, p) => n + p.stats.tpa, 0) / Math.max(1, players.reduce((n, p) => n + p.stats.fga, 0));
  const ppg = ace ? ace.stats.pts / Math.max(1, ace.stats.gp) : 0;
  const repeated = last?.coverage && prev?.coverage === last.coverage;
  const own = s.last?.[id], prior = s.previous?.[id];
  const efficiency = (line: typeof own) => line && line.score / (line.possessions || 100);
  const now = efficiency(own), before = efficiency(prior);
  // 같은 수비에 이미 대응한 뒤 공격 효율이 뚜렷하게 하락했으면 한 경기 기본 공격으로 돌아간다.
  const failed = repeated && own?.response === last.coverage && now != null && before != null && now < before - 0.08;
  const attack = !failed && (repeated || (lost && (now ?? Infinity) < 1.05)) ? last?.coverage : undefined;
  const paint = last?.shots && last.shots.rim + last.shots.post;
  const post = last?.shots?.post ?? 0;
  const perimeter = !!last && (last.made >= 14 && last.made >= last.attempts * 0.36 ||
    last.attempts >= 35 && (rate >= 0.42 || (prev?.attempts ?? 0) >= 38));
  const scouting = last && tendencies(last, prev);
  const share = ace ? scouting?.[ace.id]?.share ?? 0 : 0;
  const shooters = players.filter(p => (scouting?.[p.id]?.outside ?? 0) >= 0.055);
  const popper = shooters.find(p => p.pos >= 4 && p.ratings.tp >= 68);
  const starters = c.teams[id].lineup ?? s.last?.[id]?.starters;
  const stopper = ace && markerFor(c.teams[id].players.filter(p => !p.injuredDays && starters?.includes(p.id)), ace);
  const viable = ace && stopper && denyOutlook(stopper, ace).power >= 0.8;
  const stretches = shooters.length >= 3 && rate >= 0.39;
  let advice: Counter | undefined;
  if (last) {
    // 득점만 많은 날과 반복해서 공을 맡는 날을 구분한다. 패스가 좋으면 킥아웃을 우선 경계한다.
    const hub = ace && ace.ratings.pss >= 78 && (last.assists >= 8 || last.assists >= 6 && stretches);
    const switchable = c.teams[id].players.filter(p => !p.injuredDays && starters?.includes(p.id)
      && p.pos >= 3 && p.ratings.spd + p.ratings.mdf + p.ratings.diq >= 205).length;
    const mismatch = post >= 14 && players.some(p => last.starters?.includes(p.id) && p.pos >= 4 && p.ratings.ins >= 80);
    const dependent = share >= 0.25 || share >= 0.20 && (ppg >= 20 || prev?.id === last.id);
    if (ace && !hub && (last.points >= 35 || viable && dependent && last.points >= 22 && last.points >= 0.24 * last.score)) advice = 'deny';
    else if ((perimeter || stretches || popper && switchable >= 2) && last.attempts >= 2 * post
      && (!mismatch || switchable >= 2)) advice = 'switch';
    else if (!popper && paint && paint >= 40 && last.attempts <= 32 && rate < 0.37 && last.made <= 11
      && (last.shots?.rim ?? 0) > post && c.teams[id].tactics.defense !== 'zone') advice = 'drop';
  }
  // 저득점 패배 뒤에는 수비를 성급히 바꾸지 않는다. 빠른 경기의 단순 실점 대신 공격권당 실점을 본다.
  const conceded = (game: typeof last) => game && game.score >= 1.15 * (game.possessions || 100);
  const change = lost && (conceded(last) || conceded(prev));
  // 위임 중에도 실점 효율이 나빴던 패배만 자동 조정한다. 감독의 경기별 지시가 우선이다.
  const team = c.teams[id];
  const automatic = change && !team.ownTactics && !team.tactics.denyPlayerId && !(id === c.userTeamId && s.holdDefense)
    ? advice : undefined;
  return { last, ace, advice, change, automatic, attack, paint, scouting, share, popper };
}

// 이미 마친 경기에서 확인한 수비에 맞춰 선발진의 공격 역할만 바꾼다.
export function answerCoverage(side: EngineTeam, coverage: BoxTeam['coverage'], marked?: string) {
  if (!coverage || coverage === 'man' || coverage === 'press') return;
  const five = side.players.slice(0, 5);
  const guards = five.filter(p => p.pos <= 3);
  const bigs = five.filter(p => p.pos >= 4);
  const t: Partial<Tactics> = { ...side.tactics };
  const schemes = { ...t.schemes };
  if (coverage === 'drop') {
    const creation = ({ ratings: r }: EnginePlayer) => r.drb + Math.max(r.mid, r.tp) + 0.5 * r.tp;
    const guard = guards.filter(p => p.ratings.drb >= 68).sort((a,b) => creation(b) - creation(a))[0];
    if (!guard) return;
    const pop = bigs.filter(p => p.ratings.tp >= 70).sort((a,b) => b.ratings.tp - a.ratings.tp)[0];
    const pull = Math.max(guard.ratings.tp, guard.ratings.mid) >= 74;
    if (!pop && !pull) return;
    const screener = pop ?? bigs.filter(p => p.ratings.ins >= 70).sort((a,b) => b.ratings.str - a.ratings.str)[0];
    if (screener) {
      schemes[guard.id] = 'handler';
      schemes[screener.id] = pop ? 'popper' : 'roller';
    }
    if (pull) t.keyPlayerId = guard.id;
    if (pop && guard.ratings.tp >= 72) t.focus = 'outside';
  } else if (coverage === 'switch') {
    const big = bigs.sort((a,b) => b.ratings.ins + b.ratings.str - a.ratings.ins - a.ratings.str)[0];
    if (!big || big.ratings.ins < 70) return;
    t.focus = 'inside';
    t.roles = { ...t.roles, [big.id]: { ...t.roles?.[big.id], offense: 'post' } };
  } else if (coverage === 'deny') {
    const creator = ({ ratings: r }: EnginePlayer) => r.pss + r.drb + 0.5 * Math.max(r.ins, r.tp);
    const next = five.filter(p => p.id !== marked && p.ratings.pss >= 70 && p.ratings.drb >= 65)
      .sort((a,b) => creator(b) - creator(a))[0];
    if (!next) return;
    t.keyPlayerId = next.id;
  } else {
    const big = bigs.sort((a,b) => b.ratings.pss - a.ratings.pss)[0];
    const wing = guards.sort((a,b) => b.ratings.spd - a.ratings.spd)[0];
    if (big && wing && big.ratings.pss >= 65) {
      schemes[big.id] = 'hub';
      schemes[wing.id] = 'cutter';
    } else t.focus = 'outside';
  }
  side.response = coverage;
  side.tactics = { ...t, schemes };
}

// 수비 선택은 공격·기용 계획을 덮어쓰지 않는다. 상대는 이미 끝난 경기만 보고 대응한다.
export function adjustSeries(c: NbaCareer, side: EngineTeam) {
  const id = side.id!;
  const s = currentSeries(c, id);
  if (!s) return;
  const { ace, automatic, attack, scouting } = matchup(c, s, id);
  if (scouting) {
    side.scouting = scouting;
    side.rotationGap = rotationGap(c);
    const opponent = s.high === id ? s.low : s.high;
    side.helpBias = expectedHelp(c, s, opponent);
  }
  const human = id === c.userTeamId;
  // 공격을 맡긴 감독에게도 같은 분석을 제공하되 직접 정한 역할·전술은 보존한다.
  const assigned = Object.keys(side.tactics?.schemes ?? {}).length || Object.keys(side.tactics?.roles ?? {}).some(key => {
    const role = side.tactics?.roles?.[key];
    return role?.offense || role?.defense;
  });
  if (!c.teams[id].ownTactics && !assigned) answerCoverage(side, attack, s.previous?.[id]?.id);
  // 공격 중심만 한 경기 덮어쓴다. 세트와 개인 지시, 정규 전술은 그대로 둔다.
  if (human && s.gameFocus) side.tactics = { ...side.tactics, focus: s.gameFocus };
  const plan = human ? s.counter ?? automatic : automatic;
  if (!plan) return;
  if (plan === 'deny') {
    if (!ace) return;
    const five = side.players.slice(0, 5);
    const marker = five.find(p => p.id === side.tactics?.denyDefenderId) ?? markerFor(five, ace);
    side.tactics = { ...side.tactics, denyPlayerId: ace.id, denyDefenderId: marker?.id ?? null };
  } else {
    side.tactics = { ...side.tactics, defense: plan, denyPlayerId: null, denyDefenderId: null };
  }
}
