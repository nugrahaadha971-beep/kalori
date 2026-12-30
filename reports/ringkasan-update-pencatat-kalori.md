# Ringkasan Update — Pencatat Kalori

Tanggal ringkasan: 2026-12-30  
Arsitektur: PWA *local-first* (React + TypeScript + Vite + Tailwind CSS v4 + Dexie.js + Zod 3 + `vite-plugin-pwa`)  
Prinsip utama: **tanpa API AI, tanpa API key, tanpa backend, dan tanpa permintaan jaringan** (seluruh data tersimpan lokal di IndexedDB browser).

---

## 1. Pembangunan Awal (Tahap 1)

- Menyalin modul inti sesuai spesifikasi: `src/types.ts`, `src/db.ts`, `src/lib.ts`, `src/repo.ts` (tanpa data contoh di database).
- Membuat 3 layar dengan navigasi bawah (`min-h-[44px]`, 1 kolom di ponsel, 2 kolom mulai 768 px, mode terang/gelap, gaya label gizi dengan `tabular-nums`, aksen tunggal hijau daun `#15803d`, tanpa gradasi):
  - **Hari Ini (`src/components/TodayView.tsx`)**: pemilih tanggal (`localDate()`), sisa kalori & progres makro terhadap `targetFor()`, daftar per waktu makan dengan subtotal, edit porsi (lossless terhadap `base`), koreksi gizi (`correctLog`), hapus dengan **Urungkan**, dan tambah manual.
  - **Import AI (`src/components/ImportView.tsx`)**: salin prompt (`buildPrompt`) dengan fallback salin manual (`ManualCopyDialog`), simpan draf di `localStorage`, parse JSON (`parseCode`), tampilkan semua error + tombol **Salin pesan perbaikan**, preview dengan centang/edit item + `warnings()`, cek duplikat (`isDuplicate`) dengan konfirmasi **Simpan lagi**, dan simpan via `saveImport`.
  - **Riwayat & Pengaturan (`src/components/HistoryView.tsx`)**: grafik batang SVG 7/30 hari dengan garis target, rata-rata hanya dari hari tercatat, form target harian (`effectiveFrom` = hari ini), kalkulator `tdee()`, export & restore JSON (mode **Gabung** / **Ganti semua** dengan konfirmasi), pengatur tema, dan tombol pasang PWA.
- Konfigurasi PWA & offline: `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx` (`registerSW({ immediate: true })`), `navigator.storage.persist()` saat aplikasi dibuka, serta aset ikon di `public/` (`icon.svg`, `apple-touch-icon.png`, `pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png`).

---

## 2. Audit Kode (Tahap 2 — Langkah 0)

- Dipastikan **tidak ada** impor `@google/genai`, `fetch()`, `XMLHttpRequest`, `WebSocket`, `EventSource`, maupun URL eksternal/font online.
- Seluruh fungsi inti (`parseCode`, `hashPayload`, `saveImport`, `exportBackup`, `restoreBackup`) aktif sesuai rancangan.
- Seluruh tanggal catatan memakai `localDate()`; `toISOString()` hanya dipakai untuk metadata `exportedAt` di file backup.
- Perbaikan minor yang ditindaklanjuti pada tahap berikutnya:
  - `toNum` di `ImportView.tsx`: string kosong `""` kini menghasilkan `NaN` (bukan `0`).
  - `TodayView.tsx`: pengubahan `grams` + `meal` bersamaan memakai satu operasi atomik `updatePortion`.
  - `HistoryView.tsx`: prefill target dipindah dari render body ke `useEffect`.

---

## 3. Makanan Favorit & Backup v2 (Tahap 2 — Langkah 1)

- **`src/types.ts`**: menambah interface `FavoriteFood` (`id`, `name`, `base`).
- **`src/db.ts`**: mempertahankan `version(1)` secara utuh dan menambah `version(2)` dengan tabel `favorites: 'id, name'` (data lama bermigrasi otomatis tanpa dihapus).
- **`src/repo.ts`**:
  - Menambah `saveFavorite`, `deleteFavorite`, `addFromFavorite` (disimpan ke log sebagai `source: 'manual'`, tanpa `importId`, tetap menyimpan `base` agar perubahan gramasi lossless), dan `updatePortion`.
  - Menaikkan `exportBackup()` ke `schemaVersion: 2` beserta array `favorites`.
  - Memperbarui `backupSchema` menjadi discriminated union agar mendukung restore **`schemaVersion: 1`** maupun **`schemaVersion: 2`**. Mode **Ganti semua** (`replace`) ikut mengosongkan tabel `favorites`.
- **`src/components/TodayView.tsx`**: tombol **Simpan favorit** di modal edit item, serta tab **Manual / Dari Favorit** di modal tambah makanan (pencarian favorit, atur gramasi dengan pratinjau proporsional, pilih waktu makan, hapus favorit).
- **`src/components/HistoryView.tsx`**: mendukung pratinjau dan restore file backup v1 & v2 serta menampilkan jumlah favorit.

---

## 4. Ulangi Menu (Tahap 2 — Langkah 2)

- **`src/repo.ts`**: menambah `copyLogsToDate(logs, targetDate, targetMeal)` yang membuat catatan baru dengan `id` baru, `source: 'manual'`, tanpa `importId`, dan menyalin `base` secara utuh.
- **`src/components/TodayView.tsx`**:
  - Tombol **Salin dari kemarin** muncul di header waktu makan bila hari sebelumnya memiliki item pada waktu makan tersebut.
  - Menampilkan modal pratinjau berisi centang sebelum menyimpan.
  - Menampilkan peringatan jika waktu makan tujuan sudah berisi item.

---

## 5. Bagikan ke Aplikasi / Share Target (Tahap 2 — Langkah 3)

- **`vite.config.ts`**:
  - Menambah `share_target` di manifest (`action: '/'`, `method: 'GET'`, `params: { title, text, url }`).
  - Menambah `navigateFallbackAllowlist: [/^\//]` dan `ignoreURLParametersMatching: [/^title$/, /^text$/, /^url$/]` pada Workbox agar tetap terbuka ke `/index.html` saat offline.
- **`src/App.tsx`**: menangkap parameter `title`, `text`, `url` saat dibuka dari menu berbagi, menggabungkan `text` dan `url` (fallback `title`), menyimpan ke draf Import (`pk-import-draft`), berpindah ke tab **Import AI**, lalu membersihkan query string dengan `history.replaceState`.
- **`src/components/ImportView.tsx`**: otomatis menjalankan pratinjau saat menerima teks berbagi **tanpa menyimpan otomatis**, disertai pemberitahuan untuk memeriksa sebelum menyimpan.

---

## 6. Pengelompokan Makanan

- **`src/types.ts`**: menambah `group?: string` pada `Item`, serta `group?: string` dan `groupId?: string` pada `FoodLog`.
- **`src/lib.ts`**:
  - Menambah validasi opsional `group` (1–80 karakter) di `payloadSchema` dengan normalisasi string kosong `""` menjadi `undefined`.
  - Mempertahankan kompatibilitas mundur `hashPayload` untuk item tanpa `group`.
  - Memperbarui `buildPrompt` dengan contoh `"group":""` dan aturan:
    > "Jika saya menyebut satu hidangan (mis. siomay Bandung), tetap rinci komponennya sebagai item terpisah, dan isi group semua komponen dengan nama hidangan itu. Makanan tunggal tidak perlu group."
- **`src/repo.ts`**:
  - Mempertahankan `group` dan `groupId` pada `newLog`, `saveImport` (satu nama `group` dalam satu impor mendapat satu `groupId` bersama), `correctLog`, `copyLogsToDate` (memetakan `groupId` lama ke `groupId` baru), dan `backupSchema` (v1 & v2).
  - Menambah `groupLogs`, `ungroupLog`, dan `scaleGroup` (skala proporsional semua komponen dalam satu transaksi Dexie, termasuk opsi ganti nama grup dan kembalikan ke `base.grams`).
- **`src/components/TodayView.tsx`**:
  - Item dengan `groupId` sama ditampilkan sebagai satu baris lipat (nama grup, jumlah komponen, total gram, kkal, P, K, L). Ketuk untuk membuka/menutup rincian; tiap komponen tetap dapat diedit, dilepas dari grup, atau dihapus.
  - Modal **Ubah porsi grup**: atur total berat baru secara proporsional (plus preset `0,5×`, `0,75×`, `1×`, `1,5×`, `2×`, reset ke acuan awal, dan ubah nama grup).
  - Hapus grup & item tunggal mendukung **Urungkan** multi-item.
  - Tombol **Gabungkan** per waktu makan (bila berisi ≥ 2 item) untuk mengelompokkan data lama.
- **`src/components/ImportView.tsx`**:
  - Pratinjau impor otomatis dikelompokkan berdasarkan nama `group` dengan subtotal grup, centang satu grup sekaligus, dan kolom edit `group` opsional pada setiap item.

---

## 7. Daftar File Proyek

- Konfigurasi & root: `index.html`, `metadata.json`, `package.json`, `tsconfig.json`, `vite.config.ts`
- Source (`src/`):
  - `src/types.ts`, `src/db.ts`, `src/lib.ts`, `src/repo.ts`
  - `src/App.tsx`, `src/main.tsx`, `src/index.css`, `src/ui.ts`, `src/usePWAInstall.ts`
  - `src/components/TodayView.tsx`, `src/components/ImportView.tsx`, `src/components/HistoryView.tsx`, `src/components/ManualCopyDialog.tsx`
- Aset PWA (`public/`): `icon.svg`, `apple-touch-icon.png`, `pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png`

---

## 8. Verifikasi & Catatan Uji Produksi

- `tsc --noEmit`: **Lulus** (0 error).
- `vite build`: **Lulus** (`dist/sw.js`, `dist/manifest.webmanifest`, dan seluruh aset ter-precache).
- Pemeriksaan jaringan & AI: **Bersih** (tidak ada panggilan API atau jaringan).
- Uji unit/runtime lokal: `parseCode` (teks pembuka, code fence, koma berlebih, `group` valid/kosong/>80 karakter), roundtrip gramasi 150 g → 100 g → 150 g, `targetFor`, `warnings`, `tdee`, `buildPrompt`, dan `hashPayload` seluruhnya **Lulus**.
- Migrasi data: IndexedDB `version(1)` → `version(2)` bersifat non-destruktif; tidak ada perubahan indeks baru untuk `group`/`groupId`. Backup JSON v1 dan v2 sama-sama didukung.
- **Yang perlu diuji manual pada hasil deploy HTTPS (Android):**
  - Instalasi PWA dan pemakaian dalam mode pesawat.
  - Berbagi teks JSON dari aplikasi lain ke **Pencatat Kalori** (`share_target`), baik online maupun offline.
  - Export backup v2, hapus data, lalu restore kembali (mode Gabung dan Ganti semua) serta restore file backup v1 lama.
