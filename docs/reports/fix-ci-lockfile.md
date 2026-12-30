# Laporan Perbaikan CI: Lockfile npm Tidak Ditemukan (`kalori`)

Tanggal: 2026-12-30

## 1. Penyebab

Error pada step `Setup Node.js 20 (actions/setup-node@v4)` di GitHub Actions:

```text
Error: Dependencies lock file is not found in /home/runner/work/kalori/kalori.
Supported file patterns: package-lock.json,npm-shrinkwrap.json,yarn.lock
```

Temuan pemeriksaan struktur repo:
- `package.json` berada di root repositori (bukan di subfolder).
- `.gitignore` tidak meng-ignore `package-lock.json` (hanya `node_modules/`, `build/`, `dist/`, `coverage/`, `.DS_Store`, `*.log`, `.env*`, `!.env.example`).
- Di root hanya terdapat `bun.lock` (bawaan lingkungan container), **belum ada `package-lock.json`**.
- `.github/workflows/deploy.yml` memakai `actions/setup-node@v4` dengan `cache: npm` dan step `run: npm ci`, yang keduanya mewajibkan `package-lock.json`.
- Saat membuat `package-lock.json` dengan `npm install --package-lock-only`, ditemukan konflik peer dependency `ERESOLVE`: `vite@8.4.6` mensyaratkan `peerOptional esbuild@"^0.27.0 || ^0.28.0"`, sedangkan `package.json` masih mencantumkan `esbuild@"^0.25.0"`.

## 2. Perubahan Minimal

1. **`package.json`** (memenuhi peer dependency `vite@8.4.6` agar `npm install` dan `npm ci` tidak gagal `ERESOLVE`):

```diff
-    "esbuild": "^0.25.0",
+    "esbuild": "^0.28.0",
```

2. **`package-lock.json`** (file baru di root, dibuat dengan `npm install --package-lock-only --no-audit --no-fund`):
   - `lockfileVersion: 3`
   - `esbuild: 0.28.2`
   - `@esbuild/linux-x64` tersedia untuk runner GitHub Actions (`ubuntu-latest`).

3. **`.github/workflows/deploy.yml`**: **tidak diubah** — `cache: npm` dan `npm ci` tetap dipertahankan sesuai aturan.

## 3. Hasil Verifikasi

- `npm install --package-lock-only --no-audit --no-fund`: **Lulus** (tanpa error `ERESOLVE`, menghasilkan `package-lock.json` 161.327 byte).
- `npm ci --dry-run --no-audit --no-fund`: **Lulus** (exit code 0; `package.json` dan `package-lock.json` sinkron).
- `npm ci` penuh di container sandbox ini gagal pada postinstall `esbuild` dengan `spawnSync .../esbuild EFAULT` (keterbatasan filesystem sandbox container), sehingga `node_modules` dipulihkan via `install_applet_dependencies` (`esbuild --version` → `0.28.2`). Pada runner standar GitHub Actions (`ubuntu-latest`), `npm ci` akan menggunakan `package-lock.json` v3 tanpa konflik peer dependency.
- `tsc --noEmit`: **Lulus** (0 error).
- `npm run build`: **Lulus** (`dist/manifest.webmanifest` dan `dist/sw.js` berhasil dibuat).

## 4. Catatan Tambahan

- Pastikan `base` pada `vite.config.ts` (baris 10) sudah diganti dari placeholder `'/NAMA-REPO/'` menjadi `'/kalori/'` bila belum diperbarui di repo lokal Anda.

## 5. Perintah Git yang Perlu Dijalankan

```bash
git add package.json package-lock.json docs/reports/fix-ci-lockfile.md
git commit -m "Tambahkan package-lock.json dan selaraskan esbuild untuk CI"
git push
```
