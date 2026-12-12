import { useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useApi } from '@/services/session';
import { Badge, Button, C, Card, Chip, ErrorBox, Field, Loading, Row, Screen, T, useLoad, tap } from '@/ui/kit';
import { validateProtocol, type ProtocolTemplate } from '@/core/gateway/templates';
import { describeError } from '@/core/gateway/gateway';

export default function Protocol() {
  const p = useLocalSearchParams<{ branch: string; record: string; service?: string }>();
  const api = useApi();
  const templates = useLoad(() => api.templates(), [api]);
  const initial = useLoad(() => api.templateFor(p.service ? Number(p.service) : undefined), [api, p.service]);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const key = useRef(`${p.record}-${Date.now()}`);

  const t: ProtocolTemplate | undefined = useMemo(
    () => (templateId ? templates.data?.find((x) => x.id === templateId) : initial.data ?? undefined),
    [templateId, templates.data, initial.data],
  );

  if (templates.error || initial.error) return <Screen><ErrorBox error={templates.error ?? initial.error} /></Screen>;
  if (!t || !templates.data) return <Loading />;

  const set = (k: string, v: string) => {
    setValues((s) => ({ ...s, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: '' }));
  };

  const save = async () => {
    const errs = validateProtocol(t, values);
    setErrors(errs);
    if (Object.values(errs).some(Boolean)) {
      setError('Заполните обязательные поля');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await api.saveProtocol({ branchId: Number(p.branch), recordId: Number(p.record), templateId: t.id, values, idempotencyKey: key.current });
      setSaved(r.id);
    } catch (e) {
      const d = describeError(e);
      setError(d.message);
      if (d.fields) setErrors(d.fields);
    } finally {
      setBusy(false);
    }
  };

  if (saved)
    return (
      <Screen>
        <Card style={{ alignItems: 'center', paddingVertical: 28, gap: 8 }}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: C.okSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 28, color: C.ok }}>✓</Text>
          </View>
          <T.H1 style={{ fontSize: 22 }}>Протокол сохранён</T.H1>
          <T.Muted style={{ textAlign: 'center' }}>
            «{t.title}» сохранён в медкарту MyDoc (протокол №{saved}). Статус записи — «Приём состоялся». Пациент увидит заключение в своём кабинете.
          </T.Muted>
        </Card>
        <Button title="Вернуться к карточке" onPress={() => router.back()} />
      </Screen>
    );

  const required = t.fields.filter((f) => f.required).length;
  const filled = t.fields.filter((f) => f.required && (values[f.key] ?? '').trim()).length;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <Screen>
        <T.Label>Шаблон MyDoc</T.Label>
        <T.H2>{t.title}</T.H2>
        {t.id === initial.data?.id ? <T.Muted>Подобран по услуге записи. Другой шаблон можно выбрать ниже.</T.Muted> : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {/* шаблон, подобранный по услуге, всегда первый — его видно без прокрутки */}
          {[...templates.data].sort((a, b) => Number(b.id === initial.data?.id) - Number(a.id === initial.data?.id)).map((x) => (
            <Chip key={x.id} label={x.title} active={x.id === t.id} onPress={() => (setTemplateId(x.id), setErrors({}))} />
          ))}
        </ScrollView>
        <Row style={{ justifyContent: 'space-between' }}>
          <T.Muted>Обязательные поля отмечены *</T.Muted>
          <Badge tone={filled === required ? 'ok' : 'warn'} text={`${filled}/${required}`} />
        </Row>

        {t.fields.map((f) => (
          <Card key={f.key} style={{ gap: 8 }}>
            <Field
              label={`${f.label}${f.required ? ' *' : ''}`}
              placeholder={f.placeholder}
              multiline={f.kind === 'multiline'}
              keyboardType={f.kind === 'pressure' ? 'numbers-and-punctuation' : 'default'}
              value={values[f.key] ?? ''}
              onChangeText={(v) => set(f.key, v)}
              error={errors[f.key] || undefined}
            />
            {f.presets?.length ? (
              <Row style={{ flexWrap: 'wrap', gap: 6 }}>
                {f.presets.map((pr) => (
                  <Text
                    key={pr}
                    onPress={() => (tap(), set(f.key, values[f.key] ? `${values[f.key].trim()}\n${pr}` : pr))}
                    style={{ backgroundColor: C.blueSoft, color: C.navy, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, fontSize: 13, overflow: 'hidden' }}>
                    + {pr}
                  </Text>
                ))}
              </Row>
            ) : null}
          </Card>
        ))}

        {error ? <Text style={{ color: C.bad }}>{error}</Text> : null}
        <Button title="Сохранить в MyDoc" onPress={save} loading={busy} />
        <T.Muted style={{ fontSize: 12 }}>
          Протокол сохраняется в формате приёма MyDoc (patient-seeing: группа → значение). Повторное нажатие не создаёт дубль.
        </T.Muted>
      </Screen>
    </KeyboardAvoidingView>
  );
}
