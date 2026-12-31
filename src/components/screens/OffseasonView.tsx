// 오프시즌: 은퇴, 재계약, 계약이 끝나 떠난 선수, 자유계약 이적, 방출, 해외에서 온 선수, 확장 드래프트, 트레이드 (docs/NBA_PLAN.md 14절).
// 리그가 오프시즌마다 적는 기록(c.offseason, league.ts의 moved)을 보여 준다. 우리 구단의 재계약과 FA 제안은 계약 화면(ContractView)에서 감독이 정한다.
// 시즌 중에는 지난 오프시즌을 보여 주고, 이번 시즌이 끝나면 계약이 끝나거나 은퇴를 생각할 우리 선수를 미리 보인다.
import { useState, type ReactNode } from 'react';
import { FREE_AGENCY, teamName } from '@/game/nba/league';
import { ovrOf } from '@/game/nba/player';
import { payroll } from '@/game/nba/contracts';
import { retireChance } from '@/game/nba/aging';
import { seasonLabel } from '@/game/nba/calendar';
import { HONOR } from '@/game/nba/awards';
import type { Contract, Move, NbaCareer, NbaPlayer, OffseasonLog, TradeRecord } from '@/game/nba/types';
import type { Act, NameStyle } from '@/state/useGame';
import { Attr, Icon, PageTitle, Panel, PosBadge, Seg, usePhone } from '@/components/shared/ui';
import type { ViewProps } from '@/components/shared/ui';
import { Crest } from '@/components/shared/crest';
import { josa, money, nameOf, ro } from '@/components/shared/nba';

const VIEWS = { mine: '우리 구단', retire: '은퇴', market: '이적 시장' };

type RowKind = Move['kind'] | 'trade-in' | 'trade-out' | 'draft';
const KIND: Record<RowKind, string> = {
  retire: '은퇴', leave: '떠남', expansion: '확장 드래프트', 'trade-out': '트레이드', cut: '방출',
  resign: '재계약', draft: '지명', arrive: '합류', 'trade-in': '트레이드', sign: '영입',
};
// 우리 구단 표의 순서: 나간 선수, 남은 선수, 들어온 선수
const ORDER = Object.keys(KIND) as RowKind[];

// dir: 우리 구단에서 나갔다 / 들어왔다 (구분 알약의 색과 머리글의 수)
interface Row { key: string; kind: RowKind; dir?: 'out' | 'in'; id?: string; name: string; pos: number; age?: number; ovr?: number; text: ReactNode }

// 선수가 지금 있는 곳
function whereIs(c: NbaCareer, id: string): { team?: string; abroad?: boolean; fa?: boolean; retired?: boolean; p?: NbaPlayer } {
  for (const t of Object.values(c.teams)) {
    const p = t.players.find((x) => x.id === id);
    if (p) return { team: t.id, p };
    const s = t.stash.find((x) => x.id === id);
    if (s) return { team: t.id, abroad: true, p: s };
  }
  const f = c.freeAgents.find((x) => x.id === id);
  if (f) return { fa: true, p: f };
  return c.retired.some((r) => r.id === id) ? { retired: true } : {};
}
const nowText = (c: NbaCareer, id: string) => {
  const w = whereIs(c, id);
  return w.team ? `지금 ${teamName(c, w.team)}${w.abroad ? ' (해외)' : ''}` : w.fa ? '아직 자유계약' : w.retired ? '은퇴' : '';
};
const wa = (w: string) => josa(w, '과', '와');
const deal = (season: number, k?: Contract) => (k ? `${k.years}년 ${money(season, k.salary)}` : '');
export const pickName = (c: NbaCareer, k: string) => { const [year, round, from] = k.split('-'); return `${year} ${round}라운드 지명권 (${teamName(c, from)})`; };
const offseasonTrades = (c: NbaCareer, log: OffseasonLog) => (c.trades ?? []).filter((t) => t.window === 'offseason' && t.season === log.season);

// 이번 오프시즌에 우리 구단이 뽑은 선수 (로스터에 못 들어 방출됐거나 트레이드로 떠난 선수도)
function drafteesOf(c: NbaCareer, season: number) {
  const everyone = [...Object.values(c.teams).flatMap((t) => [...t.players, ...t.stash]), ...c.freeAgents];
  return everyone.filter((p) => p.draft?.year === season && p.draft.teamId === c.userTeamId).sort((a, b) => a.draft!.pick - b.draft!.pick);
}

function ourRows(c: NbaCareer, log: OffseasonLog): Row[] {
  const me = c.userTeamId!;
  const season = log.season;
  const rows: Row[] = [];
  const draftees = drafteesOf(c, season);
  const drafted = new Set(draftees.map((p) => p.id));
  const signed = new Map(log.moves.filter((m) => m.kind === 'sign').map((m) => [m.id, m]));
  const left = new Set(log.moves.filter((m) => m.kind === 'leave' && m.from === me).map((m) => m.id));
  // 이번 오프시즌에 들어왔다가 로스터 정리로 나간 선수는 들어온 줄에 한 번만 적는다
  const joined = new Set(log.moves.filter((m) => m.to === me && m.kind !== 'resign').map((m) => m.id));
  const gone = (id: string) => (whereIs(c, id).team === me ? '' : ` · ${whereIs(c, id).fa ? '로스터에 못 들어 방출' : nowText(c, id)}`);
  log.moves.forEach((m, i) => {
    if (m.from !== me && m.to !== me) return;
    if (m.kind === 'cut' && (drafted.has(m.id) || joined.has(m.id))) return; // 지명·합류·영입 줄에 적는다
    if (m.kind === 'sign' && (m.to !== me || left.has(m.id))) return; // 입단의 from은 마지막에 뛴 구단이라 우리 선수가 다른 구단에 간 것도 잡힌다: 그것과 우리와 다시 계약한 것은 떠남 줄에 적는다
    let text: ReactNode = '';
    if (m.kind === 'retire') {
      const r = c.retired.find((x) => x.id === m.id);
      text = r ? `${r.from}~${r.to} · ${r.gp}경기 평균 ${(r.pts / Math.max(1, r.gp)).toFixed(1)}점${r.titles ? ` · 우승 ${r.titles}번` : ''}` : '';
    } else if (m.kind === 'resign') {
      text = `${deal(season, m.contract)}${m.extended ? ' · 시즌 중 연장' : m.sheet ? ' · 오퍼시트를 맞춤' : m.restricted ? ' · 우선 협상' : ''}`;
    } else if (m.kind === 'leave') {
      const s = signed.get(m.id);
      const after = s ? (s.to === me ? `다시 우리 구단과 ${deal(season, s.contract)}` : `${wa(teamName(c, s.to!))} ${deal(season, s.contract)}`) : nowText(c, m.id);
      text = `${m.reason === 'team' ? '구단이 붙잡지 않았다' : m.reason === 'budget' ? '구단주가 허락하는 연봉 총액을 넘었다' : m.reason === 'pay' ? '부른 연봉을 받아들이지 않았다' : '다른 구단을 찾아 떠났다'}${after ? ` · ${after}` : ''}`;
    } else if (m.kind === 'expansion') {
      text = m.to === me ? `${teamName(c, m.from!)}에서${gone(m.id)}` : ro(teamName(c, m.to!));
    } else if (m.kind === 'arrive') {
      const p = whereIs(c, m.id).p;
      text = `해외에서 합류${p?.draft ? ` · ${p.draft.year} 드래프트 ${p.draft.pick}순위` : ''}${gone(m.id)}`;
    } else if (m.kind === 'sign') {
      text = `${deal(season, m.contract)}${m.from ? ` · 전 ${teamName(c, m.from)}` : m.exp === 0 ? ' · 미지명 신인' : ''}${gone(m.id)}`;
    } else if (m.kind === 'cut') {
      const now = nowText(c, m.id);
      text = `로스터 정리${now ? ` · ${now}` : ''}`;
    }
    const dir = m.kind === 'resign' ? undefined : m.from === me ? 'out' : whereIs(c, m.id).team === me ? 'in' : undefined; // 들어왔다 다시 나간 선수는 색을 칠하지 않는다
    rows.push({ key: `m${i}`, kind: m.kind, dir, id: m.id, name: m.name, pos: m.pos, age: m.age, ovr: m.ovr, text });
  });
  for (const p of draftees) {
    const w = whereIs(c, p.id);
    const status = w.team === me ? (w.abroad ? `해외에 남는다 (${p.arrives}년 합류)` : '로스터에') : w.fa ? '로스터에 못 들어 방출' : w.team ? ro(teamName(c, w.team)) : '';
    rows.push({ key: `d${p.id}`, kind: 'draft', dir: w.team === me ? 'in' : undefined, id: p.id, name: p.name, pos: p.pos, age: p.age, ovr: ovrOf(p), text: `${p.draft!.round}라운드 ${p.draft!.pick}순위 · ${status}` });
  }
  offseasonTrades(c, log).filter((t) => t.teams.includes(me)).forEach((t, n) => {
    const i = t.teams.indexOf(me);
    const other = teamName(c, t.teams[1 - i]);
    const add = (kind: 'trade-out' | 'trade-in', ids: string[], picks: string[], text: string) => {
      const dir = kind === 'trade-out' ? 'out' : 'in';
      for (const id of ids) {
        const p = whereIs(c, id).p;
        rows.push({ key: `t${n}${kind}${id}`, kind, dir, id, name: t.names[id] ?? p?.name ?? id, pos: p?.pos ?? 0, age: p?.age, ovr: p ? ovrOf(p) : undefined, text });
      }
      for (const k of picks) rows.push({ key: `t${n}${kind}${k}`, kind, dir, name: pickName(c, k), pos: 0, text });
    };
    add('trade-out', t.players[i], t.picks[i], ro(other));
    add('trade-in', t.players[1 - i], t.picks[1 - i], `${other}에서`);
  });
  return rows.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || (b.ovr ?? 0) - (a.ovr ?? 0));
}

// 이번 시즌이 끝나면: 계약이 끝나는 선수와 은퇴를 생각할 선수. 은퇴는 나이와 기량으로만 어림한다 (실제 은퇴 나이는 보지 않는다)
function previewRows(c: NbaCareer): Row[] {
  const team = c.teams[c.userTeamId!];
  const next = c.season + 1;
  const rows: Row[] = [];
  for (const p of team.players) {
    const parts: string[] = [];
    if (p.contract.years <= 1) {
      parts.push(p.contract.rookie ? '신인 계약이 끝난다 · 구단이 붙잡으면 남는다'
        : next <= FREE_AGENCY.restrictedUntil ? '계약이 끝난다 · 우선 협상권으로 붙잡을 수 있다' : '계약이 끝난다 · 자유계약 선수가 된다');
    }
    const chance = retireChance({ ...p, age: p.age + 1, real: undefined }, false);
    if (chance >= 0.3) parts.push('은퇴할 가능성이 높다');
    else if (chance >= 0.1) parts.push('은퇴를 생각할 나이다');
    if (parts.length) rows.push({ key: p.id, kind: 'resign', id: p.id, name: p.name, pos: p.pos, age: p.age, ovr: ovrOf(p), text: `${money(c.season, p.contract.salary)} · ${parts.join(' · ')}` });
  }
  return rows.sort((a, b) => (b.ovr ?? 0) - (a.ovr ?? 0));
}

function MoveTable({ rows, act, kindCol = true, nameOf: label }: { rows: Row[]; act: Act; kindCol?: boolean; nameOf: (r: Row) => string }) {
  const phone = usePhone();
  return (
    <div className="table-wrap"><table className="data moves">
      <thead><tr>{kindCol && <th className="l">구분</th>}{!phone && <th className="l">포지션</th>}<th className="l name">선수</th><th>나이</th><th>종합</th>{!phone && <th className="l">내용</th>}</tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className={r.id ? 'click' : ''} onClick={r.id ? () => act('openPlayer', r.id!) : undefined}>
            {kindCol && <td className="l"><span className={`pill ${r.dir === 'out' ? 'bad' : r.dir === 'in' ? 'good' : ''}`}>{KIND[r.kind]}</span></td>}
            {!phone && <td className="l">{r.pos ? <PosBadge pos={r.pos} /> : ''}</td>}
            <td className="l name">
              {r.id ? <button type="button" className="name-link">{label(r)}</button> : label(r)}
              {phone && r.text && <div className="sub muted">{r.text}</div>}
            </td>
            <td>{r.age ?? '-'}</td>
            <td>{r.ovr != null ? <Attr v={r.ovr} /> : '-'}</td>
            {!phone && <td className="l muted">{r.text}</td>}
          </tr>
        ))}
      </tbody>
    </table></div>
  );
}

// 트레이드 목록 (두 구단을 나란히). caption: 한 건마다 위에 붙이는 말 (트레이드 화면의 날짜)
export function TradeList({ c, trades, caption }: { c: NbaCareer; trades: TradeRecord[]; caption?: (t: TradeRecord) => string }) {
  const sent = (t: TradeRecord, i: number) => [...t.players[i].map((id) => t.names[id] ?? id), ...t.picks[i].map((k) => pickName(c, k))].join(', ') || '없음';
  return (
    <ul className="trade-list">
      {trades.map((t, n) => (
        <li key={n} className={t.teams.includes(c.userTeamId!) ? 'me' : ''}>
          {caption && <span className="trade-when hint">{caption(t)}</span>}
          {[0, 1].map((i) => (
            <div key={i}>
              <b className="row"><Crest id={t.teams[i]} season={c.season} size={18} />{teamName(c, t.teams[i])}</b>
              <span className="muted">보냄: {sent(t, i)}</span>
            </div>
          ))}
        </li>
      ))}
    </ul>
  );
}

export default function OffseasonView({ S, act }: ViewProps) {
  const c = S.career;
  const phone = usePhone();
  const [view, setView] = useState<keyof typeof VIEWS>('mine');
  const me = c.userTeamId!;
  const team = c.teams[me];
  const log = c.offseason;
  const drafting = c.phase === 'draft' || c.phase === 'market'; // 오프시즌이 진행 중이다 (드래프트, FA 시장)
  const label = (r: Row) => (r.id ? nameOf({ name: r.name, en: log?.moves.find((m) => m.id === r.id)?.en ?? whereIs(c, r.id).p?.en ?? '' }, S.nameStyle) : r.name);
  const count = (kind: Move['kind']) => (log?.moves ?? []).filter((m) => m.kind === kind).length;
  const sub = log
    ? `${log.season}년 여름 · ${seasonLabel(log.season)} 시즌을 앞두고${c.phase === 'draft' ? ' · 드래프트 중' : c.phase === 'market' ? ' · FA 시장' : ''} · 은퇴 ${count('retire')} · 재계약 ${count('resign')} · 자유계약 입단 ${count('sign')} · 방출 ${count('cut')}`
    : c.history.length ? `오프시즌의 기록은 다음 오프시즌(${c.season + 1}년 여름)부터 남습니다` : `첫 오프시즌은 ${c.season + 1}년 여름입니다`;
  const pay = payroll(team);
  return (
    <div className="page">
      <PageTitle title="오프시즌" sub={sub} />
      <Seg label="오프시즌 보기" options={VIEWS} value={view} onChange={(v) => setView(v as keyof typeof VIEWS)} />
      {c.phase === 'market' && (
        <div className="notice">
          드래프트가 끝나 FA 시장이 열렸습니다. 계약 화면에서 제안을 내고 시장을 열면 자유계약 이적과 트레이드, 로스터 정리가 이어집니다.
          <p className="msg-go"><button className="btn small primary" onClick={() => act('screen', 'contract')}>FA 시장으로 가기</button></p>
        </div>
      )}
      {c.phase === 'draft' && (
        <div className="notice">
          드래프트가 열려 있습니다. 은퇴와 재계약은 끝났고, 드래프트가 끝나면 자유계약 시장과 트레이드, 로스터 정리가 이어집니다.
          <p className="msg-go"><button className="btn small primary" onClick={() => act('screen', 'draft')}>드래프트로 가기</button></p>
        </div>
      )}
      {view === 'mine' && <MineView c={c} log={log} act={act} label={label} pay={pay} drafting={drafting} />}
      {view === 'retire' && <RetireView c={c} log={log} act={act} nameStyle={S.nameStyle} phone={phone} />}
      {view === 'market' && <MarketView c={c} log={log} act={act} label={label} phone={phone} />}
    </div>
  );
}

function MineView({ c, log, act, label, pay, drafting }: { c: NbaCareer; log?: OffseasonLog; act: Act; label: (r: Row) => string; pay: number; drafting: boolean }) {
  const team = c.teams[c.userTeamId!];
  const preview = drafting ? [] : previewRows(c);
  const rows = log ? ourRows(c, log) : [];
  // 나감: 은퇴·떠남·트레이드·방출 / 들어옴: 들어와서 지금도 로스터(해외 포함)에 있는 선수
  const out = rows.filter((r) => r.dir === 'out' && r.id).length;
  const inn = rows.filter((r) => r.dir === 'in' && r.id).length;
  return (
    <>
      {!drafting && (
        <Panel title={`${seasonLabel(c.season)} 시즌이 끝나면`} flush action={<span className="hint">재계약은 아직 구단 프런트가 정합니다</span>}>
          {preview.length ? <MoveTable rows={preview} act={act} kindCol={false} nameOf={label} />
            : <p className="muted pad">계약이 끝나거나 은퇴를 생각할 선수가 없습니다.</p>}
        </Panel>
      )}
      <Panel title={log ? `${log.season}년 여름의 우리 구단` : '지난 오프시즌'} flush
        action={<span className="hint">{log ? `나감 ${out} · 들어옴 ${inn} · ` : ''}연봉 총액 {money(c.season, pay)} (캡의 {Math.round(pay * 100)}%) · {team.players.length}명</span>}>
        {!log ? <p className="muted pad">{c.history.length ? '이 게임은 오프시즌을 기록하기 전에 시작했습니다. 다음 오프시즌부터 은퇴·재계약·이적이 여기에 남습니다.' : `이 세계의 첫 오프시즌은 ${seasonLabel(c.season)} 시즌의 파이널이 끝난 뒤입니다. 그때부터 은퇴·재계약·이적이 여기에 남습니다.`}</p>
          : rows.length ? <MoveTable rows={rows} act={act} nameOf={label} />
          : <p className="muted pad">이번 오프시즌에는 우리 구단의 선수 변화가 없었습니다.</p>}
      </Panel>
    </>
  );
}

function RetireView({ c, log, act, nameStyle, phone }: { c: NbaCareer; log?: OffseasonLog; act: Act; nameStyle: NameStyle; phone: boolean }) {
  if (!log) return <Panel title="은퇴"><p className="muted">아직 오프시즌이 없었습니다.</p></Panel>;
  const ids = new Set(log.moves.filter((m) => m.kind === 'retire').map((m) => m.id));
  const list = c.retired.filter((r) => ids.has(r.id)).sort((a, b) => b.peakOvr - a.peakOvr || b.pts - a.pts);
  const last = new Map(log.moves.filter((m) => m.kind === 'retire').map((m) => [m.id, m.from]));
  return (
    <Panel title={`${log.season}년 여름의 은퇴 (${list.length}명)`} flush action={<span className="hint">가장 높았던 종합 순 · 이름을 누르면 통산 기록</span>}>
      {list.length ? (
        <div className="table-wrap"><table className="data moves">
          <thead><tr><th className="l name">선수</th><th>나이</th>{!phone && <><th className="l">시즌</th><th className="l">마지막 구단</th><th>경기</th></>}<th>득점</th><th>최고 종합</th>{!phone && <><th>우승</th><th className="l">수상</th></>}</tr></thead>
          <tbody>
            {list.map((r) => {
              const from = last.get(r.id);
              const honors = r.honors.filter((h) => !h.endsWith(HONOR.title));
              return (
                <tr key={r.id} className={`click ${from === c.userTeamId ? 'me' : ''}`} onClick={() => act('openPlayer', r.id)}>
                  <td className="l name">
                    <button type="button" className="name-link">{nameOf(r, nameStyle)}</button>
                    {phone && <div className="sub muted">{from ? teamName(c, from) : '자유계약'} · {r.gp}경기</div>}
                  </td>
                  <td>{r.age}</td>
                  {!phone && <>
                    <td className="l">{r.from}~{r.to}</td>
                    <td className="l">{from ? teamName(c, from) : <span className="faint">자유계약</span>}</td>
                    <td>{r.gp}</td>
                  </>}
                  <td>{r.gp ? (r.pts / r.gp).toFixed(1) : '-'}</td>
                  <td><Attr v={r.peakOvr} /></td>
                  {!phone && <><td>{r.titles || '-'}</td><td className="l muted" title={honors.join(' · ')}>{honors.length ? `${honors.length}번` : '-'}</td></>}
                </tr>
              );
            })}
          </tbody>
        </table></div>
      ) : <p className="muted pad">이번 오프시즌에 은퇴한 선수가 없습니다.</p>}
    </Panel>
  );
}

function MarketView({ c, log, act, label, phone }: { c: NbaCareer; log?: OffseasonLog; act: Act; label: (r: Row) => string; phone: boolean }) {
  const [all, setAll] = useState(false);
  if (!log) return <Panel title="이적 시장"><p className="muted">아직 오프시즌이 없었습니다.</p></Panel>;
  const season = log.season;
  const row = (m: Move, i: number, text: ReactNode, kind: RowKind = m.kind): Row => ({ key: `${kind}${i}`, kind, id: m.id, name: m.name, pos: m.pos, age: m.age, ovr: m.ovr, text });
  const moved = log.moves.filter((m) => m.kind === 'sign' && !(m.exp === 0 && !m.from) && m.from !== m.to).sort((a, b) => b.ovr - a.ovr);
  const rookies = log.moves.filter((m) => m.kind === 'sign' && m.exp === 0 && !m.from).length;
  const limit = all ? moved.length : phone ? 15 : 30;
  const signs = moved.slice(0, limit).map((m, i) => row(m, i, <><span className="row" style={{ display: 'inline-flex' }}>{m.from ? teamName(c, m.from) : '자유계약'} → <Crest id={m.to!} season={c.season} size={16} />{teamName(c, m.to!)}</span> <span className="faint">{deal(season, m.contract)}</span></>));
  const stayed = log.moves.filter((m) => m.kind === 'resign').sort((a, b) => b.ovr - a.ovr).slice(0, phone ? 10 : 15)
    .map((m, i) => row(m, i, `${teamName(c, m.to!)} · ${deal(season, m.contract)}${m.restricted ? ' · 우선 협상' : ''}`));
  const trades = offseasonTrades(c, log);
  const expansion = log.moves.filter((m) => m.kind === 'expansion');
  const newClubs = [...new Set(expansion.map((m) => m.to!))];
  const waiting = log.moves.filter((m) => m.kind === 'leave' && whereIs(c, m.id).fa).length;
  return (
    <>
      <Panel title={`자유계약 이적 (${moved.length}명)`} flush action={<span className="hint">종합 순{rookies ? ` · 미지명 신인 입단 ${rookies}명은 뺐다` : ''}{waiting ? ` · 계약이 끝나고 아직 갈 곳을 못 찾은 선수 ${waiting}명` : ''}</span>}>
        {signs.length ? <MoveTable rows={signs} act={act} kindCol={false} nameOf={label} />
          : <p className="muted pad">{c.phase === 'draft' ? '자유계약 시장은 드래프트가 끝나면 열립니다.' : c.phase === 'market' ? '자유계약 시장이 감독의 제안을 기다리고 있습니다.' : '다른 구단으로 옮긴 자유계약 선수가 없습니다.'}</p>}
        {moved.length > limit && <p className="pad"><button className="btn small ghost" onClick={() => setAll(true)}>나머지 {moved.length - limit}명 더 보기</button></p>}
      </Panel>
      <Panel title="재계약 (종합 상위)" flush>
        {stayed.length ? <MoveTable rows={stayed} act={act} kindCol={false} nameOf={label} /> : <p className="muted pad">재계약한 선수가 없습니다.</p>}
      </Panel>
      <Panel title={`트레이드 (${trades.length}건)`}>
        {trades.length ? <TradeList c={c} trades={trades} /> : <p className="muted">{c.phase === 'draft' || c.phase === 'market' ? '트레이드는 드래프트와 자유계약 시장 뒤에 열립니다.' : '이번 오프시즌에는 트레이드가 없었습니다.'}</p>}
      </Panel>
      {newClubs.length > 0 && (
        <Panel title="확장 드래프트">
          <ul className="lines expansion-list">
            {newClubs.map((id) => (
              <li key={id} className={id === c.userTeamId ? 'me' : ''}>
                <span className="row"><Crest id={id} season={c.season} size={20} />{teamName(c, id)}</span>
                <span className="muted">{expansion.filter((m) => m.to === id).sort((a, b) => b.ovr - a.ovr).map((m) => `${m.name} (${teamName(c, m.from!)}, ${m.ovr})`).join(', ')}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <p className="hint"><Icon name="squad" /> 로스터 한도로 방출 {log.moves.filter((m) => m.kind === 'cut').length}명 · 해외에서 합류 {log.moves.filter((m) => m.kind === 'arrive').length}명</p>
    </>
  );
}
