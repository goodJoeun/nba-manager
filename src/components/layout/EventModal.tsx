// 오늘의 결정 창: 감독이 골라야 다음 날로 넘어가는 사건(game/nba/people.ts)이 생기면 어느 화면에 있든 띄운다.
// 고르면 같은 창에서 결과를 보여 주고, '확인'으로 닫는다.
// 선수단을 살펴보고 정하고 싶으면 잠시 닫을 수 있고, '결정 필요' 버튼(또는 스페이스)으로 다시 연다.
// 고교 판 EventModal(커밋 59a5603)을 NBA 판 선수(나이·경력·로스터 자리)에 맞게 옮겼다.
import { useEffect, useRef } from 'react';
import { describeEvent, moraleLabel, moraleOf, moraleTone, outLabel, TRAITS, traitOf } from '@/game/nba/people';
import { ovrOf } from '@/game/nba/player';
import { Attr, PosBadge } from '@/components/shared/ui';
import type { Act, PlayingState } from '@/state/useGame';
import { useDialog } from '@/components/shared/dialog';
import { nameOf } from '@/components/shared/nba';

// 결정에 얽힌 선수의 지금 상태: 창을 닫고 선수단을 찾아보지 않아도 판단할 수 있게 한 줄씩 보여 준다
export function EventPeople({ S }: { S: PlayingState }) {
  const c = S.career, ev = c.event;
  if (!ev || !c.userTeamId || ev.key === 'ownerCall') return null; // 구단주의 전화는 선수의 일이 아니다
  const roster = c.teams[c.userTeamId].players;
  const rank = [...roster].sort((a, b) => ovrOf(b) - ovrOf(a));
  const people = [ev.a, ev.b].flatMap((id) => roster.filter((p) => p.id === id));
  if (!people.length) return null;
  return (
    <ul className="event-people" aria-label="관련 선수의 지금 상태">
      {people.map((p) => {
        const morale = moraleOf(p), i = rank.indexOf(p), out = outLabel(p);
        return (
          <li key={p.id}>
            <span className="ep-who"><PosBadge pos={p.pos} /><b>{nameOf(p, S.nameStyle)}</b><small>{p.age}세 · 경력 {p.exp}년 · 종합 {i + 1}위 · <span title={TRAITS[traitOf(p)].info}>{TRAITS[traitOf(p)].label}</span></small></span>
            <span className="ep-stat"><small>종합</small><Attr v={ovrOf(p)} /></span>
            <span className="ep-stat"><small>컨디션</small><b>{Math.round(p.condition)}</b></span>
            <span className="ep-stat"><small>사기</small><b className={moraleTone(morale)}>{moraleLabel(morale)}</b></span>
            {out && <span className="pill bad">{out}</span>}
          </li>
        );
      })}
    </ul>
  );
}

// 사건마다 하나씩 붙는 이름 (같은 날 같은 사건이면 같은 값)
export const eventKey = (S: PlayingState) => (S.career.event ? `${S.career.season}-${S.career.event.day}-${S.career.event.key}` : null);
// 방금 고른 사건의 결과 (그날에만)
export const resultKey = (S: PlayingState) => {
  const last = S.lastEvent;
  return last && last.season === S.career.season && last.day === S.career.dayIndex && !S.career.event ? `${last.season}-${last.day}-${last.key}-done` : null;
};

export default function EventModal({ S, act, onClose }: { S: PlayingState; act: Act; onClose: () => void }) {
  const c = S.career;
  const view = c.event ? describeEvent(c, c.event) : null;
  const last = !view && resultKey(S) ? S.lastEvent : null;
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { first.current?.focus({ preventScroll: true }); }, [view?.title, last?.title]);
  // Esc로 닫는다 (결정은 미뤄질 뿐 사라지지 않는다). Tab은 창 안에서만 돌고, 닫히면 창을 연 곳으로 초점이 돌아간다
  const box = useRef<HTMLDivElement>(null);
  useDialog(box, onClose, { open: Boolean(view || last) });
  if (!view && !last) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div ref={box} className="modal event-modal" role="dialog" aria-modal="true" aria-labelledby="event-title" tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        {view ? (
          <>
            <span className="eyebrow">오늘의 결정 · {view.from}</span>
            <h2 id="event-title">{view.title}</h2>
            <div>{view.body.map((line) => <p key={line} style={{ margin: '0 0 8px' }}>{line}</p>)}</div>
            <EventPeople S={S} />
            <div className="opts event-opts">
              {view.options.map((o, i) => (
                <button key={o.label} ref={i === 0 ? first : undefined} className="opt" onClick={() => act('eventChoice', i)}>
                  <b>{o.label}</b><span>{o.hint}</span>
                </button>
              ))}
            </div>
            <div className="row event-foot">
              <span className="hint">결정을 내려야 다음 날로 넘어갈 수 있습니다.</span>
              <button className="btn ghost small" onClick={onClose} title="선수단 등을 살펴본 뒤 '결정 필요' 버튼으로 다시 열 수 있습니다">잠시 닫기</button>
            </div>
          </>
        ) : last && (
          <>
            <span className="eyebrow">오늘의 결정 · 결과</span>
            <h2 id="event-title">{last.title}</h2>
            <p className="muted" style={{ margin: 0 }}>감독의 결정: <b>{last.chosen}</b></p>
            <ul className="lines">{last.result.map((line) => <li key={line}><span>{line}</span></li>)}</ul>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button ref={first} className="btn primary" onClick={onClose}>확인</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
