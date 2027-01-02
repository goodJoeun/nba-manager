// 계약·FA (docs/NBA_PLAN.md 10.2절): 우리 구단의 연봉표, 시즌이 끝나면 계약이 끝나는 선수의 재계약과 연장, 오프시즌의 FA 시장과 시즌 중의 영입·방출.
// 재계약은 시즌 중에 정해 둔다 (league.ts setResign). 파이널이 끝나면 곧바로 오프시즌이 열려 정한 대로 하고, 정하지 않은 선수는 프런트가 정한다.
// 붙잡을 때 부르는 연봉(요구의 80~120%)과 시즌 중에 먼저 꺼내는 연장(league.ts talkExtension)은 contracts.ts NEGO의 확률로 받아들인다.
// FA 시장은 드래프트가 끝나면 열려 감독의 제안을 기다린다 (league.ts marketOffer·closeMarket). 선수는 AI 구단들의 제안과 함께 견주어 고른다.
// 정규 시즌에는 남은 자유계약 선수를 1년 계약으로 데려오고, 선수를 방출한다 (league.ts signInSeason·releasePlayer. 방출한 선수의 남은 연봉은 연봉 총액에 남는다)
import { retention } from '@/game/nba/contracts';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  budgetOf, deadOf, expiring, extensionOdds, extensionOffer, inSeasonAsk, MARKET, marketOdds, marketProblem, marketReady, marketRoom, releaseProblem, resignOdds, resignOpen,
  signOpen, signProblem, talkedTo, talkProblem, teamName,
} from '@/game/nba/league';
import type { MarketProblem, SignProblem, TalkProblem } from '@/game/nba/league';
import { appeal, askNextOf, askOf, canExtend, extensionAsk, extensionMaxYears, marketValue, maxYears, NEGO, PAY, payroll } from '@/game/nba/contracts';
import { capOf, seasonRules } from '@/game/nba/rules';
import { seasonLabel, stopText } from '@/game/nba/calendar';
import { ovrOf } from '@/game/nba/player';
import type { MarketOffer, NbaCareer, NbaPlayer, NbaTeam } from '@/game/nba/types';
import type { NameStyle } from '@/state/useGame';
import { Attr, Icon, PageTitle, Panel, POS, PosBadge, Seg, Select, usePhone } from '@/components/shared/ui';
import type { Act, ViewProps } from '@/components/shared/ui';
import { josa, money, nameOf } from '@/components/shared/nba';

const VIEWS = { book: '연봉표', resign: '재계약·연장', market: 'FA 시장' };
type View = keyof typeof VIEWS;
const pct = (x: number) => `${Math.round(x * 100)}%`;

// 화면 아래의 규칙 설명. 휴대폰에서는 접어 두고 누르면 편다
function Hints({ children }: { children: ReactNode }) {
  const list = <ul className="hint-list">{children}</ul>;
  return usePhone() ? <details className="hint-fold"><summary>규칙 설명</summary>{list}</details> : list;
}

// 연봉을 받는 첫 시즌: FA 시장에서는 이미 다음 시즌의 계약이다 (오프시즌에 한 해씩 줄였다)
const firstSeason = (c: NbaCareer) => (c.phase === 'market' && c.market ? c.market.season : c.season);

export default function ContractView({ S, act }: ViewProps) {
  const c = S.career;
  const team = c.teams[c.userTeamId!];
  const [view, setView] = useState<View>(() => (c.phase === 'market' ? 'market' : resignOpen(c) && expiring(c).length ? 'resign' : 'book'));
  const season = firstSeason(c);
  const pay = payroll(team);
  const sub = `${c.phase === 'market' ? `${season} FA 시장` : seasonLabel(c.season)} · 연봉 총액 ${money(season, pay)} (캡의 ${pct(pay)}) · 캡 ${money(season, 1)} · 구단주가 허락하는 총액 ${money(season, budgetOf(team))}`;
  return (
    <div className="page">
      <PageTitle title="계약·FA" sub={sub} />
      <Seg label="계약 보기" options={{ ...VIEWS, ...(c.phase === 'market' ? { market: 'FA 시장 · 열림' } : signOpen(c) ? { market: '자유계약' } : {}) }} value={view} onChange={(v) => setView(v as View)} />
      {view === 'book' && <PayBook c={c} team={team} act={act} nameStyle={S.nameStyle} />}
      {view === 'resign' && <Resign c={c} team={team} act={act} nameStyle={S.nameStyle} />}
      {view === 'market' && <Market c={c} team={team} act={act} nameStyle={S.nameStyle} />}
    </div>
  );
}

// ---------- 연봉표 ----------

// 앞으로 네 시즌의 연봉. 연봉은 캡에 대한 비율이라 캡이 오르면 금액도 함께 오른다
function PayBook({ c, team, act, nameStyle }: { c: NbaCareer; team: NbaTeam; act: Act; nameStyle: NameStyle }) {
  const phone = usePhone();
  const first = firstSeason(c);
  const seasons = [0, 1, 2, 3].slice(0, phone ? 2 : 4).map((i) => first + i);
  const rows = [...team.players].sort((a, b) => b.contract.salary - a.contract.salary);
  const paid = (p: NbaPlayer, s: number) => s - first < p.contract.years;
  // 시즌 중에 연장에 합의한 선수: 지금 계약이 끝난 뒤 합의한 연봉과 연수 (contract.ext)
  const ext = (p: NbaPlayer, s: number) => { const e = p.contract.ext; const i = s - first - p.contract.years; return e && i >= 0 && i < e.years ? e.salary : null; };
  // 방출한 선수에게 남은 연봉 (team.dead. pay[0]이 연봉표의 첫 시즌이다)
  const dead = team.dead ?? [];
  const deadAt = (d: { pay: number[] }, s: number) => d.pay[s - first];
  const total = (s: number) => rows.reduce((t, p) => t + (paid(p, s) ? p.contract.salary : ext(p, s) ?? 0), 0) + dead.reduce((t, d) => t + (deadAt(d, s) ?? 0), 0);
  return (
    <>
      <Panel title="연봉표" flush action={<span className="hint">금액은 그 시즌의 캡으로 셈합니다</span>}>
        <div className="table-wrap"><table className="data pay-book">
          <thead><tr>
            {!phone && <th className="l">포지션</th>}<th className="l name">선수</th>{!phone && <th>나이</th>}<th>종합</th>
            {seasons.map((s) => <th key={s}>{seasonLabel(s)}</th>)}
          </tr></thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                {!phone && <td className="l"><PosBadge pos={p.pos} /></td>}
                <td className="l name">
                  <button type="button" className="name-link" onClick={() => act('openPlayer', p.id)}>{nameOf(p, nameStyle)}</button>
                  {p.contract.rookie && !phone && <span className="pill" style={{ marginLeft: 6 }}>신인 계약</span>}
                  {phone && <div className="sub muted">{POS[p.pos]} · {p.age}세{p.contract.rookie ? ' · 신인 계약' : ''}</div>}
                </td>
                {!phone && <td>{p.age}</td>}
                <td><Attr v={ovrOf(p)} /></td>
                {seasons.map((s) => {
                  const e = paid(p, s) ? null : ext(p, s);
                  if (e != null) return <td key={s} className="pay-ext" title="시즌 중에 합의한 연장 계약">{money(s, e)}</td>;
                  const last = paid(p, s) && s - first === p.contract.years - 1 && !p.contract.ext;
                  return (
                    <td key={s} className={paid(p, s) ? (last ? 'pay-last' : '') : 'faint'} title={last ? '계약의 마지막 시즌' : undefined}>
                      {paid(p, s) ? money(s, p.contract.salary) : '—'}
                    </td>
                  );
                })}
              </tr>
            ))}
            {dead.map((d) => (
              <tr key={`dead-${d.id}-${d.season}`}>
                {!phone && <td className="l"><span className="pill bad">방출</span></td>}
                <td className="l name">
                  <button type="button" className="name-link" onClick={() => act('openPlayer', d.id)}>{d.name}</button>
                  <div className="sub muted">{phone ? '방출한 선수' : `${seasonLabel(d.season)}에 방출 · 남은 연봉`}</div>
                </td>
                {!phone && <td className="faint">—</td>}<td className="faint">—</td>
                {seasons.map((s) => <td key={s} className={deadAt(d, s) != null ? 'pay-dead' : 'faint'}>{deadAt(d, s) != null ? money(s, deadAt(d, s)!) : '—'}</td>)}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td className="l" colSpan={phone ? 2 : 4}>합계 (캡 대비)</td>{seasons.map((s) => <td key={s}><b>{money(s, total(s))}</b><div className="sub muted">{pct(total(s))}</div></td>)}</tr>
            <tr><td className="l muted" colSpan={phone ? 2 : 4}>샐러리캡</td>{seasons.map((s) => <td key={s} className="muted">${capOf(s).toFixed(capOf(s) >= 10 ? 1 : 2)}M</td>)}</tr>
          </tfoot>
        </table></div>
      </Panel>
      <Hints>
        <li>밑줄 친 칸은 계약의 마지막 시즌입니다. 그 시즌이 끝나면 재계약하거나 자유계약 시장으로 나갑니다. 기울인 칸은 시즌 중에 합의한 연장 계약입니다.</li>
        <li>방출한 선수의 남은 연봉(붉은 칸)은 계약이 끝날 때까지 해마다 연봉 총액에 남습니다. 방출은 정규 시즌 동안 '자유계약' 보기에서 합니다.</li>
        <li>캡을 넘겨도 자기 선수와는 재계약할 수 있습니다 (소프트캡). 연봉 총액은 구단주가 허락하는 선({money(first, budgetOf(team))}, 캡의 {pct(budgetOf(team))})까지 씁니다.</li>
        <li>연봉 총액이 캡의 {pct(PAY.floor)}보다 적으면 개막 때 모자란 만큼을 선수들에게 나눠 줍니다.</li>
      </Hints>
    </>
  );
}

// ---------- 재계약 ----------

type Choice = 'front' | 'keep' | 'go';
const CHOICES: Record<Choice, string> = { front: '프런트에 맡김', keep: '붙잡는다', go: '놓아준다' };
const CHOICES_SHORT: Record<Choice, string> = { front: '프런트', keep: '붙잡기', go: '놓아주기' }; // 휴대폰: '연장 제안'과 한 줄에 놓는다

function Resign({ c, team, act, nameStyle }: { c: NbaCareer; team: NbaTeam; act: Act; nameStyle: NameStyle }) {
  const phone = usePhone();
  const [talk, setTalk] = useState<string | null>(null);
  const open = resignOpen(c);
  if (!open) return <ResignDone c={c} act={act} nameStyle={nameStyle} />;
  const list = expiring(c).sort((a, b) => ovrOf(b) - ovrOf(a));
  const plan = c.resign?.season === c.season ? c.resign.plan : {};
  const next = c.season + 1;
  const shareOf = (p: NbaPlayer) => (plan[p.id]?.keep ? plan[p.id].share ?? 1 : 1);
  // 다음 시즌 연봉 총액의 어림: 계약이 남은 선수 + 방출한 선수에게 남은 연봉 + 붙잡을 선수의 시즌 끝 요구 연봉 어림(부르는 비율) + 합의한 연장
  const staying = team.players.filter((p) => p.contract.years > 1).reduce((s, p) => s + p.contract.salary, 0) + (team.dead ?? []).reduce((s, d) => s + (d.pay[1] ?? 0), 0);
  const keeping = list.reduce((s, p) => s + (p.contract.ext ? p.contract.ext.salary : plan[p.id]?.keep ? askNextOf(p) * shareOf(p) : 0), 0);
  const undecided = list.filter((p) => !plan[p.id] && !p.contract.ext);
  const budget = budgetOf(team);
  const after = staying + keeping;
  const twoLeft = team.players.filter((p) => p.contract.years === 2 && !p.contract.rookie && p.exp >= 1).sort((a, b) => ovrOf(b) - ovrOf(a));
  const talkButton = (p: NbaPlayer) => (canExtend(p) && !talkedTo(c, p.id) && talk !== p.id ? <button type="button" className="btn small ghost" onClick={() => setTalk(p.id)}>연장 제안</button> : null);
  return (
    <>
      <Panel title={`${seasonLabel(c.season)} 시즌이 끝나면 계약이 끝나는 선수 ${list.length}명`}>
        {list.length ? (
          <div className="resign-list">
            {list.map((p) => {
              const d = plan[p.id];
              const e = p.contract.ext;
              const choice: Choice = !d ? 'front' : d.keep ? 'keep' : 'go';
              const share = shareOf(p);
              const o = resignOdds(c, p, share);
              const most = maxYears(p.age + 1);
              const tried = talkedTo(c, p.id) && !e;
              return (
                <div key={p.id} className={`resign-row ${e ? 'keep' : choice}`}>
                  <div className="resign-who">
                    <PosBadge pos={p.pos} />
                    <div>
                      <button type="button" className="name-link" onClick={() => act('openPlayer', p.id)}>{nameOf(p, nameStyle)}</button>
                      <div className="sub muted">{p.age}세 · 지금 {money(c.season, p.contract.salary)}{p.contract.rookie ? ' · 신인 계약' : ''}</div>
                    </div>
                    <Attr v={ovrOf(p)} />
                  </div>
                  <div className="resign-facts">
                    {e ? <span><span className="muted">연장 합의</span> <b className="good">{e.years}년 {money(next, e.salary)}</b></span> : <>
                    <span title="시즌이 끝날 때의 기량과 나이로 다시 매긴다. 이것은 리그의 어림이다"><span className="muted">요구 연봉 어림</span> <b>{money(next, askNextOf(p))}</b></span>
                    {choice === 'keep' && share !== 1 && <span><span className="muted">부를 연봉</span> <b>{money(next, askNextOf(p) * share)}</b></span>}
                    <span title={o.restricted ? '신인 계약이 끝났거나 1987년까지는 구단이 붙잡으면 남습니다 (제한적 FA)' : '팀 성적, 구단 수준, 뛸 자리와 그 시대의 이적 활발함으로 정해집니다. 높여 부르면 덜 떠납니다'}>
                      <span className="muted">남을 마음</span> <b className={o.stay >= 0.85 ? 'good' : o.stay < 0.6 ? 'bad' : ''}>{o.restricted ? '제한적 FA' : pct(o.stay)}</b>
                    </span>
                    {!o.restricted && <span className="hint">{retention(c.teams[c.userTeamId!], p).reason}</span>}
                    {choice === 'keep' && share < 1 && (
                      <span title={o.restricted ? `거절하면 다른 구단의 오퍼시트를 맞춰 요구의 ${pct(NEGO.sheet)}를 줍니다` : '거절하면 시장으로 나갑니다'}>
                        <span className="muted">낮춘 연봉을 받아들일 어림</span> <b className={o.accept >= 0.7 ? 'good' : o.accept < 0.4 ? 'bad' : ''}>{pct(o.accept)}</b>
                      </span>
                    )}</>}
                  </div>
                  {e ? <div className="resign-act"><span className="hint">시즌 중에 연장에 합의했습니다. 시즌이 끝나면 이 조건으로 남습니다.</span></div> : <div className="resign-act">
                    <Seg label={`${p.name} 재계약`} options={phone ? CHOICES_SHORT : CHOICES} value={choice}
                      onChange={(v) => act('resign', p.id, v === 'front' ? null : v === 'keep', d?.years ?? Math.min(most, 3), share)} />
                    {choice === 'keep' && (
                      <>
                        <Select options={Object.fromEntries(Array.from({ length: most }, (_, i) => [String(i + 1), `${i + 1}년`]))} value={Math.min(d!.years, most)}
                          onChange={(v) => act('resign', p.id, true, Number(v), share)} />
                        <Select options={shareOptions(NEGO.low, o.restricted ? 1 : NEGO.high)} value={share.toFixed(2)} onChange={(v) => act('resign', p.id, true, d!.years, Number(v))} />
                      </>
                    )}
                    {talkButton(p)}
                    {tried && talk !== p.id && <span className="hint">이번 시즌에 연장을 거절했습니다</span>}
                  </div>}
                  {talk === p.id && <ExtensionMaker c={c} p={p} act={act} nameStyle={nameStyle} close={() => setTalk(null)} />}
                </div>
              );
            })}
          </div>
        ) : <p className="muted">이번 시즌이 끝나고 계약이 끝나는 선수가 없습니다.</p>}
      </Panel>
      {list.length > 0 && (
        <Panel title="다음 시즌 연봉 총액 어림">
          <dl className="deal-facts">
            <dt>계약이 남은 선수{team.dead?.some((d) => d.pay[1] != null) ? ' (방출한 선수 포함)' : ''}</dt><dd>{money(next, staying)}</dd>
            <dt>붙잡을 선수 (부를 연봉 어림, 연장은 합의한 연봉)</dt><dd>{money(next, keeping)}</dd>
            <dt>합계</dt><dd><b className={after > budget ? 'bad' : ''}>{money(next, after)}</b> (캡의 {pct(after)} · 구단주가 허락하는 선 {pct(budget)})</dd>
            {undecided.length > 0 && <><dt>프런트가 정할 선수</dt><dd>{undecided.length}명 · 요구 연봉 어림 {money(next, undecided.reduce((s, p) => s + askNextOf(p), 0))}</dd></>}
          </dl>
          {after > budget && <p className="trade-rule"><Icon name="alert" />구단주가 허락하는 연봉 총액을 넘습니다. 넘는 만큼은 재계약하지 못하고 선수가 시장으로 나갑니다.</p>}
        </Panel>
      )}
      {twoLeft.length > 0 && (
        <Panel title={`계약이 두 시즌 남은 선수 ${twoLeft.length}명`}>
          <div className="resign-list">
            {twoLeft.map((p) => {
              const e = p.contract.ext;
              const start = c.season + p.contract.years;
              return (
                <div key={p.id} className={`resign-row two-left ${e ? 'keep' : 'front'}`}>
                  <div className="resign-who">
                    <PosBadge pos={p.pos} />
                    <div>
                      <button type="button" className="name-link" onClick={() => act('openPlayer', p.id)}>{nameOf(p, nameStyle)}</button>
                      <div className="sub muted">{p.age}세 · 지금 {money(c.season, p.contract.salary)} · {seasonLabel(start - 1)}까지</div>
                    </div>
                    <Attr v={ovrOf(p)} />
                  </div>
                  <div className="resign-facts">
                    {e ? <span><span className="muted">연장 합의</span> <b className="good">{e.years}년 {money(start, e.salary)}</b></span>
                      : <span title="두 시즌 뒤의 기량과 나이로 본 리그의 어림에 웃돈을 얹은 값"><span className="muted">연장 요구</span> <b>{money(start, extensionAsk(p))}</b></span>}
                  </div>
                  <div className="resign-act">
                    {e ? <span className="hint">{seasonLabel(start)}부터 이 조건으로 이어집니다.</span> : talkedTo(c, p.id) && talk !== p.id ? <span className="hint">이번 시즌에 연장을 거절했습니다</span> : talkButton(p)}
                  </div>
                  {talk === p.id && <ExtensionMaker c={c} p={p} act={act} nameStyle={nameStyle} close={() => setTalk(null)} />}
                </div>
              );
            })}
          </div>
        </Panel>
      )}
      <Hints>
        <li>파이널이 끝나면 곧바로 오프시즌이 열려 여기서 정한 대로 재계약합니다. 정하지 않은 선수는 프런트가 팀 안의 자리와 연봉 총액을 보고 정합니다.</li>
        <li>요구 연봉은 시즌이 끝날 때의 기량과 나이로 다시 매깁니다. 여기 보이는 것은 리그의 어림입니다 (젊은 선수는 오르고, 서른이 넘은 선수는 내린다). 연수는 감독이 정합니다 (나이에 따라 최대 5년, 서른넷부터는 1년).</li>
        <li>붙잡을 때 요구의 {pct(NEGO.low)}~{pct(NEGO.high)}를 부를 수 있습니다. 낮춰 부르면 선수가 거절할 수 있습니다: 제한적 FA는 다른 구단의 오퍼시트를 맞춰 요구의 {pct(NEGO.sheet)}를 주게 되고, 아니면 시장으로 나갑니다. 높여 부르면 덜 떠납니다. 이기는 팀, 이름난 구단, 뛸 자리가 있으면 덜 거절합니다.</li>
        <li>남을 마음은 지금 성적으로 본 어림입니다. 제한적 FA가 아니면 붙잡아도 이만큼의 확률로만 남습니다.</li>
        <li>계약이 한두 시즌 남은 선수에게는 시즌 중에 연장을 먼저 꺼낼 수 있습니다 (신인 계약은 마지막 시즌만, 한 선수에게 한 시즌에 한 번). 선수는 계약이 끝날 때의 요구 연봉 어림에 웃돈(마지막 시즌 {pct(NEGO.premium[0] - 1)}, 두 시즌 남으면 {pct(NEGO.premium[1] - 1)})을 얹어 부릅니다. 곧 클 젊은 선수는 시장에서 제 값을 받으려 해 덜 받아들입니다. 선수가 먼저 연장을 요청해 오기도 합니다.</li>
      </Hints>
      {c.offseason?.season === c.season && <ResignDone c={c} act={act} nameStyle={nameStyle} />}
    </>
  );
}

// 요구 연봉(연장은 선수가 부른 값)에 대한 비율의 고르기 (5% 단위)
const shareOptions = (lo: number, hi: number, of = '요구의') =>
  Object.fromEntries(Array.from({ length: Math.round((hi - lo) / NEGO.step) + 1 }, (_, i) => lo + i * NEGO.step).map((s) => [s.toFixed(2), `${of} ${Math.round(s * 100)}%`]));

const TALK_PROBLEM: Record<TalkProblem, string> = {
  closed: '지금은 연장을 꺼낼 수 없습니다.',
  tried: '이번 시즌에 이미 꺼냈습니다.',
  budget: '연장한 연봉이면 연봉 총액이 구단주가 허락하는 선을 넘습니다.',
};

// 감독이 먼저 꺼내는 연장: 부를 연봉(선수가 부른 값의 85~110%)과 연수. 꺼낸 뒤에는 결과를 보인다
function ExtensionMaker({ c, p, act, nameStyle, close }: { c: NbaCareer; p: NbaPlayer; act: Act; nameStyle: NameStyle; close: () => void }) {
  const most = extensionMaxYears(p);
  const start = c.season + p.contract.years; // 연장 계약이 시작하는 시즌
  const ask = extensionAsk(p);
  const [share, setShare] = useState(1);
  const [years, setYears] = useState(most);
  const salary = extensionOffer(p, share);
  const done = talkedTo(c, p.id);
  const why = done ? null : talkProblem(c, p, salary);
  const chance = extensionOdds(c, p, share);
  const name = nameOf(p, nameStyle);
  const e = p.contract.ext;
  return (
    <div className="ext-maker">
      {done ? (
        <>
          {e ? <p className="good"><b>{josa(name, '과', '와')} {e.years}년 연장에 합의했습니다.</b> {seasonLabel(start)}부터 연봉 {money(start, e.salary)}입니다.</p>
            : <p className="bad"><b>{josa(name, '은', '는')} 거절했습니다.</b> "시장의 평가를 받아 보겠습니다." 이번 시즌에는 다시 꺼낼 수 없습니다.</p>}
          <button type="button" className="btn small ghost" onClick={close}>닫기</button>
        </>
      ) : (
        <>
          <p className="muted">{josa(name, '이', '가')} 부르는 연봉 <b>{money(start, ask)}</b> · {seasonLabel(start)}부터 최대 {most}년 (리그의 어림에 웃돈 {pct(NEGO.premium[Math.min(p.contract.years, NEGO.premium.length) - 1] - 1)})</p>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <Select options={shareOptions(NEGO.extLow, NEGO.extHigh, '부른 값의')} value={share.toFixed(2)} onChange={(v) => setShare(Number(v))} />
            <Select options={Object.fromEntries(Array.from({ length: most }, (_, i) => [String(i + 1), `${i + 1}년`]))} value={Math.min(years, most)} onChange={(v) => setYears(Number(v))} />
          </div>
          <dl className="deal-facts">
            <dt>부를 연봉</dt><dd><b>{years}년 {money(start, salary)}</b></dd>
            <dt>받아들일 어림</dt><dd><b className={chance >= 0.6 ? 'good' : chance < 0.35 ? 'bad' : ''}>약 {pct(chance)}</b> <span className="muted">(구단의 매력, 사기, 앞으로 클 몫)</span></dd>
          </dl>
          {why && <p className="trade-rule"><Icon name="alert" />{TALK_PROBLEM[why]}</p>}
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn primary" disabled={!!why} onClick={() => act('talkExtension', p.id, share, years)}>연장 제안하기</button>
            <button type="button" className="btn ghost" onClick={close}>닫기</button>
          </div>
          <p className="hint">합의하면 지금 계약이 끝난 뒤 이 조건으로 이어지고, 트레이드되어도 계약이 따라갑니다. 거절하면 서운해하고(낮춰 불렀으면 더), 이번 시즌에는 다시 꺼낼 수 없습니다.</p>
        </>
      )}
    </div>
  );
}

// 시즌이 끝난 뒤: 이번 오프시즌에 우리 구단의 계약이 끝난 선수가 어떻게 되었는가
function ResignDone({ c, act, nameStyle }: { c: NbaCareer; act: Act; nameStyle: NameStyle }) {
  const me = c.userTeamId!;
  const log = c.offseason;
  const moves = (log?.moves ?? []).filter((m) => (m.kind === 'resign' && m.to === me) || (m.kind === 'leave' && m.from === me));
  const why = { team: '구단이 붙잡지 않았다', player: '다른 구단을 찾아 떠났다', budget: '구단주가 허락하는 연봉 총액을 넘었다', pay: '부른 연봉을 받아들이지 않았다' } as const;
  return (
    <Panel title={log ? `지난 ${log.season}년 여름의 재계약` : '재계약'}>
      {moves.length ? (
        <ul className="plain-list">
          {moves.map((m) => (
            <li key={m.id}>
              <PosBadge pos={m.pos} /> <button type="button" className="name-link" onClick={() => act('openPlayer', m.id)}>{nameStyle === 'en' && m.en ? m.en : m.name}</button>{' '}
              <span className="muted">{m.age}세 · 종합 {m.ovr}</span>{' — '}
              {m.kind === 'resign' ? <b className="good">{m.extended ? '연장' : m.sheet ? '오퍼시트를 맞춰 재계약' : '재계약'} {m.contract ? `${m.contract.years}년 ${money(log!.season, m.contract.salary)}` : ''}</b> : <span className="bad">떠남 · {why[m.reason ?? 'team']}</span>}
            </li>
          ))}
        </ul>
      ) : <p className="muted">이번 오프시즌에 계약이 끝난 우리 선수가 없습니다.</p>}
      {!resignOpen(c) && <p className="hint" style={{ marginTop: 8 }}>{c.finished ? stopText(c) : '다음 재계약은 새 시즌이 열리면 정할 수 있습니다.'}</p>}
    </Panel>
  );
}

// ---------- FA 시장 ----------

const PROBLEM: Record<MarketProblem, string> = {
  low: '요구 연봉의 60%보다 적으면 선수가 생각하지 않습니다.',
  spots: '제안할 수 있는 수를 넘습니다 (로스터의 빈자리에 3건을 더한 만큼).',
  room: '큰 제안의 합이 캡 여유와 중간 규모 예외를 넘습니다.',
  budget: '제안이 모두 받아들여지면 연봉 총액이 구단주가 허락하는 선을 넘습니다.',
};
const appealLabel = (a: number) => (a >= 0.8 ? ['높음', 'good'] : a >= 0.5 ? ['보통', ''] : ['낮음', 'bad']) as [string, string];
const POS_FILTER = { all: '전체', g: '가드', f: '포워드', c: '센터' };
const inFilter = (p: NbaPlayer, f: string) => f === 'all' || (f === 'g' ? p.pos <= 2 : f === 'f' ? p.pos === 3 || p.pos === 4 : p.pos === 5);

function Market({ c, team, act, nameStyle }: { c: NbaCareer; team: NbaTeam; act: Act; nameStyle: NameStyle }) {
  const phone = usePhone();
  const [filter, setFilter] = useState('all');
  const step = phone ? 20 : 40; // 한 번에 보이는 선수 수
  const [more, setMore] = useState(1);
  const shown = more * step;
  const [pick, setPick] = useState<string | null>(null);
  const [closing, setClosing] = useState<'go' | 'front' | null>(null);
  const live = c.phase === 'market' && !!c.market && !c.market.done;
  const inSeason = !live && signOpen(c); // 정규 시즌: 남은 자유계약 선수를 데려온다
  const season = firstSeason(c);
  const all = (live ? marketReady(c) : c.freeAgents.filter((p) => p.arrives == null || p.arrives <= c.season + 1)).sort((a, b) => marketValue(b) - marketValue(a));
  const list = all.filter((p) => inFilter(p, filter));
  const offers = live ? c.market!.offers : [];
  const last = c.history.at(-1)?.standings.find((s) => s.teamId === team.id);
  const winPct = last ? last.wins / Math.max(1, last.wins + last.losses) : 0.4;
  const picked = pick ? all.find((p) => p.id === pick) : undefined;
  return (
    <>
      {!live && !inSeason && <MarketDone c={c} act={act} nameStyle={nameStyle} />}
      {inSeason && <RosterRoom c={c} team={team} act={act} nameStyle={nameStyle} />}
      {inSeason && picked && <SignMaker key={picked.id} c={c} p={picked} act={act} nameStyle={nameStyle} close={() => setPick(null)} />}
      {live && <MarketRoom c={c} offers={offers} />}
      {live && (
        <Panel title={`낸 제안 ${offers.length}건`}>
          {offers.length ? (
            <ul className="plain-list offer-list">
              {offers.map((o) => {
                const p = all.find((x) => x.id === o.id);
                return (
                  <li key={o.id}>
                    {p && <PosBadge pos={p.pos} />} <button type="button" className="name-link" onClick={() => setPick(o.id)}>{p ? nameOf(p, nameStyle) : o.id}</button>{' '}
                    <span className="muted">{p ? `${p.age}세 · 종합 ${ovrOf(p)} · ` : ''}</span><b>{o.years}년 {money(season, o.salary)}</b>
                    <button type="button" className="btn small ghost" onClick={() => act('marketOffer', o.id, null)}>거두기</button>
                  </li>
                );
              })}
            </ul>
          ) : <p className="muted">아래 목록에서 선수를 눌러 제안을 만드세요. 제안하지 않고 프런트에 맡길 수도 있습니다.</p>}
          {closing ? (
            <div className="trade-answer">
              <p>{closing === 'front' ? '프런트가 AI 구단과 같은 눈으로 제안합니다. 낸 제안은 쓰지 않습니다.' : offers.length ? `제안 ${offers.length}건으로 시장을 엽니다.` : '제안 없이 시장을 엽니다.'} 시장이 끝나면 오프시즌의 나머지(트레이드, 로스터 정리)가 지나가 새 시즌이 열립니다. 되돌릴 수 없습니다.</p>
              <div className="row" style={{ gap: 8 }}>
                <button className="btn primary" onClick={() => { act('marketClose', closing === 'front'); setClosing(null); setPick(null); }}>시장 열기</button>
                <button className="btn ghost" onClick={() => setClosing(null)}>취소</button>
              </div>
            </div>
          ) : (
            <div className="row" style={{ marginTop: 10, gap: 8 }}>
              <button className="btn primary" onClick={() => setClosing('go')}>{offers.length ? '제안을 내고 시장 열기' : '제안 없이 시장 열기'}</button>
              <button className="btn ghost" onClick={() => setClosing('front')}>프런트에 맡기기</button>
            </div>
          )}
        </Panel>
      )}
      {live && picked && <OfferMaker key={picked.id} c={c} p={picked} team={team} winPct={winPct} act={act} nameStyle={nameStyle} close={() => setPick(null)} />}
      <Panel title={live ? `자유계약 선수 ${all.length}명` : `지금 자유계약 선수 ${all.length}명`} className="fa-panel" flush action={<Seg label="포지션" options={POS_FILTER} value={filter} onChange={(v) => { setFilter(v); setMore(1); }} />}>
        <div className="table-wrap"><table className={`data fa-list ${live || inSeason ? 'pickable' : ''}`}>
          <thead><tr>
            {!phone && <th className="l">포지션</th>}<th className="l name">선수</th>{!phone && <th>나이</th>}<th>종합</th>{(!inSeason || !phone) && <th>요구 연봉</th>}
            {inSeason && <th title="시장에 남은 선수는 다른 제안이 없어 요구의 60%(최저 연봉 아래로는 아니다)에 1년 계약을 받아들인다">시즌 중 연봉</th>}
            {live && !phone && <th title="선수가 보는 우리 구단의 매력: 지난 시즌 성적, 구단 수준, 뛸 자리">우리 매력</th>}
            {live && <th>제안</th>}
          </tr></thead>
          <tbody>
            {list.slice(0, shown).map((p) => {
              const o = offers.find((x) => x.id === p.id);
              const [label, tone] = appealLabel(appeal(team, winPct, p));
              return (
                <tr key={p.id} className={`${o ? 'on' : ''} ${pick === p.id ? 'sel' : ''}`} onClick={live || inSeason ? () => setPick(p.id) : undefined}>
                  {!phone && <td className="l"><PosBadge pos={p.pos} /></td>}
                  <td className="l name">
                    <button type="button" className="name-link" onClick={(e) => { e.stopPropagation(); act('openPlayer', p.id); }}>{nameOf(p, nameStyle)}</button>
                    {p.injuredDays > 0 && <span className="pill bad" style={{ marginLeft: 6 }}>부상 {p.injuredDays}일</span>}
                    {phone && <div className="sub muted">{POS[p.pos]} · {p.age}세{live ? ` · 매력 ${label}` : ''}</div>}
                  </td>
                  {!phone && <td>{p.age}</td>}
                  <td><Attr v={ovrOf(p)} /></td>
                  {(!inSeason || !phone) && <td>{money(season, askOf(p))}</td>}
                  {inSeason && <td>{money(season, inSeasonAsk(p))}</td>}
                  {live && !phone && <td className={tone}>{label}</td>}
                  {live && <td className="offer">{o ? <b>{o.years}년 {money(season, o.salary)}</b> : <span className="faint">—</span>}</td>}
                </tr>
              );
            })}
          </tbody>
        </table></div>
        {list.length > shown && <p className="pad"><button className="btn small ghost" onClick={() => setMore(more + 1)}>더 보기 ({list.length - shown}명 남음)</button></p>}
        {!list.length && <p className="muted pad">자유계약 선수가 없습니다.</p>}
      </Panel>
      {inSeason && <Hints>
        <li>정규 시즌 동안 시장에 남은 자유계약 선수를 이번 시즌이 끝날 때까지(1년) 데려올 수 있습니다. 다른 제안이 없어 요구의 {pct(0.6)}를 받아들이고, 최저 연봉({money(season, PAY.min)}) 아래로는 받지 않습니다.</li>
        <li>최저 연봉의 {MARKET.small}배가 넘는 계약은 캡 여유 안에서, 연봉 총액이 구단주가 허락하는 선 안에서만 합니다. 최저 연봉 계약은 언제나 됩니다. 다친 선수는 데려오지 않습니다.</li>
        <li>로스터가 차 있으면 먼저 방출합니다. 방출한 선수의 남은 연봉은 계약이 끝날 때까지 연봉 총액에 남고, 그 선수는 이번 시즌에 다시 데려오지 못합니다.</li>
      </Hints>}
      {live && <Hints>
        <li>선수는 받은 제안 가운데 연봉과 구단의 매력(지난 시즌 성적, 구단 수준, 뛸 자리)을 함께 보고 가장 나은 곳을 고릅니다. 가치가 높은 선수부터 차례로 정합니다.</li>
        <li>캡 여유만큼, 그리고 캡을 넘겨도 중간 규모 예외({money(season, marketRoom(c).mle)}, 나눠 써도 된다)만큼 큰 제안을 낼 수 있습니다. 최저 연봉의 {MARKET.small}배({money(season, PAY.min * MARKET.small)})까지는 캡과 상관없이 냅니다.</li>
        <li>로스터가 차 있어도 {MARKET.extra}명까지 더 제안할 수 있습니다. 시장이 끝나고 로스터가 넘치면 개막 전에 프런트가 가치가 낮은 선수부터 내보내고, 모자라면 최저 연봉으로 채웁니다.</li>
      </Hints>}
    </>
  );
}

// ---------- 시즌 중의 영입과 방출 ----------

const SIGN_PROBLEM: Record<SignProblem, string> = {
  closed: '지금은 데려올 수 없습니다.',
  roster: '로스터가 찼습니다. 먼저 방출하세요.',
  room: `최저 연봉의 ${MARKET.small}배가 넘는 계약은 캡 여유 안에서만 할 수 있습니다.`,
  budget: '연봉 총액이 구단주가 허락하는 선을 넘습니다.',
  injured: '다친 선수는 데려오지 않습니다.',
  released: '이번 시즌에 우리가 방출한 선수입니다.',
};

// 로스터와 연봉 총액, 그리고 방출 (고른 선수의 남는 연봉을 보이고, 한 번 더 확인한 뒤 내보낸다)
function RosterRoom({ c, team, act, nameStyle }: { c: NbaCareer; team: NbaTeam; act: Act; nameStyle: NameStyle }) {
  const [id, setId] = useState('');
  const [sure, setSure] = useState(false);
  const rules = seasonRules(c.season);
  const pay = payroll(team);
  const list = [...team.players].sort((a, b) => ovrOf(a) - ovrOf(b));
  const p = list.find((x) => x.id === id);
  const why = p ? releaseProblem(c, p) : null;
  const left = p ? deadOf(p) : [];
  return (
    <Panel title={`로스터 ${team.players.length}명 (최소 ${rules.rosterMin} · 최대 ${rules.rosterMax})`}>
      <dl className="deal-facts">
        <dt>연봉 총액</dt><dd>{money(c.season, pay)} (캡의 {pct(pay)}) · 캡 여유 {money(c.season, Math.max(0, 1 - pay))}</dd>
        <dt>구단주가 허락하는 선</dt><dd>{money(c.season, budgetOf(team))} (캡의 {pct(budgetOf(team))})</dd>
      </dl>
      <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <Select options={{ '': '방출할 선수 고르기', ...Object.fromEntries(list.map((x) => [x.id, `${nameOf(x, nameStyle)} · 종합 ${ovrOf(x)} · ${money(c.season, x.contract.salary)} ${x.contract.years}년`])) }}
          value={id} onChange={(v) => { setId(v); setSure(false); }} />
        {p && !sure && <button type="button" className="btn ghost" disabled={!!why} onClick={() => setSure(true)}>방출</button>}
      </div>
      {p && (
        <p className="muted" style={{ marginTop: 6 }}>
          남는 연봉: {left.map((x, i) => `${seasonLabel(c.season + i)} ${money(c.season + i, x)}`).join(' · ')}{p.contract.ext ? ' (연장 계약 포함)' : ''}
        </p>
      )}
      {why === 'roster' && <p className="trade-rule"><Icon name="alert" />로스터가 최소 인원({rules.rosterMin}명)이라 방출할 수 없습니다.</p>}
      {p && sure && (
        <div className="trade-answer">
          <p>{josa(nameOf(p, nameStyle), '을', '를')} 방출합니다. 남은 연봉은 계약이 끝날 때까지 연봉 총액에 남고, 이번 시즌에는 다시 데려오지 못합니다. 되돌릴 수 없습니다.</p>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn primary" onClick={() => { act('release', p.id); setId(''); setSure(false); }}>방출하기</button>
            <button type="button" className="btn ghost" onClick={() => setSure(false)}>취소</button>
          </div>
        </div>
      )}
    </Panel>
  );
}

// 시즌 중에 데려올 선수: 이번 시즌 1년 계약. 할 수 없으면 까닭을 보인다
function SignMaker({ c, p, act, nameStyle, close }: { c: NbaCareer; p: NbaPlayer; act: Act; nameStyle: NameStyle; close: () => void }) {
  const why = signProblem(c, p);
  const s = inSeasonAsk(p);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, []);
  return (
    <div ref={box}>
      <Panel title={`영입: ${nameOf(p, nameStyle)}`} className="offer-maker" action={<button type="button" className="btn small ghost" onClick={close}>닫기</button>}>
        <p className="muted">{POS[p.pos]} · {p.age}세 · 종합 {ovrOf(p)} · 시장에서 부르던 연봉 {money(c.season, askOf(p))}{p.career.length ? ` · 지난 소속 ${teamName(c, p.career.at(-1)!.teamId)}` : ''}</p>
        <dl className="deal-facts"><dt>계약</dt><dd><b>{seasonLabel(c.season)} 시즌이 끝날 때까지 (1년) · {money(c.season, s)}</b></dd></dl>
        {why && <p className="trade-rule"><Icon name="alert" />{SIGN_PROBLEM[why]}</p>}
        <div className="row" style={{ marginTop: 10, gap: 8 }}>
          <button type="button" className="btn primary" disabled={!!why} onClick={() => { act('signFree', p.id); close(); }}>영입하기</button>
        </div>
      </Panel>
    </div>
  );
}

// 우리가 쓸 수 있는 몫
function MarketRoom({ c, offers }: { c: NbaCareer; offers: MarketOffer[] }) {
  const r = marketRoom(c, offers);
  const season = c.market!.season;
  return (
    <Panel title="우리 몫">
      <dl className="deal-facts">
        <dt>연봉 총액</dt><dd>{money(season, r.payroll)} (캡의 {pct(r.payroll)}) · 캡 여유 {money(season, r.space)}</dd>
        <dt>큰 제안의 합</dt><dd><b className={r.big > r.room ? 'bad' : ''}>{money(season, r.big)}</b> / 캡 여유 + 중간 규모 예외 {money(season, r.room)}</dd>
        <dt>모두 받아들여지면</dt><dd><b className={r.payroll + r.total > r.budget ? 'bad' : ''}>{money(season, r.payroll + r.total)}</b> (캡의 {pct(r.payroll + r.total)} · 구단주가 허락하는 선 {pct(r.budget)})</dd>
        <dt>로스터</dt><dd>{c.teams[c.userTeamId!].players.length}명 (개막 때 최대 {seasonRules(season).rosterMax}명) · 제안 {r.count}건 / 낼 수 있는 수 {r.spots}</dd>
      </dl>
    </Panel>
  );
}

// 한 선수에게 낼 제안: 연봉과 연수. 낼 수 없으면 까닭을 보인다
function OfferMaker({ c, p, team, winPct, act, nameStyle, close }: { c: NbaCareer; p: NbaPlayer; team: NbaTeam; winPct: number; act: Act; nameStyle: NameStyle; close: () => void }) {
  const season = c.market!.season;
  const ask = askOf(p);
  const mine = c.market!.offers.find((o) => o.id === p.id);
  const most = maxYears(p.age);
  const [salary, setSalary] = useState(mine?.salary ?? ask);
  const [years, setYears] = useState(mine?.years ?? Math.min(most, 3));
  const others = c.market!.offers.filter((o) => o.id !== p.id);
  const problem = marketProblem(c, p, salary, others);
  const lo = Math.max(PAY.min, Math.floor(ask * 0.6 * 1000) / 1000), hi = Math.min(PAY.max, Math.max(ask * 1.5, ask + 0.02));
  const [label, tone] = appealLabel(appeal(team, winPct, p));
  const odds = marketOdds(c, p, salary);
  const presets: [string, number][] = [['요구 연봉', ask], ['최저 연봉', PAY.min], ['요구의 80%', ask * 0.8], ['요구의 120%', ask * 1.2]];
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, []); // 목록 아래쪽에서 골랐어도 보이게
  return (
    <div ref={box}>
    <Panel title={`제안: ${nameOf(p, nameStyle)}`} className="offer-maker" action={<button type="button" className="btn small ghost" onClick={close}>닫기</button>}>
      <p className="muted">{POS[p.pos]} · {p.age}세 · 종합 {ovrOf(p)} · 요구 연봉 <b>{money(season, ask)}</b> · 우리 구단의 매력 <b className={tone}>{label}</b>
        {p.career.length ? ` · 지난 소속 ${teamName(c, p.career.at(-1)!.teamId)}` : ''}</p>
      <div className="offer-fields">
        <label><span>연봉 <b>{money(season, salary)}</b> <span className="muted">(요구의 {pct(salary / ask)})</span></span>
          <input type="range" min={lo} max={hi} step={0.0005} value={Math.min(hi, Math.max(lo, salary))} onChange={(e) => setSalary(Number(e.target.value))} aria-label="연봉" />
        </label>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {presets.filter(([, v]) => v >= PAY.min && v <= PAY.max).map(([k, v]) => <button key={k} type="button" className="btn small ghost" onClick={() => setSalary(Math.max(PAY.min, v))}>{k}</button>)}
        </div>
        <label className="inline"><span>연수</span><Select options={Object.fromEntries(Array.from({ length: most }, (_, i) => [String(i + 1), `${i + 1}년`]))} value={Math.min(years, most)} onChange={(v) => setYears(Number(v))} /></label>
      </div>
      <dl className="deal-facts">
        <dt>다른 구단의 관심</dt><dd>{odds.rivals ? `${odds.rivals}곳 · 가장 높은 제안 어림 ${money(season, odds.top)}` : '제안할 만한 구단이 없다'}</dd>
        <dt>데려올 가능성</dt><dd><b className={odds.chance >= 0.6 ? 'good' : odds.chance < 0.25 ? 'bad' : ''}>약 {pct(odds.chance)}</b> <span className="muted">(시장 중에 다른 구단의 사정이 바뀌어 어림입니다)</span></dd>
      </dl>
      {problem && <p className="trade-rule"><Icon name="alert" />{PROBLEM[problem]}</p>}
      <div className="row" style={{ marginTop: 10, gap: 8 }}>
        <button className="btn primary" disabled={!!problem} onClick={() => { act('marketOffer', p.id, salary, years); close(); }}>{mine ? '제안 고치기' : '제안하기'}</button>
        {mine && <button className="btn ghost" onClick={() => { act('marketOffer', p.id, null); close(); }}>제안 거두기</button>}
      </div>
      <p className="hint" style={{ marginTop: 8 }}>{josa(nameOf(p, nameStyle), '은', '는')} 다른 구단의 제안과 견주어 고릅니다. 캡 여유가 있는 구단들은 대개 요구 연봉을 부르므로, 요구 연봉만 불러서는 여럿 가운데 하나가 됩니다. 매력이 높거나 더 넉넉히 불러야 옵니다.</p>
    </Panel>
    </div>
  );
}

// 시장이 열리지 않았을 때: 이번 오프시즌 시장의 결과, 또는 언제 열리는지
function MarketDone({ c, act, nameStyle }: { c: NbaCareer; act: Act; nameStyle: NameStyle }) {
  const m = c.market;
  const me = c.userTeamId!;
  const moves = c.offseason?.season === c.season ? c.offseason.moves : [];
  const signs = moves.filter((x) => x.kind === 'sign' && x.to === me);
  const when = c.phase === 'draft' ? '드래프트가 끝나면 FA 시장이 열립니다.' : `다음 FA 시장은 ${c.season + 1}년 여름, 드래프트가 끝나면 열립니다.`;
  if (!m?.done || m.season !== c.season) return <div className="notice"><Icon name="contract" /><span>{when}</span></div>;
  return (
    <Panel title={`${m.season} FA 시장 결과${m.delegate ? ' (프런트가 맡았다)' : ''}`}>
      {!m.delegate && (m.offers.length ? (
        <ul className="plain-list">
          {m.offers.map((o) => {
            const to = moves.find((x) => x.kind === 'sign' && x.id === o.id);
            return (
              <li key={o.id}>
                <button type="button" className="name-link" onClick={() => act('openPlayer', o.id)}>{to ? (nameStyle === 'en' && to.en ? to.en : to.name) : o.id}</button>{' '}
                <span className="muted">제안 {o.years}년 {money(m.season, o.salary)}</span>{' — '}
                {to?.to === me ? <b className="good">영입</b> : to?.to ? <span className="bad">{josa(teamName(c, to.to), '과', '와')} 계약</span> : <span className="muted">아무 데도 가지 않았다</span>}
              </li>
            );
          })}
        </ul>
      ) : <p className="muted">제안을 내지 않았습니다.</p>)}
      {signs.filter((x) => m.delegate || !m.offers.some((o) => o.id === x.id)).length > 0 && (
        <>
          <h3>{m.delegate ? '프런트가 데려온 선수' : '로스터를 채운 선수'}</h3>
          <ul className="plain-list">
            {signs.filter((x) => m.delegate || !m.offers.some((o) => o.id === x.id)).map((x) => (
              <li key={x.id}><PosBadge pos={x.pos} /> <button type="button" className="name-link" onClick={() => act('openPlayer', x.id)}>{nameStyle === 'en' && x.en ? x.en : x.name}</button> <span className="muted">{x.age}세 · 종합 {x.ovr}{x.contract ? ` · ${x.contract.years}년 ${money(m.season, x.contract.salary)}` : ''}</span></li>
            ))}
          </ul>
        </>
      )}
      <p className="hint" style={{ marginTop: 8 }}>{when}</p>
    </Panel>
  );
}
