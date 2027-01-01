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
const ID_WEIGHT = new Intl.NumberFormat('id-ID', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const ID_PORTION = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });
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

export function roundWeightKg(kg: number): number {
  return Math.round(kg * 10) / 10;
}

export function parseWeightInput(raw: string): number {
  const normalized = raw.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return NaN;
  const val = Number(normalized);
  return Number.isFinite(val) ? val : NaN;
}

export function fmtWeight(v: number): string {
  const safe = Number.isFinite(v) ? v : 0;
  return ID_WEIGHT.format(roundWeightKg(safe));
}

export function portionCount(grams: number, baseGrams: number): number {
  if (!(baseGrams > 0) || !(grams > 0) || !Number.isFinite(grams) || !Number.isFinite(baseGrams)) {
    return 1;
  }
  return grams / baseGrams;
}

export function stepPortionUp(currentN: number): number {
  const safe = Number.isFinite(currentN) && currentN > 0 ? currentN : 1;
  const rounded = Math.round(safe * 100) / 100;
  if (Math.abs(rounded - Math.round(rounded)) < 1e-6) {
    return Math.max(1, Math.round(rounded) + 1);
  }
  return Math.max(1, Math.ceil(rounded));
}

export function stepPortionDown(currentN: number): number {
  const safe = Number.isFinite(currentN) && currentN > 0 ? currentN : 1;
  const rounded = Math.round(safe * 100) / 100;
  if (rounded <= 1) return 1;
  if (Math.abs(rounded - Math.round(rounded)) < 1e-6) {
    return Math.max(1, Math.round(rounded) - 1);
  }
  return Math.max(1, Math.floor(rounded));
}

export function formatPortionMultiplier(n: number): string {
  const safe = Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 1;
  return ID_PORTION.format(safe);
}

export function formatFoodTitleWithPortion(name: string, grams: number, baseGrams: number): string {
  const n = portionCount(grams, baseGrams);
  const rounded = Math.round(n * 100) / 100;
  if (Math.abs(rounded - 1) < 0.01) return name;
  return `${name} ${formatPortionMultiplier(rounded)}×`;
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
