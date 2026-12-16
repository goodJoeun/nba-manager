// 구단 고르기: 1984-85 시즌의 23개 구단 가운데 하나를 맡는다. 위에 콘퍼런스 탭, 왼쪽에 문장 격자(전력 순), 오른쪽에 고른 구단의 정보와 시작 버튼.
// 문장을 누르면 바로 시작하지 않고 오른쪽에 정보를 보여 준 뒤, 시작 버튼으로 확정한다
import { useEffect, useMemo, useRef, useState } from 'react';
import { clubsOf, createNbaCareer, teamName, teamStrength } from '@/game/nba/league';
import { seasonRules } from '@/game/nba/rules';
import { seasonLabel } from '@/game/nba/calendar';
import type { NbaCareer } from '@/game/nba/types';
import { trialMode, trialWorld } from '@/state/trial';
import { ovrOf } from '@/game/nba/player';
import { ballLabel } from '@/game/nba/ball';
import { GOAL_LABEL, goalFor } from '@/game/nba/owner';
import { SLOTS } from '@/state/useGame';
import type { Act, GameState } from '@/state/useGame';
import { Attr, Icon, PosBadge, Seg } from '@/components/shared/ui';
import { Crest, clubVarsOf } from '@/components/shared/crest';
import { nameOf } from '@/components/shared/nba';

const CONF = { east: '동부 콘퍼런스', west: '서부 콘퍼런스' } as const;
const DIV: Record<string, string> = { atlantic: '애틀랜틱', central: '센트럴', midwest: '미드웨스트', pacific: '퍼시픽', southeast: '사우스이스트', northwest: '노스웨스트', southwest: '사우스웨스트' };
// 전력 순위로 본 난이도 (23개 구단 가운데)
const DIFFICULTY = ['쉬움', '보통', '어려움', '매우 어려움'];
const levelOf = (rank: number) => (rank <= 4 ? 0 : rank <= 11 ? 1 : rank <= 18 ? 2 : 3);

export default function StartView({ S, act }: { S: GameState; act: Act }) {
  // 미리 보기 세계: 시작 버튼을 누르면 같은 시드로 다시 만든다. 시험판(?trial)이면 2026-27 개막의 세계 (src/state/trial.ts)
  const trial = useMemo(() => trialMode(), []);
  const [trialPreview, setTrialPreview] = useState<NbaCareer | null | undefined>(undefined);
  useEffect(() => { if (trial) void trialWorld().then(setTrialPreview); }, [trial]);
  const real = useMemo(() => (trial ? null : createNbaCareer({ seed: S.startSeed })), [S.startSeed, trial]);
  const preview = trial ? trialPreview ?? null : real;
  const season = preview?.season ?? 1984;
  const clubs = clubsOf(season);
  const ranked = useMemo(() => (preview ? clubs.map((x) => ({ id: x.id, power: teamStrength(preview.teams[x.id]) })).sort((a, b) => b.power - a.power) : []), [preview]); // eslint-disable-line react-hooks/exhaustive-deps
  const rankOf = (id: string) => ranked.findIndex((x) => x.id === id) + 1;
  const [conf, setConf] = useState<'east' | 'west'>('east');
  const [picked, setPicked] = useState<string | null>(null);
  const [firing, setFiring] = useState('on'); // 구단주의 신임이 바닥나면 해임되는가 (계획서 16절 8번)
  const startRef = useRef<HTMLButtonElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!picked) return;
    startRef.current?.focus({ preventScroll: true });
    if (window.matchMedia('(max-width: 860px)').matches) detailRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [picked]);

  const team = picked && preview ? preview.teams[picked] : null;
  const top = team ? [...team.players].sort((a, b) => ovrOf(b) - ovrOf(a)) : [];
  const rank = picked ? rankOf(picked) : 0;
  const level = levelOf(rank);
  const young = top.filter((p) => p.age <= 23).sort((a, b) => b.curve.peak - a.curve.peak).slice(0, 2);
  const list = ranked.filter((x) => clubs.find((y) => y.id === x.id)!.conference === conf);
  const avgAge = top.length ? top.slice(0, 8).reduce((s, p) => s + p.age, 0) / Math.min(8, top.length) : 0;
  const rules = seasonRules(season);
  if (!preview) {
    return (
      <div className="pick">
        <p className="muted pad">{trial && trialPreview === null ? '시험판 세계 파일이 없습니다. node scripts/trial/make-world.ts 로 만들어 주세요.' : '세계를 불러오는 중입니다…'}</p>
      </div>
    );
  }

  return (
    <div className="pick">
      <header className="pick-top">
        <button className="btn ghost small pick-back" onClick={() => act('title')}><Icon name="back" />표지로</button>
        <div className="pick-brand">
          <h1>NBA <em>MANAGER</em></h1>
          <span>{seasonLabel(season)} 시즌부터 운영할 구단을 고르세요</span>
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
          <div className="logo-grid">
            {list.map(({ id, power }) => {
              const r = rankOf(id), lv = levelOf(r);
              const div = clubs.find((y) => y.id === id)!.division;
              return (
                <button key={id} className={`logo-btn ${picked === id ? 'on' : ''}`} aria-pressed={picked === id} style={clubVarsOf(id, season)}
                  title={`${teamName(preview, id)} · ${DIV[div] ?? div} · 팀 전력 ${Math.round(power)} (리그 ${r}위) · 난이도 ${DIFFICULTY[lv]}`}
                  onClick={() => setPicked(id)}>
                  <span className="logo-ring"><Crest id={id} season={season} size={46} /></span>
                  <b>{teamName(preview, id)}</b>
                  <i>전력 {Math.round(power)} · <span className={`diff d${lv}`}>{DIFFICULTY[lv]}</span></i>
                </button>
              );
            })}
          </div>
          <p className="hint pick-note">정규 시즌 82경기 뒤 콘퍼런스마다 8개 구단이 플레이오프에 나갑니다{rules.playIn ? ' (7~10위는 플레이-인으로 마지막 두 자리를 다툽니다)' : ''}. {rules.firstRoundBestOf === 5 ? '1라운드는 5전 3선승, 그 뒤는 7전 4선승입니다.' : '모든 라운드가 7전 4선승입니다.'}</p>
        </section>

        <section ref={detailRef} className="pick-half pick-detail" aria-live="polite" style={picked ? clubVarsOf(picked, season) : undefined}>
          {team && picked ? (
            <>
              <div className="pd-head">
                <span className="logo-ring big"><Crest id={picked} season={season} size={64} /></span>
                <div>
                  <span className="eyebrow">{CONF[conf]} · 전력 {rank}위 / {clubs.length}</span>
                  <h2>{teamName(preview, picked)}</h2>
                  <span className="muted">{top.slice(0, 3).map((p) => nameOf(p, S.nameStyle)).join(', ')}</span>
                </div>
              </div>
              <div className="pd-stats">
                <div><small>팀 전력</small><Attr v={Math.round(teamStrength(team))} big /></div>
                <div><small>구단 수준</small><b>{Math.round(team.prestige)}</b></div>
                <div><small>난이도</small><b className={`diff d${level}`}>{DIFFICULTY[level]}</b></div>
                <div><small>주축 평균 나이</small><b title="종합 상위 8명">{avgAge.toFixed(1)}세</b></div>
              </div>
              <ul className="lines pd-lines">
                {top.slice(0, 5).map((p) => (
                  <li key={p.id}>
                    <span className="pd-ace"><PosBadge pos={p.pos} /><b>{nameOf(p, S.nameStyle)}</b><span className="muted">{p.age}세 · {ballLabel(p)}</span></span>
                    <Attr v={ovrOf(p)} />
                  </li>
                ))}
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
                <button className="btn" onClick={() => setPicked(null)}>다시 고르기</button>
                <button ref={startRef} className="btn primary" disabled={!S.slot} title={S.slot ? `${S.slot}번 칸에 저장됩니다` : '빈 세이브 칸이 없습니다'} onClick={() => act('start', picked, firing === 'on', trial ? structuredClone(preview) : undefined)}>
                  {teamName(preview, picked)}로 시작<Icon name="next" />
                </button>
              </div>
              <p className="hint">해임되지 않는 한 구단을 바꿀 수 없습니다. 감독은 전술·훈련·드래프트·트레이드·계약을 정하고, 정하지 않은 계약은 구단 프런트가 맡습니다.</p>
            </>
          ) : (
            <div className="pd-empty">
              <Icon name="squad" />
              <b>구단을 골라 주세요</b>
              <p className="muted">문장을 누르면 전력과 주축 선수를 여기에서 보여 줍니다. {trial ? '시험판: 2026-27 개막의 세계에서 시작합니다. 드래프트에는 이 세계가 만든 선수들이 나옵니다.' : '1984년 드래프트가 끝난 뒤의 개막 로스터로 시작하고, 그 뒤의 드래프트는 실제 역사의 선수들이 이 세계의 성적 순서대로 나옵니다.'}</p>
            </div>
          )}
        </section>
      </main>

      {S.slots.some(Boolean) && (
        <section className="slots pick-slots" aria-label="세이브 칸">
          {SLOTS.map((n, i) => {
            const s = S.slots[i];
            return s ? (
              <div key={n} className="slot" style={clubVarsOf(s.teamId, s.season)}>
                <Crest id={s.teamId} season={s.season} size={34} />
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
