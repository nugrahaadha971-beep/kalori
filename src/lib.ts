import { z } from 'zod';
import type { Macro, Item, Payload, Meal, FoodLog, DailyTarget } from './types';

export function localDate(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function nutrition(log: FoodLog): Macro {
  const r = log.grams / log.base.grams;
  const { kcal, p, c, f } = log.base;
  return { kcal: kcal * r, p: p * r, c: c * r, f: f * r };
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
      return JSON.stringify(baseArr);
    })
    .sort();
  const bytes = new TextEncoder().encode(JSON.stringify([d.date, d.meal, items]));
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
}

export function buildPrompt(date: string, meal: Meal): string {
  return `Kamu membantu mencatat gizi. Analisis makanan dari foto atau teks saya.
Format balasan:
1. Penjelasan singkat dalam bahasa Indonesia: hidangan yang dikenali dan asumsi porsi (maksimal 2 kalimat).
2. Rincian per komponen berupa daftar: nama, gram, kkal, P, K, L.
3. Total kkal dan makro, lalu satu catatan gizi singkat.
4. Terakhir, satu blok kode berisi JSON dalam satu baris seperti contoh ini:
{"v":1,"date":"${date}","meal":"${meal}","items":[{"name":"","grams":0,"kcal":0,"p":0,"c":0,"f":0,"group":""}],"note":""}
Aturan:
- Jangan memakai tanda kurung kurawal di luar blok kode JSON.
- Angka di penjelasan, daftar, dan total harus sama persis dengan di JSON.
- Satu item per jenis makanan; sertakan minyak, saus, dan minuman manis.
- Jika saya menyebut satu hidangan (mis. siomay Bandung), tetap rinci komponennya sebagai item terpisah, dan isi group semua komponen dengan nama hidangan itu. Makanan tunggal tidak perlu group.
- kcal, p, c, f adalah total untuk porsi itu (bukan per 100 g). p, c, f dalam gram.
- Angka memakai titik desimal, tanpa satuan.
- Nama makanan dalam bahasa Indonesia.
- Jika porsi tidak jelas, perkirakan dan tulis asumsinya di note (maksimal 100 karakter).
Makanan saya:`;
}
