# Ringkasan Update — Pencatat Kalori

Tanggal ringkasan: 2026-12-31  
Arsitektur: PWA *local-first* (React + TypeScript + Vite + Tailwind CSS v4 + Dexie.js + Zod 3 + `vite-plugin-pwa`)  
Prinsip utama: **tanpa API AI, tanpa API key, tanpa backend, dan tanpa permintaan jaringan otomatis** (seluruh data tersimpan lokal di IndexedDB browser; tautan keluar hanya terbuka bila pengguna menekan tombol **Salin & buka AI**).

---

## 1. Pembangunan Awal (Tahap 1)

- Modul inti: `src/types.ts`, `src/db.ts`, `src/lib.ts`, `src/repo.ts` (tanpa data contoh di database).
- Desain responsif (`min-h-[44px]`, 1 kolom di ponsel, 2 kolom mulai 768 px, mode terang/gelap, angka `tabular-nums`, aksen hijau `#15803d`).
- **Hari Ini (`src/components/TodayView.tsx`)**: pemilih tanggal (`localDate()`), ringkasan sisa kalori & progres makro terhadap `targetFor()`, daftar per waktu makan dengan subtotal, edit porsi (lossless terhadap `base`), koreksi gizi (`correctLog`), hapus dengan **Urungkan**, dan tambah manual.
- **Riwayat & Pengaturan (`src/components/HistoryView.tsx`)**: grafik batang SVG 7/30 hari dengan garis target, rata-rata hanya dari hari tercatat, form target harian (`effectiveFrom` = hari ini), kalkulator `tdee()`, export & restore JSON (mode **Gabung** / **Ganti semua** dengan pratinjau), pengatur tema, dan tombol pasang PWA.
- Konfigurasi PWA & offline: `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx` (`registerSW({ immediate: true })`), `navigator.storage.persist()`, dan 5 ikon PWA di `public/`.

---

## 2. Pengelompokan Makanan, Favorit & Ulangi Menu (Tahap 2)

- **Pengelompokan makanan:**
  - `Item.group`, `FoodLog.group`, dan `FoodLog.groupId` opsional.
  - `payloadSchema` memvalidasi `group` (1–80 karakter) dan `buildPrompt` meminta komponen hidangan dirinci terpisah dengan `group` sama.
  - `saveImport`, `groupLogs`, `ungroupLog`, dan `scaleGroup` menjaga konsistensi `groupId` dalam transaksi Dexie.
  - Tampilan lipat per grup di **Hari Ini** dan **Preview Import**, modal **Ubah porsi grup** (preset `0,5×`–`2×`, reset ke acuan awal, ganti nama grup), serta tombol **Gabungkan** untuk data lama.
- **Makanan favorit (`version(2)`):**
  - Tabel `favorites: 'id, name'` (migrasi non-destruktif dari `version(1)`).
  - Simpan, hapus, dan tambah dari favorit (tetap menyimpan `base` agar perubahan gramasi lossless).
- **Ulangi menu:**
  - `copyLogsToDate(logs, targetDate, targetMeal)` dengan modal pratinjau centang sebelum menyalin dari hari sebelumnya, lengkap dengan pemetaan `groupId` baru.
- **Share Target:**
  - Manifest `share_target` (`action: './'`, `method: 'GET'`, params `title`, `text`, `url`) + konfigurasi Workbox `ignoreURLParametersMatching`.
  - Menerima teks berbagi, membersihkan parameter URL, menyimpan ke draf, dan membuka pratinjau tanpa menyimpan otomatis.

---

## 3. Pengembangan Tahap 3

- **Favorit Grup:**
  - `FavoriteFood` mendukung item grup opsional (`items?: FavoriteItem[]`), sehingga satu hidangan multi-komponen bisa disimpan sebagai favorit lalu ditambahkan kembali sekaligus dalam satu grup baru.
- **Pengingat Backup 14 Hari:**
  - Melacak `lastBackupAt` di `localStorage` dengan banner pengingat bila belum pernah backup (≥ 14 hari sejak catatan pertama) atau sudah ≥ 14 hari sejak backup terakhir, lengkap dengan tombol tunda 1 hari (`snoozeBackupReminder`).
- **Pindahkan Catatan (`moveLogs`):**
  - Memindahkan satu item atau seluruh grup ke tanggal dan/atau waktu makan lain (mendukung **Urungkan** serta opsi melepas komponen tunggal dari grup).
- **Pelacakan Berat Badan & Backup v4 (`version(3)`):**
  - Tabel `weights: 'date'` di Dexie `version(3)` (validasi 20–400 kg).
  - Grafik garis SVG 30/90 hari dengan garis rata-rata bergerak 7 hari di **Riwayat**.
  - `exportBackup()` menghasilkan `schemaVersion: 4`, sementara `backupSchema` tetap menerima restore **`schemaVersion` 1, 2, 3, maupun 4**.

---

## 4. Perbaikan UX Import AI & Navigasi 2 Tab

- **Navigasi bawah 2 tab (`grid-cols-2`):** tab **Import AI** dipindahkan dari navigasi bawah; kini hanya tersisa **Hari Ini** dan **Riwayat**.
- **Panel Import AI di Hari Ini:**
  - Kartu ringkasan menampilkan 3 tombol sejajar sama lebar (**Tambah Manual**, **Import AI**, **Favorit**).
  - Mengetuk **Import AI** membuka bottom-sheet berisi komponen `ImportView` yang sama dengan tanggal mengikuti tanggal aktif.
  - Draf tetap tersimpan saat panel ditutup atau saat berpindah ke aplikasi AI; setelah disimpan, panel menutup dan menampilkan tanggal + waktu makan yang disimpan.
  - Share Target otomatis membuka **Hari Ini** dengan panel **Import AI** terbuka dan pratinjau siap diperiksa (tanpa simpan otomatis).
- **Aksi Prompt AI di `ImportView.tsx`:**
  - Pilihan provider AI tersimpan di `localStorage` (`pk-ai-provider`): **Gemini**, **ChatGPT**, **Claude**.
  - Tombol **Salin & buka AI** (memanggil `navigator.clipboard.writeText` lalu langsung `window.open(..., '_blank', 'noopener')` tanpa `await`), tombol **Bagikan ke AI** (`navigator.share`, otomatis tersembunyi bila tidak didukung dan mengabaikan `AbortError`), tombol **Salin saja**, serta fallback `ManualCopyDialog` (`z-[60]`).

---

## 5. Perbaikan Hasil Audit (2026-12-31)

Detail lengkap verifikasi tercatat di `reports/audit-perbaikan-2026-12-31.md`:

- **GitHub Pages & Manifest (`vite.config.ts`):** `base` otomatis dari `GITHUB_REPOSITORY` (memakai `/<repo>/` di Actions kecuali `*.github.io`), `manifest.id = base`, serta ikon manifest memakai path relatif tanpa `/`.
- **Logika grup saat tambah/edit (`src/repo.ts`, `src/components/TodayView.tsx`):** helper `normalizeGroupKey` dan `resolveGroupForLog` dalam transaksi `rw` (termasuk memangkas spasi & membersihkan `group`/`groupId` bila input kosong atau spasi saja), serta input `Grup hidangan (opsional)` pada modal tambah manual dan **Koreksi Gizi**.
- **Pergantian hari otomatis (`src/App.tsx`):** berpindah otomatis ke tanggal baru saat aplikasi dibuka kembali melewati tengah malam bila sebelumnya berada di hari ini.
- **Waktu makan bawaan Import AI (`src/components/ImportView.tsx`):** `defaultMealForHour()` memilih sarapan (04–10), makan siang (11–14), makan malam (17–20), atau camilan.
- **Restore mode Gabung & pesan error ramah (`src/repo.ts`, `src/components/HistoryView.tsx`):** `selectFavoritesForMerge` & `selectTargetsForMerge` mencegah duplikasi favorit/target saat `merge`; validasi `JSON.parse` + `backupSchema.safeParse` menampilkan pesan error singkat berbahasa Indonesia.
- **Tombol Kembali Android global (`src/useBackStack.ts`):** tumpukan overlay LIFO diterapkan pada seluruh panel/modal di `App.tsx`, `TodayView.tsx`, dan `HistoryView.tsx`.
- **Konfirmasi favorit (`src/components/TodayView.tsx`):** dialog **"Timpa favorit?"** sebelum menimpa favorit dengan nama sama dan **"Hapus favorit?"** sebelum menghapus.
- **Pembersihan repo & CI:** menghapus dependensi sisa (`@google/genai`, `dotenv`, `express`, `@types/express`), `.env.example`, dan `public/assets/aistudio/`; menyinkronkan `package-lock.json`; menambahkan `.aistudio/` ke `.gitignore`; menulis ulang `README.md` dalam bahasa Indonesia; menaikkan CI `.github/workflows/deploy.yml` ke **Node.js 22** dengan langkah `npm run lint`.

---

## 6. Struktur File Utama

- Root & CI: `index.html`, `metadata.json`, `package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`, `README.md`, `.gitignore`, `.github/workflows/deploy.yml`
- Source (`src/`):
  - Inti & utilitas: `src/types.ts`, `src/db.ts`, `src/lib.ts`, `src/repo.ts`, `src/ui.ts`, `src/useBackStack.ts`, `src/usePWAInstall.ts`, `src/index.css`, `src/main.tsx`, `src/App.tsx`
  - Komponen: `src/components/TodayView.tsx`, `src/components/ImportView.tsx`, `src/components/HistoryView.tsx`, `src/components/ManualCopyDialog.tsx`
- Aset PWA (`public/`): `icon.svg`, `apple-touch-icon.png`, `pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png`
- Laporan (`reports/`): `reports/ringkasan-update-pencatat-kalori.md`, `reports/audit-perbaikan-2026-12-31.md`

---

## 7. Status Verifikasi Terakhir (2026-12-31)

- `npm run lint` (`tsc --noEmit`): **Exit 0** (0 error).
- `npm run build` (lokal `base: '/'`): **Exit 0**.
- `GITHUB_ACTIONS=true GITHUB_REPOSITORY=user/kalori npm run build`: **Exit 0** (`/kalori/` & ikon relatif terverifikasi di `dist/`).
- `GITHUB_ACTIONS=true GITHUB_REPOSITORY=user/user.github.io npm run build`: **Exit 0** (`base: '/'`).
- `npm install --package-lock-only` & `npm ci --dry-run`: **Exit 0** (`npm ci` penuh perlu terverifikasi di GitHub Actions/mesin lokal karena sandbox mengalami `esbuild EFAULT` pada percobaan sebelumnya).
- Uji logika sementara (`resolveGroupForLog`, `selectFavoritesForMerge`, `selectTargetsForMerge`, `defaultMealForHour`): **Exit 0** (skrip sementara sudah dihapus).
- Sisa uji manual di perangkat Android & hasil deploy HTTPS tercatat lengkap di `reports/audit-perbaikan-2026-12-31.md`.
