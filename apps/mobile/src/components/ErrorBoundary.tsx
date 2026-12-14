import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { reportMobileError } from '../services/securityHardening';
import { LIGHT_PALETTE, MIN_TOUCH_TARGET, RADII } from '../theme/tokens';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    reportMobileError(error, {
      componentStack: info?.componentStack?.slice(0, 500),
    });
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <View style={styles.container}>
        <View style={styles.card}>
          <Text style={styles.badge}>RECOVERY MODE</Text>
          <Text style={styles.title}>Something went wrong</Text>
          <Text style={styles.body}>
            Asquare (A²) caught an unexpected UI error and protected your cached schedule data.
          </Text>
          <Text style={styles.detail}>{this.state.message}</Text>
          <Pressable
            onPress={this.handleReset}
            accessibilityRole="button"
            accessibilityLabel="Reload Asquare (A²) Portal"
            style={styles.btn}
          >
            <Text style={styles.btnText}>Reload Portal</Text>
          </Pressable>
        </View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: LIGHT_PALETTE.canvas,
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: LIGHT_PALETTE.surface,
    borderColor: LIGHT_PALETTE.danger,
    borderWidth: 1,
    borderRadius: RADII.card,
    padding: 18,
  },
  badge: {
    color: LIGHT_PALETTE.danger,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginBottom: 6,
  },
  title: {
    color: LIGHT_PALETTE.textPrimary,
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 6,
  },
  body: {
    color: LIGHT_PALETTE.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 8,
  },
  detail: {
    color: LIGHT_PALETTE.textMuted,
    fontSize: 12,
    marginBottom: 16,
  },
  btn: {
    minHeight: MIN_TOUCH_TARGET,
    backgroundColor: LIGHT_PALETTE.cobaltFill,
    borderRadius: RADII.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
