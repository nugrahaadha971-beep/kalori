# Prompt Google AI Studio: Pencatat Kalori

Cara pakai: buka Google AI Studio (mode Build), lampirkan atau tempel **seluruh isi file ini**, lalu kirim.

## Perintah

Buat aplikasi PWA pencatat kalori local-first dengan React, TypeScript, Vite, Tailwind CSS, Dexie, dexie-react-hooks, Zod 3, dan vite-plugin-pwa.

Aturan wajib:
1. JANGAN memakai Gemini API, SDK AI, API key, backend, atau permintaan jaringan apa pun. AI hanya dipakai pengguna di luar aplikasi lewat salin-tempel.
2. Salin file di bagian "Source code" **persis apa adanya**. Jangan menulis ulang, menyingkat, atau mengganti logikanya. Kamu hanya membuat UI dan konfigurasi yang memanggil fungsi-fungsi itu.
3. Semua teks UI berbahasa Indonesia. Tidak ada data contoh di database.
4. Gunakan `useLiveQuery` untuk membaca data.

Tiga layar dengan navigasi bawah:

- **Hari Ini**: pilih tanggal; sisa kalori; progres protein, karbo, lemak terhadap `targetFor()`; daftar per waktu makan dengan subtotal; ketuk item untuk ubah gramasi, waktu makan, atau angka gizi (`correctLog`); hapus dengan "Urungkan"; tambah manual.
- **Import AI**: tombol "Salin prompt" (`buildPrompt`); kotak tempel (draf disimpan di localStorage); tombol "Baca kode" (`parseCode`); tampilkan semua error dan tombol "Salin pesan perbaikan"; preview dengan centang item, ubah tanggal, waktu makan, dan angka, tampilkan `warnings()`; jika `isDuplicate()` benar, minta konfirmasi "Simpan lagi"; simpan dengan `saveImport(original, edited, raw)`.
- **Riwayat & Pengaturan**: grafik batang SVG 7/30 hari dengan garis target; rata-rata hanya dari hari yang ada catatan; form target (simpan dengan `effectiveFrom` = hari ini); kalkulator `tdee()`; export dan restore (pilih Gabung atau Ganti semua, dengan konfirmasi).

Tampilan: satu kolom di ponsel, dua kolom mulai 768 px, area sentuh minimal 44 px, mendukung mode gelap. Arah visual: bersih seperti label gizi kemasan, angka besar dengan `tabular-nums`, satu warna aksen hijau daun, garis pemisah tegas, tanpa gradasi.

PWA: `registerType: 'autoUpdate'`, manifest lengkap dengan ikon 192 dan 512, precache semua aset. Panggil `navigator.storage.persist()` saat aplikasi dibuka. Jika clipboard gagal, tampilkan teks untuk disalin manual.

## Source code

### src/types.ts

```ts
export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export interface Macro { kcal: number; p: number; c: number; f: number }
export interface Item extends Macro { name: string; grams: number }
export interface Payload { v: 1; date: string; meal: Meal; items: Item[]; note?: string }
export interface FoodLog {
  id: string; date: string; meal: Meal; name: string; grams: number;
  base: Macro & { grams: number };
  source: 'ai-import' | 'manual'; importId?: string;
  createdAt: number; updatedAt: number;
}
export interface DailyTarget {
  effectiveFrom: string; kcal: number; proteinG: number; carbsG: number; fatG: number;
}
export interface ImportRecord { id: string; hash: string; importedAt: number; raw: string }
```

### src/db.ts

```ts
import Dexie, { type Table } from 'dexie';
import type { FoodLog, DailyTarget, ImportRecord } from './types';

class AppDB extends Dexie {
  foodLogs!: Table<FoodLog, string>;
  dailyTargets!: Table<DailyTarget, string>;
  importHistory!: Table<ImportRecord, string>;
  constructor() {
    super('pencatat-kalori');
    this.version(1).stores({
      foodLogs: 'id, date, importId, createdAt',
      dailyTargets: 'effectiveFrom',
      importHistory: 'id, hash, importedAt',
    });
  }
}
export const db = new AppDB();
```

### src/lib.ts

```ts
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
    .map(i => JSON.stringify([i.name.trim().toLowerCase().replace(/\s+/g, ' '),
      i.grams, i.kcal, i.p, i.c, i.f]))
    .sort();
  const bytes = new TextEncoder().encode(JSON.stringify([d.date, d.meal, items]));
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
}

export function buildPrompt(date: string, meal: Meal): string {
  return `Kamu membantu mencatat gizi. Analisis makanan dari foto atau teks saya.
Balas HANYA satu blok kode JSON, tanpa penjelasan:
{"v":1,"date":"${date}","meal":"${meal}","items":[{"name":"","grams":0,"kcal":0,"p":0,"c":0,"f":0}],"note":""}
Aturan:
- Satu item per jenis makanan; sertakan minyak, saus, dan minuman manis.
- kcal, p, c, f adalah total untuk porsi itu (bukan per 100 g). p, c, f dalam gram.
- Angka memakai titik desimal, tanpa satuan.
- Nama makanan dalam bahasa Indonesia.
- Jika porsi tidak jelas, perkirakan dan tulis asumsinya di note (maksimal 200 karakter).
Makanan saya:`;
}
```

### src/repo.ts

```ts
import { z } from 'zod';
import { db } from './db';
import { dateSchema, hashPayload } from './lib';
import type { Payload, Item, Meal, FoodLog } from './types';

function newLog(item: Item, date: string, meal: Meal,
  source: FoodLog['source'], importId?: string): FoodLog {
  const now = Date.now();
  const { name, grams, kcal, p, c, f } = item;
  return { id: crypto.randomUUID(), date, meal, name, grams,
    base: { grams, kcal, p, c, f }, source, importId, createdAt: now, updatedAt: now };
}

export const addManual = (item: Item, date: string, meal: Meal) =>
  db.foodLogs.add(newLog(item, date, meal, 'manual'));

export const changeGrams = (id: string, grams: number) => {
  if (!(grams > 0 && Number.isFinite(grams))) throw new Error('Gramasi harus lebih dari 0');
  return db.foodLogs.update(id, { grams, updatedAt: Date.now() });
};

export const correctLog = (id: string, item: Item, meal: Meal) => {
  const { name, grams, kcal, p, c, f } = item;
  if (!(grams > 0) || [grams, kcal, p, c, f].some(n => !Number.isFinite(n) || n < 0))
    throw new Error('Angka tidak valid');
  return db.foodLogs.update(id,
    { name, meal, grams, base: { grams, kcal, p, c, f }, updatedAt: Date.now() });
};

export async function isDuplicate(original: Payload): Promise<boolean> {
  const hash = await hashPayload(original);
  const records = await db.importHistory.where('hash').equals(hash).toArray();
  for (const r of records)
    if (await db.foodLogs.where('importId').equals(r.id).count()) return true;
  return false;
}

export async function saveImport(original: Payload, edited: Payload, raw: string) {
  if (!edited.items.length) throw new Error('Pilih minimal satu item');
  const hash = await hashPayload(original); // di luar transaksi Dexie
  const importId = crypto.randomUUID();
  await db.transaction('rw', db.foodLogs, db.importHistory, async () => {
    await db.foodLogs.bulkAdd(
      edited.items.map(i => newLog(i, edited.date, edited.meal, 'ai-import', importId)));
    await db.importHistory.add({ id: importId, hash, importedAt: Date.now(), raw });
  });
}

const n = z.number().finite().min(0);
const backupSchema = z.object({
  app: z.literal('pencatat-kalori'),
  schemaVersion: z.literal(1),
  exportedAt: z.string(),
  foodLogs: z.array(z.object({
    id: z.string(), date: dateSchema, meal: z.enum(['breakfast', 'lunch', 'dinner', 'snack']),
    name: z.string(), grams: n.positive(),
    base: z.object({ grams: n.positive(), kcal: n, p: n, c: n, f: n }),
    source: z.enum(['ai-import', 'manual']), importId: z.string().optional(),
    createdAt: n, updatedAt: n,
  })),
  dailyTargets: z.array(z.object({
    effectiveFrom: dateSchema, kcal: n, proteinG: n, carbsG: n, fatG: n,
  })),
  importHistory: z.array(z.object({ id: z.string(), hash: z.string(), importedAt: n, raw: z.string() })),
});

export async function exportBackup(): Promise<Blob> {
  const data = {
    app: 'pencatat-kalori', schemaVersion: 1, exportedAt: new Date().toISOString(),
    foodLogs: await db.foodLogs.toArray(),
    dailyTargets: await db.dailyTargets.toArray(),
    importHistory: await db.importHistory.toArray(),
  };
  return new Blob([JSON.stringify(data)], { type: 'application/json' });
}

export async function restoreBackup(text: string, mode: 'merge' | 'replace') {
  const data = backupSchema.parse(JSON.parse(text)); // gagal = database tidak disentuh
  await db.transaction('rw', db.foodLogs, db.dailyTargets, db.importHistory, async () => {
    if (mode === 'replace')
      await Promise.all([db.foodLogs.clear(), db.dailyTargets.clear(), db.importHistory.clear()]);
    const logs = data.foodLogs as FoodLog[];
    const old = await db.foodLogs.bulkGet(logs.map(l => l.id));
    await db.foodLogs.bulkPut(logs.filter((l, i) => !old[i] || l.updatedAt > old[i]!.updatedAt));
    await db.dailyTargets.bulkPut(data.dailyTargets as never);
    await db.importHistory.bulkPut(data.importHistory as never);
  });
}
```

## Cek sebelum selesai

- [ ] Tempel balasan AI yang berisi teks pembuka dan code fence: terbaca.
- [ ] Impor kode yang sama dua kali: muncul peringatan.
- [ ] Ubah 150 g ke 100 g lalu kembali ke 150 g: angka kembali semula.
- [ ] Export, hapus data, restore: data sama.
- [ ] Sesudah build produksi dipasang, aplikasi jalan dalam mode pesawat.

Uji instalasi PWA dan mode offline pada hasil deploy (HTTPS), bukan hanya di preview AI Studio.
