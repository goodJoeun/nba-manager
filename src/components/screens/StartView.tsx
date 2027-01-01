// 구단 고르기: 고른 세계의 첫 시즌 구단 가운데 하나를 맡는다 (실제 팩은 1984-85 시즌의 23개, 기본 세계는 30개). 위에 콘퍼런스 탭, 왼쪽에 문장 격자(전력 순), 오른쪽에 고른 구단의 정보와 시작 버튼.
// 문장을 누르면 바로 시작하지 않고 오른쪽에 정보를 보여 준 뒤, 시작 버튼으로 확정한다
import { useEffect, useMemo, useRef, useState } from 'react';
import { clubsOf, createNbaCareer, teamName, teamStrength } from '@/game/nba/league';
import { ovrOf } from '@/game/nba/player';
import { ballLabel } from '@/game/nba/ball';
import { GOAL_LABEL, goalFor } from '@/game/nba/owner';
import { SLOTS } from '@/state/useGame';
import type { Act, GameState } from '@/state/useGame';
import { Attr, Icon, PHONE_QUERY, PosBadge, Seg, usePhone } from '@/components/shared/ui';
import { Crest, clubVarsOf } from '@/components/shared/crest';
import { nameOf, ro } from '@/components/shared/nba';
import { seasonLabel } from '@/game/nba/calendar';
import { seasonRules } from '@/game/nba/rules';
import { realUntil, startSeasonOf, world } from '@/game/world/world';
import { DIFFICULTY, difficulties } from '@/game/nba/difficulty';
import { BRAND } from '@/platform/brand';

const CONF = { east: '동부 콘퍼런스', west: '서부 콘퍼런스' } as const;
const DIV: Record<string, string> = { atlantic: '애틀랜틱', central: '센트럴', midwest: '미드웨스트', pacific: '퍼시픽', southeast: '사우스이스트', northwest: '노스웨스트', southwest: '사우스웨스트' };
// 난이도: 지금 전력과 3년 뒤 어림을 섞은 점수의 순위 (src/game/nba/difficulty.ts)
const DIFF_LABEL = DIFFICULTY.labels;

export default function StartView({ S, act }: { S: GameState; act: Act }) {
  // 미리 보기 세계: 시작 버튼을 누르면 같은 시드로 다시 만든다
  const preview = useMemo(() => createNbaCareer({ seed: S.startSeed }), [S.startSeed]);
  const start = startSeasonOf();
  const rules = seasonRules(start);
  const clubs = clubsOf(start);
  const real = realUntil() > start; // 첫 드래프트들이 팩에 실려 있다 (실제 역사의 선수들)
  const ranked = useMemo(() => clubs.map((x) => ({ id: x.id, power: teamStrength(preview.teams[x.id]) })).sort((a, b) => b.power - a.power), [preview]); // eslint-disable-line react-hooks/exhaustive-deps
  const rankOf = (id: string) => ranked.findIndex((x) => x.id === id) + 1;
  const diff = useMemo(() => difficulties(preview, clubs.map((x) => x.id)), [preview]); // eslint-disable-line react-hooks/exhaustive-deps
  const laterRank = useMemo(() => new Map([...diff].sort((a, b) => b[1].later - a[1].later).map(([id], i) => [id, i + 1])), [diff]);
  const [conf, setConf] = useState<'east' | 'west'>('east');
  const [picked, setPicked] = useState<string | null>(null);
  const [firing, setFiring] = useState('on'); // 구단주의 신임이 바닥나면 해임되는가 (계획서 16절 8번)
  const startRef = useRef<HTMLButtonElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!picked) return;
    startRef.current?.focus({ preventScroll: true });
    if (window.matchMedia(PHONE_QUERY).matches) detailRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [picked]);

  // 키보드: 화살표로 문장 사이를 옮겨 다니고(Enter로 고른다), Esc는 '다시 고르기'다. 들어오면 첫 구단에 초점을 둔다
  const phone = usePhone();
  const gridRef = useRef<HTMLDivElement>(null);
  const unpick = () => {
    const id = picked;
    setPicked(null);
    if (id) requestAnimationFrame(() => gridRef.current?.querySelector<HTMLElement>(`[data-club="${id}"]`)?.focus({ preventScroll: true }));
  };
  const pickedRef = useRef(picked);
  pickedRef.current = picked;
  const unpickRef = useRef(unpick);
  unpickRef.current = unpick;
  useEffect(() => { if (!phone) gridRef.current?.querySelector<HTMLElement>('.logo-btn')?.focus({ preventScroll: true }); }, [conf]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      if (e.key === 'Escape') { if (pickedRef.current) { e.preventDefault(); unpickRef.current(); } return; }
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -2, ArrowDown: 2 }[e.key];
      const grid = gridRef.current;
      if (!step || !grid) return;
      const at = document.activeElement as HTMLElement | null;
      if (at?.closest('input, select, textarea, [role="radiogroup"], [role="tablist"]')) return;
      const items = [...grid.querySelectorAll<HTMLElement>('.logo-btn')];
      const i = items.indexOf(at as HTMLElement);
      // 위아래는 격자의 한 줄(칸 수)만큼 옮긴다
      const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length || 1;
      // 격자 밖(시작 버튼 등)에 초점이 있었으면 고른 구단에서, 없으면 첫 구단에서 시작한다
      const j = i < 0 ? Math.max(0, items.findIndex((x) => x.dataset.club === pickedRef.current)) : i + (Math.abs(step) === 2 ? Math.sign(step) * cols : step);
      e.preventDefault();
      if (j >= 0 && j < items.length) { items[j].focus(); items[j].scrollIntoView({ block: 'nearest' }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const team = picked ? preview.teams[picked] : null;
  const top = team ? [...team.players].sort((a, b) => ovrOf(b) - ovrOf(a)) : [];
  const rank = picked ? rankOf(picked) : 0;
  const d = picked ? diff.get(picked)! : null;
  const level = d?.level ?? 0;
  const young = top.filter((p) => p.age <= 23).sort((a, b) => b.curve.peak - a.curve.peak).slice(0, 2);
  const list = ranked.filter((x) => clubs.find((y) => y.id === x.id)!.conference === conf);
  const avgAge = top.length ? top.slice(0, 8).reduce((s, p) => s + p.age, 0) / Math.min(8, top.length) : 0;

  return (
    <div className="pick">
      <header className="pick-top">
        <button className="btn ghost small pick-back" onClick={() => act('worlds')}><Icon name="back" />세계 고르기</button>
        <div className="pick-brand">
          <h1>{BRAND.title}</h1>
          <span>{world().title.kr || world().title.en} · {seasonLabel(start)} 시즌부터 운영할 구단을 고르세요</span>
        </div>
      </header>

      <nav className="pick-tabs" role="tablist" aria-label="콘퍼런스 선택">
        {(['east', 'west'] as const).map((k) => (
          <button key={k} role="tab" aria-selected={k === conf} className={k === conf ? 'on' : ''} onClick={() => { setConf(k); setPicked(null); }}>{CONF[k]}</button>
        ))}
      </nav>

      <main className="pick-main">
        <section className="pick-half" aria-label={CONF[conf]}>
          <h2>{CONF[conf]}</h2>
          <p className="pick-sub">{list.length}개 구단 · 전력이 강한 순서</p>
          <div ref={gridRef} className="logo-grid">
            {list.map(({ id, power }) => {
              const r = rankOf(id), lv = diff.get(id)!.level;
              const div = clubs.find((y) => y.id === id)!.division;
              return (
                <button key={id} data-club={id} className={`logo-btn ${picked === id ? 'on' : ''}`} aria-pressed={picked === id} style={clubVarsOf(id, start)}
                  title={`${teamName(preview, id)} · ${DIV[div] ?? div} · 팀 전력 ${Math.round(power)} (리그 ${r}위) · 난이도 ${DIFF_LABEL[lv]}`}
                  onClick={() => setPicked(id)}>
                  <span className="logo-ring"><Crest id={id} season={start} size={46} /></span>
                  <b>{teamName(preview, id)}</b>
                  <i>전력 {Math.round(power)} · <span className={`diff d${lv}`}>{DIFF_LABEL[lv]}</span></i>
                </button>
              );
            })}
          </div>
          <p className="hint pick-note">정규 시즌 82경기 뒤 콘퍼런스마다 8개 구단이 플레이오프에 나갑니다{rules.playIn ? ' (7~10위는 플레이인 토너먼트로 마지막 두 자리를 다툽니다)' : ''}. {rules.firstRoundBestOf === 5 ? '1라운드는 5전 3선승, 그 뒤는 7전 4선승입니다.' : '모든 라운드가 7전 4선승입니다.'}</p>
        </section>

        <section ref={detailRef} className="pick-half pick-detail" aria-live="polite" style={picked ? clubVarsOf(picked, start) : undefined}>
          {team && picked ? (
            <>
              <div className="pd-head">
                <span className="logo-ring big"><Crest id={picked} season={start} size={64} /></span>
                <div>
                  <span className="eyebrow">{CONF[conf]} · 전력 {rank}위 / {clubs.length}</span>
                  <h2>{teamName(preview, picked)}</h2>
                  <span className="muted">{top.slice(0, 3).map((p) => nameOf(p, S.nameStyle)).join(', ')}</span>
                </div>
              </div>
              <div className="pd-stats">
                <div><small>팀 전력</small><Attr v={Math.round(teamStrength(team))} big /></div>
                <div><small>구단 수준</small><b>{Math.round(team.prestige)}</b></div>
                <div><small>난이도</small><b className={`diff d${level}`} title="지금 전력과 3년 뒤 주축의 어림을 함께 본 순위입니다. 젊은 유망주가 많으면 쉬워지고, 주축이 늙었으면 어려워집니다.">{DIFF_LABEL[level]}</b></div>
                <div><small>주축 평균 나이</small><b title="종합 상위 8명">{avgAge.toFixed(1)}세</b></div>
              </div>
              <ul className="lines pd-lines">
                {top.slice(0, 5).map((p) => (
                  <li key={p.id}>
                    <span className="pd-ace"><PosBadge pos={p.pos} /><b>{nameOf(p, S.nameStyle)}</b><span className="muted">{p.age}세 · {ballLabel(p)}</span></span>
                    <Attr v={ovrOf(p)} />
                  </li>
                ))}
                {d && (
                  <li>
                    <span className="muted">앞날</span>
                    <span title="주축의 나이와 경력으로 본 3년 뒤 종합 상위 8명의 평균입니다 (구단들이 보는 어림).">
                      3년 뒤 전력 {Math.round(d.later)} (리그 {laterRank.get(picked)}위{d.later - d.now >= 1 ? ', 오름' : d.later - d.now <= -1 ? ', 내림' : ''})
                    </span>
                  </li>
                )}
                {d && <li><span className="muted">연봉 여유</span><span title="다음 시즌에 이미 묶인 연봉을 뺀 몫입니다 (샐러리캡 = 100%). FA를 잡거나 트레이드로 연봉을 받아올 여지입니다.">{d.room >= 0 ? `다음 시즌 캡의 ${Math.round(d.room * 100)}%` : `다음 시즌 이미 캡을 ${Math.round(-d.room * 100)}% 넘김`}</span></li>}
                {young.length > 0 && <li><span className="muted">젊은 선수</span><span>{young.map((p) => `${nameOf(p, S.nameStyle)} (${p.age}세)`).join(' · ')}</span></li>}
                <li><span className="muted">구단주의 목표</span><span title="개막 전 전력과 구단 수준을 콘퍼런스의 다른 구단과 견줘 정합니다. 시즌이 끝나면 목표와 견줘 신임이 오르내립니다.">{GOAL_LABEL[goalFor(preview, picked).tier]}</span></li>
              </ul>
              <div className="pd-firing">
                <span className="muted">해임</span>
                <Seg label="해임" options={{ on: '있음', off: '없음' }} value={firing} onChange={setFiring}
                  titles={{ on: '구단주의 신임이 바닥나면 해임되고, 다른 구단의 제안을 받아 이어 하거나 끝냅니다.', off: '신임이 바닥나도 자리를 지킵니다. 목표와 신임은 그대로 있습니다.' }} />
                <span className="hint">{firing === 'on' ? '신임이 바닥나면 해임되고 다른 구단으로 옮겨 이어 합니다.' : '한 구단을 끝까지 맡습니다. 시작한 뒤에는 바꿀 수 없습니다.'}</span>
              </div>
              <div className="pd-cta">
                <button className="btn" onClick={unpick}>다시 고르기</button>
                <button ref={startRef} className="btn primary" disabled={!S.slot} title={S.slot ? `${S.slot}번 칸에 저장됩니다` : '빈 세이브 칸이 없습니다'} onClick={() => act('start', picked, firing === 'on')}>
                  {ro(teamName(preview, picked))} 시작<Icon name="next" />
                </button>
              </div>
              <p className="hint">해임되지 않는 한 구단을 바꿀 수 없습니다. 감독은 전술·훈련·드래프트·트레이드·계약을 정하고, 정하지 않은 계약은 구단 프런트가 맡습니다.</p>
            </>
          ) : (
            <div className="pd-empty">
              <Icon name="squad" />
              <b>구단을 골라 주세요</b>
              <p className="muted">문장을 누르면 전력과 주축 선수를 여기에서 보여 줍니다. {start}년 드래프트가 끝난 뒤의 개막 로스터로 시작하고, {real ? '그 뒤의 드래프트는 팩에 실린 선수들이 이 세계의 성적 순서대로 나옵니다.' : '그 뒤의 드래프트는 해마다 새로 만들어진 유망주들이 나옵니다.'}</p>
            </div>
          )}
        </section>
      </main>

      {S.slots.some(Boolean) && (
        <section className="slots pick-slots" aria-label="세이브 칸">
          {SLOTS.map((n, i) => {
            const s = S.slots[i];
            return s ? (
              <div key={n} className="slot" style={clubVarsOf(s.teamId, s.season, s.look)}>
                <Crest id={s.teamId} season={s.season} size={34} look={s.look} />
                <div className="slot-body"><small>{n}번 칸</small><b>{s.team}</b><span>{s.when}</span></div>
                <div className="slot-acts">
                  <button className="btn primary small" onClick={() => act('load', n)}>{s.done ? '기록 보기' : '이어 하기'}</button>
                  <button className="btn ghost small" onClick={() => act('deleteSlot', n)}>지우기</button>
                </div>
              </div>
            ) : (
              <div key={n} className={`slot empty ${S.slot === n ? 'on' : ''}`}>
                <div className="slot-body"><small>{n}번 칸</small><b>빈 칸</b><span>{S.slot === n ? '새 게임이 여기에 저장됩니다' : ''}</span></div>
              </div>
            );
          })}
        </section>
      )}

      <footer className="pick-foot">
        <div className="pick-opts">
          <span className="muted">이름 표기</span>
          <Seg label="선수 이름 표기" options={{ kr: '한글', en: '영문' }} value={S.nameStyle} onChange={(v) => act('nameStyle', v as 'kr' | 'en')} />
        </div>
        <span className={`pick-save ${S.slot ? 'ok' : 'full'}`}>
          {S.slot ? `${S.slot}번 칸에 자동 저장` : `세이브 칸 ${SLOTS.length}개가 모두 찼습니다 · 칸 하나를 지워야 시작할 수 있습니다`}
        </span>
      </footer>
    </div>
  );
}
