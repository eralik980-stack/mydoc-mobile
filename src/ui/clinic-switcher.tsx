import { ScrollView, View } from 'react-native';
import type { Clinic } from '@/core/gateway/gateway';
import { C, Chip, T } from './kit';

/** Переключатель клиники и филиала. Филиалы группируются в организацию по БИН. */
export function ClinicSwitcher({ clinics, value, onChange, label = 'Клиника и филиал' }: { clinics: Clinic[]; value: number | null; onChange: (branchId: number) => void; label?: string }) {
  return (
    <View style={{ gap: 8 }}>
      <T.Label>{label}</T.Label>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {clinics.flatMap((c) =>
          c.branches.map((b) => (
            <Chip
              key={b.id}
              active={value === b.id}
              label={c.title}
              sub={b.short_name.split('·')[1]?.trim() ?? 'Основной филиал'}
              onPress={() => onChange(b.id)}
            />
          )),
        )}
      </ScrollView>
      <View style={{ height: 1, backgroundColor: C.line }} />
    </View>
  );
}
