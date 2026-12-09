// 처음 하는 감독을 위한 화면 안내: 버튼·메뉴를 하나씩 비추며 짧은 설명 창을 띄운다.
// 새 게임의 부임 첫날에 한 번 저절로 뜨고, 메뉴(휴대폰은 머리띠의 ? 버튼)에서 언제든 다시 볼 수 있다.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const DONE_KEY = 'nba-manager-tutorial-done';
export const tutorialDone = () => { try { return localStorage.getItem(DONE_KEY) === '1'; } catch { return true; } };
const markDone = () => { try { localStorage.setItem(DONE_KEY, '1'); } catch { /* 저장 실패는 무시한다 */ } };

type Step = {
  target?: string; // 비출 요소 (CSS 선택자). 없거나 화면에 보이지 않으면 가운데에 띄운다
  title: string;
  body: string;
  optional?: boolean; // 대상이 이 화면 크기에 없으면 건너뛴다 (휴대폰에는 없는 메뉴 등)
};

const STEPS = (team: string, years: number): Step[] => [
  { title: `${team} 감독 부임을 환영합니다`, body: `${years}년 동안 팀을 맡아 전국 제패에 도전합니다. 화면의 주요 버튼을 하나씩 짚어 드릴게요. 언제든 "건너뛰기"로 닫을 수 있습니다.` },
  { target: '[data-tour="date"]', title: '오늘 날짜', body: '몇 년차 며칠째인지, 지금이 어떤 시기(훈련 기간·대회 기간)인지 보여 줍니다.' },
  { target: '[data-tour="next"]', title: '다음 경기', body: '다음 경기까지 며칠 남았는지 알려 줍니다. 경기 날에는 상대 학교 이름이 나옵니다.', optional: true },
  { target: '[data-tour="continue"]', title: '계속 — 하루 보내기', body: '정해 둔 훈련을 하고 다음 날로 넘어갑니다. 경기 날이면 "경기 준비"로, 결정할 일이 있으면 "결정 필요"로 바뀝니다. 단축키는 스페이스입니다.' },
  { target: '[data-tour="auto"]', title: '다음 경기까지', body: 'AI 코치에게 훈련을 맡기고 다음 경기일까지 한 번에 넘어갑니다. 바쁠 때 쓰세요. AI 코치는 무리하지 않아 강하게 훈련하지 않고 메뉴도 날마다 바꾸므로, 직접 짜는 것보다 덜 큽니다.', optional: true },
  { target: '[data-tour="inbox"]', title: '받은 소식', body: '코치 보고, 경기 결과, 선수 소식이 쌓입니다. 읽지 않은 소식은 숫자로 표시됩니다.' },
  { target: '[data-tour="squad"]', title: '선수단', body: '선수들의 능력치·컨디션·성격을 확인합니다. 이름을 누르면 선수 카드가 열립니다.' },
  { target: '[data-tour="tactics"]', title: '전술', body: '선발 다섯 명과 공격·수비 방식을 정합니다. 처음에는 코치 추천을 그대로 써도 됩니다.' },
  { target: '[data-tour="training"]', title: '훈련', body: '팀 훈련 메뉴와 강도, 선수별 개인 훈련을 고릅니다. 컨디션이 떨어지면 쉬어 가세요.' },
  { target: '[data-tour="comp"]', title: '대회', body: '지금 치르는 대회의 대진과 순위를 봅니다. 현 예선을 넘어 전국 대회까지 올라가야 합니다.', optional: true },
  { target: '[data-tour="more"]', title: '더보기', body: '대회 대진·순위, 일정, 다른 학교, 리더보드, 기록은 여기에 모여 있습니다. 현 예선을 넘어 전국 대회까지 올라가야 합니다.', optional: true },
  { target: '[data-tour="exit"]', title: '표지로 나가기', body: '게임은 하루가 지날 때마다 저절로 저장됩니다. 여기서 나가도 표지에서 이어 할 수 있습니다.', optional: true },
  { target: '[data-tour="guide"]', title: '안내 다시 보기', body: '이 안내는 여기에서 언제든 다시 볼 수 있습니다. 이제 "계속"을 눌러 첫날을 보내 보세요!' },
];

const PAD = 6; // 비추는 칸이 대상보다 이만큼 넓다
const GAP = 12; // 설명 창과 대상 사이

// 같은 표시가 넓은 화면용·휴대폰용으로 둘 있을 수 있다: 화면에 실제로 보이는 쪽을 고른다
function findVisible(selector: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(selector)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden') return el;
  }
  return null;
}

type Box = { top: number; left: number; width: number; height: number };

export default function Tutorial({ team, years, onClose }: { team: string; years: number; onClose: () => void }) {
  // 화면에 대상이 없는 단계는 미리 빼 둔다 (휴대폰에는 '다음 경기' 표시나 '표지로 나가기'가 없다)
  // 처음 그릴 때는 머리띠·메뉴가 아직 화면에 없으므로, 그려진 뒤(layout effect)에 고른다
  const [steps, setSteps] = useState(() => STEPS(team, years));
  useLayoutEffect(() => { setSteps(STEPS(team, years).filter((s) => !s.optional || !s.target || findVisible(s.target))); }, [team, years]);
  const [i, setI] = useState(0);
  const [hole, setHole] = useState<Box | null>(null);
  const [card, setCard] = useState<{ top: number; left: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const step = steps[Math.min(i, steps.length - 1)];
  const last = i === steps.length - 1;

  const finish = useCallback(() => { markDone(); onClose(); }, [onClose]);
  const go = useCallback((d: number) => setI((k) => Math.min(steps.length - 1, Math.max(0, k + d))), [steps.length]);

  // 대상의 자리를 재어 비추는 칸과 설명 창의 위치를 정한다. 창 크기가 바뀌거나 스크롤하면 다시 잰다
  const place = useCallback(() => {
    const el = step.target ? findVisible(step.target) : null;
    const cw = cardRef.current?.offsetWidth ?? 340;
    const ch = cardRef.current?.offsetHeight ?? 180;
    const vw = window.innerWidth, vh = window.innerHeight;
    if (!el) {
      setHole(null);
      setCard({ top: Math.max(16, (vh - ch) / 2), left: Math.max(16, (vw - cw) / 2) });
      return;
    }
    const r = el.getBoundingClientRect();
    const box = { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 };
    setHole(box);
    // 아래에 자리가 있으면 아래, 없으면 위, 둘 다 없으면(왼쪽 메뉴처럼 긴 대상) 오른쪽에 둔다
    const below = box.top + box.height + GAP;
    const above = box.top - GAP - ch;
    let top: number, left: number;
    if (below + ch <= vh - 16) { top = below; left = box.left + box.width / 2 - cw / 2; }
    else if (above >= 16) { top = above; left = box.left + box.width / 2 - cw / 2; }
    else { top = box.top + box.height / 2 - ch / 2; left = box.left + box.width + GAP; }
    // 메뉴 항목처럼 왼쪽에 붙은 대상은 설명 창을 오른쪽에 둔다 (메뉴를 가리지 않게)
    if (r.left < 260 && r.width < 260 && r.height < 80 && box.left + box.width + GAP + cw <= vw - 16 && el.closest('.sidebar')) {
      top = box.top + box.height / 2 - ch / 2; left = box.left + box.width + GAP;
    }
    setCard({
      top: Math.min(Math.max(16, top), vh - ch - 16),
      left: Math.min(Math.max(16, left), vw - cw - 16),
    });
  }, [step]);

  useLayoutEffect(() => {
    const el = step.target ? findVisible(step.target) : null;
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    place();
  }, [place, step]);
  useEffect(() => {
    let raf = 0;
    const again = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(place); };
    window.addEventListener('resize', again);
    window.addEventListener('scroll', again, true);
    const ro = new ResizeObserver(again);
    if (cardRef.current) ro.observe(cardRef.current);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', again); window.removeEventListener('scroll', again, true); ro.disconnect(); };
  }, [place]);

  useEffect(() => { nextRef.current?.focus({ preventScroll: true }); }, [i]);
  // 키보드: → / Enter 다음, ← 이전, Esc 건너뛰기
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); finish(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); if (last) finish(); else go(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
      else if (e.code === 'Space') e.stopPropagation(); // 안내 중에는 스페이스로 하루가 넘어가지 않게
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [finish, go, last]);

  return (
    <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body">
      {/* 뒤쪽 화면은 누를 수 없게 막는다. 비추는 칸은 그림자로 주변을 어둡게 한다 */}
      <div className="tour-block" />
      {hole
        ? <div key={i} className="tour-hole" style={hole} />
        : <div className="tour-dim" />}
      <div ref={cardRef} className="tour-card" style={card ?? { visibility: 'hidden' }}>
        <div className="tour-top">
          <span className="eyebrow">안내 {i + 1} / {steps.length}</span>
          <button className="tour-skip" onClick={finish}>건너뛰기</button>
        </div>
        <h2 id="tour-title">{step.title}</h2>
        <p id="tour-body">{step.body}</p>
        <div className="tour-foot">
          <div className="tour-dots" aria-hidden="true">
            {steps.map((_, k) => <i key={k} className={k === i ? 'on' : k < i ? 'done' : ''} />)}
          </div>
          {i > 0 && <button className="btn ghost small" onClick={() => go(-1)}>이전</button>}
          <button ref={nextRef} className="btn primary small" onClick={() => (last ? finish() : go(1))}>{last ? '시작하기' : '다음'}</button>
        </div>
      </div>
    </div>
  );
}
