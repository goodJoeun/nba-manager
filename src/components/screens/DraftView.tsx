import { GrowthReport } from './StaffNotes';
// 드래프트: 드래프트 중이면 지명 순서와 대상자 풀(우리 스카우트의 평가)에서 고르는 방, 아니면 지난 드래프트 결과와 다음 드래프트의 대상자
import { useState } from 'react';
import { teamName } from '@/game/nba/league';
import { onTheClock, publicView } from '@/game/nba/draft';
import { draftClass } from '@/game/nba/pool';
import { realUntil, world } from '@/game/world/world';
import { nbaOverall } from '@/game/nba/player';
import { BALL_TYPE_LABEL, ballInfo, ballLabel, ballType } from '@/game/nba/ball';
import { seasonLabel } from '@/game/nba/calendar';
import type { NbaCareer, Prospect } from '@/game/nba/types';
import { myPick } from '@/state/useGame';
import type { Act, NameStyle } from '@/state/useGame';
import { Attr, Icon, PageTitle, Panel, PosBadge, Seg, usePhone } from '@/components/shared/ui';
import type { ViewProps } from '@/components/shared/ui';
import { Crest } from '@/components/shared/crest';

const POS_FILTER: [string, string][] = [['all', '전체'], ['1', 'PG'], ['2', 'SG'], ['3', 'SF'], ['4', 'PF'], ['5', 'C']];
const prospectName = (x: Prospect, style: NameStyle) => (style === 'en' ? x.spec.name.en : x.spec.name.kr || x.spec.name.en);

// 뽑힌 선수의 이름 (뽑은 구단의 로스터나 해외 명단에서)
function pickedName(c: NbaCareer, id: string, style: NameStyle) {
  for (const t of Object.values(c.teams)) for (const p of [...t.players, ...t.stash]) if (p.id === id) return style === 'en' ? p.en : p.name;
  return id;
}

function DraftRoom({ c, act, nameStyle }: { c: NbaCareer; act: Act; nameStyle: NameStyle }) {
  const phone = usePhone();
  const d = c.draft!;
  const me = c.userTeamId!;
  const clock = onTheClock(d);
  const mine = myPick(c);
  const [pos, setPos] = useState<string>('all');
  const pool = [...d.pool].filter((x) => pos === 'all' || String(x.spec.pos) === pos)
    .sort((a, b) => (b.seenPeak[me] ?? 0) - (a.seenPeak[me] ?? 0) || b.ovr - a.ovr).slice(0, phone ? 30 : 60);
  const upcoming = d.order.slice(d.index, d.index + (phone ? 6 : 12));
  const ourSlots = d.order.filter((x) => x.teamId === me);
  return (
    <div className="page">
      <PageTitle title={`${d.year} 드래프트`} sub={clock ? `${clock.overall}순위 (${clock.round}라운드) · ${teamName(c, clock.teamId)} 차례` : '지명이 끝났습니다'}>
        {mine && <button className="btn small" onClick={() => act('draftAuto')} title="이번 드래프트에 남은 우리 지명을 스카우트가 평가와 포지션 보강으로 대신 고릅니다">남은 지명 스카우트에게 맡기기</button>}
      </PageTitle>
      <GrowthReport season={c.history.at(-1)} style={nameStyle} />
      {mine && <div className="notice good"><Icon name="alert" /><span><b>우리 차례입니다.</b> 아래 대상자 가운데 한 명을 고르세요. 우리 지명권: {ourSlots.map((x) => `${x.overall}순위`).join(', ')}</span></div>}
      <div className="split">
        <div className="stack">
          <Panel title="대상자" flush action={phone ? undefined : <Seg label="포지션" options={POS_FILTER} value={pos} onChange={setPos} />}>
            {phone && <div className="pad"><Seg label="포지션" options={POS_FILTER} value={pos} onChange={setPos} /></div>}
            <div className="table-wrap"><table className="data draft-pool">
              <thead><tr>{mine && <th className="l" />}{!phone && <th className="l">포지션</th>}<th className="l name">이름</th>{!phone && <th>나이</th>}{!phone && <th className="l" title="전성기에 공을 쓰는 방식 (선수 정보의 공 쓰임)">유형</th>}<th title="지금의 종합">종합</th><th title="우리 스카우트가 본 전성기 수준">{phone ? '평가' : '스카우트 평가'}</th>{!phone && <th title="리그의 평판이 본 전성기 수준">평판</th>}</tr></thead>
              <tbody>
                {pool.map((x) => (
                  <tr key={x.spec.id}>
                    {mine && <td className="l"><button className="btn small primary" onClick={() => act('draftPick', x.spec.id)}>지명</button></td>}
                    {!phone && <td className="l"><PosBadge pos={x.spec.pos} /></td>}
                    <td className="l name">
                      {phone && <><PosBadge pos={x.spec.pos} /> </>}<b>{prospectName(x, nameStyle)}</b>
                      {phone && <small className="muted"> {x.spec.age}세 · {BALL_TYPE_LABEL[ballType(x.spec)]}</small>}
                      {x.spec.arrives && x.spec.arrives > d.year && <span className="pill" style={{ marginLeft: 6 }} title="지명해도 해외에 남았다가 이 해에 합류합니다">{x.spec.arrives}년 합류</span>}
                    </td>
                    {!phone && <td>{x.spec.age}</td>}
                    {!phone && <td className="l muted" title={ballInfo(x.spec)}>{ballLabel(x.spec)}</td>}
                    <td><Attr v={x.ovr} /></td>
                    <td><Attr v={x.seenPeak[me] ?? 0} /></td>
                    {!phone && <td className="muted">{publicView(x.spec, draftClass(c.seed, d.year)?.prospects.length ?? 60, c.board?.year === d.year ? c.board.offsets : {})}</td>}
                  </tr>
                ))}
              </tbody>
            </table></div>
          </Panel>
          <p className="hint">스카우트 평가는 우리가 본 전성기 수준입니다. 오차가 있고, 리그 전체가 함께 잘못 볼 때(평판)도 있습니다. 지금의 종합은 신인 때의 실력입니다.</p>
        </div>
        <div className="stack">
          <Panel title="다음 순서">
            <ul className="lines">
              {upcoming.map((x) => (
                <li key={x.overall} className={x.teamId === me ? 'me' : ''}>
                  <span className="row"><span className="faint num">{x.overall}</span><Crest id={x.teamId} season={c.season} size={18} />{teamName(c, x.teamId)}{x.originalTeamId !== x.teamId && <span className="faint">({teamName(c, x.originalTeamId)} 지명권)</span>}</span>
                  <span className="muted">{x.round}라운드</span>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="지금까지의 지명">
            {d.picks.length ? (
              <ul className="lines">
                {[...d.picks].reverse().slice(0, phone ? 10 : 30).map((x) => (
                  <li key={x.slot.overall} className={x.slot.teamId === me ? 'me' : ''}>
                    <span className="row"><span className="faint num">{x.slot.overall}</span><Crest id={x.slot.teamId} season={c.season} size={18} />{teamName(c, x.slot.teamId)}</span>
                    <button className="name-link" onClick={() => act('openPlayer', x.prospectId)}>{pickedName(c, x.prospectId, nameStyle)}</button>
                  </li>
                ))}
              </ul>
            ) : <p className="muted">아직 지명이 없습니다. 로터리 결과 1순위는 {teamName(c, d.order[0].teamId)}입니다.</p>}
          </Panel>
        </div>
      </div>
    </div>
  );
}

export default function DraftView({ S, act }: ViewProps) {
  const c = S.career;
  const phone = usePhone();
  if (c.phase === 'draft' && c.draft) return <DraftRoom c={c} act={act} nameStyle={S.nameStyle} />;
  const last = [...c.history].reverse().find((h) => h.draft);
  const nextYear = c.season + 1;
  const cls = draftClass(c.seed, nextYear);
  const board = c.board?.year === nextYear ? c.board.offsets : {};
  const top = cls ? [...cls.prospects].map((spec) => ({ spec, view: publicView(spec, cls.prospects.length, board) })).sort((a, b) => b.view - a.view).slice(0, phone ? 15 : 30) : [];
  const ours = last ? [...c.teams[c.userTeamId!].players, ...c.teams[c.userTeamId!].stash].filter((p) => p.draft?.year === last.season + 1 && p.draft.teamId === c.userTeamId) : [];
  return (
    <div className="page">
      <PageTitle title="드래프트" sub={`정규 시즌 성적의 역순으로 뽑고, 플레이오프에 못 나간 구단은 로터리로 앞 순서를 정합니다. 파이널이 끝나면 ${nextYear} 드래프트가 열립니다.`} />
      <div className="split">
        <div className="stack">
          <Panel title={`${nextYear} 드래프트 대상자 (평판 순)`} flush>
            {top.length ? (
              <div className="table-wrap"><table className="data">
                <thead><tr><th className="l">포지션</th><th className="l name">이름</th><th>나이</th><th className="l" title="전성기에 공을 쓰는 방식">유형</th><th title="리그의 평판이 본 전성기 수준">평판</th></tr></thead>
                <tbody>
                  {top.map(({ spec, view }) => (
                    <tr key={spec.id}>
                      <td className="l"><PosBadge pos={spec.pos} /></td>
                      <td className="l name">{S.nameStyle === 'en' ? spec.name.en : spec.name.kr || spec.name.en}</td>
                      <td>{spec.age}</td><td className="l muted" title={ballInfo(spec)}>{BALL_TYPE_LABEL[ballType(spec)]}</td><td><b>{view}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            ) : <p className="muted pad">다음 드래프트가 없습니다.</p>}
          </Panel>
          <p className="hint">{nextYear > realUntil()
            ? (world().realUntil == null ? '평판은 리그 전체가 보는 눈입니다. 드래프트에는 이 세계가 만든 선수들이 나옵니다. 지명 순위별 수준은 실제 드래프트를 따르지만, 누가 얼마나 크는지는 아무도 모릅니다.'
              : `평판은 리그 전체가 보는 눈입니다. ${realUntil() + 1}년 드래프트부터는 이 세계가 만든 선수들이 나옵니다. 지명 순위별 수준은 실제 드래프트를 따르지만, 누가 얼마나 크는지는 아무도 모릅니다.`)
            : '평판은 리그 전체가 보는 눈입니다. 실제 역사의 선수들이 나오지만, 누가 몇 순위로 뽑히고 얼마나 크는지는 이 세계가 정합니다.'}</p>
        </div>
        <div className="stack">
          {last && (
            <Panel title={`${last.season + 1} 드래프트 1라운드`}>
              {ours.length > 0 && <p>우리 지명: {ours.map((p) => <button key={p.id} className="name-link" onClick={() => act('openPlayer', p.id)}>{p.draft!.pick}순위 {p.name} </button>)}</p>}
              <ul className="lines">
                {last.draft!.map((x) => (
                  <li key={x.pick} className={x.teamId === c.userTeamId ? 'me' : ''}>
                    <span className="row"><span className="faint num">{x.pick}</span><Crest id={x.teamId} season={last.season + 1} size={18} />{teamName(c, x.teamId)}</span>
                    <span>{x.name}{x.realPick && <span className="faint"> · 실제 {x.realPick}순위</span>}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <Panel title="지난 시즌">
            <p className="muted">{last ? `${seasonLabel(last.season)} 우승 ${teamName(c, last.champion)}` : '아직 이 세계의 드래프트가 열리지 않았습니다.'}</p>
          </Panel>
        </div>
      </div>
    </div>
  );
}
