# Audit & Rekonsiliasi Pra-Cutover (Migrasi Penuh Satu Kali Tanpa Shadow)

Dokumen ini merangkum temuan audit kesiapan pra-cutover (bebas PII) dan prosedur menyusun **manifest rekonsiliasi** sebelum memindahkan operasional penuh ke `rewrite/`.

> [!IMPORTANT]
> **Keamanan PII:** Hasil audit yang dipublikasikan atau dicatat di Git **hanya boleh memuat angka agregat & kategori**. Daftar kerja berisi `username`, `display_name`, atau `legacy_id` yang diekspor ke mesin lokal harus selalu berada di direktori gitignored `rewrite/.local-backups/` (izin `0700`/`0600`) dan **tidak boleh** di-commit.

---

## 1. Ringkasan Temuan Agregat Lokal (`sigap_rewrite_dev`)

Hasil pemeriksaan agregat pada database pratinjau lokal hasil impor legacy (`V0`–`V6c-2`):

| Kategori | Temuan Agregat | Dampak & Tindakan Pra-Cutover |
| --- | --- | --- |
| **Total Akun (`identity_users`)** | **390** total (**389** legacy + 1 preview lokal) | Semua akun legacy dimulai nonaktif (`enabled = false`). |
| **Akun Username Bentrok (`A0`)** | **19 akun** dalam **9 grup** (`lower(btrim(username))`) | Wajib diputuskan akun mana yang diaktifkan vs dibiarkan nonaktif / diganti username-nya. |
| **Akun `PENGAJAR`** | **317** akun legacy; **316/316** data `academic_teachers` sudah terhubung `user_id`; **224** pengajar `active` | Karena otorisasi rewrite (`V0f`) mensyaratkan `access_user_groups` + `access_user_dormitories`, akun pengajar belum melihat jadwal sebelum scope akunnya diisi. |
| **Kesiapan Data `PENGAJAR`** | **253** pengajar punya `academic_teacher_dormitories`, **0** pengajar lintas `PUTRA` & `PUTRI`, **723/723 (100%)** jadwal aktif cocok dengan asrama pengajarnya | Mayoritas pengajar aktif aman di-*onboard* otomatis secara deterministik saat `reconcile-and-activate`, kecuali yang masuk kategori pengecualian di bawah. |
| **Pengajar Aktif Tanpa Asrama** | **46** pengajar berstatus `active = true` tanpa `academic_teacher_dormitories` | Tinjau sebelum freeze: tetapkan asramanya (jika masih mengajar) atau nonaktifkan status pengajarnya di legacy. |
| **Akun Non-Pengajar** | **72** akun legacy (`ADMIN`: 21, `OPERATOR_DORM`: 16, `ACADEMIC`: 14, `TIMDIS_DORM`: 11, `OPERATOR_PUSAT`: 7, `KEPDAR`: 1, `KEAMANAN`: 1, `KESEHATAN`: 1); **68** masuk `access_scope_review` | Tetapkan secara eksplisit di manifest: `enable`, `roleName`, `groupScopes` (`PUTRA`/`PUTRI`), `allDormitories`, serta `dormitoryNames`. |
| **Anomali Jadwal Aktif** | **2** jadwal aktif berinterval terbalik / kedaluwarsa (`valid_to <= now()`) | Bersihkan lewat `/teaching/schedules/reconciliation` atau perbaiki tanggalnya di legacy sebelum freeze. |
| **Shadow (`V1s`)** | Outbox legacy hanya parsial ([audit-register.md](audit-register.md)) | Tidak dipakai untuk sinkronisasi operasional; digantikan **dry-run migrasi penuh + checklist UAT** pada jendela freeze. |

---

## 2. Alur Kerja Rekonsiliasi & Aktivasi Satu Kali

### Langkah 1 — Jalankan Audit Pra-Cutover & Ekspor Daftar Kerja Lokal (Privat)

Untuk melihat ringkasan agregat non-PII sekaligus membuat file kerja privat di `rewrite/.local-backups/`:

```bash
bash rewrite/migration/audit-precutover-reconciliation.sh --local --export-worklist
```

Perintah tersebut menghasilkan direktori `rewrite/.local-backups/precutover-worklist.<timestamp>/` (gitignored, `chmod 700/600`) berisi file CSV kerja per kategori dan `manifest-draft.json`.

Untuk membaca seluruh kategori anomali dengan tampilan HTML interaktif dan format JSON terstruktur (lengkap dengan penjelasan anomali dan keputusan yang diperlukan), jalankan:

```bash
bash rewrite/migration/export-anomaly-report.sh --local
```

Perintah tersebut menghasilkan `anomalies.json` dan `anomalies-report.html` (offline, langsung bisa dibuka di browser lewat `file://`) di `rewrite/.local-backups/anomaly-report.<timestamp>/`.

### Langkah 2 — Jalankan Rekonsiliasi Otomatis (`--preset final-putra-cutover`) atau Manifest Manual

Anda punya dua opsi:

1. **Opsi Otomatis Terstruktur (Sesuai Keputusan Final 17 Desember 2026 — Tanpa Edit JSON Manual):**
   Gunakan flag `--preset final-putra-cutover` yang mengeksekusi aturan final secara atomik & idempoten:
   - `169` pengajar aktif non-bentrok 1-kelompok diaktifkan + diisi scope dari `academic_teacher_dormitories`; `46` pengajar aktif tanpa asrama (`0` jadwal/wali/pengganti/absensi) tetap nonaktif (`enabled = false`).
   - `9` grup username bentrok: `4` grup aktif (`G2`, `G3`, `G7`, `G8`) mengaktifkan pemenang berjadwal aktif dan menyamarkan username duplikat pasif (`__dup_...` + `enabled = false`); `G1`, `G4`, `G6`, `G9` tetap nonaktif (riwayat utuh); `G5` mengaktifkan `OPERATOR_DORM` (sesuai kebijakan 1 orang = 1 akun tunggal).
   - `72` akun staf non-`PENGAJAR` diaktifkan (`ADMIN` → `all_dormitories = true` + `PUTRA`/`PUTRI` + seluruh `83` permission setara `LOCAL_PREVIEW_*`; `KEAMANAN`/`KESEHATAN` → `PUTRA` + seluruh asrama `PUTRA`; staf lain → dari `access_scope_review`).
   - Jadwal aktif tanggal terbalik/kedaluwarsa (`2`) & jadwal pada pengajar nonaktif (`1`, `G1#2`) ditutup (`active = false`).
   - `27` baris historis SKS berinterval terbalik (`valid_to < valid_from` akibat bug `oneMsBefore` legacy, seluruhnya `27/27` sudah punya versi pengganti aktif pada `(track_id, sks_key)`) diarsipkan non-destruktif (`deleted_at = now()`, `deleted_time_basis = 'ASIA_JAKARTA'`) agar 1 referensi `academic_exam_registrations` historis tetap terjaga.
   - Data santri `PUTRI` (NIS awalan `B` / `group_scope = 'PUTRI'`) dihapus bersih dari tabel santri agar diinput dari awal nanti (master asrama & kelas `PUTRI` dipertahankan), riwayat `PUTRI` yang keliru pada santri `PUTRA` (`A*`) dihapus, `3` santri `INACTIVE` di asrama aktif diluluskan (`GRADUATED` di `last_dormitory_id`), dan `last_dormitory_id` santri keluar diisi dari riwayat yang tidak ambigu. Santri tanpa `external_member_id` tetap diimpor dan ditandai peringatan + dapat diedit manual di UI `/students`.

2. **Opsi Override Manual per Akun:**
   Jika tetap ingin menyesuaikan akun tertentu secara eksplisit, gunakan contoh sintetis di [reconciliation-manifest.example.json](../migration/fixtures/reconciliation-manifest.example.json) dan teruskan `--manifest <path>`.

### Langkah 3 — Uji Rehearsal Terisolasi & Idempotensi (`--test`)

Sebelum menyentuh database persisten lokal maupun target cutover, uji pada clone terisolasi (`--network none`):

```bash
bash rewrite/migration/reconcile-and-activate.sh --test --preset final-putra-cutover
```

Skrip `--test` memverifikasi:
1. Validitas manifest/aturan & eksekusi **2 kali berturut-turut** (*idempotent replay*) tanpa error atau duplikasi baris.
2. **Invariant pasca-rekonsiliasi:**
   - **0** akun `enabled = true` tanpa `groupScopes` atau tanpa `dormitories` (kecuali `all_dormitories = true` dengan kedua kelompok).
   - **0** pasangan `access_user_dormitories` yang `group_scope`-nya tidak ada di `access_user_groups`.
   - **0** konflik username ter-normalisasi (`lower(btrim(username))`) di antara akun yang `enabled = true`.
   - **0** jadwal aktif milik pengajar aktif yang tersembunyi karena scope akunnya kurang.
   - **0** santri `PUTRI`/`B*`, **0** santri `ACTIVE` tanpa asrama, **0** santri non-aktif yang masih menempel di asrama/kelas aktif, **0** riwayat asrama lintas kelompok, **0** baris SKS aktif (`deleted_at IS NULL`) berinterval terbalik (`valid_to < valid_from`), dan **0** jadwal aktif invalid (pada mode `--preset final-putra-cutover`).

### Langkah 4 — Terapkan ke Target Terotorisasi (`--local`)

Setelah rehearsal `--test` hijau dan Anda siap menerapkan hasil rekonsiliasi ke database pratinjau lokal (`sigap_rewrite_dev`):

```bash
bash rewrite/migration/reconcile-and-activate.sh --local --preset final-putra-cutover
```

Skrip `--local` otomatis mengambil backup `pg_dump -Fc` lebih dulu ke `rewrite/.local-backups/`, menguji ulang pada clone terisolasi, baru menerapkan ke `db-rewrite` dalam satu transaksi atomik.

---

## 3. Impor Ulang Penuh dari Dump Legacy Terbaru (`import-full-cutover.sh`)

Saat menerima file dump PostgreSQL plain SQL legacy baru di `docs/data/<dump_baru>.sql`:

1. **Uji terisolasi tanpa menyentuh database lokal:**
   ```bash
   bash rewrite/migration/import-full-cutover.sh --test docs/data/<dump_baru>.sql
   ```
   Menjalankan skema terbaru + seluruh importer `V0`–`V6c-2` + penyatuan izin `KEAMANAN`/`KESEHATAN` + 19 metrik paritas + replay idempoten rekonsiliasi pada container `--network none`.

2. **Backup, reset lokal persisten, impor penuh, verifikasi V7, dan rekonsiliasi:**
   ```bash
   bash rewrite/migration/import-full-cutover.sh --local --reset-db docs/data/<dump_baru>.sql
   ```
   Skrip menolak database terisi jika `--reset-db` tidak diberikan secara eksplisit. Saat `--reset-db` diberikan, skrip menjalankan `--test` lebih dulu, mem-backup `sigap_rewrite_dev` dan `rewrite/.local-preview-credentials` lama ke `rewrite/.local-backups/`, me-reset database, menerapkan migrasi SQLx, menjalankan `V0`–`V6c-2` + `v3-v4-unify-legacy-permits.sql`, memverifikasi `check-v7-rehearsal.sh`, menerapkan `reconcile-and-activate.sh --local --preset final-putra-cutover`, lalu membuat laporan anomali & audit terbaru.

   *(Gunakan flag `--no-reconcile` jika ingin meninjau `anomalies-report.html` mentah terlebih dahulu sebelum menjalankan `reconcile-and-activate.sh`.)*

---

## 4. Impor Langsung *Direct Database* Tanpa Docker (`import-direct-cutover.sh`)

Untuk server produksi/staging yang menggunakan PostgreSQL native atau *managed PostgreSQL* tanpa Docker Compose (`psql` + `pg_dump` native dari paket `postgresql-client`):

1. **Sumber langsung dari DB legacy (pastikan DB legacy *freeze* / *read-only* selama proses):**
   ```bash
   SIGAP_SOURCE_DATABASE_URL="postgres://legacy_user:PASS@HOST:5432/legacy_db" \
   SIGAP_TARGET_DATABASE_URL="postgres://rewrite_user:PASS@HOST:5432/target_db" \
   bash rewrite/migration/import-direct-cutover.sh --confirm-target-db target_db
   ```

2. **Sumber dari file `.sql` langsung ke PostgreSQL target:**
   ```bash
   SIGAP_TARGET_DATABASE_URL="postgres://rewrite_user:PASS@HOST:5432/target_db" \
   bash rewrite/migration/import-direct-cutover.sh \
     --source-file docs/data/<dump_baru>.sql \
     --confirm-target-db target_db
   ```

**Catatan keamanan & penggunaan:**
- Simpan URL kredensial di environment variable (`SIGAP_SOURCE_DATABASE_URL`, `SIGAP_TARGET_DATABASE_URL`) agar tidak masuk riwayat terminal.
- Untuk nama database selain `sigap_test`/`sigap_rewrite_dev`, wajib menyertakan `--confirm-target-db <nama_db>` (skrip akan mengirim `PGOPTIONS="-c sigap.authorized_target_db=<nama_db>"` secara terisolasi dan menolak target terisi kecuali disertai `--reset-db`).
- Seluruh pipeline menjalankan migrasi skema (atau `--skip-migrations` bila migrasi sudah dijalankan terpisah), impor `V0`–`V6c-2`, penyatuan izin `KEAMANAN`/`KESEHATAN`, permission penuh `ADMIN` (`83/83`), verifikasi 19 metrik + paritas per baris + 6 invariant DB, dan rekonsiliasi `--preset final-putra-cutover`.
- Pada mesin pengembangan yang belum memiliki `psql`/`pg_dump` native, dapat menambahkan `--docker-pg-client` sebagai client pengganti sementara.
