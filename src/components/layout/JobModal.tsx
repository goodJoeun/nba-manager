// 해임된 감독에게 온 다른 구단의 제안 (owner.ts jobOffers, league.ts takeJob). 한 곳을 맡거나 감독 생활을 끝낸다.
// 고르기 전에는 오프시즌이 열리지 않는다. 잠시 닫고 다른 화면을 볼 수 있고, 아래쪽의 '새 구단 고르기'로 다시 연다
import { useEffect, useRef, useState } from 'react';
import { teamName, teamStrength } from '@/game/nba/league';
import { GOAL_LABEL, goalFor, RESULT } from '@/game/nba/owner';
import { ovrOf } from '@/game/nba/player';
import type { Act, PlayingState } from '@/state/useGame';
import { useDialog } from '@/components/shared/dialog';
import { Crest, clubVarsOf } from '@/components/shared/crest';
import { nameOf } from '@/components/shared/nba';
import { Attr } from '@/components/shared/ui';

export const jobKey = (S: PlayingState) => (S.career.jobs ? `jobs-${S.career.jobs.season}` : null);

export default function JobModal({ S, act, onClose }: { S: PlayingState; act: Act; onClose: () => void }) {
  const c = S.career;
  const jobs = c.jobs;
  const [quit, setQuit] = useState(false);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { first.current?.focus({ preventScroll: true }); }, []);
  const box = useRef<HTMLDivElement>(null);
  useDialog(box, onClose, { open: Boolean(jobs) });
  if (!jobs) return null;
  const last = c.history.at(-1);
  const review = c.reviews?.at(-1);
  const powers = Object.values(c.teams).map(teamStrength);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div ref={box} className="modal event-modal job-modal" role="dialog" aria-modal="true" aria-labelledby="job-title" tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <span className="eyebrow">시즌 결산 · {teamName(c, jobs.from)} 구단주</span>
        <h2 id="job-title">해임되었습니다</h2>
        <p style={{ margin: '0 0 8px' }}>
          {review && <>목표는 {GOAL_LABEL[review.goal]}, 결과는 {RESULT[review.result]}({review.wins}승 {review.losses}패)였습니다. 구단주의 신임이 바닥났습니다. </>}
          다른 구단 {jobs.offers.length}곳이 감독 자리를 제안했습니다. 고른 구단의 감독으로 이번 드래프트부터 맡고, 신임은 50에서 다시 시작합니다.
        </p>
        <div className="job-list">
          {jobs.offers.map((id, i) => {
            const t = c.teams[id];
            const line = last?.standings.find((x) => x.teamId === id);
            const power = teamStrength(t);
            const rank = powers.filter((x) => x > power).length + 1;
            const top = [...t.players].sort((a, b) => ovrOf(b) - ovrOf(a)).slice(0, 3);
            return (
              <div key={id} className="job-card" style={clubVarsOf(id, c.season)}>
                <Crest id={id} season={c.season} size={44} />
                <div className="job-body">
                  <b>{teamName(c, id)}</b>
                  <span className="muted">{line ? `지난 시즌 ${line.wins}승 ${line.losses}패 · ` : ''}전력 리그 {rank}위 · 구단 수준 {Math.round(t.prestige)}</span>
                  <span className="muted">{top.map((p) => `${nameOf(p, S.nameStyle)} (${ovrOf(p)})`).join(', ')}</span>
                  <span>구단주의 기대: {GOAL_LABEL[goalFor(c, id).tier]} <span className="faint">(지금 전력으로 본 것)</span></span>
                </div>
                <Attr v={Math.round(power)} />
                <button ref={i === 0 ? first : undefined} className="btn primary small" onClick={() => act('chooseJob', id)}>맡는다</button>
              </div>
            );
          })}
        </div>
        <div className="row event-foot">
          {quit ? (
            <>
              <span className="hint">감독 생활을 끝내면 이 게임은 이어 할 수 없고 기록만 볼 수 있습니다.</span>
              <span className="row" style={{ gap: 8 }}>
                <button className="btn ghost small" onClick={() => setQuit(false)}>취소</button>
                <button className="btn small" onClick={() => act('chooseJob', null)}>끝낸다</button>
              </span>
            </>
          ) : (
            <>
              <button className="btn ghost small" onClick={() => setQuit(true)}>감독 생활 끝내기</button>
              <button className="btn ghost small" onClick={onClose} title="다른 화면을 살펴본 뒤 아래쪽의 '새 구단 고르기'로 다시 열 수 있습니다">잠시 닫기</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
