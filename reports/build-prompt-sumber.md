# Laporan Perubahan Template `buildPrompt` (Sumber & Tautan)

## 1. File yang Diubah / Dibuat
### Diubah
- `src/lib.ts` — Hanya mengganti isi teks template di fungsi `buildPrompt(date, meal)` sesuai template baru yang memuat bagian `Cara mencari angka:` dan format sumber beserta tautan, dengan tetap mempertahankan `${date}` dan `${meal}`. Parser, skema, dan fitur lain tidak diubah.

### Dibuat
- `reports/build-prompt-sumber.md` — Laporan ini.

## 2. Hasil Uji `parseCode` dan `buildPrompt` (`npx tsx`)
Diuji dengan `buildPrompt('2027-01-01', 'lunch')` dan contoh balasan lengkap 6 bagian yang memuat tautan sumber (`https://fdc.nal.usda.gov/...`) serta blok kode JSON satu baris (`group` dihapus untuk item tunggal, `ml: 200` hanya untuk kopi hitam):

```text
has_date_meal: true
has_panganku: true
ends_with_makanan_saya: true
brace_outside_example_count: 0
parse_ok: true
repaired: false
date: 2027-01-01
meal: lunch
items_count: 3
item_0_ml: undefined, item_2_ml: 200
item_0_group: undefined
note_len: 42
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
dist/assets/index-Cj11WBPp.css   46.71 kB │ gzip:   8.86 kB
dist/assets/index-B8pSwT46.js   836.16 kB │ gzip: 225.60 kB
[plugin builtin:vite-reporter] (!) Some chunks are larger than 500 kB after minification. Consider:
- Using dynamic import() to code-split the application
- Use build.rolldownOptions.output.codeSplitting to improve chunking: https://rolldown.rs/reference/OutputOptions.codeSplitting
- Adjust chunk size limit for this warning via build.chunkSizeWarningLimit.
✓ built in 731ms
PWA v2.0.0
mode      generateSW
precache  14 entries (872.80 KiB)
files generated
  dist/sw.js
  dist/workbox-7e5eb42b.js
```

Catatan: `build` menampilkan peringatan bawaan terkait `__dirname` di `vite.config.ts` dan ukuran bundle > 500 kB; tidak ada error.

## 4. Keputusan yang Diambil Sendiri
- Menyalin teks template persis seperti yang diminta pengguna (termasuk urutan sumber `label kemasan dari foto saya, TKPI (panganku.org), USDA FoodData Central, situs resmi merek`, contoh JSON satu baris dengan `"group":""` dan `"ml":0`, serta `Makanan saya:` di baris terakhir).
- Tidak mengubah fungsi, parser, skema, maupun file kode lain di luar `buildPrompt`.

## 5. Uji Manual yang Belum Dilakukan
- Menyalin prompt dari panel **Import AI** atau tab **AI** pada **Tambah Makanan** di HP dan mengirimnya ke AI yang memiliki akses pencarian web (mis. Gemini/ChatGPT/Claude) untuk melihat apakah AI mencantumkan nama entri, kkal per 100 g, tautan sumber yang benar-benar dibuka, serta keyakinan.
- Menempel balasan nyata dari AI yang berisi tautan tersebut ke aplikasi, menekan **Baca kode**, dan memastikan pratinjau komponen, `group`, `ml`, dan `note` tampil dengan benar.

## 6. Perintah Git
```bash
git status
git add src/lib.ts reports/build-prompt-sumber.md
git commit -m "chore(prompt): tambahkan panduan pencarian sumber dan tautan di buildPrompt"
```
