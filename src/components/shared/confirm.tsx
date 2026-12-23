'use client';

// 게임의 확인 창: window.confirm 대신 쓴다 (시스템 창은 게임 화면과 모양이 다르고, 앱에서는 주소가 제목으로 뜬다).
// askConfirm은 어디서든 부를 수 있고, 창은 ConfirmHost가 그린다 (Game.tsx에 하나 둔다).
// Esc와 안드로이드의 뒤로 가기, 창 밖을 누르는 것은 '취소'다 (dialog.ts, platform listenBack).
import { useEffect, useState } from 'react';
import { ModalBox } from './ui';

type Ask = { text: string; detail?: string; ok: string; danger: boolean; done: (yes: boolean) => void };
let show: ((a: Ask | null) => void) | null = null;
let open: Ask | null = null;

// ok: 확인 버튼의 글. danger: 되돌릴 수 없는 일이면 버튼을 붉게 하고 초점을 '취소'에 둔다
export function askConfirm(text: string, { detail, ok = '확인', danger = false }: { detail?: string; ok?: string; danger?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    if (!show) { resolve(window.confirm(detail ? `${text}\n${detail}` : text)); return; } // 창을 그릴 곳이 아직 없다
    open?.done(false); // 먼저 떠 있던 물음은 취소로 친다
    open = { text, detail, ok, danger, done: resolve };
    show(open);
  });
}

export function ConfirmHost() {
  const [ask, setAsk] = useState<Ask | null>(null);
  useEffect(() => {
    show = setAsk;
    return () => { show = null; open?.done(false); open = null; };
  }, []);
  if (!ask) return null;
  const answer = (yes: boolean) => { if (open === ask) open = null; setAsk(null); ask.done(yes); };
  return (
    <div className="modal-backdrop confirm-backdrop" onClick={() => answer(false)}>
      <ModalBox className="modal confirm-modal" labelledBy="confirm-title" role="alertdialog" onClose={() => answer(false)}>
        <h2 id="confirm-title">{ask.text}</h2>
        {ask.detail && <p className="muted">{ask.detail}</p>}
        <div className="modal-acts">
          <button className="btn ghost" data-autofocus={ask.danger ? '' : undefined} onClick={() => answer(false)}>취소</button>
          <button className={`btn ${ask.danger ? 'danger' : 'primary'}`} data-autofocus={ask.danger ? undefined : ''} onClick={() => answer(true)}>{ask.ok}</button>
        </div>
      </ModalBox>
    </div>
  );
}
