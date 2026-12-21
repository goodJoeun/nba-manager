// 단축키 (docs/USABILITY_PLAN.md 3.2절). 무엇이 어느 글쇠인지는 여기 한 곳에 적고, 설정 창의 표도 이것을 읽는다.
// 글쇠는 글자(e.key)가 아니라 자리(e.code)로 본다: 한글 입력 상태에서도 같은 글쇠가 듣는다.

// 설정 창에 보이는 표: [글쇠, 하는 일]
export const SHORTCUTS: { title: string; rows: [string, string][] }[] = [
  {
    title: '어디서나',
    rows: [
      ['Space', '다음 경기까지 진행 · 진행 중이면 멈추기'],
      ['1 ~ 9', '왼쪽 메뉴의 위에서부터 아홉 화면'],
      ['D', '다음 경기를 직접 지휘'],
      ['Esc', '열린 창 닫기'],
      ['Tab · Enter', '버튼 고르기 · 누르기'],
    ],
  },
  {
    title: '경기 화면',
    rows: [
      ['Space', '진행 · 일시정지'],
      ['1 ~ 4', '재생 속도 (느리게 · 보통 · 빠르게 · 매우 빠르게)'],
      ['T', '작전 타임'],
      ['Q · W · E', '전술 · 중계 · 자동 정지 탭'],
      ['← · →', '선수 정보 창에서 앞뒤 선수'],
    ],
  },
  {
    title: '구단 고르기',
    rows: [
      ['← ↑ ↓ →', '구단 옮겨 가기'],
      ['Enter', '구단 고르기 · 시작'],
      ['Esc', '다시 고르기'],
    ],
  },
];

// 단축키로 받아도 되는 입력이면 글쇠의 자리 이름('KeyT', 'Digit1')을, 아니면 null을 돌려준다.
// 글을 쓰는 칸에 초점이 있거나 창이 떠 있으면 듣지 않는다 (창은 제 글쇠를 따로 받는다).
export function hotkey(e: KeyboardEvent): string | null {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return null;
  if ((e.target as HTMLElement | null)?.closest?.('input, select, textarea, [contenteditable="true"]')) return null;
  if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return null;
  return e.code;
}

// 숫자 글쇠(위쪽 줄과 숫자판)의 숫자. 숫자가 아니면 0
export function digitOf(code: string): number {
  const m = /^(?:Digit|Numpad)(\d)$/.exec(code);
  return m ? Number(m[1]) : 0;
}
