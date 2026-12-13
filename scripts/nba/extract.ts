// 사용법: node scripts/nba/extract.ts
// data-src/raw/ (fetch-raw.ts가 받은 원본)에서 게임에 들어가는 선수만 골라, 저장소에 두는 CSV를 만든다.
//   players.csv  선수 한 명에 한 줄: 이름, 생일, 키·몸무게, 포지션, 지명, 어느 묶음(1984-85 로스터 / 연도별 드래프트 풀)에 드는가
//   seasons.csv  그 선수들의 NBA 시즌 기록 (시즌 합계 + 비율 기록). 트레이드된 시즌은 합계 한 줄에, 구단은 뛴 순서대로
//   league.csv   시즌·포지션별 리그 평균과 표준편차 (출전 500분 이상). 기록을 '그 시대에서 얼마나 뛰어났는가'로 바꾸는 기준
//   awards.csv   그 선수들의 수상 (올 NBA·올 디펜시브·올스타·올 루키, MVP·올해의 수비 선수 등의 투표 점유율)
//   teams.csv    구단별 시즌 성적 (확인 스크립트가 실제와 견준다)
// 한글 이름은 손으로 적는 names.csv에서 가져와 players.csv에 함께 적는다. names.csv에 없는 선수는 names-auto.csv(scripts/nba/names-auto.ts가
// 영어 이름을 옮겨 적은 표기)에서 가져온다. 둘 다 있으면 손으로 적은 쪽이 이긴다.
// 시즌은 시작하는 해로 적는다 (1984 = 1984-85). 원본(Basketball-Reference)은 끝나는 해로 적는다.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { num, readCsv, writeCsv, type Row } from './csv.ts';
import { RAW_DIR } from './fetch-raw.ts';
import { derive, LEAGUE_MIN_MP, posOf, SEASON_NUMS, STAT_KEYS, toLine, type SeasonLine } from './stats.ts';

export const DATA_DIR = join(import.meta.dirname, '../../data-src');
// 드래프트 풀의 범위: 1985년부터 2026년 드래프트까지 (마지막 시즌 2026-27)
export const FIRST_POOL = 1985;
export const LAST_POOL = 2026;
export const ROSTER_SIZE = 12;
// 1991년부터는 미지명(또는 1984년 이전 지명)으로 늦게 데뷔한 선수 가운데 NBA 통산 출전이 이만큼은 되는 선수만 풀에 넣는다
// (2010년대 이후의 짧은 계약 선수까지 넣으면 풀이 너무 커진다. 1985~1990년 풀은 손 보정을 마친 그대로 둔다)
export const LATE_MIN_MINUTES = 1500;
// 요즘 데뷔해 그만큼 뛸 시간이 아직 없었던 미지명 선수는 [데뷔 뒤 흐른 시즌, 지금까지의 출전 시간]의 속도로 고른다.
// 2003~2018년에 데뷔한 미지명 선수로 맞췄다: 이 문턱을 넘은 선수의 수가 나중에 1500분을 넘긴 선수의 수(해마다 8명쯤)와 같다.
// 그대로 1500분으로 거르면 2023년부터의 풀에 미지명 선수가 해마다 5, 4, 0, 0명뿐이라 리그가 얇아졌다. 지난 시즌부터는 뛰지 않은 선수는 빼놓는다
export const LATE_PACE: [number, number][] = [[0, 0], [1, 300], [2, 650], [3, 1000], [4, 1150], [5, 1300], [6, LATE_MIN_MINUTES]];

// 원본 약칭 -> 게임 구단 id (src/game/nba/data/franchises.ts). 연고지를 옮기거나 이름을 바꿔도 구단 id는 그대로다.
// 1988~2002년의 샬럿 호니츠(CHH)는 뉴올리언스로 옮겨 간 구단(지금의 펠리컨스)으로, 2004년 창단한 샬럿 밥캐츠(지금의 호니츠)는 CHA로 본다
const TEAM: Record<string, string> = {
  PHO: 'PHX', SAC: 'KCK', BRK: 'NJN', WAS: 'WSB', MEM: 'VAN', OKC: 'SEA', NOH: 'CHH', NOK: 'CHH', NOP: 'CHH', CHO: 'CHA',
};
const teamId = (t: string) => TEAM[t] ?? t;
const isMulti = (t: string) => /^\dTM$|^TOT$/.test(t);
const start = (bbrefSeason: string | number) => Number(bbrefSeason) - 1;

function main() {
  const raw = (f: string) => readCsv(join(RAW_DIR, f));
  const totals = raw('Player Totals.csv');
  const advanced = raw('Advanced.csv');
  const info = new Map(raw('Player Career Info.csv').map((r) => [r.player_id, r]));
  const drafts = raw('Draft Pick History.csv').filter((r) => r.lg === 'NBA' && r.player_id && r.player_id !== 'NA');
  const autoFile = join(DATA_DIR, 'names-auto.csv');
  const auto = existsSync(autoFile) ? readCsv(autoFile).map((r): [string, string] => [r.id, r.kr]) : [];
  const names = new Map([...auto, ...readCsv(join(DATA_DIR, 'names.csv')).map((r): [string, string] => [r.id, r.kr])]);

  // ---- 시즌 한 줄 (선수·시즌별) ----
  const advOf = new Map<string, Row>();
  for (const r of advanced) {
    if (r.lg !== 'NBA') continue;
    const key = `${r.player_id}|${r.season}`;
    if (!advOf.has(key) || isMulti(r.team)) advOf.set(key, r);
  }
  const groups = new Map<string, Row[]>();
  const proSeasons = new Map<string, Set<number>>(); // NBA·ABA를 합친 프로 경력 (경력 연수용)
  for (const r of totals) {
    (proSeasons.get(r.player_id) ?? proSeasons.set(r.player_id, new Set()).get(r.player_id)!).add(start(r.season));
    if (r.lg !== 'NBA') continue;
    const key = `${r.player_id}|${r.season}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(r);
  }
  const seasonsOf = new Map<string, SeasonLine[]>();
  const all: SeasonLine[] = [];
  for (const [key, rows] of groups) {
    const tot = rows.find((r) => isMulti(r.team)) ?? rows[0];
    const teams = rows.filter((r) => !isMulti(r.team)).map((r) => teamId(r.team));
    const a = advOf.get(key) ?? {};
    const line = toLine({
      id: tot.player_id, season: String(start(tot.season)), team: teams[0], teams: teams.join('/'),
      age: tot.age, pos: String(posOf(tot.pos)), g: tot.g, gs: tot.gs, mp: tot.mp,
      fg2m: tot.x2p, fg2a: tot.x2pa, fg3m: tot.x3p, fg3a: tot.x3pa, ftm: tot.ft, fta: tot.fta,
      orb: tot.orb, drb: tot.drb, ast: tot.ast, stl: tot.stl, blk: tot.blk, tov: tot.tov, pf: tot.pf, pts: tot.pts,
      orbp: a.orb_percent, drbp: a.drb_percent, trbp: a.trb_percent, astp: a.ast_percent, stlp: a.stl_percent, blkp: a.blk_percent,
      tovp: a.tov_percent, usgp: a.usg_percent, obpm: a.obpm, dbpm: a.dbpm, ws: a.ws, dws: a.dws,
    });
    all.push(line);
    (seasonsOf.get(line.id) ?? seasonsOf.set(line.id, []).get(line.id)!).push(line);
  }
  for (const list of seasonsOf.values()) list.sort((a, b) => a.season - b.season);
  const debut = (id: string) => seasonsOf.get(id)?.[0]?.season ?? null;

  // 여러 번 지명된 선수(예: 사보니스 1985·1986)는 데뷔 전의 마지막 지명을 쓴다
  const draftOf = new Map<string, Row>();
  for (const r of [...drafts].sort((a, b) => Number(a.season) - Number(b.season))) {
    const d = debut(r.player_id);
    if (d == null || Number(r.season) <= d) draftOf.set(r.player_id, r);
  }

  // 주 포지션: 앞의 몇 시즌에서 출전 시간이 가장 많은 포지션
  const mainPos = (id: string, from: number, to: number) => {
    const mp = [0, 0, 0, 0, 0, 0];
    for (const s of seasonsOf.get(id) ?? []) if (s.season >= from && s.season <= to) mp[s.pos!] += s.mp ?? 0;
    const best = mp.indexOf(Math.max(...mp));
    return Math.max(...mp) > 0 ? best : null;
  };

  // ---- 묶음 ----
  type Pick = { id: string; set: string; team: string; pos: number | null };
  const picked: Pick[] = [];
  const taken = new Set<string>();

  // 1984-85 개막 로스터: 그 시즌 처음 뛴 구단에 넣고, 구단마다 출전 시간이 많은 12명
  const byTeam = new Map<string, SeasonLine[]>();
  for (const s of all) if (s.season === 1984) (byTeam.get(s.team) ?? byTeam.set(s.team, []).get(s.team)!).push(s);
  for (const [team, list] of [...byTeam].sort()) {
    for (const s of list.sort((a, b) => (b.mp ?? 0) - (a.mp ?? 0)).slice(0, ROSTER_SIZE)) {
      picked.push({ id: s.id, set: 'roster1984', team, pos: mainPos(s.id, 1983, 1984) });
      taken.add(s.id);
    }
  }

  // 원본의 마지막 시즌과, 그 시즌이 얼마나 치러졌는가 (시즌 중에 받은 원본이면 1보다 작다)
  const lastSeason = Math.max(...all.map((s) => s.season));
  const played = Math.min(1, Math.max(...all.filter((s) => s.season === lastSeason).map((s) => s.g ?? 0)) / 82);
  const lateMinutes = (id: string, year: number) => {
    if (seasonsOf.get(id)!.at(-1)!.season < lastSeason - 1) return LATE_MIN_MINUTES;
    const t = Math.min(LATE_PACE.length - 1, lastSeason - year + played), i = Math.min(LATE_PACE.length - 2, Math.floor(t));
    return LATE_PACE[i][1] + (LATE_PACE[i + 1][1] - LATE_PACE[i][1]) * (t - i);
  };

  // 드래프트 풀: 그해 1~3라운드 지명자 전원(NBA에서 못 뛴 선수 포함) + 4라운드 이하에서 NBA에서 뛴 선수
  //            + 지명되지 않고(또는 1984년 이전에 지명되고) 그 시즌에 데뷔한 선수
  for (let year = FIRST_POOL; year <= LAST_POOL; year++) {
    const drafted = [...draftOf.values()]
      .filter((r) => Number(r.season) === year && !taken.has(r.player_id) && (Number(r.round) <= 3 || debut(r.player_id) != null))
      .sort((a, b) => Number(a.overall_pick) - Number(b.overall_pick));
    const careerMp = (id: string) => (seasonsOf.get(id) ?? []).reduce((s, x) => s + (x.mp ?? 0), 0);
    const late = [...seasonsOf.keys()].filter((id) => {
      const d = draftOf.get(id);
      return debut(id) === year && !taken.has(id) && (!d || Number(d.season) < FIRST_POOL) && (year <= 1990 || careerMp(id) >= lateMinutes(id, year));
    });
    for (const r of drafted) {
      const d = debut(r.player_id);
      picked.push({ id: r.player_id, set: `draft${year}`, team: '', pos: d == null ? null : mainPos(r.player_id, d, d + 2) });
      taken.add(r.player_id);
    }
    for (const id of late.sort()) {
      picked.push({ id, set: `draft${year}`, team: '', pos: mainPos(id, year, year + 2) });
      taken.add(id);
    }
  }

  // ---- players.csv ----
  const nameOf = (id: string) => info.get(id)?.player ?? draftOf.get(id)?.player ?? seasonsOf.get(id)?.[0]?.id ?? id;
  const players = picked.map((p) => {
    const i = info.get(p.id);
    const d = draftOf.get(p.id);
    const seasons = seasonsOf.get(p.id) ?? [];
    return {
      id: p.id, en: nameOf(p.id), kr: names.get(p.id) ?? '', set: p.set, team: p.team,
      birth: i?.birth_date && i.birth_date !== 'NA' ? i.birth_date : '', ht: num(i?.ht_in_in) ?? '', wt: num(i?.wt) ?? '', pos: p.pos ?? '',
      draft_year: d?.season ?? '', draft_round: d?.round ?? '', draft_pick: d?.overall_pick ?? '', draft_team: d ? teamId(d.tm) : '',
      debut: seasons[0]?.season ?? '', last: seasons.at(-1)?.season ?? '',
      exp: p.set === 'roster1984' ? [...(proSeasons.get(p.id) ?? [])].filter((s) => s < 1984).length : '',
      hof: i?.hof === 'TRUE' ? 1 : '', college: d?.college && d.college !== 'NA' ? d.college : i?.colleges && i.colleges !== 'NA' ? i.colleges : '',
    };
  });
  writeCsv(join(DATA_DIR, 'players.csv'),
    ['id', 'en', 'kr', 'set', 'team', 'birth', 'ht', 'wt', 'pos', 'draft_year', 'draft_round', 'draft_pick', 'draft_team', 'debut', 'last', 'exp', 'hof', 'college'],
    players);

  // ---- seasons.csv ----
  const seasonRows = picked.flatMap((p) => seasonsOf.get(p.id) ?? []);
  writeCsv(join(DATA_DIR, 'seasons.csv'), ['id', 'season', 'team', 'teams', ...SEASON_NUMS], seasonRows);

  // ---- league.csv: 시즌·포지션(0 = 전체)별 평균·표준편차 ----
  const seasonsUsed = new Set(seasonRows.map((s) => s.season));
  const league: Record<string, unknown>[] = [];
  for (const season of [...seasonsUsed].sort((a, b) => a - b)) {
    const rows = all.filter((s) => s.season === season && (s.mp ?? 0) >= LEAGUE_MIN_MP).map((s) => ({ pos: s.pos!, d: derive(s) }));
    for (const pos of [0, 1, 2, 3, 4, 5]) {
      const group = rows.filter((x) => pos === 0 || x.pos === pos);
      for (const k of STAT_KEYS) {
        const v = group.map((x) => x.d[k]).filter((x): x is number => x != null && Number.isFinite(x));
        if (v.length < 8) continue;
        const mean = v.reduce((a, b) => a + b, 0) / v.length;
        const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length);
        league.push({ season, pos, stat: k, mean: +mean.toFixed(4), sd: +sd.toFixed(4), n: v.length });
      }
    }
  }
  writeCsv(join(DATA_DIR, 'league.csv'), ['season', 'pos', 'stat', 'mean', 'sd', 'n'], league);

  // ---- awards.csv ----
  const ids = new Set(picked.map((p) => p.id));
  const awards: Record<string, unknown>[] = [];
  const TEAM_AWARD: Record<string, string> = { 'All-Defense': 'allDef', 'All-NBA': 'allNba', 'All-Rookie': 'allRookie' };
  for (const r of raw('End of Season Teams.csv')) {
    if (r.lg !== 'NBA' || !ids.has(r.player_id) || !TEAM_AWARD[r.type]) continue;
    awards.push({ id: r.player_id, season: start(r.season), award: TEAM_AWARD[r.type] + r.number_tm.charAt(0), value: 1 });
  }
  for (const r of raw('All-Star Selections.csv')) {
    if (r.lg !== 'NBA' || !ids.has(r.player_id)) continue;
    awards.push({ id: r.player_id, season: start(r.season), award: 'allStar', value: 1 });
  }
  for (const r of raw('Player Award Shares.csv')) {
    const award = r.award.replace(/^nba /, '');
    if (!r.award.startsWith('nba ') || !ids.has(r.player_id)) continue;
    awards.push({ id: r.player_id, season: start(r.season), award, value: num(r.share) ?? 0 });
  }
  awards.sort((a, b) => String(a.id).localeCompare(String(b.id)) || Number(a.season) - Number(b.season));
  writeCsv(join(DATA_DIR, 'awards.csv'), ['id', 'season', 'award', 'value'], awards);

  // ---- teams.csv ----
  const teams = raw('Team Summaries.csv')
    .filter((r) => r.lg === 'NBA' && start(r.season) >= 1983 && start(r.season) <= LAST_POOL + 1)
    .map((r) => ({
      season: start(r.season), team: r.team === 'League Average' ? 'LG' : teamId(r.abbreviation), name: r.team,
      w: r.w === 'NA' ? '' : r.w, l: r.l === 'NA' ? '' : r.l, playoffs: r.playoffs === 'TRUE' ? 1 : '', pace: r.pace, ortg: r.o_rtg, drtg: r.d_rtg,
    }))
    .sort((a, b) => a.season - b.season || a.team.localeCompare(b.team));
  writeCsv(join(DATA_DIR, 'teams.csv'), ['season', 'team', 'name', 'w', 'l', 'playoffs', 'pace', 'ortg', 'drtg'], teams);

  // ---- 요약 ----
  const count = (set: string) => picked.filter((p) => p.set === set).length;
  console.log(`1984-85 로스터 ${count('roster1984')}명 (${byTeam.size}개 구단)`);
  for (let y = FIRST_POOL; y <= LAST_POOL; y++) {
    const list = picked.filter((p) => p.set === `draft${y}`);
    const never = list.filter((p) => debut(p.id) == null).length;
    const undrafted = list.filter((p) => !draftOf.get(p.id) || Number(draftOf.get(p.id)!.season) < FIRST_POOL).length;
    console.log(`${y} 드래프트 풀 ${list.length}명 (NBA에서 못 뛴 지명자 ${never}, 미지명·늦은 데뷔 ${undrafted})`);
  }
  console.log(`전체 ${picked.length}명 · 시즌 ${seasonRows.length}줄 · 리그 기준 ${league.length}줄 · 수상 ${awards.length}줄 · 한글 이름 ${players.filter((p) => p.kr).length}명`);
}

if (import.meta.main) main();
