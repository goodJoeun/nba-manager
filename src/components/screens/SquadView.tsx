// 선수단: 우리 구단의 로스터 표 (능력·계약·이번 시즌 기록). 다른 구단의 로스터(TeamView)도 같은 표를 쓴다
import { useState } from 'react';
import { teamName, teamStrength } from '@/game/nba/league';
import { ovrOf, perGame, rebounds } from '@/game/nba/player';
import { ballLabel } from '@/game/nba/ball';
import { payroll } from '@/game/nba/contracts';
import { seasonRules } from '@/game/nba/rules';
import { moraleLabel, moraleOf, moraleTone, outLabel, TRAITS, traitOf } from '@/game/nba/people';
import type { NbaCareer, NbaPlayer, NbaTeam } from '@/game/nba/types';
import type { Act, NameStyle } from '@/state/useGame';
import { Attr, Icon, PageTitle, Panel, PosBadge, Seg, SortTh, usePhone } from '@/components/shared/ui';
import type { SortDir, ViewProps } from '@/components/shared/ui';
import { Crest } from '@/components/shared/crest';
import { avg, money, mpg, nameOf, rpg } from '@/components/shared/nba';

type SortKey = 'pos' | 'name' | 'age' | 'ovr' | 'salary' | 'years' | 'gp' | 'min' | 'pts' | 'reb' | 'ast' | 'morale' | 'trait';
const VALUE: Record<SortKey, (p: NbaPlayer) => number | string> = {
  pos: (p) => p.pos, name: (p) => p.name, age: (p) => p.age, ovr: (p) => ovrOf(p), salary: (p) => p.contract.salary, years: (p) => p.contract.years,
  gp: (p) => p.stats.gp, min: (p) => perGame(p.stats, 'sec'), pts: (p) => perGame(p.stats, 'pts'), reb: (p) => (p.stats.gp ? rebounds(p.stats) / p.stats.gp : 0), ast: (p) => perGame(p.stats, 'ast'),
  morale: (p) => moraleOf(p), trait: (p) => TRAITS[traitOf(p)].label,
};
const VIEWS = { stats: '기록', contract: '계약', people: '사기·성격' };
const OTHER_VIEWS = { stats: '기록', contract: '계약', people: '성격' }; // 다른 구단의 사기는 보이지 않는다 (우리 구단만 오르내린다)

export function RosterTable({ c, team, act, nameStyle }: { c: NbaCareer; team: NbaTeam; act: Act; nameStyle: NameStyle }) {
  const phone = usePhone();
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'ovr', dir: 'desc' });
  const [view, setView] = useState<keyof typeof VIEWS>('stats');
  const mine = team.id === c.userTeamId;
  const rows = [...team.players].sort((a, b) => {
    const x = VALUE[sort.key](a), y = VALUE[sort.key](b);
    const d = typeof x === 'string' ? x.localeCompare(y as string, 'ko') : (x as number) - (y as number);
    return sort.dir === 'asc' ? d : -d;
  });
  const th = (key: SortKey, label: string, cls = '') => (
    <SortTh key={key} label={label} className={cls} dir={sort.key === key ? sort.dir : null}
      onSort={() => setSort((s) => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : key === 'name' || key === 'pos' ? 'asc' : 'desc' }))} />
  );
  return (
    <>
      <div className="row between" style={{ marginBottom: 8 }}>
        <Seg label="표 보기" options={mine ? VIEWS : OTHER_VIEWS} value={view} onChange={(v) => setView(v as keyof typeof VIEWS)} />
        <span className="hint">이름을 누르면 선수 정보</span>
      </div>
      <div className="table-wrap"><table className="data">
        <thead><tr>
          {th('pos', '포지션', 'l')}{th('name', '이름', 'l name')}{th('age', '나이')}{th('ovr', '종합')}
          {view === 'stats' ? <>{th('gp', '경기')}{th('min', '분')}{th('pts', '득점')}{th('reb', '리바')}{th('ast', '어시')}</>
            : view === 'contract' ? <>{th('salary', '연봉')}{th('years', '남은 해')}{!phone && <th className="l">유형</th>}</>
            : <>{mine && th('morale', '사기')}{th('trait', '성격', 'l')}{!phone && <th className="l">성격의 영향</th>}</>}
        </tr></thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} className="click" onClick={() => act('openPlayer', p.id)}>
              <td className="l"><PosBadge pos={p.pos} /></td>
              <td className="l name">
                <button type="button" className="name-link">{nameOf(p, nameStyle)}</button>
                {p.injuredDays > 0 && <span className="pill bad" style={{ marginLeft: 6 }}>{outLabel(p)}</span>}
                {p.exp === 0 && <span className="pill" style={{ marginLeft: 6 }}>신인</span>}
              </td>
              <td>{p.age}</td>
              <td><Attr v={ovrOf(p)} /></td>
              {view === 'stats' ? (
                <><td>{p.stats.gp}</td><td>{mpg(p.stats)}</td><td><b>{avg(p.stats, 'pts')}</b></td><td>{rpg(p.stats)}</td><td>{avg(p.stats, 'ast')}</td></>
              ) : view === 'contract' ? (
                <><td>{money(c.season, p.contract.salary)}</td><td>{p.contract.years}{p.contract.rookie ? ' (신인)' : ''}</td>{!phone && <td className="l muted">{ballLabel(p)}</td>}</>
              ) : (
                <>{mine && <td><span className={moraleTone(moraleOf(p)) || 'muted'}>{moraleLabel(moraleOf(p))}</span> <span className="faint">{Math.round(moraleOf(p))}</span></td>}
                  <td className="l">{TRAITS[traitOf(p)].label}</td>{!phone && <td className="l muted">{TRAITS[traitOf(p)].info}</td>}</>
              )}
            </tr>
          ))}
        </tbody>
      </table></div>
      {team.stash.length > 0 && (
        <p className="hint">해외에 있는 지명 선수: {team.stash.map((p) => `${nameOf(p, nameStyle)} (${p.arrives}년 합류)`).join(', ')}</p>
      )}
    </>
  );
}

export default function SquadView({ S, act }: ViewProps) {
  const c = S.career;
  const team = c.teams[c.userTeamId!];
  const rules = seasonRules(c.season);
  const pay = payroll(team);
  return (
    <div className="page">
      <PageTitle title="선수단" sub={`${team.players.length}명 (최대 ${rules.rosterMax}) · 팀 전력 ${Math.round(teamStrength(team))} · 연봉 총액 ${money(c.season, pay)} (캡의 ${Math.round(pay * 100)}%)`}>
        <Crest id={team.id} season={c.season} size={28} />
      </PageTitle>
      <Panel title={teamName(c, team.id)} flush>
        <RosterTable c={c} team={team} act={act} nameStyle={S.nameStyle} />
      </Panel>
      <p className="hint"><Icon name="alert" /> 재계약·FA·트레이드는 아직 구단 프런트가 맡습니다. 출전 순서는 코치진이 종합과 포지션으로 정합니다.</p>
    </div>
  );
}
