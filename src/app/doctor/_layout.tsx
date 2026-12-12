import { Redirect, Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSession } from '@/services/session';
import { C } from '@/ui/kit';

const icon = (name: keyof typeof Ionicons.glyphMap) => ({ color, size }: { color: unknown; size: number }) => <Ionicons name={name} color={color as string} size={size} />;

export default function DoctorTabs() {
  const { session } = useSession();
  if (!session) return <Redirect href="/" />;
  if (session.activeRole !== 'doctor') return <Redirect href="/patient" />;
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: C.navy, tabBarInactiveTintColor: C.faint, headerTitleStyle: { color: C.text }, sceneStyle: { backgroundColor: C.bg } }}>
      <Tabs.Screen name="index" options={{ title: 'Расписание', tabBarIcon: icon('calendar-outline') }} />
      <Tabs.Screen name="profile" options={{ title: 'Профиль', tabBarIcon: icon('person-circle-outline') }} />
    </Tabs>
  );
}
