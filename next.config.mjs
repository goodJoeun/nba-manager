/** @type {import('next').NextConfig} */

// 정적 내보내기: `next build`가 out/에 HTML·JS만 낸다. 웹(정적 호스팅), Capacitor(앱), Electron(Steam)이
// 같은 out/을 싣는다 (RELEASE_PLAN 2.1절). 정적 내보내기는 headers()를 쓰지 못한다.
const nextConfig = {
  reactStrictMode: true,
  output: 'export',
};

export default nextConfig;
