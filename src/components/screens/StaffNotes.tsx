import type { GrowthLine, NbaPlayer, NbaTeam, SeasonSummary } from '@/game/nba/types';
import { cohesion, shared } from '@/game/nba/cohesion';
import { startersOf } from '@/game/nba/league';
import { currentSeries, defenseProfile, markerFor, matchup, type Counter } from '@/game/nba/seriesPlan';
import type { NameStyle } from '@/state/useGame';
import { nameOf } from '../shared/nba';
import { DEFENSE, FOCUS, FOCUS_BRIEF, RATING_SHORT, type ViewProps } from '../shared/ui';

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
  switch: ['스위치', '외곽을 따라붙지만 작은 수비수가 골밑에 남을 수 있습니다.'],
  drop: ['드롭', '림을 지키지만 풀업과 픽앤팝에 공간을 내줍니다.'],
  deny: ['집중 마크', '득점 기회를 줄이지만 패스가 빠르면 동료가 오픈됩니다.'],
};
const responses = {
  drop: '풀업·픽앤팝', switch: '포스트업', deny: '다른 볼 핸들러 활용', zone: '하이포스트·외곽 공략',
};

export function SeriesPlan({ S, act }: ViewProps) {
  const c = S.career;
  const s = currentSeries(c);
  if (!s) return null;
  const { last, ace, advice, automatic, paint, share, popper } = matchup(c, s, c.userTeamId!);
  const rival = matchup(c, s, s.high === c.userTeamId ? s.low : s.high);
  const expected = [
    rival.automatic && plans[rival.automatic][0],
    rival.attack && rival.attack in responses && responses[rival.attack as keyof typeof responses],
  ].filter(Boolean);
  const active = s.counter ?? automatic;
  const delegated = !s.counter && automatic;
  const choices: Counter[] = ace ? ['switch', 'drop', 'deny'] : ['switch', 'drop'];
  const threat = last && ace ? `${nameOf(ace, S.nameStyle)} ${last.points}점` : '';
  const five = startersOf(c, c.teams[c.userTeamId!]);
  const profile = defenseProfile(c, s, c.userTeamId!);
  const strengths = { inside: '골밑 수비 우세', outside: '외곽 수비 우세', balanced: '균형형 수비' };
  const coverage = profile?.coverage;
  const marker = ace && (five.find(p => p.id === c.teams[c.userTeamId!].tactics.denyDefenderId) ?? markerFor(five, ace));
  const assignment = marker && ace ? `${nameOf(marker, S.nameStyle)} → ${nameOf(ace, S.nameStyle)}` : '';
  const reason = !last ? '첫 경기입니다. 선택하지 않으면 기존 전술을 유지합니다.'
    : advice === 'deny' ? `${threat}${share ? ' · 최근 야투 비중 ' + Math.round(share * 100) + '%' : ''}`
    : advice === 'switch' ? `상대 3점 ${last.made}/${last.attempts} · ${popper ? nameOf(popper, S.nameStyle) + '의 외곽을 경계하세요.' : '스크린 뒤 외곽을 막으세요.'}`
    : advice === 'drop' ? `골밑 시도 ${paint}회 · 돌파 경로를 막으세요.`
    : `상대 3점 ${last.made}/${last.attempts} · 기존 수비 유지를 권합니다.`;
  return (
    <div className="staff-note">
      <b>이번 경기 수비</b>
      <p>{reason}</p>
      {(active ?? advice) === 'deny' && assignment && <p><b>마크</b> · {assignment}</p>}
      {expected.length > 0 && <p className="muted">상대 예상 대응 · {expected.join(' / ')}</p>}
      <div className="series-choices">
        {choices.map(key => (
          <button key={key} className="btn small" aria-pressed={key === active} disabled={!!(S.sim || S.match)}
            onClick={() => act('seriesPlan', key === active ? null : key)}>
            {plans[key][0]}{key === advice && <small>{delegated ? '자동 적용' : '추천'}</small>}
          </button>
        ))}
      </div>
      {active && <p aria-live="polite">{plans[active][1]} <span className="muted">{delegated ? '누르면 자동 적용 취소' : '다시 누르면 해제'}</span></p>}
      {profile && <details className="staff-note series-attack" onToggle={e => {
        if (e.currentTarget.open) e.currentTarget.scrollIntoView({ block: 'nearest' });
      }}>
        <summary>이번 경기 공격<strong>{s.gameFocus ? FOCUS[s.gameFocus] : '기본 전술'}</strong></summary>
        <p>직전 경기 · 상대 {strengths[profile.strength]}{coverage && ' · ' + (coverage === 'deny' ? '집중 마크' : DEFENSE[coverage])}</p>
        {Math.abs(profile.help) >= 1 / 3 && <p className="muted">
          {profile.help > 0 ? '골밑에 도움이 몰릴 때 킥아웃 3점을 노리세요.' : '슈터를 따라 나오면 돌파와 컷인을 노리세요.'}
        </p>}
        {profile.injured && <p className="muted">상대 선발에 부상자가 있어 구성이 바뀝니다.</p>}
        <div className="series-choices" role="group" aria-label="이번 경기 공격 중심">
          {(['inside', 'outside'] as const).map(focus => (
            <button key={focus} className="btn small" aria-pressed={s.gameFocus === focus} disabled={!!(S.sim || S.match)}
              onClick={() => act('seriesFocus', s.gameFocus === focus ? null : focus)}>
              {FOCUS[focus]}
              <small>{focus === 'inside' ? '골밑 기술' : '3점슛'} 72+ · {five.filter(p => p.ratings[focus === 'inside' ? 'ins' : 'tp'] >= 72).length}명</small>
            </button>
          ))}
        </div>
        <p className="muted" aria-live="polite">{s.gameFocus
          ? FOCUS_BRIEF[s.gameFocus] + ' 다시 누르면 해제합니다.'
          : '우리 선발 기준 · 이번 경기에만 적용됩니다.'}</p>
      </details>}
    </div>
  );
}
