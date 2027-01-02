# Laporan Fitur Hidrasi

## 1. File yang Diubah / Dibuat
### Diubah
- `src/types.ts` — Menambahkan field opsional `ml?: number` pada `Item`, `FoodLog.base`, `FavoriteItem.base`, `FavoriteFood.base`, serta tipe `WaterEntry` (`id`, `date`, `ml`, `createdAt`, `updatedAt`).
- `src/db.ts` — Menambahkan tabel `waters` pada Dexie versi `5` (`waters: 'id, date, createdAt'`) tanpa mengubah versi `1–4`.
- `src/lib.ts` — Menambahkan konstanta hidrasi (`WATER_MIN_ML = 1`, `WATER_MAX_ML = 3000`, `WATER_DEFAULT_TARGET_ML = 2500`, `WATER_MIN_TARGET_ML = 500`, `WATER_MAX_TARGET_ML = 6000`), fungsi murni (`waterFromLog`, `totalHydrationMl`, `normalizeWaterTarget`), field opsional `ml` (`0–3000`) pada `payloadSchema`, aturan `hashPayload` agar hanya memuat `ml` bila `> 0`, serta aturan pengisian `ml` di `buildPrompt` untuk minuman atau kuah yang diminum.
- `src/repo.ts` — Menambahkan `normalizeOptionalMl`, meneruskan `ml` pada `newLog`, `correctLog`, `saveFavorite` (satuan & grup), menambahkan `WATER_TARGET_SETTING_KEY = 'waterTargetMl'`, `addWater`, `deleteWater`, `restoreWater`, `saveWaterTarget`, memperbarui `baseSchema` dengan `ml` opsional, menaikkan backup ke `schemaVersion: 6` dengan `waters` dan `waterTargetMl`, memastikan mode `replace` mengosongkan `db.waters`, dan menjaga kompatibilitas restore versi `1–5`.
- `src/components/ImportView.tsx` — Menambahkan `ml` pada `EditableItem`, `toItem`, `parseInputText`, `selectedSummary`, input `Air (ml)` pada grid item pratinjau (`grid-cols-3 sm:grid-cols-6`), dan ringkasan total `ml` di pratinjau bila `> 0`.
- `src/components/TodayView.tsx` — Memasang `HydrationCard`, menambahkan `ml` pada `EditorState`, `openCreate`, `openEdit`, peralihan `Ubah Porsi → Koreksi Gizi`, `handleSaveEditor`, `handleSaveAsFavorite`, `handleSaveGroupAsFavorite`, input opsional `Air / kuah (ml)` di form Manual/Koreksi Gizi, pratinjau `ml` di `Ubah Porsi` dan `Favorit`, tampilan `· X ml` pada baris catatan makanan (satuan & komponen grup), serta memperluas banner `Urungkan` untuk memulihkan air manual yang dihapus via `restoreWater`.
- `src/components/HistoryView.tsx` — Memasang `HydrationHistoryCard` di bawah `FastingHistorySection`, memperluas `RestorePreview` dan `handleSelectRestoreFile` untuk menerima `schemaVersion: 6`, serta menampilkan jumlah `catatan air` pada pratinjau restore.

### Dibuat
- `src/components/HydrationCard.tsx` — Kartu Hidrasi di halaman Hari Ini (total `ml` / target, persentase, progress bar, rincian air manual vs makanan/minuman, tombol `+250`, `+500`, `Jumlah lain` `1–3000 ml`, modal ubah target `500–6000 ml`, dan daftar entri air manual dengan hapus + callback `onWaterDeleted` untuk `Urungkan`).
- `src/components/HydrationHistoryCard.tsx` — Kartu grafik hidrasi di halaman Riwayat dengan pilihan `7` dan `30` hari, garis target putus-putus, warna batang hijau saat target tercapai, form ubah target (`500–6000 ml`), serta ringkasan rata-rata dan hari tercapai.
- `reports/hidrasi.md` — Laporan ini.

## 2. Hasil Uji Logika (`npx tsx`)
Dijalankan: skrip `npx tsx -e` untuk memeriksa perhitungan `waterFromLog`, `totalHydrationMl`, `parseCode`, `hashPayload`, `buildPrompt`, dan `normalizeWaterTarget`.

```text
americano_1x_ml: 150
americano_2x_ml: 300
total_with_plus250: 550
parse_with_150: 150
parse_without_ml: omitted
parse_zero_ml: 0
parse_3500_ok: false ["Item 1, ml: maksimal 3000 ml"]
hash_base_eq_zero: true
hash_base_ne_150: true
prompt_has_ml_rule: true
prompt_brace_outside_example_count: 0
target_499: 2500
target_500: 500
target_2500: 2500
target_6000: 6000
target_6001: 2500
target_bad: 2500
```

## 3. Hasil `npm run lint` dan `npm run build`
Perintah: `npm run lint && echo "---BUILD---" && npm run build` (exit code `0`)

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
✓ 1691 modules transformed.
rendering chunks...
computing gzip size...
dist/manifest.webmanifest         0.63 kB
dist/index.html                   1.75 kB │ gzip:   0.74 kB
dist/assets/index-C2k9MkmC.css   46.72 kB │ gzip:   8.85 kB
dist/assets/index-C2HCpQ2T.js   833.99 kB │ gzip: 225.41 kB
[plugin builtin:vite-reporter] (!) Some chunks are larger than 500 kB after minification. Consider:
- Using dynamic import() to code-split the application
- Use build.rolldownOptions.output.codeSplitting to improve chunking: https://rolldown.rs/reference/OutputOptions.codeSplitting
- Adjust chunk size limit for this warning via build.chunkSizeWarningLimit.
✓ built in 635ms
PWA v2.0.0
mode      generateSW
precache  14 entries (870.71 KiB)
files generated
  dist/sw.js
  dist/workbox-7e5eb42b.js
```

Catatan: `build` menampilkan peringatan bawaan terkait `__dirname` di `vite.config.ts` dan ukuran bundle > 500 kB, tidak ada error.

## 4. Keputusan yang Diambil Sendiri
- **Penempatan kartu Hidrasi:** Diletakkan tepat di bawah kartu ringkasan `Informasi Gizi` (di atas `Jurnal Makan`) pada `TodayView`, dan tepat di bawah `FastingHistorySection` pada `HistoryView`.
- **Target hidrasi:** Disimpan di tabel `settings` yang sudah ada dengan kunci `waterTargetMl` (nilai default `2500`, validasi `500–6000`) sehingga perubahan skema tetap minimal dan tanpa menambah tabel baru selain `waters`.
- **Grid pratinjau ImportView:** Diubah dari `grid-cols-5` menjadi `grid-cols-3 sm:grid-cols-6` agar keenam field (`Gram`, `Kkal`, `P`, `K`, `L`, `Air (ml)`) tetap terbaca di layar HP sempit (~360 px).
- **Normalisasi `ml`:** Nilai kosong atau `0` tidak disimpan sebagai field `ml` pada `base` maupun `hashPayload` agar catatan lama dan hash duplikat lama tetap identik. `parseCode` tetap menerima `ml: 0` sebagai valid (`0–3000`).
- **Tampilan porsi & favorit:** `addFromFavorite`, `copyLogsToDate`, `moveLogs`, `changeGrams`, `updatePortion`, dan `scaleGroup` sudah meneruskan `base` secara utuh sehingga `base.ml` ikut terbawa otomatis.

## 5. Uji Manual di HP yang Belum Dilakukan
- Membuka aplikasi dengan data Dexie lama (v4) dan memastikan migrasi ke v5 tidak menghapus catatan makanan, favorit, berat badan, maupun puasa.
- Mengimpor balasan AI untuk minuman (mis. Americano `ml: 150`), menaikkan porsi menjadi `2×` (menjadi `300 ml`), lalu menambah `+250 ml` manual sehingga total kartu Hidrasi menjadi `550 ml`.
- Mencoba tombol `Jumlah lain` (batas `1–3000 ml`), menghapus entri air manual, dan menekan `Urungkan` untuk memastikan data kembali.
- Mengisi `Air / kuah (ml)` lewat `Koreksi Gizi` pada catatan makanan lama dan memeriksa `Salin dari kemarin`, `Pindahkan`, dan `Favorit` (satuan & grup).
- Mengubah target hidrasi (`500–6000 ml`) di `Hari Ini` maupun `Riwayat`, lalu memeriksa grafik 7 hari dan 30 hari di mode gelap & terang serta lebar layar 360 px.
- Menguji export backup v6, restore backup versi lama (v1–v5), serta restore mode `"Ganti semua"` untuk memastikan `waters` ikut dikosongkan.

## 6. Perintah Git
```bash
git status
git add src/types.ts src/db.ts src/lib.ts src/repo.ts src/components/HydrationCard.tsx src/components/HydrationHistoryCard.tsx src/components/ImportView.tsx src/components/TodayView.tsx src/components/HistoryView.tsx reports/hidrasi.md
git commit -m "feat: tambah fitur hidrasi (waters, ml opsional, grafik 7/30 hari, backup v6)"
```
