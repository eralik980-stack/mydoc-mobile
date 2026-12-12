import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { auth, MODE } from '@/services/backend';
import { useSession } from '@/services/session';
import { DEMO_ACCOUNTS } from '@/core/gateway/auth';
import { describeError } from '@/core/gateway/gateway';
import { Button, C, Card, Field, Row, Screen, T, Badge, tap } from '@/ui/kit';

type Mode = 'password' | 'otp';

export default function Login() {
  const { session, signIn } = useSession();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<Mode>('password');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [otpSent, setOtpSent] = useState<{ sentTo: string; demoCode?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (session) return <Redirect href={session.activeRole === 'doctor' ? '/doctor' : '/patient'} />;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(describeError(e).message);
    } finally {
      setBusy(false);
    }
  };

  const loginPassword = (p = phone, pw = password) =>
    run(async () => {
      const s = await auth.login(p, pw);
      await signIn(s);
      router.replace(s.activeRole === 'doctor' ? '/doctor' : '/patient');
    });

  const sendOtp = () => run(async () => setOtpSent(await auth.requestOtp(phone)));
  const loginOtp = () =>
    run(async () => {
      const s = await auth.loginOtp(phone, code);
      await signIn(s);
      router.replace('/doctor');
    });

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ backgroundColor: C.navy, paddingTop: insets.top + 28, paddingBottom: 28, paddingHorizontal: 24 }}>
        <View style={{ width: '100%', maxWidth: 640, alignSelf: 'center', gap: 6 }}>
          <View style={{ width: 44, height: 6, borderRadius: 3, backgroundColor: C.rose, marginBottom: 10 }} />
          <Text style={{ color: '#fff', fontSize: 32, fontWeight: '800', letterSpacing: -0.5 }}>MyDoc</Text>
          <Text style={{ color: '#C9D3E6', fontSize: 16 }}>Ваши клиники, записи и протоколы — в одном приложении</Text>
        </View>
      </View>
      <Screen>
        <Row style={{ backgroundColor: C.blueSoft, borderRadius: 14, padding: 4 }}>
          {(['password', 'otp'] as Mode[]).map((m) => (
            <Pressable
              key={m}
              onPress={() => (tap(), setMode(m), setError(null))}
              style={{ flex: 1, paddingVertical: 10, borderRadius: 11, alignItems: 'center', backgroundColor: mode === m ? C.card : 'transparent' }}>
              <Text style={{ fontWeight: '600', color: mode === m ? C.navy : C.muted }}>{m === 'password' ? 'Телефон и пароль' : 'Код в WhatsApp · врач'}</Text>
            </Pressable>
          ))}
        </Row>

        <Card style={{ gap: 14 }}>
          <Field label="Номер WhatsApp" placeholder="+7 701 000 00 01" keyboardType="phone-pad" autoComplete="tel" value={phone} onChangeText={setPhone} />
          {mode === 'password' ? (
            <>
              <Field label="Пароль" placeholder="Пароль из WhatsApp при первой записи" secureTextEntry value={password} onChangeText={setPassword} onSubmitEditing={() => loginPassword()} />
              <Button title="Войти" onPress={() => loginPassword()} loading={busy} disabled={!phone || !password} />
            </>
          ) : otpSent ? (
            <>
              <T.Muted>Код отправлен в WhatsApp на {otpSent.sentTo}. Действует 5 минут.</T.Muted>
              {otpSent.demoCode ? (
                <Pressable onPress={() => setCode(otpSent.demoCode!)}>
                  <Badge tone="rose" text={`Демо: WhatsApp не подключён, код ${otpSent.demoCode} — нажмите, чтобы вставить`} />
                </Pressable>
              ) : null}
              <Field label="Код из WhatsApp" placeholder="6 цифр" keyboardType="number-pad" maxLength={6} value={code} onChangeText={setCode} onSubmitEditing={loginOtp} />
              <Button title="Войти" onPress={loginOtp} loading={busy} disabled={code.length < 6} />
              <Button title="Отправить код ещё раз" kind="ghost" onPress={sendOtp} />
            </>
          ) : (
            <Button title="Получить код в WhatsApp" onPress={sendOtp} loading={busy} disabled={!phone} />
          )}
          {error ? <Text style={{ color: C.bad, fontSize: 14 }}>{error}</Text> : null}
        </Card>

        <View style={{ gap: 8, marginTop: 8 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T.Label>Тестовый вход для жюри</T.Label>
            <Badge text={MODE === 'demo' ? 'Демо-данные MyDoc' : 'Шлюз MyDoc'} tone={MODE === 'demo' ? 'warn' : 'ok'} />
          </Row>
          {DEMO_ACCOUNTS.map((a) => (
            <Card
              key={a.phone}
              onPress={() => {
                setPhone(a.phone);
                setPassword(a.password);
                setMode('password');
                loginPassword(a.phone, a.password);
              }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <T.H2>{a.title}</T.H2>
                <Text style={{ color: C.navy, fontWeight: '600' }}>Войти →</Text>
              </Row>
              <T.Muted>{a.hint}</T.Muted>
              <T.Muted style={{ color: C.faint, fontSize: 13 }}>
                +{a.phone} · пароль {a.password}
              </T.Muted>
            </Card>
          ))}
          <Button title="Что реализовано и какие ограничения" kind="ghost" onPress={() => router.push('/about')} />
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}
