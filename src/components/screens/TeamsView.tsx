// 구단: 리그의 모든 구단(전적·전력·구단 수준·연봉)과, 고른 구단의 로스터
import { useState } from 'react';
import { clubsOf, teamName, teamStrength, tradeOpen } from '@/game/nba/league';
import { ovrOf } from '@/game/nba/player';
import { payroll } from '@/game/nba/contracts';
import type { NbaTeam } from '@/game/nba/types';
import { Attr, Icon, PageTitle, Panel, SortTh } from '@/components/shared/ui';
import type { SortDir, ViewProps } from '@/components/shared/ui';
import { Crest, clubVarsOf } from '@/components/shared/crest';
import { money, nameOf, winPct } from '@/components/shared/nba';
import { RosterTable } from './SquadView';

const MODE = { contend: '우승 도전', middle: '중간', rebuild: '재건' };
type SortKey = 'name' | 'pct' | 'power' | 'prestige' | 'pay' | 'titles';

export function TeamView({ S, act, team }: { S: ViewProps['S']; act: ViewProps['act']; team: NbaTeam }) {
  const c = S.career;
  const r = c.standings[team.id];
  const star = [...team.players].sort((a, b) => ovrOf(b) - ovrOf(a))[0];
  return (
    <div className="page" style={clubVarsOf(team.id, c.season)}>
      <div className="row between profile-nav">
        <button className="btn small ghost" onClick={() => act('openTeam', null)}><Icon name="back" />구단 목록</button>
        {tradeOpen(c) && <button className="btn small" onClick={() => act('tradeWith', team.id)}><Icon name="swap" />트레이드 제안</button>}
      </div>
      <PageTitle title={teamName(c, team.id)} sub={`${r ? `${r.w}승 ${r.l}패 · ` : ''}팀 전력 ${Math.round(teamStrength(team))} · 구단 수준 ${Math.round(team.prestige)} · ${MODE[team.mode ?? 'middle']} · 우승 ${c.titles[team.id] ?? 0}번`}>
        <Crest id={team.id} season={c.season} size={40} />
      </PageTitle>
      <Panel title="로스터" flush action={<span className="hint">연봉 총액 {money(c.season, payroll(team))}{star ? ` · 에이스 ${nameOf(star, S.nameStyle)}` : ''}</span>}>
        <RosterTable c={c} team={team} act={act} nameStyle={S.nameStyle} />
      </Panel>
    </div>
  );
}

export default function TeamsView({ S, act }: ViewProps) {
  const c = S.career;
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'pct', dir: 'desc' });
  const rows = clubsOf(c.season).map((x) => {
    const t = c.teams[x.id], r = c.standings[x.id];
    return { id: x.id, conf: x.conference, t, r, pct: r ? winPct(r) : 0, power: teamStrength(t), pay: payroll(t), titles: c.titles[x.id] ?? 0, name: teamName(c, x.id) };
  });
  const val = (x: typeof rows[number]) => (sort.key === 'name' ? x.name : sort.key === 'prestige' ? x.t.prestige : x[sort.key]);
  rows.sort((a, b) => {
    const p = val(a), q = val(b);
    const d = typeof p === 'string' ? p.localeCompare(q as string, 'ko') : (p as number) - (q as number);
    return sort.dir === 'asc' ? d : -d;
  });
  const th = (key: SortKey, label: string, cls = '') => (
    <SortTh label={label} className={cls} dir={sort.key === key ? sort.dir : null} onSort={() => setSort((s) => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : key === 'name' ? 'asc' : 'desc' }))} />
  );
  return (
    <div className="page">
      <PageTitle title="구단" sub={`${rows.length}개 구단 · 이름을 누르면 로스터`} />
      <Panel title="리그" flush>
        <div className="table-wrap"><table className="data">
          <thead><tr>{th('name', '구단', 'l')}<th className="c">콘퍼런스</th>{th('pct', '전적')}{th('power', '전력')}{th('prestige', '구단 수준')}{th('pay', '연봉 총액')}{th('titles', '우승')}<th className="l">에이스</th></tr></thead>
          <tbody>
            {rows.map((x) => {
              const ace = [...x.t.players].sort((a, b) => ovrOf(b) - ovrOf(a))[0];
              return (
                <tr key={x.id} className={`click ${x.id === c.userTeamId ? 'me' : ''}`} onClick={() => act('openTeam', x.id)}>
                  <td className="l"><span className="row"><Crest id={x.id} season={c.season} size={20} /><button type="button" className="name-link">{x.name}</button></span></td>
                  <td className="c muted">{x.conf === 'east' ? '동부' : '서부'}</td>
                  <td>{x.r ? `${x.r.w}-${x.r.l}` : '-'}</td>
                  <td><Attr v={Math.round(x.power)} /></td>
                  <td>{Math.round(x.t.prestige)}</td>
                  <td>{money(c.season, x.pay)}</td>
                  <td>{x.titles || ''}</td>
                  <td className="l">{ace ? <>{nameOf(ace, S.nameStyle)} <span className="faint">{ovrOf(ace)}</span></> : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      </Panel>
    </div>
  );
}
