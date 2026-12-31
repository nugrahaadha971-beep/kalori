# Laporan Perbaikan Hasil Audit — Pencatat Kalori

Tanggal: 2026-12-31  
Lingkup: Pengerjaan 12 item dari prompt perbaikan hasil audit tanpa API AI, tanpa API key, tanpa backend, dan tanpa perubahan versi Dexie (`version(3)`), kontrak JSON import v1, maupun kompatibilitas backup v1–v4.

---

## 1. Status 12 Item Perbaikan

| # | Item | Status | File Diubah / Dihapus | Ringkasan |
|---|---|---|---|---|
| 1 | Base path dinamis GitHub Pages | selesai | `vite.config.ts` | Menghitung `repoName` dari `process.env.GITHUB_REPOSITORY?.split('/')[1]`; memakai `/<repo>/` saat `GITHUB_ACTIONS` aktif dan bukan repo `*.github.io`, selain itu `/`. |
| 2 | Path ikon & `id` manifest PWA | selesai | `vite.config.ts` | `manifest.id = base`; `src` ikon diubah menjadi relatif tanpa garis miring awal (`pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png`). |
| 3 | Bug nama grup saat tambah/edit log | selesai | `src/repo.ts`, `src/components/TodayView.tsx` | Menambah `normalizeGroupKey` & `resolveGroupForLog` (kosong/spasi membersihkan `group` & `groupId`; nama sama mempertahankan `groupId`; nama baru/ganti nama memakai `groupId` grup cocok pada `(date, meal)` yang sama atau membuat UUID baru). `addManual` & `correctLog` dijalankan dalam transaksi `rw`. Input `Grup hidangan (opsional)` ditampilkan pada modal tambah manual dan `Koreksi Gizi`. |
| 4 | Pergantian hari lewat tengah malam | selesai | `src/App.tsx` | Memantau `visibilitychange` dan `focus` memakai `lastKnownTodayRef` & `selectedDateRef`; jika hari lokal berubah saat pengguna sedang membuka tanggal "hari ini" yang lama, `selectedDate` otomatis berpindah ke tanggal baru. |
| 5 | Pembersihan sisa Gemini / server | selesai sebagian* | `package.json`, `package-lock.json`, `metadata.json`, `.gitignore`, `README.md`, hapus `.env.example` | Menghapus `@google/genai`, `dotenv`, `express`, `@types/express` dari `package.json` dan menyinkronkan `package-lock.json`. `majorCapabilities` dikosongkan, `.env.example` dan entri `!.env.example` dihapus, `README.md` ditulis ulang bersih dalam bahasa Indonesia. **\*Catatan:** `npm ci` penuh tidak dijalankan ulang sukses di sandbox (lihat bagian 2). |
| 6 | Hapus file internal prompt | selesai | hapus `public/assets/` (`public/assets/aistudio/*`), `.gitignore` | Memastikan tidak ada rujukan `assets/aistudio` di kode, menghapus folder `public/assets`, dan menambahkan `.aistudio/` ke `.gitignore`. Folder `public/` kini hanya berisi 5 ikon PWA. |
| 7 | CI GitHub Actions | selesai | `.github/workflows/deploy.yml` | Menaikkan Node.js dari `20` ke `22` (`actions/setup-node@v4`, `cache: npm`) dan menambahkan langkah `npm run lint` sebelum `npm run build`. |
| 8 | Waktu makan bawaan Import AI | selesai | `src/components/ImportView.tsx` | Menambah `defaultMealForHour(hour)` (`4–10`: `breakfast`, `11–14`: `lunch`, `17–20`: `dinner`, lainnya `snack`) dan memakainya untuk nilai awal `promptMeal` & `editMeal`. |
| 9 | Mode Gabung (`merge`) saat restore | selesai | `src/repo.ts` | Menambah `selectFavoritesForMerge` (lewati duplikat berdasarkan nama ternormalisasi atau `id`, termasuk duplikat dalam array masuk) dan `selectTargetsForMerge` (lewati `effectiveFrom` yang sudah ada). Mode `replace` tidak berubah. |
| 10 | Tombol Kembali Android untuk semua overlay | selesai | `src/useBackStack.ts`, `src/App.tsx`, `src/components/TodayView.tsx`, `src/components/HistoryView.tsx` | Hook `useBackClose(isOpen, onClose)` berbasis tumpukan LIFO global dan microtask `window.history.go(-steps)` diterapkan ke `ManualCopyDialog`, `editor`, `groupModal`, `mergeModal`, `copyPreview`, `moveModal`, `importOpen`, `confirmDialog`, `restorePreview`, dan `showIOSGuide`. |
| 11 | Konfirmasi sebelum timpa/hapus favorit | selesai | `src/components/TodayView.tsx` | Menambah `confirmDialog` dalam aplikasi (`z-[70]`, terhubung `useBackClose`). Menyimpan favorit tunggal maupun grup dengan nama ternormalisasi yang sudah ada memunculkan dialog **"Timpa favorit?"**; menghapus favorit memunculkan **"Hapus favorit?"**. |
| 12 | Pesan error restore berbahasa Indonesia | selesai | `src/repo.ts`, `src/components/HistoryView.tsx` | `JSON.parse` dibungkus error ramah (`File backup rusak atau bukan format JSON yang valid.`), validasi memakai `backupSchema.safeParse` (`Format file backup tidak sesuai dengan Pencatat Kalori (versi 1–4).`), tanpa membocorkan error Zod mentah. |

---

## 2. Hasil Verifikasi Aktual

Semua perintah di bawah dijalankan di `/app/applet` setelah perubahan terakhir:

| Perintah | Hasil | Keterangan Aktual |
|---|---|---|
| `npm install --package-lock-only` | **Exit 0** | `up to date, audited 410 packages in 1s` (`package-lock.json` tersinkronisasi tanpa dependensi `@google/genai`, `express`, `dotenv`, `@types/express`). |
| `npm ci --dry-run` | **Exit 0** | `added 27 packages, and removed 99 packages in 736ms` (mengonfirmasi lockfile konsisten dengan `package.json`; 99 paket sisa di `node_modules` lama akan dibersihkan saat `npm ci` berjalan di lingkungan non-sandbox). |
| `npm ci` (eksekusi penuh) | **Belum lulus di sandbox** | Tidak dijalankan ulang penuh pada sesi ini karena pada percobaan sesi sebelumnya sandbox gagal dengan `spawnSync /app/applet/node_modules/esbuild/bin/esbuild EFAULT` saat postinstall `esbuild`. **Wajib terverifikasi di GitHub Actions / mesin lokal.** |
| `npm run lint` (`tsc --noEmit`) | **Exit 0** | 0 error TypeScript. |
| `npm run build` (`base: '/'`) | **Exit 0** | `dist/manifest.webmanifest` (0.63 kB), `dist/index.html` (1.80 kB), `dist/assets/index-DYQS1FUE.css` (27.96 kB), `dist/assets/index-lXbxyBf3.js` (773.15 kB), `dist/sw.js`, `dist/workbox-7e5eb42b.js`, 14 entri precache (793.01 KiB). |
| `GITHUB_ACTIONS=true GITHUB_REPOSITORY=user/kalori npm run build` | **Exit 0** | `dist/index.html` memuat `/kalori/apple-touch-icon.png`, `/kalori/icon.svg`, `/kalori/assets/...`, `/kalori/manifest.webmanifest`. `dist/manifest.webmanifest` memuat `"start_url":"./"`, `"scope":"./"`, `"id":"/kalori/"`, `"share_target":{"action":"./",...}`, dan ketiga `icons[].src` relatif tanpa `/`. |
| `GITHUB_ACTIONS=true GITHUB_REPOSITORY=user/user.github.io npm run build` | **Exit 0** | `dist/index.html` memuat `/...` dan `dist/manifest.webmanifest` memuat `"id":"/"` serta ikon relatif. |
| `npm run build` (build akhir) | **Exit 0** | Dijalankan ulang terakhir sehingga `dist/` berada pada konfigurasi lokal `base: '/'`. |
| `npx tsx tmp-audit-test.ts` | **Exit 0** (setelah 1 perbaikan) | Run ke-1 gagal karena `resolveGroupForLog` belum memangkas string spasi-saja `'   '`. Setelah diperbaiki di `src/repo.ts` dengan `normalizeGroupName(rawGroup)`, run ke-2 mencetak `ALL_AUDIT_LOGIC_TESTS_PASSED { resolveGroupForLog: 'ok (6 cases)', selectFavoritesForMerge: 'ok (kept 1/4)', selectTargetsForMerge: 'ok (kept 1/3)', defaultMealForHour: 'ok (12 cases)' }`. File `tmp-audit-test.ts` sudah dihapus. |
| Pemeriksaan sisa Gemini / jaringan (`grep`) | **Bersih** | `grep -rnE '"@google/genai"\|"express"\|"dotenv"\|"@types/express"' package.json package-lock.json` → `CLEAN`. `grep` pada `src`, `index.html`, `vite.config.ts`, `metadata.json`, `.gitignore`, `README.md` untuk `@google/genai`, `express`, `dotenv`, `fetch(`, `XMLHttpRequest`, `apiKey`, `API_KEY`, `assets/aistudio` → tidak ada kecocokan. (Di `package-lock.json`, kata `express` hanya muncul pada paket Babel bawaan seperti `@babel/helper-member-expression-to-functions`). |

Catatan peringatan build (tidak memblokir):
- Vite 8 memberi peringatan `__dirname` pada `vite.config.ts:85:40` (berasal dari plugin bawaan `copy-unbundled-src-assets` yang diminta tidak dihapus).
- Bundel JS `dist/assets/index-lXbxyBf3.js` berukuran 773.15 kB (> 500 kB minified, 209.88 kB gzip).

---

## 3. Keputusan Mandiri & Catatan Teknis

- **Menambahkan `normalizeGroupName(rawGroup)` di dalam `resolveGroupForLog` (`src/repo.ts`):** ditemukan saat menjalankan uji logika sementara agar input spasi-saja juga membersihkan `group` dan `groupId`, bukan membuat grup bernama `'   '`.
- **Menjaga string grup hasil `trim()` (mencocokkan via `normalizeGroupKey`):** huruf besar/kecil dan spasi internal pengguna tetap dipertahankan saat ditampilkan, sedangkan pencocokan duplikat grup dan nama favorit mengabaikan perbedaan huruf besar/kecil dan spasi berlebih.
- **Menampilkan kolom `Grup hidangan (opsional)` di modal tambah manual dan `Koreksi Gizi`:** agar perbaikan item #3 bisa langsung dipakai lewat antarmuka, dengan tombol `Lepaskan` hanya muncul saat mengedit item yang sudah punya grup.
- **`src/useBackStack.ts`:** keterbatasan minor yang perlu diketahui — jika sebuah overlay yang *bukan* berada di paling atas ditutup lebih dulu oleh kode, entri tersebut tidak memanggil `history.back()` sehingga satu entri history kosong dapat tertinggal sampai pengguna menutup lapisan lainnya. Alur normal (menutup lapisan paling atas) berjalan LIFO dengan rapi.
- **`bun.lock` dibiarkan:** file environment dari container; tidak diubah/dihapus karena tidak diminta.
- **Versi skema tetap utuh:** Dexie tetap `version(3)`, kontrak JSON import v1 (`src/lib.ts`) tidak berubah, dan backup `schemaVersion` 1–4 tetap didukung.

---

## 4. Daftar Uji Manual di Android / GitHub Pages

- [ ] Push ke branch `main` dan pastikan workflow GitHub Actions (`npm ci`, `npm run lint`, `npm run build`, deploy) hijau seluruhnya.
- [ ] Buka aplikasi hasil deploy di `https://<username>.github.io/<repo>/`, pastikan ikon manifest dan CSS/JS termuat tanpa error 404.
- [ ] Instal PWA di Android dan coba buka dalam mode pesawat.
- [ ] Uji **Share Target** (`Bagikan ke Pencatat Kalori`) dalam kondisi online dan offline: panel Import AI terbuka dengan pratinjau tanpa simpan otomatis, dan query URL dibersihkan.
- [ ] Uji tombol **Kembali Android** berlapis: `Import AI` → `ManualCopyDialog`, `Editor` → `MoveModal`, serta `confirmDialog` saat menimpa/menghapus favorit (tutup satu lapis per tekan, tidak langsung keluar aplikasi).
- [ ] Uji **tambah/ubah/kosongkan nama grup** pada tambah manual & Koreksi Gizi (memastikan item bergabung atau terpisah sesuai nama grup pada tanggal & waktu makan yang sama).
- [ ] Uji **konfirmasi Timpa favorit? & Hapus favorit?** (baik item tunggal maupun grup).
- [ ] Uji **restore backup v1, v2, v3, dan v4** pada mode **Gabung** (pastikan favorit dan target yang sudah ada tidak terduplikasi/tertimpa) dan mode **Ganti semua**, serta uji upload file JSON rusak / bukan backup untuk memastikan pesan error singkat berbahasa Indonesia muncul.
- [ ] Uji **pergantian hari lewat tengah malam**: biarkan aplikasi terbuka di tab Hari Ini pada 23:59, lalu buka kembali setelah 00:00 dan pastikan tanggal berpindah otomatis jika sebelumnya berada di tanggal hari ini.

---

## 5. Perintah Git untuk Dijalankan Sendiri

Catatan: Direktori `/app/applet` ini tidak memiliki folder `.git`, jadi jalankan perintah di bawah pada salinan repo git lokal Anda setelah menyalin perubahan (jangan jalankan `git push` otomatis dari agen).

```bash
# 1. Periksa status perubahan dan file yang dihapus
git status

# 2. Hapus dari indeks git file internal & .env.example yang sudah dihapus di disk
git rm -r --cached public/assets/aistudio 2>/dev/null || true
git rm --cached .env.example 2>/dev/null || true

# 3. Stage seluruh perubahan (termasuk package.json, package-lock.json, README.md, laporan)
git add -A

# 4. Pastikan tidak ada file sensitif atau folder internal yang ikut ter-stage
git status

# 5. Commit & push
git commit -m "fix: terapkan perbaikan hasil audit, bersihkan sisa Gemini, dan tambah cek CI"
git push origin main
```
