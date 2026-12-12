import { useState } from 'react';
import { Alert, Platform, ScrollView, Text } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useApi } from '@/services/session';
import { AppointmentCard } from '@/ui/appointment-card';
import { Button, C, Card, Chip, ErrorBox, Loading, Row, Screen, Section, T, useLoad } from '@/ui/kit';
import { humanDay, almatyToday } from '@/core/time';
import { describeError } from '@/core/gateway/gateway';

function confirmDialog(title: string, text: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(globalThis.confirm?.(`${title}\n\n${text}`) ?? true);
  return new Promise((resolve) =>
    Alert.alert(title, text, [
      { text: 'Нет', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Да, отменить', style: 'destructive', onPress: () => resolve(true) },
    ]),
  );
}

export default function Appointment() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const api = useApi();
  const appts = useLoad(() => api.myAppointments(), [api]);
  const a = appts.data?.upcoming.find((x) => x.id === Number(id));
  const [moving, setMoving] = useState(false);
  const [day, setDay] = useState<string | undefined>();
  const [time, setTime] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opts = useLoad(() => (moving && a ? api.rescheduleOptions(a.id, day) : Promise.resolve(null)), [api, moving, a?.id, day]);
  const today = almatyToday();

  if (appts.error) return <Screen><ErrorBox error={appts.error} onRetry={appts.reload} /></Screen>;
  if (!appts.data) return <Loading />;
  if (!a) return <Screen><T.P>Запись не найдена или уже отменена.</T.P></Screen>;

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      router.back();
    } catch (e) {
      setError(describeError(e).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <AppointmentCard a={a} today={appts.data.today} />
      <Card>
        <T.Label>Адрес</T.Label>
        <T.P>{a.address}</T.P>
      </Card>
      {error ? <Text style={{ color: C.bad }}>{error}</Text> : null}
      {!moving ? (
        <>
          <Button title="Перенести" kind="secondary" onPress={() => setMoving(true)} />
          <Button
            title="Отменить запись"
            kind="danger"
            loading={busy}
            onPress={async () => {
              if (await confirmDialog('Отменить запись?', `${a.services[0]?.name}, ${humanDay(a.day, today)} ${a.timeFrom}`)) act(() => api.cancel(a.id));
            }}
          />
          <T.Muted style={{ fontSize: 13 }}>Отмена и перенос — по правилам клиники; изменения сразу сохраняются в MyDoc и видны регистратуре.</T.Muted>
        </>
      ) : (
        <Section title="Новое время у того же врача">
          {opts.data ? (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {opts.data.available_dates.slice(0, 14).map((d) => (
                  <Chip key={d} label={humanDay(d, today).split(',')[0]} sub={humanDay(d).split(', ')[1]} active={opts.data!.date === d} onPress={() => (setDay(d), setTime(null))} />
                ))}
              </ScrollView>
              <Row style={{ flexWrap: 'wrap' }}>
                {opts.data.slots.map((s) => (
                  <Chip key={s.from_time} label={s.from_time} active={time === s.from_time} onPress={() => setTime(s.from_time)} />
                ))}
              </Row>
            </>
          ) : (
            <Loading label="Ищем свободные окна…" />
          )}
          <Button title="Перенести на это время" disabled={!time} loading={busy} onPress={() => act(() => api.reschedule(a.id, opts.data!.date, time!))} />
          <Button title="Не переносить" kind="ghost" onPress={() => setMoving(false)} />
        </Section>
      )}
    </Screen>
  );
}
