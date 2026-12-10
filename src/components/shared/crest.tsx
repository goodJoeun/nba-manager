// 구단 문장: 구단 색 두 가지와 약칭으로 그린다 (src/game/nba/data/colors.ts).
// public/crests/에 약칭 이름의 그림(BOS.svg …)을 넣고 `npm run crests`로 목록을 만들면 그 그림을 쓴다 (scripts/assets/crests.ts)
import { useState, type CSSProperties } from 'react';
import { lookOf } from '@/game/nba/data/colors';
import crestFiles from '@/game/nba/data/crest-files.json';

const files = new Set(crestFiles as string[]);
const fileOf = (abbr: string) => [...files].find((f) => f.replace(/\.[a-z]+$/, '') === abbr);

export function Crest({ id, season, size = 32 }: { id: string; season: number; size?: number }) {
  const { abbr, colors: [main, accent] } = lookOf(id, season);
  const file = fileOf(abbr);
  const [failed, setFailed] = useState<string>();
  if (file && file !== failed) {
    return <img src={`/crests/${encodeURIComponent(file)}`} alt="" width={size} height={size} style={{ flex: 'none', objectFit: 'contain' }} onError={() => setFailed(file)} />;
  }
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true" style={{ flex: 'none' }}>
      <circle cx="18" cy="18" r="16.5" fill={main} stroke={accent} strokeWidth="2.5" />
      <circle cx="18" cy="18" r="12.6" fill="none" stroke={accent} strokeOpacity=".45" strokeWidth="1" />
      <text x="18" y="22.2" textAnchor="middle" fontSize={abbr.length > 3 ? 8.5 : 10.5} fontWeight="800" letterSpacing=".3" fill="#fff" stroke={main} strokeWidth=".4">{abbr}</text>
    </svg>
  );
}

// 구단 색을 CSS 변수로: 화면의 강조색(--club)은 흰 글씨를 올려도 읽히게 어두운 쪽 색을 쓴다
export function clubColorOf(id: string, season: number) {
  const [main, accent] = lookOf(id, season).colors;
  return luminance(main) <= 0.2 ? main : luminance(accent) <= 0.2 ? accent : '#1e293b';
}
export const clubVarsOf = (id: string, season: number) => ({ '--club': clubColorOf(id, season) }) as CSSProperties;

function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

// 경기 화면의 두 팀 색 [홈, 원정]: 구단의 어두운 쪽 색(clubColorOf). 두 색이 비슷하면(색상이 가깝거나 둘 다 무채색) 상대 팀을 다른 구단 색으로,
// 그것도 비슷하면 회청색으로 바꾼다. 코트의 선수 점과 점수 흐름에서 두 팀이 갈려 보이게
export function courtColorsOf(ids: [string, string], season: number, mySide: number): [string, string] {
  const colors = ids.map((id) => clubColorOf(id, season)) as [string, string];
  const other = 1 - mySide;
  if (!alike(colors[0], colors[1])) return colors;
  const alt = lookOf(ids[other], season).colors.find((x) => !alike(x, colors[mySide]) && luminance(x) <= 0.3);
  colors[other] = alt ?? '#475569';
  return colors;
}

function hueSat(hex: string): [number, number] {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => x / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return [0, 0];
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, d / (1 - Math.abs(max + min - 1) || 1)];
}
function alike(a: string, b: string) {
  const [ha, sa] = hueSat(a), [hb, sb] = hueSat(b);
  if (sa < 0.2 || sb < 0.2) return sa < 0.2 && sb < 0.2; // 무채색(검정·회색)끼리
  const gap = Math.abs(ha - hb);
  return Math.min(gap, 360 - gap) < 40;
}
