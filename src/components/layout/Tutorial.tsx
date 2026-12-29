// 처음 하는 감독을 위한 화면 안내: 버튼·메뉴를 하나씩 비추며 짧은 설명 창을 띄운다.
// 새 게임의 개막 전날에 한 번 저절로 뜨고, 메뉴(휴대폰은 머리띠의 ? 버튼)에서 언제든 다시 볼 수 있다.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { seasonLabel } from '@/game/nba/calendar';
import { realUntil, startSeasonOf } from '@/game/world/world';
import { PAUSE } from '@/game/nba/pause';
import { usePhone } from '@/components/shared/ui';
import { josa } from '@/components/shared/nba';

const DONE_KEY = 'nba-manager-tutorial-done';
export const tutorialDone = () => { try { return localStorage.getItem(DONE_KEY) === '1'; } catch { return true; } };
const markDone = () => { try { localStorage.setItem(DONE_KEY, '1'); } catch { /* 저장 실패는 무시한다 */ } };

type Step = {
  target?: string; // 비출 요소 (CSS 선택자). 없거나 화면에 보이지 않으면 가운데에 띄운다
  title: string;
  body: string;
  optional?: boolean; // 대상이 이 화면 크기에 없으면 건너뛴다 (휴대폰에는 없는 메뉴 등)
  center?: boolean; // optional이어도 대상이 없으면 건너뛰지 않고 가운데에 띄운다 (휴대폰에서 '더보기' 안에 든 메뉴의 중요한 설명)
};

// phone: 휴대폰 배치 (키보드 단축키를 말하지 않는다). real: 첫 드래프트들이 팩에 실린 실제 선수다 (실제 팩. 가상 세계는 생성 유망주)
interface StepOpts { team: string; season: string; phone: boolean; real: boolean }
const STEPS = ({ team, season, phone, real }: StepOpts): Step[] => [
  { title: `${josa(team, "을", "를")} 맡았습니다`, body: `${season} 시즌부터 구단을 운영합니다. 화면의 주요 버튼을 하나씩 짚어 드릴게요. 언제든 "건너뛰기"로 닫을 수 있습니다.` },
  { target: '[data-tour="date"]', title: '오늘 날짜', body: '시즌과 날짜, 지금이 정규 시즌·플레이오프·드래프트 가운데 어디인지 보여 줍니다.' },
  { target: '[data-tour="next"]', title: '다음 경기', body: '우리 구단의 다음 경기 날짜와 상대입니다.', optional: true },
  { target: '[data-tour="continue"]', title: '다음 경기까지', body: `${phone ? '“직접 지휘”로 경기를 진행하거나 “결과만”으로 바로 결과를 봅니다. 여러 경기를 넘길 때는 “기간 진행”을 누르세요.' : '우리 구단의 다음 경기까지 날을 보냅니다. 단축키는 스페이스입니다.'} "일주일", "정규 시즌 끝까지"로 여러 날을 한꺼번에 보낼 수도 있습니다. 플레이오프가 열리거나, 드래프트에서 우리 차례가 오거나, 주축이 ${PAUSE.injuryDays}일 넘게 다치거나, 트레이드 마감 전 마지막 날이 되면 멈춥니다. 선수단에 감독이 결정할 일이 생기면(면담 요청, 통증, 지각 …) 멈추고 "결정 필요"로 바뀝니다.` },
  { target: '[data-tour="inbox"]', title: '받은 소식', body: '경기 결과와 박스스코어, 부상, 트레이드, 시즌 결산이 쌓입니다. 읽지 않은 소식은 숫자로 표시됩니다.' },
  { target: '[data-tour="squad"]', title: '선수단', body: '선수들의 종합·계약·이번 시즌 기록을 봅니다. 이름을 누르면 선수 정보가 열립니다.' },
  { target: '[data-tour="tactics"]', title: '전술·훈련', body: '선발 다섯과 그 다섯의 공 쓰임, 공격·수비 방식과 공격 템포, 훈련 강도를 정합니다. 처음에는 코치진에게 맡겨도 됩니다.', optional: true },
  { target: '[data-tour="standings"]', title: '순위·플레이오프', body: '콘퍼런스 순위와 플레이오프 대진을 봅니다.' },
  { target: '[data-tour="draft"]', title: '드래프트', body: real
    ? '파이널이 끝나면 드래프트가 열립니다. 실제 역사의 선수들이 나오지만, 누가 몇 순위로 뽑힐지는 이 세계의 성적과 스카우트의 눈이 정합니다.'
    : '파이널이 끝나면 드래프트가 열립니다. 해마다 새 유망주들이 나오고, 지명 순서는 이 세계의 성적이 정합니다. 우리 스카우트의 평가와 리그의 평판을 견줘 고릅니다.', optional: true, center: true },
  { target: '[data-tour="more"]', title: '더보기', body: '전술·훈련, 드래프트, 트레이드, 오프시즌, 다른 구단, 리그 리더, 기록실은 여기에 모여 있습니다.', optional: true },
  { target: '[data-tour="exit"]', title: '표지로 나가기', body: '게임은 날을 보낼 때마다 저절로 저장됩니다. 여기서 나가도 표지에서 이어 할 수 있습니다.', optional: true },
  { target: '[data-tour="guide"]', title: '안내 다시 보기', body: '이 안내는 여기에서 언제든 다시 볼 수 있습니다. 이제 개막전을 치러 보세요!' },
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

export default function Tutorial({ team, onClose }: { team: string; onClose: () => void }) {
  // 화면에 대상이 없는 단계는 미리 빼 둔다 (휴대폰에는 '다음 경기' 표시나 '표지로 나가기'가 없다)
  // 처음 그릴 때는 머리띠·메뉴가 아직 화면에 없으므로, 그려진 뒤(layout effect)에 고른다
  const phone = usePhone();
  const opts = { team, season: seasonLabel(startSeasonOf()), phone, real: realUntil() > startSeasonOf() };
  const [steps, setSteps] = useState(() => STEPS(opts));
  useLayoutEffect(() => { setSteps(STEPS(opts).filter((s) => !s.optional || !s.target || s.center || findVisible(s.target))); }, [team, phone]); // eslint-disable-line react-hooks/exhaustive-deps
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
