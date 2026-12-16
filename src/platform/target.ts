// 빌드 대상: 빌드할 때 NEXT_PUBLIC_TARGET으로 정한다 (RELEASE_PLAN 2.1절).
// 빌드마다 달라야 하는 것(방문 통계, 웹 체험판의 제한, 가게로 가는 링크)만 이 값을 본다.
// 화면 코드는 process.env를 직접 읽지 않고 여기서 받는다.
export type Target = 'web' | 'app' | 'steam';

const raw = process.env.NEXT_PUBLIC_TARGET;
export const TARGET: Target = raw === 'app' || raw === 'steam' ? raw : 'web';

export const isWeb = TARGET === 'web';

// 기기에서 시간을 재는 빌드(npm run app:bench)에만 표지에 '성능 재기'를 보인다. 어느 빌드든 주소에 ?bench를 붙이면 열린다
export const BENCH = process.env.NEXT_PUBLIC_BENCH === '1';
