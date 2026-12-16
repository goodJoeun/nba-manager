'use client';

// 성능 재기 (?bench): 이 기기에서 무인 시즌이 얼마나 걸리는지 잰다 (RELEASE_PLAN 7절).
// 한 시즌을 정규 시즌(개막 전 포함)·플레이오프·오프시즌(드래프트, FA, 은퇴, 다음 개막 준비)으로 나눠 잰다.
// RELEASE_PLAN 7절의 선: '플레이오프까지'(정규) 15초 안, 오프시즌 3초 안이면 Worker를 미룬다.
// 세계는 시험판 세계(public/trial/world-2026.json, 30개 구단)가 있으면 그것을, 없으면 1984-85 실제 세계를 쓴다.
// 게임 로직은 메인 스레드에서 돌되 0.2초마다 화면에 틈을 준다. 게임의 건너뛰기(useGame simulate, 0.04초마다 쉰다)보다
// 쉬는 틈이 적어 '계산에 드는 시간'에 가깝다. 끝에 세이브 크기와 직렬화 시간도 잰다.
import { useEffect, useRef, useState } from 'react';
import { createNbaCareer, playDay, resumeNbaCareer } from '@/game/nba/league';
import { seasonLabel } from '@/game/nba/calendar';
import type { NbaCareer, SeasonPhase } from '@/game/nba/types';

type Part = 'regular' | 'playoffs' | 'offseason';
interface Row { season: number; regular: number; playoffs: number; offseason: number; days: number }

const partOf = (phase: SeasonPhase): Part => (phase === 'preseason' || phase === 'regular' ? 'regular' : phase === 'playoffs' ? 'playoffs' : 'offseason');
const sec = (ms: number) => (ms / 1000).toFixed(1);
const yieldUi = () => new Promise<void>((r) => setTimeout(r, 0));

async function openWorld(): Promise<{ c: NbaCareer; label: string }> {
  try {
    const res = await fetch('trial/world-2026.json');
    if (res.ok) return { c: resumeNbaCareer((await res.json()) as NbaCareer), label: '시험판 세계 (30개 구단, 2026-27)' };
  } catch { /* 없으면 실제 세계로 */ }
  return { c: createNbaCareer({ seed: 1 }), label: '실제 세계 (23개 구단, 1984-85)' };
}

export default function Bench() {
  const [label, setLabel] = useState('세계를 여는 중…');
  const [rows, setRows] = useState<Row[]>([]);
  const [now, setNow] = useState('');
  const [save, setSave] = useState('');
  const [running, setRunning] = useState(false);
  const gen = useRef(0); // 재기 한 번마다 올린다. 값이 바뀌면 도는 중인 재기가 멈춘다 (멈추기, 화면 닫기, 개발 모드의 두 번 켜기)
  const seasons = Number(new URLSearchParams(window.location.search).get('bench') || 3);

  const run = async () => {
    const my = ++gen.current, stopped = () => gen.current !== my;
    setRunning(true); setRows([]); setSave('');
    const t0 = performance.now();
    const { c, label: l } = await openWorld();
    setLabel(`${l} · 여는 데 ${sec(performance.now() - t0)}초`);
    for (let i = 0; i < seasons && !stopped() && !c.finished; i++) {
      const row: Row = { season: c.season, regular: 0, playoffs: 0, offseason: 0, days: 0 };
      while (c.season === row.season && !c.finished && !stopped()) {
        const slice = performance.now();
        while (performance.now() - slice < 200 && c.season === row.season && !c.finished) {
          const before = partOf(c.phase), d0 = performance.now();
          playDay(c);
          // 우승이 정해지는 날에는 endSeason이 오프시즌(드래프트, FA, 은퇴, 다음 개막 준비)을 그 자리에서 다 돈다. 그날은 오프시즌으로 센다
          const part = before === 'playoffs' && (c.phase !== 'playoffs' || c.season !== row.season) ? 'offseason' : before;
          row[part] += performance.now() - d0;
          row.days++;
        }
        setNow(`${seasonLabel(row.season)} · ${c.phase} · ${row.days}일`);
        await yieldUi();
      }
      setRows((rs) => [...rs, row]);
    }
    if (stopped()) return;
    setNow('');
    const s0 = performance.now();
    const json = JSON.stringify(c);
    const s1 = performance.now();
    JSON.parse(json);
    const s2 = performance.now();
    setSave(`세이브 ${(json.length / 1024 / 1024).toFixed(2)} MB · 직렬화 ${Math.round(s1 - s0)}ms · 읽기 ${Math.round(s2 - s1)}ms`);
    setRunning(false);
  };

  useEffect(() => { void run(); return () => { gen.current++; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const total = (r: Row) => r.regular + r.playoffs + r.offseason;
  const avg = (f: (r: Row) => number) => (rows.length ? rows.reduce((s, r) => s + f(r), 0) / rows.length : 0);
  return (
    <div style={{ padding: 'max(16px, env(safe-area-inset-top)) 16px 16px', fontSize: 15, lineHeight: 1.6 }}>
      <h1 style={{ fontSize: 20, margin: '0 0 8px' }}>성능 재기</h1>
      <p style={{ margin: 0 }}>{label}</p>
      <p style={{ margin: '0 0 12px', opacity: 0.7, fontSize: 13 }}>{navigator.userAgent} · 코어 {navigator.hardwareConcurrency ?? '?'}</p>
      <table style={{ borderCollapse: 'collapse', width: '100%', fontVariantNumeric: 'tabular-nums' }}>
        <thead>
          <tr>{['시즌', '정규', '플레이오프', '오프시즌', '합계'].map((h) => <th key={h} style={{ textAlign: 'right', padding: '4px 6px' }}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.season}>
              <td style={{ textAlign: 'right', padding: '4px 6px' }}>{seasonLabel(r.season)}</td>
              <td style={{ textAlign: 'right', padding: '4px 6px' }}>{sec(r.regular)}초</td>
              <td style={{ textAlign: 'right', padding: '4px 6px' }}>{sec(r.playoffs)}초</td>
              <td style={{ textAlign: 'right', padding: '4px 6px' }}>{sec(r.offseason)}초</td>
              <td style={{ textAlign: 'right', padding: '4px 6px', fontWeight: 700 }}>{sec(total(r))}초</td>
            </tr>
          ))}
          {rows.length > 1 && (
            <tr style={{ borderTop: '1px solid currentColor' }}>
              <td style={{ textAlign: 'right', padding: '4px 6px' }}>평균</td>
              <td style={{ textAlign: 'right', padding: '4px 6px' }}>{sec(avg((r) => r.regular))}초</td>
              <td style={{ textAlign: 'right', padding: '4px 6px' }}>{sec(avg((r) => r.playoffs))}초</td>
              <td style={{ textAlign: 'right', padding: '4px 6px' }}>{sec(avg((r) => r.offseason))}초</td>
              <td style={{ textAlign: 'right', padding: '4px 6px', fontWeight: 700 }}>{sec(avg(total))}초</td>
            </tr>
          )}
        </tbody>
      </table>
      {now && <p>도는 중: {now}</p>}
      {save && <p>{save}</p>}
      <p style={{ display: 'flex', gap: 8, marginTop: 16 }}>
        {running
          ? <button className="btn ghost small" onClick={() => { gen.current++; setRunning(false); setNow(''); }}>멈추기</button>
          : <button className="btn primary small" onClick={() => void run()}>다시 재기</button>}
        <a className="btn ghost small" href="./">표지로</a>
      </p>
    </div>
  );
}
