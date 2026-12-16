// 가상 세계의 구단 30개 (RELEASE_PLAN.md 4.1절 '구단'). 연고지는 실제 도시 이름을 쓰되 구단 별칭·색은 새로 지었다.
// 창단·이전·디비전 재편의 연표는 없다 (콘퍼런스 둘·디비전 여섯). 구단 수준(tradition)이 명문과 신생의 차이를 만든다.
import type { Conference, Division, FranchiseSpec } from '../nba/types.ts';

const T = (id: string, cityKr: string, cityEn: string, kr: string, en: string, conference: Conference, division: Division, tradition: number, main: string, accent: string): FranchiseSpec => ({
  id, city: { kr: cityKr, en: cityEn }, name: { kr, en }, conference, division, from: 0, tradition, look: { abbr: id, colors: [main, accent] },
});

// from은 세계의 시작 시즌으로 채운다 (world.ts generateWorld)
export const VIRTUAL_FRANCHISES: FranchiseSpec[] = [
  // 동부 · 애틀랜틱
  T('BOS', '보스턴', 'Boston', '타이즈', 'Tides', 'east', 'atlantic', 82, '#1B365D', '#2BB3B1'),
  T('NYC', '뉴욕', 'New York', '엠파이어', 'Empire', 'east', 'atlantic', 86, '#2E2A6B', '#E8B321'),
  T('PHL', '필라델피아', 'Philadelphia', '리버티', 'Liberty', 'east', 'atlantic', 70, '#8C1D2F', '#C9A86A'),
  T('TOR', '토론토', 'Toronto', '노스맨', 'Northmen', 'east', 'atlantic', 58, '#0F4C3A', '#D9D9D9'),
  T('BAL', '볼티모어', 'Baltimore', '아이언클래즈', 'Ironclads', 'east', 'atlantic', 42, '#3D3D3D', '#F2A900'),
  // 동부 · 센트럴
  T('CHI', '시카고', 'Chicago', '게일스', 'Gales', 'east', 'central', 76, '#0B3D91', '#9BD3F2'),
  T('DET', '디트로이트', 'Detroit', '모터스', 'Motors', 'east', 'central', 62, '#4A4A4A', '#F47A20'),
  T('CLE', '클리블랜드', 'Cleveland', '파운드리', 'Foundry', 'east', 'central', 54, '#5C2E1F', '#E8833A'),
  T('IND', '인디애나폴리스', 'Indianapolis', '레이서스', 'Racers', 'east', 'central', 52, '#2D6A4F', '#F2C14E'),
  T('PIT', '피츠버그', 'Pittsburgh', '포지', 'Forge', 'east', 'central', 44, '#1F2A44', '#E85D04'),
  // 동부 · 사우스이스트
  T('ATL', '애틀랜타', 'Atlanta', '파이어버즈', 'Firebirds', 'east', 'southeast', 56, '#9E1B32', '#FF8C42'),
  T('MIA', '마이애미', 'Miami', '서지', 'Surge', 'east', 'southeast', 66, '#00A6A6', '#FF5DA2'),
  T('CHA', '샬럿', 'Charlotte', '모나크스', 'Monarchs', 'east', 'southeast', 46, '#4B2E83', '#F4C430'),
  T('ORL', '올랜도', 'Orlando', '코메츠', 'Comets', 'east', 'southeast', 48, '#1C4E80', '#FFD166'),
  T('WAS', '워싱턴', 'Washington', '센티널스', 'Sentinels', 'east', 'southeast', 55, '#2F4858', '#F26419'),
  // 서부 · 노스웨스트
  T('SEA', '시애틀', 'Seattle', '에버그린스', 'Evergreens', 'west', 'northwest', 60, '#1E5631', '#A4DE02'),
  T('POR', '포틀랜드', 'Portland', '럼버잭스', 'Lumberjacks', 'west', 'northwest', 57, '#6B3E26', '#C9DB6B'),
  T('DEN', '덴버', 'Denver', '피크스', 'Peaks', 'west', 'northwest', 53, '#2B4162', '#B9D6F2'),
  T('SLC', '솔트레이크', 'Salt Lake', '서밋', 'Summit', 'west', 'northwest', 50, '#5B2A86', '#E0E0E0'),
  T('VAN', '밴쿠버', 'Vancouver', '오카스', 'Orcas', 'west', 'northwest', 43, '#0A2239', '#53A2BE'),
  // 서부 · 퍼시픽
  T('LAX', '로스앤젤레스', 'Los Angeles', '스타스', 'Stars', 'west', 'pacific', 84, '#F5B700', '#1D1D1D'),
  T('SFO', '샌프란시스코', 'San Francisco', '포그', 'Fog', 'west', 'pacific', 68, '#6C757D', '#F94144'),
  T('SDG', '샌디에이고', 'San Diego', '웨이브스', 'Waves', 'west', 'pacific', 45, '#0081A7', '#FED9B7'),
  T('SAC', '새크라멘토', 'Sacramento', '골드', 'Gold', 'west', 'pacific', 47, '#B8860B', '#2C2C2C'),
  T('LVG', '라스베이거스', 'Las Vegas', '네온', 'Neon', 'west', 'pacific', 40, '#FF006E', '#3A0CA3'),
  // 서부 · 사우스웨스트
  T('DAL', '댈러스', 'Dallas', '아웃로스', 'Outlaws', 'west', 'southwest', 64, '#3C1518', '#D58936'),
  T('HOU', '휴스턴', 'Houston', '오빗', 'Orbit', 'west', 'southwest', 61, '#22223B', '#4CC9F0'),
  T('SAN', '샌안토니오', 'San Antonio', '로보스', 'Lobos', 'west', 'southwest', 63, '#6D597A', '#EAAC8B'),
  T('PHX', '피닉스', 'Phoenix', '스콜피언스', 'Scorpions', 'west', 'southwest', 51, '#E36414', '#0F4C5C'),
  T('AUS', '오스틴', 'Austin', '배츠', 'Bats', 'west', 'southwest', 41, '#14213D', '#FCA311'),
];
