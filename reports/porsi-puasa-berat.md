# Laporan: Tombol Porsi, Puasa dengan Menit, dan Berat Badan Desimal

Tanggal: 2027-01-01

## 1. File yang Diubah

- `src/ui.ts`
  - Menambahkan helper porsi: `portionCount`, `stepPortionUp`, `stepPortionDown`, `formatPortionMultiplier`, `formatFoodTitleWithPortion`.
  - Menambahkan helper berat badan desimal: `roundWeightKg`, `parseWeightInput`, `fmtWeight` (1 angka di belakang koma dengan format Indonesia / koma).
- `src/fasting.ts`
  - Menambahkan konstanta menit (`FAST_MIN_MINUTES_TOTAL = 60`, `FAST_MAX_MINUTES_TOTAL = 1439`, `FAST_MAX_HOURS_DECIMAL`).
  - Menambahkan helper `toFastHoursDecimal`, `splitFastHours`, `validateCustomHoursMinutes`, `formatHoursMinutesCompact`, `fastHoursToMs`.
  - Memperbarui `clampCustomHours`, `normalizePlanSetting`, `formatPlanLabel`, `formatDurationHm` (format kompak mis. `16j 30m`), `computeFastStatus`, dan `summarizeFasts30Days` agar mendukung `fastHours` desimal berbasis menit secara presisi.
- `src/repo.ts`
  - Memperbarui `saveWeight` agar membulatkan berat badan ke 1 angka di belakang koma (`Math.round(kg * 10) / 10`).
  - Memperbarui validasi `startFast` dan `updateFast` agar menerima `fastHours` desimal `1` jam sampai `23` jam `59` menit tanpa membulatkan ke bilangan bulat.
  - Memperbarui `fastSchema` pada backup dari `.min(1).max(23)` menjadi `.min(1).lt(24)` sehingga backup lama (bilangan bulat 1–23) maupun backup baru (desimal mis. `16.5`, `23.9833`) tetap bisa di-restore tanpa menaikkan `schemaVersion`.
- `src/components/TodayView.tsx`
  - Menambahkan stepper `[ − ] n× [ + ]` pada panel `Ubah Porsi` dengan `grams = n × base.grams`, minimal `1×` lewat tombol, dan lompatan ke bilangan bulat berikutnya/sebelumnya jika gram diketik manual (mis. `1,5×`).
  - Menampilkan pengali porsi pada nama item di daftar makanan (baik item tunggal maupun komponen grup), misalnya `"Kurma 2×"`, hanya jika `n` bukan `1`. Tidak membuat baris baru, tidak mengubah `base`, dan tidak mengubah skema Dexie.
- `src/components/FastingCard.tsx`
  - Mengganti input tunggal `Atur Sendiri` menjadi dua input: `Jam (0–23)` dan `Menit (0–59)` dengan validasi total minimal `1 jam`.
  - Menyimpan durasi kustom sebagai `fastHours` desimal (mis. `16` jam `30` menit = `16.5`).
  - Menampilkan menit pada badge target (`Target: Atur sendiri (16j 30m)`), sisa waktu (`Sisa 16j 30m · Target 16j 30m`), jam buka makan (`fastHoursToMs`), dan teks bantuan jendela makan.
- `src/components/FastingHistorySection.tsx`
  - Mengganti input ubah durasi kustom pada modal edit menjadi `Jam (0–23)` dan `Menit (0–59)` dengan validasi dan penyimpanan `fastHours` desimal.
  - Memakai `fastHoursToMs(fast.fastHours)` untuk penentuan target tercapai dan menampilkan durasi kompak (`16j 30m`).
- `src/components/HistoryView.tsx`
  - Memakai `parseWeightInput`, `roundWeightKg`, dan `fmtWeight` pada catatan berat badan, daftar riwayat, label sumbu Y & tooltip grafik berat badan, rata-rata 7 hari (dihitung dari nilai desimal asli), dan kalkulator TDEE.
  - Menambahkan validasi tampilan untuk input berat TDEE bila di luar `20–400` kg.

Tidak ada perubahan pada kontrak JSON makanan, API/jaringan, atau skema Dexie.

## 2. Hasil Uji, Lint, dan Build (apa adanya)

### 2.1 Uji Logika Porsi, Puasa, dan Berat Badan (`npx tsx -e ...`)

Perintah selesai dengan exit code `0`.

Output (exit code 0):
```text
{
  "porsiCheck": {
    "baseTitle": "Kurma",
    "afterPlusN": 2,
    "afterPlusGrams": 16,
    "afterPlusKcal": 44,
    "afterPlusTitle": "Kurma 2×",
    "manual1_5x_title": "Kurma 1,5×",
    "manual1_5x_plusN": 2,
    "manual1_5x_minusN": 1,
    "min1x_minusN": 1,
    "from0_5x_plusN": 1
  },
  "puasaCheck": {
    "decimal16_30": 16.5,
    "splitBack": {
      "hours": 16,
      "minutes": 30
    },
    "planLabel": "Atur sendiri (16j 30m)",
    "durationHm": "16j 30m",
    "remainingHmAtStart": "16j 30m",
    "targetMsExact": true,
    "valid_0_59_error": "Total durasi puasa minimal 1 jam.",
    "valid_1_0_error": null,
    "valid_23_59_error": null,
    "decimal23_59": 23.9833,
    "valid_24_0_error": "Jam harus bilangan bulat 0 sampai 23.",
    "normalizedSetting": {
      "plan": "custom",
      "customHours": 16.5
    },
    "normalizedLegacyInt": {
      "plan": "custom",
      "customHours": 18
    }
  },
  "beratCheck": {
    "commaInput": 68.4,
    "dotInput": 68.4,
    "fmtComma": "68,4",
    "fmtWhole": "68,0",
    "round68_46": 68.5,
    "fmtRound68_46": "68,5",
    "avgDecimal": 68.4,
    "fmtAvg": "68,4",
    "invalid_19_9": true,
    "invalid_400_1": true,
    "invalid_abc_isNaN": true,
    "invalid_doubleComma_isNaN": true,
    "tdeeWith68_4": 2498
  }
}
```
*(Catatan: tampilan stdout tool merapatkan baris baru; isi JSON di atas ditampilkan sesuai substansi output persis tanpa perubahan.)*

### 2.2 Percobaan Lint Pertama (gagal, lalu diperbaiki)

Perintah pertama: `npm run lint && echo "---BUILD---" && npm run build` (exit code `2`)
```text
> react-example@0.0.0 lint
> tsc --noEmit
src/components/HistoryView.tsx(646,24): error TS2304: Cannot find name 'fmtGram'.
src/components/HistoryView.tsx(647,22): error TS2304: Cannot find name 'fmtGram'.
src/components/HistoryView.tsx(648,22): error TS2304: Cannot find name 'fmtGram'.
src/components/HistoryView.tsx(686,22): error TS2304: Cannot find name 'fmtGram'.
src/components/HistoryView.tsx(692,22): error TS2304: Cannot find name 'fmtGram'.
src/components/HistoryView.tsx(698,22): error TS2304: Cannot find name 'fmtGram'.
```
Perbaikan: mengembalikan import `fmtGram` di `src/components/HistoryView.tsx` karena masih dipakai untuk angka makro.

### 2.3 `npm run lint` dan `npm run build` Akhir

Perintah: `npm run lint && echo "---BUILD---" && npm run build`
Exit code: `0`

Output:
```text
> react-example@0.0.0 lint
> tsc --noEmit
---BUILD---
> react-example@0.0.0 build
> vite build
(!) Your Vite config uses features that are unsupported by `configLoader: 'native'`, which is planned to become the default in a future major version of Vite:
  - `__dirname` (vite.config.ts:85:40). Use `import.meta.dirname` instead
Set `VITE_CONFIG_NATIVE_IGNORE_WARNING=true` to suppress this warning.
vite v8.4.6 building client environment for production...
transforming...
✓ 1689 modules transformed.
rendering chunks...
computing gzip size...
dist/manifest.webmanifest         0.63 kB
dist/index.html                   1.75 kB │ gzip:   0.74 kB
dist/assets/index-BxoLxS_j.css   44.89 kB │ gzip:   8.64 kB
dist/assets/index-CcLiwiei.js   810.18 kB │ gzip: 220.79 kB
[plugin builtin:vite-reporter]
(!) Some chunks are larger than 500 kB after minification. Consider:
- Using dynamic import() to code-split the application
- Use build.rolldownOptions.output.codeSplitting to improve chunking: https://rolldown.rs/reference/OutputOptions.codeSplitting
- Adjust chunk size limit for this warning via build.chunkSizeWarningLimit.
✓ built in 691ms
PWA v2.0.0
mode      generateSW
precache  14 entries (845.67 KiB)
files generated
  dist/sw.js
  dist/workbox-7e5eb42b.js
```
*(Dua warning Vite — `__dirname` pada `vite.config.ts:85:40` dan ukuran chunk > 500 kB — sudah ada sebelumnya dan tidak menghalangi build.)*

### 2.4 Verifikasi Tambahan Platform

- `compile_applet`: `Build succeeded - the applet is compiled`
- `lint_applet`: `Linting completed successfully` (`$ tsc --noEmit`)

## 3. Keputusan Sendiri

1. **Batas maksimum puasa kustom `23 jam 59 menit` (`23.9833` jam)** dengan `fastSchema` di `src/repo.ts` diubah menjadi `z.number().finite().min(1).lt(24)` (bukan menaikkan `schemaVersion`), agar input jam `0–23` + menit `0–59` valid penuh dan seluruh backup lama (versi 1–5) tetap bisa di-restore.
2. **Kalkulasi `fastHoursToMs(fastHours)` memakai pembulatan ke menit terdekat** (`Math.round(fastHours * 60) * 60_000`) untuk menghindari selisih floating-point saat menghitung target, sisa waktu, dan jam buka makan (mis. `23j 59m` = `1439` menit persis).
3. **Menjaga tampilan hitung mundur detik (`HH:MM:SS`) tetap ada** di kartu puasa sambil menambahkan teks menit kompak (`Sisa 16j 30m · Target 16j 30m`) dan menyamakan format `formatDurationHm` ke `16j 30m` (tanpa spasi sebelum `j`/`m`) di badge, jendela makan, dan riwayat.
4. **Input menit kosong dianggap `0`** agar pengguna mudah mengetik ulang jam/menit tanpa memunculkan error sebelum selesai mengisi.
5. **`fmtWeight` memakai `minimumFractionDigits: 1, maximumFractionDigits: 1`** (mis. `68,0`, `68,4`), terpisah dari `fmtGram` agar tampilan gramasi/makro tidak ikut berubah.
6. **`parseWeightInput` memakai regex `/^\d+(?:\.\d+)?$/`** setelah normalisasi koma ke titik sehingga menolak input ambigu seperti `68,4,2`, teks, atau angka negatif.
7. **Toleransi label porsi `1×`**: `formatFoodTitleWithPortion` menyembunyikan akhiran jika `|rounded - 1| < 0.01`, dan menampilkan `2×`, `1,5×`, dll. saat berbeda.
8. **Tidak menjalankan uji restore file backup JSON lama secara end-to-end di IndexedDB browser** karena Node tidak menyediakan IndexedDB bawaan; hanya skema & fungsi murni yang diuji langsung.

## 4. Uji Manual di HP yang Belum Dilakukan

- Menambahkan item Kurma `8 g = 22 kkal`, membuka `Ubah Porsi`, menekan `+` menjadi `2×` (`16 g = 44 kkal`), menyimpan, lalu memastikan daftar menampilkan `Kurma 2×` tanpa baris baru dan tanpa mengubah `base`.
- Mengetik `12` g (`1,5×`) secara manual lalu menekan `+` (ke `2×` / `16 g`) dan `−` (ke `1×` / `8 g`), serta memastikan tombol `−` nonaktif di `1×`.
- Memilih `Atur Sendiri` di kartu puasa, mengisi `16` jam `30` menit, mengecek badge `Target: Atur sendiri (16j 30m)`, memulai puasa, memastikan sisa waktu & jam buka makan sesuai menit, menutup/membuka kembali aplikasi, lalu mengakhiri dan mengecek Riwayat Puasa (`16j 30m`).
- Menguji validasi `0` jam `59` menit (ditolak: minimal 1 jam), `23` jam `59` menit (diterima), serta ubah waktu mulai/akhir sampai menit di modal kartu puasa dan modal edit riwayat.
- Menguji input berat badan `68,4` dan `68.4` pada papan ketik numerik HP (`inputMode="decimal"`), validasi `< 20` atau `> 400`, tampilan satu angka di belakang koma dengan koma (`68,4`, `68,0`), grafik & rata-rata 7 hari, serta kalkulator TDEE dengan `68,4`.
- Mengekspor backup baru berisi puasa `16j 30m` dan berat `68,4`, lalu menguji restore backup lama (versi 1–5) dan backup baru di mode gabung maupun ganti semua.

## 5. Perintah Git (untuk dijalankan sendiri)

Tidak ada perintah `git` yang dijalankan otomatis di lingkungan ini. Jika dijalankan di repositori lokal Anda:

```bash
git status
git diff src/ui.ts src/fasting.ts src/repo.ts src/components/TodayView.tsx src/components/FastingCard.tsx src/components/FastingHistorySection.tsx src/components/HistoryView.tsx
git add src/ui.ts src/fasting.ts src/repo.ts src/components/TodayView.tsx src/components/FastingCard.tsx src/components/FastingHistorySection.tsx src/components/HistoryView.tsx reports/porsi-puasa-berat.md
git commit -m "Tambah stepper porsi, durasi puasa dengan menit, dan berat badan desimal"
git push
```
