import { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useApi } from '@/services/session';
import { Badge, Button, C, Card, ErrorBox, Loading, Row, Screen, Section, T, useLoad } from '@/ui/kit';
import { humanDay, almatyToday } from '@/core/time';
import { statusTone } from '@/ui/appointment-card';
import { describeError } from '@/core/gateway/gateway';

export default function PatientCard() {
  const p = useLocalSearchParams<{ branch: string; patient: string; record?: string }>();
  const api = useApi();
  const branchId = Number(p.branch);
  const card = useLoad(() => api.patientCard(branchId, Number(p.patient)), [api, branchId, p.patient]);
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const today = almatyToday();
  const seen = useRef(false);
  // вернулись с экрана протокола — обновляем историю
  useFocusEffect(useCallback(() => { if (seen.current) card.reload(); seen.current = true; }, [card.reload]));

  if (card.error) return <Screen><ErrorBox error={card.error} onRetry={card.reload} /></Screen>;
  if (!card.data) return <Loading />;
  const { patient, visits, appointments } = card.data;
  const current = appointments.find((a) => a.id === Number(p.record));

  const setStatus = async (status: 2 | 3) => {
    if (!current) return;
    setBusy(true);
    setErr(null);
    try {
      await api.setVisitStatus(branchId, current.id, status);
      card.reload();
    } catch (e) {
      setErr(describeError(e).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen onRefresh={card.reload} refreshing={card.loading}>
      <Card>
        <T.H1 style={{ fontSize: 22 }}>{patient.fio}</T.H1>
        <T.Muted>
          {patient.sex}, {patient.age} лет · д.р. {patient.dob.split('-').reverse().join('.')}
        </T.Muted>
        <T.Muted>
          ИИН {patient.iinMasked} · +{patient.phone}
        </T.Muted>
      </Card>

      {current ? (
        <Section title="Текущий приём">
          <Card style={{ borderColor: C.navy, borderWidth: 2 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T.H2>
                {humanDay(current.day, today)}, {current.timeFrom}
              </T.H2>
              <Badge text={current.statusText} tone={statusTone(current)} />
            </Row>
            <T.Muted>{current.services.map((s) => s.name).join(', ')}</T.Muted>
            {current.seeingId ? <Badge tone="ok" text="Протокол заполнен" /> : null}
            <Button
              title={current.seeingId ? 'Заполнить ещё один протокол' : 'Открыть шаблон протокола'}
              onPress={() =>
                router.push({ pathname: '/protocol/[branch]/[record]', params: { branch: String(branchId), record: String(current.id), service: String(current.services[0]?.id ?? '') } })
              }
            />
            {current.status !== 2 ? (
              <Row>
                <Button style={{ flex: 1 }} kind="secondary" title="Пациент пришёл" loading={busy} onPress={() => setStatus(2)} />
                <Button style={{ flex: 1 }} kind="danger" title="Неявка" loading={busy} onPress={() => setStatus(3)} />
              </Row>
            ) : null}
            {err ? <Text style={{ color: C.bad }}>{err}</Text> : null}
          </Card>
        </Section>
      ) : null}

      <Section title={`История обращений · ${visits.length}`}>
        {visits.length === 0 ? (
          <Card>
            <T.Muted>В этом филиале протоколов ещё нет</T.Muted>
          </Card>
        ) : null}
        {visits.map((v) => (
          <Card key={v.id} onPress={() => setOpen(open === v.id ? null : v.id)}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <T.P style={{ fontWeight: '600' }}>{v.title}</T.P>
                <T.Muted>
                  {humanDay(v.date.slice(0, 10), today)} · {v.doctor}
                </T.Muted>
              </View>
              <Text style={{ color: C.navy, fontSize: 18 }}>{open === v.id ? '−' : '+'}</Text>
            </Row>
            {open === v.id
              ? v.groups.map((g) => (
                  <View key={g.name} style={{ marginTop: 6 }}>
                    <T.Label>{g.name}</T.Label>
                    <T.P>{g.data}</T.P>
                  </View>
                ))
              : (
                <T.Muted numberOfLines={1}>{v.groups.find((g) => g.name.startsWith('Диагноз') || g.name === 'Заключение')?.data ?? ''}</T.Muted>
              )}
          </Card>
        ))}
      </Section>

      <Section title="Записи в этом филиале">
        {appointments.slice(0, 8).map((a) => (
          <Row key={a.id} style={{ justifyContent: 'space-between', paddingHorizontal: 4 }}>
            <T.Muted style={{ flex: 1 }}>
              {humanDay(a.day, today)} {a.timeFrom} · {a.services[0]?.name}
            </T.Muted>
            <Badge text={a.statusText} tone={statusTone(a)} />
          </Row>
        ))}
      </Section>
      <T.Muted style={{ fontSize: 12 }}>Показаны данные только этого филиала. Записи пациента в других клиниках врачу не видны.</T.Muted>
    </Screen>
  );
}
