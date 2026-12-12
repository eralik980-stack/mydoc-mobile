import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { useApi, useSession } from '@/services/session';
import { AppointmentCard } from '@/ui/appointment-card';
import { Button, C, Card, Empty, ErrorBox, Loading, Row, Screen, Section, T, useLoad } from '@/ui/kit';

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер';
}

export default function PatientHome() {
  const api = useApi();
  const { session } = useSession();
  const appts = useLoad(() => api.myAppointments(), [api]);
  const clinics = useLoad(() => api.patientClinics(), [api]);
  const first = session?.name.split(' ')[1] ?? '';
  const reload = () => (appts.reload(), clinics.reload());

  return (
    <Screen onRefresh={reload} refreshing={appts.loading}>
      <View style={{ gap: 2, marginBottom: 4 }}>
        <T.H1>
          {greeting()}
          {first ? `, ${first}` : ''}
        </T.H1>
        <T.Muted>Данные из MyDoc по всем вашим клиникам</T.Muted>
      </View>

      <Section title="Предстоящие записи">
        {appts.error ? <ErrorBox error={appts.error} onRetry={appts.reload} /> : null}
        {appts.loading && !appts.data ? <Loading /> : null}
        {appts.data && appts.data.upcoming.length === 0 ? <Empty title="Нет предстоящих записей" text="Запишитесь к врачу в любой из ваших клиник" /> : null}
        {appts.data?.upcoming.map((a) => (
          <AppointmentCard key={a.id} a={a} today={appts.data!.today} onPress={() => router.push({ pathname: '/appointment/[id]', params: { id: String(a.id) } })} />
        ))}
        <Button title="Записаться к врачу" onPress={() => router.push('/patient/book')} />
      </Section>

      <Section title="Мои клиники">
        {clinics.data?.mine.map((c) => (
          <Card key={c.bin}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T.H2>{c.title}</T.H2>
              <Text style={{ color: C.muted, fontSize: 13 }}>{c.branches.length > 1 ? `${c.branches.length} филиала` : '1 филиал'}</Text>
            </Row>
            {c.branches.map((b) => (
              <T.Muted key={b.id} numberOfLines={2}>
                {b.name.split(/—/)[1]?.trim() ?? b.name}
              </T.Muted>
            ))}
          </Card>
        ))}
        {session?.patient?.skippedCards ? (
          <Card style={{ backgroundColor: C.blueSoft, borderColor: C.blueSoft }}>
            <T.P style={{ fontWeight: '600' }}>На ваш номер есть ещё {session.patient.skippedCards} карточка с другим ИИН</T.P>
            <T.Muted>Например, ребёнка. Она не показана в вашем кабинете: карточки связываются по ИИН, чтобы не смешивать медицинские данные разных людей.</T.Muted>
          </Card>
        ) : null}
      </Section>

      {appts.data && appts.data.past[0] ? (
        <Section title="Последний приём">
          <AppointmentCard
            a={appts.data.past[0]}
            today={appts.data.today}
            onPress={() => appts.data!.past[0].seeingId && router.push({ pathname: '/visit/[id]', params: { id: String(appts.data!.past[0].seeingId) } })}
          />
        </Section>
      ) : null}
    </Screen>
  );
}
