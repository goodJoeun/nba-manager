// 화면 틀: 위쪽 구단 머리띠(날짜·다음 경기·진행 버튼)와 왼쪽 메뉴. 휴대폰에서는 진행 버튼과 메뉴를 화면 아래에 고정한다.
// 직접 지휘하는 경기 중(S.match)에는 메뉴와 진행 버튼을 감추고 경기 화면만 둔다 (경기 화면이 제 조작 버튼을 가진다)
import { SoundButton } from '../Soundtrack';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { whenOf } from '@/game/nba/calendar';
import { teamName } from '@/game/nba/league';
import { lookOf } from '@/game/world/world';
import type { NbaCareer } from '@/game/nba/types';
import { myPick } from '@/state/useGame';
import type { ScreenKey, SimTarget } from '@/state/useGame';
import { Attr, Icon, usePhone } from '@/components/shared/ui';
import { Crest, clubVarsOf } from '@/components/shared/crest';
import { useDialog } from '@/components/shared/dialog';
import EventModal, { eventKey, resultKey } from './EventModal';
import JobModal, { jobKey } from './JobModal';
import FeedbackModal from './FeedbackModal';
import SettingsModal from './SettingsModal';
import { digitOf, hotkey } from '@/components/shared/keys';
import ReportBox from './ReportBox';
import Tutorial, { tutorialDone } from './Tutorial';
import type { IconName, ViewProps } from '@/components/shared/ui';
import { nextGameOf, teamPower, userTeam } from '@/components/shared/nba';

const NAV: { key: ScreenKey; label: string; icon: IconName }[] = [
  { key: 'home', label: '홈', icon: 'home' },
  { key: 'inbox', label: '받은 소식', icon: 'inbox' },
  { key: 'squad', label: '선수단', icon: 'squad' },
  { key: 'tactics', label: '전술·훈련', icon: 'tactics' },
  { key: 'schedule', label: '일정', icon: 'calendar' },
  { key: 'standings', label: '순위·플레이오프', icon: 'trophy' },
  { key: 'draft', label: '드래프트', icon: 'training' },
  { key: 'trade', label: '트레이드', icon: 'swap' },
  { key: 'contract', label: '계약·FA', icon: 'contract' },
  { key: 'offseason', label: '오프시즌', icon: 'cycle' },
  { key: 'teams', label: '구단', icon: 'school' },
  { key: 'leaders', label: '리그 리더', icon: 'chart' },
  { key: 'records', label: '기록실', icon: 'records' },
];

// 휴대폰 화면의 아래쪽 탭: 자주 쓰는 네 곳과 '더보기'. 받은 소식은 머리띠의 아이콘으로 연다
const TAB_KEYS: ScreenKey[] = ['home', 'squad', 'schedule', 'standings'];
const TABS = NAV.filter((n) => TAB_KEYS.includes(n.key));
const MORE: { key: ScreenKey; note: string }[] = [
  { key: 'tactics', note: '선발, 공격·수비 전술과 훈련 강도' },
  { key: 'draft', note: '드래프트 대상자와 지명' },
  { key: 'trade', note: '다른 구단에 트레이드 제안' },
  { key: 'contract', note: '연봉표·재계약·FA 시장' },
  { key: 'offseason', note: '은퇴·재계약·이적·방출' },
  { key: 'teams', note: '리그의 구단과 로스터' },
  { key: 'leaders', note: '선수별 기록 순위' },
  { key: 'records', note: '역대 우승·수상·드래프트' },
];
const MORE_KEYS = MORE.map((x) => x.key);

function MoreSheet({ current, onPick, onFeedback, onExit, onClose }: { current: ScreenKey | null; onPick: (key: ScreenKey) => void; onFeedback: () => void; onExit: () => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useDialog(box, onClose);
  return (
    <div className="more-backdrop" onClick={onClose}>
      <div ref={box} className="more-sheet" role="dialog" aria-modal="true" aria-label="더보기 메뉴" onClick={(e) => e.stopPropagation()}>
        <div className="more-h">
          <b>더보기</b>
          <button className="btn ghost small" onClick={onClose}>닫기</button>
        </div>
        <nav className="more-list" aria-label="더보기 메뉴">
          {MORE.map(({ key, note }) => {
            const n = NAV.find((x) => x.key === key)!;
            const on = current === key;
            return (
              <button key={key} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined} data-autofocus={on ? '' : undefined} onClick={() => onPick(key)}>
                <Icon name={n.icon} />
                <span><b>{n.label}</b><small>{note}</small></span>
                {on ? <i className="pill club">지금 화면</i> : <Icon name="next" />}
              </button>
            );
          })}
          <SoundButton place="more" />
          <button onClick={onFeedback}>
            <Icon name="send" />
            <span><b>의견·버그 보내기</b><small>개선 의견이나 버그를 메일로 알려 주세요</small></span>
            <Icon name="next" />
          </button>
          <button data-tour="exit" onClick={onExit}>
            <Icon name="back" />
            <span><b>표지로 나가기</b><small>지금 게임은 그대로 저장됩니다</small></span>
            <Icon name="next" />
          </button>
        </nav>
      </div>
    </div>
  );
}

// 진행 버튼들: 지금 단계에서 할 수 있는 것
// short: 휴대폰의 좁은 버튼에 적을 둘째 줄
function simButtons(c: NbaCareer): { target: SimTarget; label: string; sub: string; short?: string; main?: boolean }[] {
  if (c.finished || c.jobs || c.phase === 'draft' || c.phase === 'market') return [];
  const next = nextGameOf(c);
  if (c.phase === 'regular') {
    return [
      { target: 'nextGame', label: '다음 경기', sub: next ? `결과만 · ${next.label}` : '남은 경기 없음', short: next?.short, main: true },
      { target: 'week', label: '일주일', sub: '7일을 보낸다' },
      { target: 'regularEnd', label: '정규 시즌 끝까지', sub: '플레이오프가 열리면 멈춘다' },
    ];
  }
  const alive = !!next;
  return [
    alive ? { target: 'nextGame', label: '다음 경기', sub: `결과만 · ${next!.label}`, short: next!.short, main: true } : { target: 'day', label: '하루', sub: '다른 구단의 경기를 본다', main: true },
    { target: 'playoffsEnd', label: '시즌 끝까지', sub: '파이널이 끝나면 드래프트나 FA 시장에서 멈춘다' },
  ];
}

function AdvanceSheet({ options, onPick, onClose }: {
  options: ReturnType<typeof simButtons>;
  onPick: (target: SimTarget) => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useDialog(box, onClose);
  return (
    <div className="more-backdrop" onClick={onClose}>
      <div ref={box} className="more-sheet advance-sheet" role="dialog" aria-modal="true" aria-label="기간 진행" onClick={(e) => e.stopPropagation()}>
        <div className="more-h"><b>기간 진행</b><button className="btn ghost small" onClick={onClose}>닫기</button></div>
        <div className="more-list">
          {options.map(({ target, label, sub }) => (
            <button key={target} onClick={() => onPick(target)}>
              <Icon name="calendar" /><span><b>{label}</b><small>{sub}</small></span><Icon name="next" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function Shell({ S, act, children }: ViewProps & { children: ReactNode }) {
  const appRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const inMatch = Boolean(S.match);
  useLayoutEffect(() => {
    const header = headerRef.current, app = appRef.current;
    if (!header || !app) return;
    const update = () => {
      app.style.setProperty('--header-h', `${header.offsetHeight}px`);
      app.style.setProperty('--dock-h', `${dockRef.current?.offsetHeight ?? 0}px`);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(header);
    if (dockRef.current) ro.observe(dockRef.current);
    return () => ro.disconnect();
  }, [inMatch]);
  useLayoutEffect(() => { window.scrollTo(0, 0); }, [S.screen, S.teamId, S.messageId, inMatch]);

  const [advanceOpen, setAdvanceOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // 화면 안내: 새 게임의 개막 전에 한 번 저절로 뜬다
  const [tour, setTour] = useState(() => S.career.history.length === 0 && S.career.dayIndex === 0 && S.career.phase === 'regular' && !tutorialDone());
  // 오늘의 결정 창 (사건): 닫으면 그 사건은 '결정 필요' 버튼으로 다시 연다
  const [closed, setClosed] = useState<string | null>(null);
  const popupKey = eventKey(S) ?? jobKey(S) ?? resultKey(S); // 해임된 뒤의 제안도 같은 자리에 뜬다
  const popup = Boolean(popupKey) && closed !== popupKey && !inMatch;

  // 스페이스: 다음 경기까지, 경기 중이면 진행·일시정지 (입력 칸이나 버튼에 초점이 있으면 건드리지 않는다)
  const onSpace = useRef<() => void>(() => {});
  const c = S.career;
  const buttons = simButtons(c);
  onSpace.current = () => {
    if (S.match) {
      if (!S.match.game.finished) act(S.match.playing ? 'pause' : 'play');
      return;
    }
    if (advanceOpen || moreOpen || feedbackOpen || settingsOpen || tour || S.playerId || popup) return;
    if (S.sim) act('stopSim');
    else if (c.event || c.jobs) setClosed(null);
    else if (myPick(c)) act('screen', 'draft');
    else if (c.phase === 'market') act('screen', 'contract');
    else if (buttons[0]) act('sim', buttons[0].target);
  };
  // 숫자 1~9: 왼쪽 메뉴의 위에서부터 아홉 화면. D: 다음 경기를 직접 지휘. 경기 중의 글쇠는 경기 화면이 받는다 (MatchView)
  const canCommand = !S.sim && !c.finished && !c.jobs && !c.event && c.phase !== 'draft' && c.phase !== 'market' && Boolean(nextGameOf(c));
  const onHotkey = useRef<(code: string) => boolean>(() => false);
  onHotkey.current = (code) => {
    if (S.match || advanceOpen || moreOpen || feedbackOpen || settingsOpen || tour || S.playerId || popup) return false;
    const n = digitOf(code);
    if (n >= 1 && n <= 9) { act('screen', NAV[n - 1].key); return true; }
    if (code === 'KeyD' && canCommand) { act('command'); return true; }
    return false;
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space') {
        const code = hotkey(e);
        if (code && onHotkey.current(code)) e.preventDefault();
        return;
      }
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement | null)?.closest?.('input, select, textarea, button, a, summary, [role="button"], [role="dialog"]')) return;
      e.preventDefault();
      onSpace.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const phone = usePhone();
  useEffect(() => {
    if (!phone || inMatch) setAdvanceOpen(false);
  }, [phone, inMatch]);
  const team = userTeam(c);
  const name = teamName(c, team.id);
  const when = whenOf(c);
  const unread = S.inbox.filter((m) => m.unread).length;
  const rec = c.standings[team.id];
  const next = nextGameOf(c);
  const screenName = NAV.find((n) => n.key === S.screen)?.label ?? S.screen;
  const feedbackContext: [string, string][] = [
    ['구단', name], ['날짜', `${when.title} · ${when.sub}`], ['화면', screenName], ['세이브 칸', S.slot ? `${S.slot}번` : '없음'],
  ];

  const actions = S.sim ? (
    <button className="btn continue alert" onClick={() => act('stopSim')} title="단축키: 스페이스">
      <span className="c-main">멈추기<Icon name="cross" /></span>
      <small>{S.sim.days}일째 진행 중 · {when.title}</small>
    </button>
  ) : c.phase === 'draft' ? (
    <button className={`btn continue ${myPick(c) ? 'alert' : ''}`} onClick={() => act('screen', 'draft')}>
      <span className="c-main">드래프트<Icon name="next" /></span>
      <small>{myPick(c) ? '우리 차례입니다' : '지명이 진행 중입니다'}</small>
    </button>
  ) : c.phase === 'market' ? (
    <button className="btn continue alert" onClick={() => act('screen', 'contract')}>
      <span className="c-main">FA 시장<Icon name="next" /></span>
      <small>제안을 내고 시장을 열면 새 시즌으로 갑니다</small>
    </button>
  ) : c.jobs ? (
    <button className="btn continue alert" onClick={() => setClosed(null)}>
      <span className="c-main">새 구단 고르기<Icon name="next" /></span>
      <small>고르기 전에는 오프시즌이 열리지 않습니다</small>
    </button>
  ) : c.event ? (
    <button className="btn continue alert" onClick={() => setClosed(null)} title="단축키: 스페이스">
      <span className="c-main">결정 필요<Icon name="next" /></span>
      <small>고르기 전에는 다음 날로 넘어가지 않습니다</small>
    </button>
  ) : c.finished ? (c.ended === 'quit' ? null : (
    <button className="btn continue" onClick={() => act('continueGame')}>
      <span className="c-main">이어서 하기<Icon name="next" /></span>
      <small>{c.lastSeason + 1}년 드래프트부터 이 세계가 만든 선수들</small>
    </button>
  )) : (
    <>
      {phone ? (
        <button className="btn ghost advance-btn" aria-haspopup="dialog" aria-expanded={advanceOpen} onClick={() => setAdvanceOpen(true)}>기간 진행</button>
      ) : buttons.slice(1).map((b) => (
        <button key={b.target} className="btn ghost" title={b.sub} onClick={() => act('sim', b.target)}>{b.label}</button>
      ))}
      {next && (
        <button
          className="btn command-btn"
          data-tour="command"
          title={next.inDays === 0 ? '오늘 경기를 경기장에서 직접 지휘합니다. 1쿼터를 시작하기 전에는 홈으로 돌아올 수 있습니다' : `경기 날(${next.inDays}일 뒤)까지 보낸 뒤 그 경기를 직접 지휘합니다`}
          onClick={() => act('command')}
        >
          <Icon name="ball" />직접 지휘<kbd className="key">D</kbd>
        </button>
      )}
      {buttons[0] && (
        <button className="btn continue" data-tour="continue" onClick={() => act('sim', buttons[0].target)} title="단축키: 스페이스">
          <span className="c-main">{phone && next ? '결과만' : buttons[0].label}<Icon name="next" /><kbd className="key">Space</kbd></span>
          <small>{phone ? buttons[0].short ?? buttons[0].sub : buttons[0].sub}</small>
        </button>
      )}
    </>
  );

  return (
    <div ref={appRef} className={`app ${inMatch ? 'in-match' : ''}`} style={clubVarsOf(team.id, c.season)}>
      <header ref={headerRef} className="app-header">
        <div className="club">
          <Crest id={team.id} season={c.season} size={34} />
          <div><b>{phone ? lookOf(team.id, c.season).abbr : name}</b><span>{rec ? `${rec.w}승 ${rec.l}패` : ''}</span></div>
        </div>
        <div className="hdr-date" data-tour="date">
          <b>{when.title}</b>
          <span>{when.sub}</span>
        </div>
        <div className="spacer" />
        {inMatch && <SoundButton place="match" />}
        {inMatch && <span className="pill live">{S.match!.game.finished ? '경기 종료' : S.match!.possessions > 0 || S.match!.feed.length > 0 ? '경기 중' : '경기 전'}</span>}
        {!inMatch && !phone && next && !S.sim && <div className="next-chip" data-tour="next"><span>다음 경기</span><b>{next.label}</b></div>}
        {!inMatch && !phone && <div className="hdr-act">{actions}</div>}
        {!inMatch && <button className="hdr-inbox hdr-guide m-only" data-tour="guide" aria-label="화면 안내 다시 보기" onClick={() => setTour(true)}><Icon name="help" /></button>}
        {!inMatch && (
          <button className={`hdr-inbox m-only ${S.screen === 'inbox' ? 'on' : ''}`} data-tour="inbox" aria-label={unread ? `받은 소식, 읽지 않은 소식 ${unread}건` : '받은 소식'} onClick={() => act('screen', 'inbox')}>
            <Icon name="inbox" />
            {unread > 0 && <i className="badge">{unread > 9 ? '9+' : unread}</i>}
          </button>
        )}
      </header>

      {!inMatch && <nav className="sidebar" aria-label="메뉴">
        <div className="side-club">
          <Crest id={team.id} season={c.season} size={46} />
          <div><b>{name}</b><span>{rec ? `${rec.w}승 ${rec.l}패` : ''} · <span className="nowrap">구단 수준 {Math.round(team.prestige)}</span></span></div>
        </div>
        {NAV.map((n, i) => (
          <button key={n.key} data-tour={n.key} className={`nav-item ${n.key === 'teams' ? 'sep' : ''} ${S.screen === n.key && !S.teamId ? 'on' : ''}`} onClick={() => act('screen', n.key)}>
            <Icon name={n.icon} />{n.label}
            {i < 9 && <kbd className="key">{i + 1}</kbd>}
            {n.key === 'inbox' && unread > 0 && <span className="badge">{unread}</span>}
            {n.key === 'draft' && myPick(c) && <span className="badge">!</span>}
            {n.key === 'contract' && c.phase === 'market' && <span className="badge">!</span>}
          </button>
        ))}
        <div className="side-foot">
          <div className="row"><span>팀 전력</span><Attr v={Math.round(teamPower(team))} /></div>
        </div>
        <button className="nav-item nav-guide nav-settings" aria-haspopup="dialog" onClick={() => setSettingsOpen(true)}><Icon name="settings" />설정 · 단축키</button>
        <button className="nav-item nav-tour" data-tour="guide" onClick={() => setTour(true)}><Icon name="help" />화면 안내 보기</button>
        <button className="nav-item nav-feedback" aria-haspopup="dialog" onClick={() => setFeedbackOpen(true)}><Icon name="send" />의견·버그 보내기</button>
        <button className="nav-item nav-reset" data-tour="exit" title="지금 게임은 그대로 저장됩니다" onClick={() => act('menu')}><Icon name="back" />표지로 나가기</button>
      </nav>}

      {!inMatch && <div ref={dockRef} className="dock">
        {phone && actions && <div className="dock-act">{actions}</div>}
        <nav className="tabbar" aria-label="아래쪽 메뉴">
          {TABS.map((n) => (
            <button key={n.key} data-tour={n.key} aria-current={S.screen === n.key && !S.teamId ? 'page' : undefined} className={S.screen === n.key && !S.teamId ? 'on' : ''} onClick={() => act('screen', n.key)}>
              <Icon name={n.icon} /><span>{n.key === 'standings' ? '순위' : n.label}</span>
            </button>
          ))}
          <button data-tour="more" className={MORE_KEYS.includes(S.screen) ? 'on' : ''} aria-haspopup="dialog" aria-expanded={moreOpen} onClick={() => setMoreOpen(true)}>
            <Icon name="more" /><span>더보기</span>
          </button>
        </nav>
      </div>}

      <div className="content">
        {S.notice && (
          <div className="day-note" role="status">
            <Icon name="alert" /><b>{S.notice}</b><span className="spacer" />
            <button className="btn ghost small" onClick={() => act('dismissNotice')}>닫기</button>
          </div>
        )}
        {/* 결과만 보고 넘긴 경기의 요약 한 줄 (useGame simulate). 경기 화면과 받은 소식의 그 경기 글에서는 뺀다 */}
        {S.result && !inMatch && !(S.screen === 'inbox' && S.messageId === S.result.id) && (
          <div className={`day-note game-note ${S.result.won == null ? '' : S.result.won ? 'won' : 'lost'}`} role="status">
            <Icon name="ball" /><b>{S.result.text}</b>{S.result.detail && <span className="muted">{S.result.detail}</span>}<span className="spacer" />
            {S.result.id != null && <button className="btn ghost small" onClick={() => { const id = S.result!.id!; act('screen', 'inbox'); act('openMessage', id); }}>경기 소식</button>}
            <button className="btn ghost small" onClick={() => act('dismissResult')}>닫기</button>
          </div>
        )}
        {children}
      </div>
      {advanceOpen && !inMatch && (
        <AdvanceSheet options={buttons.slice(1)} onClose={() => setAdvanceOpen(false)}
          onPick={(target) => { setAdvanceOpen(false); act('sim', target); }} />
      )}
      {moreOpen && !inMatch && (
        <MoreSheet
          current={S.screen}
          onClose={() => setMoreOpen(false)}
          onPick={(key) => { setMoreOpen(false); act('screen', key); }}
          onFeedback={() => { setMoreOpen(false); setFeedbackOpen(true); }}
          onExit={() => act('menu')}
        />
      )}
      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
      {feedbackOpen && <FeedbackModal context={feedbackContext} onClose={() => setFeedbackOpen(false)} />}
      {tour && !inMatch && <Tutorial team={name} onClose={() => setTour(false)} />}
      {popup && !tour && (popupKey === jobKey(S) ? <JobModal S={S} act={act} onClose={() => setClosed(popupKey)} /> : <EventModal S={S} act={act} onClose={() => setClosed(popupKey)} />)}
      {/* 우리 구단의 플레이오프 시리즈가 끝났다 (useGame runDay) */}
      {S.report && !inMatch && !tour && <ReportBox report={S.report} onClose={() => act('dismissReport')} />}
    </div>
  );
}
