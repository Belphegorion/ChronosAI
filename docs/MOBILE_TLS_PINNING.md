# ChronosAI Mobile TLS Certificate Pinning & Rotation Plan (`MOB-20`)

## 1. Architecture
ChronosAI mobile (`com.chronosai.teacher`) enforces HTTPS-only transport (`android.usesCleartextTraffic: false`, iOS App Transport Security enabled by default). For production institutional deployments requiring MITM-resistant public-key pinning:

1. **Primary + Backup SPKI Pin Pair (Never Single-Pin):**
   Configure `EXPO_PUBLIC_TLS_SPKI_PINS` in EAS Build environment secrets with at least **two** SHA-256 SubjectPublicKeyInfo (SPKI) pins:
   - Pin 1: Current leaf/intermediate CA SPKI hash (`sha256/...`)
   - Pin 2: Pre-generated standby/backup CA SPKI hash (`sha256/...`)
2. **Android Native Enforcement (`network_security_config.xml` via Expo prebuild plugin):**
   During `expo prebuild` / EAS Build, bind `<pin-set expiration="...">` to `api.chronosai.app` (and institution custom domains) with `cleartextTrafficPermitted="false"`.
3. **iOS Native Enforcement (`NSAppTransportSecurity` -> `NSPinnedDomains`):**
   Add `NSPinnedDomains` with `NSPinnedCAIdentities` / `NSPinnedLeafIdentities` in `Info.plist` during EAS cloud macOS build so `NSURLSession` / `fetch()` enforces pinning at the OS TLS stack without custom C/C++ networking forks.

## 2. Zero-Downtime Pin Rotation Runbook
1. Publish an updated mobile release containing `[currentPin, nextPin]` at least **30 days** prior to certificate rotation, and set `AppVersionPolicy.minSupportedVersion` (`BE-11` / `MOB-03`) once adoption crosses threshold.
2. Rotate TLS certificate on edge load balancer to the key corresponding to `nextPin`.
3. In the following app release, deprecate the retired `currentPin` and introduce a fresh backup pin.

## 3. Screen-Capture Privacy (`FLAG_SECURE`)
`LeaveScreen.tsx` enables `expo-screen-capture` (`ScreenCapture.preventScreenCaptureAsync('leave-medical-privacy')`) while the medical/leave application modal is open so Android Recents thumbnails and screen recorders cannot capture sensitive leave reasons or uploaded medical certificates.
