# Uji awal mapping ID dan transformasi migrasi

## Rehearsal akun A0

`bash rewrite/migration/rehearse-a0-users.sh docs/data/database_sigap_v2_29_11_2026.sql` membuat dua database baru dalam container PostgreSQL 16 tanpa jaringan dan memakai tmpfs. Runner memulihkan salinan backup, menyalin hanya akun/role ke staging target, menerapkan schema identity, menjalankan pemetaan dua kali, memeriksa data/relasi dan kestabilan UUID, lalu membuang container. Keluaran hanya angka agregat; jangan menampilkan log restore atau data/hash sumber. Nama database uji adalah `sigap_test`; ini bukan perlindungan cukup jika SQL dijalankan terpisah terhadap database lain, sehingga jalankan hanya melalui runner terisolasi.

Pada snapshot yang diperiksa, 387 akun dan 9 role terpetakan, seluruhnya semula nonaktif, tanpa perubahan UUID pada replay; 9 kelompok username bertabrakan ditemukan. Pemeriksaan agregat menemukan 0 format/cost bcrypt di luar dukungan backend, 0 username lebih dari 255 byte, 0 username multibyte, dan 0 role hilang. [Simulasi aktivasi](a0-activation-rehearsal.sql) dalam transaksi sementara mengelompokkan 368 kandidat berdasarkan pemeriksaan identitas awal dan 19 akun yang ditahan, lalu rollback; tidak ada akun asli yang diaktifkan. Ini bukan persetujuan hak/aktivasi produksi, tidak membuktikan plaintext password atau permission, dan hanya berlaku untuk snapshot tersebut. Rekonsiliasi 19 akun, hak efektif, sumber terbaru dan prosedur cutover tetap diperlukan.

Ini **bukan migrator rewrite, bukan schema final dan bukan bukti siap cutover**. Runner membuat container PostgreSQL baru menggunakan image lokal `postgres:16` secara default, tanpa jaringan dan port; data ditempatkan pada tmpfs berukuran terbatas. `SIGAP_REHEARSAL_IMAGE=postgres:17-alpine` dapat dipilih secara eksplisit untuk pengujian alternatif, tetapi tidak membuktikan hasil Compose PostgreSQL 16. Hanya menerima file SQL di `docs/data/` atau fixture sintetis dalam folder ini. Ia tidak menerima URL database dan tidak menghubungkan sistem aktif. Container hasil runner dihapus otomatis; hasil hanya angka agregat dan tidak ada file backup ditulis ke repo. Bila host/container mati mendadak, periksa container berlabel `sigap.migration-rehearsal=ephemeral` dan bersihkan hanya setelah memastikan target.

Contoh urutan dari root repo, setelah Docker aktif dan image tersedia:

```bash
bash rewrite/migration/rehearse-id-map.sh rewrite/migration/fixtures/relations.sql
bash rewrite/migration/rehearse-id-map.sh docs/data/database_sigap_v2_29_11_2026.sql
```

Untuk menguji transformasi **prototipe sementara** dari 12 tabel (santri, periode/respons/video, kepengurusan, fan/pelajaran/SKS dan ujian), gunakan `SIGAP_REHEARSAL_TARGET=1` dengan fixture `rewrite/migration/fixtures/domain-target.sql` terlebih dahulu, kemudian backup. PostgreSQL 17 alternatif perlu `SIGAP_REHEARSAL_IMAGE=postgres:17-alpine`. Script kedua [rehearsal-domain-target.sql](rehearsal-domain-target.sql) dijalankan dua sesi dan akan gagal bila jumlah, nilai field yang ditransformasi atau relasi UUID berbeda. Uji negatif `SIGAP_REHEARSAL_CORRUPT_FIXTURE=1` hanya diizinkan dengan fixture domain tersebut; dipakai untuk memastikan perbedaan target tidak ditutupi oleh `ON CONFLICT`.

Tambahkan `SIGAP_REHEARSAL_HISTORY=1` untuk jadwal, riwayat santri/asrama, absensi dan izin, lalu `SIGAP_REHEARSAL_ACCESS=1` untuk akun dan relasi hak. Keduanya memerlukan `SIGAP_REHEARSAL_TARGET=1`; akses juga memerlukan history. [History](rehearsal-history-target.sql) dan [akses](rehearsal-access-target.sql) mempertahankan data sumber yang diuji dalam target percobaan, bukan menentukan aturan final. Uji negatif khusus fixture memakai `SIGAP_REHEARSAL_CORRUPT_HISTORY=1` atau `SIGAP_REHEARSAL_CORRUPT_ACCESS=1`. Hash akun bersifat sensitif; perbandingan hanya di database sementara, tidak dicetak atau dikirim ke log.

Tambahkan `SIGAP_REHEARSAL_STRUCTURE=1` setelah target, history dan access untuk menguji [struktur asrama, kelas, slot dan pengajar](rehearsal-structure-target.sql), lalu `SIGAP_REHEARSAL_REMAINDER=1` untuk [arsip 12 model lainnya](rehearsal-remaining-archive.sql). Uji negatif khusus fixture menggunakan `SIGAP_REHEARSAL_CORRUPT_STRUCTURE=1` atau `SIGAP_REHEARSAL_CORRUPT_REMAINDER=1`. Penyimpanan tmpfs dibatasi 2 GiB, hanya mengalokasikan sesuai kebutuhan; tidak boleh menganggap ukuran ini cukup untuk backup lain.

Jalankan fixture lebih dahulu. SQL sumber harus dipercaya; dump sensitif tidak boleh ditampilkan atau dibagikan. Runner gagal tertutup jika tabel sumber tanpa primary key; primary key tunggal dan komposit dibentuk menjadi JSON untuk identitas sumber, dan UUID baru diberikan per baris. Tabel eksperimental `rehearsal.id_map` mencakup semua tabel `public` termasuk tabel infrastruktur/pivot **untuk eksperimen**, bukan penetapan bahwa setiap baris menjadi entitas bisnis. `rehearsal.source_archive` menyimpan representasi JSON seluruh kolom sumber, termasuk data sensitif/hash, hanya di database sementara, lalu membandingkannya dengan baris sumber. Output hanya angka tabel, baris, perbedaan dan FK tanpa payload. Dua sesi database dan retry dalam satu transaksi memeriksa ID stabil; tabel percobaan di-commit **hanya di database sementara** dan dihapus bersama container.

Keterbatasan: kecocokan JSON adalah perbandingan representasi serialisasi, bukan bukti mempertahankan tipe, constraint atau semantik domain. Target domain ini hanya prototipe, masih memakai timestamp legacy tanpa zona dan mempertahankan interval SKS terbalik untuk rekonsiliasi, bukan schema aplikasi atau keputusan perbaikan data. Sebagian field `Student` hanya berada dalam arsip sumber, bukan tabel target contoh. Uji ini **tidak** menguji setiap mapping kolom, hak, aturan bisnis, recovery setelah crash, konsistensi snapshot/cutover, recovery setelah write, keamanan data eksternal atau kesetaraan laporan. Dua sesi hanya menggunakan state mapping dalam database sementara yang sama, bukan pemindahan state lintas lingkungan. Dataset dalam tempfs hanya mencukupi ukuran yang tersedia. Desain final butuh mapping persisten, namespace sumber, penanganan exception, restore, dry run dan rekonsiliasi per domain sebagaimana [audit data](../docs/migration-data-audit.md). Jangan menjalankan skrip SQL langsung pada database lain.

Hasil snapshot: PostgreSQL 16 lokal dan PostgreSQL 17 container terisolasi masing-masing menghasilkan 45 tabel, 163.985 baris mapping dan 163.985 representasi baris arsip, dengan 0 perbedaan serialisasi; 74 FK diperiksa, 0 parent tidak termapping dan 0 perubahan ID antar dua sesi. Fixture relasi lolos; fixture FK yatim ditolak dan tes lokal membuktikan transaksi percobaan di-rollback. Container berlabel uji tidak tersisa setelah pemeriksaan. Tidak ada data atau mapping uji yang dipertahankan.

Dry run target percobaan PostgreSQL 17 berhasil dua sesi untuk 32 model: 12 tabel domain, enam tabel riwayat, tujuh tabel akses dan tujuh tabel struktur. Dua belas model lain direkonsiliasi sebagai pointer arsip dan relasi FK, bukan domain baru. Lihat [hasil dan batas pengujian](../docs/migration-domain-rehearsal.md). Uji negatif target, absensi, permission, struktur dan relasi arsip sintetis yang diubah berhasil ditolak. Uji ini tidak menjadikan migrasi lengkap atau schema target final.

### Rehearsal subset V0

`bash rewrite/migration/rehearse-v0-students.sh docs/data/<backup.sql>` merestore backup hanya ke PostgreSQL 16 tmpfs tanpa jaringan, memetakan maksimal 100 santri dengan asrama langsung dan gender yang cocok, mengulangi pemetaan untuk memeriksa stabilitas UUID, lalu rollback. Pada backup lokal 30 November 2026: 100 kandidat, 100 terpetakan, 0 UUID berubah. Ini bukan migrasi operasional atau pembuktian seluruh data; belum memetakan kelas/riwayat, hak akses, penempatan ambigu atau data tanpa asrama. Hanya jumlah agregat ditampilkan.

### Rehearsal hak V0a

`bash rewrite/migration/rehearse-v0a-access.sh docs/data/<backup.sql>` membuat PostgreSQL 16 sementara tanpa jaringan dengan database sumber dan target terpisah, merestore salinan backup, menyalin staging melalui pipe, menjalankan [pemetaan staging](v0a-stage-access.sql) dua kali, memeriksa relasi/UUID serta menolak drift sumber sintetis. Hasil backup lokal: 69 permission, 17 asrama, 173 relasi permission role, 11 override user, 26 asrama role dan 51 asrama user; UUID tetap, 0 akun diaktifkan, 0 kelompok putra/putri ditebak, dan drift ditolak. Nama/label permission dipertahankan. Output hanya agregat.

Skrip staging hanya menerima database `sigap_test`; ini bukan migrasi atau aktivasi produksi. Kelompok setiap akun, akun bertabrakan dan prosedur penetapan admin pertama perlu direkonsiliasi sebelum cutover. Staging hak tidak membuktikan seluruh data akademik atau riwayat sudah dimigrasi.

### Impor awal persisten untuk pratinjau lokal

`bash rewrite/migration/import-v0-local.sh --test docs/data/<backup.sql>` menguji impor dan rollback pada database sementara tanpa jaringan. `--local` hanya menerima database Compose `sigap-rewrite-local`/`db-rewrite` pada `127.0.0.1:55432`, memeriksa target kosong dan menolak database yang sudah berisi data. Backup dipulihkan ke container sementara tanpa jaringan, tabel yang diperlukan dialirkan ke staging target, lalu seluruh mapping dan rekonsiliasi dilakukan dalam satu transaksi. Staging yang mengandung hash dihapus setelah sukses; backup tidak diubah. ID legacy disimpan, UUID baru dibuat, dan pengecualian penempatan dicatat di `local_migration_exceptions`.

Pada 2 Desember 2026 database lokal baru menerima 387 akun legacy nonaktif, 9 role legacy, 2.223 santri, 100 kelas dan 63 fan. Dari santri tersebut, 563 tidak memiliki asrama langsung dan satu memiliki ketidaksesuaian kelompok/asrama; 564 tetap tersimpan tetapi tidak muncul pada daftar yang memerlukan scope asrama. Sebanyak 922 mempunyai penempatan kelas yang dapat dipetakan dari riwayat STUDYING terbaru. Riwayat detail belum dipindahkan. Hash sumber tetap di database lokal yang hanya dibind ke loopback; jangan bagikan volume, log atau `.env`.

Akun `local_preview_*` dibuat terpisah untuk pengembangan dengan hak kedua kelompok. Kredensial acak berada di `rewrite/.local-preview-credentials` (file lokal diabaikan Git, izin pemilik saja). Ini bukan akun legacy atau persetujuan aktivasi akun produksi. Saat impor awal seluruh akun legacy nonaktif; status pratinjau dapat berubah melalui pengelolaan lokal. Sebanyak 19 akun bertabrakan dan cakupan kelompok memerlukan rekonsiliasi sebelum cutover.

Impor ini hanya fase awal, bukan sinkronisasi otomatis. Script sengaja menolak target yang sudah berisi data dan tidak menghapus atau menimpa database persisten; untuk fase berikutnya buat migrasi tambahan dengan pemetaan/replay dan rekonsiliasi sendiri. Jangan menjalankan ulang impor awal ke database yang sudah dipakai. Untuk menyalakan backend gunakan `bash rewrite/scripts/run-local-backend.sh`, lalu jalankan frontend melalui `pnpm --dir rewrite/frontend run dev --host 127.0.0.1`. Jangan mempublikasikan akun preview atau database ini ke jaringan lain.

### Skema V0e pada pratinjau lokal

V0e tidak mengimpor audit legacy: tidak ditemukan tabel audit aktivitas umum yang setara. Pada 3 Desember 2026, migrasi skema diuji dengan PostgreSQL 17 sementara dan diterapkan ke target Compose pratinjau yang telah diotorisasi setelah backup lokal. Tidak ada importer awal atau penggantian UUID; jumlah santri tetap 2.223. Permission `audit:view` diberikan khusus kepada satu akun preview yang telah memiliki kedua kelompok dan seluruh 17 asrama; bootstrap dicatat. Login dan akses API audit pratinjau berhasil. Akun legacy tidak diaktifkan dan riwayat domain belum termasuk migrasi ini.

### Role admin khusus pratinjau

Pada 3 Desember 2026, atas permintaan pengguna, akun `admin` yang telah aktif pada pratinjau diberi role baru `Administrator Lokal Penuh`. Role tersebut memiliki seluruh 70 permission yang ada saat itu dan 17 asrama, sementara akun mendapat kedua kelompok; 20 akun lain pada role sebelumnya tidak diubah. Backup lokal dibuat, transaksi diuji dengan rollback sebelum commit, sesi lama dicabut dan dua event operator disimpan. Permission dan asrama baru tidak diberikan otomatis. Perubahan ini tidak menetapkan hak produksi atau mengesampingkan kebutuhan hak khusus UKS.

### V0f: scope per akun

Migrasi versioned mencatat provenance assignment asrama role/user, mempertahankan yang aktif pada akun dan menyimpan hak tanpa kelompok cocok untuk review; UUID akun/asrama tidak diubah. Uji PostgreSQL 17 sintetis mencakup rollback, hak dormant dan asrama baru. Import backup di PostgreSQL 16 terisolasi lulus untuk 387 akun dan 2.223 santri dengan 0 akun diaktifkan; kelompok pengguna tidak diinfer dan semua hak sumber masuk review sampai ditetapkan. Salinan pratinjau aktual dipulihkan terisolasi dan direkonsiliasi sebelum penerapan. Database pratinjau persisten setelah migrasi: 388 akun, 2.223 santri, 34 assignment aktif, 454 review dan satu admin mode penuh; snapshot/backup lokal dibuat, migrator SQLx berhasil diulang, serta login preview dan API hak/santri/audit lulus. Ini bukan migrasi penuh atau cutover. UI review dan pemeriksaan pengguna masih tersisa.


## V0b pratinjau lokal (3 Desember 2026)

Importer aditif `import-v0b-history.sh --test|--local` memakai backup hanya sebagai sumber pada PostgreSQL sementara tanpa jaringan; ia merekonsiliasi UUID, field historis dan drift, serta tidak mengubah importer awal pada target berisi data. Uji terisolasi, penolakan drift, retry dan uji pemulihan backup pratinjau lulus. Pada target Compose lokal terverifikasi diterapkan 1.859 riwayat kelas, 2.528 riwayat asrama dan 299 catatan keluar. UUID seluruh 2.223 santri tetap; 264 baris tanpa asrama langsung maupun riwayat yang sudah diimpor sebelumnya dipertahankan tetapi ditandai agar tersembunyi. Import awal baru melewati mereka. Import bukan cutover atau sinkronisasi otomatis; lihat [rincian V0b](../docs/v0b-backend.md).


## V0c pratinjau lokal (3 Desember 2026)

`import-v0c-structure.sh --test|--local` memulihkan sumber di PostgreSQL sementara tanpa jaringan, memakai mapping UUID yang sudah ada, menyimpan snapshot sumber untuk deteksi drift, dan tidak menimpa edit target saat replay. Setelah uji terisolasi, backup serta uji restore pratinjau, migrasi berversi dan importer diterapkan dua kali ke target Compose lokal yang terverifikasi. Hasil: 156 mata pelajaran, 206 SKS, 63 relasi asrama–fan, 27 interval SKS terbalik, 0 kelas tanpa relasi fan–asrama, 0 urutan fan tidak konsisten; UUID santri/asrama/fan/kelas tetap. Timestamp legacy tanpa zona tidak dikonversi dan data bermasalah ditahan untuk rekonsiliasi. Rincian ada di [V0c backend](../docs/v0c-backend.md).

## V0d pratinjau lokal (4 Desember 2026)

`import-v0d-teachers.sh --test|--local` memulihkan sumber pada PostgreSQL sementara tanpa jaringan dan menyalin hanya field pengajar, penugasan, slot dan jadwal yang diperlukan ke staging. Uji salinan pratinjau mencakup replay, UUID, edit target, penolakan drift dan rollback gabungan. Mode lokal memverifikasi identitas target, menyimpan backup terlindungi di `rewrite/.local-backups/`, menguji restore, menerapkan migrasi berversi, lalu mengimpor pengajar dan jadwal dalam satu transaksi. Hasil snapshot: 314 pengajar, 260 penugasan, 23 slot, 1.232 jadwal dan 3 rentang terbalik. Nilai timestamp jadwal sumber dipertahankan dan ditandai `LEGACY_UTC` sesuai keputusan pengguna; 3 interval terbalik tidak diperbaiki otomatis. Pasangan pengganti tidak direkayasa. Import bukan sinkronisasi atau cutover.


## V1 arsip riwayat pratinjau (5 Desember 2026)

`import-v1-history.sh --test|--local` menyimpan absensi santri dan pengajar satu-baris-per-sumber, termasuk duplikasi lintas versi, dengan UUID baru yang stabil dan snapshot drift. Santri tanpa asrama langsung maupun riwayat tidak dimasukkan. Setelah uji fixture, rehearsal pada salinan terisolasi, backup dan uji restore, pratinjau memuat 46.494 absensi santri dan 13.890 absensi pengajar; nol catatan santri yang dikecualikan. Catatan ini adalah arsip sumber, belum menjadi sesi operasional. API riwayat santri menampilkan catatan dalam cakupan tanpa catatan bebas dan menandai kelompok ganda. Penentuan hasil ganda dan rekonsiliasi operasional tetap tertunda. Impor bukan sinkronisasi atau cutover.


Skema operasional V1 (`20261205000002`) diterapkan pada database pratinjau setelah rehearsal serta backup dan uji restore; tidak membuat sesi absensi fiktif. Keempat permission attendance diberikan ke role `Administrator Lokal Penuh` milik akun admin pratinjau yang telah diotorisasi; satu event bootstrap dicatat dengan aktor operator null. Ini tidak memberi hak pada akun atau role produksi.

Migrasi izin legacy pratinjau memuat 1.316 record setelah rehearsal, backup dan restore; tanggal sumber ditafsirkan UTC sesuai keputusan pengguna, dan alasan tidak dikembalikan pada preview absensi. Pemetaan permission baca/isi role PENGAJAR diuji pada clone, lalu diterapkan pada pratinjau dengan backup, uji restore dan audit; tidak memberikan hak koreksi/monitor otomatis.

Uji ulang perbandingan snapshot absensi pada clone terisolasi menghasilkan 46.494 status/note/flag cocok dan 0 berbeda. Ini perbandingan snapshot yang terbatas pada field tersebut, bukan event shadow atau bukti bahwa replay live siap.
