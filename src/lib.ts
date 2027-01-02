import { z } from 'zod';
import type { Macro, Item, Payload, Meal, FoodLog, DailyTarget, WaterEntry } from './types';

export function localDate(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function nutrition(log: FoodLog): Macro {
  const r = log.grams / log.base.grams;
  const { kcal, p, c, f } = log.base;
  return { kcal: kcal * r, p: p * r, c: c * r, f: f * r };
}

export const WATER_MIN_ML = 1;
export const WATER_MAX_ML = 3000;
export const WATER_DEFAULT_TARGET_ML = 2500;
export const WATER_MIN_TARGET_ML = 500;
export const WATER_MAX_TARGET_ML = 6000;

export function waterFromLog(log: Pick<FoodLog, 'grams' | 'base'>): number {
  const baseMl = log.base.ml;
  if (
    typeof baseMl !== 'number' ||
    !Number.isFinite(baseMl) ||
    baseMl <= 0 ||
    !(log.base.grams > 0) ||
    !(log.grams > 0) ||
    !Number.isFinite(log.base.grams) ||
    !Number.isFinite(log.grams)
  ) {
    return 0;
  }
  return (baseMl * log.grams) / log.base.grams;
}

export function totalHydrationMl(
  waters: Pick<WaterEntry, 'ml'>[],
  logs: Pick<FoodLog, 'grams' | 'base'>[]
): number {
  const manualSum = waters.reduce(
    (s, w) => s + (Number.isFinite(w.ml) && w.ml > 0 ? w.ml : 0),
    0
  );
  const foodSum = logs.reduce((s, l) => s + waterFromLog(l), 0);
  return manualSum + foodSum;
}

export function normalizeWaterTarget(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return WATER_DEFAULT_TARGET_ML;
  const rounded = Math.round(raw);
  if (rounded < WATER_MIN_TARGET_ML || rounded > WATER_MAX_TARGET_ML) {
    return WATER_DEFAULT_TARGET_ML;
  }
  return rounded;
}

export const total = (list: Macro[]): Macro =>
  list.reduce((a, x) => ({ kcal: a.kcal + x.kcal, p: a.p + x.p, c: a.c + x.c, f: a.f + x.f }),
    { kcal: 0, p: 0, c: 0, f: 0 });

export function targetFor(date: string, targets: DailyTarget[]): DailyTarget | undefined {
  const sorted = [...targets].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  return [...sorted].reverse().find(t => t.effectiveFrom <= date) ?? sorted[0];
}

export function tdee(sex: 'pria' | 'wanita', kg: number, cm: number, age: number, activity: number) {
  const bmr = 10 * kg + 6.25 * cm - 5 * age + (sex === 'pria' ? 5 : -161);
  return Math.round(bmr * activity);
}

const num = z.number({ required_error: 'belum diisi', invalid_type_error: 'harus angka' })
  .finite('harus angka wajar').min(0, 'tidak boleh negatif');

const optionalGroup = z.preprocess(
  v => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z.string().trim().min(1, 'kosong').max(80, 'terlalu panjang').optional()
);

const optionalMl = z.preprocess(
  v => (v === null || v === undefined || v === '' ? undefined : v),
  z.number({ invalid_type_error: 'harus angka' })
    .finite('harus angka wajar')
    .min(0, 'tidak boleh negatif')
    .max(WATER_MAX_ML, `maksimal ${WATER_MAX_ML} ml`)
    .optional()
);

export const dateSchema = z.string().refine(s => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  return localDate(new Date(y, m - 1, d)) === s;
}, 'tanggal tidak valid (YYYY-MM-DD)');

export const payloadSchema = z.object({
  v: z.literal(1),
  date: dateSchema,
  meal: z.enum(['breakfast', 'lunch', 'dinner', 'snack']),
  items: z.array(z.object({
    name: z.string().trim().min(1, 'kosong').max(80, 'terlalu panjang'),
    grams: num.refine(n => n > 0, 'harus lebih dari 0'),
    kcal: num, p: num, c: num, f: num,
    group: optionalGroup,
    ml: optionalMl,
  })).min(1, 'kosong').max(30, 'maksimal 30 item'),
  note: z.string().max(200, 'maksimal 200 karakter').optional(),
});

export type ParseResult =
  | { ok: true; data: Payload; repaired: boolean }
  | { ok: false; errors: string[] };

export function parseCode(text: string): ParseResult {
  const start = text.indexOf('{'), end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return { ok: false, errors: ['Kode JSON tidak ditemukan.'] };
  const body = text.slice(start, end + 1);
  let json: unknown, repaired = false;
  try {
    json = JSON.parse(body);
  } catch {
    try {
      json = JSON.parse(body.replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, '$1'));
      repaired = true;
    } catch {
      return { ok: false, errors: ['Format JSON rusak. Pastikan desimal memakai titik (4.1).'] };
    }
  }
  const res = payloadSchema.safeParse(json);
  if (res.success) return { ok: true, data: res.data as Payload, repaired };
  return {
    ok: false,
    errors: res.error.issues.map(i => {
      const [root, idx, field] = i.path;
      const where = root === 'items' && typeof idx === 'number'
        ? `Item ${idx + 1}, ${String(field ?? 'data')}` : String(root ?? 'data');
      return `${where}: ${i.message}`;
    }),
  };
}

export function warnings(x: Item): string[] {
  const out: string[] = [];
  if (x.kcal > 3000) out.push('Lebih dari 3.000 kkal');
  if (x.p + x.c + x.f > x.grams) out.push('Total makro melebihi berat');
  const diff = Math.abs(4 * x.p + 4 * x.c + 9 * x.f - x.kcal);
  if (diff > 30 && diff > x.kcal * 0.25) out.push('Kalori tidak cocok dengan makro');
  return out;
}

export async function hashPayload(d: Payload): Promise<string> {
  const items = d.items
    .map(i => {
      const baseArr: (string | number)[] = [
        i.name.trim().toLowerCase().replace(/\s+/g, ' '),
        i.grams, i.kcal, i.p, i.c, i.f,
      ];
      if (i.group && i.group.trim()) {
        baseArr.push(i.group.trim().toLowerCase().replace(/\s+/g, ' '));
      }
      if (typeof i.ml === 'number' && Number.isFinite(i.ml) && i.ml > 0) {
        baseArr.push(`ml:${i.ml}`);
      }
      return JSON.stringify(baseArr);
    })
    .sort();
  const bytes = new TextEncoder().encode(JSON.stringify([d.date, d.meal, items]));
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
}

export function buildPrompt(date: string, meal: Meal): string {
  return `Kamu membantu mencatat gizi. Analisis makanan dari foto atau teks saya.
Cara mencari angka:
- Jika bisa mencari web, cari dulu. Urutan sumber: label kemasan dari foto saya, TKPI (panganku.org), USDA FoodData Central, situs resmi merek.
- Ambil nilai per 100 g, lalu hitung sesuai berat porsi. Bedakan mentah dan matang.
- Jika tidak bisa mencari atau tidak ketemu, tulis "perkiraan". Jangan mengarang sumber atau tautan.
Format balasan:
1. Dikenali: hidangan dan asumsi porsi (maksimal 2 kalimat).
2. Rincian per komponen: nama, gram, kkal, P, K, L.
3. Total kkal, P, K, L.
4. Analisis singkat (maksimal 3 poin): keseimbangan makro; serat, gula, garam, atau lemak jenuh; satu saran praktis.
5. Sumber per komponen: nama entri, nilai kkal per 100 g, tautan yang benar-benar dibuka, dan keyakinan (tinggi, sedang, rendah).
6. Terakhir, satu blok kode berisi JSON satu baris:
{"v":1,"date":"${date}","meal":"${meal}","items":[{"name":"","grams":0,"kcal":0,"p":0,"c":0,"f":0,"group":"","ml":0}],"note":""}
Aturan:
- Jangan memakai kurung kurawal di luar blok kode.
- Angka di penjelasan harus sama dengan di JSON.
- Satu item per jenis makanan; sertakan minyak, saus, dan minuman manis.
- Jika saya menyebut satu hidangan, rinci komponennya dan isi group dengan nama hidangan. Selain itu, hapus group.
- ml hanya untuk minuman atau kuah yang diminum. Selain itu, hapus ml.
- kcal, p, c, f adalah total porsi. Angka memakai titik desimal, tanpa satuan.
- Nama makanan dalam bahasa Indonesia. note maksimal 100 karakter.
Makanan saya:`;
}
