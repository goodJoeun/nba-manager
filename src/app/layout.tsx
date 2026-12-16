import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Barlow_Condensed } from 'next/font/google';
// 방문 통계 (Vercel Web Analytics). 웹 빌드만 싣는다. Vercel에 배포된 곳에서만 보내고, 개발 서버에서는 보내지 않는다
import { Analytics } from '@vercel/analytics/next';
import { isWeb } from '@/platform/target';
// 본문 글꼴: Pretendard (한글 UI용 가변 글꼴)
// 게임에 쓰는 글자만 담은 한 파일(npm run font)을 먼저 쓰고, 거기 없는 글자만 원래 Pretendard 조각에서 받는다
import './fonts/pretendard-game.css';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './globals.css';
import './theme.css'; // 게임풍 겉모습 (globals.css 위에 덧입힌다)
import { BRAND } from '@/platform/brand';

// 숫자·제목용 글꼴: 전광판 같은 좁은 글꼴. 한글은 들어 있지 않아 숫자와 영문에만 쓰이고, 한글은 본문 글꼴로 나온다
const display = Barlow_Condensed({ subsets: ['latin'], weight: ['600', '700', '800'], variable: '--font-display', display: 'swap' });

export const metadata: Metadata = {
  title: BRAND.title,
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover', // 앱에서 노치·제스처 막대 밑까지 그리고, 여백은 safe-area-inset으로 둔다
  themeColor: '#090c13',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // 브라우저 확장 프로그램(클립보드 등)이 <html>에 속성을 끼워 넣어 생기는 hydration 경고를 무시
    <html lang="ko" className={display.variable} suppressHydrationWarning>
      <body>
        {children}
        {isWeb && <Analytics />}
      </body>
    </html>
  );
}
