# Cutover Runbook & Daftar Cek Kesiapan Produksi (V7)

Dokumen ini menjadi panduan operasional terjadwal untuk memindahkan SIGAP Akademik dari sistem legacy (`src/` + Prisma) ke sistem rewrite (`rewrite/` Rust + React/Vite + PostgreSQL 16). **Jangan menjalankan langkah produksi sebelum seluruh gerbang di bawah ini disetujui pengguna.**

## 1. Cakupan & Pengecualian Final

- **Masuk cakupan (siap lokal, 139 operasi OpenAPI):** Autentikasi & Sesi (`A0`), Santri & Riwayat (`V0`/`V0b`), Administrasi Akun/Role/Cakupan (`V0a`/`V0f`), Audit Aktivitas (`V0e`), Struktur Akademik (`V0c`), Pengajar & Jadwal (`V0d`), Absensi Santri & Monitoring (`V1`), Monitoring Shadow (`V1s`), Kehadiran Pengajar & Pengganti (`V2`), Keamanan Keluar–Kembali terpadu (`V3`), UKS & Izin Belajar terpadu (`V4`), Ujian & Progres SKS (`V5`), Laporan Akademik + PDF/ZIP (`V6a`), Integrasi API Client + Distribusi Laporan + CSV (`V6b`), Kepengurusan (`V6c-1`), dan Survei & Periode (`V6c-2`).
- **Dikecualikan secara eksplisit (keputusan pengguna):**
  - Pendataan kependudukan & kamar santri.
  - Login santri (tidak ada akun santri; survei publik diakses via NIS pada periode aktif).
  - Fitur Dauroh / Upload Video Google Drive (`DaurohVideo`) — dikecualikan 9 Desember 2026.

## 2. Gerbang Pra-Cutover (Wajib Lulus Sebelum Freeze)

1. **Verifikasi Otomatis Penuh:** Jalankan `bash rewrite/scripts/check-v7-readiness.sh` dan pastikan seluruh pemeriksaan Rust, frontend, OpenAPI (139 rute), dan `check-v7-rehearsal.sh` lulus tanpa error.
2. **Konfirmasi CI GitHub:** Pastikan workflow `.github/workflows/rewrite-ci.yml` pada branch target hijau penuh.
3. **Rekonsiliasi Data Terbuka:** Lihat panduan lengkap di [Audit & Rekonsiliasi Pra-Cutover](precutover-reconciliation.md) (`bash rewrite/migration/audit-precutover-reconciliation.sh --local --export-worklist`).
   - **19 akun username bentrok** dari staging A0 direkonsiliasi dan ditetapkan akun mana yang diaktifkan.
   - **Cakupan kelompok (`PUTRA`/`PUTRI`) & asrama** ditetapkan eksplisit untuk setiap akun operasional aktif — gunakan manifest rekonsiliasi + `reconcile-and-activate.sh` (ingat: impor awal tidak mengaktifkan akun legacy secara otomatis dan tidak menebak kelompok dari asrama).
   - **Izin khusus** (`attendance:correct`, `security.gate:*`, `health.visit:*`, `academic.registration-test:correct`, `audit:view`, `shadow:monitor`, `integration:manage`, `survey:manage`) ditetapkan hanya ke role/akun yang berwenang.
   - **Konsumen API integrasi:** Terbitkan API Client / Bearer Token baru di `/admin/integrations` dan pastikan aplikasi konsumen berpindah dari endpoint v1 legacy.
   - **Gateway Telegram/WhatsApp (pasca-cutover):** Sesuai keputusan pengguna 9 Desember 2026, distribusi laporan tetap berjalan dalam mode simulasi aman (`DRY_RUN`) selama cutover; implementasi gateway eksternal nyata ditunda pasca-cutover.

## 3. Prosedur Cutover Terjadwal (Jendela Downtime)

1. **Freeze Legacy:** Hentikan trafik penulisan ke aplikasi legacy (mode maintenance / read-only) agar tidak ada data baru masuk selama dump final.
2. **Dump Final & Verifikasi Integritas:**
   - Ambil dump PostgreSQL legacy final (`pg_dump`) dan simpan checksum `sha256sum`.
   - Ambil backup awal database target rewrite (`pg_dump -Fc`) sebelum migrasi final.
3. **Migrasi Final ke PostgreSQL Target Baru:**
   - Jalankan `sigap-backend migrate` untuk menerapkan seluruh migrasi skema.
   - Jalankan pipeline importer secara berurutan (V0 → V0b → V0c → V0d → V1 → V5 → V6c-1 → V6c-2) dan verifikasi hasil rekonsiliasi jumlah baris + 0 pelanggaran invariant memakai pola `check-v7-rehearsal.sh`.
4. **Aktivasi Akun & Smoke Test:**
   - Aktifkan akun admin penuh pertama, lalu aktifkan akun operasional hasil rekonsiliasi beserta kelompok & asramanya.
   - Verifikasi `GET /health/live`, `GET /health/ready`, login admin, daftar santri PUTRA/PUTRI terpisah, absensi hari ini, keamanan, UKS (tanpa kebocoran keluhan ke pengajar), ujian, laporan PDF/ZIP, kepengurusan, dan `/survey`.
5. **Pengalihan Trafik:** Arahkan reverse proxy/domain ke frontend & backend rewrite; pantau log terstruktur, error rate, dan latency.

## 4. Prosedur Rollback Pasca-Write

Jika ditemukan masalah kritis **setelah** sistem baru mulai menerima penulisan:

1. **Hentikan penulisan pada rewrite** (alihkan sementara ke mode maintenance agar tidak ada penulisan parsial tambahan).
2. **Simpan snapshot forensik** dari DB rewrite (`pg_dump -Fc > rollback-forensic.<ts>.dump`) agar data transaksi baru yang sempat masuk tetap dapat diaudit/dipulihkan kemudian.
3. **Kembalikan trafik ke legacy** (buka kembali mode penulisan legacy dari snapshot sebelum freeze) atau **pulihkan DB rewrite** dari backup pra-cutover (`pg_restore --no-owner --no-privileges`) sesuai skenario yang telah dilatihkan pada `check-v7-rehearsal.sh`.
4. **Verifikasi kesehatan layanan** (`/health/ready` / halaman login) dan dokumentasikan insiden serta rencana perbaikan sebelum menjadwalkan ulang cutover.

## 5. Daftar Cek UAT Per Peran

- [ ] **Admin Penuh (`PUTRA` + `PUTRI` + `all_dormitories`):** login, kelola user/role/cakupan, audit log (`/admin/audit-events`), monitoring shadow (`/admin/shadow`), integrasi & CSV (`/admin/integrations`), survei (`/admin/surveys`), dan laporan PDF/ZIP (`/reports`).
- [ ] **Petugas Asrama Putra-only / Putri-only:** verifikasi isolasi total lintas kelompok (santri, absensi, ujian, keamanan, UKS, kepengurusan, statistik survei) dan penolakan `404`/`403` untuk objek luar cakupan.
- [ ] **Pengajar Utama & Pengganti 1:1:** lihat jadwal hari ini, isi absensi (pilihan awal `PERMIT` dari keamanan & `SICK` dari UKS tanpa teks keluhan), verifikasi kunci pengisi pertama (`409` pada pengiriman ganda), serta lihat riwayat kehadiran pengajar sendiri.
- [ ] **Petugas Keamanan (`security.gate:*`):** catat santri keluar & kembali, verifikasi badge terlambat (`isOverdue`), koreksi dengan `expectedRevision`, dan cek dampaknya pada pratinjau absensi.
- [ ] **Petugas UKS (`health.visit:*`):** catat kunjungan/rawat inap & kepulangan, pastikan keluhan hanya terlihat petugas UKS dan tidak pernah muncul di layar pengajar atau audit.
- [ ] **Responden Publik (`/survey`):** akses tanpa login santri, cari NIS aktif, kirim survei 1 kali, dan pastikan pengiriman ulang ditolak `409`.
