// 세계 고르기 (RELEASE_PLAN.md 3.4절): 새 게임을 어느 세계에서 할지 고른다.
// 기본 세계(앱에 실린 것), 무작위 세계(시드 하나로 그 자리에서 만든다), 파일에서 불러온 세계, 편집기로 고친 세계.
// 세계마다 고치기·파일로 내보내기·지우기를 할 수 있다 (기본 세계는 지울 수 없고, 고치면 새 세계로 저장된다)
import { useEffect, useRef } from 'react';
import type { Act, GameState } from '@/state/useGame';
import { Icon, usePhone } from '@/components/shared/ui';
import ReportBox from '@/components/layout/ReportBox';
import { askConfirm } from '@/components/shared/confirm';
import { seasonLabel } from '@/game/nba/calendar';
import { BRAND } from '@/platform/brand';
import { platformKind } from '@/platform';

// 세계 팩 안내에서 플랫폼마다 다른 말: 파일을 어디로 받고 어디서 고르는가
const PACK_HELP = {
  electron: { out: '저장 창이 뜹니다 (처음 위치는 문서 폴더).', pick: '열기 창에서', tip: '메모장이나 코드 편집기로 고칩니다.' },
  capacitor: { out: '공유 창이 뜨면 파일(내 파일)이나 드라이브에 저장합니다.', pick: '파일 고르기 창에서', tip: 'PC에서 고친 뒤 드라이브나 메신저로 휴대폰에 보내면 편합니다.' },
  web: { out: '브라우저의 내려받기 폴더에 저장됩니다.', pick: '파일 고르기 창에서', tip: '메모장이나 코드 편집기로 고칩니다.' },
} as const;

const KIND = { default: '기본', random: '무작위', custom: '사용자' } as const;

export default function WorldsView({ S, act }: { S: GameState; act: Act }) {
  const phone = usePhone();
  const firstRef = useRef<HTMLButtonElement>(null);
  const help = PACK_HELP[platformKind()];
  useEffect(() => { if (!phone) firstRef.current?.focus({ preventScroll: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="pick worlds">
      <header className="pick-top">
        <button className="btn ghost small pick-back" onClick={() => act('title')}><Icon name="back" />표지로</button>
        <div className="pick-brand">
          <h1>{BRAND.title}</h1>
          <span>어느 세계에서 시작할지 고르세요</span>
        </div>
      </header>

      <main className="worlds-main">
        <ul className="world-list" aria-label="세계 목록">
          {S.worlds.map((w, i) => (
            <li key={w.id} className={`world-card k-${w.kind}`}>
              <button ref={i === 0 ? firstRef : undefined} className="world-pick" disabled={!!S.busy} onClick={() => act('pickWorld', w.id)}>
                {(w.real || w.title !== KIND[w.kind] + ' 세계') && <span className="eyebrow">{KIND[w.kind]} 세계{w.real ? ' · 실제 역사' : ''}</span>}
                <b>{w.title}</b>
                <span className="muted">{seasonLabel(w.startSeason)} 시즌부터 · 구단 {w.teams}개 · 선수 {w.players}명{w.added ? ` · ${w.added}` : ''}</span>
                {w.note && <span className="hint">{w.note}</span>}
                <span className="world-go"><Icon name="next" /></span>
              </button>
              <div className="world-acts">
                <button className="btn ghost small" disabled={!!S.busy} title="구단 이름·약칭·색, 선수 이름·능력치를 고쳐 새 세계로 저장합니다" onClick={() => act('editWorld', w.id)}>고치기</button>
                <button className="btn ghost small" disabled={!!S.busy} title="세계 팩 파일(JSON)로 내보냅니다. 다른 사람과 나누거나 직접 고칠 수 있습니다" onClick={() => act('exportWorld', w.id)}>내보내기</button>
                {!w.builtin && (
                  <button className="btn ghost small" disabled={!!S.busy} onClick={() => void askConfirm(`'${w.title}' 세계를 지울까요?`, { detail: '이 세계로 시작한 세이브는 팩을 다시 불러와야 열립니다.', ok: '지우기', danger: true }).then((yes) => { if (yes) act('deleteWorld', w.id); })}>지우기</button>
                )}
              </div>
            </li>
          ))}
        </ul>

        <div className="world-new">
          <button className="btn" disabled={!!S.busy} onClick={() => act('makeWorld')}><Icon name="cross" />무작위 세계 만들기</button>
          <button className="btn" disabled={!!S.busy} onClick={() => act('importWorld')}><Icon name="inbox" />파일에서 세계 불러오기</button>
          <p className="hint">무작위 세계는 가상의 선수와 구단으로 새 리그를 만듭니다 (몇 초 걸립니다).</p>
          {/* 세계 팩을 쓰는 법: 문서(docs/PACK_FORMAT.md)를 볼 수 없는 앱 사용자에게 순서만 알린다 */}
          <details className="world-help">
            <summary>세계 팩 파일을 쓰는 법</summary>
            <ol>
              <li>기본 세계의 <b>내보내기</b>를 눌러 견본 파일(JSON)을 받습니다. {help.out}</li>
              <li>파일을 메모장 같은 편집기로 열어 구단(<code>franchises</code>)과 선수(<code>rosters</code>, <code>freeAgents</code>)를 고칩니다. 맨 위의 <code>id</code>와 <code>title</code>도 내 것으로 바꿉니다. {help.tip}</li>
              <li><b>파일에서 세계 불러오기</b>를 누르고 {help.pick} 그 파일을 고릅니다. 잘못된 곳이 있으면 어디가 틀렸는지 알려 줍니다.</li>
              <li>목록에 생긴 세계를 눌러 새 게임을 시작합니다.</li>
            </ol>
            <p>남이 만든 팩을 받았으면 3번부터 하면 됩니다. 팩 파일은 PC와 휴대폰에서 똑같이 쓸 수 있습니다. 팩은 새 게임을 시작할 때 쓰이고, 하고 있는 세이브는 바뀌지 않습니다. 이름과 능력치만 고칠 것이면 <b>고치기</b>가 더 빠릅니다.</p>
          </details>
        </div>
      </main>

      {S.busy && (
        <div className="modal-backdrop">
          <div className="modal busy-modal" role="status" aria-live="polite"><span className="spinner" aria-hidden="true" /><b>{S.busy}</b></div>
        </div>
      )}
      {S.report && <ReportBox report={S.report} onClose={() => act('dismissReport')} />}
    </div>
  );
}
