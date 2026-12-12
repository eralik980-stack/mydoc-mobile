// Шаблоны протоколов. В MyDoc API v1.1 нет метода получения шаблонов (см. docs/API_GAPS.md),
// поэтому структура восстановлена по реальному формату приёма GET /patient-seeing:
// details[] = { group_num, group_name, data }. Каждое поле шаблона → одна группа.
// Как только MyDoc отдаст шаблоны через API, этот файл заменяется загрузкой с сервера — формат тот же.

export type TemplateField = {
  key: string;
  label: string; // = group_name в patient-seeing
  kind: 'text' | 'multiline' | 'icd10' | 'pressure';
  required: boolean;
  placeholder?: string;
  presets?: string[];
};

export type ProtocolTemplate = { id: string; title: string; serviceIds: number[]; fields: TemplateField[] };

const complaints: TemplateField = { key: 'complaints', label: 'Жалобы', kind: 'multiline', required: true, placeholder: 'Со слов пациента' };
const diagnosis: TemplateField = { key: 'diagnosis', label: 'Диагноз (МКБ-10)', kind: 'icd10', required: true, placeholder: 'Например: I10 Эссенциальная гипертензия' };
const prescriptions: TemplateField = { key: 'prescriptions', label: 'Назначения', kind: 'multiline', required: false, placeholder: 'Препарат, доза, кратность, длительность' };
const recommendations: TemplateField = {
  key: 'recommendations', label: 'Рекомендации', kind: 'multiline', required: false,
  presets: ['Повторный приём через 2 недели', 'Контроль АД утром и вечером, вести дневник', 'Сдать общий анализ крови', 'Дробное питание, исключить острое'],
};

export const TEMPLATES: ProtocolTemplate[] = [
  {
    id: 'therapist-consult',
    title: 'Консультация терапевта',
    serviceIds: [1001, 1004, 2003],
    fields: [
      complaints,
      { key: 'anamnesis', label: 'Анамнез заболевания', kind: 'multiline', required: false },
      { key: 'status', label: 'Объективный статус', kind: 'multiline', required: true, presets: ['Состояние удовлетворительное. Кожные покровы обычной окраски.'] },
      { key: 'bp', label: 'Артериальное давление', kind: 'pressure', required: true, placeholder: '120/80' },
      diagnosis,
      prescriptions,
      recommendations,
    ],
  },
  {
    id: 'cardiologist-consult',
    title: 'Консультация кардиолога',
    serviceIds: [2001],
    fields: [complaints, { key: 'ecg', label: 'ЭКГ', kind: 'multiline', required: true }, { key: 'bp', label: 'Артериальное давление', kind: 'pressure', required: true, placeholder: '120/80' }, diagnosis, prescriptions, recommendations],
  },
  {
    id: 'ecg',
    title: 'ЭКГ с расшифровкой',
    serviceIds: [2002],
    fields: [{ key: 'ecg', label: 'ЭКГ', kind: 'multiline', required: true, presets: ['Ритм синусовый, ЧСС 70, ЭОС не отклонена.'] }, { key: 'conclusion', label: 'Заключение', kind: 'multiline', required: true }],
  },
  {
    id: 'us-abdomen',
    title: 'УЗИ органов брюшной полости',
    serviceIds: [1002],
    fields: [
      { key: 'liver', label: 'Печень', kind: 'multiline', required: true, presets: ['Не увеличена, контуры ровные, эхоструктура однородная.'] },
      { key: 'gallbladder', label: 'Желчный пузырь', kind: 'multiline', required: true, presets: ['Обычной формы, стенки не утолщены, конкрементов нет.'] },
      { key: 'pancreas', label: 'Поджелудочная железа', kind: 'multiline', required: true, presets: ['Размеры в норме, эхоструктура однородная.'] },
      { key: 'spleen', label: 'Селезёнка', kind: 'multiline', required: true, presets: ['Не увеличена, структура однородная.'] },
      { key: 'conclusion', label: 'Заключение', kind: 'multiline', required: true },
    ],
  },
  {
    id: 'us-thyroid',
    title: 'УЗИ щитовидной железы',
    serviceIds: [3002],
    fields: [
      { key: 'volume', label: 'Объём железы', kind: 'text', required: true, placeholder: 'Правая доля … мл, левая … мл' },
      { key: 'structure', label: 'Эхоструктура', kind: 'multiline', required: true, presets: ['Однородная, узловых образований нет.'] },
      { key: 'conclusion', label: 'Заключение', kind: 'multiline', required: true },
    ],
  },
  {
    id: 'pediatric-consult',
    title: 'Консультация педиатра',
    serviceIds: [3001],
    fields: [complaints, { key: 'status', label: 'Объективный статус', kind: 'multiline', required: true }, diagnosis, prescriptions, recommendations],
  },
  {
    id: 'certificate',
    title: 'Справка о посещении',
    serviceIds: [],
    fields: [{ key: 'purpose', label: 'Справка выдана для предъявления', kind: 'text', required: true, placeholder: 'по месту работы' }, { key: 'note', label: 'Примечание', kind: 'multiline', required: false }],
  },
];

export function templateForService(serviceId: number | undefined): ProtocolTemplate {
  return TEMPLATES.find((t) => serviceId !== undefined && t.serviceIds.includes(serviceId)) ?? TEMPLATES[0];
}

const ICD10 = /^[A-TV-Z]\d{2}(\.\d{1,2})?\s+\S/i;
const PRESSURE = /^\d{2,3}\/\d{2,3}$/;

/** Проверка заполнения: обязательность и формат — как в десктопном шаблоне MyDoc. */
export function validateProtocol(t: ProtocolTemplate, values: Record<string, string>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of t.fields) {
    const v = (values[f.key] ?? '').trim();
    if (f.required && !v) errors[f.key] = 'Обязательное поле';
    else if (v && f.kind === 'icd10' && !ICD10.test(v)) errors[f.key] = 'Код МКБ-10 и название, например «J06.9 ОРВИ»';
    else if (v && f.kind === 'pressure' && !PRESSURE.test(v)) errors[f.key] = 'Формат: 120/80';
  }
  return errors;
}

/** Шаблон + значения → details[] в формате patient-seeing */
export function toSeeingDetails(t: ProtocolTemplate, values: Record<string, string>) {
  const rows = [{ group_num: 1, group_name: 'Шаблон', data: t.title }];
  t.fields.forEach((f, i) => {
    const v = (values[f.key] ?? '').trim();
    if (v) rows.push({ group_num: i + 2, group_name: f.label, data: v });
  });
  return rows;
}
