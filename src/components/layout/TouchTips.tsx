'use client';

// 마우스를 올려야 보이는 설명(title)을 다른 길로도 보인다.
// 터치 화면: 설명이 달린 글자·표시를 누르면 화면 아래에 잠깐 띄운다.
// 키보드 (docs/USABILITY_PLAN.md 3.3절 P7): Tab으로 초점이 간 곳(또는 그것을 감싼 곳)에 설명이 있으면 초점이 있는 동안 띄운다.
//   표 머리글과 표 밖의 설명은 Tab이 멈추게 한다. 줄마다 되풀이되는 것(포지션, 표의 칸)은 멈추지 않는다
import { useEffect, useState } from 'react';

const SHOW_MS = 4500;
const ACTIVE = 'button, a, select, input, textarea, label, summary';
// Tab이 멈출 설명: 스스로 누를 수 있는 것, 표의 줄 안, 목록의 줄, 포지션 표시, 경기 화면은 뺀다
const tipStops = () => [...document.querySelectorAll<HTMLElement>('[title]:not([tabindex])')]
  .filter((el) => !el.closest(`${ACTIVE}, tbody, .bench-row, .match`) && !el.matches('li, .pos, .stars') && !el.querySelector(ACTIVE));

export default function TouchTips() {
  const [tip, setTip] = useState<{ text: string; kbd: boolean } | null>(null);

  useEffect(() => {
    const touch = window.matchMedia('(hover: none), (max-width: 860px)').matches;
    let timer = 0;
    const onClick = (e: MouseEvent) => {
      if (!touch) { setTip(null); return; }
      const el = (e.target as Element | null)?.closest?.('[title]');
      const text = el?.getAttribute('title');
      window.clearTimeout(timer);
      // 누르면 바로 동작하는 버튼·입력은 건너뛴다 (그 동작이 설명을 대신한다)
      if (!el || !text || el.closest(ACTIVE)) { setTip(null); return; }
      setTip({ text, kbd: false });
      timer = window.setTimeout(() => setTip(null), SHOW_MS);
    };
    // Tab을 누르는 순간, 지금 화면의 설명들에 초점이 갈 수 있게 해 둔다 (화면이 바뀌면 새 요소에 다시 붙인다)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      for (const el of tipStops()) { el.tabIndex = 0; el.dataset.tipStop = ''; }
    };
    const onFocus = (e: FocusEvent) => {
      const at = e.target as Element | null;
      if (!at?.matches?.(':focus-visible')) return;
      const text = at.closest('[title]')?.getAttribute('title');
      window.clearTimeout(timer);
      setTip(text ? { text, kbd: true } : null);
    };
    const onBlur = () => setTip((t) => (t?.kbd ? null : t));
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', onBlur);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', onBlur);
      window.clearTimeout(timer);
    };
  }, []);

  return tip ? <div className={`touch-tip ${tip.kbd ? 'kbd' : ''}`} role="status">{tip.text}</div> : null;
}
