import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { useSession } from '@/services/session';
import { MODE } from '@/services/backend';
import { Badge, Button, C, Card, Row, Screen, Section, T } from './kit';

export function ProfileScreen() {
  const { session, switchRole, signOut } = useSession();
  if (!session) return null;
  const other = session.activeRole === 'doctor' ? 'patient' : 'doctor';
  const canSwitch = session.roles.includes(other);
  return (
    <Screen>
      <Card style={{ alignItems: 'center', paddingVertical: 24, gap: 8 }}>
        <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: C.navy, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#fff', fontSize: 24, fontWeight: '700' }}>
            {session.name
              .split(' ')
              .slice(0, 2)
              .map((w) => w[0])
              .join('')}
          </Text>
        </View>
        <T.H2>{session.name}</T.H2>
        <Row>
          {session.roles.map((r) => (
            <Badge key={r} text={r === 'doctor' ? 'Врач' : 'Пациент'} tone={r === session.activeRole ? 'ok' : 'info'} />
          ))}
        </Row>
      </Card>

      {canSwitch ? (
        <Section title="Роль">
          <Card>
            <T.P>Вы и врач, и пациент MyDoc. Данные ролей разделены: в роли пациента не видно расписание и пациентов, в роли врача — ваша медкарта.</T.P>
            <Button
              title={other === 'doctor' ? 'Перейти в кабинет врача' : 'Перейти в кабинет пациента'}
              onPress={async () => {
                await switchRole(other);
                router.replace(other === 'doctor' ? '/doctor' : '/patient');
              }}
            />
          </Card>
        </Section>
      ) : null}

      {session.activeRole === 'patient' ? (
        <Section title="Личные данные">
          <Card>
            <T.Muted>Телефон WhatsApp, ФИО и ИИН берутся из карточки MyDoc. Изменение данных — через регистратуру клиники: в API v1.1 нет метода редактирования профиля пациента.</T.Muted>
          </Card>
        </Section>
      ) : null}

      <Section title="Уведомления">
        <Card>
          <T.Muted>Подтверждения, переносы, отмены и напоминания за 48 и 2 часа уже приходят в WhatsApp из MyDoc (Green API). Приложение не дублирует их. Push-уведомления не реализованы в прототипе, это указано в ограничениях.</T.Muted>
        </Card>
      </Section>

      <Button title="О прототипе и ограничения" kind="secondary" onPress={() => router.push('/about')} />
      <Button
        title="Выйти"
        kind="danger"
        onPress={async () => {
          await signOut();
          router.replace('/');
        }}
      />
      <T.Muted style={{ textAlign: 'center', fontSize: 12 }}>Режим: {MODE === 'demo' ? 'демо-данные в формате MyDoc API v1.1' : 'шлюз MyDoc'}</T.Muted>
    </Screen>
  );
}
