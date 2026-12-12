import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useApi, useSession } from '@/services/session';
import { ClinicSwitcher } from '@/ui/clinic-switcher';
import { AppointmentCard } from '@/ui/appointment-card';
import { C, Card, Chip, Empty, ErrorBox, Loading, Row, Screen, T, useLoad } from '@/ui/kit';
import { addDays, almatyToday, humanDay } from '@/core/time';

export default function Schedule() {
  const api = useApi();
  const { session, branch, setBranch } = useSession();
  const today = almatyToday();
  const [day, setDay] = useState(today);
  const clinics = useLoad(() => api.doctorClinics(), [api]);
  const branchId = branch.doctor ?? session?.doctor?.branchIds[0] ?? null;
  const sched = useLoad(() => (branchId ? api.schedule(branchId, day) : Promise.resolve(null)), [api, branchId, day]);
  const days = Array.from({ length: 10 }, (_, i) => addDays(today, i - 1));
  const list = sched.data?.appointments ?? [];
  const done = list.filter((a) => a.status === 2).length;

  return (
    <Screen onRefresh={sched.reload} refreshing={sched.loading}>
      <View style={{ gap: 2 }}>
        <T.H1 style={{ fontSize: 22 }}>{session?.name}</T.H1>
        <T.Muted>Показаны только клиники и филиалы, к которым у вас есть доступ в MyDoc</T.Muted>
      </View>
      {clinics.data ? <ClinicSwitcher clinics={clinics.data} value={branchId} onChange={(id) => setBranch('doctor', id)} /> : <Loading />}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {days.map((d) => (
          <Chip key={d} label={humanDay(d, today).split(',')[0]} sub={humanDay(d).split(', ')[1]} active={d === day} onPress={() => setDay(d)} />
        ))}
      </ScrollView>

      {sched.error ? <ErrorBox error={sched.error} onRetry={sched.reload} /> : null}
      {sched.loading && !sched.data ? <Loading /> : null}
      {sched.data ? (
        <Card style={{ backgroundColor: C.blueSoft, borderColor: C.blueSoft }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T.P style={{ fontWeight: '600' }}>{sched.data.workTime ? `Приём ${sched.data.workTime.from}–${sched.data.workTime.to}` : 'Нет рабочего времени в этом филиале'}</T.P>
            <Text style={{ color: C.navy, fontWeight: '700' }}>
              {done}/{list.length}
            </Text>
          </Row>
          <T.Muted>
            {list.length} записей · {done} приёмов завершено
          </T.Muted>
        </Card>
      ) : null}
      {sched.data && list.length === 0 ? <Empty title="Записей нет" text={sched.data.workTime ? 'Свободный день' : 'В этот день вы работаете в другом филиале'} /> : null}
      {list.map((a) => (
        <AppointmentCard
          key={a.id}
          a={a}
          today={today}
          showPatient
          showClinic={false}
          onPress={() => router.push({ pathname: '/card/[branch]/[patient]', params: { branch: String(a.branchId), patient: String(a.patientId), record: String(a.id) } })}
        />
      ))}
    </Screen>
  );
}
