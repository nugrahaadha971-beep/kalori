# Laporan Perubahan Template `buildPrompt`

## 1. File yang Diubah / Dibuat
### Diubah
- `src/lib.ts` — Hanya mengganti isi teks template pada fungsi `buildPrompt(date, meal)` sesuai template baru yang diminta, dengan mempertahankan interpolasi `${date}` dan `${meal}`. Parser, kontrak JSON, skema, dan fitur lain tidak diubah.

### Dibuat
- `reports/template-prompt-gizi.md` — Laporan ini.

## 2. Hasil Uji `parseCode` dan `buildPrompt` (`npx tsx`)
Diuji dengan `buildPrompt('2027-01-01', 'lunch')` dan contoh balasan lengkap 6 bagian (Dikenali, Rincian per komponen, Total, Analisis singkat, Sumber & tingkat keyakinan, dan blok kode JSON satu baris berisi `group` untuk komponen soto serta `ml` untuk kuah dan es teh tawar):

```text
has_date_meal: true
ends_with_makanan_saya: true
brace_outside_example_count: 0
parse_ok: true
repaired: false
date: 2027-01-01
meal: lunch
items_count: 4
item_0_group: Soto Ayam Lamongan, item_0_ml: undefined
item_2_group: Soto Ayam Lamongan, item_2_ml: 250
item_3_group: undefined, item_3_ml: 200
note_len: 41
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
dist/assets/index-LNAqUfOR.js   836.07 kB │ gzip: 225.55 kB
[plugin builtin:vite-reporter] (!) Some chunks are larger than 500 kB after minification. Consider:
- Using dynamic import() to code-split the application
- Use build.rolldownOptions.output.codeSplitting to improve chunking: https://rolldown.rs/reference/OutputOptions.codeSplitting
- Adjust chunk size limit for this warning via build.chunkSizeWarningLimit.
✓ built in 736ms
PWA v2.0.0
mode      generateSW
precache  14 entries (872.72 KiB)
files generated
  dist/sw.js
  dist/workbox-7e5eb42b.js
```

Catatan: `build` menampilkan peringatan bawaan terkait `__dirname` di `vite.config.ts` dan ukuran bundle > 500 kB; tidak ada error.

## 4. Keputusan yang Diambil Sendiri
- Menyalin susunan baris, tanda baca, dan teks template persis seperti yang diminta pengguna (termasuk baris contoh JSON dengan `"group":""` dan `"ml":0`, serta `Makanan saya:` di baris terakhir).
- Tidak mengubah fungsi, skema, atau validasi apa pun di luar `buildPrompt`.

## 5. Uji Manual yang Belum Dilakukan
- Menyalin prompt langsung dari panel **Import AI** maupun tab **AI** di **Tambah Makanan** pada HP, mengirim ke Gemini/ChatGPT/Claude bersama foto makanan dan teks, lalu memastikan balasan AI memuat 6 bagian lengkap tanpa kurung kurawal di luar blok kode JSON.
- Menempel balasan nyata dari AI tersebut ke kolom tempel aplikasi, menekan **Baca kode**, dan memeriksa pratinjau komponen, `group`, `ml` minuman/kuah, serta `note`.

## 6. Perintah Git
```bash
git status
git add src/lib.ts reports/template-prompt-gizi.md
git commit -m "chore(prompt): perbarui template buildPrompt dengan analisis dan sumber"
```
