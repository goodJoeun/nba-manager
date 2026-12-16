# 출시 빌드와 남은 일

`RELEASE_PLAN.md`의 A~D단계와 G단계의 코드 쪽을 마친 상태(2026-12-17)에서, 빌드하는 법과 사람이 해야 하는 일을 적는다.

## 빌드

| 대상 | 명령 | 결과 |
|---|---|---|
| 웹 | `npm run build:web` | `out/` (정적 호스팅에 올린다) |
| Android | `npm run build:app` → `npm run android` | `out/`을 `android/`에 옮기고 Android Studio를 연다. 거기서 서명한 AAB를 만든다 |
| Steam (PC) | `npm run build:steam` | `dist-steam/win-unpacked/` (SteamPipe의 내용 폴더로 올린다) |
| Steam 개발 | `npm run dev` 뒤 `npm run steam:dev` | 개발 서버를 Electron 창으로 |

출시 빌드마다 돌린다:

- `node scripts/check/no-real-check.ts`: `out/`·`worlds/`·`src/`에 실제 선수 이름과 실제 구단 별칭이 없다
- `node scripts/check/steam-smoke.ts "dist-steam/win-unpacked/HOOP GM.exe"`: 꾸린 Steam 판이 켜지고 저장된다
- `node scripts/check/pack-check.ts`, `save-check.ts`, `world-gen-check.ts`

## 이름을 바꿀 때

지금 이름 'HOOP GM'(`com.hoopgm.app`)은 임시다. 가게에 처음 올리기 전에 정하고 다음을 함께 바꾼다. 올린 뒤에는 앱 id를 바꿀 수 없다.

- `src/platform/brand.ts` (화면의 제목, 세이브 파일 이름)
- `capacitor.config.ts`의 `appId`·`appName`
- `android/app/build.gradle`의 `namespace`·`applicationId`, `android/app/src/main/java/com/hoopgm/app/`의 패키지, `android/app/src/main/res/values/strings.xml`
- `electron/builder.cjs`의 `appId`·`productName`, `electron/main.cjs`의 창 제목

## 사람이 해야 하는 일

코드로 할 수 없는 것들이다. 순서는 대략 위에서 아래로.

1. **게임 이름과 아이콘**: 이름을 정하고(위), 아이콘·스플래시 그림을 만든다 (Android: `android/app/src/main/res/mipmap-*`, Steam: `electron/res/icon.ico`·`icon.png`를 두면 electron-builder가 쓴다).
2. **법률·세무 확인** (`RELEASE_PLAN.md` 11절 8·9번): 가상 구단의 실제 도시 이름, 이름 없는 분포 표, 사용자의 팩 불러오기. 개인 판매의 사업자 등록·통신판매업 신고, 해외 가게 수익 신고.
3. **Google Play**: 개발자 계정(25달러, 한 번), 판매자 등록과 정산 계좌, 업로드 키(서명 키) 만들기와 보관, 개인정보 처리방침 페이지, 가게 그림·설명, 등급 설문. 새 개인 계정은 비공개 테스트에 테스터 12명이 14일 동안 있어야 공개로 넘어간다.
4. **Steam**: Steamworks 가입과 앱 등록비(100달러), 세금 정보, 앱 id를 받아 `steam_appid.txt`에 적고 `npm i steamworks.js`. Steamworks 설정에서 자동 클라우드의 경로를 사용자 데이터 폴더의 `saves/`로 두고 `*.tmp`는 뺀다. 도전 과제를 등록하면 `src/platform`의 `unlockAchievement`로 연다. 가게 페이지를 일찍 열어 찜을 모은다.
5. **실기기 확인** (E단계): 중급 Android 휴대폰에서 한 시즌. 화면별로 고칠 곳, '플레이오프까지'가 15초 안인지 (`?bench`).
6. **iOS**: Mac과 Apple 개발자 등록(해마다 99달러)이 있어야 한다. `npx cap add ios` 뒤 Xcode.
7. **직접 해 보기**: 기본 세계로 세 시즌. 간판 스타의 개성·성격을 손으로 다듬을지 정한다 (`worlds/default.pack.json`을 게임 안 편집기나 손으로 고친다).

## 이번에 하지 않은 것

- 세이브 묶기(gzip): 43시즌 세이브가 묶지 않아도 쓸 만해 미뤘다. 앱은 IndexedDB(WebView)에 그대로 둔다. iOS를 낼 때 `Directory.Data` 파일로 옮기는 것을 다시 본다.
- 영어 화면 (이번 출시는 한국어만).
- GitHub Actions의 macOS·Linux 빌드, Steam Deck 확인.
- 생성 선수의 성격 분포 (`RELEASE_PLAN.md` 4.3절).
