// 선수단: 우리 구단의 로스터 표 (능력·계약·이번 시즌 기록). 다른 구단의 로스터(TeamView)도 같은 표를 쓴다
import { useState } from 'react';
import { startersOf, teamName, teamStrength } from '@/game/nba/league';
import { ovrOf, perGame, rebounds } from '@/game/nba/player';
import { BALL_TYPE_INFO, BALL_TYPE_LABEL, ballInfo, ballOf, ballType, offBallGrade } from '@/game/nba/ball';
import { payroll } from '@/game/nba/contracts';
import { seasonRules } from '@/game/nba/rules';
import { moraleLabel, moraleOf, moraleTone, outLabel, TRAITS, traitOf } from '@/game/nba/people';
import type { NbaCareer, NbaPlayer, NbaTeam } from '@/game/nba/types';
import type { Act, NameStyle } from '@/state/useGame';
import { Attr, Icon, PageTitle, Panel, POS, PosBadge, Seg, SortTh, usePhone } from '@/components/shared/ui';
import type { SortDir, ViewProps } from '@/components/shared/ui';
import { Crest } from '@/components/shared/crest';
import { avg, money, mpg, nameOf, rpg } from '@/components/shared/nba';

type SortKey = 'pos' | 'name' | 'age' | 'ovr' | 'salary' | 'years' | 'gp' | 'min' | 'pts' | 'reb' | 'ast' | 'morale' | 'trait' | 'hold' | 'offBall';
const VALUE: Record<SortKey, (p: NbaPlayer) => number | string> = {
  pos: (p) => p.pos, name: (p) => p.name, age: (p) => p.age, ovr: (p) => ovrOf(p), salary: (p) => p.contract.salary, years: (p) => p.contract.years,
  gp: (p) => p.stats.gp, min: (p) => perGame(p.stats, 'sec'), pts: (p) => perGame(p.stats, 'pts'), reb: (p) => (p.stats.gp ? rebounds(p.stats) / p.stats.gp : 0), ast: (p) => perGame(p.stats, 'ast'),
  morale: (p) => moraleOf(p), trait: (p) => TRAITS[traitOf(p)].label,
  hold: (p) => ballOf(p)[0], offBall: (p) => ballOf(p)[1],
};
const VIEWS = { stats: '기록', contract: '계약', people: '사기·성격', ball: '공 쓰임' };
const OTHER_VIEWS = { stats: '기록', contract: '계약', people: '성격', ball: '공 쓰임' }; // 다른 구단의 사기는 보이지 않는다 (우리 구단만 오르내린다)

export function RosterTable({ c, team, act, nameStyle }: { c: NbaCareer; team: NbaTeam; act: Act; nameStyle: NameStyle }) {
  const phone = usePhone();
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'ovr', dir: 'desc' });
  const [view, setView] = useState<keyof typeof VIEWS>('stats');
  const mine = team.id === c.userTeamId;
  const starters = startersOf(c, team);
  const extraSort: [SortKey, string][] = [['pos', '포지션'], ['age', '나이']];
  if (view === 'stats') extraSort.push(['gp', '경기'], ['min', '시간']);
  if (view === 'ball') extraSort.push(['offBall', '오프볼']);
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
      <div className="row between roster-tools" style={{ marginBottom: 8 }}>
        <Seg label="표 보기" options={mine ? VIEWS : OTHER_VIEWS} value={view} onChange={(v) => {
          setView(v as keyof typeof VIEWS);
          if (phone) setSort({ key: 'ovr', dir: 'desc' });
        }} />
        {phone ? <div className="roster-sort">추가 정렬
          {extraSort.map(([key, label]) => (
            <button key={key} aria-pressed={sort.key === key} onClick={() => setSort({ key, dir: sort.key === key && sort.dir === 'desc' ? 'asc' : 'desc' })}>
              {label}
              {sort.key === key && (sort.dir === 'asc' ? '↑' : '↓')}
            </button>
          ))}
        </div> : <span className="hint">이름을 누르면 선수 정보</span>}
      </div>
      <div className="table-wrap"><table className="data roster-data">
        <thead><tr>
          {!phone && th('pos', '포지션', 'l')}{th('name', '이름', 'l name')}{!phone && th('age', '나이')}{th('ovr', '종합')}
          {view === 'stats' ? <>{!phone && <>{th('gp', '경기')}{th('min', '분')}</>}{th('pts', '득점')}{th('reb', '리바')}{th('ast', '어시')}</>
            : view === 'contract' ? <>{th('salary', '연봉')}{th('years', '남은 해')}</>
            : view === 'ball' ? <><th title="오늘 경기가 있다면 선발로 나설 자리">주전</th>{th('hold', '유형', 'l')}{!phone && th('offBall', '오프볼', 'l')}{!phone && <th className="l">뜻</th>}</>
            : <>{mine && th('morale', '사기')}{th('trait', '성격', 'l')}{!phone && <th className="l">성격의 영향</th>}</>}
        </tr></thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} className="click" onClick={() => act('openPlayer', p.id)}>
              {!phone && <td className="l"><PosBadge pos={p.pos} /></td>}
              <td className="l name">
                <button type="button" className="name-link">{nameOf(p, nameStyle)}</button>
                {p.injuredDays > 0 && <span className="pill bad" style={{ marginLeft: 6 }}>{outLabel(p)}</span>}
                {p.exp === 0 && <span className="pill" style={{ marginLeft: 6 }}>신인</span>}
                {phone && <div className="roster-meta">{POS[p.pos]} · {p.age}세{view === 'stats' && <> · {p.stats.gp}경기 {mpg(p.stats)}분</>}</div>}
              </td>
              {!phone && <td>{p.age}</td>}
              <td><Attr v={ovrOf(p)} /></td>
              {view === 'stats' ? (
                <>{!phone && <><td>{p.stats.gp}</td><td>{mpg(p.stats)}</td></>}<td><b>{avg(p.stats, 'pts')}</b></td><td>{rpg(p.stats)}</td><td>{avg(p.stats, 'ast')}</td></>
              ) : view === 'contract' ? (
                <><td>{money(c.season, p.contract.salary)}</td><td title={p.contract.ext ? `시즌 중에 합의한 연장: 이 계약이 끝나면 ${p.contract.ext.years}년 더` : undefined}>{p.contract.years}{p.contract.rookie ? ' (신인)' : ''}{p.contract.ext ? ` +${p.contract.ext.years}` : ''}</td></>
              ) : view === 'ball' ? (
                <><td>{starters.includes(p) ? <b>{POS[starters.indexOf(p) + 1]}</b> : <span className="faint">—</span>}</td>
                  <td className="l">{BALL_TYPE_LABEL[ballType(p)]}{phone && <div className="sub muted">오프볼 {'하중상'[offBallGrade(p)]}</div>}</td>{!phone && <td className="l">{'하중상'[offBallGrade(p)]}</td>}
                  {!phone && <td className="l muted"><span className="ball-mean" title={ballInfo(p)}>{BALL_TYPE_INFO[ballType(p)]}</span></td>}</>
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
    <div className="page squad-page">
      <PageTitle title="선수단" sub={`${team.players.length}명 (최대 ${rules.rosterMax}) · 팀 전력 ${Math.round(teamStrength(team))} · 연봉 총액 ${money(c.season, pay)} (캡의 ${Math.round(pay * 100)}%)`}>
        <Crest id={team.id} season={c.season} size={28} />
      </PageTitle>
      <Panel title={teamName(c, team.id)} flush>
        <RosterTable c={c} team={team} act={act} nameStyle={S.nameStyle} />
      </Panel>
      <p className="hint"><Icon name="alert" /> 선수 이름을 눌러 출전 시간과 개인 훈련을 정하세요. 기용 계획은 전술·훈련에서 한눈에 볼 수 있습니다.</p>
    </div>
  );
}
