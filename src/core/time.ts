// Время MyDoc: Asia/Almaty (UTC+5), передаётся без смещения: "YYYY-MM-DD HH:MM:SS".

const OFFSET_MS = 5 * 3600 * 1000;

const pad = (n: number) => String(n).padStart(2, '0');

/** Текущая дата в Алматы как YYYY-MM-DD */
export function almatyToday(now = Date.now()): string {
  const d = new Date(now + OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Текущее время Алматы как "YYYY-MM-DD HH:MM:SS" */
export function almatyNow(now = Date.now()): string {
  const d = new Date(now + OFFSET_MS);
  return `${almatyToday(now)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** 0 — воскресенье */
export function weekday(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** "09:30" | "09:30:00" → минуты от полуночи */
export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
}

export function fromMinutes(min: number): string {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

/** "dd.mm.YYYY" — формат дат рождения в POST /patients и /appointments */
export function toDmy(day: string): string {
  const [y, m, d] = day.split('-');
  return `${d}.${m}.${y}`;
}

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

/** "13 декабря, сб" */
export function humanDay(day: string, today?: string): string {
  if (today) {
    if (day === today) return 'Сегодня';
    if (day === addDays(today, 1)) return 'Завтра';
    if (day === addDays(today, -1)) return 'Вчера';
  }
  const [y, m, d] = day.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}, ${WEEKDAYS[weekday(day)]}${today && y !== Number(today.slice(0, 4)) ? ` ${y}` : ''}`;
}

export function shortTime(t: string): string {
  return t.slice(0, 5);
}
