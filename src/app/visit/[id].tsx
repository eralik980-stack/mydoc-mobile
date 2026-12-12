import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useApi } from '@/services/session';
import { Badge, C, Card, ErrorBox, Loading, Row, Screen, T, useLoad } from '@/ui/kit';
import { humanDay } from '@/core/time';

export default function Visit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const api = useApi();
  const v = useLoad(() => api.myVisit(Number(id)), [api, id]);
  if (v.error) return <Screen><ErrorBox error={v.error} onRetry={v.reload} /></Screen>;
  if (!v.data) return <Loading />;
  const d = v.data;
  return (
    <Screen>
      <Card style={{ backgroundColor: C.navy, borderColor: C.navy }}>
        <T.Muted style={{ color: '#C9D3E6' }}>
          {humanDay(d.date.slice(0, 10))} · {d.date.slice(11, 16)}
        </T.Muted>
        <T.H1 style={{ color: '#fff', fontSize: 22 }}>{d.title}</T.H1>
        <T.P style={{ color: '#E6ECF6' }}>{d.doctor}</T.P>
        <Row>
          <Badge tone="rose" text={`${d.clinic} · ${d.branch}`} />
        </Row>
      </Card>
      {d.groups.map((g) => (
        <Card key={g.name}>
          <T.Label>{g.name}</T.Label>
          <T.P>{g.data}</T.P>
        </Card>
      ))}
      <View style={{ paddingHorizontal: 4 }}>
        <T.Muted style={{ fontSize: 12 }}>Документ только для просмотра. Медицинские документы редактирует врач в MyDoc.</T.Muted>
      </View>
    </Screen>
  );
}
