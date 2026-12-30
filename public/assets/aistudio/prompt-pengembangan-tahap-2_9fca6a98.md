# Prompt pengembangan: Pencatat Kalori tahap 2

Aplikasi ini sudah jadi dan sudah dipakai. Kembangkan tanpa merusak data yang ada.

## Aturan

- Tetap tanpa API AI, API key, backend, atau permintaan jaringan.
- Jangan hapus database. Perubahan skema hanya lewat `db.version(2)`; `version(1)` tetap ada.
- Jangan ubah kontrak JSON v1.
- Kerjakan satu langkah, jelaskan file yang diubah, lalu berhenti dan tunggu konfirmasi saya.

## Langkah 0: audit

Periksa kode saat ini dan laporkan saja, jangan diubah dulu:

- Apakah ada pemakaian Gemini atau jaringan?
- Apakah parser, hash, `saveImport`, dan backup masih dipakai sesuai rancangan?
- Apakah tanggal memakai `localDate()`, bukan `toISOString()`?
- Bug atau error TypeScript apa yang ditemukan?

## Langkah 1: makanan favorit

- Tambah tabel `favorites: 'id, name'` berisi `id`, `name`, dan `base` (`grams`, `kcal`, `p`, `c`, `f`).
- Item di Hari Ini bisa disimpan sebagai favorit.
- Dari layar tambah: cari favorit, atur gramasi, pilih waktu makan, simpan sebagai log `manual`.
- Backup naik ke `schemaVersion: 2` dan menyertakan favorit. File versi 1 harus tetap bisa di-restore. "Ganti semua" juga mengosongkan favorit.

## Langkah 2: ulangi menu

- Tombol "Salin dari kemarin" per waktu makan.
- Tampilkan preview berisi centang sebelum menyimpan.
- Salinan mendapat `id` baru, `source: 'manual'`, tanpa `importId`.
- Peringatkan jika waktu makan tujuan sudah berisi.

## Langkah 3: bagikan ke aplikasi

- Tambah `share_target` di manifest dengan method `GET` dan parameter `title`, `text`, `url`.
- Saat dibuka lewat berbagi, gabungkan `text` dan `url`, isi kotak Import, lalu bersihkan parameter dengan `history.replaceState`.
- Jangan simpan otomatis; pengguna tetap melihat preview.
- Pastikan tetap terbuka saat offline.

## Selesai jika

- Data lama tetap ada setelah pembaruan.
- Restore backup versi 1 dan 2 berhasil.
- Fitur berbagi diuji pada aplikasi yang sudah terpasang di Android, bukan di preview.
