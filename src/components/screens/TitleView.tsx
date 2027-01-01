// 표지: 게임을 켜면 가장 먼저 보이는 화면. 이어하기, 새로 시작, 불러오기를 고른다.
import { SoundButton } from '../Soundtrack';
import { useEffect, useRef, useState } from 'react';
import { SLOTS } from '@/state/useGame';
import type { Act, GameState } from '@/state/useGame';
import { Icon, usePhone } from '@/components/shared/ui';
import { Crest, clubVarsOf } from '@/components/shared/crest';
import { seasonLabel } from '@/game/nba/calendar';
import { useDialog } from '@/components/shared/dialog';
import FeedbackModal from '@/components/layout/FeedbackModal';
import { BENCH } from '@/platform/target';
import { BRAND } from '@/platform/brand';
import { platformKind } from '@/platform';
import ReportBox from '@/components/layout/ReportBox';
import SettingsModal from '@/components/layout/SettingsModal';
import { askConfirm } from '@/components/shared/confirm';

export default function TitleView({ S, act }: { S: GameState; act: Act }) {
  const phone = usePhone();
  const last = S.lastSlot ? S.slots[S.lastSlot - 1] : null;
  const saved = S.slots.filter(Boolean).length;
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState(false); // 의견·버그 보내기 창
  const [settings, setSettings] = useState(false); // 설정 창 (단축키, 전체 화면, 끝내기)
  // 켜자마자 엔터로 바로 고를 수 있게 첫 메뉴에 초점을 둔다 (키보드가 없는 휴대폰에서는 두지 않는다)
  const firstRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (!phone) firstRef.current?.focus({ preventScroll: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // 세이브 칸 창은 Esc로도 닫는다. 휴대폰에서는 화면을 덮는 창이라 Tab을 안에 가둔다 (넓은 화면에서는 메뉴 아래에 펼쳐질 뿐이다)
  const slotsBox = useRef<HTMLDivElement>(null);
  useDialog(slotsBox, () => setOpen(false), { open, trap: phone });

  // 휴대폰에서는 버튼 설명을 한 줄로 짧게 쓴다
  const lastSub = !last ? ''
    : !phone ? `${last.slot}번 칸 · ${last.team} · ${last.when}`
      : last.done ? `${last.team} · 시즌 종료`
        : `${last.team} · ${seasonLabel(last.season)} · ${last.when.split(' · ')[0]}`;
  const newSub = !S.slot ? (phone ? '세이브 칸이 모두 찼습니다' : '세이브 칸이 모두 찼습니다 · 저장 목록에서 칸을 지워야 합니다')
    : !phone ? `세계와 구단을 골라 운영합니다 · ${S.slot}번 칸에 저장`
      : last ? '' : '세계와 구단을 골라 운영합니다';

  return (
    <div className="cover">
      <div className="cover-art" aria-hidden="true" />

      <SoundButton place="cover" />
      <div className="cover-inner">
        <h1 className="cover-title"><span className="ct-logo">{BRAND.title.split(' ').map((word, i) => <span key={i}>{i > 0 && ' '}{word}</span>)}</span> <span className="ct-sub">{BRAND.sub}</span></h1>

        <nav className="cover-menu" aria-label="시작 메뉴">
          {last && (
            <button ref={firstRef} className="cover-item main" style={clubVarsOf(last.teamId, last.season, last.look)} onClick={() => act('load', last.slot)}>
              <span className="ci-crest"><Crest id={last.teamId} season={last.season} size={38} look={last.look} /></span>
              <b>{last.done ? '기록 보기' : '이어하기'}</b>
              <span className="ci-sub">{lastSub}</span>
              <span className="ci-go"><Icon name="next" /></span>
            </button>
          )}
          <button ref={last ? undefined : firstRef} className={`cover-item ${last ? '' : 'main'}`} onClick={() => act('newGame')}>
            <b>새로 시작</b>
            {newSub && <span className="ci-sub">{newSub}</span>}
            {!last && <span className="ci-go"><Icon name="next" /></span>}
          </button>
          <button className="cover-item" aria-expanded={open} onClick={() => setOpen(!open)}>
            {/* 불러오기만이 아니라 칸을 지우고 파일로 옮기는 곳이기도 해서 '저장 목록'이라 부른다 */}
            <b>저장 목록</b>
            <span className="ci-sub">{phone ? `${saved}/${SLOTS.length}칸 사용` : `${saved}/${SLOTS.length}칸 사용 · 불러오기, 지우기, 파일로 옮기기`}</span>
          </button>
          {open && (
            // 넓은 화면에서는 메뉴 아래에 펼치고, 휴대폰에서는 아래에서 올라오는 창으로 띄운다
            <div className="cover-sheet" onClick={() => setOpen(false)}>
              <div ref={slotsBox} className="cover-slots" role={phone ? 'dialog' : 'group'} aria-modal={phone ? true : undefined} aria-label="저장 목록" tabIndex={-1} onClick={(e) => e.stopPropagation()}>
                <div className="cover-sheet-h m-only">
                  <b>저장 목록</b>
                  <button className="btn ghost small" onClick={() => setOpen(false)}>닫기</button>
                </div>
                {SLOTS.map((n, i) => {
                  const s = S.slots[i];
                  return s ? (
                    <div key={n} className="slot" style={clubVarsOf(s.teamId, s.season, s.look)}>
                      <Crest id={s.teamId} season={s.season} size={34} look={s.look} />
                      <div className="slot-body"><small>{n}번 칸{s.world ? ` · ${s.world}` : ''}</small><b>{s.team}</b><span>{s.when}</span></div>
                      <div className="slot-acts">
                        <button className="btn primary small" onClick={() => act('load', n)}>{s.done ? '기록 보기' : '이어 하기'}</button>
                        <button className="btn ghost small" title="다른 기기에서 이어 하도록 파일로 내보냅니다" onClick={() => act('exportSave', n)}>내보내기</button>
                        <button className="btn ghost small" onClick={() => void askConfirm(`${n}번 칸의 게임을 지울까요?`, { detail: '되돌릴 수 없습니다.', ok: '지우기', danger: true }).then((yes) => { if (yes) act('deleteSlot', n); })}>지우기</button>
                      </div>
                    </div>
                  ) : (
                    <div key={n} className="slot empty"><div className="slot-body"><small>{n}번 칸</small><b>빈 칸</b><span>새로 시작하면 여기에 저장됩니다</span></div>
                      <div className="slot-acts"><button className="btn ghost small" onClick={() => act('importSave', n)}>파일에서 불러오기</button></div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </nav>

        <footer className="cover-foot">
          <span className="hide-phone">Tab으로 고르고 Enter로 결정 · </span>게임은 {platformKind() === 'web' ? '이 브라우저' : '이 기기'}에 자동으로 저장됩니다 · <button type="button" className="cover-link" aria-haspopup="dialog" onClick={() => setFeedback(true)}>의견·버그 보내기</button>
          <span className="hide-phone"> · <button type="button" className="cover-link" aria-haspopup="dialog" onClick={() => setSettings(true)}>설정 · 단축키</button></span>
          {BENCH && <> · <a className="cover-link" href="?bench">성능 재기</a></>}
        </footer>
      </div>
      {S.report && <ReportBox report={S.report} onClose={() => act('dismissReport')} />}
      {settings && <SettingsModal S={S} act={act} onClose={() => setSettings(false)} />}
      {feedback && <FeedbackModal context={[['화면', '표지'], ['저장된 게임', `${saved}개`]]} onClose={() => setFeedback(false)} />}
    </div>
  );
}
