import { router } from 'expo-router';
import { useApi } from '@/services/session';
import { AppointmentCard } from '@/ui/appointment-card';
import { Empty, ErrorBox, Loading, Screen, Section, T, useLoad } from '@/ui/kit';

export default function History() {
  const api = useApi();
  const appts = useLoad(() => api.myAppointments(), [api]);
  const byClinic = new Map<string, NonNullable<typeof appts.data>['past']>();
  for (const a of appts.data?.past ?? []) byClinic.set(a.clinic, [...(byClinic.get(a.clinic) ?? []), a]);

  return (
    <Screen onRefresh={appts.reload} refreshing={appts.loading}>
      <T.Muted>Посещения по всем клиникам. Нажмите на приём, чтобы открыть заключение, протокол исследования и назначения.</T.Muted>
      {appts.error ? <ErrorBox error={appts.error} onRetry={appts.reload} /> : null}
      {appts.loading && !appts.data ? <Loading /> : null}
      {appts.data && appts.data.past.length === 0 ? <Empty title="Посещений пока нет" /> : null}
      {[...byClinic.entries()].map(([clinic, list]) => (
        <Section key={clinic} title={clinic}>
          {list.map((a) => (
            <AppointmentCard
              key={a.id}
              a={a}
              today={appts.data!.today}
              onPress={a.seeingId ? () => router.push({ pathname: '/visit/[id]', params: { id: String(a.seeingId) } }) : undefined}
            />
          ))}
        </Section>
      ))}
    </Screen>
  );
}
