import React from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import {
  MIN_TOUCH_TARGET,
  RADII,
  type AsquarePalette,
} from '../theme/tokens';
import { MONO_FONT_FAMILY } from '../theme/platformFonts';

export const BrandHeader: React.FC<{
  palette: AsquarePalette;
  institutionName?: string;
  institutionCode?: string;
  logoUrl?: string | null;
  subtitle?: string;
  rightSlot?: React.ReactNode;
}> = ({ palette, institutionName, institutionCode, logoUrl, subtitle, rightSlot }) => (
  <View
    style={[
      styles.header,
      { backgroundColor: palette.surface, borderBottomColor: palette.borderHairline },
    ]}
  >
    <View style={styles.headerLeft}>
      <View
        style={[
          styles.logoBox,
          { backgroundColor: palette.elevated, borderColor: palette.borderStrong },
        ]}
      >
        {logoUrl ? (
          <Image
            source={{ uri: logoUrl }}
            accessibilityLabel={`${institutionName || 'Institution'} logo`}
            style={styles.logoImg}
            resizeMode="contain"
          />
        ) : (
          <Text style={[styles.logoFallback, { color: palette.accentCobalt }]}>A²</Text>
        )}
      </View>
      <View style={styles.headerTextWrap}>
        <Text style={[styles.headerTitle, { color: palette.textPrimary }]}>
          {institutionName || 'Asquare (A²)'}{' '}
          {institutionCode ? (
            <Text style={{ color: palette.textMuted, fontFamily: MONO_FONT_FAMILY, fontSize: 12 }}>
              [{institutionCode}]
            </Text>
          ) : null}
        </Text>
        {subtitle ? (
          <Text style={[styles.headerSub, { color: palette.textSecondary }]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </View>
    {rightSlot}
  </View>
);

export const Card: React.FC<{
  palette: AsquarePalette;
  children: React.ReactNode;
  style?: ViewStyle;
}> = ({ palette, children, style }) => (
  <View
    style={[
      styles.card,
      {
        backgroundColor: palette.surface,
        borderColor: palette.borderHairline,
      },
      style,
    ]}
  >
    {children}
  </View>
);

export const StatusBadge: React.FC<{
  label: string;
  tone: 'cobalt' | 'emerald' | 'amber' | 'danger' | 'neutral';
  palette: AsquarePalette;
}> = ({ label, tone, palette }) => {
  const toneMap = {
    cobalt: { bg: palette.cobaltSoft, fg: palette.accentCobalt },
    emerald: { bg: palette.emeraldSoft, fg: palette.emerald },
    amber: { bg: palette.amberSoft, fg: palette.amber },
    danger: { bg: palette.dangerSoft, fg: palette.danger },
    neutral: { bg: palette.elevated, fg: palette.textSecondary },
  }[tone];

  return (
    <View style={[styles.badge, { backgroundColor: toneMap.bg }]}>
      <Text style={[styles.badgeText, { color: toneMap.fg }]}>{label}</Text>
    </View>
  );
};

export const ActionButton: React.FC<{
  label: string;
  onPress: () => void;
  palette: AsquarePalette;
  variant?: 'primary' | 'cobalt' | 'outline' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  accessibilityLabel?: string;
}> = ({
  label,
  onPress,
  palette,
  variant = 'primary',
  disabled = false,
  loading = false,
  accessibilityLabel,
}) => {
  const bg =
    variant === 'cobalt'
      ? palette.cobaltFill
      : variant === 'danger'
        ? palette.dangerFill
        : variant === 'outline'
          ? palette.surface
          : palette.ctaBg;
  const fg =
    variant === 'outline'
      ? palette.textPrimary
      : variant === 'cobalt' || variant === 'danger'
        ? '#FFFFFF'
        : palette.ctaText;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: bg,
          borderColor: variant === 'outline' ? palette.borderStrong : bg,
          borderWidth: variant === 'outline' ? 1 : 0,
          opacity: disabled ? 0.5 : pressed ? 0.86 : 1,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <Text style={[styles.buttonText, { color: fg }]}>{label}</Text>
      )}
    </Pressable>
  );
};

export const LabeledInput: React.FC<
  TextInputProps & {
    label: string;
    palette: AsquarePalette;
    monospace?: boolean;
  }
> = ({ label, palette, monospace, style, secureTextEntry, autoCorrect, spellCheck, ...rest }) => (
  <View style={styles.inputGroup}>
    <Text style={[styles.inputLabel, { color: palette.textSecondary }]}>{label}</Text>
    <TextInput
      placeholderTextColor={palette.textMuted}
      secureTextEntry={secureTextEntry}
      autoCorrect={secureTextEntry ? (autoCorrect ?? false) : autoCorrect}
      spellCheck={secureTextEntry ? (spellCheck ?? false) : spellCheck}
      accessibilityLabel={rest.accessibilityLabel || label}
      style={[
        styles.input,
        {
          backgroundColor: palette.elevated,
          borderColor: palette.borderStrong,
          color: palette.textPrimary,
          fontFamily: monospace ? MONO_FONT_FAMILY : undefined,
        },
        style,
      ]}
      {...rest}
    />
  </View>
);

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 10,
  },
  logoBox: {
    width: 40,
    height: 40,
    borderRadius: RADII.card,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoImg: { width: '100%', height: '100%' },
  logoFallback: { fontSize: 18, fontWeight: '800' },
  headerTextWrap: { flex: 1 },
  headerTitle: { fontSize: 15, fontWeight: '700' },
  headerSub: { fontSize: 12, marginTop: 2 },
  card: {
    borderRadius: RADII.card,
    borderWidth: 1,
    padding: 14,
  },
  badge: {
    borderRadius: RADII.badge,
    paddingHorizontal: 8,
    paddingVertical: 3,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  button: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: RADII.button,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    fontSize: 14,
    fontWeight: '700',
  },
  inputGroup: { marginBottom: 12 },
  inputLabel: { fontSize: 12, fontWeight: '600', marginBottom: 5 },
  input: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: RADII.button,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
});
