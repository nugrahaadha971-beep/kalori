import type { Meal } from './types';
import { localDate } from './lib';

export const MEAL_ORDER: Meal[] = ['breakfast', 'lunch', 'dinner', 'snack'];

export const MEAL_LABELS: Record<Meal, string> = {
  breakfast: 'Sarapan',
  lunch: 'Makan Siang',
  dinner: 'Makan Malam',
  snack: 'Camilan',
};

const ID_NUMBER = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
const ID_DECIMAL = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const ID_DATE_FULL = new Intl.DateTimeFormat('id-ID', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const ID_DATE_SHORT = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
});

export function fmtKcal(v: number): string {
  return ID_NUMBER.format(Math.round(Number.isFinite(v) ? v : 0));
}

export function fmtGram(v: number): string {
  const safe = Number.isFinite(v) ? v : 0;
  return ID_DECIMAL.format(Math.round(safe * 10) / 10);
}

export function fmtNumInput(v: number): string {
  if (!Number.isFinite(v)) return '0';
  return String(Math.round(v * 100) / 100);
}

export function parseDateLocal(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function fmtDateFull(dateStr: string): string {
  return ID_DATE_FULL.format(parseDateLocal(dateStr));
}

export function fmtDateShort(dateStr: string): string {
  return ID_DATE_SHORT.format(parseDateLocal(dateStr));
}

export function shiftDate(dateStr: string, deltaDays: number): string {
  const d = parseDateLocal(dateStr);
  d.setDate(d.getDate() + deltaDays);
  return localDate(d);
}

export function dateRangeEndingAt(endDateStr: string, count: number): string[] {
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    out.push(shiftDate(endDateStr, -i));
  }
  return out;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function buildFixMessage(errors: string[]): string {
  return `JSON sebelumnya tidak bisa dibaca karena kesalahan berikut:\n${errors
    .map((e) => `- ${e}`)
    .join('\n')}\nPerbaiki dan balas HANYA satu blok kode JSON yang valid sesuai format v:1, angka memakai titik desimal tanpa satuan, tanpa penjelasan tambahan.`;
}
