# Laporan Perapihan Tata Letak Hari Ini

## 1. File yang Diubah / Dibuat
### Diubah
- `src/components/TodayView.tsx` — Mengubah urutan tampilan menjadi: navigator tanggal, Informasi Gizi, Hidrasi, Puasa, Jurnal Makan (pengingat backup tetap di atas bila muncul); memperkecil donut gizi dari `128 px` (`ringRadius = 48`) menjadi `96 px` (`ringRadius = 41`) dengan grid `grid-cols-[auto_1fr]`; memindahkan tombol pill `Atur target` ke header `Informasi Gizi` dan badge `Melebihi` ke samping label `Total Dikonsumsi`; menyatukan jarak grid utama menjadi `gap-3` dan padding kartu menjadi `p-3.5`; memastikan tinggi sentuh minimal `44 px` pada `Ke Hari Ini` dan `Atur target`.
- `src/components/FastingCard.tsx` — Merampingkan kartu Puasa agar selebar dan seirama dengan kartu Hidrasi (`p-3.5 flex flex-col gap-2.5`): baris atas ikon + `Puasa` + pill `Atur · <pola>`, baris tengah waktu berjalan `/` target + sisa waktu di kanan + progress bar `h-2.5` + info ringkas 1 baris, dan satu tombol penuh di bawah (`Mulai Puasa` / `Akhiri Puasa`, `min-h-[44px]`). Memindahkan pilihan preset `16:8`, `18:6`, `20:4`, `Atur sendiri`, input `Jam (0–23)` & `Menit (0–59)`, serta tombol `Ubah mulai` / `Ubah akhir` (saat puasa aktif) ke panel bawah `Atur Puasa` yang didukung `useBackClose` (tombol Kembali menutup panel). Tidak mengubah logika puasa, Dexie, atau backup.
- `src/components/HydrationCard.tsx` — Menyamakan padding/jarak menjadi `p-3.5 flex flex-col gap-2.5`, menyamakan ukuran metrik utama menjadi `text-2xl`, merapikan header agar tidak membungkus di layar sempit, dan menaikkan area sentuh pill target serta tombol hapus air manual ke minimal `44 px`.

### Dibuat
- `reports/tata-letak-ramping.md` — Laporan ini.

## 2. Hasil `npm run lint` dan `npm run build`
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
dist/assets/index-D8Rt6GbZ.css   46.63 kB │ gzip:   8.84 kB
dist/assets/index-CZLqbmtc.js   836.01 kB │ gzip: 225.51 kB
[plugin builtin:vite-reporter] (!) Some chunks are larger than 500 kB after minification. Consider:
- Using dynamic import() to code-split the application
- Use build.rolldownOptions.output.codeSplitting to improve chunking: https://rolldown.rs/reference/OutputOptions.codeSplitting
- Adjust chunk size limit for this warning via build.chunkSizeWarningLimit.
✓ built in 686ms
PWA v2.0.0
mode      generateSW
precache  14 entries (872.58 KiB)
files generated
  dist/sw.js
  dist/workbox-7e5eb42b.js
```

Catatan: `build` hanya menampilkan peringatan bawaan terkait `__dirname` di `vite.config.ts` dan ukuran bundle > 500 kB; tidak ada error.

## 3. Keputusan yang Diambil Sendiri
- **Pill `Atur · <pola>`:** Saat pola adalah `custom`, pill menampilkan durasi ringkas (mis. `Atur · 16j 30m`) alih-alih teks panjang `Atur sendiri (16j 30m)` agar baris header tetap satu baris dan bebas overflow di lebar `360 px`.
- **Target sentuh kompak:** Tombol pill di header (`Atur target`, `%` hidrasi, `Atur · 16:8`) menggunakan `min-h-[44px]` dengan margin vertikal negatif tipis (`-my-1` / `-my-1.5`) sehingga area sentuh minimal `44 px` tanpa membuat header kartu tampak tinggi.
- **Input jam & menit di panel `Atur Puasa`:** Ditampilkan langsung di dalam panel (di bawah 4 tombol preset `grid-cols-2 sm:grid-cols-4`) dan otomatis mengalihkan pilihan lokal ke `custom` saat diketik, dengan memanggil handler `handleCustomTimeChange` yang sudah ada.
- **Tombol ubah waktu mulai/akhir:** Saat puasa aktif, panel `Atur Puasa` menampilkan `Ubah mulai` dan `Ubah akhir` yang menutup panel `Atur Puasa` lalu membuka modal waktu (`timeModal`) yang sudah ada; keduanya sama-sama terdaftar pada `useBackClose`.
- **Badge `Melebihi`:** Dipindahkan ke sebelah label `Total Dikonsumsi` agar tidak berdesakan dengan tombol `Atur target` di header `Informasi Gizi` pada lebar `360 px`.
- **Donut gizi:** Diubah dari `w-32 h-32` (`viewBox 120`, `r=48`) ke `w-24 h-24` (`viewBox 100`, `r=41`) dengan angka tengah `text-lg` dan label `text-[10px]` (`Lebih kkal` / `Sisa kkal`).

## 4. Uji Manual di HP yang Belum Dilakukan
- Memeriksa urutan kartu di halaman Hari Ini: navigator tanggal → Informasi Gizi → Hidrasi → Puasa → Jurnal Makan (mode gelap & terang).
- Membandingkan tinggi dan lebar kartu Hidrasi vs kartu Puasa secara visual (baik saat puasa aktif, target tercapai, maupun belum mulai).
- Menguji tidak ada overflow horizontal di lebar `360 px`, termasuk saat angka kalori `4` digit, status `Melebihi`, nama pola kustom (mis. `Atur · 16j 30m`), dan tombol `Ke Hari Ini` muncul.
- Membuka panel bawah `Atur Puasa`, mengganti preset `16:8`/`18:6`/`20:4`, mengubah jam & menit kustom, lalu menekan tombol Kembali Android untuk memastikan panel tertutup tanpa keluar aplikasi.
- Saat puasa aktif, membuka `Atur Puasa` → `Ubah mulai` / `Ubah akhir`, mengubah jam, lalu memeriksa tombol Kembali Android menutup modal.
- Memastikan seluruh tombol (`Atur target`, pill target Hidrasi, pill `Atur · ...`, `Mulai Puasa` / `Akhiri Puasa`, tombol hapus air, `Ke Hari Ini`) nyaman disentuh dengan area minimal `44 px` dan kontras mode terang tetap jelas.

## 5. Perintah Git
```bash
git status
git add src/components/TodayView.tsx src/components/FastingCard.tsx src/components/HydrationCard.tsx reports/tata-letak-ramping.md
git commit -m "ui: rapikan tata letak Hari Ini dan samakan kartu Puasa dengan Hidrasi"
```
