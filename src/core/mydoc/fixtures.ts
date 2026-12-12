// Демо-данные в точном формате MyDoc API v1.1. Все люди, ИИН и телефоны вымышленные.
// Две организации (разные БИН) на одной платформе MyDoc; у первой — два филиала.

import type { Branch, Patient, Service, ServiceCategory, User, Position, UserPosition, WorkTime, JournalRecord, PatientSeeing, JournalPayment, PaymentCheck } from './types.ts';
import { addDays, weekday, fromMinutes, toMinutes } from '../time.ts';

export type MockDb = {
  today: string;
  branches: Branch[];
  patients: Patient[];
  categories: ServiceCategory[];
  services: Service[];
  users: User[];
  positions: Position[];
  userPositions: UserPosition[];
  worktime: WorkTime[];
  /** какие услуги оказывает врач (в MyDoc это настройка онлайн-записи) */
  staffServices: Record<number, number[]>;
  journal: JournalRecord[];
  seeing: PatientSeeing[];
  payments: JournalPayment[];
  checks: PaymentCheck[];
  seq: number;
};

const BIN_SHIPAGER = '180340012345';
const BIN_NUR = '200540067890';

export function createFixtures(today: string): MockDb {
  const branches: Branch[] = [
    { id: 1, name: 'Медицинский центр «Шипагер» — Центр, ул. Абая 45, Петропавловск', short_name: 'Шипагер · Центр', director: 'Мусина Г. К.', bin: BIN_SHIPAGER },
    { id: 3, name: 'Медицинский центр «Шипагер» — Север, ул. Жамбыла 112, Петропавловск', short_name: 'Шипагер · Север', director: 'Мусина Г. К.', bin: BIN_SHIPAGER },
    { id: 2, name: 'Клиника «Нұр Медикал», пр. Мангилик Ел 30, Астана', short_name: 'Нұр Медикал', director: 'Оспанов Б. Т.', bin: BIN_NUR },
  ];

  const categories: ServiceCategory[] = [
    { id: 11, branch_id: 1, name: 'Консультации' },
    { id: 12, branch_id: 1, name: 'УЗИ-диагностика' },
    { id: 31, branch_id: 3, name: 'Консультации' },
    { id: 32, branch_id: 3, name: 'УЗИ-диагностика' },
    { id: 21, branch_id: 2, name: 'Кардиология' },
    { id: 22, branch_id: 2, name: 'Консультации' },
  ];

  const svc = (id: number, branch_id: number, cat_id: number, name: string, cost: number, duration: number): Service => ({
    id, branch_id, cat_id, name, cost: String(cost), duration, isonline: 0, status: 1, show_mydoc: 1,
  });
  const services: Service[] = [
    svc(1001, 1, 11, 'Консультация терапевта', 8000, 30),
    svc(1004, 1, 11, 'Повторная консультация терапевта', 6000, 20),
    svc(1002, 1, 12, 'УЗИ органов брюшной полости', 12000, 40),
    svc(3001, 3, 31, 'Консультация педиатра', 7000, 30),
    svc(3002, 3, 32, 'УЗИ щитовидной железы', 9000, 30),
    svc(2001, 2, 21, 'Консультация кардиолога', 15000, 40),
    svc(2002, 2, 21, 'ЭКГ с расшифровкой', 6000, 20),
    svc(2003, 2, 22, 'Консультация терапевта', 10000, 30),
  ];

  const users: User[] = [
    { id: 101, fullname: 'Ахметова Динара Сериковна', username: 'akhmetova' },
    { id: 102, fullname: 'Ким Олег Викторович', username: 'kim' },
    { id: 103, fullname: 'Жумабаев Ерлан Кайратович', username: 'zhumabaev' },
    { id: 104, fullname: 'Сейткали Айгерим Нурлановна', username: 'seitkali' },
  ];
  const positions: Position[] = [
    { id: 1, name: 'Врач-терапевт', description: null, branch_id: 1 },
    { id: 2, name: 'Врач УЗИ-диагностики', description: null, branch_id: 1 },
    { id: 3, name: 'Врач-кардиолог', description: null, branch_id: 2 },
    { id: 4, name: 'Врач-педиатр', description: null, branch_id: 3 },
    { id: 5, name: 'Врач-терапевт', description: null, branch_id: 2 },
    { id: 6, name: 'Врач УЗИ-диагностики', description: null, branch_id: 3 },
  ];
  const userPositions: UserPosition[] = [
    { id: 1, user_id: 101, pos_id: 1, branch_id: 1 },
    { id: 2, user_id: 101, pos_id: 5, branch_id: 2 },
    { id: 3, user_id: 102, pos_id: 2, branch_id: 1 },
    { id: 4, user_id: 102, pos_id: 6, branch_id: 3 },
    { id: 5, user_id: 103, pos_id: 3, branch_id: 2 },
    { id: 6, user_id: 104, pos_id: 4, branch_id: 3 },
  ];
  const staffServices: Record<number, number[]> = { 101: [1001, 1004, 2003], 102: [1002, 3002], 103: [2001, 2002], 104: [3001] };

  // График: какой врач в каком филиале по дням недели (0 — вс)
  const schedule: { user: number; branch: number; days: number[]; from: string; to: string }[] = [
    { user: 101, branch: 1, days: [0, 1, 3, 5], from: '09:00', to: '17:00' },
    { user: 101, branch: 2, days: [2, 4, 6], from: '10:00', to: '18:00' },
    { user: 102, branch: 1, days: [0, 1, 2, 3], from: '08:30', to: '15:00' },
    { user: 102, branch: 3, days: [4, 5, 6], from: '09:00', to: '16:00' },
    { user: 103, branch: 2, days: [0, 1, 2, 3, 4, 5], from: '09:00', to: '17:00' },
    { user: 104, branch: 3, days: [0, 1, 2, 3, 4, 5, 6], from: '09:00', to: '15:00' },
  ];
  const worktime: WorkTime[] = [];
  let wtId = 1;
  for (let i = -40; i <= 30; i++) {
    const day = addDays(today, i);
    for (const s of schedule) {
      if (!s.days.includes(weekday(day))) continue;
      worktime.push({ id: wtId++, branch_id: s.branch, day, doc_id: s.user, time_from: s.from + ':00', time_to: s.to + ':00', user_id: s.user, is_staff: 1 });
    }
  }

  const P = (id: number, branch_id: number, fio: string, dob: string, sex: number, phone: string, iin: string, extra: Partial<Patient> = {}): Patient => ({
    id, branch_id, fio, is_teen: 0, description: null, dob, sex, phone, iin, resident: 1, passport: null, address: null, flat_num: null,
    createdate: addDays(today, -400) + ' 10:00:00', pac_city: null, online_access: 1, send_notice: 1, reg_from: 1, last_update_time: addDays(today, -1) + ' 12:00:00', ...extra,
  });
  const patients: Patient[] = [
    // Иванов: одна личность (ИИН), три карточки в разных филиалах/организациях
    P(5001, 1, 'Иванов Сергей Петрович', '1985-03-12', 1, '77010000001', '850312300001', { address: 'ул. Конституции 12' }),
    P(5003, 3, 'Иванов Сергей Петрович', '1985-03-12', 1, '77010000001', '850312300001'),
    P(5002, 2, 'Иванов Сергей Петрович', '1985-03-12', 1, '77010000001', '850312300001'),
    // Дочь на том же номере телефона — другой ИИН: не должна попасть в кабинет отца
    P(5004, 3, 'Иванова Алия Сергеевна', '2014-09-02', 0, '77010000001', '140902600011', { is_teen: 1 }),
    // Врач Ахметова — одновременно пациент «Нұр Медикал»
    P(5010, 2, 'Ахметова Динара Сериковна', '1988-07-21', 0, '77010000002', '880721400002'),
    // Прочие пациенты для расписаний
    P(5020, 1, 'Нургалиева Сауле Маратовна', '1979-11-30', 0, '77010000020', '791130400020'),
    P(5021, 1, 'Петров Андрей Николаевич', '1966-02-14', 1, '77010000021', '660214300021'),
    P(5022, 1, 'Абдрахманов Тимур Бекович', '1992-05-08', 1, '77010000022', '920508300022'),
    P(5023, 1, 'Ли Екатерина Олеговна', '1995-12-01', 0, '77010000023', '951201400023'),
    P(5024, 2, 'Касымов Аскар Жанатович', '1958-08-19', 1, '77010000024', '580819300024'),
    P(5025, 2, 'Смагулова Жанар Ериковна', '1983-04-25', 0, '77010000025', '830425400025'),
    P(5026, 2, 'Головина Ирина Павловна', '1971-10-10', 0, '77010000026', '711010400026'),
    P(5027, 3, 'Ермеков Даурен Аланович', '2019-06-15', 1, '77010000027', '190615500027', { is_teen: 1 }),
    P(5028, 3, 'Мухтарова Дана Ержановна', '2017-01-22', 0, '77010000028', '170122600028', { is_teen: 1 }),
  ];

  const db: MockDb = { today, branches, patients, categories, services, users, positions, userPositions, worktime, staffServices, journal: [], seeing: [], payments: [], checks: [], seq: 90000 };

  // --- журнал записей ---
  const rec = (patient_id: number, branch_id: number, master_id: number, dayOffset: number, time: string, service_id: number, status: number) => {
    const s = services.find((x) => x.id === service_id)!;
    const day = addDays(today, dayOffset);
    const r: JournalRecord = {
      id: ++db.seq, patient_id, dateadd: addDays(day, -3) + ' 09:00:00', day, timefrom: time + ':00', timeto: fromMinutes(toMinutes(time) + s.duration) + ':00',
      send_notice: 1, comment: null, master_id, status, rec_status: 1, token: `rec${db.seq}`, branch_id, last_update_time: addDays(day, -1) + ' 09:00:00',
      details: [{ detail_id: db.seq * 10, service_id, cost: s.cost, serv_cost: s.cost, sal_value: '0', duration: s.duration, detail_status: 1 }],
    };
    db.journal.push(r);
    return r;
  };
  const pay = (r: JournalRecord, money: string) => {
    const checkId = ++db.seq;
    db.checks.push({ id: checkId, number: `WK-${checkId}`, patient_id: r.patient_id, money, type: 2, time: r.day + ' ' + r.timeto, url: null, status: 1, branch_id: r.branch_id });
    db.payments.push({ id: ++db.seq, operation_type: 'income', record_id: r.id, master_id: r.master_id, client_id: r.patient_id, money, comment: 'Kaspi QR', status: 1, date: r.day + ' ' + r.timeto, branch_id: r.branch_id, check_id: checkId });
  };
  const see = (r: JournalRecord, groups: [string, string][]) => {
    db.seeing.push({
      id: ++db.seq, patient_id: r.patient_id, user_id: r.master_id, create_date: r.day + ' ' + r.timeto, status: 1, token: `ps${db.seq}`, branch_id: r.branch_id, last_update_time: r.day + ' ' + r.timeto,
      details: groups.map(([group_name, data], i) => ({ detail_id: db.seq * 100 + i, group_num: i + 1, group_name, data })),
    });
  };

  // История Иванова
  const v1 = rec(5001, 1, 101, -34, '10:00', 1001, 2);
  pay(v1, '8000');
  see(v1, [
    ['Шаблон', 'Консультация терапевта'],
    ['Жалобы', 'Периодические боли в эпигастрии после еды, изжога около 2 недель.'],
    ['Анамнез заболевания', 'Связывает с нерегулярным питанием. Ранее не обследовался.'],
    ['Объективный статус', 'Состояние удовлетворительное. АД 125/80 мм рт. ст., ЧСС 72. Живот мягкий, болезненный в эпигастрии.'],
    ['Диагноз (МКБ-10)', 'K29.5 Хронический гастрит неуточнённый'],
    ['Назначения', 'Омепразол 20 мг 2 раза в день за 30 минут до еды — 14 дней.'],
    ['Рекомендации', 'УЗИ органов брюшной полости. Дробное питание, исключить острое. Повторный приём через 4–5 недель.'],
  ]);
  const v2 = rec(5001, 1, 102, -27, '09:20', 1002, 2);
  pay(v2, '12000');
  see(v2, [
    ['Шаблон', 'УЗИ органов брюшной полости'],
    ['Печень', 'Не увеличена, контуры ровные, эхоструктура однородная.'],
    ['Желчный пузырь', 'Обычной формы, стенки не утолщены, конкрементов нет.'],
    ['Поджелудочная железа', 'Размеры в норме, эхогенность умеренно повышена.'],
    ['Селезёнка', 'Не увеличена, структура однородная.'],
    ['Заключение', 'Диффузные изменения поджелудочной железы. Иной патологии не выявлено.'],
    ['Файлы исследования', '3 снимка, 1 видеопетля (хранилище MyDoc)'],
  ]);
  const v3 = rec(5002, 2, 103, -12, '11:00', 2001, 2);
  pay(v3, '15000');
  see(v3, [
    ['Шаблон', 'Консультация кардиолога'],
    ['Жалобы', 'Эпизоды учащённого сердцебиения при нагрузке.'],
    ['ЭКГ', 'Ритм синусовый, ЧСС 78, ЭОС не отклонена. Единичная суправентрикулярная экстрасистола.'],
    ['Артериальное давление', '130/85 мм рт. ст.'],
    ['Диагноз (МКБ-10)', 'I49.1 Преждевременная деполяризация предсердий'],
    ['Назначения', 'Холтеровское мониторирование ЭКГ. Ограничить кофеин.'],
    ['Рекомендации', 'Контроль через 1 месяц с результатами холтера.'],
  ]);
  // Предстоящие записи Иванова
  const u1 = rec(5001, 1, 101, 2, '11:30', 1004, 4);
  pay(u1, '3000'); // предоплата
  db.journal.find((x) => x.id === u1.id)!.status = 5;
  rec(5002, 2, 103, 9, '15:00', 2002, 1);
  // Отменённая запись — не должна показываться как предстоящая
  const cancelled = rec(5001, 1, 102, 5, '10:00', 1002, 1);
  cancelled.rec_status = 0;

  // Ахметова как пациент
  const a1 = rec(5010, 2, 103, -50, '16:00', 2002, 2);
  pay(a1, '6000');
  see(a1, [['Шаблон', 'ЭКГ с расшифровкой'], ['ЭКГ', 'Ритм синусовый, ЧСС 68. Норма.'], ['Заключение', 'Патологии не выявлено.']]);

  // Расписание врачей на ближайшие дни (чтобы в кабинете врача было что открыть)
  const busy: [number, number, number, string, number][] = [
    // [patient, branch, doctor, time, service]
    [5020, 1, 101, '09:00', 1001], [5021, 1, 101, '09:30', 1004], [5022, 1, 101, '10:30', 1001], [5023, 1, 101, '13:00', 1001],
    [5024, 2, 101, '10:00', 2003], [5025, 2, 101, '11:00', 2003], [5026, 2, 101, '14:00', 2003],
    [5020, 1, 102, '08:30', 1002], [5023, 1, 102, '10:00', 1002],
    [5024, 2, 103, '09:00', 2001], [5025, 2, 103, '10:00', 2002], [5026, 2, 103, '12:00', 2001],
    [5027, 3, 104, '09:00', 3001], [5028, 3, 104, '10:00', 3001],
  ];
  for (let d = -1; d <= 6; d++) {
    const day = addDays(today, d);
    for (const [pid, br, doc, time, sid] of busy) {
      const works = worktime.some((w) => w.day === day && w.user_id === doc && w.branch_id === br);
      if (!works) continue;
      if ((pid + d) % 3 === 0 && d !== 0) continue; // разнообразие по дням
      rec(pid, br, doc, d, time, sid, d < 0 ? 2 : d === 0 ? 4 : 1);
    }
  }
  // Прошлый приём Петрова у Ахметовой — история для карточки пациента
  const pv = rec(5021, 1, 101, -20, '12:00', 1001, 2);
  see(pv, [
    ['Шаблон', 'Консультация терапевта'],
    ['Жалобы', 'Головные боли по утрам, слабость.'],
    ['Объективный статус', 'АД 155/95 мм рт. ст., ЧСС 80.'],
    ['Диагноз (МКБ-10)', 'I10 Эссенциальная (первичная) гипертензия'],
    ['Назначения', 'Лизиноприл 10 мг утром. Дневник АД.'],
    ['Рекомендации', 'Повторный приём через 2–3 недели с дневником давления.'],
  ]);

  return db;
}
