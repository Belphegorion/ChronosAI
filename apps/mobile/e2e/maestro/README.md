# Asquare (A²) Mobile Maestro E2E Suite (`com.asquare.teacher`)

Runs end-to-end flows on Android Emulator or iOS Simulator via [Maestro](https://maestro.mobile.dev/):

```bash
maestro test apps/mobile/e2e/maestro/01-login-and-institute.yaml
# Or full suite (excluding 08-forced-update-426 which requires backend minSupportedVersion > 1.0.0):
maestro test apps/mobile/e2e/maestro/
```
