// Capacitor 설정 (RELEASE_PLAN 6.1절). `next build`가 낸 정적 파일(out/)을 앱에 싣는다.
// appId·appName은 src/platform/brand.ts의 임시 이름과 같게 둔다 (RELEASE_PLAN 11절 1번). 가게에 올린 뒤에는 appId를 바꿀 수 없으므로
// 이름이 정해지면 첫 가게 빌드 전에 여기, brand.ts, android/app/build.gradle(applicationId·namespace), MainActivity의 패키지,
// strings.xml, electron/builder.json을 함께 바꾼다. 기본 세계는 생성 선수·가상 구단만 담는다 (실제 팩은 앱에 싣지 않는다).
import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.hoopgm.app',
  appName: 'BASKETBALL MANAGER',
  webDir: 'out',
  android: { backgroundColor: '#090c13' },
};

export default config;
