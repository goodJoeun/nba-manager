// 일정: 우리 구단의 정규 시즌 82경기를 달별로. 치른 경기는 점수, 남은 경기는 날짜와 상대
import { useState } from 'react';
import { teamName } from '@/game/nba/league';
import { dateOf, dateLabel, seasonLabel } from '@/game/nba/calendar';
import { PageTitle, Panel, Seg, usePhone } from '@/components/shared/ui';
import type { ViewProps } from '@/components/shared/ui';
import { Crest } from '@/components/shared/crest';

export default function ScheduleView({ S, act }: ViewProps) {
  const c = S.career;
  const phone = usePhone();
  const me = c.userTeamId!;
  const games = c.schedule.filter((f) => f.home === me || f.away === me);
  const months = [...new Set(games.map((f) => dateOf(c.season, f.day).month))];
  const nowMonth = dateOf(c.season, Math.min(c.dayIndex, games.at(-1)?.day ?? 0)).month;
  const [month, setMonth] = useState<number>(months.includes(nowMonth) ? nowMonth : months[0]);
  const shown = games.filter((f) => dateOf(c.season, f.day).month === month);
  const won = games.filter((f) => f.score && (f.home === me ? f.score[0] > f.score[1] : f.score[1] > f.score[0])).length;
  const played = games.filter((f) => f.score).length;
  return (
    <div className="page">
      <PageTitle title="일정" sub={`${seasonLabel(c.season)} 정규 시즌 · ${played}경기 ${won}승 ${played - won}패 · 남은 경기 ${games.length - played}`} />
      <Seg label="달" options={months.map((m) => [String(m), `${m}월`] as [string, string])} value={month} onChange={(v) => setMonth(Number(v))} />
      <Panel title={`${month}월`} flush>
        <div className="table-wrap"><table className="data fit">
          <thead><tr><th className="l">날짜</th><th className="c">장소</th><th className="l">상대</th><th className="c">결과</th></tr></thead>
          <tbody>
            {shown.map((f) => {
              const home = f.home === me;
              const opp = home ? f.away : f.home;
              const score = f.score ? (home ? f.score : [f.score[1], f.score[0]]) : null;
              return (
                <tr key={`${f.day}-${f.home}`} className={f.day === c.dayIndex && c.phase === 'regular' ? 'me' : ''}>
                  <td className="l">{phone ? `${dateOf(c.season, f.day).day}일` : dateLabel(c.season, f.day)}</td>
                  <td className="c muted">{home ? '홈' : '원정'}</td>
                  <td className="l"><span className="row"><Crest id={opp} season={c.season} size={18} /><button className="name-link" onClick={() => act('openTeam', opp)}>{teamName(c, opp)}</button></span></td>
                  <td className="c num">{score ? <><b className={score[0] > score[1] ? 'good' : 'bad'}>{score[0] > score[1] ? '승' : '패'}</b> {score[0]}-{score[1]}</> : <span className="faint">-</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      </Panel>
      {c.phase !== 'regular' && <p className="hint">정규 시즌이 끝났습니다. 플레이오프는 순위·플레이오프 화면에서 봅니다.</p>}
    </div>
  );
}
