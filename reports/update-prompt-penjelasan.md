# Laporan: Update Prompt Penjelasan (`buildPrompt`)

Tanggal: 2026-12-31

## 1. File yang Diubah

- `src/lib.ts` (hanya baris 115–133, fungsi `buildPrompt`).
- Tidak ada perubahan pada `parseCode`, `payloadSchema`, kontrak JSON, skema Dexie, UI, atau fitur lainnya.

## 2. Teks Prompt Baru (persis sesuai `src/lib.ts`)

```ts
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
```

## 3. Hasil Pengujian & Verifikasi (apa adanya)

### 3.1 Uji `buildPrompt` dan `parseCode` (`npx tsx -e ...`)

Perintah selesai dengan exit code `0`.

Skenario yang diuji:
1. `buildPrompt('2026-12-31', 'lunch')`: memeriksa keberadaan `${date}`, `${meal}`, baris terakhir `Makanan saya:`, aturan `group`, aturan `note` maksimal 100 karakter, aturan larangan kurung kurawal di luar blok kode JSON, tidak adanya `{` / `}` di luar baris contoh JSON, dan baris contoh JSON valid satu baris.
2. `parseCode(fullReply)`: balasan lengkap berisi penjelasan 2 kalimat, daftar komponen (nama, gram, kkal, P, K, L), baris total + catatan gizi singkat, dan blok kode fenced ` ```json ... ``` ` satu baris (3 item dengan `group: "Nasi goreng kampung"`, `note` 76 karakter).
3. `parseCode(unfencedReply)`: balasan lengkap berisi teks penjelasan + daftar + total + JSON satu baris tanpa pagar markdown (`group: ""`).
4. `parseCode(strayBraceReply)`: kasus negatif dengan tanda kurung kurawal `{perkiraan}` di luar blok kode JSON.

Output (exit code 0):
```text
=== CHECK 1: buildPrompt ===
{
  "hasDate": true,
  "hasMeal": true,
  "endsWithMakananSaya": true,
  "hasGroupRule": true,
  "hasNoteMax100": true,
  "hasNoBraceRule": true,
  "strayBracesOutsideExample": false,
  "exampleLineIsSingleLineJson": true
}
=== CHECK 2: parseCode (full reply with fenced JSON) ===
{
  "ok": true,
  "data": {
    "v": 1,
    "date": "2026-12-31",
    "meal": "lunch",
    "items": [
      {
        "name": "Nasi putih goreng",
        "grams": 200,
        "kcal": 350,
        "p": 6,
        "c": 68,
        "f": 5,
        "group": "Nasi goreng kampung"
      },
      {
        "name": "Telur ceplok",
        "grams": 55,
        "kcal": 110,
        "p": 7,
        "c": 0.5,
        "f": 9,
        "group": "Nasi goreng kampung"
      },
      {
        "name": "Minyak goreng",
        "grams": 10,
        "kcal": 88,
        "p": 0,
        "c": 0,
        "f": 10,
        "group": "Nasi goreng kampung"
      }
    ],
    "note": "Asumsi 1 piring sedang rumahan dengan 1 telur ceplok dan 10 g minyak goreng."
  },
  "repaired": false
}
noteLength: 76
=== CHECK 3: parseCode (full reply with unfenced JSON) ===
{
  "ok": true,
  "data": {
    "v": 1,
    "date": "2026-12-31",
    "meal": "snack",
    "items": [
      {
        "name": "Pisang kepok rebus",
        "grams": 100,
        "kcal": 115,
        "p": 1.2,
        "c": 29,
        "f": 0.2
      }
    ],
    "note": "Asumsi 1 buah pisang kepok ukuran sedang."
  },
  "repaired": false
}
=== CHECK 4: parseCode (negative case with stray braces outside code block) ===
{
  "ok": false,
  "errors": [
    "Format JSON rusak. Pastikan desimal memakai titik (4.1)."
  ]
}
```
*(Catatan: tampilan stdout tool menggabungkan baris baru; isi JSON dan pesan di atas ditampilkan sesuai substansi output persis tanpa perubahan.)*

### 3.2 `npm run lint` dan `npm run build`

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
dist/assets/index-VXP_buXn.css   44.26 kB │ gzip:   8.61 kB
dist/assets/index-kwaAPDnC.js   802.57 kB │ gzip: 219.21 kB
[plugin builtin:vite-reporter]
(!) Some chunks are larger than 500 kB after minification. Consider:
- Using dynamic import() to code-split the application
- Use build.rolldownOptions.output.codeSplitting to improve chunking: https://rolldown.rs/reference/OutputOptions.codeSplitting
- Adjust chunk size limit for this warning via build.chunkSizeWarningLimit.
✓ built in 641ms
PWA v2.0.0
mode      generateSW
precache  14 entries (837.62 KiB)
files generated
  dist/sw.js
  dist/workbox-7e5eb42b.js
```
*(Catatan: dua warning dari Vite — `__dirname` pada `vite.config.ts:85:40` dan ukuran chunk > 500 kB — sudah ada sebelumnya dan tidak menghalangi build.)*

### 3.3 Verifikasi Tambahan Platform

- `compile_applet`: `Build succeeded - the applet is compiled`
- `lint_applet`: `Linting completed successfully` (`$ tsc --noEmit`)

## 4. Keputusan yang Diambil Sendiri

1. **`payloadSchema.note` tetap `.max(200)`** di `src/lib.ts:53`, tidak diubah ke 100, agar kontrak JSON dan skema validasi tetap utuh sesuai instruksi; batas 100 karakter hanya diberlakukan di teks instruksi `buildPrompt`.
2. **Penegasan konsistensi angka:** Menulis aturan sebagai *"Angka di penjelasan, daftar, dan total harus sama persis dengan di JSON."* karena format balasan kini memuat angka di tiga bagian tersebut.
3. **Tanpa kurung kurawal di teks instruksi:** Memastikan tidak ada karakter `{` atau `}` di luar baris contoh JSON (karena `parseCode` memotong JSON dari `indexOf('{')` sampai `lastIndexOf('}')`, seperti terbukti pada Check 4).
4. **Struktur bernomor 1–4** pada bagian `Format balasan:` mengikuti urutan poin a–d dari instruksi, sambil tetap mempertahankan contoh JSON, aturan `group`, aturan satuan/desimal/bahasa, dan `Makanan saya:` di baris terakhir.
5. **Uji `parseCode` dilakukan via `npx tsx -e`** tanpa menambah file test baru atau mengubah dependensi proyek.

## 5. Uji Manual yang Belum Dilakukan

- Belum diuji langsung dengan aplikasi AI eksternal (**Gemini**, **ChatGPT**, **Claude**) menggunakan teks dan foto makanan nyata untuk memastikan kepatuhan model terhadap:
  - penjelasan maksimal 2 kalimat,
  - tidak adanya kurung kurawal `{}` di luar blok kode JSON,
  - konsistensi angka antara penjelasan, daftar komponen, total, dan JSON,
  - panjang `note` ≤ 100 karakter,
  - format blok kode JSON satu baris.
- Belum diuji secara interaktif di perangkat HP untuk alur **Salin & buka AI**, **Bagikan ke AI**, **Salin saja**, dan menempelkan balasan lengkap ke panel **Import AI** sampai tersimpan ke database lokal.

## 6. Perintah Git (untuk dijalankan sendiri)

Lingkungan ini sebelumnya tidak memiliki direktori `.git` aktif, sehingga tidak ada perintah `git` yang dijalankan di sini. Jika dijalankan di repositori lokal Anda:

```bash
git status
git diff src/lib.ts
git add src/lib.ts reports/update-prompt-penjelasan.md
git commit -m "Update teks prompt buildPrompt agar menyertakan penjelasan singkat"
git push
```
