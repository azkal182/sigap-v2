# Keputusan dan pertanyaan terbuka

Keputusan pengguna terbaru mengungguli catatan ini. Catat perubahan bersama tanggal, sumber dan akibatnya; usulan tidak boleh ditulis sebagai keputusan final.

## Disepakati

- Setiap penambahan, perubahan dan penghapusan API backend harus menyinkronkan OpenAPI YAML dan tipe TypeScript frontend yang dihasilkan, serta diuji terhadap implementasi pada perubahan yang sama (permintaan pengguna, 30 November 2026). OpenAPI menjadi sumber kontrak untuk endpoint yang sudah tersedia; rancangan yang belum diimplementasikan tetap dibedakan.
- Standar teknologi UI frontend rewrite menggunakan **React Router** (`react-router`) untuk routing halaman (`GuestRoute`/`ProtectedRoute`), **shadcn/ui Sidebar** (`SidebarProvider`, `Sidebar`, `SidebarInset`) sebagai App Shell untuk area terlindungi, serta **React Hook Form + Zod** (`react-hook-form`, `@hookform/resolvers/zod`, `zod`) yang dikontrakkan dengan tipe `api.generated.ts` untuk validasi formulir (permintaan pengguna, 30 November 2026).
- A0: pengguna operasional mempertahankan username/password legacy; akun yang bertabrakan ditahan untuk rekonsiliasi sebelum diaktifkan. Sesi web menggunakan cookie HttpOnly, perlindungan CSRF dan pencabutan sesi saat logout (konfirmasi pengguna, 30 November 2026).
- Autentikasi berlaku bagi seluruh pengguna operasional sesuai akun dan role, tidak dibatasi pengajar. Pengguna meminta agar sistem baru tidak mewajibkan pergantian password; perubahan password tetap dapat dilakukan sendiri dengan password lama. Flag `mustChangeCredentials` legacy dipertahankan sebagai data sumber, bukan perintah untuk memaksa pergantian pada sistem baru (konfirmasi terbaru, 30 November 2026; menggantikan keputusan sebelumnya tentang pergantian wajib).
- Ada aplikasi mobile atau integrasi yang menggunakan login API v1 legacy. Aplikasi integrasi akan menyesuaikan diri dengan kontrak sistem baru; tidak diwajibkan mempertahankan format token atau endpoint lama. Kemampuan autentikasi konsumen dan perpindahannya tetap perlu diinventarisasi dan diuji sebelum cutover; cookie web saat ini belum membuktikan dukungan tersebut (klarifikasi terbaru, 30 November 2026).

- Satu repo, branch rewrite; sistem Rust backend dan React/Vite + shadcn/ui. PostgreSQL baru/terisolasi adalah arah desain, penempatan fisik bergantung kapasitas.
- Rewrite menggunakan legacy sebagai acuan utama proses, aktor dan fitur; perbedaan yang telah diminta pengguna dan perbaikan yang disetujui tetap berlaku. **Tidak ada login santri**. Login berlaku bagi pengguna operasional sesuai kebutuhan/role legacy dan keputusan akses baru, bukan membuat akun santri. Identitas santri baru bersumber dari integrasi data anggota eksternal seperti di legacy.
- Fokus akademik; asrama, fan, kelas tetap ada. Pengelolaan kependudukan dan kamar tidak termasuk; identitas santri minimum belum ditentukan.
- Fitur dan riwayat lama dalam cakupan akademik serta keamanan dan UKS tersedia sebelum pindah. Data di luar cakupan tidak boleh dihapus berdasarkan asumsi.
- Akses putra dan putri terpisah; pengguna tertentu dapat mengakses keduanya. Cakupan tambahan asrama/kelas perlu dirumuskan.
- Keamanan mencatat waktu keluar dan kembali aktual; saat pengajar membuka absensi untuk periode yang terkait, pilihan awal mengikuti status izin karena santri berada di luar.
- UKS mencatat keluhan, memungkinkan inap, dan mencatat waktu masuk serta kembali ke kamar secara manual. Saat pengajar membuka absensi untuk slot yang bersinggungan dengan periode UKS, pilihan awal mengikuti status izin; kunjungan tidak otomatis menyimpan absensi atau membuat izin belajar terpisah.
- Setiap pengajar utama mempunyai satu pengganti yang ditetapkan dan satu pengganti hanya untuk satu pengajar utama. Keduanya dapat membuka jadwal yang sama, tetapi hanya pengisi pertama yang dapat mengisi absensi. Pengganti tidak menunggu konfirmasi petugas; ketika ia mengisi, pengganti hadir dan pengajar utama tidak hadir.
- Keluhan dan catatan UKS rinci hanya dapat dilihat petugas UKS dan admin yang diberi hak khusus.
- Status izin dari UKS atau keamanan menjadi pilihan awal saat pengajar melakukan absensi. Pengajar boleh mengubah pilihan sebelum menyimpan. Koreksi periode UKS/keamanan tidak otomatis mengubah absensi yang sudah tersimpan; koreksi absensi dilakukan petugas berwenang.
- Menurut aturan operasional pengguna, pengajar pengganti tidak mungkin bentrok. Validasi integritas dan perilaku jika data legacy bertentangan dengan asumsi tersebut belum ditentukan; jangan menambahkan alur penanganan manual seolah sudah disetujui.
- Pengguna mengonfirmasi nilai `attemptNumber = 2` pada data legacy memang disengaja dan bukan kesalahan. Pertahankan nilai historis; arti bisnis lengkap dan aturan untuk percobaan baru tetap perlu dipastikan tanpa menganggap nilainya salah.
- Seluruh aktivitas terkait pengguna perlu tercatat dan dapat ditelusuri dalam sistem baru. Rincian tingkat aktivitas, retensi, hak akses dan kapasitas harus dirancang serta diuji; jangan menyimpan rahasia atau isi keluhan UKS dalam log.
- ID internal entitas rewrite menggunakan UUID baru. ID legacy, termasuk CUID maupun UUID lama, disimpan sebagai acuan/mapping migrasi; relasi memakai UUID baru. NIS dan ID anggota tetap identifier bisnis/eksternal, bukan diganti menjadi UUID. Migrasi ulang harus menghasilkan mapping yang stabil.
- Periode survei dan dauroh adalah **satu periode bersama**; periode kepengurusan berdiri sendiri dan tidak bergantung pada periode survei/dauroh.
- Pengguna mengonfirmasi backup database di `docs/data/` mencakup seluruh riwayat yang perlu dipindahkan. Konfirmasi ini terkait cakupan riwayat database; keberadaan dan akses file fisik eksternal seperti video Google Drive tetap harus diverifikasi.
- Shadow testing dengan monitoring; downtime migrasi yang dijadwalkan dapat diterima. Legacy tetap sumber utama sampai cutover.

- Pengguna mengotorisasi migrasi data legacy **secara bertahap ke database pratinjau rewrite lokal yang persisten sesuai fase** agar data asli dapat dilihat saat aplikasi dijalankan (2 Desember 2026). Gunakan database uji terpisah untuk fixture dan validasi; pertahankan data/UUID dan perubahan yang sudah ada. Ini tidak mengotorisasi penulisan ke produksi, aktivasi otomatis akun legacy, inferensi cakupan, sinkronisasi otomatis, atau cutover.

## Terbuka — jangan dijadikan perilaku final tanpa keputusan

1. **Pengajar:** apa yang terjadi bila pengganti berhalangan atau data bertentangan dengan aturan tidak mungkin bentrok; koreksi setelah pengisian pertama, perubahan pasangan, onboarding pengajar tanpa pasangan. Default `ABSENT` legacy bukan bukti konfirmasi ketidakhadiran.
2. **UKS:** batas waktu bersinggungan tepat pada awal/akhir slot, rawat inap lintas hari, koreksi dan pemberian hak khusus admin.
3. **Keamanan:** pemetaan periode keluar ke slot pelajaran, rencana kembali, koreksi waktu dan penanganan keterlambatan.
4. **Identitas dan akses:** field santri minimum dan penanganan gangguan integrasi anggota, migrasi akun operasional legacy dan detail login/sesi, matriks role dan cakupan, akses pengganti dan akses ke dua kelompok. Tidak ada login santri.
5. **Migrasi:** kebijakan untuk data di luar cakupan, pengecualian kualitas, ketersediaan file fisik eksternal, integrasi konsumen dan jaminan rollback pasca-write. Backup database lokal dikonfirmasi pengguna mencakup seluruh riwayat.
6. **Operasional:** kapasitas server, pengguna bersamaan, baseline dan target, jendela downtime, retensi backup dan observability.
7. **Akademik:** kelulusan vs penyelesaian tes, percobaan, penghitungan nilai historis, hari operasional dan koreksi laporan.

Tanyakan keputusan yang memblokir pekerjaan yang sedang dilakukan; lanjutkan bagian independen. Jangan memaksa keputusan dari daftar ini untuk pekerjaan yang tidak bergantung padanya. Simpan jawaban yang diperoleh di sini dan ubah spesifikasi/backlog terkait.

### Akses santri V0 (30 November 2026)

Pengguna mengonfirmasi daftar/detail santri mensyaratkan sekaligus permission melihat santri, cakupan putra/putri, dan cakupan asrama. Pada implementasi V0 saat ini, asrama role dan user digabung; keputusan ini digantikan oleh keputusan 3 Desember 2026 di bawah. Scope kosong tidak memberi akses kecuali cakupan semua asrama yang ditetapkan secara eksplisit. Override permission per user mengalahkan permission role sesuai implementasi legacy.

### Administrasi akses V0a (2 Desember 2026)

Admin hanya boleh mengelola dan memberikan permission serta cakupan yang dimilikinya sendiri. Admin yang berwenang boleh menetapkan password baru secara langsung; seluruh sesi pengguna sasaran dicabut.

## V0e — akses dan retensi audit

Pengguna menetapkan penelusuran audit hanya untuk pengguna dengan permission audit khusus dan cakupan penuh, serta penyimpanan tanpa penghapusan otomatis sampai kebijakan retensi ditetapkan. Implementasi V0e menerjemahkan cakupan penuh sebagai kedua kelompok dan seluruh asrama yang terdaftar; `audit:view` tidak diberikan otomatis oleh migrasi. Akses metadata UKS belum diterapkan dan tetap memerlukan pembatasan khusus.

### Cakupan asrama baru bagi admin penuh (3 Desember 2026)

Pengguna menetapkan bahwa admin yang berwenang penuh harus langsung dapat mengakses asrama baru. Mekanisme penetapan dan pembatasan hak tersebut masih perlu dirancang; jangan otomatis memperluas akses setiap role bernama admin. Keputusan ini telah diimplementasikan pada backend dan pratinjau V0f; frontend telah diimplementasikan dan pengguna mengonfirmasi hasilnya sesuai. Akses detail UKS tetap memerlukan hak khusus.

### Model akses target dan migrasi (3 Desember 2026)

Pengguna menyetujui role sebagai kumpulan permission; cakupan putra/putri dan asrama ditetapkan pada akun, bukan role. Admin yang diberi kewenangan cakupan penuh dapat mengakses asrama baru otomatis. Hak asrama lama yang tidak aktif karena kelompok akun tidak cocok disimpan untuk ditinjau; hak tersebut tidak menjadi aktif saat kelompok berubah dan harus ditetapkan ulang secara eksplisit. Jangan menyimpulkan kelompok legacy dari asrama. Pengajar dan pengganti diotorisasi sesuai relasi jadwal dan pasangan berlaku; cakupan kelompok dan asrama akun juga harus sesuai dengan jadwal (keputusan 4 Desember 2026). Detail kesehatan UKS tetap memerlukan hak khusus.

**Transisi:** backend dan kontrak V0f serta migrasi pratinjau sudah diterapkan; frontend V0f telah diimplementasikan dan pengguna mengonfirmasi hasilnya sesuai. [Rencana dan penerimaan V0f](access-scope-transition.md) menjadi acuan sebelum perubahan.

### Akses santri keluar/lulus V0b (3 Desember 2026)

Pengguna menetapkan santri yang sudah keluar atau lulus dan tidak lagi mempunyai asrama aktif diakses berdasarkan asrama terakhir yang tercatat, tetap dibatasi kelompok putra/putri dan hak asrama petugas. Jika asrama terakhir tidak dapat dipastikan dari riwayat, tahan untuk rekonsiliasi; jangan menebak.

### Santri tanpa asrama V0b (3 Desember 2026)

Keputusan terbaru: santri legacy yang sama sekali tidak memiliki asrama langsung maupun riwayat asrama dilewati dalam migrasi. Santri dengan riwayat asrama tetap dipertahankan; jika asrama terakhir ambigu, petugas dengan hak santri dan cakupan semua asrama sesuai kelompok dapat merekonsiliasi dan menetapkan asrama. Data pratinjau yang sudah terlanjur masuk tidak dihapus otomatis; perlu pemeriksaan perubahan dan dependensinya.

### Otorisasi data bersama dan perpindahan batch V0c (3 Desember 2026)

Pengguna menetapkan bahwa perubahan fan, mata pelajaran, dan SKS yang digunakan beberapa asrama memerlukan akses ke seluruh asrama terkait. Untuk permintaan perpindahan banyak santri, satu kegagalan validasi membatalkan seluruh perpindahan dalam permintaan. Hak operasi dan kelompok pengguna tetap diperiksa server; perubahan dan audit harus atomik.

### Versi SKS legacy bermasalah V0c (3 Desember 2026, diperbarui 17 Desember 2026)

Keputusan awal (3 Desember 2026) menahan SKS legacy dengan `LEGACY_UNKNOWN` atau interval terbalik. Berdasarkan hasil audit kode legacy (`prisma/schema.prisma` `DateTime` + `AppReactDatepicker`/`new Date()` UTC, dibuktikan oleh `153` dari `206` baris SKS jam `17:00:00` = `00:00:00 WIB`), pada **17 Desember 2026** pengguna menyetujui:
1. Seluruh timestamp SKS legacy (`validFrom`, `validTo`, `deletedAt`) ditafsirkan sebagai UTC dan dikonversi ke **`ASIA_JAKARTA`** saat impor (`v0c-structure-import.sql`) maupun migrasi bertahap (`20261217000001_sks_legacy_utc_to_jakarta.sql`).
2. Baris SKS yang sudah diarsipkan (`deleted_at IS NOT NULL`, termasuk `27` baris historis berinterval terbalik dari bug `oneMsBefore` legacy) tidak dimasukkan ke antrean `/api/v1/sks/reconciliation` dan tidak memblokir pembuatan versi lanjutan (`POST /api/v1/sks/{id}/versions`) atas penggantinya yang aktif.
3. Antrean `/api/v1/schedules/reconciliation` hanya menampilkan jadwal berstatus `active = true` yang bermasalah (tidak menampilkan arsip jadwal nonaktif yang sudah ditutup, sambil tetap mempertahankan nilai historisnya di database).

### Akses pengajar dan penggantian jadwal V0d (4 Desember 2026)

Pengajar utama dan pengganti hanya boleh melihat jadwal terkait ketika relasi jadwal/pasangan berlaku serta cakupan kelompok dan asrama akun sesuai. Jika jadwal baru bentrok dengan jadwal kelas atau pengajar, tampilkan peringatan terlebih dahulu; setelah petugas mengonfirmasi, seluruh jadwal yang bentrok diakhiri dan jadwal baru berlaku, dengan riwayat tetap tersimpan. Perubahan harus atomik dan konflik diperiksa ulang pada saat konfirmasi. Detail penanganan bentrok data legacy yang sudah ada dan pasangan tanpa data tetap belum diputuskan.

Jika jam slot diubah, seluruh jadwal aktif yang menggunakan slot tersebut mengikuti jam baru, sedangkan riwayat jadwal lama tetap menggunakan jam sebelumnya. Perubahan tersebut tetap harus memeriksa bentrok dan mempertahankan audit serta riwayat.

Penonaktifan pengajar ditolak selama masih ada jadwal aktif atau penugasan wali kelas aktif; alihkan atau akhiri keduanya terlebih dahulu. Penonaktifan pengajar tidak otomatis menonaktifkan akun login.

### Waktu jadwal legacy V0d (4 Desember 2026)

Pengguna menetapkan seluruh nilai awal dan akhir jadwal legacy tanpa zona diperlakukan sebagai UTC. Keputusan ini khusus jadwal, tidak berlaku otomatis untuk riwayat santri atau SKS. Simpan nilai sumber dan ID legacy, tandai `LEGACY_UTC`, tampilkan dengan akhiran `Z`, dan jangan memperbaiki interval terbalik secara otomatis. Status aktif tidak membuktikan jadwal berlaku pada suatu waktu.

### Absensi V1 (5 Desember 2026)

Pengguna menetapkan bahwa koreksi absensi tersimpan hanya boleh dilakukan petugas dengan permission khusus dan cakupan yang sesuai. Saat membuka absensi, santri yang tidak memiliki izin belum mempunyai pilihan status; pengajar harus memilih status setiap santri sebelum menyimpan. Pilihan awal izin UKS/keamanan tetap dapat diubah sebelum penyimpanan. Untuk sembilan kelompok absensi legacy ganda lintas versi jadwal, seluruh catatan ditampilkan sebagai riwayat dan ditandai untuk rekonsiliasi; tidak ada pemenang yang dipilih atau catatan yang dihapus otomatis.

### Tanggal pengisian absensi V1 (5 Desember 2026)

Absensi baru hanya dapat diisi untuk hari ini menurut waktu Asia/Jakarta. Riwayat lama tetap dapat dilihat; koreksi absensi yang sudah tersimpan mengikuti permission koreksi khusus dan cakupan pengguna.

### Waktu izin legacy V1 (5 Desember 2026)

Tanggal mulai dan akhir izin legacy tanpa zona ditafsirkan UTC untuk menentukan pilihan awal absensi. Pertahankan nilai sumber dan jangan menafsirkan akhir izin sebagai bukti kepulangan fisik atau kunjungan UKS. Alasan izin tidak ditampilkan kepada pengajar.

### Kehadiran pengajar, pengganti, dan akses darurat V2 (8 Desember 2026)

1. **Koreksi kehadiran pengajar:** petugas berwenang (dengan permission `attendance:correct` dan cakupan asrama/kelompok jadwal) boleh mengoreksi status kehadiran pengajar — baik sesi operasional baru maupun arsip legacy — dengan alasan wajib, optimistic locking (`expectedRevision`), dan audit atomik.
2. **Akses darurat bila utama & pengganti berhalangan:** akun lain yang berwenang (pemegang `attendance:correct` dalam cakupan asrama/kelompok jadwal, bersama `attendance:view` untuk preview dan `attendance:create` untuk submit) boleh membuka preview dan mengisi absensi kelas meskipun bukan pengajar utama maupun pengganti 1:1. Kasus ini dicatat eksplisit sebagai `AUTHORIZED_OVERRIDE`, pengajar utama tetap tercatat `ABSENT`, dan kunci pengisi pertama tetap mencegah pengiriman ganda.
3. **Hak baca kehadiran pengajar:** pengajar dapat melihat riwayat kehadirannya sendiri dalam cakupannya; petugas akademik dan admin berwenang dapat melihat seluruh kehadiran pengajar dalam cakupan asrama dan kelompoknya.
4. **Arsip kehadiran pengajar legacy:** ditampilkan bersama catatan baru dengan penanda sumber `LEGACY` dan keterangan bahwa default `ABSENT` legacy bukan bukti konfirmasi ketidakhadiran; dapat dikoreksi petugas berwenang sambil mempertahankan `sourceStatus` asli dan audit.

### Keamanan keluar–kembali V3 (8 Desember 2026)

1. **Pemetaan ke slot absensi V1:** santri yang tercatat sedang di luar (belum kembali saat slot berlangsung) atau periode keluar–kembali aktualnya bersinggungan dengan jam slot pelajaran WIB hari itu otomatis mendapat pilihan awal `PERMIT` (`defaultSource = SECURITY_GATE`) pada pratinjau absensi. Bila berkonflik dengan status izin lain, `permitConflict = true` dan status dikosongkan. Pengajar tetap dapat mengubah pilihan sebelum menyimpan; koreksi waktu keamanan tidak otomatis mengubah absensi yang sudah tersimpan.
2. **Rencana kembali, perpanjangan & cakupan keluar/pulang (diperbarui 9 Desember 2026):** modul keamanan mencakup baik izin keluar sementara maupun pulang ke rumah (bukan pos gerbang semata) tanpa pemisahan kategori terpisah; tujuan dicatat pada field `destination`. `expectedReturnAt` tetap bersifat opsional; santri yang belum kembali dan melewati `expectedReturnAt` ditandai terlambat (`isOverdue = true`). Selama catatan izin masih aktif (`returned_at IS NULL`), petugas dengan `security.gate:record` dapat menetapkan atau memperpanjang `expectedReturnAt` (`POST /api/v1/security/gate-passes/{id}/extend`, wajib lebih akhir dari `departed_at` dan `expected_return_at` sebelumnya jika sudah terisi, dengan `expectedRevision`, riwayat tercatat di `security_gate_pass_corrections`, dan audit `security.gate_extend`).
3. **Kewenangan & koreksi:** memakai permission terpisah (`security.gate:view`, `security.gate:record`, `security.gate:correct`) dalam cakupan asrama/kelompok santri. Koreksi waktu keluar/kembali/rencana kembali memerlukan `security.gate:correct`, `expectedRevision`, alasan wajib, dan audit atomik.
4. **Penyatuan izin keamanan legacy ke `security_gate_passes`:** seluruh izin legacy yang dibuat akun ber-role `KEAMANAN` (179 baris pada snapshot pratinjau) dipindahkan langsung ke `security_gate_passes` dengan penanda `source = 'LEGACY'` dan `legacy_permit_id` serta dibersihkan dari `academic_legacy_permits` agar tidak terduplikasi maupun terhitung ganda pada pratinjau absensi V1: baris open-ended (`end_at IS NULL`) menjadi `OUT`; baris dengan `end_at` di masa depan menjadi `OUT` dengan `expected_return_at = end_at`; baris dengan `end_at` sudah lewat menjadi `RETURNED` (`departed_at = start_at`, `returned_at = end_at`). Tab dan endpoint arsip terpisah tidak dipertahankan.

### UKS dan izin belajar V4 (8 Desember 2026)

1. **Pilihan awal absensi V1 (`SICK`):** santri yang sedang di UKS atau periode kunjungannya bersinggungan dengan jam slot pelajaran WIB hari itu otomatis mendapat pilihan awal `SICK` (`defaultSource = HEALTH_VISIT`) pada pratinjau absensi V1. Pengajar tetap boleh mengubah pilihan sebelum menyimpan, koreksi kunjungan UKS tidak otomatis mengubah absensi tersimpan, dan isi keluhan/catatan UKS **tidak pernah** dikirim ke pengajar maupun masuk log/audit. Bila berkonflik dengan izin lain (mis. `SECURITY_GATE` / `LEGACY_PERMIT`), `permitConflict = true` dan pilihan awal dikosongkan.
2. **Batas waktu slot & rawat inap lintas hari:** menggunakan interval ketat yang sama dengan V3 (`arrived_at < slot_end AND (returned_at IS NULL OR returned_at > slot_start)`), sehingga kunjungan yang berakhir tepat pada awal slot atau dimulai tepat pada akhir slot tidak dianggap bersinggungan; rawat inap lintas hari otomatis mencakup seluruh slot selama santri masih berada di UKS.
3. **Kewenangan & koreksi UKS:** menggunakan permission terpisah `health.visit:view`, `health.visit:record`, dan `health.visit:correct` dalam cakupan asrama/kelompok santri. Detail keluhan/catatan UKS hanya dapat dilihat pemegang `health.visit:view` (petugas UKS / admin berhak khusus) dan tidak dicatat pada log maupun audit. Koreksi waktu masuk/kembali/inap memerlukan `health.visit:correct`, `expectedRevision`, alasan koreksi wajib, Origin + CSRF, dan audit atomik.
4. **Penyatuan izin legacy role `KESEHATAN`:** seluruh izin legacy yang dibuat akun ber-role `KESEHATAN` (87 baris pada snapshot pratinjau) dipindahkan langsung ke `health_visits` dengan `source = 'LEGACY'` dan `legacy_permit_id` serta dibersihkan dari `academic_legacy_permits` agar tidak terduplikasi maupun terhitung ganda pada pratinjau absensi V1 (open-ended → aktif masih di UKS; `end_at` sudah lewat → sudah kembali ke kamar).

### Ujian dan progres SKS V5 (9 Desember 2026)

1. **Penomoran percobaan (`attemptNumber`):** seluruh 150 hasil ujian legacy mempertahankan `attemptNumber` sumbernya (`2` dan `3`) sesuai keputusan sebelumnya; ujian baru pada sistem rewrite memulai penomoran percobaan dari **`1`** (`1, 2, 3, ...`) berdasarkan jumlah hasil percobaan sebelumnya untuk santri dan SKS logis (`sks_key`/ID SKS) yang sama.
2. **Aturan kelulusan & progres SKS:** satu SKS dihitung tercapai pada progres santri hanya jika **`passed = true`** (`score >= passingGradeSnapshot` pada versi SKS saat ujian, bukan sekadar `COMPLETED`). Pengulangan SKS logis yang sama tetap dihitung **1 SKS lulus** pada progres, sambil menampilkan nilai terbaik/terakhir serta jumlah percobaan.
3. **Koreksi nilai & pembatalan pendaftaran:** input nilai awal dan pembatalan pendaftaran `PENDING → CANCELLED` memakai `academic.registration-test:update`, sedangkan **koreksi nilai yang sudah tersimpan memerlukan permission khusus terpisah `academic.registration-test:correct`** (dalam cakupan asrama santri), menghitung ulang `passed` terhadap `passingGradeSnapshot` awal, memakai `expectedRevision`, alasan koreksi wajib, Origin + CSRF, dan audit atomik.
4. **Migrasi legacy V5:** seluruh **151 `TestRegistration`** dan **150 `Test`** dari snapshot legacy dimigrasikan ke tabel V5 (`academic_exam_registrations` dan `academic_exam_results`, `source = 'LEGACY'`) pada pratinjau lokal `db-rewrite` dengan mempertahankan `legacy_id`, `attemptNumber`, `score`, `passed`, dan `passingGradeSnapshot`.

### Laporan akademik V6a (9 Desember 2026)

1. **Hak akses laporan:** laporan kehadiran memakai `report-attend:view`; laporan target/progres SKS dan rapor bulanan memakai `dormitory.report:view`; laporan wali kelas dapat diakses oleh wali kelas aktif kelas tersebut (berdasarkan `academic_class_homeroom_assignments`) maupun pemegang `dormitory.report:view` dalam cakupan asramanya. Seluruh endpoint laporan (termasuk unduhan PDF/ZIP) wajib memeriksa sesi, cakupan, dan mencatat audit.
2. **Rumus laporan kehadiran:** menggabungkan catatan operasional baru (`academic_attendance_records`) dan arsip legacy (`academic_legacy_attendance_records`) pada rentang tanggal WIB yang dipilih, menghitung `PRESENT`, `SICK`, `PERMIT`, `ABSENT`, dan persentase kehadiran `PRESENT / total`.
3. **Rumus status target SKS (`AMAN` / `WASPADA` / `TELAT`):** memakai `academic_tracks.target_days` (default `180` hari bila kosong) dihitung dari tanggal mulai belajar pada kelas/fan aktif: `TELAT` jika lama belajar ≥ 100% target, `WASPADA` jika ≥ 70%, `AMAN` jika < 70%, digabung dengan jumlah SKS lulus (`passed = true` dari V5).
4. **Rapor bulanan PDF & ZIP wali kelas:** disediakan sebagai unduhan langsung (sinkron) pada V6a (`application/pdf` per santri dan `application/zip` per kelas wali kelas, terproteksi sesi + cakupan + audit), sementara pengiriman otomatis ke Telegram/WhatsApp tetap berada di V6b.

### Integrasi dan distribusi V6b (9 Desember 2026)

1. **API Client / Bearer Token terkelola (pengganti API v1/v2 legacy):** admin berwenang (`integration:manage` + cakupan penuh) dapat membuat dan mencabut API Client dengan token acak ber-hash SHA-256 (token mentah hanya ditampilkan sekali saat pembuatan), pembatasan cakupan `PUTRA`/`PUTRI`, dan scope baca eksplisit (`students:read`, `attendance:read`, `progress:read`, `permits:read`). Endpoint integrasi baru `GET /api/v1/integrations/students/by-nis/{nis}` dan `GET /api/v1/integrations/students/by-member-id/{memberId}` tidak pernah membocorkan keluhan UKS dan mencatat audit.
2. **Ekspor CSV akademik:** `GET /api/v1/exports/students.csv` dan `GET /api/v1/exports/classes.csv` terproteksi sesi, cakupan asrama, sanitasi formula CSV, dan audit.
3. **Distribusi laporan Telegram & WhatsApp:** dikelola pada `/admin/integrations` (`integration:manage` + cakupan penuh) dengan riwayat pengiriman (`integration_delivery_logs`) dan **mode simulasi (`DRY_RUN`) sebagai default aman** saat gateway eksternal belum dikonfigurasi.
4. **Data `Recipient` legacy (6 baris):** tidak dimigrasikan ke pratinjau lokal agar nomor WhatsApp nyata tidak pernah terpapar atau terkirim pesan secara tidak sengaja; pengujian lokal memakai penerima sintetis.

### Kemampuan legacy & penyesuaian cakupan V6c (9 Desember 2026)

1. **Pemecahan & pengecualian cakupan:** V6c dipecah berurutan menjadi **V6c-1 (Kepengurusan)** dan **V6c-2 (Survei & Periode)**. **Fitur Dauroh / Upload Video (`DaurohVideo`) dikecualikan dan TIDAK diimplementasikan** pada sistem rewrite atas keputusan eksplisit pengguna (9 Desember 2026).
2. **Kepengurusan (V6c-1):** berlaku aturan **maksimal 1 jabatan per santri per periode kepengurusan** dan **maksimal 1 Ketua (`CHAIRMAN`) per jenis kepengurusan per periode**, diproteksi constraint database. Seluruh data legacy (`Leadership`, `TermLeadership`, `PositionHistoryLeadership`) dimigrasikan ke `db-rewrite` dengan mempertahankan UUID/referensi sumber.
3. **Survei & Periode (V6c-2):** satu santri dibatasi **maksimal 1 respons per periode aktif** untuk pengisian baru; halaman pengisian survei tetap dapat diakses publik tanpa login santri (pencarian NIS pada periode aktif tanpa membocorkan data sensitif); statistik rata-rata rating pada field opsional dihitung dari **responden yang mengisi field tersebut**, sambil tetap mempertahankan nilai `avgScore` historis dari respons legacy.

### Tindak lanjut audit pra-cutover (9 Desember 2026)

1. **Laporan bulanan historis (Audit #1 & #2b):** Laporan wali kelas dan rapor bulanan (PDF/ZIP) memilih anggota kelas berdasarkan **riwayat kelas (`academic_student_class_history`) yang bersinggungan dengan bulan laporan** (termasuk kelas nonaktif yang memiliki riwayat pada bulan tersebut, dengan fallback tanpa riwayat khusus bulan berjalan), memeriksa cakupan asrama kelas historis secara konsisten antara PDF dan ZIP, serta membatasi **capaian SKS & hasil ujian sampai akhir bulan laporan**. Untuk **koreksi nilai ujian**, rapor bulan ujian asal **tetap menampilkan nilai hasil koreksi terbaru** (karena koreksi memperbaiki kesalahan input ujian bulan tersebut, bukan ujian baru; keputusan pengguna 9 Desember 2026).
2. **Isi rapor PDF & ZIP (Audit #4):** Rapor bulanan PDF santri maupun PDF di dalam ZIP wali kelas memuat rincian lengkap seperti legacy: identitas & ringkasan kehadiran, **tabel rincian SKS beserta KKM, nilai, dan status kelulusan sampai akhir bulan laporan**, serta **matriks/rincian kehadiran per tanggal & slot** pada bulan laporan (mendukung PDF multi-halaman).
3. **Pengecualian field `file` pada survei (Audit #5b):** Field lampiran `file` pada survei dikecualikan dari rewrite (pada 3 template legacy `enableUploads = false` dan field-nya merupakan dokumen kependudukan KK/Ijazah/Akta). Template survei baru hanya mendukung `rating_5` (dengan komentar terkait), `nps_11`, dan `text_long`.
4. **Distribusi laporan Telegram/WhatsApp tetap `DRY_RUN` (Audit #6):** Pengiriman distribusi laporan melalui gateway Telegram/WhatsApp nyata **tidak menjadi syarat cutover**; modul distribusi tetap berjalan dalam mode simulasi aman (`DRY_RUN`) hingga diputuskan pasca-cutover.
