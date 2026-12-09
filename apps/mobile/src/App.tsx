import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { MobileSessionProvider, useMobileSession } from './context/MobileSessionContext';
import { LoginScreen } from './screens/LoginScreen';
import { ForcePasswordChangeScreen } from './screens/ForcePasswordChangeScreen';
import { TodayScreen } from './screens/TodayScreen';
import { TimetableScreen } from './screens/TimetableScreen';
import { CalendarScreen } from './screens/CalendarScreen';
import { LeaveScreen } from './screens/LeaveScreen';
import { AlertsProfileScreen } from './screens/AlertsProfileScreen';
import { MIN_TOUCH_TARGET } from './theme/tokens';

type TabKey = 'today' | 'timetable' | 'calendar' | 'leave' | 'alerts';

const MainShell: React.FC = () => {
  const { isBooting, user, isLockedByBiometrics, palette, bootstrap } = useMobileSession();
  const [tab, setTab] = useState<TabKey>('today');
  const [autoOpenApply, setAutoOpenApply] = useState(false);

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
      <View style={{ flex: 1 }}>
        {tab === 'today' ? (
          <TodayScreen
            onQuickApplyLeave={() => {
              setAutoOpenApply(true);
              setTab('leave');
            }}
          />
        ) : null}
        {tab === 'timetable' ? <TimetableScreen /> : null}
        {tab === 'calendar' ? <CalendarScreen /> : null}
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
            { key: 'today', label: 'Today' },
            { key: 'timetable', label: 'Timetable' },
            { key: 'calendar', label: 'Calendar' },
            { key: 'leave', label: 'Leave' },
            { key: 'alerts', label: unread > 0 ? `Alerts (${unread})` : 'Profile' },
          ] as Array<{ key: TabKey; label: string }>
        ).map((item) => {
          const active = tab === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => setTab(item.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              style={styles.tabBtn}
            >
              <Text
                numberOfLines={1}
                style={{
                  color: active ? palette.accentCobalt : palette.textMuted,
                  fontSize: 12,
                  fontWeight: active ? '800' : '600',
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
      <MobileSessionProvider>
        <MainShell />
      </MobileSessionProvider>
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
});
