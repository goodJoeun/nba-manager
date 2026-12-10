// 정규 시즌 일정 (docs/NBA_PLAN.md 4.3절): 팀마다 82경기, 홈 41·원정 41에 가깝게.
// 같은 디비전과 가장 많이, 같은 콘퍼런스와 그다음, 다른 콘퍼런스와는 두 번씩 붙는다. 실제 일정을 재현하지는 않는다.
//   1) 짝마다 경기 수를 정한다: 기본 수(디비전 4, 콘퍼런스 3, 다른 콘퍼런스 2)에서 시작해, 모자란 팀끼리 같은 콘퍼런스 안에서 한 경기씩 더한다
//      (같은 디비전 짝을 먼저). 23팀 시절은 디비전·콘퍼런스 상대와 5~6번, 30팀 시절은 디비전 4번·콘퍼런스 3~4번이 된다
//   2) 날짜에 나눈다: 약 SEASON_DAYS일에 고르게, 하루에 한 팀은 한 경기, 사흘 연속 경기는 없게. 남은 경기가 많은 팀부터 넣는다
import type { Rng } from '../rng.ts';
import type { Conference, Division, Fixture } from './types.ts';

export const GAMES = 82;
export const SEASON_DAYS = 165;
interface Club { id: string; conference: Conference; division: Division }

export function pairCounts(rng: Rng, clubs: Club[]) {
  const n = clubs.length;
  const count: number[][] = clubs.map(() => Array(n).fill(0));
  const total = (i: number) => count[i].reduce((s, x) => s + x, 0);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = clubs[i], b = clubs[j];
    count[i][j] = count[j][i] = a.conference !== b.conference ? 2 : a.division === b.division ? 4 : 3;
  }
  // 넘치는 팀: 같은 콘퍼런스(디비전 밖) 상대와의 경기를 하나씩 뺀다 (상대도 넘치면 먼저)
  for (let guard = 0; guard < 5000; guard++) {
    const over = clubs.map((_, i) => i).filter((i) => total(i) > GAMES);
    if (!over.length) break;
    const i = over[rng.int(0, over.length - 1)];
    const cands = clubs.map((_, j) => j).filter((j) => j !== i && clubs[j].conference === clubs[i].conference && count[i][j] > 2);
    const pref = cands.filter((j) => total(j) > GAMES);
    const j = (pref.length ? pref : cands)[rng.int(0, (pref.length ? pref : cands).length - 1)];
    count[i][j]--; count[j][i]--;
  }
  // 모자란 팀: 모자란 팀끼리 한 경기씩 더한다 (같은 콘퍼런스를 먼저, 붙은 횟수가 적은 짝부터)
  for (let guard = 0; guard < 5000; guard++) {
    const short = clubs.map((_, i) => i).filter((i) => total(i) < GAMES);
    if (!short.length) break;
    const i = short[rng.int(0, short.length - 1)];
    const others = short.filter((j) => j !== i);
    if (others.length) {
      const same = others.filter((j) => clubs[j].conference === clubs[i].conference);
      const div = (j: number) => (clubs[j].division === clubs[i].division ? 1.5 : 0);
      const pool = (same.length ? same : others).sort((a, b) => count[i][a] - div(a) - (count[i][b] - div(b)));
      const j = pool[0];
      count[i][j]++; count[j][i]++;
    } else {
      // 혼자 두 경기가 모자라다: 꽉 찬 짝(j, k) 하나를 풀어 i-j, i-k를 더한다
      const full = clubs.map((_, j) => j).filter((j) => j !== i);
      let done = false;
      for (const j of full) {
        for (const k of full) {
          if (k <= j || count[j][k] <= 2) continue;
          count[j][k]--; count[k][j]--;
          count[i][j]++; count[j][i]++; count[i][k]++; count[k][i]++;
          done = true; break;
        }
        if (done) break;
      }
      if (!done) break;
    }
  }
  return count;
}

export function makeSchedule(rng: Rng, clubs: Club[]): Fixture[] {
  const count = pairCounts(rng, clubs);
  const games: { home: string; away: string }[] = [];
  const homes = new Map(clubs.map((c) => [c.id, 0])); // 홀수 짝에서 받은 '남는 홈 경기' 수
  for (let i = 0; i < clubs.length; i++) for (let j = i + 1; j < clubs.length; j++) {
    // 반씩 나누고, 홀수면 남는 한 경기는 지금까지 '남는 경기'를 덜 받은 쪽의 홈으로
    const a = clubs[i].id, b = clubs[j].id, k = count[i][j];
    for (let x = 0; x < Math.floor(k / 2); x++) games.push({ home: a, away: b }, { home: b, away: a });
    if (k % 2) {
      const home = homes.get(a)! < homes.get(b)! || (homes.get(a) === homes.get(b) && rng.chance(0.5)) ? a : b;
      homes.set(home, homes.get(home)! + 1);
      games.push(home === a ? { home: a, away: b } : { home: b, away: a });
    }
  }
  // 홀수 짝의 남는 경기를 뒤집어 홈 경기 수를 41에 가깝게 맞춘다
  const homeCount = new Map(clubs.map((c) => [c.id, 0]));
  for (const g of games) homeCount.set(g.home, homeCount.get(g.home)! + 1);
  const extras = games.filter((g, i) => games.findIndex((x) => (x.home === g.home && x.away === g.away) || (x.home === g.away && x.away === g.home)) <= i
    && count[clubs.findIndex((c) => c.id === g.home)][clubs.findIndex((c) => c.id === g.away)] % 2 === 1);
  const balance = (pool: { home: string; away: string }[]) => {
    for (let pass = 0; pass < 20; pass++) {
      let flipped = false;
      for (const g of pool) {
        if (homeCount.get(g.home)! > GAMES / 2 && homeCount.get(g.away)! < GAMES / 2) {
          homeCount.set(g.home, homeCount.get(g.home)! - 1); homeCount.set(g.away, homeCount.get(g.away)! + 1);
          [g.home, g.away] = [g.away, g.home];
          flipped = true;
        }
      }
      if (!flipped) break;
    }
  };
  balance(extras);
  // 홀수 짝만으로 못 맞추면(홈이 넘치는 구단과 모자란 구단이 홀수 짝으로 묶여 있지 않으면) 둘 사이의 다른 경기를 뒤집는다.
  // 1993-94 시즌 필라델피아가 홈 38경기로 남은 일이 있었다. 이미 맞는 일정은 건드리지 않는다
  if (clubs.some((c) => Math.abs(homeCount.get(c.id)! - GAMES / 2) > 1)) balance(games);
  // 섞은 뒤 날짜에 나눈다
  for (let i = games.length - 1; i > 0; i--) { const j = rng.int(0, i); [games[i], games[j]] = [games[j], games[i]]; }
  const left = new Map(clubs.map((c) => [c.id, 0]));
  for (const g of games) { left.set(g.home, left.get(g.home)! + 1); left.set(g.away, left.get(g.away)! + 1); }
  const last = new Map<string, number[]>(clubs.map((c) => [c.id, []]));
  const fixtures: Fixture[] = [];
  let pending = games;
  for (let day = 0; pending.length && day < 400; day++) {
    const busy = new Set<string>();
    const tired = (id: string) => { const l = last.get(id)!; return l.length >= 2 && l.at(-1) === day - 1 && l.at(-2) === day - 2; };
    // 남은 경기가 많은 팀의 경기부터
    pending.sort((a, b) => left.get(b.home)! + left.get(b.away)! - (left.get(a.home)! + left.get(a.away)!));
    const rest: typeof games = [];
    const cap = Math.max(1, Math.round((games.length / SEASON_DAYS) * (0.75 + 0.5 * rng.next()))); // 하루 경기 수를 조금씩 흔든다
    let today = 0;
    for (const g of pending) {
      if (today >= cap || busy.has(g.home) || busy.has(g.away) || tired(g.home) || tired(g.away)) { rest.push(g); continue; }
      busy.add(g.home); busy.add(g.away); today++;
      last.get(g.home)!.push(day); last.get(g.away)!.push(day);
      left.set(g.home, left.get(g.home)! - 1); left.set(g.away, left.get(g.away)! - 1);
      fixtures.push({ day, home: g.home, away: g.away });
    }
    pending = rest;
  }
  return fixtures;
}
