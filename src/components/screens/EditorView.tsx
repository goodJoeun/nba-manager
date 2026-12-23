// 세계 고치기 (간단 편집기, RELEASE_PLAN.md 3.4절): 게임을 시작하기 전에 세계 팩을 고친다.
// 구단: 연고지·이름(한글·영문), 약칭, 두 색. 선수: 이름, 나이, 포지션, 능력치(17개), 전성기.
// 능력치는 팩에 '수준 + 포지션 원형 + 개성(tweaks)'으로 들어 있다 (draft.ts specRatings). 능력치 하나를 고치면 그 능력치의 개성만 바꿔 맞춘다.
// 고친 것은 저장 버튼을 눌러야 새 세계(또는 같은 사용자 세계의 새 판)로 남는다. 검증(validate.ts)을 통과하지 못하면 저장하지 않는다
import { useMemo, useState } from 'react';
import type { Act, GameState } from '@/state/useGame';
import type { WorldPack, PackRoster } from '@/game/world/pack';
import type { RatingKey } from '@/game/types';
import { specRatings } from '@/game/nba/draft';
import { nbaOverall } from '@/game/nba/player';
import { ARCHETYPE, RATING_KEYS } from '@/game/team/generate';
import { Icon, PosBadge, RATING_SHORT } from '@/components/shared/ui';
import { CrestMark } from '@/components/shared/crest';
import ReportBox from '@/components/layout/ReportBox';
import { askConfirm } from '@/components/shared/confirm';

const POS = ['', 'PG', 'SG', 'SF', 'PF', 'C'];
const ovrOfSpec = (p: PackRoster) => nbaOverall({ id: p.id, name: p.name.kr, pos: p.pos, ratings: specRatings(p) });

export default function EditorView({ S, act }: { S: GameState; act: Act }) {
  // 고치는 동안의 팩 (편집기를 열 때 복사해 둔 것). 바꿀 때마다 새 객체로 다시 그린다
  const [pack, setPack] = useState<WorldPack>(() => S.editing!);
  const start = pack.startSeason;
  const teams = useMemo(() => pack.franchises.filter((f) => f.from <= start), [pack, start]);
  const [teamId, setTeamId] = useState(teams[0]?.id ?? '');
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [tab, setTab] = useState<'team' | 'players'>('team');
  const [dirty, setDirty] = useState(false);

  const change = (f: (p: WorldPack) => void) => { const next = structuredClone(pack); f(next); setPack(next); setDirty(true); };
  const team = pack.franchises.find((f) => f.id === teamId);
  const roster = useMemo(() => pack.rosters.filter((p) => p.teamId === teamId).sort((a, b) => ovrOfSpec(b) - ovrOfSpec(a)), [pack, teamId]);
  const player = playerId ? pack.rosters.find((p) => p.id === playerId) : undefined;
  const editTeam = (f: (t: NonNullable<typeof team>) => void) => change((p) => { const t = p.franchises.find((x) => x.id === teamId); if (t) f(t); });
  const editPlayer = (f: (x: PackRoster) => void) => change((p) => { const x = p.rosters.find((y) => y.id === playerId); if (x) f(x); });
  const look = team?.look ?? { abbr: teamId, colors: ['#334155', '#94a3b8'] as [string, string] };

  // 능력치 하나를 target으로: 그 능력치의 개성만 바꾼다 (자유투는 원형에 8이 더 붙는다)
  const setRating = (k: RatingKey, target: number) => editPlayer((x) => {
    const base = x.level + (k === 'ft' ? 8 : 0) + (ARCHETYPE[x.pos][k] ?? 0);
    x.tweaks = { ...x.tweaks, [k]: Math.round(target - base) };
  });
  // 포지션을 바꿔도 능력치는 그대로 두도록 개성을 다시 맞춘다
  const setPos = (pos: number) => editPlayer((x) => {
    const before = specRatings(x);
    x.pos = pos;
    for (const k of RATING_KEYS) x.tweaks[k] = Math.round(before[k] - x.level - (k === 'ft' ? 8 : 0) - (ARCHETYPE[pos][k] ?? 0));
  });

  const leave = () => { if (!dirty) act('worlds'); else void askConfirm('고친 것을 저장하지 않고 나갈까요?', { ok: '나가기', danger: true }).then((yes) => { if (yes) act('worlds'); }); };

  return (
    <div className="pick editor">
      <header className="pick-top">
        <button className="btn ghost small pick-back" onClick={leave}><Icon name="back" />세계 고르기</button>
        <div className="pick-brand">
          <h1>세계 고치기</h1>
          <span>{pack.title.kr || pack.title.en}{dirty ? ' · 고친 것이 있습니다' : ''}</span>
        </div>
      </header>

      <div className="editor-top">
        <label className="field">세계 이름
          <input value={pack.title.kr} maxLength={40} onChange={(e) => { const v = e.target.value; change((p) => { p.title = { ...p.title, kr: v }; }); }} />
        </label>
        <label className="field">리그 이름
          <input value={pack.league.name.kr} maxLength={30} onChange={(e) => { const v = e.target.value; change((p) => { p.league = { ...p.league, name: { ...p.league.name, kr: v } }; }); }} />
        </label>
        <button className="btn primary" disabled={!dirty} onClick={() => act('saveWorld', pack)}>저장{pack.id === 'default' || pack.id.startsWith('random-') ? ' (새 세계로)' : ''}</button>
      </div>

      <main className="editor-main">
        <nav className="editor-teams" aria-label="구단">
          {teams.map((f) => (
            <button key={f.id} className={f.id === teamId ? 'on' : ''} aria-pressed={f.id === teamId} onClick={() => { setTeamId(f.id); setPlayerId(null); }}>
              <CrestMark abbr={f.look?.abbr ?? f.id} colors={f.look?.colors ?? ['#334155', '#94a3b8']} size={26} />
              <span>{f.city.kr} {f.name.kr}</span>
            </button>
          ))}
        </nav>

        {team && (
          <section className="editor-body">
            <div className="seg editor-tabs" role="tablist">
              <button role="tab" aria-selected={tab === 'team'} className={tab === 'team' ? 'on' : ''} onClick={() => setTab('team')}>구단</button>
              <button role="tab" aria-selected={tab === 'players'} className={tab === 'players' ? 'on' : ''} onClick={() => setTab('players')}>선수 {roster.length}명</button>
            </div>

            {tab === 'team' ? (
              <div className="editor-form">
                <div className="editor-crest"><CrestMark abbr={look.abbr} colors={look.colors} size={72} /></div>
                <label className="field">연고지 (한글)<input value={team.city.kr} maxLength={16} onChange={(e) => { const v = e.target.value; editTeam((t) => { t.city = { ...t.city, kr: v }; }); }} /></label>
                <label className="field">연고지 (영문)<input value={team.city.en} maxLength={24} onChange={(e) => { const v = e.target.value; editTeam((t) => { t.city = { ...t.city, en: v }; }); }} /></label>
                <label className="field">이름 (한글)<input value={team.name.kr} maxLength={16} onChange={(e) => { const v = e.target.value; editTeam((t) => { t.name = { ...t.name, kr: v }; }); }} /></label>
                <label className="field">이름 (영문)<input value={team.name.en} maxLength={24} onChange={(e) => { const v = e.target.value; editTeam((t) => { t.name = { ...t.name, en: v }; }); }} /></label>
                <label className="field">약칭 (1~4자)<input value={look.abbr} maxLength={4} onChange={(e) => { const v = e.target.value.toUpperCase(); editTeam((t) => { t.look = { ...look, ...t.look, abbr: v }; }); }} /></label>
                <label className="field">주 색<input type="color" value={look.colors[0]} onChange={(e) => { const v = e.target.value; editTeam((t) => { t.look = { ...look, ...t.look, colors: [v, look.colors[1]] }; }); }} /></label>
                <label className="field">보조 색<input type="color" value={look.colors[1]} onChange={(e) => { const v = e.target.value; editTeam((t) => { t.look = { ...look, ...t.look, colors: [look.colors[0], v] }; }); }} /></label>
                <label className="field">구단 전통 (0~100)
                  <input type="number" min={0} max={100} value={team.tradition ?? 50} onChange={(e) => { const v = Math.max(0, Math.min(100, Number(e.target.value) || 0)); editTeam((t) => { t.tradition = v; }); }} />
                </label>
                <p className="hint">구단 전통은 시즌이 지나며 구단 수준이 되돌아가는 곳입니다. 높으면 자유계약 선수가 오고 싶어 합니다.</p>
              </div>
            ) : (
              <div className="editor-players">
                <ul className="lines editor-roster">
                  {roster.map((p) => (
                    <li key={p.id}>
                      <button className={p.id === playerId ? 'on' : ''} onClick={() => setPlayerId(p.id)}>
                        <PosBadge pos={p.pos} /><b>{p.name.kr}</b><span className="muted">{p.age}세</span><span className="attr">{ovrOfSpec(p)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {player ? (
                  <div className="editor-form">
                    <label className="field">이름 (한글)<input value={player.name.kr} maxLength={20} onChange={(e) => { const v = e.target.value; editPlayer((x) => { x.name = { ...x.name, kr: v }; }); }} /></label>
                    <label className="field">이름 (영문)<input value={player.name.en} maxLength={30} onChange={(e) => { const v = e.target.value; editPlayer((x) => { x.name = { ...x.name, en: v }; }); }} /></label>
                    <label className="field">나이<input type="number" min={18} max={42} value={player.age} onChange={(e) => { const v = Math.max(18, Math.min(42, Number(e.target.value) || 18)); editPlayer((x) => { x.age = v; }); }} /></label>
                    <label className="field">포지션
                      <select value={player.pos} onChange={(e) => setPos(Number(e.target.value))}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{POS[n]}</option>)}</select>
                    </label>
                    <label className="field">전성기 (잠재력)<input type="number" min={30} max={99} value={player.peak} onChange={(e) => { const v = Math.max(30, Math.min(99, Number(e.target.value) || 30)); editPlayer((x) => { x.peak = v; }); }} /></label>
                    <div className="editor-ovr"><small>종합</small><b>{ovrOfSpec(player)}</b></div>
                    <div className="editor-ratings">
                      {RATING_KEYS.map((k) => {
                        const v = specRatings(player)[k];
                        return (
                          <label key={k} className="rating-field"><span>{RATING_SHORT[k]}</span>
                            <input type="range" min={5} max={99} value={v} onChange={(e) => setRating(k, Number(e.target.value))} />
                            <b>{v}</b>
                          </label>
                        );
                      })}
                    </div>
                    <p className="hint">능력치는 게임을 시작할 때 그대로 들어갑니다 (드래프트 풀과 달리 흔들지 않습니다). 전성기는 선수가 자라서 닿을 종합의 기대값입니다.</p>
                  </div>
                ) : <p className="muted editor-empty">고칠 선수를 고르세요.</p>}
              </div>
            )}
          </section>
        )}
      </main>
      {S.report && <ReportBox report={S.report} onClose={() => act('dismissReport')} />}
    </div>
  );
}
