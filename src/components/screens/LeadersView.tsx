// 리그 리더: 이번 시즌 경기당 기록 순위 (경기 수가 시즌의 70%를 넘는 선수. 시즌 초에는 우리 구단 경기 수의 70%)
import { useState } from 'react';
import { allPlayers, teamName } from '@/game/nba/league';
import { lookOf } from '@/game/world/world';
import { ovrOf, perGame, rebounds } from '@/game/nba/player';
import { seasonLabel } from '@/game/nba/calendar';
import type { NbaPlayer } from '@/game/nba/types';
import { PageTitle, Panel, PosBadge, Seg, usePhone } from '@/components/shared/ui';
import type { ViewProps } from '@/components/shared/ui';
import { Crest } from '@/components/shared/crest';
import { nameOf } from '@/components/shared/nba';

type Key = 'pts' | 'reb' | 'ast' | 'stl' | 'blk' | 'fg' | 'tp' | 'ft' | 'min';
const LABEL: Record<Key, string> = { pts: '득점', reb: '리바운드', ast: '어시스트', stl: '가로채기', blk: '블록', fg: '야투율', tp: '3점 성공률', ft: '자유투 성공률', min: '출전 시간' };
const value = (p: NbaPlayer, k: Key) => {
  const s = p.stats;
  if (k === 'reb') return s.gp ? rebounds(s) / s.gp : 0;
  if (k === 'fg') return s.fga ? s.fgm / s.fga : 0;
  if (k === 'tp') return s.tpa ? s.tpm / s.tpa : 0;
  if (k === 'ft') return s.fta ? s.ftm / s.fta : 0;
  if (k === 'min') return perGame(s, 'sec') / 60;
  return perGame(s, k);
};
// 성공률은 시도가 충분한 선수만 (경기당 야투 5개, 3점 1.5개, 자유투 2개)
const enough = (p: NbaPlayer, k: Key) => (k === 'fg' ? p.stats.fga >= 5 * p.stats.gp : k === 'tp' ? p.stats.tpa >= 1.5 * p.stats.gp : k === 'ft' ? p.stats.fta >= 2 * p.stats.gp : true);
const fmt = (v: number, k: Key) => (k === 'fg' || k === 'tp' || k === 'ft' ? v.toFixed(3).replace(/^0/, '') : v.toFixed(1));

export default function LeadersView({ S, act }: ViewProps) {
  const c = S.career;
  const phone = usePhone();
  const [key, setKey] = useState<Key>('pts');
  const teamOf = new Map(Object.values(c.teams).flatMap((t) => t.players.map((p) => [p.id, t.id] as const)));
  const games = Math.max(0, ...Object.values(c.standings).map((r) => r.w + r.l));
  const minGames = Math.max(1, Math.floor(games * 0.7));
  const rows = allPlayers(c).filter((p) => p.stats.gp >= minGames && enough(p, key)).sort((a, b) => value(b, key) - value(a, key)).slice(0, phone ? 20 : 30);
  const options = Object.fromEntries((phone ? (['pts', 'reb', 'ast', 'stl', 'blk', 'fg'] as Key[]) : (Object.keys(LABEL) as Key[])).map((k) => [k, LABEL[k]]));
  return (
    <div className="page">
      <PageTitle title="리그 리더" sub={`${seasonLabel(c.season)} 정규 시즌 · ${minGames}경기 넘게 뛴 선수`} />
      <Seg label="기록" options={options} value={key} onChange={(v) => setKey(v as Key)} />
      <Panel title={LABEL[key]} flush>
        {rows.length ? (
          <div className="table-wrap"><table className="data fit">
            <thead><tr><th className="l">순위</th><th className="l name">선수</th><th className="l">구단</th><th>경기</th><th>{LABEL[key]}</th>{!phone && <th>종합</th>}</tr></thead>
            <tbody>
              {rows.map((p, i) => {
                const tid = teamOf.get(p.id);
                return (
                  <tr key={p.id} className={`click ${tid === c.userTeamId ? 'me' : ''}`} onClick={() => act('openPlayer', p.id)}>
                    <td className="l faint num">{i + 1}</td>
                    <td className="l name"><PosBadge pos={p.pos} /> <button type="button" className="name-link">{nameOf(p, S.nameStyle)}</button></td>
                    <td className="l">{tid && <span className="row"><Crest id={tid} season={c.season} size={16} />{phone ? lookOf(tid, c.season).abbr : teamName(c, tid)}</span>}</td>
                    <td>{p.stats.gp}</td>
                    <td><b>{fmt(value(p, key), key)}</b></td>
                    {!phone && <td>{ovrOf(p)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        ) : <p className="muted pad">아직 기록이 쌓이지 않았습니다. 경기를 몇 번 치르면 순위가 나옵니다.</p>}
      </Panel>
    </div>
  );
}
