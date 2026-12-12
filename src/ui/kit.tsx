import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, RefreshControl, Platform, type TextInputProps, type ViewStyle, type StyleProp } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { describeError } from '@/core/gateway/gateway';

export const C = {
  navy: '#17294A',
  navySoft: '#2A3F66',
  rose: '#D9A7B8',
  roseSoft: '#F7E9EE',
  bg: '#F4F6FA',
  card: '#FFFFFF',
  line: '#E3E8F0',
  text: '#121A2B',
  muted: '#5F6B80',
  faint: '#98A2B3',
  ok: '#1F8A5B',
  okSoft: '#E3F4EC',
  warn: '#B7791F',
  warnSoft: '#FDF3E1',
  bad: '#C0392B',
  badSoft: '#FBE9E7',
  blueSoft: '#E8EEF8',
};

export const tap = () => {
  if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => undefined);
};

export function Screen({ children, onRefresh, refreshing, padded = true, scroll = true }: { children: ReactNode; onRefresh?: () => void; refreshing?: boolean; padded?: boolean; scroll?: boolean }) {
  const insets = useSafeAreaInsets();
  const inner = <View style={[{ width: '100%', maxWidth: 640, alignSelf: 'center' }, padded && { padding: 16, gap: 12 }, { paddingBottom: 32 + insets.bottom }]}>{children}</View>;
  if (!scroll) return <View style={{ flex: 1, backgroundColor: C.bg }}>{inner}</View>;
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}>
      {inner}
    </ScrollView>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  if (onPress)
    return (
      <Pressable onPress={() => (tap(), onPress())} style={({ pressed }) => [s.card, style, pressed && { opacity: 0.85, transform: [{ scale: 0.995 }] }]}>
        {children}
      </Pressable>
    );
  return <View style={[s.card, style]}>{children}</View>;
}

export const T = {
  H1: ({ children, style }: { children: ReactNode; style?: object }) => <Text style={[s.h1, style]}>{children}</Text>,
  H2: ({ children, style }: { children: ReactNode; style?: object }) => <Text style={[s.h2, style]}>{children}</Text>,
  P: ({ children, style, numberOfLines }: { children: ReactNode; style?: object; numberOfLines?: number }) => <Text numberOfLines={numberOfLines} style={[s.p, style]}>{children}</Text>,
  Muted: ({ children, style, numberOfLines }: { children: ReactNode; style?: object; numberOfLines?: number }) => <Text numberOfLines={numberOfLines} style={[s.muted, style]}>{children}</Text>,
  Label: ({ children, style }: { children: ReactNode; style?: object }) => <Text style={[s.label, style]}>{children}</Text>,
};

export function Button({ title, onPress, kind = 'primary', loading, disabled, style }: { title: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'danger' | 'ghost'; loading?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle> }) {
  const bg = kind === 'primary' ? C.navy : kind === 'danger' ? C.badSoft : kind === 'ghost' ? 'transparent' : C.blueSoft;
  const fg = kind === 'primary' ? '#fff' : kind === 'danger' ? C.bad : C.navy;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={() => (tap(), onPress())}
      style={({ pressed }) => [s.btn, { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 }, style]}>
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[s.btnText, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Chip({ label, active, onPress, sub }: { label: string; active?: boolean; onPress: () => void; sub?: string }) {
  return (
    <Pressable onPress={() => (tap(), onPress())} style={[s.chip, active && s.chipActive]}>
      <Text style={[s.chipText, active && { color: '#fff' }]}>{label}</Text>
      {sub ? <Text style={[s.chipSub, active && { color: '#D6DEEE' }]}>{sub}</Text> : null}
    </Pressable>
  );
}

export function Badge({ text, tone = 'info' }: { text: string; tone?: 'info' | 'ok' | 'warn' | 'bad' | 'rose' }) {
  const map = { info: [C.blueSoft, C.navy], ok: [C.okSoft, C.ok], warn: [C.warnSoft, C.warn], bad: [C.badSoft, C.bad], rose: [C.roseSoft, '#8E4560'] } as const;
  const [bg, fg] = map[tone];
  return (
    <View style={[s.badge, { backgroundColor: bg }]}>
      <Text style={[s.badgeText, { color: fg }]}>{text}</Text>
    </View>
  );
}

export function Field({ label, error, ...props }: TextInputProps & { label: string; error?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <T.Label>{label}</T.Label>
      <TextInput placeholderTextColor={C.faint} {...props} style={[s.input, props.multiline && { minHeight: 88, textAlignVertical: 'top' }, error && { borderColor: C.bad }, props.style]} />
      {error ? <Text style={{ color: C.bad, fontSize: 13 }}>{error}</Text> : null}
    </View>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8 }, style]}>{children}</View>;
}

export function Divider() {
  return <View style={{ height: 1, backgroundColor: C.line, marginVertical: 4 }} />;
}

export function Loading({ label = 'Загружаем данные MyDoc…' }: { label?: string }) {
  return (
    <View style={{ padding: 32, alignItems: 'center', gap: 12 }}>
      <ActivityIndicator color={C.navy} />
      <T.Muted>{label}</T.Muted>
    </View>
  );
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const d = describeError(error);
  return (
    <Card style={{ backgroundColor: C.badSoft, borderColor: '#F2C9C3' }}>
      <T.P style={{ color: C.bad, fontWeight: '600' }}>{d.code === 'network' ? 'Нет связи' : 'Не получилось'}</T.P>
      <T.P style={{ color: C.text }}>{d.message}</T.P>
      {onRetry ? <Button title="Повторить" kind="secondary" onPress={onRetry} /> : null}
    </Card>
  );
}

export function Empty({ title, text }: { title: string; text?: string }) {
  return (
    <Card style={{ alignItems: 'center', paddingVertical: 28 }}>
      <T.H2 style={{ textAlign: 'center' }}>{title}</T.H2>
      {text ? <T.Muted style={{ textAlign: 'center' }}>{text}</T.Muted> : null}
    </Card>
  );
}

export function Section({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ gap: 8, marginTop: 6 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={s.section}>{title}</Text>
        {right}
      </Row>
      {children}
    </View>
  );
}

/** Загрузка данных с состоянием ошибки/повтора. Перезагружается при изменении deps. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const reload = useCallback(() => {
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    fn()
      .then((d) => id === seq.current && setData(d))
      .catch((e) => id === seq.current && setError(e))
      .finally(() => id === seq.current && setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(reload, [reload]);
  return { data, error, loading, reload, setData };
}

export const money = (n: number) => `${n.toLocaleString('ru-RU').replace(/,/g, ' ')} ₸`;

const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 16, padding: 16, gap: 6, borderWidth: 1, borderColor: C.line },
  h1: { fontSize: 26, fontWeight: '700', color: C.text, letterSpacing: -0.3 },
  h2: { fontSize: 17, fontWeight: '600', color: C.text },
  p: { fontSize: 15, color: C.text, lineHeight: 21 },
  muted: { fontSize: 14, color: C.muted, lineHeight: 19 },
  label: { fontSize: 13, color: C.muted, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 },
  section: { fontSize: 13, color: C.muted, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6 },
  btn: { minHeight: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  btnText: { fontSize: 16, fontWeight: '600' },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, minWidth: 64, alignItems: 'center' },
  chipActive: { backgroundColor: C.navy, borderColor: C.navy },
  chipText: { fontSize: 15, fontWeight: '600', color: C.text },
  chipSub: { fontSize: 12, color: C.muted, marginTop: 1 },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 8 },
  badgeText: { fontSize: 12, fontWeight: '700' },
  input: { borderWidth: 1, borderColor: C.line, backgroundColor: C.card, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: C.text },
});
