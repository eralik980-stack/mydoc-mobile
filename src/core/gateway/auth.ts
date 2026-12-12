// Провайдер учётных записей. В MyDoc API v1.1 нет методов входа пациента/врача (см. docs/API_GAPS.md):
// пароли живут в МИС. Шлюз зависит только от этого интерфейса — настоящая реализация
// будет вызывать метод MyDoc, демо-реализация держит тестовые учётки.

export type Identity = {
  phone: string;
  /** ИИН пациента — главный ключ сопоставления карточек (ТЗ 2.4) */
  patientIin?: string;
  patientFio?: string;
  /** id врача в MyDoc (/users) */
  doctorUserId?: number;
};

export interface AuthProvider {
  verifyPassword(phone: string, password: string): Promise<Identity | null>;
  /** Отправить одноразовый код врачу в WhatsApp (в MyDoc — через Green API). Возвращает код только в демо. */
  sendDoctorOtp(phone: string): Promise<{ sent: boolean; demoCode?: string }>;
  verifyDoctorOtp(phone: string, code: string): Promise<Identity | null>;
}

export const normalizePhone = (raw: string) => {
  const d = raw.replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('8')) return '7' + d.slice(1);
  if (d.length === 10) return '7' + d;
  return d;
};

type DemoAccount = Identity & { password: string };

/** Тестовые учётки для жюри — те же, что в README. */
export const DEMO_ACCOUNTS: (DemoAccount & { title: string; hint: string })[] = [
  { title: 'Пациент', hint: 'Иванов С. П. — карточки в 2 клиниках', phone: '77010000001', password: 'demo1234', patientIin: '850312300001', patientFio: 'Иванов Сергей Петрович' },
  { title: 'Врач', hint: 'Ким О. В. — УЗИ, 2 филиала «Шипагер»', phone: '77010000003', password: 'demo1234', doctorUserId: 102 },
  { title: 'Врач + пациент', hint: 'Ахметова Д. С. — терапевт в 2 клиниках и пациент', phone: '77010000002', password: 'demo1234', doctorUserId: 101, patientIin: '880721400002', patientFio: 'Ахметова Динара Сериковна' },
];

export class DemoAuthProvider implements AuthProvider {
  private otps = new Map<string, { code: string; expires: number; attempts: number }>();
  private now: () => number;
  constructor(now: () => number = Date.now) {
    this.now = now;
  }
  private find(phone: string) {
    return DEMO_ACCOUNTS.find((a) => a.phone === normalizePhone(phone));
  }
  private strip(a: DemoAccount): Identity {
    return { phone: a.phone, patientIin: a.patientIin, patientFio: a.patientFio, doctorUserId: a.doctorUserId };
  }
  async verifyPassword(phone: string, password: string) {
    const a = this.find(phone);
    return a && a.password === password ? this.strip(a) : null;
  }
  async sendDoctorOtp(phone: string) {
    const a = this.find(phone);
    if (!a?.doctorUserId) return { sent: false };
    const code = String(100000 + Math.floor(Math.random() * 900000));
    this.otps.set(a.phone, { code, expires: this.now() + 5 * 60_000, attempts: 0 });
    return { sent: true, demoCode: code };
  }
  async verifyDoctorOtp(phone: string, code: string) {
    const a = this.find(phone);
    const o = a && this.otps.get(a.phone);
    if (!a || !o) return null;
    if (o.expires < this.now() || o.attempts >= 5) {
      this.otps.delete(a.phone);
      return null;
    }
    o.attempts++;
    if (o.code !== code.trim()) return null;
    this.otps.delete(a.phone);
    return { phone: a.phone, doctorUserId: a.doctorUserId };
  }
}
