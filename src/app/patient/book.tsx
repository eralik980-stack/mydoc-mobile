import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useApi, useSession } from '@/services/session';
import { ClinicSwitcher } from '@/ui/clinic-switcher';
import { Button, C, Card, Chip, ErrorBox, Loading, Row, Screen, Section, T, money, useLoad, Badge } from '@/ui/kit';
import { humanDay, almatyToday } from '@/core/time';
import { describeError } from '@/core/gateway/gateway';

const newKey = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export default function Book() {
  const api = useApi();
  const { branch, setBranch } = useSession();
  const clinics = useLoad(() => api.patientClinics(), [api]);
  const branchId = branch.patient ?? clinics.data?.mine[0]?.branches[0]?.id ?? null;

  const [serviceId, setServiceId] = useState<number | null>(null);
  const [staffId, setStaffId] = useState<number | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ day: string; time: string; cost: number } | null>(null);
  // ключ идемпотентности живёт, пока пользователь не выбрал другой слот: повторный тап → та же запись
  const key = useRef(newKey());

  useEffect(() => {
    setServiceId(null);
    setStaffId(null);
    setDay(null);
    setTime(null);
    setDone(null);
  }, [branchId]);

  const services = useLoad(() => (branchId ? api.bookingServices(branchId) : Promise.resolve(null)), [api, branchId]);
  const staff = useLoad(() => (branchId && serviceId ? api.bookingStaff(branchId, serviceId) : Promise.resolve(null)), [api, branchId, serviceId]);
  const avail = useLoad(() => (branchId && serviceId && staffId ? api.availability(branchId, serviceId, staffId, day ?? undefined) : Promise.resolve(null)), [api, branchId, serviceId, staffId, day]);

  const service = services.data?.services.find((s) => s.id === serviceId);
  const doctor = staff.data?.find((s) => s.id === staffId);
  const today = almatyToday();
  const grouped = useMemo(() => {
    const cats = services.data?.categories ?? [];
    return cats.map((c) => ({ ...c, items: services.data!.services.filter((s) => s.cat_id === c.id) })).filter((c) => c.items.length);
  }, [services.data]);

  const confirm = async () => {
    if (!branchId || !serviceId || !staffId || !time || !avail.data) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.book({ branchId, serviceId, staffId, day: avail.data.date, time, idempotencyKey: key.current });
      setDone({ day: r.day, time: r.time_from, cost: r.total_cost });
      key.current = newKey();
    } catch (e) {
      setError(describeError(e).message);
      avail.reload();
    } finally {
      setBusy(false);
    }
  };

  if (done)
    return (
      <Screen>
        <Card style={{ alignItems: 'center', gap: 10, paddingVertical: 28 }}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: C.okSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 28, color: C.ok }}>✓</Text>
          </View>
          <T.H1 style={{ fontSize: 22 }}>Вы записаны</T.H1>
          <T.P style={{ textAlign: 'center' }}>
            {service?.name}
            {'\n'}
            {doctor?.fullname}
            {'\n'}
            {humanDay(done.day, today)}, {done.time}
          </T.P>
          <T.Muted style={{ textAlign: 'center' }}>Запись сохранена в MyDoc. Подтверждение и напоминания за 48 и 2 часа придут в WhatsApp.</T.Muted>
        </Card>
        <Button title="К моим записям" onPress={() => router.replace('/patient')} />
        <Button title="Записаться ещё" kind="secondary" onPress={() => (setDone(null), setTime(null))} />
      </Screen>
    );

  return (
    <Screen>
      {clinics.data ? <ClinicSwitcher clinics={clinics.data.mine} value={branchId} onChange={(id) => setBranch('patient', id)} /> : <Loading />}

      <Section title="1. Услуга">
        {services.loading && !services.data ? <Loading /> : null}
        {services.error ? <ErrorBox error={services.error} onRetry={services.reload} /> : null}
        {grouped.map((c) => (
          <View key={c.id} style={{ gap: 6 }}>
            <T.Muted style={{ fontWeight: '600' }}>{c.name}</T.Muted>
            {c.items.map((s) => (
              <Card
                key={s.id}
                onPress={() => (setServiceId(s.id), setStaffId(null), setDay(null), setTime(null))}
                style={serviceId === s.id ? { borderColor: C.navy, borderWidth: 2 } : undefined}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <T.P style={{ flex: 1, fontWeight: '600' }}>{s.name}</T.P>
                  <Text style={{ fontWeight: '700', color: C.text }}>{money(Number(s.cost))}</Text>
                </Row>
                <T.Muted>{s.duration} мин</T.Muted>
              </Card>
            ))}
          </View>
        ))}
      </Section>

      {serviceId ? (
        <Section title="2. Специалист">
          {staff.loading && !staff.data ? <Loading /> : null}
          {staff.error ? <ErrorBox error={staff.error} onRetry={staff.reload} /> : null}
          {staff.data?.length === 0 ? <T.Muted>Нет врачей с онлайн-записью на эту услугу</T.Muted> : null}
          {staff.data?.map((d) => (
            <Card key={d.id} onPress={() => (setStaffId(d.id), setDay(null), setTime(null))} style={staffId === d.id ? { borderColor: C.navy, borderWidth: 2 } : undefined}>
              <Row style={{ justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}>
                  <T.P style={{ fontWeight: '600' }}>{d.fullname}</T.P>
                  <T.Muted>{d.position}</T.Muted>
                </View>
                {d.rating ? <Badge tone="rose" text={`★ ${d.rating.toFixed(1)} · ${d.reviews_count}`} /> : null}
              </Row>
            </Card>
          ))}
        </Section>
      ) : null}

      {staffId ? (
        <Section title="3. Дата и время">
          {avail.error ? <ErrorBox error={avail.error} onRetry={avail.reload} /> : null}
          {avail.data ? (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {avail.data.available_dates.slice(0, 14).map((d) => (
                  <Chip key={d} label={humanDay(d, today).split(',')[0]} sub={humanDay(d).split(', ')[1]} active={avail.data!.date === d} onPress={() => (setDay(d), setTime(null))} />
                ))}
              </ScrollView>
              <Row style={{ flexWrap: 'wrap' }}>
                {avail.data.slots.map((s) => (
                  <Chip key={s.from_time} label={s.from_time} active={time === s.from_time} onPress={() => (setTime(s.from_time), (key.current = newKey()))} />
                ))}
              </Row>
              {avail.data.slots.length === 0 ? <T.Muted>На эту дату свободных окон нет</T.Muted> : null}
            </>
          ) : (
            <Loading label="Ищем свободные окна…" />
          )}
        </Section>
      ) : null}

      {time && avail.data ? (
        <Card style={{ backgroundColor: C.blueSoft, borderColor: C.blueSoft, gap: 10 }}>
          <T.H2>Проверьте запись</T.H2>
          <T.P>
            {service?.name} — {doctor?.fullname}
            {'\n'}
            {humanDay(avail.data.date, today)}, {time}
          </T.P>
          <T.Muted>{clinics.data?.mine.flatMap((c) => c.branches).find((b) => b.id === branchId)?.name}</T.Muted>
          <T.P style={{ fontWeight: '700' }}>{money(Number(service?.cost ?? 0))}</T.P>
          {error ? <Text style={{ color: C.bad }}>{error}</Text> : null}
          <Button title="Подтвердить запись" onPress={confirm} loading={busy} />
        </Card>
      ) : null}
    </Screen>
  );
}
