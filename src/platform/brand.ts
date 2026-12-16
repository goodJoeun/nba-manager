// 게임의 이름과 앱 id (RELEASE_PLAN.md 11절 1번). 이름이 정해지면 여기와 capacitor.config.ts·electron/builder.json의 appId만 바꾼다.
// 지금은 임시 이름이다 (2026-12-16 사용자 결정: 임시 이름으로 진행). 가게에 올린 뒤에는 appId를 바꿀 수 없으므로 첫 가게 빌드 전에 정한다.
export const BRAND = {
  title: 'HOOP GM',
  sub: '농구 단장 시뮬레이션',
  appId: 'com.hoopgm.app',
  saveFormat: 'hoop-save', // 세이브 파일의 종류 (내보내기·불러오기)
  version: '0.9.0', // 세 곳(웹·앱·Steam)이 함께 올리는 판
};
