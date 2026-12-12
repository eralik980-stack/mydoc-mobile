import { Stack, ThemeProvider, DefaultTheme } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SessionProvider, useSession } from '@/services/session';
import { C } from '@/ui/kit';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: C.bg, primary: C.navy, card: C.card, text: C.text, border: C.line } };

function Root() {
  const { ready } = useSession();
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);
  if (!ready) return null;
  return (
    <Stack screenOptions={{ headerTintColor: C.navy, headerTitleStyle: { color: C.text }, headerBackButtonDisplayMode: 'minimal', contentStyle: { backgroundColor: C.bg } }}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="patient" options={{ headerShown: false }} />
      <Stack.Screen name="doctor" options={{ headerShown: false }} />
      <Stack.Screen name="visit/[id]" options={{ title: 'Протокол приёма' }} />
      <Stack.Screen name="appointment/[id]" options={{ title: 'Запись' }} />
      <Stack.Screen name="card/[branch]/[patient]" options={{ title: 'Карточка пациента' }} />
      <Stack.Screen name="protocol/[branch]/[record]" options={{ title: 'Протокол' }} />
      <Stack.Screen name="about" options={{ title: 'О прототипе' }} />
    </Stack>
  );
}

export default function Layout() {
  return (
    <ThemeProvider value={theme}>
      <StatusBar style="dark" />
      <SessionProvider>
        <Root />
      </SessionProvider>
    </ThemeProvider>
  );
}
