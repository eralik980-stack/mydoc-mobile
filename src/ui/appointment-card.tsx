import { View, Text } from 'react-native';
import type { AppointmentView } from '@/core/gateway/gateway';
import { humanDay } from '@/core/time';
import { Badge, C, Card, Row, T, money } from './kit';

export function statusTone(a: AppointmentView): 'ok' | 'warn' | 'bad' | 'info' {
  if (!a.active || a.status === 3) return 'bad';
  if (a.status === 4 || a.status === 5 || a.status === 2) return 'ok';
  return 'warn';
}

export function AppointmentCard({ a, today, onPress, showPatient, showClinic = true }: { a: AppointmentView; today: string; onPress?: () => void; showPatient?: boolean; showClinic?: boolean }) {
  const total = a.services.reduce((s, x) => s + x.cost, 0);
  return (
    <Card onPress={onPress}>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <Text style={{ fontSize: 13, color: C.muted, fontWeight: '600' }}>
          {humanDay(a.day, today)} · {a.timeFrom}–{a.timeTo}
        </Text>
        <Badge text={a.statusText} tone={statusTone(a)} />
      </Row>
      <View style={{ gap: 2 }}>
        <T.H2>{showPatient ? a.patientName ?? `Пациент #${a.patientId}` : a.services.map((s) => s.name).join(', ')}</T.H2>
        <T.Muted>{showPatient ? a.services.map((s) => s.name).join(', ') : a.doctor}</T.Muted>
      </View>
      {showClinic ? (
        <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
          <T.Muted numberOfLines={1} style={{ flex: 1, fontSize: 13 }}>
            {a.clinic} · {a.branch}
          </T.Muted>
          {total ? <Text style={{ fontWeight: '600', color: C.text }}>{money(total)}</Text> : null}
        </Row>
      ) : null}
    </Card>
  );
}
