import { I18nManager } from 'react-native';
import * as Localization from 'expo-localization';

export type SupportedLocale = 'en' | 'hi';

const TRANSLATIONS: Record<SupportedLocale, Record<string, string>> = {
  en: {
    'tab.today': 'Today',
    'tab.timetable': 'Timetable',
    'tab.calendar': 'Calendar',
    'tab.leave': 'Leave',
    'tab.profile': 'Profile',
    'tab.alertsCount': 'Alerts ({count})',
    'login.title': 'Faculty Sign In',
    'login.signIn': 'Sign In',
    'today.applyLeave': 'Apply for Leave',
    'today.timelineHeader': "TODAY'S TEACHING TIMELINE ({count} Active)",
    'leave.title': 'Leave Balances & Coverage',
    'leave.applyButton': '+ Apply',
  },
  hi: {
    'tab.today': 'आज',
    'tab.timetable': 'समय-सारिणी',
    'tab.calendar': 'कैलेंडर',
    'tab.leave': 'अवकाश',
    'tab.profile': 'प्रोफ़ाइल',
    'tab.alertsCount': 'सूचनाएं ({count})',
    'login.title': 'संकाय साइन इन',
    'login.signIn': 'साइन इन करें',
    'today.applyLeave': 'अवकाश के लिए आवेदन करें',
    'today.timelineHeader': 'आज की शिक्षण समय-सारिणी ({count} सक्रिय)',
    'leave.title': 'अवकाश शेष एवं प्रतिस्थापन',
    'leave.applyButton': '+ आवेदन',
  },
};

export function resolveDeviceLocale(): SupportedLocale {
  try {
    const locales = Localization.getLocales();
    const lang = locales?.[0]?.languageCode?.toLowerCase();
    if (lang === 'hi') return 'hi';
  } catch {
    // Default to English
  }
  return 'en';
}

export function isRtlLayout(): boolean {
  try {
    const locales = Localization.getLocales();
    if (typeof locales?.[0]?.textDirection === 'string') {
      return locales[0].textDirection === 'rtl';
    }
  } catch {
    // Fallback to I18nManager
  }
  return Boolean(I18nManager.isRTL);
}

export function t(
  key: string,
  params?: Record<string, string | number>,
  locale: SupportedLocale = resolveDeviceLocale()
): string {
  const dict = TRANSLATIONS[locale] || TRANSLATIONS.en;
  let template = dict[key] ?? TRANSLATIONS.en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      template = template.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return template;
}
