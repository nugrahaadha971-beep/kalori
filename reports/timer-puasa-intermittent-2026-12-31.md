# Laporan Fitur Timer Puasa Intermittent — Pencatat Kalori

Tanggal: 2026-12-31  
Lingkup: Menambahkan timer puasa intermittent *local-first* pada halaman **Hari Ini** dan riwayat 30 hari pada halaman **Riwayat**, tanpa API AI, API key, backend, permintaan jaringan, notifikasi, maupun service worker baru. Logika import, grup, favorit, dan berat badan tidak diubah.

---

## 1. Daftar File yang Diubah / Dibuat

| File | Jenis | Ringkasan Perubahan |
|---|---|---|
| `src/types.ts` | Diubah | Menambah tipe `FastPlan` (`'16:8' \| '18:6' \| '20:4' \| 'custom'`), `FastEntry` (`id`, `startedAt`, `endedAt`, `plan`, `fastHours`, `updatedAt`), `FastingPlanSetting`, dan `SettingEntry`. |
| `src/db.ts` | Diubah | Menambah Dexie `version(4)` dengan tabel baru `fasts: 'id, startedAt, endedAt'` dan `settings: 'key'`. Versi `1`–`3` tetap utuh tanpa menghapus database. |
| `src/fasting.ts` | Baru | Helper murni untuk perhitungan durasi/sisa waktu berbasis `startedAt` dan `Date.now()`, batas jam kustom `1–23`, validasi rentang (tolak akhir sebelum mulai atau > 48 jam, tolak mulai di masa depan saat aktif), konversi tanggal+jam lokal, format jendela makan, ringkasan 30 hari (rata-rata hanya dari puasa selesai), dan `selectFastsForMerge`. |
| `src/repo.ts` | Diubah | Menambah `FASTING_PLAN_SETTING_KEY`, `saveFastingPlan`, `startFast`, `endFast`, `updateFast`, dan `deleteFast` (cek puasa aktif memakai `.filter((f) => f.endedAt === null)` agar aman di IndexedDB). Menaikkan `exportBackup()` ke `schemaVersion: 5` beserta `fasts` (termasuk puasa aktif dengan `endedAt: null`), memperbarui `backupSchema` ke versi 1–5, dan mengosongkan `fasts` saat restore mode `replace`. |
| `src/components/FastingCard.tsx` | Baru | Kartu timer puasa di bagian atas halaman **Hari Ini**: pilihan pola (`16:8`, `18:6`, `20:4`, `Atur sendiri` 1–23 jam), tombol **Mulai puasa** dan **Akhiri puasa**, tampilan waktu berjalan, sisa waktu, jendela makan dibuka, status **Target tercapai** (timer tetap berjalan), `setInterval` 1 detik dengan cleanup + hitung ulang saat `visibilitychange`/`focus`, serta modal ubah waktu mulai / akhiri di jam manual (terhubung `useBackClose`). |
| `src/components/FastingHistorySection.tsx` | Baru | Bagian **Riwayat Puasa (30 Hari)** di halaman **Riwayat**: daftar tanggal, jam, durasi, pola, status target, rata-rata durasi hanya dari puasa selesai, modal ubah catatan (terhubung `useBackClose`), dan dialog konfirmasi hapus di dalam aplikasi (`z-[70]`, tanpa `window.confirm`). |
| `src/components/TodayView.tsx` | Diubah | Mengimpor dan menampilkan `<FastingCard />` di bagian atas grid halaman **Hari Ini**. |
| `src/components/HistoryView.tsx` | Diubah | Mengimpor dan menampilkan `<FastingHistorySection />` di atas bagian **Backup & Restore**, serta memperbarui `RestorePreview` agar menerima dan menampilkan jumlah catatan puasa pada backup `schemaVersion: 5` (kompatibel v1–v5). |

---

## 2. Hasil Verifikasi Aktual

Semua perintah dijalankan di `/app/applet` pada 2026-12-31 setelah perubahan terakhir:

| Perintah | Hasil | Output / Catatan |
|---|---|---|
| `npx tsx tmp-fasting-test.ts` | **Exit 0** | `ALL_FASTING_LOGIC_TESTS_PASSED { plans: 'ok', elapsedAndRemaining10m: 'ok', reachedTargetKeepsRunning: 'ok', validation48h: 'ok', localDateTimeCombine: 'ok', summary30Days: 'ok (avg 15h from 2 completed)', mergeGuard: 'ok (kept 1/3, blocked 2nd active)' }`. File `tmp-fasting-test.ts` sudah dihapus setelah dijalankan. |
| `grep` pemeriksaan jaringan/notifikasi/SW baru | **Bersih** | `GREP_CLEAN` — tidak ditemukan `fetch(`, `XMLHttpRequest`, `Notification`, `@google/genai`, `apiKey`, `API_KEY`, `new Worker`, maupun `register(` di `src/fasting.ts`, `src/components/FastingCard.tsx`, atau `src/components/FastingHistorySection.tsx`. |
| `npm run lint` (`tsc --noEmit`) | **Exit 0** | Tidak ada error TypeScript. |
| `npm run build` (`vite build`) | **Exit 0** | `1689 modules transformed`, `dist/manifest.webmanifest` (0.63 kB), `dist/index.html` (1.80 kB), `dist/assets/index-Cgv_3SHf.css` (29.51 kB), `dist/assets/index-Cw5_S4CG.js` (814.35 kB), `dist/sw.js`, `dist/workbox-7e5eb42b.js`, 14 entri precache (834.76 KiB). |

Catatan peringatan build (bawaan sebelumnya, tidak memblokir):
- Peringatan Vite 8 mengenai `__dirname` pada `vite.config.ts:85:40` (plugin bawaan `copy-unbundled-src-assets`).
- Ukuran bundel JS `dist/assets/index-Cw5_S4CG.js` 814.35 kB (> 500 kB minified, 217.26 kB gzip).

Hal yang **belum** dijalankan otomatis (memerlukan browser/IndexedDB atau perangkat fisik):
- Uji migrasi langsung Dexie `version(3)` → `version(4)` pada database yang sudah berisi data pengguna.
- Uji restore file backup `schemaVersion: 1/2/3/4` dan `5` (termasuk puasa aktif `endedAt: null`) langsung di browser/IndexedDB.
- Uji `setInterval`, `visibilitychange`, dan tombol Kembali Android pada perangkat HP.

---

## 3. Keputusan yang Diambil Sendiri

- **Tabel `settings: 'key'` sederhana (bukan `dailyTargets`):** dipilih agar tidak mengubah struktur data `dailyTargets` atau skema backup v1–v4 sama sekali. Pola yang disimpan di `settings` adalah `{ plan, customHours }` dengan default `16:8`.
- **Pencarian puasa aktif memakai `.filter((f) => f.endedAt === null)`:** di IndexedDB, `null` bukan kunci indeks yang valid sehingga query `where('endedAt').equals(null)` dapat gagal di browser. Penyaringan `.filter(...)` menjaga transaksi tetap aman di semua browser.
- **Input ubah waktu memakai tanggal + jam lokal (`date` + `time`):** selain jam dan menit, tanggal lokal disertakan agar puasa yang melewati tengah malam (mis. mulai kemarin 20:00, selesai hari ini 12:00) tidak ambigu.
- **Penjagaan satu puasa aktif saat restore `merge`:** `selectFastsForMerge` mencegah terbentuknya dua puasa aktif sekaligus bila file backup v5 memuat puasa aktif lain sementara perangkat juga sedang memiliki puasa aktif (puasa aktif lokal dipertahankan).
- **Menonaktifkan tombol "Akhiri puasa" saat tidak ada puasa aktif, dan tetap menampilkan "Mulai puasa" saat aktif:** sesuai aturan agar kedua tombol tetap tampak; menekan **Mulai puasa** saat sudah aktif menampilkan pesan error dan tidak membuat data baru.
- **Posisi kartu di atas grid `TodayView` (`md:col-span-12`):** memastikan kartu timer selalu tampil di paling atas baik di HP maupun tablet/desktop.

---

## 4. Daftar Uji Manual di HP yang Belum Dilakukan

- [ ] Buka aplikasi versi lama yang sudah memiliki data, pastikan data makanan/favorit/berat badan tetap ada setelah migrasi Dexie ke `version(4)`.
- [ ] Di **Hari Ini**, cek pola default `16:8`, ubah ke `18:6`, `20:4`, dan **Atur sendiri** (coba nilai valid `14`, serta uji penolakan nilai di luar `1–23`). Tutup dan buka ulang aplikasi: pola pilihan tetap tersimpan.
- [ ] Tekan **Mulai puasa**: pastikan waktu berjalan, sisa menuju target, dan waktu jendela makan dibuka tampil benar sesuai jam lokal.
- [ ] Saat puasa aktif, tekan **Mulai puasa** lagi: pastikan muncul pesan peringatan dan tidak ada puasa ganda.
- [ ] **Tutup aplikasi selama 10 menit** (atau kunci layar / pindah aplikasi), lalu buka kembali: pastikan waktu berjalan & sisa waktu langsung akurat mengikuti jam perangkat.
- [ ] Ubah waktu mulai mundur melewati target (mis. 17 jam lalu untuk pola `16:8`): pastikan muncul **Target tercapai** dan timer tetap berjalan hingga **Akhiri puasa** ditekan.
- [ ] Uji **Ubah waktu mulai** dan **Akhiri di jam manual**: pastikan jam akhir sebelum jam mulai serta durasi > 48 jam ditolak dengan pesan jelas.
- [ ] Di **Riwayat**, pastikan daftar puasa 30 hari terakhir tampil lengkap (tanggal, durasi, pola, status target) dan rata-rata durasi hanya menghitung puasa selesai (bukan puasa aktif).
- [ ] Coba **Ubah** dan **Hapus** satu catatan puasa (cek dialog konfirmasi di dalam aplikasi & tombol Kembali Android menutup modal satu per satu).
- [ ] Export backup `schemaVersion: 5` saat ada puasa aktif (`endedAt: null`), lalu restore kembali (mode **Gabung** dan **Ganti semua**): pastikan puasa aktif tetap berjalan.
- [ ] Restore file backup lama (`schemaVersion: 1/2/3/4`): pastikan berhasil tanpa error dan pada mode **Ganti semua** daftar puasa ikut dikosongkan.

---

## 5. Perintah Git untuk Dijalankan Sendiri

Catatan: direktori `/app/applet` ini tidak memiliki folder `.git`. Jalankan perintah berikut di salinan repo lokal Anda setelah menyalin perubahan:

```bash
git status
git add src/types.ts src/db.ts src/fasting.ts src/repo.ts src/components/FastingCard.tsx src/components/FastingHistorySection.tsx src/components/TodayView.tsx src/components/HistoryView.tsx reports/timer-puasa-intermittent-2026-12-31.md
git commit -m "feat: tambah timer puasa intermittent, riwayat 30 hari, dan backup v5"
git push origin main
```
