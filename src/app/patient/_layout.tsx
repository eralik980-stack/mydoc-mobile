import { Redirect, Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSession } from '@/services/session';
import { C } from '@/ui/kit';

const icon = (name: keyof typeof Ionicons.glyphMap) => ({ color, size }: { color: unknown; size: number }) => <Ionicons name={name} color={color as string} size={size} />;

export default function PatientTabs() {
  const { session } = useSession();
  if (!session) return <Redirect href="/" />;
  if (session.activeRole !== 'patient') return <Redirect href="/doctor" />;
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: C.navy, tabBarInactiveTintColor: C.faint, headerTitleStyle: { color: C.text }, sceneStyle: { backgroundColor: C.bg } }}>
      <Tabs.Screen name="index" options={{ title: 'Главная', tabBarIcon: icon('home-outline') }} />
      <Tabs.Screen name="book" options={{ title: 'Запись к врачу', tabBarLabel: 'Записаться', tabBarIcon: icon('add-circle-outline') }} />
      <Tabs.Screen name="history" options={{ title: 'История и протоколы', tabBarLabel: 'История', tabBarIcon: icon('document-text-outline') }} />
      <Tabs.Screen name="payments" options={{ title: 'Платежи', tabBarIcon: icon('wallet-outline') }} />
      <Tabs.Screen name="profile" options={{ title: 'Профиль', tabBarIcon: icon('person-circle-outline') }} />
    </Tabs>
  );
}
