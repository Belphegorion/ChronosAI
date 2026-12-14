# ChronosAI — Full Mobile App Audit Report (Android + iOS)

> **Audit & Remediation Status:** **Phases 0–10 Complete** — All **21 findings (`MOB-01`–`MOB-21`)** remediated across 9 focused commits (`8ad4244`..`0545eba`), each backed by automated regression tests. Post-fix verification outputs are recorded in **Section 11** and `audit/out/mobile_*.json`.  
> **Remaining Open Gates:** Device/emulator/macOS-only hardware checks (explicitly itemized in **Section 9** and **Section 11.3**) cannot execute on this Windows workstation without Android SDK, macOS/Xcode, or EAS cloud build runners.

---

## 1. Executive Summary

An end-to-end static, contract, bundle, security, accessibility, and store-readiness audit of **`@chronosai/mobile`** (`apps/mobile`, ChronosAI Teacher App v`1.0.0`, `com.chronosai.teacher`) uncovered **21 actionable findings** (**3 Critical**, **9 High**, **8 Medium**, **1 Low**), including **two immediate release-blocking failures**:

1. **Release & Debug Bundling Fails on Both Platforms (`MOB-01`, Critical):** Running `npx expo export --platform android --platform ios` terminates with **`Unable to resolve module ./dateKeys.js from packages/shared-types/src/index.ts`** because Expo SDK 54's `tsconfigPaths` resolves `@chronosai/shared-types` to TypeScript sources containing Node `.js` relative ESM extensions, which Metro cannot map. Neither Android APK/AAB nor iOS IPA bundles can currently compile.
2. **Guaranteed iOS Crash on Attachment Photo Pick (`MOB-02`, Critical):** `apps/mobile/app.config.ts` omits `NSCameraUsageDescription` and `NSPhotoLibraryUsageDescription` from `ios.infoPlist`, causing immediate iOS `SIGABRT` termination upon photo selection, alongside `orientation: 'portrait'` locking tablets out of landscape.
3. **Broken Forced-Update & Platform Versioning (`MOB-03`, Critical):** `apiClient.ts` hardcodes `'X-Client-Platform': 'mobile'` on iOS too, causing iOS devices to hit the Android `AppVersionPolicy` on the backend (`200 OK` instead of `426`), while the mobile app itself has zero `426 Update Required` handler or blocker screen.
4. **Security, Privacy, Offline & Accessibility Gaps (`MOB-04`–`MOB-12`, High):** FCM push notifications put sensitive medical leave codes `(SL)` and HOD decline remarks onto the lock screen; iOS tokens are tagged `provider: 'FCM'`; tokenless/offline logout fails to revoke push tokens; SQLite offline snapshots (`chronosai_teacher_v1.db`) are unencrypted with Android `allowBackup` not disabled; offline queue drops rejected mutations silently; Year Calendar lacks a 12-month view and aligns all months to column 1; **10 of 30 UI color pairs fail WCAG AA `4.5:1`** (dropping to `2.77:1` in dark mode danger buttons).

### Host & Hardware Verification Transparency
This workstation runs **Windows** without local Android SDK (`ANDROID_HOME` unset), `adb`, `emulator`, JDK, Gradle, `maestro`, `eas` credentials, macOS/Xcode, or physical Android/iOS hardware attached. All local JS/TS bundling (`npx expo export`), Expo diagnostics (`npx expo-doctor`), TypeScript/Vitest checks, static manifest/code security audits, WCAG contrast calculations, and live Express + MongoDB mobile API tests were executed and recorded below. **Live emulator/simulator UI rendering, EAS cloud builds, Play Console internal track, TestFlight, physical-device biometrics/camera/push delivery, and on-device Perfetto/Instruments profiling could not execute** and are explicitly itemized in **Section 9**.

---

## 2. Phase 0: Mobile Inventory (`apps/mobile`)

### 2.1 App Identity, Target SDKs & Dependencies
Verified from `apps/mobile/package.json`, `apps/mobile/app.config.ts`, `apps/mobile/eas.json`, and resolved `npx expo config --json` (`audit/out/mobile_expo_config.json`):

| Attribute | Value Observed | Notes / Gaps |
| :--- | :--- | :--- |
| **Package / Workspace** | `@chronosai/mobile` (`1.0.0`) | Shares `@chronosai/shared-types` + `zod ^4.6.7` |
| **Bundle / Package ID** | `com.chronosai.teacher` (iOS & Android) | Matches multi-tenant confirmed decision |
| **Version / Build** | `1.0.0` · Android `versionCode: 1` · iOS `buildNumber: "1"` | `eas.json` `autoIncrement: true` on `production` |
| **Framework & Runtime** | Expo `~54.0.0` (`54.0.28` CLI), React Native `0.81.4`, React `19.3.1` (resolved) | `newArchEnabled: true`; `expo-doctor` flags React `19.3.1` vs `19.1.0` & RN `0.81.4` vs `0.81.5` |
| **Android SDK Levels** | `minSdkVersion: 29` (Android 10), `targetSdkVersion: 36` (Android 16), `compileSdkVersion: 36` | Compliant with Google Play Aug 31, 2026 (`API 36`); `usesCleartextTraffic: false` |
| **iOS Target & Manifest** | `deploymentTarget: "16.0"`, `supportsTablet: true`, `ITSAppUsesNonExemptEncryption: false` | `privacyManifests` declares `UserDefaults (CA92.1)`, `FileTimestamp (C617.1)`, `DiskSpace (E174.1)` |
| **Native Assets (`icon`/`splash`)** | **None configured** | No `icon`, `splash`, `android.adaptiveIcon`, or `assets/` folder |
| **Platforms Resolved** | `["ios", "android", "web"]` | `"web"` active by default without `react-native-web` -> breaks `expo export --platform all` |

### 2.2 Screens, Navigation, Deep Links, Permissions & Storage
- **Screens (`7` views across conditional `MainShell` state — no React Navigation stack/router):**
  1. `LoginScreen.tsx` (Institute code lookup, email/password, show/hide password, biometric prompt, theme toggle)
  2. `ForcePasswordChangeScreen.tsx` (`mustChangePassword` passphrase rotation + strength meter)
  3. `TodayScreen.tsx` (Header + sync chip, queued count banner, next/now hero card, timeline cards, exam duties, "+ Apply for Leave" shortcut)
  4. `TimetableScreen.tsx` (`DAY` / `WEEK` toggle, `< Prev` / `Next >` week buttons, horizontal day chips, break strips; **misses** `examSessions`, swipe/date picker, PDF export)
  5. `CalendarScreen.tsx` (Single-month wrap grid `width: '13%'`, day detail card, workload summary, `.ics` rotate/revoke/share; **misses** 12-month overview & weekday headers)
  6. `LeaveScreen.tsx` + Apply Modal (Balances, peer suggestions accept/decline, request history, Apply modal with `FULL_DAY`/`HALF_DAY`, live preview, reason, colleague chip picker, photo/PDF upload; **misses** `PERIOD_WISE`, camera, timeline history, offline request cache)
  7. `AlertsProfileScreen.tsx` + Delete Modal (Notification inbox `slice(0,12)`, mark all read, biometric toggle, theme toggle, active device sessions/revoke, Sign Out, Permanent Account Deletion modal; **misses** change password, notification preferences, app version display, privacy/terms/support links, Log Out All Devices)
- **Missing Screen:** **Forced-Update (`426`) blocker screen** (`UpdateRequiredScreen`) and Forgot/Reset Password screen.
- **Deep Links:** `scheme: 'chronosai'` declared in `app.config.ts`, **0** `Linking` listeners or route handlers implemented in `src/`.
- **Push Notifications (`pushRegistration.ts`):** Android channels `leave_updates` (`HIGH`) & `substitution_alerts` (`MAX`); requests `POST_NOTIFICATIONS`; calls `Notifications.getDevicePushTokenAsync()`; **0** `addNotificationResponseReceivedListener` or `addPushTokenListener` handlers.
- **Background Tasks:** None registered (`expo-background-fetch` / WorkManager absent).
- **Permissions (`app.config.ts`):**
  - Android: `POST_NOTIFICATIONS`, `USE_BIOMETRIC`, `USE_FINGERPRINT`; blocked `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`.
  - iOS `infoPlist`: `NSFaceIDUsageDescription` present; **`NSCameraUsageDescription` & `NSPhotoLibraryUsageDescription` MISSING**.
- **Local Storage:**
  - `expo-secure-store`: `chronosai_access_token`, `chronosai_refresh_token`, `chronosai_device_id`, `chronosai_inst_code`, `chronosai_bio_opt_in`, `chronosai_bio_seal`, `chronosai_theme_pref`.
  - `expo-sqlite` (`chronosai_teacher_v1.db` — **unencrypted**): `cached_snapshots` (`bootstrap`, `tt:<week>`, `year_calendar`) and `offline_queue` (`SUBMIT_LEAVE`, unused `CANCEL_LEAVE`).
- **API Endpoints Invoked by Mobile (`18` endpoints):** `GET /auth/institution-preview`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password`, `GET /auth/sessions`, `DELETE /auth/sessions/:deviceId`, `POST /auth/devices/push-token`, `POST /auth/account/deletion-request`, `GET /teacher/me/bootstrap`, `GET /teacher/me/timetable`, `GET /teacher/me/calendar`, `GET /teacher/me/teaching-summary`, `GET /teacher/me/colleagues`, `GET /teacher/me/ics-config`, `POST /teacher/me/ics-token/rotate`, `GET /leave/me/balances`, `GET /leave/me/requests`, `POST /leave/me/requests`, `POST /leave/me/requests/preview`, `POST /leave/me/requests/:id/cancel`, `POST /leave/attachments`, `GET /leave/peer-requests`, `POST /leave/peer-requests/:id/respond`, `GET /leave/policies`, `GET /notifications/me`, `PATCH /notifications/me/read`.
  - *Never called by mobile:* `GET /teacher/me/substitutions`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `GET /exports/*` (or PDF timetable generation).

### 2.3 README Clean Build & CI Pipeline Check
- `npm run typecheck --workspace=@chronosai/mobile`: **PASS (`exit 0`)**.
- `npm run test --workspace=@chronosai/mobile`: **PASS (`3/3` in `955ms`)**.
- `npx expo export --output-dir ../../audit/out/mobile_bundle_check --platform all --clear`: **FAIL (`exit 1` — missing `react-native-web`)**.
- `npx expo export --output-dir ../../audit/out/mobile_bundle_check --platform android --platform ios --clear`: **FAIL (`Unable to resolve module ./dateKeys.js from packages/shared-types/src/index.ts`)**.
- `npx expo-doctor`: **FAIL (`16/18`, flagged `metro.config.js` `watchFolders` override & React `19.3.1` / RN `0.81.4` version drift)**.
- **CI (`.github/workflows/ci.yml`):** Contains **0** jobs for `@chronosai/mobile` (no mobile typecheck, Vitest, Expo export, EAS preview/prod build, iOS macOS runner, or Maestro/Detox E2E).

---

## 3. Master Findings Table (`MOB-01` – `MOB-21`)

| ID | Platform | Severity | Screen / Area | Summary |
| :--- | :---: | :---: | :--- | :--- |
| **MOB-01** | Both | **Critical** | Bundler / Build (`metro.config.js`, `tsconfig.json`) | Release/debug JS bundling fails on Android & iOS (`Unable to resolve ./dateKeys.js` in `@chronosai/shared-types`) |
| **MOB-02** | iOS | **Critical** | `app.config.ts` (`infoPlist`) | Missing `NSCameraUsageDescription` & `NSPhotoLibraryUsageDescription` crashes iOS 16+ on photo attachment |
| **MOB-03** | Both (iOS Worst) | **Critical** | `apiClient.ts` + App Shell | Hardcodes `X-Client-Platform: 'mobile'` (iOS receives Android policy, bypassing iOS `426`) & zero UI handling for `426 Update Required` |
| **MOB-04** | iOS | **High** | `pushRegistration.ts` | Registers iOS raw APNs device hex token with `provider: 'FCM'`, breaking iOS push delivery |
| **MOB-05** | Both | **High** | Lock Screen Push (`notificationService.ts` / `leaveController.ts`) | Sensitive medical leave codes `(SL)` and HOD rejection remarks transmitted inside FCM `notification: { title, body }` lock-screen banners |
| **MOB-06** | Both | **High** | Expo Build & Tooling (`app.config.ts`, `metro.config.js`, `package.json`) | `expo export --platform all` fails on missing `react-native-web`; `expo-doctor` fails `2/18` checks (`watchFolders`, RN/React version mismatch) |
| **MOB-07** | Android / Both | **High** | `offlineCache.ts`, `app.config.ts` | Sensitive leave payloads cached unencrypted in SQLite `chronosai_teacher_v1.db`; `android.allowBackup` defaults to `true` |
| **MOB-08** | Both | **High** | `LeaveScreen.tsx`, `MobileSessionContext.tsx` | Offline queue silently deletes `409`/`422` failed leave writes; `LeaveScreen` lacks SQLite offline caching & offline cancel queuing (`CANCEL_LEAVE` dead) |
| **MOB-09** | Both | **High** | `CalendarScreen.tsx` + `teacherController.ts` | Year Calendar renders 1-month grid without weekday alignment (`1st` always col 1), lacks 12-month overview, & API truncates to active Term (`168d`/`6mo`) |
| **MOB-10** | Both | **High** | Screens (`Today`/`Leave`/`Profile`/`Timetable`) | Missing PDF timetable export/share, camera attach, `PERIOD_WISE` leave, `/teacher/me/substitutions` screen, push deep-link tap listener, token refresh listener, forgot/change password UI, notification prefs, legal/support links |
| **MOB-11** | Both | **High** | `MobileSessionContext.tsx`, `LeaveScreen`, `CalendarScreen`, `AlertsProfileScreen` | Offline/tokenless `logout` leaves `DevicePushToken.pushEnabled=true` in DB; 5 async action handlers lack `try/catch` error alerts |
| **MOB-12** | Both | **High** | `tokens.ts` & `ChronosComponents.tsx` | **10 of 30** color pairs fail WCAG AA `4.5:1` contrast (as low as **`2.77:1`** on dark danger buttons and **`2.86:1`** on light amber badges) |
| **MOB-13** | Both | **Medium** | `CalendarScreen`, `LeaveScreen`, `TimetableScreen` | `formatUtcDateToKey(new Date())` drifts 1 day behind `Asia/Kolkata` between `00:00`–`05:29` IST |
| **MOB-14** | Both | **Medium** | `LeaveScreen.tsx`, `attachmentPrep.ts` | `uploadBinary` bypasses `mobileRequest` (no `401` refresh retry or `X-App-Version`); `MAX_ATTACHMENT_BYTES` (`5 MB`) never enforced client-side |
| **MOB-15** | Both | **Medium** | `TodayScreen.tsx`, `MobileSessionContext.tsx` | Unlinked teacher (`403 Educator Profile Not Linked`) is swallowed silently, showing `"ALL CLASSES DONE FOR TODAY"` + `"Syncing..."` |
| **MOB-16** | Both | **Medium** | `ForcePasswordChangeScreen`, `LeaveScreen`, `AlertsProfileScreen` | Forms lack `KeyboardAvoidingView`; password fields omit `autoCorrect={false}` / `spellCheck={false}` (keyboard cache exposure) |
| **MOB-17** | Both | **Medium** | Accessibility & Tablet UX | `showPwBtn` & `Mark All Read` are `36px` (`<44pt`/`48dp`); missing `accessibilityLabel`/`Role` on grids/chips; `numberOfLines={1}` clips large font scaling; missing Reduce Motion; `orientation: 'portrait'` blocks tablet landscape; `'monospace'` invalid on iOS |
| **MOB-18** | Both | **Medium** | Performance & Sync | Uses unvirtualized `ScrollView` `.map()` instead of `FlatList`; ignores `ETag`/`304` conditional caching on large 76.7 KB calendar responses |
| **MOB-19** | Both | **Medium** | Release Assets & CI/CD | `app.config.ts` lacks `icon`, `splash`, `android.adaptiveIcon`; `.github/workflows/ci.yml` omits mobile CI, macOS iOS runner, EAS build, & Maestro/Detox E2E |
| **MOB-20** | Both | **Medium** | Security & Resilience | Missing `ErrorBoundary`, crash reporting, TLS cert pinning, screenshot privacy policy/flag, i18n/RTL structure, CSPRNG idempotency keys, & `22` transitive npm vulnerabilities (`3 high`) |
| **MOB-21** | Both | **Low** | `TimetableScreen.tsx`, `LoginScreen.tsx` | `TimetableScreen` omits `dayDoc.examSessions` rendered on `TodayScreen`; `LoginScreen` lacks debounce on institute code lookup |

---

## 4. Detailed Findings (Reproducible Evidence & Fixes)

### MOB-01 — Metro JS Bundle Compilation Failure (`@chronosai/shared-types` ESM `.js` Resolution)
- **Platform:** Both (Android & iOS) · **Device / OS:** Windows Expo CLI `54.0.28` (`metro` bundler) · **Screen / Area:** Build / Release Bundle · **Severity:** **Critical**
- **Steps to Reproduce:** Run `cd apps/mobile && npx expo export --output-dir ../../audit/out/mobile_bundle_check --platform android --platform ios --clear`.
- **Expected:** Emits minified Hermes `.hbc`/`.js` release bundles and assets for both Android and iOS.
- **Actual:** Crashes at 97.8% (`13023ms`, 760 modules):
  `Error: Unable to resolve module ./dateKeys.js from .../packages/shared-types/src/index.ts`.
- **Root Cause:** Expo SDK 54 resolves `@chronosai/shared-types` via `apps/mobile/tsconfig.json` `paths` (`../../packages/shared-types/src/index.ts`), whose TS ESM imports use `.js` specifiers (`./dateKeys.js`), which Metro doesn't resolve back to `.ts` without resolver mapping or pointing Metro to compiled `./dist/index.js`.
- **Proposed Fix:** Configure `metro.config.js` custom `resolveRequest` (or remove TS `src` path override in favor of built `@chronosai/shared-types/dist` with prebuild hook) and add a Metro export smoke test to CI.

### MOB-02 — Missing iOS Photo/Camera `infoPlist` Keys Cause Crash
- **Platform:** iOS · **Device / OS:** iOS 16.0–18+ (`deploymentTarget: "16.0"`) · **Screen:** `LeaveScreen` (`Apply` modal -> `Attach Photo`) · **Severity:** **Critical**
- **Steps to Reproduce:** Tap `Attach Photo (HEIC->JPG)` in `LeaveScreen.tsx:118` (`ImagePicker.launchImageLibraryAsync`).
- **Expected:** System photo picker permission dialog displays reason string and opens photo library.
- **Actual:** `audit/out/mobile_static_security_store.json` confirms `iosHasCameraUsageDesc: false`, `iosHasPhotoLibUsageDesc: false` (`app.config.ts:16-20` contains only `NSFaceIDUsageDescription`). Apple's privacy framework aborts (`SIGABRT`) on first photo library/camera access and App Store Connect automated validation rejects the binary.
- **Proposed Fix:** Add `expo-image-picker` config plugin or explicit `NSCameraUsageDescription` and `NSPhotoLibraryUsageDescription` strings in `apps/mobile/app.config.ts`.

### MOB-03 — Broken Forced-Update Flow & `X-Client-Platform: 'mobile'` iOS Misclassification
- **Platform:** Both (iOS specifically misclassified) · **Device / OS:** Live API (`chronosai_audit`) + `apiClient.ts` · **Screen:** App-wide / `MainShell` · **Severity:** **Critical**
- **Steps to Reproduce:**
  1. Configure backend `AppVersionPolicy` for `IOS` with `minSupportedVersion: '2.0.0'` and `ANDROID` at `'0.1.0'`.
  2. Call `GET /api/v1/teacher/me/bootstrap` sending `apiClient.ts`'s exact headers (`X-Client-Platform: 'mobile'`, `X-App-Version: '1.0.0'`).
- **Expected:** Backend evaluates `IOS` policy -> `426 App Update Required`, and mobile app blocks navigation showing an `UpdateRequiredScreen` with store link.
- **Actual (`audit/out/mobile_api_contracts.json`):**
  ```json
  "appVersionPlatformBug": {
    "iosSentAsMobileHeaderStatus": 200,
    "iosSentAsExplicitIosHeaderStatus": 426,
    "iosBlockedBodyTitle": "App Update Required"
  }
  ```
  `apiClient.ts:56,99` sends `'mobile'` instead of `Platform.OS`, routing iOS traffic into the `'ANDROID'` bucket (`appVersionMiddleware.ts:58`), AND `apps/mobile` has zero `426`/`X-App-Update-Recommended` UI state (`hasUpdateRequiredScreenOr426Handler: false`).
- **Proposed Fix:** Send `Platform.OS === 'ios' ? 'ios' : 'android'` in `apiClient.ts`; intercept `426` and `X-App-Update-Recommended` headers in `MobileSessionContext` to render `UpdateRequiredScreen` (hard gate) or dismissible update banner (soft gate).

### MOB-04 — iOS Push Registration Sends Raw APNs Token Tagged as `FCM`
- **Platform:** iOS · **Device / OS:** iPhone/iPad (iOS 16+) · **Screen:** Background Login Registration (`pushRegistration.ts:49-65`) · **Severity:** **High**
- **Steps to Reproduce:** On physical iOS device, login triggers `Notifications.getDevicePushTokenAsync()` (returns raw APNs hex token) and `registerDeviceForPushNotifications` posts `{ platform: 'ios', provider: 'FCM', pushToken }`.
- **Expected:** Valid Expo Push token or Firebase Messaging iOS registration token paired with matching backend dispatch (`EXPO` or `FCM` SDK bridged).
- **Actual:** Live contract (`iosPushRegAcceptedWithFcmProvider: 200`) accepts raw APNs hex tagged `FCM`; `notificationService.ts:130` posts it straight to `fcm.googleapis.com/v1/.../messages:send`, which rejects raw APNs device tokens on iOS.
- **Proposed Fix:** Adopt `Notifications.getExpoPushTokenAsync()` + backend Expo Push API adapter (or integrate `@react-native-firebase/messaging` + GoogleService-Info.plist), mapping `provider` cleanly by platform/token type.

### MOB-05 — Lock-Screen Push Notification Privacy Leak (`CWE-359`)
- **Platform:** Both · **Device / OS:** Lock screen (`notificationService.ts:143-146` & `leaveController.ts:1128-1132`) · **Severity:** **High**
- **Steps to Reproduce:** Teacher applies for `SL` (Sick/Medical Leave); HOD rejects with `remarks: "Medical certificate unreadable"`.
- **Expected:** Push notification payload carries only generic non-sensitive type/ID (`"Leave Request Update"`); detailed leave code and HOD remarks are fetched inside authenticated UI.
- **Actual (`audit/out/mobile_lockscreen_and_passphrase.json`):**
  ```json
  "rejectedPushNotificationRecord": {
    "title": "Leave Request Rejected (SL)",
    "body": "Your 2027-03-10 leave request was declined: Medical certificate unreadable",
    "deepLink": "/app/teacher?tab=leave"
  }
  ```
  `notificationService.ts` copies `input.title` and `input.body` verbatim into FCM `message.notification`, exposing medical leave code `(SL)` and HOD rejection note on locked screens.
- **Proposed Fix:** Store sanitized push copy (`pushTitle`, `pushBody` without leave codes, dates, or remarks) separately from in-app `Notification` body, or dispatch `data`-only wakeups for sensitive leave events.

### MOB-06 — `expo export --platform all` Fails (`web` Missing) & `expo-doctor` Fails `2/18`
- **Platform:** Both · **Severity:** **High**
- **Evidence:** `npx expo export --platform all` exited `1` (`Install react-native-web`); `npx expo-doctor` failed (`watchFolders` overwrote Expo monorepo defaults; `react 19.3.1`, `@types/react 19.3.3`, `react-native 0.81.4` drift from Expo SDK 54 expected `19.1.0` / `~19.1.10` / `0.81.5`).
- **Proposed Fix:** Set `platforms: ['ios', 'android']` in `app.config.ts`, preserve default `config.watchFolders` in `metro.config.js`, and align React/RN versions via `npx expo install --fix`.

### MOB-07 — Unencrypted Offline SQLite Leave Cache & Android Backup Exposure
- **Platform:** Android & Both · **Screen / Area:** `offlineCache.ts` & `app.config.ts` · **Severity:** **High**
- **Steps to Reproduce:** Submit leave offline or sync bootstrap; inspect `chronosai_teacher_v1.db` and `mobile_expo_config.json`.
- **Expected:** `android.allowBackup` disabled (`false`) and sensitive cached leave reason/snapshots encrypted at rest.
- **Actual (`audit/out/mobile_static_security_store.json`):** `hasSqliteEncryption: false`, `androidAllowBackupExplicitlyFalse: false`. Unencrypted SQLite `offline_queue` stores medical leave reasons in plaintext and is included in standard Android backups unless disabled.
- **Proposed Fix:** Set `android.allowBackup: false` (and `dataExtractionRules` for API 31+) in `app.config.ts`, encrypt sensitive snapshot/queue payloads using a SecureStore-backed AES-GCM key (or SQLCipher), and scrub reason fields once synced.

### MOB-08 — Silent Offline Queue Loss, Uncached Leave History & Dead Cancel Queue
- **Platform:** Both · **Screen:** `LeaveScreen.tsx` & `MobileSessionContext.tsx` · **Severity:** **High**
- **Evidence:**
  1. `MobileSessionContext.tsx:149-151`: On `4xx` error during reconnect replay (`409` overlap / `422`), queued leave request is silently deleted (`removeQueuedMutation(item.id)`) with **zero UI error notice**.
  2. `LeaveScreen.tsx:40-56`: `loadLeaveData` never persists or reads `requests`, `policies`, `peerRequests`, or `colleagues` from SQLite (`offlineCache`), leaving Leave history blank offline.
  3. `LeaveScreen.tsx:197-204`: `handleCancelLeave` calls `mobileRequest` directly without catching/enqueuing `'CANCEL_LEAVE'`, leaving `MobileSessionContext.tsx:141` dead code.
- **Proposed Fix:** Persist failed queued mutations in a `'FAILED_REVIEW'` queue state displayed prominently to the teacher; cache Leave lists/policies in SQLite; wire offline `CANCEL_LEAVE` queuing.

### MOB-09 — Calendar Grid Weekday Misalignment, No 12-Month View & Term Truncation
- **Platform:** Both · **Screen:** `CalendarScreen.tsx` & `teacherController.ts:581-588` · **Severity:** **High**
- **Evidence (`audit/out/mobile_api_contracts.json`):**
  1. `GET /teacher/me/calendar` with no query params returned **`168` days (`6` months)** instead of full year (`365` days / `12` months) because an `ACTIVE` Term exists (`activeTermCount: 1`).
  2. `CalendarScreen.tsx:97-145`: Renders `monthDays.map(...)` directly in a flex-wrap row (`width: '13%'`) with **no `Mon–Sun` header row** and **no leading empty offset cells** (every month starts on Monday column 1), and lacks a 12-month year overview.
- **Proposed Fix:** Request full academic-year `from..to` range from `/teacher/me/calendar` (with lightweight 12-month summary view + drilldown), render accurate weekday column alignment & headers, and adjust grid width (`14.28%` fixed 7-col or tablet-responsive).

### MOB-10 — Missing Functional Flows Specified in Scope
- **Platform:** Both · **Severity:** **High**
- **Evidence (`mobile_static_security_store.json` + Code Inspection):**
  - `hasPdfTimetableExport: false` (no PDF timetable generation with college logo + no-logo fallback via Share sheet).
  - `hasPeriodWiseLeaveUi: false` (backend supports `PERIOD_WISE`, mobile supports only `FULL_DAY`/`HALF_DAY`).
  - `hasCameraCaptureUi: false` (`launchCameraAsync` absent; only photo library + PDF).
  - `hasSubstitutionsListScreenCall: false` (`GET /api/v1/teacher/me/substitutions` never called; teacher cannot see/respond to formal substitutions in Schedule/Leave).
  - `hasPushTapDeepLinkListener: false` & `hasPushTokenRefreshListener: false` (notifications do not deep-link on tap when backgrounded/killed/locked).
  - `hasForgotPasswordUi: false` & `hasPostLoginChangePasswordUi: false` (no forgot/reset flow or in-settings password change).
  - Missing per-type notification preferences, Privacy Policy/Terms/Support links, App Version readout, and Log Out All Devices button in `AlertsProfileScreen.tsx`.
- **Proposed Fix:** Implement each missing screen section/module against existing backend `/api/v1/*` endpoints.

### MOB-11 — Offline/Tokenless Logout Fails to Disable Push & Unhandled Async Button Rejections
- **Platform:** Both · **Screen:** `MobileSessionContext.tsx`, `LeaveScreen`, `CalendarScreen`, `AlertsProfileScreen` · **Severity:** **High**
- **Evidence (`mobile_api_contracts.json`):**
  1. `afterLogoutWithoutToken_pushEnabled: true` — when `readTokens()` lacks a refresh token on logout (`MobileSessionContext.tsx:300-303`), `/auth/logout` receives neither `Authorization` nor `refreshToken` and silently skips `DevicePushToken` revocation (`authController.ts:709` requires `req.user`), leaving pushes enabled.
  2. `handleCancelLeave` (`LeaveScreen:324`), `handlePeerDecision` (`270/278`), `handleToggleIcs` (`210/218`), `markAllRead` (`AlertsProfileScreen:96`), and `revokeDevice` (`207`) invoke `void asyncFn()` with no `try/catch` UI feedback — offline taps fail silently or raise unhandled rejections.
- **Proposed Fix:** Send Bearer auth on `/auth/logout` whenever available, queue pending device push-token revocation retry if logged out offline, and wrap all UI async handlers with loading + plain-language error alerts.

### MOB-12 — WCAG AA Contrast Failures Across Light & Dark Themes (`10/30` Pairs Fail `<4.5:1`)
- **Platform:** Both · **Screen:** All (`theme/tokens.ts`, `ChronosComponents.tsx`, `CalendarScreen`) · **Severity:** **High**
- **Evidence (`audit/out/mobile_static_security_store.json`):**

| Theme | Foreground / Background Pair | Observed Ratio | Threshold (`4.5:1` / `3.0:1`) |
| :--- | :--- | :---: | :---: |
| **DARK** | `#FFFFFF` on `danger` (`#F87171` button text) | **`2.77:1`** | **FAIL AA Large & Normal** |
| **LIGHT** | `amber` (`#D97706`) on `amberSoft` (`#fef1dd` badge) | **`2.86:1`** | **FAIL AA Large & Normal** |
| **DARK** | `#E0E7FF` on `accentCobalt` (`#3B82F6` calendar sublabel) | **`2.99:1`** | **FAIL AA Large & Normal** |
| **LIGHT** | `emerald` (`#059669`) on `emeraldSoft` (`#e2f7f0` badge) | **`3.37:1`** | **FAIL AA Normal** |
| **DARK** | `#FFFFFF` on `accentCobalt` (`#3B82F6` primary CTA button) | **`3.68:1`** | **FAIL AA Normal** |
| **LIGHT** | `#E0E7FF` on `accentCobalt` (`#2563EB`) | **`4.19:1`** | **FAIL AA Normal** |
| **LIGHT** | `danger` (`#DC2626`) on `dangerSoft` (`#fdecec`) | **`4.23:1`** | **FAIL AA Normal** |
| **LIGHT** | `cobalt` (`#2563EB`) on cobalt tint (`#e0e9fc`) | **`4.24:1`** | **FAIL AA Normal** |
| **DARK** | `cobalt` (`#3B82F6`) on cobalt tint (`#182137`) | **`4.35:1`** | **FAIL AA Normal** |
| **LIGHT** | `textMuted` (`#71717A`) on `elevated` (`#F4F4F5`) | **`4.40:1`** | **FAIL AA Normal** |

- **Proposed Fix:** Adjust dark button fills (`#1D4ED8` cobalt / `#B91C1C` danger for white text, or dark text on `#F87171`), darken light badge foregrounds (`#B45309` amber, `#047857` emerald, `#B91C1C` red, `#1D4ED8` cobalt), use `#FFFFFF` for sublabels on selected cobalt chips, and darken light `textMuted` to `#52525B`/`#62626B`.

### MOB-13 through MOB-21 (Medium & Low Summary)
- **MOB-13 (Medium, Both — Timezone Midnight Drift):** `CalendarScreen.tsx:19,22`, `LeaveScreen.tsx:28,29`, and `TimetableScreen.tsx:24` use `formatUtcDateToKey(new Date())`, proven in `mobile_audit_checks.test.ts` to shift dates 1 day backward (`2026-12-10` vs `2026-12-11` IST) between `00:00` and `05:29` IST. Fix: use `getTodayDateKeyInTimeZone(institution?.timezone || 'Asia/Kolkata')`.
- **MOB-14 (Medium, Both — Upload Auth & Size):** `LeaveScreen.tsx:99` (`uploadBinary`) uses raw `fetch()` instead of `mobileRequest`, missing `401` token refresh retry & version headers; `attachmentPrep.ts:3` exports unused `MAX_ATTACHMENT_BYTES` (`5 MB`), failing to reject oversized PDFs/images client-side. Fix: unify FormData auth/refresh through `mobileRequest` + check `size` (`<= 5 MB`) pre-upload.
- **MOB-15 (Medium, Both — Unlinked AccountUX):** Teachers without an `educatorId` receive `403 Educator Profile Not Linked` (`mobile_api_contracts.json`), which `MobileSessionContext.tsx:177` swallows silently, leaving `TodayScreen` stuck saying `"Syncing..."` & `"ALL CLASSES DONE FOR TODAY"`. Fix: surface a clear unlinked-profile card prompting Admin/HOD linking.
- **MOB-16 (Medium, Both — Keyboard Overlap & Password Cache):** `ForcePasswordChangeScreen`, `LeaveScreen` Apply Modal, and `AlertsProfileScreen` Delete Modal lack `KeyboardAvoidingView`; password fields omit `autoCorrect={false}` and `spellCheck={false}`.
- **MOB-17 (Medium, Both — Accessibility, Font Scale & Tablets):** `LoginScreen.tsx:312` and `AlertsProfileScreen.tsx:96` have `minHeight: 36` (`<44pt`/`48dp`); interactive `<Pressable>` day cells/chips lack `accessibilityRole`/`accessibilityLabel`; `numberOfLines={1}` clips large accessibility text; `AccessibilityInfo.isReduceMotionEnabled` is unchecked on `Modal` slides; `orientation: 'portrait'` prevents tablet landscape; `'monospace'` isn't valid on iOS UIFont (`Platform.select({ ios: 'Menlo', android: 'monospace' })` needed or bundled `JetBrains Mono`).
- **MOB-18 (Medium, Both — Virtualization & ETag Caching):** Long lists use `ScrollView` + `.map()` rather than `FlatList`; `apiClient.ts` does not store/send `If-None-Match` even though `/teacher/me/bootstrap` & `/timetable` emit ETags (`mobile_api_contracts.json`).
- **MOB-19 (Medium, Both — Store Assets & Mobile CI/E2E):** Missing `icon`, `splash`, `android.adaptiveIcon`; `.github/workflows/ci.yml` runs zero mobile checks/builds/E2E (`maestro` or `detox`).
- **MOB-20 (Medium, Both — Security Hardening, Resilience & i18n):** Missing global `ErrorBoundary`, crash reporting (`Sentry`), TLS certificate pinning (and rotation plan), optional screen-capture protection on medical leave screens, externalized localized strings + RTL testing, CSPRNG `crypto.randomUUID()` instead of `Math.random()` for idempotency keys, and `22` transitive dependencies (`3 high`: `image-size`, `postcss`, `tar`) in `npm audit --workspace=@chronosai/mobile --omit=dev`.
- **MOB-21 (Low, Both — Exam Slots & Debounce):** `TimetableScreen.tsx` omits `dayDoc.examSessions` (unlike `TodayScreen.tsx:204`); `LoginScreen.tsx` institute code verification only runs on blur/tap without debounce.

---

## 5. Accessibility & Contrast Compliance Matrix

| Check | Scope | Result | Evidence |
| :--- | :--- | :---: | :--- |
| **WCAG AA Contrast (`>= 4.5:1`)** | `LIGHT_PALETTE` & `DARK_PALETTE` (`30` UI pairs) | **FAIL (`20/30` pass, `10` fail)** | `audit/out/mobile_static_security_store.json` (`2.77:1` Dark Danger CTA; `2.86:1` Light Amber badge; `3.68:1` Dark Cobalt CTA) |
| **Minimum Touch Targets (`>= 44pt`/`48dp`)** | All `Pressable` / `TextInput` styles | **FAIL (`2` violations)** | `LoginScreen.tsx:312` (`minHeight: 36`), `AlertsProfileScreen.tsx:96` (`minHeight: 36`) |
| **Screen Reader Labels & Roles** | Tabs, buttons, calendar cells, selection chips | **FAIL (Partial)** | Tab bar & `ActionButton` pass; calendar cells, day chips, theme toggles, and duration/type chips omit `accessibilityLabel` & `accessibilityRole` |
| **Color Not Only Carrier** | Calendar & schedule badges | **FAIL (Partial)** | Substitutions/leaves show badges when present, but `CalendarScreen` holiday cells lack icon/label if `badgeCode` empty |
| **Reduce Motion & Large Font Scale** | Modals, `BrandHeader`, `tabBar` | **FAIL** | `numberOfLines={1}` clips large font scaling; no `AccessibilityInfo.isReduceMotionEnabled` gating |
| **Live TalkBack & VoiceOver Walkthrough** | All 7 screens on physical/emulated devices | **NOT TESTED** | No Android Emulator/ADB/iOS Simulator or macOS host available locally (Section 9) |

---

## 6. Network Payloads & Security Audit Summary

### 6.1 Measured Mobile API Payloads (`audit/out/mobile_api_contracts.json`)
| Endpoint | Status | Payload Size | ETag Present? | Audit Note |
| :--- | :---: | :---: | :---: | :--- |
| `GET /api/v1/teacher/me/bootstrap` | 200 | **3,918 B** | Yes (`W/"teacher-..."`) | Mobile never caches/sends `If-None-Match` |
| `GET /api/v1/teacher/me/timetable` (7d) | 200 | **7,250 B** | Yes (`W/"1c52-..."`) | Mobile ignores ETag |
| `GET /api/v1/teacher/me/calendar` (default) | 200 | **76,677 B** | Yes | Truncated to 168d / 6mo (active Term only) |
| `GET /api/v1/teacher/me/calendar` (365d) | 200 | — (365 days) | Yes | Requires explicit `?from=...&to=...` |
| `GET /api/v1/teacher/me/teaching-summary` | 200 | **2,923 B** | Yes | — |
| `GET /api/v1/leave/me/requests` | 200 | **985 B** | Yes | Not cached offline in SQLite |
| `GET /api/v1/notifications/me` | 200 | **36 B** | Yes | Truncated to `.slice(0, 12)` in UI |

### 6.2 Security & Storage Controls Verified
- **Pass:** Refresh tokens use 32-byte CSPRNG + SHA-256 + reuse revocation; biometric app lock defaults to OFF (`KEY_BIOMETRIC_ENROLLMENT_SEAL` uses `WHEN_PASSCODE_SET_THIS_DEVICE_ONLY` + `requireAuthentication: true` so OS biometric change revokes shortcut); cleartext HTTP disabled (`usesCleartextTraffic: false`); cross-user/cross-tenant API probes blocked (`403`/`404`).
- **Fail:** `MOB-03` (`X-Client-Platform: 'mobile'` breaks iOS versioning), `MOB-04` (iOS APNs tagged `FCM`), `MOB-05` (lockscreen leak), `MOB-07` (plaintext SQLite + `allowBackup` default `true`), `MOB-11` (tokenless logout keeps push active), `MOB-16` (keyboard cache on passwords), `MOB-20` (no TLS pinning, screen-capture protection, or `22` transitive npm audit vulns resolved).

---

## 7. Store Readiness Checklist (Official Documentation Verified)

Verified against current official Google Play & Apple App Store guidelines via web search:

| Store Mandate & Official Citation | Current ChronosAI State | Status |
| :--- | :--- | :---: |
| **Google Play Target API:** Android 16 (API 36) required for new apps/updates starting **Aug 31, 2026** ([developer.android.com/google/play/requirements/target-sdk](https://developer.android.com/google/play/requirements/target-sdk)) | `targetSdkVersion: 36`, `compileSdkVersion: 36`, `minSdkVersion: 29` (`app.config.ts:52-54`) | **PASS** |
| **Google Play Data Safety & Account Deletion:** In-app deletion + external web URL allowing deletion without reinstalling ([support.google.com/googleplay/android-developer/answer/13327111](https://support.google.com/googleplay/android-developer/answer/13327111)) | `AlertsProfileScreen` in-app deletion modal + public `GET /account-deletion` HTML page implemented (`app.ts:210`) | **PASS (needs live HTTPS URL in Play Console)** |
| **Apple App Store Xcode/SDK Requirement:** **Xcode 26 + iOS/iPadOS 26 SDK** required from **Apr 28, 2026** ([developer.apple.com/news/upcoming-requirements](https://developer.apple.com/news/upcoming-requirements)) | `eas.json` targets `m-medium` macOS cloud builders; **fails to bundle today (`MOB-01`)** & unpinned Xcode image | **FAIL (Blocked by MOB-01 + EAS iOS setup)** |
| **Apple Guideline 5.1.1(v) Account Deletion:** Immediate initiation inside app, no deactivation-only substitute ([developer.apple.com/support/offering-account-deletion-in-your-app](https://developer.apple.com/support/offering-account-deletion-in-your-app)) | `POST /api/v1/auth/account/deletion-request` disables user, anonymizes PII, revokes tokens/ICS immediately (`authController.ts:1485`) | **PASS** |
| **Apple Privacy Manifest (`PrivacyInfo.xcprivacy`):** Approved reasons for `UserDefaults`, `FileTimestamp`, `DiskSpace` ([developer.apple.com/documentation/bundleresources/privacy-manifest-files](https://developer.apple.com/documentation/bundleresources/privacy-manifest-files)) | Configured in `app.config.ts:21-36` (`CA92.1`, `C617.1`, `E174.1`) | **PASS (re-verify third-party SDKs via EAS Xcode archive)** |
| **iOS Permission Strings (`Info.plist`):** `NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`, `NSFaceIDUsageDescription` | Only `NSFaceIDUsageDescription` present; Camera/Photo Library **MISSING (`MOB-02`)** | **FAIL** |
| **Push Entitlements, Icons, Splash, Privacy Policy, Support URL, Reviewer Demo Account** | Icons/splash absent (`MOB-19`); Privacy/Terms/Support URLs not linked in app (`MOB-10`); internal/TestFlight install not yet run | **FAIL** |

---

## 8. Device × Flow Pass/Fail Matrix

| Flow / Dimension | Static / Contract / Vitest Check | Local Android Emulator / Real Android | Cloud macOS / iOS Sim / Real iPhone & iPad | Blocking Defect(s) |
| :--- | :---: | :---: | :---: | :--- |
| **Release Build (`expo export` / EAS)** | **FAIL** (`exit 1`) | **BLOCKED** | **BLOCKED** | `MOB-01`, `MOB-06`, `MOB-19` |
| **Login, Forced Password Change & Biometrics** | **PASS** (backend `200`) / UI gaps | **NOT TESTED** | **NOT TESTED** | `MOB-10`, `MOB-16` |
| **Forced Update (`426` & Soft Warning)** | **FAIL** (header + UI absent) | **BLOCKED** | **BLOCKED** | `MOB-03` |
| **Home (Today) & Timetable (Day/Week)** | **FAIL** (partial UI / unlinked `403` / UTC) | **NOT TESTED** | **NOT TESTED** | `MOB-13`, `MOB-15`, `MOB-18`, `MOB-21` |
| **Year Calendar (12-Month) & ICS** | **FAIL** (6mo term + weekday alignment) | **NOT TESTED** | **NOT TESTED** | `MOB-09`, `MOB-13` |
| **Leave Apply, Preview, Attachments & Queue** | **FAIL** (no camera/period-wise/SQLite list) | **BLOCKED** (iOS crash on photo) | **BLOCKED** (`SIGABRT`) | `MOB-02`, `MOB-07`, `MOB-08`, `MOB-14` |
| **Substitutions Schedule (`me/substitutions`)** | **FAIL** (unused on mobile) | **NOT TESTED** | **NOT TESTED** | `MOB-10` |
| **Push Notifications, Tap Deep Link & Privacy** | **FAIL** (lockscreen leak + iOS `FCM`) | **NOT TESTED** | **BLOCKED** | `MOB-04`, `MOB-05`, `MOB-10`, `MOB-11` |
| **PDF Timetable Export & Native Share** | **FAIL** (absent) | **NOT TESTED** | **NOT TESTED** | `MOB-10` |
| **WCAG AA Contrast & Accessibility** | **FAIL** (`10/30` pairs, `2` targets <44) | **NOT TESTED** (TalkBack) | **NOT TESTED** (VoiceOver) | `MOB-12`, `MOB-17` |

---

## 9. Checks That Could Not Run Locally (Explicitly Reported)

Per the audit rules, the following checks **could not run on this Windows workstation** and remain **open verification gates** once `MOB-01`/`MOB-02` are fixed and tooling/devices are connected:
1. **Android Signed Release APK/AAB & Emulator Matrix** (Small `360dp`, Large phone, Low-end `2-3 GB RAM` phone, Tablet split-screen/landscape, Android 10 API 29 & Android 16 API 36, gesture vs 3-button nav): Host lacks `ANDROID_HOME` Android SDK, `adb`, `emulator`, Java JDK, and connected hardware.
2. **iOS Release Build, Xcode Archive, iOS Simulator & Physical Devices** (iPhone SE, notch/Dynamic Island iPhone, older iOS 16 iPhone, iPad split-screen, TestFlight, APNs delivery): Host runs Windows without macOS/Xcode or authenticated EAS Build / Mac runner access.
3. **Runtime Performance & Resource Profiling** (Cold/warm start ms, 30-minute memory leak soak, dropped frames on year calendar/week scroll, battery/CPU drain, ANR traces via Android Studio Profiler / Perfetto / Xcode Instruments, real APK/IPA binary sizes).
4. **Device-Level Security Testing** (APK decompilation via `jadx`/strings scan of Hermes bytecode, MITM proxy cert-pinning interception test, adb backup extraction of SQLite sandbox, biometric fingerprint add/remove OS test).
5. **End-to-End Mobile Automation (`Maestro` / `Detox`) & Store Internal Track / TestFlight Installs.**

---

## 10. Prioritized Phase 10 Fix Plan (1 Commit = 1 Concern + Regression Test)

> **STOPPED for your approval.** Upon approval, fixes will execute strictly in priority order (`Crashes -> Security & Privacy -> Offline Data Loss -> Functional Gaps -> Layout, Contrast & Accessibility -> CI & Maestro E2E`):

1. **Commit 1 (`MOB-01`, `MOB-06`):** Fix Metro `@chronosai/shared-types` ESM `.js` resolution, set `platforms: ['ios', 'android']`, preserve `config.watchFolders`, align Expo SDK 54 dependency versions, and verify `npx expo export --platform android --platform ios` succeeds cleanly.
2. **Commit 2 (`MOB-02`, `MOB-19`):** Add `NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`, `UIBackgroundModes: ['remote-notification']`, `android.allowBackup: false`, tablet landscape `orientation: 'default'`, app icon/splash/adaptiveIcon assets, and config validation test.
3. **Commit 3 (`MOB-03`, `MOB-15`):** Send actual `Platform.OS` (`ios` / `android`) in `X-Client-Platform`, implement `UpdateRequiredScreen` (`426`) + soft upgrade banner (`X-App-Update-Recommended`), and handle `403 Educator Profile Not Linked` explicitly on `TodayScreen`.
4. **Commit 4 (`MOB-04`, `MOB-05`, `MOB-11`):** Redact lock-screen push notification `notification: { title, body }` fields in backend `notificationService.ts` / `leaveController.ts`, fix iOS push provider/token registration, ensure offline/tokenless logout revokes push tokens, and wrap UI async actions in error/loading guards.
5. **Commit 5 (`MOB-07`, `MOB-08`, `MOB-14`):** Encrypt sensitive SQLite offline cache/queue payloads via SecureStore AES key, cache Leave history/policies/colleagues locally, prevent silent deletion of failed offline queue writes (surface conflict state), wire `CANCEL_LEAVE` offline queue, and route `uploadBinary` through `mobileRequest` with strict 5 MB pre-upload checks.
6. **Commit 6 (`MOB-09`, `MOB-13`, `MOB-21`):** Fix UTC-vs-institute timezone date helpers across all screens, upgrade `CalendarScreen` to aligned 7-column weekday grid + 12-month year overview fetching full year range, and render `examSessions` on `TimetableScreen`.
7. **Commit 7 (`MOB-10`):** Add `PERIOD_WISE` leave selection, `launchCameraAsync` camera attachment, `/teacher/me/substitutions` duty cards + accept/decline, PDF timetable export & share with institutional logo/fallback, Forgot/Reset Password + in-settings Change Password, push tap deep-link + token refresh listeners, notification preferences, and Legal/Support links.
8. **Commit 8 (`MOB-12`, `MOB-16`, `MOB-17`):** Remediate all `10` WCAG AA contrast failures (`tokens.ts`), raise sub-44px touch targets (`>=48dp`/`44pt`), add `accessibilityLabel`/`accessibilityRole` across grids/chips, add `KeyboardAvoidingView` + disable keyboard autocomplete/spellcheck on password fields, support `Reduce Motion` & dynamic font scaling without truncation, and fix iOS `Menlo` monospace font mapping.
9. **Commit 9 (`MOB-18`, `MOB-20`, CI/Maestro):** Add `FlatList` virtualization, conditional `ETag`/`If-None-Match` caching, `ErrorBoundary`, CSPRNG `crypto.randomUUID()`, externalized i18n strings, TLS pinning/screen-privacy documentation & controls, `audit` dependency upgrades, Maestro E2E flow suite (`login`, `force-password`, `today/week/year`, `leave preview`, `offline queue`, `withdraw`, `biometrics`, `forced-update`), and `.github/workflows/ci.yml` Android/iOS Expo build & test jobs.

---

## 11. Post-Fix Verification & Before/After Delta (`Phase 10 Complete`)

### 11.1 Executed Verification Suite Results
| Check / Command | Scope | Result | Measured Output |
| :--- | :--- | :---: | :--- |
| `npx expo export --platform android --platform ios --clear` | Metro Hermes release JS bundle compilation | **PASS** | `906` modules · Android `3.19 MB` `.hbc` · iOS `3.18 MB` `.hbc` |
| `npx expo-doctor` | Expo SDK 54 config, Metro `watchFolders`, dependencies | **PASS** | **`18/18` checks passed** |
| `npm run typecheck` (all workspaces + `@chronosai/mobile`) | TypeScript `--noEmit` across `shared-types`, `server`, `client`, `mobile` | **PASS** | `0` errors |
| `npm run lint` | ESLint across entire monorepo | **PASS** | `0` errors |
| `npm run build` | Production compilation (`shared-types`, `server`, `client`) | **PASS** | `exit 0` |
| `npm run test --workspace=@chronosai/mobile` | Mobile unit, crypto, WCAG contrast, config & CI tests | **PASS** | **`10/10` files · `27/27` tests** |
| `npm run test --workspace=@chronosai/server` | Express + real MongoDB integration, push, calendar & leave suites | **PASS** | **`38/38` files · `275/275` tests** |
| `npm run test --workspace=@chronosai/shared-types` | Shared Zod schemas, NIST password & timezone helpers | **PASS** | **`4/4` files · `39/39` tests** |
| `npm run test --workspace=@chronosai/client` | Web React client + axe accessibility suite | **PASS** | **`21/21` files · `161/161` tests** |
| `node audit/mobile/audit_static_security_store.mjs` | WCAG AA contrast (`30` pairs), touch targets, security flags | **PASS** | **`30/30` contrast pairs >= `4.5:1` (`0` fails)** · `0` sub-44px targets · `0` UTC `new Date()` |
| `npx vitest run audit/mobile/mobile_audit_checks.test.ts` | Post-fix mobile security & timezone invariants | **PASS** | **`5/5` tests** |
| `npx tsx audit/mobile/audit_mobile_api_contracts.ts` & `audit_lockscreen_and_passphrase.ts` | Live Express + MongoDB (`chronosai_audit`) contracts | **PASS** | Force-password-change `200` (rotated tokens); Calendar `365d` (`12` months); iOS raw APNs->FCM rejected `422`, `EXPO` `200`; Bearer-only logout revokes push (`pushEnabled: false`); lock-screen `pushTitle`/`pushBody` redacted |
| `npm audit --workspace=@chronosai/mobile --omit=dev --audit-level=high` | Production dependency vulnerability gate | **PASS** | **`0` High / `0` Critical** (`tar`, `image-size`, `postcss` patched via overrides) |

### 11.2 Before / After Delta Table (`MOB-01` – `MOB-21`)

| Finding | Before (Audit Baseline) | After (Phase 10 Fix) | Commit |
| :--- | :--- | :--- | :--- |
| **MOB-01** | `expo export` failed (`Unable to resolve ./dateKeys.js` in `@chronosai/shared-types`) | Metro `resolveRequest` maps workspace ESM `.js` -> `.ts`/`.tsx`; Android & iOS `.hbc` bundles compile cleanly (`906` modules) | `8ad4244` |
| **MOB-02** | Missing `NSCameraUsageDescription` & `NSPhotoLibraryUsageDescription` (iOS crash) | Both usage strings + `expo-image-picker` plugin + `UIBackgroundModes: ['remote-notification']` configured | `5ad332b` |
| **MOB-03** | Hardcoded `X-Client-Platform: 'mobile'`; zero `426` or soft update UI | Sends `Platform.OS` (`ios`/`android`); `UpdateRequiredScreen` (`426` hard gate) + dismissible soft-update banner | `90c26a2` |
| **MOB-04** | iOS raw APNs hex token tagged as `provider: 'FCM'` | Mobile sends `EXPO` (`getExpoPushTokenAsync`) or `APNS`; server routes `EXPO`/`FCM` & rejects mislabeled APNs->`FCM` (`422`) | `698763f` |
| **MOB-05** | Sensitive `(SL)` & HOD decline remarks sent in FCM lock-screen `notification` | `Notification` stores redacted `pushTitle`/`pushBody`; FCM & Expo push payloads emit generic non-sensitive alerts | `698763f` |
| **MOB-06** | `expo export --platform all` failed; `expo-doctor` failed `2/18` | `platforms: ['ios', 'android']`, default `watchFolders` preserved, `react@19.1.0` & `react-native@0.81.5` aligned (`18/18` pass) | `8ad4244` |
| **MOB-07** | Unencrypted SQLite payloads; Android `allowBackup` defaulted `true` | `android.allowBackup: false`; SQLite snapshots & queue encrypted via AES-256-GCM (`@noble/ciphers` + SecureStore 256-bit key) | `bed1726` |
| **MOB-08** | Silent deletion on `4xx` queue replay; blank offline Leave; dead `CANCEL_LEAVE` | Rejected `4xx` writes move to `FAILED_REVIEW` banners; Leave hub cached in SQLite (`leave_hub`); `queueOrCancelLeave` wired | `bed1726` |
| **MOB-09** | 1-month grid misaligned to col 1; no 12-month view; API truncated to 6mo Term | `teacherController.getMyCalendar` defaults to full AcademicYear (`365d`/`12` mo); `CalendarScreen` renders `Mon–Sun` aligned 7-col grid + 12-month overview | `443c3a3` |
| **MOB-10** | Missing PDF export, `PERIOD_WISE`, camera, substitutions, deep links, password/prefs/legal | Implemented `expo-print`/`expo-sharing` PDF export, `PERIOD_WISE` picker, `launchCameraAsync`, `/me/substitutions` cards, push/URL deep-link + token refresh listeners, Forgot/Reset & Change Password, notification prefs, Sign Out Other Devices & legal links | `afd39d5` |
| **MOB-11** | Tokenless/offline logout left push enabled; 5 unguarded async UI buttons | `optionalAuthenticate` on `/auth/logout` + Bearer auth + offline pending logout revocation retry; all 5 handlers guarded with `try/catch` + loading + alerts | `698763f` |
| **MOB-12** | `10/30` color pairs failed WCAG AA (`2.77:1` dark danger, `2.86:1` light amber) | Calibrated `LIGHT_PALETTE` & `DARK_PALETTE` with dedicated `cobaltFill`/`dangerFill`; **`30/30` pairs >= `4.5:1`** (min `4.91:1`) | `b708827` |
| **MOB-13** | `formatUtcDateToKey(new Date())` drifted 1 day behind IST (`00:00–05:29`) | Replaced across `CalendarScreen`, `LeaveScreen`, `TimetableScreen` with `getTodayDateKeyInTimeZone(tz)` | `443c3a3` |
| **MOB-14** | `uploadBinary` used raw `fetch`; `MAX_ATTACHMENT_BYTES` (`5 MB`) unenforced | Unified `uploadBinary` through `mobileRequest(..., { isFormData: true })`; pre-upload `5 MB` validation enforced on photos & PDFs | `bed1726` |
| **MOB-15** | `403 Educator Profile Not Linked` swallowed silently on `TodayScreen` | Explicit `profileLinkError` state renders actionable unlinked-profile card & retry control | `90c26a2` |
| **MOB-16** | Modals/forms lacked `KeyboardAvoidingView`; password fields lacked autocomplete disable | Added `KeyboardAvoidingView` on all form screens/modals + `autoCorrect={false}` / `spellCheck={false}` on password fields | `b708827` |
| **MOB-17** | `2` targets at `36px`; missing roles/labels; `numberOfLines={1}`; portrait lock; invalid iOS `'monospace'` | `MIN_TOUCH_TARGET = 48`; `accessibilityRole`/`Label`/`State` added; `useReduceMotion` gates modal slides; `orientation: 'default'`; `Menlo` on iOS; truncation removed | `b708827` |
| **MOB-18** | Unvirtualized `ScrollView` `.map()`; ignored `ETag` / `304` caching | `FlatList` across `Today`, `Timetable`, `Leave`, `AlertsProfile`; `If-None-Match` + `304` `etagResponseCache` + CORS `ETag`/`If-None-Match` | `0545eba` |
| **MOB-19** | Missing `icon`/`splash`/`adaptiveIcon`; zero mobile CI or E2E | Generated valid `1024x1024` store PNG assets; added `mobile-quality-and-bundle`, `mobile-ios-prebuild-smoke` (`macos-latest`), & `mobile-maestro-e2e` CI jobs | `5ad332b`, `0545eba` |
| **MOB-20** | No `ErrorBoundary`, CSPRNG UUID, i18n, screen privacy, TLS docs, or audit fixes; `22` vulns (`3 high`) | Added `ErrorBoundary`, `reportMobileError` redaction, `Crypto.randomUUID()`, `en`/`hi` i18n (`expo-localization`), `expo-screen-capture` privacy, `docs/MOBILE_TLS_PINNING.md`, Maestro 8-flow suite, and **`0` High/Critical** audit overrides | `0545eba` |
| **MOB-21** | `TimetableScreen` omitted `examSessions`; `LoginScreen` lacked code debounce | `TimetableScreen` renders `examSessions` (incl. PDF export); `LoginScreen` auto-verifies institute code with `400ms` debounce | `443c3a3` |

### 11.3 Checks Not Runnable on This Windows Workstation (Explicitly Tracked)
The following runtime/native checks require Android SDK, macOS/Xcode, EAS credentials, or physical mobile devices and remain to be executed in CI (`macos-latest` / Android emulator) or on hardware:
1. **Android Emulator / Physical Device Build & UI Matrix:** `npx expo prebuild --platform android`, `./gradlew assembleRelease` / EAS APK/AAB, TalkBack walkthrough, gesture vs 3-button nav, `FLAG_SECURE` screenshot block verification, and biometric fingerprint enrollment change test.
2. **macOS Xcode Archive / iOS Simulator / Physical Device Matrix:** `npx expo prebuild --platform ios`, Xcode 26 archive, VoiceOver walkthrough, Dynamic Island / iPad landscape split-screen layout, real APNs / Expo push tap wakeups from killed state, and native `expo-print` share sheet.
3. **Live Maestro E2E Execution (`apps/mobile/e2e/maestro/*.yaml`):** Validated structurally (`8` YAML flows + CI runner job), awaiting Android Emulator / iOS Simulator runtime execution via `workflow_dispatch` or local macOS/Android SDK host.
4. **Native TLS Pinning (`docs/MOBILE_TLS_PINNING.md`) & Perfetto / Instruments Profiling:** Edge SPKI pins must be populated via EAS environment secrets (`EXPO_PUBLIC_TLS_SPKI_PINS`) prior to store submission, followed by MITM proxy pin rejection verification and cold-start/memory profiling.
