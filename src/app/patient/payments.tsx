import { Text, View } from 'react-native';
import { useApi } from '@/services/session';
import { Badge, C, Card, Divider, ErrorBox, Loading, Row, Screen, Section, T, money, useLoad } from '@/ui/kit';
import { humanDay } from '@/core/time';

export default function Payments() {
  const api = useApi();
  const pays = useLoad(() => api.myPayments(), [api]);
  return (
    <Screen onRefresh={pays.reload} refreshing={pays.loading}>
      <T.Muted>Оплаты и чеки показываются отдельно по каждой клинике — финансовые данные разных организаций не суммируются.</T.Muted>
      {pays.error ? <ErrorBox error={pays.error} onRetry={pays.reload} /> : null}
      {pays.loading && !pays.data ? <Loading /> : null}
      {pays.data?.map((p) => (
        <Section key={p.branchId} title={`${p.clinic} · ${p.branch}`} right={<Text style={{ fontWeight: '700', color: C.text }}>{money(p.total)}</Text>}>
          {p.items.length === 0 ? (
            <Card>
              <T.Muted>Оплат нет</T.Muted>
            </Card>
          ) : (
            <Card style={{ gap: 10 }}>
              {p.items.map((i, idx) => (
                <View key={i.id} style={{ gap: 4 }}>
                  {idx > 0 ? <Divider /> : null}
                  <Row style={{ justifyContent: 'space-between' }}>
                    <T.P style={{ flex: 1, fontWeight: '600' }}>{i.service ?? i.kind}</T.P>
                    <Text style={{ fontWeight: '700', color: i.kind === 'Возврат' ? C.bad : C.text }}>{money(i.money)}</Text>
                  </Row>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <T.Muted>
                      {humanDay(i.date.slice(0, 10))} · {i.comment ?? i.kind}
                    </T.Muted>
                    {i.checkNumber ? <Badge text={`Чек ${i.checkNumber}`} /> : null}
                  </Row>
                </View>
              ))}
            </Card>
          )}
        </Section>
      ))}
      <Card style={{ backgroundColor: C.warnSoft, borderColor: C.warnSoft }}>
        <T.P style={{ fontWeight: '600' }}>Онлайн-оплата и бонусы</T.P>
        <T.Muted>
          Оплата через WebKassa / Kaspi и бонусные баллы подключаются к действующей интеграции MyDoc. В API v1.1 нет методов запуска оплаты и бонусного баланса — это вопрос к заказчику (см. «О прототипе»).
        </T.Muted>
      </Card>
    </Screen>
  );
}
