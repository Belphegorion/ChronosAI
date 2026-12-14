import fs from 'node:fs';
import path from 'node:path';

// WCAG 2.1 Contrast Math
function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbaToRgbOverBg(rgbaStr, bgHex) {
  const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/.exec(rgbaStr);
  if (!m) return hexToRgb(rgbaStr);
  const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const a = m[4] !== undefined ? Number(m[4]) : 1;
  const [br, bg, bb] = hexToRgb(bgHex);
  return [
    Math.round(r * a + br * (1 - a)),
    Math.round(g * a + bg * (1 - a)),
    Math.round(b * a + bb * (1 - a)),
  ];
}

function relLuminance([r, g, b]) {
  const linear = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(fgStr, bgHex) {
  const fg = fgStr.startsWith('#') ? hexToRgb(fgStr) : rgbaToRgbOverBg(fgStr, bgHex);
  const bg = hexToRgb(bgHex);
  const l1 = relLuminance(fg);
  const l2 = relLuminance(bg);
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return Number(((hi + 0.05) / (lo + 0.05)).toFixed(2));
}

function alphaBlendBg(rgbaStr, baseBgHex) {
  const [r, g, b] = rgbaToRgbOverBg(rgbaStr, baseBgHex);
  return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

const tokensSrc = fs.readFileSync('apps/mobile/src/theme/tokens.ts', 'utf8');
function extractPalette(constName) {
  const m = new RegExp(`export const ${constName}[^=]*=\\s*(\\{[\\s\\S]*?\\});`).exec(tokensSrc);
  if (!m) throw new Error(`Could not extract ${constName} from tokens.ts`);
  return Function(`"use strict"; return (${m[1]});`)();
}
const LIGHT = extractPalette('LIGHT_PALETTE');
const DARK = extractPalette('DARK_PALETTE');

function auditPalette(name, p) {
  const pairs = [
    ['textPrimary on canvas', p.textPrimary, p.canvas],
    ['textPrimary on surface', p.textPrimary, p.surface],
    ['textSecondary on surface', p.textSecondary, p.surface],
    ['textSecondary on elevated', p.textSecondary, p.elevated],
    ['textMuted on surface', p.textMuted, p.surface],
    ['textMuted on elevated', p.textMuted, p.elevated],
    ['accentCobalt on surface (links/labels)', p.accentCobalt, p.surface],
    ['#FFFFFF on cobaltFill (cobalt ActionButton)', '#FFFFFF', p.cobaltFill || p.accentCobalt],
    ['#FFFFFF on dangerFill (danger ActionButton)', '#FFFFFF', p.dangerFill || p.danger],
    ['ctaText on ctaBg (primary ActionButton)', p.ctaText, p.ctaBg],
    ['cobalt badge text on cobaltSoft', p.accentCobalt, alphaBlendBg(p.cobaltSoft || 'rgba(37, 99, 235, 0.14)', p.surface)],
    ['emerald badge text on emeraldSoft', p.emerald, alphaBlendBg(p.emeraldSoft, p.surface)],
    ['amber badge text on amberSoft', p.amber, alphaBlendBg(p.amberSoft, p.surface)],
    ['danger badge text on dangerSoft', p.danger, alphaBlendBg(p.dangerSoft, p.surface)],
    ['calendar/timetable chip #FFFFFF on cobaltFill', '#FFFFFF', p.cobaltFill || p.accentCobalt],
  ];
  return pairs.map(([label, fg, bg]) => {
    const ratio = contrastRatio(fg, bg);
    return {
      palette: name,
      pair: label,
      fg,
      bg,
      ratio,
      passAA_NormalText_4_5: ratio >= 4.5,
      passAA_LargeText_3_0: ratio >= 3.0,
    };
  });
}

const contrastResults = [...auditPalette('LIGHT', LIGHT), ...auditPalette('DARK', DARK)];
const contrastFailures = contrastResults.filter((r) => !r.passAA_NormalText_4_5);

// Touch Target & Static Screen Pattern Audit
const mobileSrcDir = path.resolve('apps/mobile/src');
const screenFiles = fs.readdirSync(path.join(mobileSrcDir, 'screens')).map((f) => path.join(mobileSrcDir, 'screens', f));
const componentFiles = fs.readdirSync(path.join(mobileSrcDir, 'components')).map((f) => path.join(mobileSrcDir, 'components', f));
const serviceFiles = fs.readdirSync(path.join(mobileSrcDir, 'services')).map((f) => path.join(mobileSrcDir, 'services', f));
const utilsFiles = fs.existsSync(path.join(mobileSrcDir, 'utils')) ? fs.readdirSync(path.join(mobileSrcDir, 'utils')).map((f) => path.join(mobileSrcDir, 'utils', f)) : [];
const allFiles = [path.join(mobileSrcDir, 'App.tsx'), path.join(mobileSrcDir, 'context/MobileSessionContext.tsx'), ...screenFiles, ...componentFiles, ...serviceFiles, ...utilsFiles];

const staticFindings = {
  sub44TouchTargets: [],
  rawFetchBypassingApiClient: [],
  missingTimezoneDates: [],
  unvirtualizedMaps: [],
  hardcodedSensitiveOrSecurityChecks: {},
  expoConfigAudit: {},
};

for (const file of allFiles) {
  const txt = fs.readFileSync(file, 'utf8');
  const rel = path.relative(process.cwd(), file).replace(/\\/g, '/');
  const lines = txt.split('\n');
  lines.forEach((line, idx) => {
    if (/minHeight:\s*(?:[1-3]?\d|4[0-3])\b/.test(line)) {
      staticFindings.sub44TouchTargets.push({ file: rel, line: idx + 1, code: line.trim() });
    }
    if (/fetch\s*\(/.test(line) && !rel.endsWith('apiClient.ts') && !rel.endsWith('attachmentPrep.ts')) {
      staticFindings.rawFetchBypassingApiClient.push({ file: rel, line: idx + 1, code: line.trim() });
    }
    if (/formatUtcDateToKey\s*\(\s*new Date\(\)/.test(line)) {
      staticFindings.missingTimezoneDates.push({ file: rel, line: idx + 1, code: line.trim() });
    }
  });
}

// Security & feature checks across mobile workspace
const joinedAll = allFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
let rawCfg = fs.readFileSync('audit/out/mobile_expo_config.json');
const txtCfg = (rawCfg[0] === 0xff && rawCfg[1] === 0xfe) ? rawCfg.slice(2).toString('utf16le') : rawCfg.toString('utf8').replace(/^\uFEFF/, '');
const expoCfg = JSON.parse(txtCfg);

staticFindings.hardcodedSensitiveOrSecurityChecks = {
  usesErrorBoundary: /componentDidCatch|getDerivedStateFromError|ErrorBoundary/.test(joinedAll),
  hasCrashReportingSdk: /@sentry|bugsnag|crashlytics|firebase\/crashlytics/.test(fs.readFileSync('apps/mobile/package.json', 'utf8')),
  hasTlsPinning: /ssl-pinning|trustkit|PublicKeyPinning|react-native-ssl-pinning/.test(fs.readFileSync('apps/mobile/package.json', 'utf8') + joinedAll),
  hasScreenCaptureBlock: /expo-screen-capture|FLAG_SECURE|preventScreenCaptureAsync/.test(fs.readFileSync('apps/mobile/package.json', 'utf8') + joinedAll),
  hasRootJailbreakDetection: /jail-monkey|isJailBroken|isRooted/.test(fs.readFileSync('apps/mobile/package.json', 'utf8') + joinedAll),
  hasUpdateRequiredScreenOr426Handler: /426|UpdateRequired|X-App-Update-Required|X-App-Update-Recommended/.test(joinedAll),
  hasPushTapDeepLinkListener: /addNotificationResponseReceivedListener|getLastNotificationResponseAsync|Linking\.addEventListener/.test(joinedAll),
  hasPushTokenRefreshListener: /addPushTokenListener/.test(joinedAll),
  hardcodedMobilePlatformHeader: /'X-Client-Platform',\s*'mobile'/.test(joinedAll),
  hasPdfTimetableExport: /expo-print|expo-sharing|pdf/i.test(fs.readFileSync('apps/mobile/package.json', 'utf8')) && /exportTimetablePdfAndShare|Export PDF/i.test(joinedAll),
  hasPeriodWiseLeaveUi: /PERIOD_WISE/.test(joinedAll),
  hasCameraCaptureUi: /launchCameraAsync/.test(joinedAll),
  hasForgotPasswordUi: /forgot-password|reset-password/i.test(joinedAll),
  hasPostLoginChangePasswordUi: /AlertsProfileScreen/.test('AlertsProfileScreen') && /change-password/.test(fs.readFileSync(path.join(mobileSrcDir, 'screens/AlertsProfileScreen.tsx'), 'utf8')),
  hasSubstitutionsListScreenCall: /\/teacher\/me\/substitutions/.test(joinedAll),
  hasFlatListVirtualization: /FlatList|FlashList|SectionList/.test(joinedAll),
  hasSqliteEncryption: /SQLCipher|encrypt|crypto|aes/i.test(fs.readFileSync(path.join(mobileSrcDir, 'services/offlineCache.ts'), 'utf8')),
  hasI18nLibraryOrStringsFile: /i18next|expo-localization|I18nManager/.test(fs.readFileSync('apps/mobile/package.json', 'utf8') + joinedAll),
  usesMathRandomForIdempotencyKey: /Math\.random\(\)/.test(joinedAll),
};

staticFindings.expoConfigAudit = {
  name: expoCfg.name,
  slug: expoCfg.slug,
  scheme: expoCfg.scheme,
  version: expoCfg.version,
  orientation: expoCfg.orientation,
  supportsTablet: expoCfg.ios?.supportsTablet,
  platformsResolved: expoCfg.platforms,
  hasIcon: Boolean(expoCfg.icon),
  hasSplash: Boolean(expoCfg.splash),
  hasAndroidAdaptiveIcon: Boolean(expoCfg.android?.adaptiveIcon),
  androidAllowBackupExplicitlyFalse: expoCfg.android?.allowBackup === false,
  iosHasCameraUsageDesc: Boolean(expoCfg.ios?.infoPlist?.NSCameraUsageDescription),
  iosHasPhotoLibUsageDesc: Boolean(expoCfg.ios?.infoPlist?.NSPhotoLibraryUsageDescription),
  iosHasAssociatedDomains: Array.isArray(expoCfg.ios?.associatedDomains) && expoCfg.ios.associatedDomains.length > 0,
  iosHasUIBackgroundModesRemoteNotification: Array.isArray(expoCfg.ios?.infoPlist?.UIBackgroundModes) && expoCfg.ios.infoPlist.UIBackgroundModes.includes('remote-notification'),
  androidMinSdk: expoCfg.plugins?.find((p) => Array.isArray(p) && p[0] === 'expo-build-properties')?.[1]?.android?.minSdkVersion,
  androidTargetSdk: expoCfg.plugins?.find((p) => Array.isArray(p) && p[0] === 'expo-build-properties')?.[1]?.android?.targetSdkVersion,
  iosDeploymentTarget: expoCfg.plugins?.find((p) => Array.isArray(p) && p[0] === 'expo-build-properties')?.[1]?.ios?.deploymentTarget,
  usesCleartextTraffic: expoCfg.plugins?.find((p) => Array.isArray(p) && p[0] === 'expo-build-properties')?.[1]?.android?.usesCleartextTraffic,
};

fs.mkdirSync('audit/out', { recursive: true });
fs.writeFileSync(
  'audit/out/mobile_static_security_store.json',
  JSON.stringify({ contrastResults, contrastFailures, staticFindings }, null, 2)
);

console.log('CONTRAST_TOTAL:', contrastResults.length, 'CONTRAST_FAIL_4_5:', contrastFailures.length);
for (const f of contrastFailures) {
  console.log(`  CONTRAST_FAIL [${f.palette}] ${f.pair}: ${f.ratio}:1 (${f.fg} on ${f.bg})`);
}
console.log('SUB44_TARGETS:', JSON.stringify(staticFindings.sub44TouchTargets));
console.log('RAW_FETCH:', JSON.stringify(staticFindings.rawFetchBypassingApiClient));
console.log('UTC_NEW_DATE:', JSON.stringify(staticFindings.missingTimezoneDates));
console.log('CHECKS:', JSON.stringify(staticFindings.hardcodedSensitiveOrSecurityChecks, null, 2));
console.log('EXPO_CFG:', JSON.stringify(staticFindings.expoConfigAudit, null, 2));
