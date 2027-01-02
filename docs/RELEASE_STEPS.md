# 출시 빌드와 남은 일

`RELEASE_PLAN.md`의 A~D단계와 G단계의 코드 쪽을 마친 상태(2026-12-17, 오류 기록·성격 분포·도전 과제·창 배율은 2026-12-18)에서, 빌드하는 법과 사람이 해야 하는 일을 적는다.

## 빌드

| 대상 | 명령 | 결과 |
|---|---|---|
| 웹 | `npm run build:web` | `out/` (정적 호스팅에 올린다) |
| Android (시험) | `npm run build:app` → `cd android` → `./gradlew assembleDebug` | `out/`을 `android/`와 `ios/`에 옮기고 시험용 APK를 만든다. Java 21로 돌린다 (Android Studio에 딸린 Java 25로는 Gradle 8.14가 돌지 않는다) |
| Android (Google Play) | Codemagic의 `android-aab` | 업로드 키로 서명한 AAB. 내려받아 Play Console에 올린다 |
| iOS (App Store) | Codemagic의 `ios-testflight` | 서명한 ipa를 App Store Connect에 올린다. 아이폰의 TestFlight에서 설치한다 |
| Steam (PC) | `npm run build:steam` | `dist-steam/win-unpacked/` (SteamPipe의 내용 폴더로 올린다) |
| Steam 개발 | `npm run dev` 뒤 `npm run steam:dev` | 개발 서버를 Electron 창으로 |

출시 빌드마다 돌린다:

- `node scripts/check/no-real-check.ts`: `out/`·`worlds/`·`src/`에 실제 선수 이름과 실제 구단 별칭이 없다 (Codemagic의 두 출시 빌드에는 묶여 있어 걸리면 빌드가 멈춘다)
- `node scripts/check/steam-smoke.ts "dist-steam/win-unpacked/BASKETBALL MANAGER.exe"`: 꾸린 Steam 판이 켜지고 저장된다
- `node scripts/check/pack-check.ts`, `save-check.ts`, `world-gen-check.ts`, `achievements-check.ts`

## Codemagic

설정은 `codemagic.yaml`이다. 푸시로 저절로 돌지 않고, Codemagic의 'Start new build'에서 브랜치와 워크플로를 골라 돌린다. 키와 비밀번호는 Codemagic에만 등록하고 저장소에는 이름만 적는다.

처음 한 번 준비하는 것:

1. Codemagic에 이 저장소를 잇고 **`ios-check`를 먼저 돌린다**. 키도 앱 등록도 필요 없고, iOS 코드가 컴파일되는지만 본다. iOS 쪽은 Windows에서 컴파일해 볼 수 없어 이것이 첫 확인이다.
2. Apple Developer → Identifiers에서 `com.hoopgm.app`을 등록한다. Profiles에서 이 앱의 **App Store Connect** 프로필을 만든다 (인증서는 먼저 낸 앱의 배포 인증서를 그대로 고른다).
3. App Store Connect → 나의 앱에서 새 앱을 만든다 (번들 ID `com.hoopgm.app`, 기본 언어 한국어). 앱 이름은 App Store 안에서 하나뿐이어야 하므로 BASKETBALL MANAGER를 이미 누가 쓰면 뒤에 말을 붙인다. 가게의 이름만 다르게 해도 된다.
4. Codemagic → Code signing identities → iOS provisioning profiles → Fetch profiles에서 2번의 프로필을 가져온다. App Store Connect API 키는 먼저 낸 앱의 것(`bench2ring-asc`)을 그대로 쓴다. 다른 이름으로 등록했으면 `codemagic.yaml`의 `app_store_connect`를 고친다.
5. 업로드 키를 만든다. 비밀번호는 명령이 물을 때 정한다. 키 파일과 비밀번호는 저장소 밖에 따로 보관한다 (Codemagic에 올린 키는 다시 내려받을 수 없다).

   ```powershell
   keytool -genkeypair -keystore "$HOME\hoopgm-upload.jks" -alias upload -keyalg RSA -keysize 2048 -validity 10000
   ```

6. Codemagic → Code signing identities → Android keystores에 그 파일을 올리고 Reference name을 `hoopgm-upload`로 적는다.

그다음부터는 `ios-testflight`와 `android-aab`를 돌리면 된다. 빌드 번호(iOS의 CFBundleVersion, Android의 versionCode)는 Codemagic의 빌드 번호가 들어간다.

앱의 판(0.9.0)을 올릴 때는 네 곳을 함께 고친다: `src/platform/brand.ts`, `package.json`, `android/app/build.gradle`의 `versionName`, `ios/App/App.xcodeproj/project.pbxproj`의 `MARKETING_VERSION`(두 군데).

iOS 앱은 iOS 16.4부터, 아이폰용이다 (화면 코드가 16.4부터 되는 기능을 쓴다. 아이패드에서는 아이폰 화면 그대로 확대해 쓴다). 아이콘과 시작 화면은 `node scripts/assets/icons.mjs`가 `src/app/icon.svg`에서 만든다.

## 이름을 바꿀 때

표시 이름은 BASKETBALL MANAGER다. 기존 설치와 호환되도록 앱 ID(`com.hoopgm.app`)와 Steam 저장 경로는 유지한다.

- `src/platform/brand.ts` (화면의 제목, 세이브 파일 이름)
- `capacitor.config.ts`의 `appId`·`appName`
- `android/app/build.gradle`의 `namespace`·`applicationId`, `android/app/src/main/java/com/hoopgm/app/`의 패키지, `android/app/src/main/res/values/strings.xml`
- `ios/App/App.xcodeproj/project.pbxproj`의 `PRODUCT_BUNDLE_IDENTIFIER`, `ios/App/App/Info.plist`의 `CFBundleDisplayName`, `codemagic.yaml`의 `bundle_identifier`
- `electron/builder.cjs`의 `appId`·`productName`, `electron/main.cjs`의 창 제목

## 사람이 해야 하는 일

코드로 할 수 없는 것들이다. 순서는 대략 위에서 아래로.

1. **게임 이름과 아이콘**: 했다 (이름 2026-12, 아이콘과 시작 화면 2027-01-02).
2. **법률·세무 확인** (`RELEASE_PLAN.md` 11절 8·9번): 가상 구단의 실제 도시 이름, 이름 없는 분포 표, 사용자의 팩 불러오기. 개인 판매의 사업자 등록·통신판매업 신고, 해외 가게 수익 신고.
3. **Google Play**: 개발자 계정(25달러, 한 번), 판매자 등록과 정산 계좌, 업로드 키 만들기와 보관(위 'Codemagic' 5번), 개인정보 처리방침 페이지, 가게 그림·설명, 등급 설문. 새 개인 계정은 비공개 테스트에 테스터 12명이 14일 동안 있어야 공개로 넘어간다.
4. **Steam**: Steamworks 가입과 앱 등록비(100달러), 세금 정보, 앱 id를 받아 `steam_appid.txt`에 적고 `npm i steamworks.js`. Steamworks 설정에서 자동 클라우드의 경로를 사용자 데이터 폴더의 `saves/`로 두고 `*.tmp`는 뺀다 (`window.json`은 기기마다 다르므로 넣지 않는다). 도전 과제는 아래 표의 API 이름 그대로 등록한다: 게임이 시즌이 끝날 때와 세이브를 열 때 판정해 연다 (`src/game/nba/achievements.ts`). 가게 페이지를 일찍 열어 찜을 모은다.
5. **실기기 확인** (E단계): 중급 Android 휴대폰에서 한 시즌. 화면별로 고칠 곳, '플레이오프까지'가 15초 안인지 (`?bench`).
6. **App Store**: 개발자 등록은 마쳤다. 위 'Codemagic'의 준비를 하고 TestFlight로 아이폰에서 해 본 뒤, 유료 앱 계약과 정산 계좌, 가격, 스크린샷·설명, 개인정보 처리방침 주소, 개인정보 수집 답변(모으지 않음), 연령 등급을 채워 심사에 낸다.
7. **직접 해 보기**: 기본 세계로 세 시즌. 간판 스타의 개성·성격을 손으로 다듬을지 정한다 (`worlds/default.pack.json`을 게임 안 편집기나 손으로 고친다).

## Steam 도전 과제

`src/game/nba/achievements.ts`의 `ACHIEVEMENTS`와 같다. Steamworks의 'API 이름'은 왼쪽 열 그대로 적고, 그림(열림·잠김 64×64)을 하나씩 만든다.

| API 이름 | 이름 | 설명 |
|---|---|---|
| FIRST_PLAYOFFS | 첫 봄 농구 | 맡은 구단으로 플레이오프에 나간다 |
| FIRST_TITLE | 첫 우승 | 맡은 구단으로 우승한다 |
| UNDERDOG_TITLE | 아무도 몰랐다 | 구단주가 플레이오프도 바라지 않던 시즌에 우승한다 |
| DYNASTY | 왕조 | 세 시즌 잇달아 우승한다 |
| WINS_60 | 60승 | 정규 시즌에 60승을 넘긴다 |
| WINS_70 | 70승 | 정규 시즌에 70승을 넘긴다 |
| OUR_MVP | 우리 집의 MVP | 맡은 구단의 선수가 MVP를 받는다 |
| STEAL_MVP | 숨은 보석 | 2라운드에 뽑혔거나 지명되지 않은 우리 선수가 MVP를 받는다 |
| OWN_PICK_STAR | 키워 쓴다 | 직접 뽑은 선수가 종합 85를 넘는다 |
| TEN_SEASONS | 십 년 감독 | 감독으로 열 시즌을 보낸다 |
| SECOND_CHANCE | 다시 일어선다 | 해임된 뒤 다른 구단을 맡아 플레이오프에 나간다 |

## 이번에 하지 않은 것

- 세이브 묶기(gzip): 넣었다 (2026-12-19). 앱은 묶은 것을 IndexedDB(WebView)에 둔다. iOS를 낼 때 `Directory.Data` 파일로 옮기는 것을 다시 본다. Steam의 `saves/`에는 `.json.gz`가 생긴다 (자동 클라우드 경로는 그대로 `saves/`, `*.tmp`만 뺀다).
- 영어 화면 (이번 출시는 한국어만).
- GitHub Actions의 macOS·Linux 빌드, Steam Deck 확인.
- 생성 선수의 성격 분포 (`RELEASE_PLAN.md` 4.3절).
