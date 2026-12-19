// 받은 소식: 왼쪽은 목록(최신이 위), 오른쪽은 고른 소식. 휴대폰에서는 목록과 본문을 번갈아 보여 준다
import { useState } from 'react';
import { realEndSeason, seasonLabel } from '@/game/nba/calendar';
import type { News, NewsKind } from '@/state/news';
import type { Act } from '@/state/useGame';
import type { NbaCareer } from '@/game/nba/types';
import { Attr, BoxTable, Icon, PageTitle, PosBadge, Seg, usePhone } from '@/components/shared/ui';
import type { IconName, ViewProps } from '@/components/shared/ui';
import { teamName } from '@/game/nba/league';
import { OfferActions } from './TradeView';

const KIND_ICON: Record<NewsKind, IconName> = {
  welcome: 'inbox', game: 'ball', injury: 'cross', trade: 'squad', playoffs: 'trophy', season: 'trophy', draft: 'training', offseason: 'squad', event: 'bulb', offer: 'swap', owner: 'chart', contract: 'contract', diagnosis: 'chart', league: 'trophy',
};
const FROM: Record<NewsKind, string> = {
  welcome: '구단 프런트', game: '경기 기록원', injury: '의료진', trade: '구단 프런트', playoffs: '리그 사무국', season: '리그 사무국', draft: '스카우트', offseason: '구단 프런트', event: '코치진', offer: '구단 프런트', owner: '구단주', contract: '구단 프런트', diagnosis: '코치진', league: '리그 사무국',
};
const FILTERS = { all: '전체', game: '경기', team: '선수단', league: '리그' };
type FilterKey = keyof typeof FILTERS;
const FILTER_OF: Record<NewsKind, FilterKey> = {
  game: 'game', injury: 'team', offseason: 'team', draft: 'team', welcome: 'team', event: 'team', offer: 'team', owner: 'team', contract: 'team', diagnosis: 'team', league: 'league', trade: 'league', playoffs: 'league', season: 'league',
};

function MessageBody({ m, c, act }: { m: News; c: NbaCareer; act: Act }) {
  const mine = m.box?.find((t) => t.id === c.userTeamId);
  const opp = m.box?.find((t) => t !== mine);
  return (
    <>
      {m.kind === 'game' ? <div className={`notice ${m.won ? 'good' : 'bad'}`}>{m.summary}</div> : <p>{m.summary}</p>}
      {m.lines && m.lines.length > 0 && <ul className="lines">{m.lines.map((l, i) => <li key={i}><span>{l}</span></li>)}</ul>}
      {m.players && m.players.length > 0 && (
        <ul className="lines">
          {m.players.map((p) => (
            <li key={p.id}>
              <span><PosBadge pos={p.pos} /> <button className="name-link" onClick={() => act('openPlayer', p.id)}>{p.name}</button> <span className="muted">{p.age}세{p.note ? ` · ${p.note}` : ''}</span></span>
              <Attr v={p.ovr} />
            </li>
          ))}
        </ul>
      )}
      {mine && <><h3>{teamName(c, mine.id ?? mine.name)}</h3><BoxTable team={mine} /></>}
      {opp && <><h3>{teamName(c, opp.id ?? opp.name)}</h3><BoxTable team={opp} /></>}
      {m.kind === 'draft' && c.phase === 'draft' && (
        <p className="msg-go"><button className="btn small primary" onClick={() => act('screen', 'draft')}>드래프트로 가기</button></p>
      )}
      {m.kind === 'contract' && <p className="msg-go"><button className={`btn small ${c.phase === 'market' ? 'primary' : ''}`} onClick={() => act('screen', 'contract')}><Icon name="contract" />계약 화면으로</button></p>}
      {m.kind === 'offseason' && <p className="msg-go"><button className="btn small" onClick={() => act('screen', 'offseason')}><Icon name="cycle" />오프시즌 보기</button></p>}
      {m.kind === 'offer' && m.offerId != null && <OfferActions c={c} o={m.season === c.season ? c.offers?.find((o) => o.id === m.offerId) : undefined} act={act} />}
      {m.kind === 'trade' && <p className="msg-go"><button className="btn small" onClick={() => act('screen', 'trade')}><Icon name="swap" />트레이드 보기</button></p>}
      {m.kind === 'season' && (realEndSeason(c, m.season)
        ? <p className="msg-go"><button className="btn small primary" onClick={() => act('recordsTab', 'summary')}>결산 보기</button></p>
        : <p className="msg-go"><button className="btn small" onClick={() => act('recordsTab', 'seasons')}>기록실 보기</button></p>)}
      {m.kind === 'diagnosis' && <p className="msg-go"><button className="btn small" onClick={() => act('screen', 'squad')}><Icon name="squad" />선수단 보기</button></p>}
      {m.kind === 'league' && <p className="msg-go"><button className="btn small" onClick={() => act('screen', 'standings')}><Icon name="trophy" />순위 보기</button></p>}
      {m.kind === 'injury' && <p className="msg-go"><button className="btn small" onClick={() => act('screen', 'squad')}><Icon name="squad" />선수단 보기</button></p>}
    </>
  );
}

function MessageView({ m, c, act }: { m: News; c: NbaCareer; act: Act }) {
  return (
    <article className="msg-view">
      <button className="btn small ghost msg-back" onClick={() => act('openMessage', null)}><Icon name="back" />목록</button>
      <header className="msg-head">
        <span className="meta">{m.from ?? FROM[m.kind]} · {seasonLabel(m.season)} · {m.when}</span>
        <h2>{m.title}</h2>
      </header>
      <MessageBody m={m} c={c} act={act} />
    </article>
  );
}

export default function InboxView({ S, act }: ViewProps) {
  const phone = usePhone(); // 휴대폰: 분류 없이 최신순으로만
  const selected = S.inbox.find((m) => m.id === S.messageId) ?? null;
  const unread = S.inbox.filter((m) => m.unread).length;
  const [filter, setFilter] = useState<FilterKey>('all');
  const list = phone || filter === 'all' ? S.inbox : S.inbox.filter((m) => FILTER_OF[m.kind] === filter);
  return (
    <div className="page">
      <PageTitle title="받은 소식" sub={unread ? `읽지 않은 소식 ${unread}건` : '모두 읽었습니다'}>
        {!phone && <Seg label="소식 분류" options={FILTERS} value={filter} onChange={(v) => setFilter(v as FilterKey)} />}
        {unread > 0 && <button className="btn small" onClick={() => act('readAll')}>모두 읽음</button>}
      </PageTitle>
      <div className={`inbox ${selected ? 'has-sel' : ''}`}>
        <ul className="msg-list">
          {list.map((m) => (
            <li key={m.id} className={`${m.unread ? 'unread' : ''} ${selected?.id === m.id ? 'on' : ''}`}>
              <button type="button" className="msg-row" aria-current={selected?.id === m.id ? 'true' : undefined} onClick={() => act('openMessage', m.id)}>
                <span className={`msg-ico k-${m.kind === 'game' ? 'match' : m.kind === 'injury' ? 'injury' : m.kind === 'season' || m.kind === 'playoffs' || m.kind === 'league' ? 'competition' : 'season'}`}><Icon name={KIND_ICON[m.kind]} /></span>
                <span className="msg-text">
                  <span className="msg-top"><span className="from">{m.from ?? FROM[m.kind]}{m.unread && <span className="sr-only"> (읽지 않음)</span>}</span><span>{m.when}</span></span>
                  <b>{m.title}</b>
                  <span className="msg-sum">{m.summary}</span>
                </span>
              </button>
            </li>
          ))}
          {!list.length && <li className="empty">{S.inbox.length ? '이 분류에는 소식이 없습니다.' : '아직 받은 소식이 없습니다.'}</li>}
        </ul>
        {selected
          ? <MessageView m={selected} c={S.career} act={act} />
          : <article className="msg-view"><div className="empty">왼쪽에서 소식을 고르면 내용이 여기에 표시됩니다.</div></article>}
      </div>
    </div>
  );
}
