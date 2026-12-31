# Pencatat Kalori

Aplikasi web progresif (PWA) pencatat kalori, makronutrisi harian, makanan favorit, dan berat badan berbasis **local-first**. Seluruh data tersimpan di browser perangkat (IndexedDB melalui Dexie.js), tanpa backend, tanpa API key, dan tanpa pengiriman data ke server.

## Fitur Utama

- **Hari Ini**
  - Ringkasan kalori & makronutrisi harian terhadap target aktif.
  - Tiga aksi cepat: **Tambah Manual**, **Import AI** (panel bawah), dan **Favorit**.
  - Pengelompokan hidangan (contoh: *Siomay Bandung*), ubah porsi grup secara proporsional, gabungkan item lama, dan simpan grup sebagai favorit.
  - **Salin dari kemarin**, **Pindahkan** catatan (1 item, 1 grup, atau 1 waktu makan) lengkap dengan **Urungkan**.
  - Pengingat backup otomatis setiap 14 hari (bisa ditunda 1 hari atau backup langsung).
  - Otomatis berpindah tanggal saat melewati tengah malam ketika aplikasi kembali aktif.
- **Import AI (tanpa API)**
  - Memilih waktu makan awal otomatis sesuai jam perangkat.
  - Pilihan aplikasi AI (Gemini, ChatGPT, Claude) yang disimpan di `localStorage`, tombol **Salin & buka AI**, **Salin saja**, dan **Bagikan ke AI** (`navigator.share`).
  - Menerima teks dari menu berbagi perangkat (`share_target`), otomatis menampilkan pratinjau tanpa menyimpan otomatis.
  - Draf tersimpan lokal di perangkat, validasi JSON v1, deteksi duplikat, dan pratinjau berkelompok.
- **Riwayat & Pengaturan**
  - Grafik batang SVG kalori 7/30 hari dengan garis target.
  - Pencatatan berat badan harian (20–400 kg) dengan grafik garis SVG 30/90 hari dan rata-rata 7 hari.
  - Target harian berdasarkan tanggal berlaku dan kalkulator TDEE.
  - Export/restore backup JSON (`schemaVersion: 4`, mendukung restore versi 1–4; mode **Gabung** dan **Ganti semua**).
  - Mode terang/gelap dan instalasi PWA untuk penggunaan offline.

## Pengembangan Lokal

Prasyarat: Node.js 22+.

```bash
npm ci
npm run dev      # server lokal
npm run lint     # pemeriksaan tipe TypeScript (tsc --noEmit)
npm run build    # build produksi ke dist/
```

## Deploy ke GitHub Pages

Workflow `.github/workflows/deploy.yml` membangun aplikasi otomatis saat push ke `main` dengan base path dinamis dari `GITHUB_REPOSITORY`:

- Repo biasa (mis. `user/kalori`) menggunakan `/kalori/`.
- Repo situs utama (`user/user.github.io`) menggunakan `/`.
- Build lokal menggunakan `/`.

Aktifkan **Settings → Pages → Source: GitHub Actions** di repositori GitHub.
