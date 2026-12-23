// 트레이드 (docs/NBA_PLAN.md 10.2절·14절): 상대 구단을 골라 주고받을 선수와 지명권(한쪽이 한 번에 선수 4명·지명권 3장까지)을 묶어 제안한다.
// 상대는 AI끼리의 트레이드와 같은 눈으로 판단한다 (league.ts answerTrade): 받으면 확정하고, 받지 않으면 모자란 정도와 받을 만하게 고친 역제안을 낸다.
// 열리는 때는 새 시즌 개막 전부터 트레이드 마감 전까지. 규칙(연봉 맞추기·로스터 한도·스테피언 규칙 …)에 어긋나면 제안하기 전에 알린다.
// 만들고 있는 제안은 S.trade에 두어, 선수 정보를 보고 돌아와도 남는다.
import { useMemo, useState } from 'react';
import { answerTrade, startersOf, teamName, tradeDay, tradeDesk, tradeOpen, userManager } from '@/game/nba/league';
import { BALL_STATE_SHORT, BALL_TYPE_LABEL, ballInfo, ballType, lineupBall } from '@/game/nba/ball';
import type { Held, TradeAnswer, TradeOffer } from '@/game/nba/league';
import { picksOf, TRADE } from '@/game/nba/trade';
import { parsePick } from '@/game/nba/draft';
import { payroll } from '@/game/nba/contracts';
import { seasonRules } from '@/game/nba/rules';
import { dateLabel, seasonLabel, stopText } from '@/game/nba/calendar';
import { ovrOf } from '@/game/nba/player';
import { outLabel } from '@/game/nba/people';
import type { IncomingOffer, NbaCareer, NbaPlayer, NbaTeam, OfferStatus, TeamMode, TradeRecord } from '@/game/nba/types';
import type { NameStyle } from '@/state/useGame';
import { Attr, Icon, PageTitle, Panel, POS, PosBadge, Seg, Select, usePhone } from '@/components/shared/ui';
import type { Act, ViewProps } from '@/components/shared/ui';
import { Crest } from '@/components/shared/crest';
import { josa, money, nameOf } from '@/components/shared/nba';
import { TradeList } from './OffseasonView';

const VIEWS = { make: '제안 만들기', offers: '받은 제안', season: '이번 시즌 트레이드' };
type Part = 'give' | 'get' | 'deal'; // 휴대폰에서는 제안 만들기를 셋으로 나눠 한 번에 하나만 보인다 (세로로 4화면이 넘는다)
const MODE_NAME: Record<TeamMode, string> = { contend: '우승 도전', middle: '중간', rebuild: '재건' };
// 운영 상태에 따라 무엇을 크게 보는지 (trade.ts의 가치: 우승권은 올해, 재건은 2~4년 뒤를 크게 본다)
const MODE_WANTS: Record<TeamMode, string> = {
  contend: '우승을 노리는 구단입니다. 올해 바로 뛸 선수를 크게 보고, 먼 해의 지명권과 어린 유망주는 작게 봅니다.',
  middle: '올해와 앞날을 함께 봅니다.',
  rebuild: '재건하는 구단입니다. 젊은 선수와 지명권을 크게 보고, 나이 든 선수는 작게 봅니다.',
};
type Field = 'give' | 'get' | 'givePicks' | 'getPicks';
const empty = (partner: string, give: Pick<TradeOffer, 'give' | 'givePicks'> = { give: [], givePicks: [] }): TradeOffer => ({ partner, give: [...give.give], get: [], givePicks: [...give.givePicks], getPicks: [] });

const heldText = (c: NbaCareer, h: Held) => (h.why === 'star' ? '구단이 이번 시즌 내놓지 않는 선수'
  : `${h.why === 'signed' ? '자유계약으로 들어온' : '트레이드로 받은'} 선수 (${h.until >= tradeDay(c, 'deadline') ? '이번 시즌에는 다시 보낼 수 없다' : `${dateLabel(c.season, h.until)}부터 보낼 수 있다`})`);
const HELD_PILL = { star: '내놓지 않음', signed: '새 계약', traded: '갓 옴' } as const;
const pickLabel = (c: NbaCareer, k: string, owner: string) => {
  const { year, round, from } = parsePick(k);
  return `${year} ${round}라운드${from !== owner ? ` (${teamName(c, from)})` : ''}`;
};

// 어긋난 규칙을 사람의 말로
function ruleText(c: NbaCareer, a: TradeAnswer, mode: TeamMode, held: Map<string, Held>, nameStyle: NameStyle): string {
  const rule = a.rule!;
  const who = rule.side === 0 ? '우리' : teamName(c, a.deal.teams[1].id);
  const r = seasonRules(c.season);
  switch (rule.why) {
    case '한 번에 보내는 수': return `한쪽이 한 번에 보내는 것은 선수 ${TRADE.maxPlayers}명, 지명권 ${TRADE.maxPicks}장까지입니다.`;
    case '빈손': return rule.side === 0 ? '우리가 보낼 선수나 지명권을 고르세요.' : `${who}에게서 받을 선수나 지명권을 고르세요.`;
    case '없는 선수': return '이제 그 구단에 없는 선수가 들어 있습니다.';
    case '이번 창에 받았거나 새로 계약한 선수': {
      const ps = a.deal.players[rule.side].filter((p) => held.has(p.id));
      return `지금 보낼 수 없는 선수가 들어 있습니다: ${ps.map((p) => `${nameOf(p, nameStyle)} (${heldText(c, held.get(p.id)!)})`).join(', ')}`;
    }
    case '지명권': return '주고받을 수 없는 지명권이 들어 있습니다.';
    case '로스터 한도': return `${who}의 로스터가 ${r.rosterMax}명을 ${TRADE.waive}명 넘게 넘칩니다. 받는 선수를 줄이거나 보내는 선수를 늘리세요.`;
    case '로스터가 너무 적다': return `${who}의 로스터가 ${r.rosterMin - 2}명보다 적어집니다.`;
    case '연봉 맞추기': return `${josa(who, '은', '는')} 트레이드 뒤 연봉 총액이 캡(${money(c.season, 1)})을 넘어, 보내는 연봉의 125%에 ${money(c.season, 0.01)}을 더한 만큼까지만 받을 수 있습니다.`;
    case '사치세 선': return `${josa(who, '은', '는')} 연봉 총액이 ${money(c.season, TRADE.tax[mode])}을 넘게 되는 트레이드는 하지 않습니다.`;
    case '최저 연봉 총액': return `${who}의 연봉 총액이 최저(${money(c.season, TRADE.floor)}) 아래가 됩니다.`;
    case '스테피언 규칙': return `${josa(who, '은', '는')} 1라운드 지명권이 두 해 잇달아 없게 됩니다 (스테피언 규칙).`;
    default: return rule.why;
  }
}

const band = (lean: number) => (lean >= 0.85 ? '조금 모자랍니다' : lean >= 0.6 ? '모자랍니다' : '크게 모자랍니다');
// 상대가 볼 점유의 넘침을 따진 만큼이 눈에 띄면 (받는 데 필요한 값의 10% 넘게) 그 까닭을 한 줄 더한다 (trade.ts TRADE.ball)
const CROWD_NOTE = 0.1;

export default function TradeView({ S, act }: ViewProps) {
  const c = S.career;
  const phone = usePhone();
  const me = c.userTeamId!;
  const team = c.teams[me];
  const waiting = (c.offers ?? []).filter((o) => o.status === 'open').length;
  // AI 구단의 제안이 기다리고 있고 만들던 제안이 비었으면 받은 제안부터 보인다
  const [view, setView] = useState<keyof typeof VIEWS>(() => (waiting && !(S.trade && (S.trade.give.length || S.trade.get.length || S.trade.givePicks.length || S.trade.getPicks.length)) ? 'offers' : 'make'));
  const [part, setPart] = useState<Part>('give');
  const [asked, setAsked] = useState<string | null>(null); // 제안한 것 (이 제안의 답을 보인다. 제안을 고치면 사라진다)
  const others = Object.keys(c.teams).filter((id) => id !== me).sort((a, b) => teamName(c, a).localeCompare(teamName(c, b), 'ko'));
  const raw = S.trade && S.trade.partner !== me && c.teams[S.trade.partner] ? S.trade : empty(others[0]);
  const them = c.teams[raw.partner];
  const myPicks = picksOf(c, me), theirPicks = picksOf(c, them.id);
  // 하루가 지나 다른 곳으로 간 선수·지명권은 뺀다
  const offer: TradeOffer = {
    partner: them.id,
    give: raw.give.filter((id) => team.players.some((p) => p.id === id)), get: raw.get.filter((id) => them.players.some((p) => p.id === id)),
    givePicks: raw.givePicks.filter((k) => myPicks.includes(k)), getPicks: raw.getPicks.filter((k) => theirPicks.includes(k)),
  };
  const key = JSON.stringify(offer);
  const open = tradeOpen(c);
  const stamp = `${c.season}:${c.dayIndex}:${c.phase}:${c.trades?.length ?? 0}`; // 리그는 커리어를 제자리에서 고치므로 바뀐 때를 이것으로 안다
  const desk = useMemo(() => (open ? tradeDesk(c, { managers: { [me]: userManager } }) : null), [stamp, open]); // eslint-disable-line react-hooks/exhaustive-deps
  const answer = useMemo(() => (desk ? answerTrade(c, desk, offer) : null), [desk, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (o: TradeOffer) => act('tradeEdit', o);
  const toggle = (field: Field, id: string) => set({ ...offer, [field]: offer[field].includes(id) ? offer[field].filter((x) => x !== id) : [...offer[field], id] });
  const deadline = tradeDay(c, 'deadline');
  const lastDay = deadline - 1; // 마감 날 (그날 밤 AI의 마감 창이 열린다)
  const sub = open
    ? `${seasonLabel(c.season)} · ${c.dayIndex === 0 ? '개막 전 · ' : ''}트레이드 마감 ${dateLabel(c.season, lastDay)}${c.dayIndex === lastDay ? ' (오늘이 마지막 날)' : `까지 ${lastDay - c.dayIndex + 1}일`}`
    : `${seasonLabel(c.season)} · 트레이드가 닫혀 있습니다`;
  const closed = c.finished ? stopText(c)
    : c.phase === 'regular' ? `트레이드 마감(${dateLabel(c.season, lastDay)})이 지났습니다. 다음 트레이드는 ${c.season + 1}년 여름, 드래프트와 자유계약 시장이 끝난 뒤 새 시즌 개막 전에 열립니다.`
    : `다음 트레이드는 ${c.season + 1}년 여름, 드래프트와 자유계약 시장이 끝난 뒤 새 시즌 개막 전에 열립니다.`;
  const done = (c.trades ?? []).filter((t) => t.season === c.season && t.day === c.dayIndex && t.teams.includes(me)).at(-1); // 오늘 우리가 한 트레이드
  return (
    <div className="page">
      <PageTitle title="트레이드" sub={sub} />
      <Seg label="트레이드 보기" options={{ ...VIEWS, offers: waiting ? `받은 제안 ${waiting}` : VIEWS.offers }} value={view} onChange={(v) => setView(v as keyof typeof VIEWS)} />
      {view === 'season' && <SeasonTrades c={c} />}
      {view === 'offers' && <OfferList c={c} act={act} nameStyle={S.nameStyle} onLoad={() => { setView('make'); setPart('deal'); setAsked(null); }} />}
      {view === 'make' && !open && <div className="notice"><Icon name="swap" /><span>{closed}</span></div>}
      {view === 'make' && open && desk && (
        <>
          {done && (
            <Panel title="트레이드를 마쳤습니다" className="trade-done">
              <TradeList c={c} trades={[done]} />
              <p className="hint" style={{ marginTop: 8 }}>받은 소식과 선수단에 반영했습니다. 로스터가 넘친 구단은 가치가 낮은 선수부터 내보내고, 모자라면 자유계약 선수로 채웁니다.</p>
            </Panel>
          )}
          {phone && (
            <div className="trade-parts">
              <Seg label="제안 만들기의 부분" value={part} onChange={(v) => setPart(v as Part)}
                options={{ give: `보낼 것 ${offer.give.length + offer.givePicks.length}`, get: `받을 것 ${offer.get.length + offer.getPicks.length}`, deal: '이 제안' }} />
            </div>
          )}
          <div className="trade-grid">
            {(!phone || part === 'give') && <Panel title="우리가 보낸다" flush action={<span className="hint">연봉 총액 {money(c.season, payroll(team))} (캡의 {Math.round(payroll(team) * 100)}%) · {team.players.length}명</span>}>
              <AssetTable c={c} team={team} picks={myPicks} offer={offer} side={0} held={desk.held} act={act} toggle={toggle} nameStyle={S.nameStyle} phone={phone} />
            </Panel>}
            {(!phone || part === 'get') && <Panel title="상대가 보낸다" flush action={
              <Select options={Object.fromEntries(others.map((id) => [id, `${teamName(c, id)} · ${MODE_NAME[desk.modes[id]]}`]))} value={them.id}
                onChange={(id) => { set(empty(id, offer)); setAsked(null); }} />
            }>
              <PartnerHead c={c} team={them} mode={desk.modes[them.id]} act={act} />
              <AssetTable c={c} team={them} picks={theirPicks} offer={offer} side={1} held={desk.held} act={act} toggle={toggle} nameStyle={S.nameStyle} phone={phone} />
            </Panel>}
          </div>
          {answer && (!phone || part === 'deal') && (
            <DealPanel c={c} offer={offer} answer={answer} mode={desk.modes[them.id]} held={desk.held} asked={asked === key} nameStyle={S.nameStyle}
              propose={() => setAsked(key)} clear={() => { set(empty(them.id)); setAsked(null); }}
              confirm={() => { act('trade', offer); setAsked(null); }}
              apply={(o) => { set(o); setAsked(JSON.stringify(o)); }} />
          )}
        </>
      )}
    </div>
  );
}

function PartnerHead({ c, team, mode, act }: { c: NbaCareer; team: NbaTeam; mode: TeamMode; act: Act }) {
  const r = c.standings[team.id];
  return (
    <div className="trade-partner">
      <button type="button" className="row name-link" onClick={() => act('openTeam', team.id)}><Crest id={team.id} season={c.season} size={22} /><b>{teamName(c, team.id)}</b></button>
      <span className="muted">{r && r.w + r.l ? `${r.w}승 ${r.l}패 · ` : ''}{MODE_NAME[mode]} · 연봉 총액 {money(c.season, payroll(team))} · {team.players.length}명</span>
      <p className="hint">{MODE_WANTS[mode]}</p>
    </div>
  );
}

// 한쪽의 선수와 지명권. 고른 것은 줄을 칠하고, 보낼 수 없는 선수와 한도를 넘는 것은 고를 수 없다
function AssetTable({ c, team, picks, offer, side, held, act, toggle, nameStyle, phone }: {
  c: NbaCareer; team: NbaTeam; picks: string[]; offer: TradeOffer; side: 0 | 1; held: Map<string, Held>;
  act: Act; toggle: (f: Field, id: string) => void; nameStyle: NameStyle; phone: boolean;
}) {
  const pf: Field = side === 0 ? 'give' : 'get', kf: Field = side === 0 ? 'givePicks' : 'getPicks';
  const chosen = offer[pf], chosenPicks = offer[kf];
  const fullP = chosen.length >= TRADE.maxPlayers, fullK = chosenPicks.length >= TRADE.maxPicks;
  const rows = [...team.players].sort((a, b) => ovrOf(b) - ovrOf(a));
  return (
    <>
      <div className="table-wrap"><table className="data trade">
        <thead><tr><th className="check" aria-label="고르기" />{!phone && <th className="l">포지션</th>}<th className="l name">선수</th>{!phone && <th>나이</th>}{!phone && <th className="l" title="공을 쓰는 방식 (선수 정보의 공 쓰임)">유형</th>}<th>종합</th>{!phone && <th>연봉</th>}</tr></thead>
        <tbody>
          {rows.map((p) => {
            const on = chosen.includes(p.id);
            const h = held.get(p.id);
            const off = !on && (!!h || fullP);
            return (
              <tr key={p.id} className={`${on ? 'on' : ''} ${h ? 'off' : ''}`} onClick={() => { if (!off) toggle(pf, p.id); }} title={h ? heldText(c, h) : undefined}>
                <td className="check"><input type="checkbox" checked={on} disabled={off} aria-label={`${nameOf(p, nameStyle)} 고르기`} onChange={() => toggle(pf, p.id)} onClick={(e) => e.stopPropagation()} /></td>
                {!phone && <td className="l"><PosBadge pos={p.pos} /></td>}
                <td className="l name">
                  <button type="button" className="name-link" onClick={(e) => { e.stopPropagation(); act('openPlayer', p.id); }}>{nameOf(p, nameStyle)}</button>
                  {p.injuredDays > 0 && <span className="pill bad" style={{ marginLeft: 6 }}>{outLabel(p)}</span>}
                  {h && <span className="pill" style={{ marginLeft: 6 }}>{HELD_PILL[h.why]}</span>}
                  {phone && <div className="sub muted">{POS[p.pos]} · {p.age}세 · {BALL_TYPE_LABEL[ballType(p)]} · {contractText(c, p)}</div>}
                </td>
                {!phone && <td>{p.age}</td>}
                {!phone && <td className="l muted" title={ballInfo(p)}>{BALL_TYPE_LABEL[ballType(p)]}</td>}
                <td><Attr v={ovrOf(p)} /></td>
                {!phone && <td className="muted">{contractText(c, p)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table></div>
      <div className="trade-picks">
        <span className="hint">지명권</span>
        {picks.length ? picks.map((k) => {
          const on = chosenPicks.includes(k);
          return <button key={k} type="button" className={`btn small ${on ? 'primary' : 'ghost'}`} aria-pressed={on} disabled={!on && fullK} onClick={() => toggle(kf, k)}>{pickLabel(c, k, team.id)}</button>;
        }) : <span className="muted">주고받을 수 있는 지명권이 없습니다</span>}
      </div>
    </>
  );
}

const contractText = (c: NbaCareer, p: NbaPlayer) => `${money(c.season, p.contract.salary)} · ${p.contract.years}년${p.contract.ext ? ` + 연장 ${p.contract.ext.years}년` : ''}`;

// 이 제안: 주고받는 것, 연봉과 로스터의 변화, 규칙, 그리고 제안한 뒤의 답
function DealPanel({ c, offer, answer, mode, held, asked, nameStyle, propose, clear, confirm, apply }: {
  c: NbaCareer; offer: TradeOffer; answer: TradeAnswer; mode: TeamMode; held: Map<string, Held>; asked: boolean; nameStyle: NameStyle;
  propose: () => void; clear: () => void; confirm: () => void; apply: (o: TradeOffer) => void;
}) {
  const [me, them] = answer.deal.teams;
  const themName = teamName(c, them.id);
  const sal = (ps: NbaPlayer[]) => ps.reduce((s, p) => s + p.contract.salary, 0);
  const out = sal(answer.deal.players[0]), inc = sal(answer.deal.players[1]);
  const after = payroll(me) - out + inc;
  const size = (i: 0 | 1) => answer.deal.teams[i].players.length - answer.deal.players[i].length + answer.deal.players[1 - i].length - answer.waived[i].length;
  const items = (i: 0 | 1) => [
    ...answer.deal.players[i].map((p) => `${nameOf(p, nameStyle)} (${p.age}세 · 종합 ${ovrOf(p)})`),
    ...answer.deal.picks[i].map((k) => `${pickLabel(c, k, answer.deal.teams[i].id)} 지명권`),
  ];
  const nothing = !items(0).length && !items(1).length;
  // 트레이드 뒤 우리 주전 다섯과 그 공 쓰임 (전술·훈련의 '선발'과 같은 방식으로 고른다)
  const gone = new Set([...answer.deal.players[0], ...answer.waived[0]].map((p) => p.id));
  const now = startersOf(c, me);
  const next = startersOf(c, { ...me, players: [...me.players.filter((p) => !gone.has(p.id)), ...answer.deal.players[1].filter((p) => !answer.waived[0].includes(p))] });
  const ballNow = now.length === 5 ? lineupBall(now) : null, ballNext = next.length === 5 ? lineupBall(next) : null;
  const newStarters = next.filter((p) => !now.some((x) => x.id === p.id));
  return (
    <Panel title="이 제안" action={<span className="hint">{josa(themName, '은', '는')} AI 구단끼리와 같은 눈으로 판단합니다</span>}>
      {nothing ? <p className="muted">보낼 것과 받을 것을 고르세요. 선수 이름을 누르면 선수 정보를 봅니다.</p> : (
        <>
          <div className="deal-sides">
            {([0, 1] as const).map((i) => (
              <div key={i}>
                <h3>{i === 0 ? '우리가 보낸다' : `${josa(themName, '이', '가')} 보낸다`}</h3>
                {items(i).length ? <ul>{items(i).map((x) => <li key={x}>{x}</li>)}</ul> : <p className="faint">없음</p>}
              </div>
            ))}
          </div>
          <dl className="deal-facts">
            <dt>연봉</dt><dd>보냄 {money(c.season, out)} · 받음 {money(c.season, inc)}</dd>
            <dt>우리 연봉 총액</dt><dd>{money(c.season, payroll(me))} → <b>{money(c.season, after)}</b> (캡의 {Math.round(after * 100)}%)</dd>
            <dt>로스터</dt><dd>우리 {me.players.length}명 → {size(0)}명 · {themName} {them.players.length}명 → {size(1)}명</dd>
            {ballNow && ballNext && newStarters.length > 0 && <><dt>우리 주전</dt><dd>{newStarters.map((p) => nameOf(p, nameStyle)).join(', ')} 들어옴 · 공 쓰임 {BALL_STATE_SHORT[ballNow.state]} → <b className={ballNext.state === 'ok' ? 'good' : ballNext.state === 'crowded' ? 'bad' : ''}>{BALL_STATE_SHORT[ballNext.state]}</b></dd></>}
          </dl>
          {([0, 1] as const).filter((i) => answer.waived[i].length).map((i) => (
            <p key={i} className="hint">로스터가 넘쳐 {i === 0 ? '우리 구단은' : josa(themName, '은', '는')} {josa(answer.waived[i].map((p) => nameOf(p, nameStyle)).join(', '), '을', '를')} 내보냅니다.</p>
          ))}
        </>
      )}
      {answer.rule && !nothing && <p className="trade-rule"><Icon name="alert" />{ruleText(c, answer, mode, held, nameStyle)}</p>}
      {!nothing && !items(0).length && <p className="hint" style={{ marginTop: 8 }}>보낼 것을 비워 두고 제안하면 {josa(themName, '이', '가')} 무엇을 원하는지 역제안으로 알려 줍니다.</p>}
      <div className="row" style={{ marginTop: 10, gap: 8 }}>
        <button className="btn primary" disabled={nothing || asked} onClick={propose}>제안하기</button>
        <button className="btn ghost" disabled={nothing} onClick={clear}>비우기</button>
      </div>
      {asked && <AnswerBox c={c} offer={offer} answer={answer} nameStyle={nameStyle} confirm={confirm} apply={apply} />}
    </Panel>
  );
}

function AnswerBox({ c, offer, answer, nameStyle, confirm, apply }: { c: NbaCareer; offer: TradeOffer; answer: TradeAnswer; nameStyle: NameStyle; confirm: () => void; apply: (o: TradeOffer) => void }) {
  const [me, them] = answer.deal.teams;
  const themName = teamName(c, them.id);
  if (answer.accept && !answer.rule) {
    return (
      <div className="trade-answer ok">
        <p><b>{themName}의 답:</b> {answer.standing ? '저희가 낸 제안 그대로입니다. 받아들이시면 바로 진행합니다.' : answer.lean >= 1.5 ? '기꺼이 받겠습니다.' : '받겠습니다.'}{answer.crowd <= -CROWD_NOTE && ' 공을 쥐려는 선수가 겹치던 참이라 반갑습니다.'}</p>
        <div className="row" style={{ gap: 8 }}><button className="btn primary" onClick={confirm}>트레이드 확정</button></div>
      </div>
    );
  }
  const k = answer.counter;
  const who = (t: NbaTeam, id: string) => t.players.find((p) => p.id === id);
  const label = (p: NbaPlayer | undefined) => (p ? `${nameOf(p, nameStyle)} (${p.age}세 · 종합 ${ovrOf(p)})` : '');
  const more = k ? [...k.give.filter((id) => !offer.give.includes(id)).map((id) => label(who(me, id))), ...k.givePicks.filter((x) => !offer.givePicks.includes(x)).map((x) => `${pickLabel(c, x, me.id)} 지명권`)] : [];
  const less = k ? [...offer.get.filter((id) => !k.get.includes(id)).map((id) => label(who(them, id))), ...offer.getPicks.filter((x) => !k.getPicks.includes(x)).map((x) => `${pickLabel(c, x, them.id)} 지명권`)] : [];
  return (
    <div className="trade-answer no">
      <p><b>{themName}의 답:</b> {answer.accept ? '조건은 좋지만 규칙에 어긋나 이대로는 할 수 없습니다.' : `이대로는 받지 않겠습니다. 받는 것이 ${band(answer.lean)}.`}{!answer.accept && answer.crowd >= CROWD_NOTE && ' 받으면 저희 쪽에 공을 쥐려는 선수가 너무 많아집니다.'}</p>
      {!answer.accept && <div className="lean-bar" title="상대가 받으려면 이 막대가 끝까지 차야 한다"><i style={{ width: `${Math.round(Math.min(1, answer.lean) * 100)}%` }} /></div>}
      {k ? (
        <>
          <p style={{ marginTop: 10 }}>이렇게 바꾸면 받겠습니다:</p>
          <ul className="counter-list">
            {more.map((x) => <li key={`+${x}`}><span className="pill">더 보냄</span>{x}</li>)}
            {less.map((x) => <li key={`-${x}`}><span className="pill">빼기</span>{x}</li>)}
          </ul>
          <button className="btn small" onClick={() => apply(k)}>역제안대로 고치기</button>
        </>
      ) : <p className="muted" style={{ marginTop: 8 }}>받을 만하게 고칠 길을 찾지 못했습니다. 상대가 크게 보는 선수나 지명권을 더해 보세요.</p>}
    </div>
  );
}

// ---------- AI 구단이 먼저 낸 제안 ----------

const OFFER_STATUS: Record<OfferStatus, string> = {
  open: '답을 기다립니다.', accepted: '받아들였습니다.', declined: '거절했습니다.', expired: '답할 기한이 지났습니다.',
  withdrawn: '상대가 거둬들였습니다. 그사이 부상이나 이적으로 사정이 바뀌었습니다.', void: '그사이 선수가 떠났거나 규칙에 걸려 성립하지 않습니다.',
};
// 제안에 답하는 줄: 받아들이기(한 번 더 묻는다), 고쳐서 제안하기(트레이드 화면에 옮긴다), 거절하기. 끝난 제안은 어떻게 끝났는지
export function OfferActions({ c, o, act, onLoad }: { c: NbaCareer; o: IncomingOffer | undefined; act: Act; onLoad?: () => void }) {
  const [sure, setSure] = useState(false);
  if (!o) return <p className="muted">지난 시즌의 제안입니다.</p>;
  if (o.status !== 'open' || !tradeOpen(c) || c.dayIndex > o.until) return <p className={o.status === 'accepted' ? 'good' : 'muted'}>{OFFER_STATUS[o.status === 'open' ? 'expired' : o.status]}</p>;
  return (
    <div className="offer-acts">
      {sure ? (
        <>
          <span>이대로 트레이드를 확정할까요?</span>
          <button className="btn small primary" onClick={() => { setSure(false); act('acceptOffer', o.id); }}>확정</button>
          <button className="btn small ghost" onClick={() => setSure(false)}>취소</button>
        </>
      ) : (
        <>
          <button className="btn small primary" onClick={() => setSure(true)}>받아들이기</button>
          <button className="btn small" onClick={() => { act('loadOffer', o.id); onLoad?.(); }}><Icon name="swap" />고쳐서 제안하기</button>
          <button className="btn small ghost" onClick={() => act('declineOffer', o.id)}>거절하기</button>
          <span className="hint">{o.until === c.dayIndex ? '오늘까지' : `${dateLabel(c.season, o.until)}까지`}</span>
        </>
      )}
    </div>
  );
}

// 리그의 어디에 있든 선수를 찾는다 (제안 뒤에 다른 곳으로 간 선수도 이름을 보인다)
const anyPlayer = (c: NbaCareer, id: string) => Object.values(c.teams).flatMap((t) => t.players).find((p) => p.id === id) ?? c.freeAgents.find((p) => p.id === id);

function OfferList({ c, act, nameStyle, onLoad }: { c: NbaCareer; act: Act; nameStyle: NameStyle; onLoad: () => void }) {
  const list = (c.offers ?? []).slice().sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open') || b.id - a.id);
  if (!list.length) return <div className="notice"><Icon name="swap" /><span>이번 시즌에는 아직 받은 제안이 없습니다. 트레이드가 열려 있는 동안(개막 전부터 마감 날까지) AI 구단이 가끔 먼저 제안하고, 마감이 다가오면 잦아집니다.</span></div>;
  const side = (ids: string[], picks: string[], from: string) => (
    <ul className="lines">
      {ids.map((id) => { const p = anyPlayer(c, id); return (
        <li key={id}>
          <span>{p ? <><PosBadge pos={p.pos} /> <button className="name-link" onClick={() => act('openPlayer', p.id)}>{nameOf(p, nameStyle)}</button> <span className="muted">{p.age}세 · {contractText(c, p)}</span></> : <span className="muted">떠난 선수</span>}</span>
          {p && <Attr v={ovrOf(p)} />}
        </li>
      ); })}
      {picks.map((k) => <li key={k}><span>{pickLabel(c, k, from)} 지명권</span></li>)}
      {!ids.length && !picks.length && <li><span className="muted">없음</span></li>}
    </ul>
  );
  return (
    <>
      {list.map((o) => (
        <Panel key={o.id} title={`${teamName(c, o.partner)}의 제안`} className={`offer-card ${o.status === 'open' ? 'open' : ''}`}
          action={<span className="hint">{dateLabel(c.season, o.day)} · {MODE_NAME[o.mode]}</span>}>
          <div className="offer-sides">
            <div><h3>받는 것</h3>{side(o.get, o.getPicks, o.partner)}</div>
            <div><h3>보내는 것</h3>{side(o.give, o.givePicks, c.userTeamId!)}</div>
          </div>
          <OfferActions c={c} o={o} act={act} onLoad={onLoad} />
        </Panel>
      ))}
    </>
  );
}

// 이번 시즌의 트레이드 (오프시즌 창과 시즌 중), 최근 것부터
function SeasonTrades({ c }: { c: NbaCareer }) {
  const list = (c.trades ?? []).filter((t) => t.season === c.season).slice().reverse();
  // AI의 마감 창은 마감 날 경기가 끝난 밤에 열려 기록의 날은 그다음 날이다. 감독에게 보인 마감 날(제목 줄)과 같게 하루 앞으로 적는다
  const caption = (t: TradeRecord) => (t.day == null ? (t.window === 'offseason' ? '오프시즌' : t.window === 'deadline' ? '트레이드 마감' : '시즌 중')
    : t.window === 'offseason' ? '개막 전' : t.window === 'deadline' ? `${dateLabel(c.season, t.day - 1)} · 트레이드 마감` : dateLabel(c.season, t.day));
  return (
    <Panel title={`${seasonLabel(c.season)} 시즌의 트레이드 (${list.length}건)`}>
      {list.length ? <TradeList c={c} trades={list} caption={caption} /> : <p className="muted">이번 시즌에는 아직 트레이드가 없습니다.</p>}
    </Panel>
  );
}
