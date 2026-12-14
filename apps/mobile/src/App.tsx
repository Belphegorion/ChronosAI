import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { MobileSessionProvider, useMobileSession } from './context/MobileSessionContext';
import { subscribePushListeners, type MobileTabTarget } from './services/pushRegistration';
import { ErrorBoundary } from './components/ErrorBoundary';
import { t } from './i18n/strings';
import { LoginScreen } from './screens/LoginScreen';
import { ForcePasswordChangeScreen } from './screens/ForcePasswordChangeScreen';
import { UpdateRequiredScreen } from './screens/UpdateRequiredScreen';
import { TodayScreen } from './screens/TodayScreen';
import { TimetableScreen } from './screens/TimetableScreen';
import { CalendarScreen } from './screens/CalendarScreen';
import { LeaveScreen } from './screens/LeaveScreen';
import { AlertsProfileScreen } from './screens/AlertsProfileScreen';
import { MIN_TOUCH_TARGET, RADII } from './theme/tokens';

type TabKey = 'today' | 'timetable' | 'calendar' | 'leave' | 'alerts';

const MainShell: React.FC = () => {
  const {
    isBooting,
    user,
    isLockedByBiometrics,
    palette,
    bootstrap,
    updateRequiredInfo,
    updateRecommendedInfo,
    dismissUpdateRecommended,
  } = useMobileSession();
  const [tab, setTab] = useState<MobileTabTarget>('today');
  const [deepLinkDateKey, setDeepLinkDateKey] = useState<string | undefined>(undefined);
  const [autoOpenApply, setAutoOpenApply] = useState(false);

  useEffect(() => {
    if (!user || user.mustChangePassword) return;
    return subscribePushListeners({
      onNavigate: ({ tab: nextTab, dateKey }) => {
        setTab(nextTab);
        if (dateKey) {
          setDeepLinkDateKey(dateKey);
        }
      },
    });
  }, [user?.id, user?.mustChangePassword]);

  if (updateRequiredInfo) {
    return <UpdateRequiredScreen info={updateRequiredInfo} />;
  }

  if (isBooting) {
    return (
      <View style={[styles.center, { backgroundColor: palette.canvas }]}>
        <ActivityIndicator size="large" color={palette.accentCobalt} />
      </View>
    );
  }

  if (!user || isLockedByBiometrics) {
    return <LoginScreen />;
  }

  if (user.mustChangePassword) {
    return <ForcePasswordChangeScreen />;
  }

  const unread = bootstrap?.unreadNotificationCount || 0;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.canvas }]}>
      <StatusBar style={palette.mode === 'dark' ? 'light' : 'dark'} />
      {updateRecommendedInfo ? (
        <View
          style={[
            styles.updateBanner,
            { backgroundColor: palette.amberSoft, borderBottomColor: palette.amber },
          ]}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ color: palette.textPrimary, fontSize: 12, fontWeight: '700' }}>
              Update v{updateRecommendedInfo.recommendedVersion || 'latest'} available
            </Text>
            {updateRecommendedInfo.detail ? (
              <Text style={{ color: palette.textSecondary, fontSize: 11 }}>
                {updateRecommendedInfo.detail}
              </Text>
            ) : null}
          </View>
          {updateRecommendedInfo.updateUrl ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open app update page"
              onPress={() => void Linking.openURL(updateRecommendedInfo.updateUrl!)}
              style={[styles.bannerBtn, { backgroundColor: palette.accentCobalt }]}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>Update</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss update notice"
            onPress={dismissUpdateRecommended}
            style={styles.bannerDismissBtn}
          >
            <Text style={{ color: palette.textPrimary, fontSize: 12, fontWeight: '700' }}>
              Dismiss
            </Text>
          </Pressable>
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        {tab === 'today' ? (
          <TodayScreen
            onQuickApplyLeave={() => {
              setAutoOpenApply(true);
              setTab('leave');
            }}
          />
        ) : null}
        {tab === 'timetable' ? <TimetableScreen focusDateKey={deepLinkDateKey} /> : null}
        {tab === 'calendar' ? <CalendarScreen focusDateKey={deepLinkDateKey} /> : null}
        {tab === 'leave' ? (
          <LeaveScreen
            autoOpenApply={autoOpenApply}
            onConsumedAutoOpen={() => setAutoOpenApply(false)}
          />
        ) : null}
        {tab === 'alerts' ? <AlertsProfileScreen /> : null}
      </View>

      <View
        style={[
          styles.tabBar,
          { backgroundColor: palette.surface, borderTopColor: palette.borderHairline },
        ]}
      >
        {(
          [
            { key: 'today', label: t('tab.today') },
            { key: 'timetable', label: t('tab.timetable') },
            { key: 'calendar', label: t('tab.calendar') },
            { key: 'leave', label: t('tab.leave') },
            {
              key: 'alerts',
              label:
                unread > 0
                  ? t('tab.alertsCount', { count: unread })
                  : t('tab.profile'),
            },
          ] as Array<{ key: TabKey; label: string }>
        ).map((item) => {
          const active = tab === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => setTab(item.key)}
              accessibilityRole="tab"
              accessibilityLabel={item.label}
              accessibilityState={{ selected: active }}
              style={styles.tabBtn}
            >
              <Text
                style={{
                  color: active ? palette.accentCobalt : palette.textMuted,
                  fontSize: 12,
                  fontWeight: active ? '800' : '600',
                  textAlign: 'center',
                }}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
};

export default function App() {
  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <MobileSessionProvider>
          <MainShell />
        </MobileSessionProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingBottom: 4,
    paddingTop: 4,
  },
  tabBtn: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  updateBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  bannerBtn: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 12,
    borderRadius: RADII.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerDismissBtn: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
