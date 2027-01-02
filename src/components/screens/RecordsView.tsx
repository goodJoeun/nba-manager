import { GrowthReport } from './StaffNotes';
// 기록실: 시즌마다의 우승·수상(시즌을 누르면 그 시즌의 상·순위·드래프트), 통산 순위, 드래프트, 구단별 기록, 은퇴한 선수,
// 결산(감독 생활, 내가 뽑은 선수들, 실제 역사와 견주기). 셈은 src/game/nba/records.ts에 있다
import { useState } from 'react';
import { seasonLabel } from '@/game/nba/calendar';
import { HONOR } from '@/game/nba/awards';
import { leagueShort, realHistory, startSeasonOf } from '@/game/world/world';
import {
  championsVsReal, draftOf, draftYears, everyone, honorCount, LEADER_KEYS, leaders, legendsVsReal, managedSeasons, managedTeam, myDraftees,
  PPG_MIN_GAMES, roundLabel, summaryName, teamAt, type Honors, type LeaderKey, type Person,
} from '@/game/nba/records';
import { GOAL_LABEL } from '@/game/nba/owner';
import { GRADE_SHORT } from '@/state/news';
import type { RecordsTab } from '@/state/useGame';
import type { NbaCareer, SeasonSummary } from '@/game/nba/types';
import { PageTitle, Panel, Seg, Select, usePhone } from '@/components/shared/ui';
import type { ViewProps } from '@/components/shared/ui';
import { Crest } from '@/components/shared/crest';
import { nameOf } from '@/components/shared/nba';

const VIEWS: Record<RecordsTab, string> = { seasons: '시즌', leaders: '통산', draft: '드래프트', teams: '구단', legends: '은퇴한 선수', summary: '결산' };

export default function RecordsView({ S, act }: ViewProps) {
  const c = S.career;
  const view = S.recordsTab ?? 'seasons';
  const done = c.history.length;
  return (
    <div className="page">
      <PageTitle title="기록실" sub={`이 세계의 ${done}시즌${done ? ` · ${seasonLabel(c.history[0].season)}~${seasonLabel(c.history.at(-1)!.season)}` : ''}`} />
      <Seg label="기록 종류" options={VIEWS} value={view} onChange={(v) => act('recordsTab', v as RecordsTab)} />
      {view === 'seasons' && <Seasons {...{ S, act }} />}
      {view === 'leaders' && <Leaders {...{ S, act }} />}
      {view === 'draft' && <Drafts {...{ S, act }} />}
      {view === 'teams' && <Teams {...{ S, act }} />}
      {view === 'legends' && <Legends {...{ S, act }} />}
      {view === 'summary' && <Summary {...{ S, act }} />}
    </div>
  );
}

// 선수 이름 단추 (은퇴한 선수도 선수 정보를 연다)
function Who({ id, name, act }: { id?: string; name: string; act: ViewProps['act'] }) {
  return id ? <button type="button" className="name-link" onClick={() => act('openPlayer', id)}>{name}</button> : <>{name}</>;
}
function TeamCell({ id, season, size = 18 }: { id: string; season: number; size?: number }) {
  return <span className="row"><Crest id={id} season={season} size={size} />{teamAt(id, season)}</span>;
}
const statusOf = (c: NbaCareer, p: Person) =>
  p.status === 'retired' ? '은퇴' : p.status === 'free' ? '자유계약' : p.status === 'stash' ? `해외 (${teamAt(p.teamId!, c.season)})` : teamAt(p.teamId!, c.season);
const span = (p: Person) => (p.from == null ? '-' : p.status === 'retired' ? `${p.from}~${p.to}` : `${p.from}~`);
const perGame = (v: number, gp: number) => (gp ? (v / gp).toFixed(1) : '-');
// 이름을 바로 찾을 수 있게 실존 선수 id -> 이 세계의 선수
const byRealId = (people: Person[]) => new Map(people.filter((p) => p.realId).map((p) => [p.realId!, p]));

// ---------- 시즌 ----------

function Seasons({ S, act }: ViewProps) {
  const c = S.career;
  const phone = usePhone();
  const [open, setOpen] = useState<number | null>(null);
  const seasons = [...c.history].reverse();
  const h = c.history.find((x) => x.season === open);
  return (
    <>
      {h && <GrowthReport season={h} style={S.nameStyle} />}
      {h && <SeasonDetail h={h} c={c} act={act} onClose={() => setOpen(null)} />}
      <Panel title="시즌별 우승과 수상" flush>
        {seasons.length ? (
          <div className="table-wrap"><table className="data">
            <thead><tr><th className="l">시즌</th><th className="l">우승</th><th className="c">파이널</th><th className="l">{HONOR.mvp}</th>{!phone && <><th className="l">{HONOR.finalsMvp}</th><th className="l">{HONOR.roy}</th><th className="l">1순위</th></>}</tr></thead>
            <tbody>
              {seasons.map((x) => {
                const first = x.draft?.[0];
                return (
                  <tr key={x.season} className={`click ${x.champion === c.userTeamId ? 'me' : ''}`} onClick={() => setOpen(open === x.season ? null : x.season)} title="눌러서 이 시즌의 상과 순위를 봅니다">
                    <td className="l"><button type="button" className="name-link">{seasonLabel(x.season)}</button></td>
                    <td className="l"><TeamCell id={x.champion} season={x.season} /></td>
                    <td className="c">{x.finals[0]}-{x.finals[1]} <span className="faint">{teamAt(x.runnerUp, x.season)}</span></td>
                    <td className="l">{summaryName(x, x.awards.mvp)}</td>
                    {!phone && <><td className="l">{summaryName(x, x.awards.finalsMvp)}</td><td className="l">{summaryName(x, x.awards.roy)}</td>
                      <td className="l">{first ? <>{first.name} <span className="faint">{teamAt(first.teamId, x.season)}</span></> : '-'}</td></>}
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        ) : <p className="muted pad">첫 시즌이 끝나면 여기에 우승과 수상이 쌓입니다.</p>}
      </Panel>
    </>
  );
}

function SeasonDetail({ h, c, act, onClose }: { h: SeasonSummary; c: NbaCareer; act: ViewProps['act']; onClose: () => void }) {
  const who = (id?: string) => <Who id={id} name={summaryName(h, id)} act={act} />;
  const real = realHistory()[h.season];
  const people = byRealId(everyone(c));
  const realName = (id?: string) => (id ? people.get(id)?.name ?? '이 세계에 없는 선수' : '-');
  const table = (conf: 'east' | 'west') => h.standings.filter((x) => x.conference === conf).sort((a, b) => (a.seed ?? 99) - (b.seed ?? 99) || b.wins - a.wins);
  const L = h.awards.leaders;
  return (
    <Panel title={`${seasonLabel(h.season)} 시즌`} action={<button className="btn small ghost" onClick={onClose}>닫기</button>}>
      <ul className="lines">
        <li><span className="muted">파이널</span><span><b>{teamAt(h.champion, h.season)}</b> {h.finals[0]}-{h.finals[1]} {teamAt(h.runnerUp, h.season)}</span></li>
        <li><span className="muted">{HONOR.finalsMvp}</span><span>{who(h.awards.finalsMvp)}</span></li>
        <li><span className="muted">{HONOR.mvp}</span><span>{who(h.awards.mvp)}</span></li>
        <li><span className="muted">{HONOR.roy}</span><span>{who(h.awards.roy)}</span></li>
        <li><span className="muted">{HONOR.dpoy}</span><span>{who(h.awards.dpoy)}</span></li>
        {h.awards.allNba.map((team, i) => (
          <li key={i}><span className="muted">{HONOR.allNba[i]}</span><span>{team.map((id, k) => <span key={id}>{k > 0 && ' · '}{who(id)}</span>)}</span></li>
        ))}
        <li><span className="muted">기록 1위 (경기당)</span><span>
          {([['pts', '득점'], ['reb', '리바운드'], ['ast', '어시스트'], ['stl', '스틸'], ['blk', '블록']] as const).map(([k, label], i) => (
            <span key={k}>{i > 0 && ' · '}{label} {who(L[k].id)} {L[k].value}</span>
          ))}
        </span></li>
        {real && <li><span className="muted">실제 역사</span><span>우승 {teamAt(real.champion, h.season)}{real.mvp && ` · MVP ${realName(real.mvp)}`}</span></li>}
      </ul>
      <div className="rec-2" style={{ marginTop: 12 }}>
        {(['east', 'west'] as const).map((conf) => (
          <div key={conf} className="table-wrap"><table className="data">
            <thead><tr><th className="l">{conf === 'east' ? '동부' : '서부'}</th><th>승</th><th>패</th><th className="l">플레이오프</th></tr></thead>
            <tbody>
              {table(conf).map((x) => (
                <tr key={x.teamId} className={x.teamId === c.userTeamId ? 'me' : ''}>
                  <td className="l"><span className="row">{x.seed != null && <span className="faint">{x.seed}</span>}<Crest id={x.teamId} season={h.season} size={16} />{teamAt(x.teamId, h.season)}</span></td>
                  <td>{x.wins}</td><td>{x.losses}</td><td className="l">{x.round ? (x.round === 5 ? <b className="good">우승</b> : roundLabel(x.round)) : <span className="faint">-</span>}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        ))}
      </div>
      {h.draft?.length ? (
        <p className="hint" style={{ marginTop: 10 }}>
          {h.season + 1} 드래프트 1순위: {h.draft[0].name} ({teamAt(h.draft[0].teamId, h.season + 1)}){' '}
          <button className="btn small ghost" onClick={() => act('recordsTab', 'draft', h.season + 1)}>드래프트 보기</button>
        </p>
      ) : null}
    </Panel>
  );
}

// ---------- 통산 ----------

function Leaders({ S, act }: ViewProps) {
  const c = S.career;
  const phone = usePhone();
  const [key, setKey] = useState<LeaderKey>('pts');
  const list = leaders(everyone(c), key, 30);
  const honor = !['pts', 'reb', 'ast', 'gp', 'ppg'].includes(key);
  const value = (v: number) => (key === 'ppg' ? v.toFixed(1) : honor ? `${v}번` : v.toLocaleString());
  return (
    <Panel title="통산 순위" flush action={phone ? <Select style={{ width: 'auto' }} options={LEADER_KEYS} value={key} onChange={(v) => setKey(v as LeaderKey)} /> : undefined}>
      {!phone && <div className="rec-bar"><Seg label="순위 기준" options={LEADER_KEYS} value={key} onChange={(v) => setKey(v as LeaderKey)} /></div>}
      <p className="hint pad">
        이 세계({seasonLabel(startSeasonOf())}부터)의 정규 시즌 기록과 상입니다. 그 전의 기록은 넣지 않습니다. 뛰는 선수는 이번 시즌까지 셉니다.
        {key === 'ppg' && ` 평균 득점은 ${PPG_MIN_GAMES}경기 넘게 뛴 선수만 봅니다.`}
      </p>
      {list.length ? (
        <div className="table-wrap"><table className="data">
          <thead><tr><th>#</th><th className="l name">선수</th>{!phone && <><th className="l">지금</th><th className="l">시즌</th></>}<th>경기</th>{!phone && <th>평균 득점</th>}<th>{LEADER_KEYS[key]}</th></tr></thead>
          <tbody>
            {list.map(({ p, v }, i) => (
              <tr key={p.id} className={p.status === 'active' && p.teamId === c.userTeamId ? 'me' : ''}>
                <td>{i + 1}</td>
                <td className="l name"><Who id={p.id} name={nameOf(p, S.nameStyle)} act={act} /></td>
                {!phone && <><td className={`l ${p.status === 'retired' ? 'muted' : ''}`}>{statusOf(c, p)}</td><td className="l">{span(p)}</td></>}
                <td>{p.gp}</td>{!phone && <td>{perGame(p.pts, p.gp)}</td>}
                <td><b>{value(v)}</b></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      ) : <p className="muted pad">아직 기록이 없습니다.</p>}
    </Panel>
  );
}

// ---------- 드래프트 ----------

const honorsShort = (p: Person) => {
  const parts = [
    [honorCount(p.honors, 'mvp'), 'MVP'], [honorCount(p.honors, 'allNba'), `올 ${leagueShort()}`], [honorCount(p.honors, 'title'), '우승'], [honorCount(p.honors, 'roy'), '신인왕'],
  ].filter(([n]) => n) as [number, string][];
  return parts.map(([n, label]) => `${label} ${n}`).join(' · ');
};

function Drafts({ S, act }: ViewProps) {
  const c = S.career;
  const phone = usePhone();
  const years = draftYears(c).reverse();
  const year = years.includes(S.recordsYear ?? 0) ? S.recordsYear! : years[0];
  if (!year) return <Panel title="드래프트"><p className="muted">1985년 드래프트가 끝나면 여기에 쌓입니다.</p></Panel>;
  const people = everyone(c);
  const lines = draftOf(c, year, people);
  const mine = (teamId: string) => teamId === managedTeam(c, year);
  return (
    <Panel title={`${year} 드래프트`} flush action={<Select style={{ width: 'auto' }} options={Object.fromEntries(years.map((y) => [y, `${y}`]))} value={year} onChange={(v) => act('recordsTab', 'draft', Number(v))} />}>
      <p className="hint pad">실제 순위는 실제 역사에서 그 선수가 뽑힌 자리입니다(없으면 실제로는 지명되지 않았다). 경력은 이 세계의 것입니다.</p>
      <div className="table-wrap"><table className="data">
        <thead><tr><th>순위</th><th className="l">구단</th><th className="l name">선수</th><th>실제</th>{!phone && <><th className="l">지금</th><th>시즌</th><th>평균 득점</th></>}<th>최고 종합</th>{!phone && <th className="l">상</th>}</tr></thead>
        <tbody>
          {lines.map((d) => (
            <tr key={d.id} className={mine(d.teamId) ? 'me' : ''}>
              <td>{d.pick}{d.round > 1 && <span className="faint"> ({d.round}R)</span>}</td>
              <td className="l"><span className="row"><Crest id={d.teamId} season={year - 1} size={16} />{!phone && teamAt(d.teamId, year - 1)}</span>{d.from && !phone && <span className="faint"> ({teamAt(d.from, year - 1)}의 지명권)</span>}</td>
              <td className="l name"><Who id={d.who ? d.id : undefined} name={d.who ? nameOf(d.who, S.nameStyle) : d.name} act={act} /></td>
              <td>{d.realPick ?? <span className="faint">-</span>}</td>
              {!phone && <><td className="l muted">{d.who ? statusOf(c, d.who) : '리그를 떠남'}</td><td>{d.who?.seasons ?? 0}</td><td>{d.who ? perGame(d.who.pts, d.who.gp) : '-'}</td></>}
              <td>{d.who?.peakOvr ?? '-'}</td>
              {!phone && <td className="l muted">{d.who ? honorsShort(d.who) : ''}</td>}
            </tr>
          ))}
        </tbody>
      </table></div>
    </Panel>
  );
}

// ---------- 구단 ----------

function Teams({ S }: ViewProps) {
  const c = S.career;
  const phone = usePhone();
  const real = championsVsReal(c);
  const realOf = new Map(real.teams.map((t) => [t.id, t.real]));
  const ids = [...new Set(c.history.flatMap((h) => h.standings.map((x) => x.teamId)))];
  const rows = ids.map((id) => {
    const lines = c.history.flatMap((h) => h.standings.filter((x) => x.teamId === id).map((x) => ({ ...x, season: h.season })));
    const best = lines.reduce((b, x) => (x.wins > b.wins ? x : b), lines[0]);
    return {
      id, seasons: lines.length, titles: lines.filter((x) => x.round === 5).length, finals: lines.filter((x) => (x.round ?? 0) >= 4).length,
      playoffs: lines.filter((x) => (x.round ?? 0) >= 1).length, wins: lines.reduce((s, x) => s + x.wins, 0), losses: lines.reduce((s, x) => s + x.losses, 0), best,
    };
  }).sort((a, b) => b.titles - a.titles || b.finals - a.finals || b.wins / Math.max(1, b.wins + b.losses) - a.wins / Math.max(1, a.wins + a.losses));
  if (!rows.length) return <Panel title="구단별 기록"><p className="muted">아직 끝난 시즌이 없습니다.</p></Panel>;
  return (
    <Panel title="구단별 기록 (이 세계)" flush>
      <p className="hint pad">실제 우승은 이 세계가 치른 시즌({real.rows.length}시즌)에 실제 역사에서 그 구단이 한 우승입니다.</p>
      <div className="table-wrap"><table className="data">
        <thead><tr><th className="l">구단</th><th>우승</th><th>실제 우승</th><th>파이널</th><th>플레이오프</th>{!phone && <><th>승률</th><th className="l">최고 성적</th></>}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={r.id === c.userTeamId ? 'me' : ''}>
              <td className="l"><TeamCell id={r.id} season={c.season} size={16} /></td>
              <td><b>{r.titles || ''}</b></td><td className="muted">{realOf.get(r.id) || ''}</td>
              <td>{r.finals || ''}</td><td>{r.playoffs}<span className="faint">/{r.seasons}</span></td>
              {!phone && <><td>{(r.wins / Math.max(1, r.wins + r.losses)).toFixed(3).replace(/^0/, '')}</td><td className="l">{r.best.wins}승 {r.best.losses}패 <span className="faint">{seasonLabel(r.best.season)}</span></td></>}
            </tr>
          ))}
        </tbody>
      </table></div>
    </Panel>
  );
}

// ---------- 은퇴한 선수 ----------

function Legends({ S, act }: ViewProps) {
  const c = S.career;
  const phone = usePhone();
  const legends = [...c.retired].sort((a, b) => b.peakOvr - a.peakOvr || b.pts - a.pts).slice(0, 40);
  return (
    <Panel title="은퇴한 선수 (가장 높았던 종합 순)" flush>
      {legends.length ? (
        <div className="table-wrap"><table className="data">
          <thead><tr><th className="l name">선수</th><th className="l">시즌</th><th>경기</th><th>득점</th><th>최고 종합</th><th>우승</th>{!phone && <th className="l">수상</th>}</tr></thead>
          <tbody>
            {legends.map((r) => (
              <tr key={r.id} className="click" onClick={() => act('openPlayer', r.id)}>
                <td className="l name"><button type="button" className="name-link">{S.nameStyle === 'en' ? r.en : r.name}</button></td>
                <td className="l">{r.from}~{r.to}</td><td>{r.gp}</td><td>{r.gp ? (r.pts / r.gp).toFixed(1) : '-'}</td><td>{r.peakOvr}</td><td>{r.titles || ''}</td>
                {!phone && <td className="l muted">{r.honors.filter((h) => !h.endsWith(HONOR.title)).slice(0, 4).join(' · ')}</td>}
              </tr>
            ))}
          </tbody>
        </table></div>
      ) : <p className="muted pad">아직 은퇴한 선수가 없습니다.</p>}
    </Panel>
  );
}

// ---------- 결산 ----------

const honorsText = (h: Honors) => [h.title && `우승 ${h.title}`, h.mvp && `MVP ${h.mvp}`, h.allNba && `올 ${leagueShort()} ${h.allNba}`].filter(Boolean).join(' · ') || '없음';

function Summary({ S, act }: ViewProps) {
  const c = S.career;
  const phone = usePhone();
  const people = everyone(c);
  const ms = managedSeasons(c);
  const best = ms.reduce<typeof ms[number] | undefined>((b,m) => !b || m.wins > b.wins ? m : b, undefined);
  const firstTitle = ms.find(m => m.round === 5);
  const champs = championsVsReal(c);
  const legends = legendsVsReal(c, people);
  const draftees = myDraftees(c, people);
  const total = ms.reduce((s, m) => ({ w: s.w + m.wins, l: s.l + m.losses }), { w: 0, l: 0 });
  const count = (f: (round: number) => boolean) => ms.filter((m) => f(m.round ?? 0)).length;
  // 맡은 구단을 이어진 시즌끼리 묶는다
  const stints: { team: string; from: number; to: number; n: number }[] = [];
  for (const m of ms) {
    const last = stints.at(-1);
    if (last && last.team === m.team && last.to === m.season - 1) { last.to = m.season; last.n++; } else stints.push({ team: m.team, from: m.season, to: m.season, n: 1 });
  }
  const head = c.finished
    ? (c.ended === 'quit' ? '감독 생활을 마쳤습니다. 지금까지의 결산입니다.' : `실제 역사 구간(${seasonLabel(startSeasonOf())}~${seasonLabel(c.lastSeason)})이 끝났습니다. ${done(c)}시즌의 결산입니다. 홈에서 이어서 할 수 있습니다.`)
    : c.endless
      ? `지금까지 ${done(c)}시즌의 결산입니다. ${c.lastSeason + 1}년 드래프트부터는 이 세계가 만든 선수들이고, 실제 역사와 견주는 것은 실제 역사가 있는 시즌까지입니다.`
      : `지금까지 ${done(c)}시즌의 결산입니다. 시즌이 끝날 때마다 늘어납니다.`;
  return (
    <>
      <p className={`notice rec-notice ${c.finished ? 'good' : ''}`}>{head}</p>

      <Panel title="감독 생활">
        {ms.length ? (
          <>
            <ul className="lines">
              <li><span className="muted">시즌</span><b>{ms.length}시즌 · {total.w}승 {total.l}패 ({(total.w / Math.max(1, total.w + total.l)).toFixed(3).replace(/^0/, '')})</b></li>
              <li><span className="muted">플레이오프</span><b>{count((r) => r >= 1)}번 · 파이널 {count((r) => r >= 4)}번 · 우승 {count((r) => r === 5)}번</b></li>
              {best && <li><span className="muted">개인 최다승</span><b>{seasonLabel(best.season)} · {teamAt(best.team,best.season)} {best.wins}승</b></li>}
              <li><span className="muted">{firstTitle ? '첫 우승' : '다음 목표'}</span><b>{firstTitle ? seasonLabel(firstTitle.season) + ' · ' + teamAt(firstTitle.team, firstTitle.season) : count(r => r >= 4) ? '첫 우승' : count(r => r >= 1) ? '파이널 진출' : '플레이오프 진출'}</b></li>
              <li><span className="muted">맡은 구단</span><span>{stints.map((s, i) => <span key={i}>{i > 0 && ' → '}{teamAt(s.team, s.from)} <span className="faint">{seasonLabel(s.from)}~{seasonLabel(s.to)} ({s.n})</span></span>)}</span></li>
            </ul>
            <div className="table-wrap" style={{ marginTop: 10 }}><table className="data">
              <thead><tr><th className="l">시즌</th>{stints.length > 1 && <th className="l">구단</th>}<th>승</th><th>패</th><th title="콘퍼런스 순위">순위</th><th className="l">플레이오프</th>{!phone && <th className="l">구단주의 평가</th>}</tr></thead>
              <tbody>
                {[...ms].reverse().map((m) => (
                  <tr key={m.season}>
                    <td className="l">{seasonLabel(m.season)}</td>{stints.length > 1 && <td className="l">{teamAt(m.team, m.season)}</td>}
                    <td>{m.wins}</td><td>{m.losses}</td><td>{m.seed ?? '-'}</td>
                    <td className="l">{m.round === 5 ? <b className="good">우승</b> : m.round ? roundLabel(m.round) : <span className="faint">탈락</span>}</td>
                    {!phone && <td className="l muted">{m.review ? `${GOAL_LABEL[m.review.goal]} → ${GRADE_SHORT[m.review.grade]}${m.review.fired ? ' · 해임' : ''}` : ''}</td>}
                  </tr>
                ))}
              </tbody>
            </table></div>
          </>
        ) : <p className="muted">첫 시즌이 끝나면 여기에 감독의 성적이 쌓입니다.</p>}
      </Panel>

      <Panel title="내가 뽑은 선수들" flush>
        {draftees.length ? (
          <div className="table-wrap"><table className="data">
            <thead><tr><th className="l">드래프트</th><th className="l name">선수</th><th>실제</th>{!phone && <><th className="l">지금</th><th>경기</th><th>평균 득점</th></>}<th>최고 종합</th>{!phone && <th>실제 전성기</th>}{!phone && <th className="l">상</th>}</tr></thead>
            <tbody>
              {draftees.map((d) => (
                <tr key={d.id}>
                  <td className="l">{d.year} · {d.pick}순위</td>
                  <td className="l name"><Who id={d.who ? d.id : undefined} name={d.who ? nameOf(d.who, S.nameStyle) : d.name} act={act} /></td>
                  <td>{d.realPick ?? <span className="faint">-</span>}</td>
                  {!phone && <><td className="l muted">{d.who ? statusOf(c, d.who) : '리그를 떠남'}</td><td>{d.who?.gp ?? 0}</td><td>{d.who ? perGame(d.who.pts, d.who.gp) : '-'}</td></>}
                  <td><b>{d.who?.peakOvr ?? '-'}</b></td>{!phone && <td className="muted">{d.who?.real?.peak ?? '-'}</td>}
                  {!phone && <td className="l muted">{d.who ? honorsShort(d.who) : ''}</td>}
                </tr>
              ))}
            </tbody>
          </table></div>
        ) : <p className="muted pad">아직 감독이 지명한 선수가 없습니다.</p>}
      </Panel>

      {champs.rows.length > 0 && (
        <Panel title="우승: 이 세계와 실제 역사" flush>
          <p className="hint pad">이 세계가 치른 {champs.rows.length}시즌 가운데 실제와 같은 구단이 우승한 시즌은 {champs.same}번입니다.</p>
          <div className="rec-2">
            <div className="table-wrap"><table className="data">
              <thead><tr><th className="l">시즌</th><th className="l">이 세계</th><th className="l">실제</th></tr></thead>
              <tbody>
                {[...champs.rows].reverse().map((r) => (
                  <tr key={r.season} className={r.world === c.userTeamId ? 'me' : ''}>
                    <td className="l">{seasonLabel(r.season)}</td>
                    <td className="l">{r.world === r.real ? <b>{teamAt(r.world, r.season)}</b> : teamAt(r.world, r.season)}</td>
                    <td className="l muted">{teamAt(r.real, r.season)}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            <div className="table-wrap"><table className="data">
              <thead><tr><th className="l">구단</th><th>이 세계</th><th>실제</th><th>차이</th></tr></thead>
              <tbody>
                {champs.teams.map((t) => (
                  <tr key={t.id} className={t.id === c.userTeamId ? 'me' : ''}>
                    <td className="l"><TeamCell id={t.id} season={c.season} size={16} /></td>
                    <td><b>{t.world || ''}</b></td><td className="muted">{t.real || ''}</td>
                    <td className={t.world > t.real ? 'good' : t.world < t.real ? 'bad' : 'faint'}>{t.world === t.real ? '=' : `${t.world > t.real ? '+' : ''}${t.world - t.real}`}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
        </Panel>
      )}

      {legends.upto != null && legends.legends.length > 0 && (
        <Panel title="실제의 큰 선수들은 이 세계에서" flush>
          <p className="hint pad">{seasonLabel(c.history[0].season)}~{seasonLabel(legends.upto)} 시즌에 실제로 받은 상과 이 세계에서 받은 상입니다. 상의 무게(MVP 5, 올 {leagueShort()} 1팀 3·2팀 2·3팀 1)가 큰 순서입니다.</p>
          <div className="table-wrap"><table className="data">
            <thead><tr><th className="l name">선수</th><th className="l">실제</th><th className="l">이 세계</th>{!phone && <th className="l">지금</th>}</tr></thead>
            <tbody>
              {legends.legends.map((x) => (
                <tr key={x.p.id}>
                  <td className="l name"><Who id={x.p.id} name={nameOf(x.p, S.nameStyle)} act={act} /></td>
                  <td className="l muted">{honorsText(x.real)}</td>
                  <td className={`l ${x.world.score > x.real.score ? 'good' : x.world.score < x.real.score ? 'bad' : ''}`}>{honorsText(x.world)}</td>
                  {!phone && <td className="l muted">{statusOf(c, x.p)}</td>}
                </tr>
              ))}
            </tbody>
          </table></div>
          <div className="rec-2 pad">
            <Moved title="실제보다 크게 된 선수" list={legends.risers} S={S} act={act} />
            <Moved title="실제보다 작게 된 선수" list={legends.fallers} S={S} act={act} />
          </div>
        </Panel>
      )}
    </>
  );
}
const done = (c: NbaCareer) => c.history.length;

function Moved({ title, list, S, act }: { title: string; list: { p: Person; real: Honors; world: Honors }[]; S: ViewProps['S']; act: ViewProps['act'] }) {
  return (
    <div>
      <h3 className="rec-sub">{title}</h3>
      {list.length ? (
        <ul className="lines">
          {list.map((x) => (
            <li key={x.p.id}><span><Who id={x.p.id} name={nameOf(x.p, S.nameStyle)} act={act} /></span><span className="muted">실제 {honorsText(x.real)} → 이 세계 {honorsText(x.world)}</span></li>
          ))}
        </ul>
      ) : <p className="muted">없습니다.</p>}
    </div>
  );
}
