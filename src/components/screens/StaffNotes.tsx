import type { GrowthLine, NbaPlayer, NbaTeam, SeasonSummary } from '@/game/nba/types';
import { cohesion, shared } from '@/game/nba/cohesion';
import { currentSeries, matchup, type Counter } from '@/game/nba/seriesPlan';
import type { NameStyle } from '@/state/useGame';
import { nameOf } from '../shared/nba';
import { RATING_SHORT, type ViewProps } from '../shared/ui';

const trainingGains = (p: GrowthLine) => p.practice.map(d => `${d.key === 'blk' ? '블록' : RATING_SHORT[d.key]} +${d.delta}`).join(', ');

export function GrowthHistory({ history, id }: { history: SeasonSummary[]; id: string }) {
  const entries = history.flatMap(h => {
    const p = h.growth?.players.find(x => x.id === id);
    return p && h.growth ? [{ p, team: h.growth.team, season: h.season }] : [];
  });
  if (!entries.length) return null;
  return (
    <details className="staff-note">
      <summary>함께한 육성 기록 <strong>{entries.length}시즌</strong></summary>
      <ul>
        {entries.map(({ p, team, season }) => (
          <li key={season}>
            <div>{season} · {team} {p.milestone && <strong>{p.milestone}</strong>}</div>
            <b>{p.before} → {p.after}</b>
            <small>{p.minutes.toLocaleString()}분 출전{p.practice.length > 0 && ' · ' + trainingGains(p)}</small>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function GrowthReport({ season, style }: { season?: SeasonSummary; style: NameStyle }) {
  const report = season?.growth;
  if (!report?.players.length) return null;
  const players = [...report.players].sort((a, b) => (b.after - b.before) - (a.after - a.before) || b.minutes - a.minutes);
  const best = players[0];
  return (
    <details className="staff-note">
      <summary>육성 리포트 · {report.team} {season?.season}
        {best.after > best.before && <strong className="good">{nameOf(best, style)} +{best.after - best.before}</strong>}
      </summary>
      <p className="muted">정규 시즌 1,600분까지 출전할수록 개인 훈련 효과가 커집니다. 훈련으로 오른 능력치만 따로 표시합니다.</p>
      <ul>
        {players.map(p => (
          <li key={p.id}>
            <div><b>{nameOf(p, style)}</b> {p.drafted && <small>구단 지명</small>}
              {p.milestone && <strong>{p.milestone}</strong>}
            </div>
            <span className={p.after > p.before ? 'good' : p.after < p.before ? 'bad' : ''}>{p.before} → {p.after}</span>
            <small>{p.minutes.toLocaleString()}분 출전{p.days > 0 && ` · 개인 훈련 ${p.days}일`}
              {p.practice.length > 0 && ' · ' + trainingGains(p)}
            </small>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function Chemistry({ team, starters, style }: { team: NbaTeam; starters: NbaPlayer[]; style: NameStyle }) {
  const pairs = starters.flatMap((p, i) => starters.slice(i + 1).map(q => ({
    p, q, games: shared(team.starts, p.id, q.id),
  }))).sort((a, b) => b.games - a.games);
  return (
    <details className="staff-note">
      <summary>선발 조직력 <strong>{Math.round(cohesion(team.starts, starters) * 100)} / 100</strong></summary>
      <p className="muted">함께 선발로 뛴 경기 수가 쌓이면 패스와 스크린의 호흡이 좋아집니다. 코트 위 상대보다 조직력이 높으면 실책도 조금 줄어듭니다. 두 선수당 82경기까지 반영합니다.</p>
      <ul>{pairs.map(({ p, q, games }) => (
        <li key={JSON.stringify([p.id, q.id])}><span>{nameOf(p, style)} · {nameOf(q, style)}</span><b>{games}경기</b></li>
      ))}</ul>
    </details>
  );
}

const plans = {
  switch: ['스위치', '외곽을 따라붙고 공격 간격을 넓힙니다. 벤치에는 빠른 수비수를 우선합니다. 상대 빅맨의 포스트업에 취약합니다.'],
  drop: ['드롭', '골밑을 지키고 안쪽을 공략합니다. 벤치에는 높이와 리바운드를 우선합니다. 상대에게 풀업 점퍼를 내줄 수 있습니다.'],
  deny: ['집중 마크', '직전 경기 최다 득점자의 기회를 줄입니다. 다른 선수에게 공간이 생깁니다.'],
};

export function SeriesPlan({ S, act }: ViewProps) {
  const c = S.career;
  const s = currentSeries(c);
  if (!s) return null;
  const { last, ace, advice } = matchup(c, s, c.userTeamId!);
  const rival = matchup(c, s, s.high === c.userTeamId ? s.low : s.high);
  const active = s.counter;
  const choices: Counter[] = ace ? ['switch', 'drop', 'deny'] : ['switch', 'drop'];
  return (
    <div className="staff-note">
      <b>이번 경기 대응</b>
      <p className="muted">{last ? `직전 경기 상대 3점 ${last.made}/${last.attempts}` : '이번 경기만 적용합니다. 선택하지 않으면 기존 전술을 유지합니다.'}
        {last && ace && ` · ${nameOf(ace, S.nameStyle)} ${last.points}점`}</p>
      {rival.lost && rival.advice && <p>상대 예상 대응 · {plans[rival.advice][0]}</p>}
      <div className="series-choices">
        {choices.map(key => (
          <button key={key} className="btn small" aria-pressed={key === active} disabled={!!(S.sim || S.match)}
            onClick={() => act('seriesPlan', key === active ? null : key)}>
            {plans[key][0]}{key === advice && <small>추천</small>}
          </button>
        ))}
      </div>
      {active && <p>{plans[active][1]} <span className="muted">이 경기만 적용 · 다시 누르면 해제</span></p>}
    </div>
  );
}
