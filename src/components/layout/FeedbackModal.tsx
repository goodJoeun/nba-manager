// 의견·버그 보내기: 플레이어가 개선 의견이나 버그를 만든 사람에게 메일로 알린다.
// 이 게임에는 서버에서 메일을 보내는 수단이 없다. 그래서 mailto: 링크로 플레이어의 메일 앱을 열어 받는 주소·제목·본문을 채워 두고,
// 보내기는 메일 앱에서 플레이어가 직접 누른다. 메일 앱이 없는 기기를 위해 받는 주소를 보여 주고 '내용 복사'로 본문을 복사해 가게 한다.
// 버그 제보에는 지금 게임 상태(구단·날짜·화면·기기)와 기기 안에 남긴 최근 오류(platform/errors)를 덧붙인다. 이름·주소 같은 개인정보는 넣지 않는다.
// 앱(Capacitor)의 WebView에서 mailto: 링크는 Capacitor가 메일 앱의 인텐트로 넘긴다. Steam 판은 셸(electron/main.cjs)이 운영체제에 넘긴다.
import { useState } from 'react';
import { ModalBox, Seg } from '@/components/shared/ui';
import { BRAND } from '@/platform/brand';
import { platformKind } from '@/platform';
import { clearErrors, errorLines, readErrors } from '@/platform/errors';

export const FEEDBACK_TO = 'euny_sky11@naver.com';
const GAME = BRAND.title;

type Kind = 'idea' | 'bug' | 'etc';
const KINDS: Record<Kind, string> = { idea: '개선 의견', bug: '버그 제보', etc: '기타' };
const PLACEHOLDER: Record<Kind, string> = {
  idea: '바뀌었으면 하는 점, 있었으면 하는 기능을 적어 주세요',
  bug: '무엇을 했을 때 어떤 일이 생겼는지, 원래는 어떻게 되어야 하는지 적어 주세요',
  etc: '하고 싶은 말을 자유롭게 적어 주세요',
};
// 메일 앱이나 브라우저에 따라 이보다 긴 mailto: 주소는 본문이 잘리거나 열리지 않는다
const MAILTO_SAFE = 1900;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// 창을 실수로 닫아도 쓰던 글이 남아 있게 한다 (보내기나 복사를 한 뒤 닫으면 비운다)
const EMPTY = { kind: 'idea' as Kind, title: '', body: '', email: '', attach: null as boolean | null };
let draft = { ...EMPTY };

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 클립보드 API를 못 쓰는 곳(http, 오래된 브라우저)에서는 숨긴 입력 칸에 넣어 복사한다
    const active = document.activeElement as HTMLElement | null;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    active?.focus({ preventScroll: true });
    return ok;
  }
}

// context: 버그 제보에 덧붙일 게임 상태 [항목, 값] (구단·날짜·화면 이름 등)
export default function FeedbackModal({ context, onClose }: { context: [string, string][]; onClose: () => void }) {
  const [kind, setKind] = useState<Kind>(draft.kind);
  const [title, setTitle] = useState(draft.title);
  const [body, setBody] = useState(draft.body);
  const [email, setEmail] = useState(draft.email);
  const [attachPick, setAttach] = useState<boolean | null>(draft.attach);
  const [status, setStatus] = useState('');
  const [used, setUsed] = useState(false); // 메일 앱을 열었거나 내용을 복사했다
  draft = { kind, title, body, email, attach: attachPick };

  const attach = attachPick ?? kind === 'bug'; // 따로 고르지 않았으면 버그 제보에만 덧붙인다
  const env: [string, string][] = typeof window === 'undefined' ? [] : [
    ['브라우저', navigator.userAgent],
    ['화면 크기', `${window.innerWidth}x${window.innerHeight} (배율 ${window.devicePixelRatio})`],
    ['언어', navigator.language],
    ['판', `${BRAND.version} (${platformKind()})`],
  ];
  const errors = typeof window === 'undefined' ? [] : errorLines(readErrors());
  const state = [...context, ...env];

  const text = body.trim();
  const mail = email.trim();
  const badMail = mail !== '' && !EMAIL.test(mail);
  const ready = text !== '' && !badMail;
  const head = title.trim() || text.split('\n')[0].slice(0, 30);
  const subject = `[${GAME} · ${KINDS[kind]}] ${head}`;
  const lines = [
    `종류: ${KINDS[kind]}`,
    ...(mail ? [`답장 받을 메일: ${mail}`] : []),
    '',
    text,
    ...(attach ? ['', '---- 게임 상태 (자동으로 덧붙임) ----', ...state.map(([k, v]) => `${k}: ${v}`)] : []),
    ...(attach && errors.length ? ['', `---- 최근 오류 ${errors.length}개 (기기 안에 남긴 것) ----`, ...errors] : []),
  ];
  const content = lines.join('\n');
  // 메일 주소의 줄바꿈은 CRLF로 적는다 (RFC 6068)
  const mailto = `mailto:${FEEDBACK_TO}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(content.replace(/\r?\n/g, '\r\n'))}`;
  const long = mailto.length > MAILTO_SAFE;

  const close = () => {
    if (used) { draft = { ...EMPTY }; if (attach && errors.length) clearErrors(); }
    onClose();
  };
  const copy = async (what: string, done: string) => {
    const ok = await copyText(what);
    setStatus(ok ? done : '복사하지 못했습니다. 내용을 직접 골라 복사해 주세요.');
    if (ok && what !== FEEDBACK_TO) setUsed(true);
  };

  return (
    <div className="modal-backdrop" onClick={close}>
      <ModalBox className="modal feedback-modal" labelledBy="fb-title" onClose={close}>
        <span className="eyebrow">만든 사람에게 메일 보내기</span>
        <h2 id="fb-title">의견·버그 보내기</h2>
        <p className="hint">게임을 하며 불편했던 점, 바랐던 기능, 이상하게 동작한 곳을 알려 주세요. 보내기를 누르면 메일 앱이 열리고, 메일 앱에서 보내야 전달됩니다.</p>

        <div className="fb-field">
          <span>종류</span>
          <Seg options={KINDS} value={kind} onChange={(k) => setKind(k as Kind)} label="보낼 내용의 종류" />
        </div>
        <label className="fb-field">
          <span>제목 <small>비워 두면 내용의 첫 줄을 씁니다</small></span>
          <input type="text" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder={kind === 'bug' ? '예: 경기 중 교체가 안 됩니다' : '한 줄로 요약해 주세요'} />
        </label>
        <label className="fb-field">
          <span>내용 <small>필수</small></span>
          <textarea value={body} rows={6} onChange={(e) => setBody(e.target.value)} placeholder={PLACEHOLDER[kind]} />
        </label>
        <label className="fb-field">
          <span>답장 받을 메일 <small>선택 · 답장이 필요할 때만 적어 주세요</small></span>
          <input type="email" value={email} maxLength={120} autoComplete="email" onChange={(e) => setEmail(e.target.value)} placeholder="example@email.com" aria-invalid={badMail || undefined} />
          {badMail && <small className="bad">메일 주소 형식이 맞지 않습니다</small>}
        </label>

        <div className="fb-state">
          <label className="toggle">
            <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} />
            지금 게임 상태 덧붙이기 <span className="muted">(구단·날짜·화면·기기 정보와 최근 오류, 개인정보 없음)</span>
          </label>
          {attach && (
            <details>
              <summary>덧붙일 내용 보기</summary>
              <ul>{state.map(([k, v]) => <li key={k}><b>{k}</b> {v}</li>)}</ul>
              {errors.length > 0 && <><b>최근 오류 {errors.length}개</b><ul>{errors.map((l, i) => <li key={i}>{l}</li>)}</ul></>}
            </details>
          )}
        </div>

        <div className="fb-to">
          <span>받는 주소</span>
          <b>{FEEDBACK_TO}</b>
          <button type="button" className="btn ghost small" onClick={() => copy(FEEDBACK_TO, '받는 주소를 복사했습니다.')}>주소 복사</button>
        </div>
        {long && <p className="hint warn-text">내용이 길어 메일 앱에 따라 본문이 잘릴 수 있습니다. 잘리면 &apos;내용 복사&apos;로 붙여 넣어 주세요.</p>}
        <p className="hint fb-status" role="status">{status}</p>

        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn ghost" onClick={close}>닫기</button>
          <button type="button" className="btn" disabled={!ready} onClick={() => copy(`받는 주소: ${FEEDBACK_TO}\n제목: ${subject}\n\n${content}`, '제목과 내용을 복사했습니다. 메일에 붙여 넣어 위 주소로 보내 주세요.')}>내용 복사</button>
          {ready
            ? <a className="btn primary" href={mailto} onClick={() => { setUsed(true); setStatus('메일 앱을 열었습니다. 메일 앱에서 보내기를 눌러야 전달됩니다. 열리지 않으면 내용 복사를 눌러 위 주소로 보내 주세요.'); }}>메일 앱으로 보내기</a>
            : <button type="button" className="btn primary" disabled title="내용을 적어야 보낼 수 있습니다">메일 앱으로 보내기</button>}
        </div>
      </ModalBox>
    </div>
  );
}
