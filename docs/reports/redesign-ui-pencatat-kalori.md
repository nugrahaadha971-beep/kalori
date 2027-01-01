# Laporan Redesign UI — Pencatat Kalori (Glassmorphism Emerald-Mint)

**Tanggal:** 2026-12-31  
**Cakupan:** Styling saja (Tailwind CSS & variabel tema CSS). Tidak ada perubahan logika bisnis, skema Dexie, query, handler, tipe data, alur fitur, maupun penambahan dependensi/API/permintaan jaringan.

---

## 1. Daftar File yang Diubah

1. **`src/index.css`**
   - Menambahkan token tema lengkap di `:root` (mode terang) dan `.dark` (mode gelap): latar gradasi (`#0B1114 → #0F161A` gelap, `#F1F6F4 → #E6EFEC` terang), surface kartu glassmorphism (`rgba(22, 32, 38, 0.72)` gelap, `rgba(255, 255, 255, 0.86)` terang), border, teks, aksen emerald-mint, permukaan timer puasa, tombol Import AI, header, navigasi bawah, track progress, dan status danger.
   - Menambahkan utility class komponen `.pk-app-bg`, `.pk-card`, `.pk-fast-card`, `.pk-surface-alt`, `.pk-modal`, `.pk-input`, `.pk-btn-primary`, `.pk-btn-ghost`, `.pk-btn-ai`, `.pk-badge-emerald`, `.pk-header`, `.pk-nav`, `.pk-divider`, `.pk-text`, `.pk-text-secondary`, `.pk-text-muted`, `.pk-accent-text`, `.pk-track`, `.pk-danger-text`, dan `.pk-danger-box`.
   - Menambahkan aturan scoped `.divide-y.pk-divider > :not(:last-child)` dan `.divide-x.pk-divider > :not(:last-child)` agar garis pemisah daftar memakai `var(--pk-border)` di mode terang & gelap (bukan `currentColor`).
2. **`index.html`**
   - Memperbarui `<meta name="theme-color" content="#0B1114" />`, `apple-mobile-web-app-status-bar-style` menjadi `black-translucent`, dan kelas `<body>` memakai `.pk-app-bg`.
3. **`src/App.tsx`**
   - Header glassmorphism: kiri judul **Pencatat Kalori** dengan dot emerald kecil; kanan tombol pasang aplikasi (jika tersedia), tombol toggle tema, tombol ikon notifikasi (`disabled`, `title="Belum tersedia"`, `aria-label="Notifikasi (belum tersedia)"`) dengan dot emerald, dan avatar bulat inisial `PK` non-interaktif (`role="img"`, `title="Belum tersedia"`, `aria-label="Avatar pengguna PK (belum tersedia)"`).
   - Bottom navigation `.pk-nav` blur dengan dua tab (`Hari Ini`, `Riwayat`), indikator emerald bercahaya di atas tab aktif.
   - Menyesuaikan styling banner offline agar terbaca di kedua mode.
4. **`src/components/FastingCard.tsx`** *(file sudah ada sebelumnya; hanya styling yang diubah)*
   - Kartu `.pk-fast-card` gradasi dark-teal ke dark-slate (dengan varian terang yang kontras).
   - Header kartu: ikon `Timer` dalam kotak emerald + judul **Puasa Intermiten** dan pill badge **Target: ...**.
   - Segmented selector (`16:8`, `18:6`, `20:4`, `Atur Sendiri`), status berjalan/idle, progress bar emerald, dua tombol 50/50 (**Mulai Puasa** / **Akhiri Puasa**), tombol ubah waktu manual, dan modal waktu puasa.
5. **`src/components/TodayView.tsx`**
   - Date Navigator (`rounded-xl`, tombol kiri/kanan, ikon `Calendar`, input tanggal di tengah, tombol `Ke Hari Ini`).
   - Kartu **Informasi Gizi**: SVG donut progress ring bergradasi emerald dengan ujung membulat + angka di tengah + tombol `Atur target`, ringkasan **Total Dikonsumsi** dengan ikon `Flame`, 3 kolom makro (Protein biru/sky, Karbohidrat amber, Lemak coral `#F97066`) dengan bar tipis membulat, serta 3 tombol aksi (`Tambah Manual`, `Import AI`, `Favorit`).
   - **Jurnal Makan**: layout responsif `grid-cols-1 md:grid-cols-2 gap-3`, kotak ikon kategori `rounded-xl`, ringkasan item/kkal, tombol `+`, seluruh aksi waktu makan, grup yang dapat expand/collapse, dan baris komponen.
   - Menyelaraskan seluruh toast dan modal/panel bawah: banner urungkan (`undoState`), modal **Pindahkan Catatan**, pemberitahuan status (`statusNotice`), modal **Ubah Porsi Grup**, modal **Gabungkan**, modal **Salin dari Kemarin**, modal **Tambah/Ubah Makanan** (tab Manual/Favorit/Ubah Porsi/Koreksi Gizi), panel bawah **Import AI**, serta dialog konfirmasi hapus favorit.
6. **`src/components/ManualCopyDialog.tsx`**
   - Diselaraskan ke `.pk-modal`, `.pk-input`, `.pk-btn-ghost`, `.pk-btn-primary`, `.pk-divider`, dan `.pk-text*`.
7. **`src/components/FastingHistorySection.tsx`**
   - Diselaraskan ke `.pk-card`, `.pk-modal`, `.pk-input`, `.pk-btn-primary`, `.pk-btn-ghost`, `.pk-divider`, `.pk-accent-text`, `.pk-danger-text`, dan tombol hapus merah kontras tinggi.
8. **`src/components/HistoryView.tsx`**
   - Menyelaraskan kartu **Riwayat Kalori**, **Berat Badan**, **Backup & Restore**, **Tampilan & Aplikasi**, **Target Harian**, **Kalkulator TDEE**, dan modal panduan iOS ke token `.pk-*`.
   - Warna grafik SVG disesuaikan: batang/garis sesuai target emerald, batang melebihi target coral (`#F97066`), grid dan label sumbu slate halus.
9. **`src/components/ImportView.tsx`**
   - Menyelaraskan form prompt, pemilih penyedia AI, tombol utama **Salin & buka AI**, tombol **Salin saja** / **Bagikan ke AI**, kotak error, kotak duplikat, kartu pratinjau satuan/grup, dan tombol simpan ke token `.pk-*`.
   - Mengganti tombol konfirmasi duplikat **Simpan lagi** ke `bg-amber-400 hover:bg-amber-300 text-slate-950` agar rasio kontras memenuhi WCAG AA.

---

## 2. Verifikasi Statis & Build

### `grep` pemeriksaan sisa kelas lama & panggilan jaringan
- Sisa kelas brutalist (`border-neutral-950`, `bg-[#151b18]`, `bg-[#15803d]`, `bg-[#0d110f]`, `border-b-4`, `border-t-4`): **0 hasil** (`CLEAN`).
- Sisa kelas `text-neutral-*`, `bg-neutral-*`, `border-neutral-*`, `#15803d`, `#22c55e`, `#4ade80`: **0 hasil** (`CLEAN_NEUTRAL`).
- Pola jaringan/API (`fetch(`, `XMLHttpRequest`, `axios`, `api.openai`, `generativelanguage`, `anthropic`) di `src/`: **0 hasil** (`ZERO_NETWORK_CALLS`).

### Output verbatim `npm run lint` dan `npm run build` (exit code 0)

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
dist/assets/index-LG_LT9IS.css   41.91 kB │ gzip:   8.34 kB
dist/assets/index-CEqUu9_i.js   802.16 kB │ gzip: 219.00 kB
[plugin builtin:vite-reporter] (!) Some chunks are larger than 500 kB after minification. Consider:
- Using dynamic import() to code-split the application
- Use build.rolldownOptions.output.codeSplitting to improve chunking: https://rolldown.rs/reference/OutputOptions.codeSplitting
- Adjust chunk size limit for this warning via build.chunkSizeWarningLimit.
✓ built in 713ms
PWA v2.0.0
mode      generateSW
precache  14 entries (834.92 KiB)
files generated
  dist/sw.js
  dist/workbox-7e5eb42b.js
```

*Catatan:* Kedua peringatan Vite (`__dirname` di `vite.config.ts:85:40` dan ukuran chunk JS > 500 kB) sudah ada sebelumnya dan tidak diubah karena di luar cakupan redesign styling.  
*Catatan lingkungan sandbox:* `git status --short` gagal dengan `fatal: not a git repository (or any of the parent directories): .git`, sehingga status git belum diperiksa dari sandbox.

### Pengecekan Kontras Rasio Terhitung (WCAG AA >= 4.5:1)
Dihitung memakai skrip Node rumus luminansi relatif WCAG terhadap warna hex solid utama:
- Dark `#FFFFFF` di `#162026`: **16.55:1**
- Dark `#CBD5E1` di `#162026`: **11.15:1**
- Dark `#94A3B8` di `#162026`: **6.46:1**
- Dark `#34D399` di `#162026`: **8.61:1**
- Tombol utama `#03231D` di `#10B981`: **6.56:1**
- Tombol utama `#03231D` di `#34D399`: **8.66:1** *(dibanding `#FFFFFF` di `#34D399`: **1.92:1**)*
- Tombol konfirmasi duplikat `#020617` (`slate-950`) di `#FBBF24` (`amber-400`): **12.08:1**
- Tombol hapus `#FFFFFF` di `#DC2626` (`red-600`): **4.83:1**
- Light `#0F172A` di `#FFFFFF`: **17.85:1**
- Light `#334155` di `#FFFFFF`: **10.35:1**
- Light `#475569` di `#FFFFFF`: **7.58:1**
- Light `#047857` di `#FFFFFF`: **5.48:1**
- Light `#0F766E` di `#CCFBF1`: **4.86:1**

*(Belum diukur otomatis di atas surface semi-transparan dengan background ter-blur di browser nyata; wajib dicek visual di perangkat.)*

---

## 3. Keputusan yang Diambil Secara Mandiri

1. **Teks gelap `#03231D` pada tombol gradasi emerald (`#10B981 → #34D399`):** Teks putih pada `#34D399` hanya memiliki kontras **1.92:1** (gagal WCAG AA). Warna `#03231D` menghasilkan **6.56:1–8.66:1**.
2. **Teks gelap `#020617` pada tombol duplikat "Simpan lagi" (`bg-amber-400`):** Pengganti `bg-amber-600 text-white` (3.19:1) agar naik menjadi **12.08:1**.
3. **`FastingCard.tsx` sudah tersedia:** Komponen timer puasa sudah dibuat pada tahap sebelumnya, sehingga hanya kelas styling yang diperbarui tanpa menambah atau mengubah logika puasa.
4. **Elemen header non-fungsional:** Ikon notifikasi dirender sebagai `<button disabled title="Belum tersedia" aria-label="Notifikasi (belum tersedia)">`, sedangkan avatar inisial `PK` dirender sebagai `<div role="img" title="Belum tersedia" aria-label="Avatar pengguna PK (belum tersedia)">`.
5. **Grid responsif:** Di `>= 768px`, `FastingCard`, `Date Navigator`, dan `Informasi Gizi` tampil penuh (`md:col-span-12`, donut + ringkasan tersusun 2 kolom di dalam kartu Informasi Gizi), sedangkan 4 kartu **Jurnal Makan** menggunakan `grid-cols-1 md:grid-cols-2 gap-3`.
6. **Harmonisasi komponen lain:** `HistoryView.tsx`, `FastingHistorySection.tsx`, `ImportView.tsx`, dan `ManualCopyDialog.tsx` ikut disesuaikan ke token `.pk-*` agar konsisten saat berpindah tab maupun membuka panel Import AI dan dialog salin manual.
7. **Perbaikan selector `.divide-y.pk-divider`:** Ditambahkan di `src/index.css` agar garis pemisah anak daftar memakai `var(--pk-border)`, bukan mewarisi `currentColor`.

---

## 4. Checklist Uji Manual di Ponsel / Tablet (Belum Dijalankan)

Pengujian visual interaktif di browser/perangkat **belum dilakukan** pada sesi ini:

- [ ] **Mode terang — pemeriksaan kontras visual:** Buka semua layar (`Hari Ini`, `Riwayat`, seluruh modal, panel `Import AI`, `ManualCopyDialog`) di mode terang; pastikan teks muted, label input, garis pemisah, badge emerald, tombol `Import AI`, dan angka makro tetap tajam dan nyaman dibaca.
- [ ] **Mode gelap & performa glass blur:** Periksa kelancaran scroll dan keterbacaan `backdrop-blur-xl` di ponsel Android/Safari iOS (terutama saat daftar makanan panjang dan panel bawah terbuka).
- [ ] **Responsif `360px`:** Pastikan tidak ada overflow horizontal, tombol aksi (`Tambah Manual`, `Import AI`, `Favorit`) 3 kolom rapi, segmented selector puasa tidak terpotong, dan seluruh target sentuh nyaman (`>= 44px`).
- [ ] **Responsif `768px` & `1024px`:** Pastikan **Jurnal Makan** tampil 2 kolom sejajar, modal tampil terpusat dengan sudut `rounded-2xl`, dan **Riwayat** tampil proporsional 7/5 kolom.
- [ ] **Header:** Pastikan judul + dot emerald sejajar, toggle tema bekerja bolak-balik, ikon notifikasi tidak bisa diklik (`disabled`), dan avatar `PK` hanya dekoratif.
- [ ] **Timer puasa intermiten:** Uji pilih pola (`16:8`, `18:6`, `20:4`, `Atur Sendiri`), `Mulai Puasa`, `Ubah waktu mulai`, `Akhiri Puasa`, dan `Akhiri di jam manual`.
- [ ] **Donut progress ring & makro:** Uji saat kalori `0`, di tengah target, `100%`, dan melebihi target; pastikan angka `tabular-nums` tidak goyang dan warna Protein/Karbo/Lemak jelas.
- [ ] **Fitur jurnal makan & grup:** Uji expand/collapse grup, `Ubah porsi grup`, `Gabungkan`, `Salin dari kemarin`, `Pindahkan`, `Simpan favorit`, edit & hapus item, serta toast `Urungkan`.
- [ ] **Panel Import AI & Share Target:** Uji buka/tutup panel dengan tombol Kembali Android, pilih AI provider, `Salin & buka AI`, `Salin saja`, `Bagikan ke AI`, draf tidak hilang saat panel ditutup, dan alur berbagi dari aplikasi lain.
- [ ] **Halaman Riwayat:** Uji grafik kalori (7/30 hari), klik batang untuk buka tanggal, grafik berat badan (30/90 hari), riwayat puasa 30 hari (ubah & hapus), simpan target & TDEE, serta export/restore backup JSON (termasuk backup lama).
- [ ] **Safe area & keyboard virtual:** Pastikan modal/panel bawah dan navigasi bawah tidak tertutup navigation bar HP atau keyboard saat mengetik.

---

## 5. Perintah Git untuk Dijalankan Sendiri

Sesuai instruksi, `git push` tidak dijalankan otomatis. Jalankan perintah berikut di repo lokal Anda:

```bash
git status
git diff --stat
git add index.html src/index.css src/App.tsx src/components/FastingCard.tsx src/components/TodayView.tsx src/components/HistoryView.tsx src/components/FastingHistorySection.tsx src/components/ImportView.tsx src/components/ManualCopyDialog.tsx docs/reports/redesign-ui-pencatat-kalori.md
git commit -m "style: redesign UI Pencatat Kalori ke glassmorphism emerald-mint"
git push origin main
```
