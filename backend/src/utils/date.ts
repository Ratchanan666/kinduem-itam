import { z } from 'zod';
import { env } from '../config/env';

// The DB session runs in UTC (see db/knex.ts). Everything a person reads as a "date" uses the business time zone.
const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: env.APP_TIMEZONE, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

function localParts(d: Date) {
  const p = Object.fromEntries(formatter.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** Today's date (YYYY-MM-DD) in the business time zone. */
export const todayIso = (now = new Date()) => localParts(now).date;
export const currentYear = (now = new Date()) => todayIso(now).slice(0, 4);

/** UTC datetime string from MySQL -> "YYYY-MM-DD HH:mm" in the business time zone. */
export function utcToLocal(value: string): string {
  const p = localParts(new Date(`${value.replace(' ', 'T')}Z`));
  return `${p.date} ${p.time}`;
}

/** Business time zone offset such as "+07:00", for CONVERT_TZ (no MySQL time zone tables needed). */
export function tzOffset(now = new Date()): string {
  const { date, time } = localParts(now);
  const min = Math.round((Date.parse(`${date}T${time}:00Z`) - Math.floor(now.getTime() / 60_000) * 60_000) / 60_000);
  const abs = Math.abs(min);
  return `${min < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

/** True only for real calendar dates (rejects 2026-02-31). */
export function isRealDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export const requiredDate = (message: string) => z.string().trim().refine(isRealDate, message);

/** Optional date: missing, null or '' becomes null. */
export const optionalDate = (message = 'วันที่ไม่ถูกต้อง (รูปแบบ YYYY-MM-DD)') =>
  requiredDate(message).optional().nullable().or(z.literal('')).transform((v) => (v ? v : null));
