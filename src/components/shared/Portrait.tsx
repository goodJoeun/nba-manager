// 선수 사진 자리. 지금은 사진을 싣지 않아 회색 사람 모양의 기본 그림만 보여 준다 (docs/NBA_PLAN.md 16절 9번: 사진은 일단 비운다).
// src를 주면 그 이미지를 쓴다. 사용자가 사진을 올리던 기능(PortraitEditor)은 사진을 비우면서 뺐다 (커밋 d2b9d02에 있다).
import { useState } from 'react';

// 이미지가 없는 선수의 기본 그림: 회색 사람 모양
function Avatar() {
  return (
    <svg className="blank" viewBox="0 0 64 64" aria-hidden="true">
      <rect className="bg" width="64" height="64" />
      <circle cx="32" cy="25" r="12" />
      <path d="M8 64c0-15 10-23 24-23s24 8 24 23z" />
    </svg>
  );
}

export default function Portrait({ name, src, size = 48, round = false }: {
  name: string;
  src?: string; // 보여 줄 이미지 주소
  size?: number;
  round?: boolean;
}) {
  // 이미지를 불러오지 못하면(파일이 지워졌거나 깨졌으면) 기본 그림으로 돌아간다
  const [failed, setFailed] = useState<string | null>(null);
  const show = src && src !== failed ? src : null;
  return (
    <span className={`portrait ${round ? 'round' : ''}`} style={{ width: size, height: size }}>
      {show
        ? <img src={show} alt={`${name} 이미지`} loading="lazy" decoding="async" onError={() => setFailed(show)} />
        : <Avatar />}
    </span>
  );
}
