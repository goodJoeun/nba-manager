// Capacitor 설정 (RELEASE_PLAN 6.1절). `next build`가 낸 정적 파일(out/)을 앱에 싣는다.
// appId·appName은 게임 이름이 정해질 때까지 임시다 (RELEASE_PLAN 11절 1번). 가게에 올린 뒤에는 appId를 바꿀 수 없으므로
// 첫 가게 빌드 전에 새 이름으로 바꾼다. 지금 빌드는 실명 데이터를 담고 있어 기기에 직접 설치해서만 쓴다.
import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'dev.basketballmanager.sideload',
  appName: '농구 매니저 (시험)',
  webDir: 'out',
};

export default config;
