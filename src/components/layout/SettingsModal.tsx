// 설정 창 (docs/USABILITY_PLAN.md 3.2절): 건너뛸 때 멈출 일, 소리, 단축키 표, 그리고 Steam 판의 전체 화면과 끝내기.
// 넓은 화면의 왼쪽 메뉴와 표지, 휴대폰의 '더보기', 건너뛰기가 멈춘 까닭을 알리는 줄에서 연다.
// 휴대폰에는 단축키가 없고 소리는 '더보기'에 있어 멈출 일만 보인다.
import { useEffect, useState } from 'react';
import { ModalBox, usePhone } from '@/components/shared/ui';
import { SHORTCUTS } from '@/components/shared/keys';
import { exitApp, platformKind } from '@/platform';
import { SKIP_STOPS } from '@/game/nba/pause';
import type { Act, GameState } from '@/state/useGame';
import { SoundButton } from '../Soundtrack';

export default function SettingsModal({ S, act, onClose }: { S: GameState; act: Act; onClose: () => void }) {
  const phone = usePhone();
  const steam = platformKind() === 'electron';
  const [full, setFull] = useState(false);
  const [quitting, setQuitting] = useState(false); // '게임 끝내기'를 한 번 누른 뒤: 다시 묻는다
  // 지금 전체 화면인지: F11로 바꿨을 수도 있어 창을 열 때 다시 본다
  useEffect(() => { setFull(Boolean(document.fullscreenElement) || window.innerHeight >= screen.height); }, []);
  const toggleFull = async () => {
    const next = await window.hoopNative?.fullscreen?.(!full);
    if (typeof next === 'boolean') setFull(next);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <ModalBox className="modal settings-modal" labelledBy="set-title" onClose={onClose}>
        <header className="set-head">
          <h2 id="set-title">설정</h2>
          <button className="btn small" data-autofocus="" onClick={onClose}>닫기</button>
        </header>

        <section className="set-sec">
          <h3>건너뛸 때 멈출 일</h3>
          <p className="hint">&apos;일주일&apos;이나 &apos;끝까지&apos;로 건너뛸 때만 따릅니다. &apos;다음 경기&apos;로 갈 때는 모두 알립니다.</p>
          <div className="set-stops">
            {SKIP_STOPS.map((x) => (
              <label className="toggle" key={x.key}>
                <input type="checkbox" checked={S.stops[x.key]} onChange={() => act('toggleStop', x.key)} />
                <span><b>{x.label}</b>{!S.stops[x.key] && <small>{x.off}</small>}</span>
              </label>
            ))}
          </div>
        </section>

        {!phone && <section className="set-sec">
          <h3>소리</h3>
          <div className="set-row">
            <span>플레이리스트와 배경음악·효과음 크기</span>
            <SoundButton place="controls" />
          </div>
        </section>}

        {steam && (
          <section className="set-sec">
            <h3>화면</h3>
            <div className="set-row">
              <span>전체 화면 <kbd className="key">F11</kbd></span>
              <button className="btn" aria-pressed={full} onClick={() => void toggleFull()}>{full ? '창으로 보기' : '전체 화면으로 보기'}</button>
            </div>
          </section>
        )}

        {!phone && <section className="set-sec">
          <h3>단축키</h3>
          <p className="hint">글을 쓰는 칸에 초점이 있거나 창이 떠 있을 때는 듣지 않습니다. 한글 입력 상태에서도 같은 글쇠로 듣습니다.</p>
          <div className="set-keys">
            {SHORTCUTS.map((g) => (
              <div key={g.title}>
                <h4>{g.title}</h4>
                <dl>
                  {g.rows.map(([k, what]) => (
                    <div key={k}><dt><kbd className="key">{k}</kbd></dt><dd>{what}</dd></div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        </section>}

        {steam && (
          <section className="set-sec">
            <h3>끝내기</h3>
            <div className="set-row">
              <span>{quitting ? '게임을 끝낼까요? 지금까지의 진행은 저장되어 있습니다.' : '게임은 자동으로 저장됩니다.'}</span>
              {quitting ? (
                <span className="row">
                  <button className="btn" onClick={() => setQuitting(false)}>취소</button>
                  <button className="btn primary" onClick={() => void exitApp()}>끝내기</button>
                </span>
              ) : <button className="btn" onClick={() => setQuitting(true)}>게임 끝내기</button>}
            </div>
          </section>
        )}
      </ModalBox>
    </div>
  );
}
