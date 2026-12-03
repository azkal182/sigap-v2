# Pemetaan migrasi model legacy ke rewrite

Status **draft audit**, bukan skrip migrasi atau keputusan membuang data. Sumber adalah [`schema.prisma`](../../prisma/schema.prisma), migrasi serta dump yang diperiksa dan di-restore ke PostgreSQL 16 sementara. Setiap baris menunjukkan perlakuan yang diusulkan dan pemeriksaan yang diperlukan; target yang belum dirinci di [rancangan database](database-design.md) harus didesain pada slice terkait. `PRESERVE` berarti pertahankan data/ID/provenance dalam sistem atau arsip yang dapat diakses sesuai keputusan; tidak harus copy 1:1 ke tabel aktif. `TERBUKA` berarti keputusan cakupan atau representasi belum final.

**Keputusan ID:** buat UUID internal baru untuk setiap entitas yang dimigrasikan, termasuk yang memiliki UUID lama. Simpan semua ID legacy sebagai text pada `legacy_id_map`, termasuk CUID, dan gunakan mapping itu untuk seluruh FK; jangan mengganti NIS, ID anggota eksternal atau Drive ID. Mapping harus stabil lintas retry, shadow dan migrasi final dengan state/namespace yang sama; uji referensi dan konsumen eksternal yang masih menggunakan ID lama. Untuk tabel pivot, peta setiap FK dan simpan identitas/kunci komposit sumber yang diperlukan untuk rekonsiliasi.

Lihat [inventaris 321 field scalar sumber](migration-field-inventory.md); itu belum merupakan mapping target per kolom. Uji awal [pemetaan UUID](../migration/README.md) memeriksa jangkauan FK dan retry pada database temporer, bukan transformasi ke skema baru.

| Model legacy (44) | Arah target / slice | Pemeriksaan atau risiko migrasi |
|---|---|---|
| `User` | `users`; A0/V0a | Username legacy lookup tepat; 9 kelompok/19 akun bertabrakan pada trim/casefold di snapshot. `User` tidak memiliki field active; jangan infer dari `Teacher.active`. Pertahankan hash/role/flag secara aman; jangan log hash atau gabung akun. [Audit](migration-data-audit.md). |
| `Role` | `roles`; V0a | Nama, `canEdit` dan hak tetap dapat dipetakan; jangan asumsi banyak role sudah disetujui. |
| `Permission` | `permissions`; V0a | `name`, `resource`, `action`; cocokkan permission lama dan cakupan baru. |
| `RolePermission` | `role_permissions`; V0a | Rekonsiliasi setiap pasangan, termasuk permission usang. |
| `UserPermission` | `user_permission_overrides`; V0a | Pertahankan allow/deny dan uji prioritas dengan scope. |
| `UserDormitory` | cakupan akun / catatan review; V0f | Pertahankan provenance asrama langsung; cocokkan kelompok yang ditetapkan, simpan yang tidak aktif untuk review, dan jangan infer kelompok. |
| `RoleDormitory` (`role_dormitory`) | sumber relasi historis → cakupan akun / catatan review; V0f | Runtime sekarang menggabungkan role/user. Target: role tanpa asrama; pindahkan grant yang terbukti aktif ke akun, simpan dormant untuk review tanpa aktivasi otomatis; jangan infer kelompok. Jaga provenance dan ID sumber, rekonsiliasi target pratinjau dan backup. |
| `Student` | `students`; V0/V0b | ID, NIS, ID anggota, nama, gender, status dan relasi akademik; 10 ID anggota kosong; field minimum/sumber dan arsip profil terbuka. |
| `Leadership` | PRESERVE; V6c/V7 TERBUKA | Master jabatan; tidak diam-diam dihapus jika fitur tidak diterapkan. |
| `TermLeadership` | PRESERVE; V6c/V7 TERBUKA | Periode awal/akhir; scope fitur perlu keputusan. |
| `PositionHistoryLeadership` | PRESERVE; V6c/V7 TERBUKA | Student/jabatan/periode dan catatan; jaga referensi historis. |
| `FormalClass` | PRESERVE/TERBUKA; V0b/V7 | Apakah kelas formal masih diperlukan belum diputuskan; jangan gabung dengan kelas fan otomatis. |
| `Teacher` | `teachers`; V0d/V2 | ID, user, aktif, salary grade dan `substituteTeacherId`; 230 aktif tanpa pasangan pada dump. |
| `Dormitory` | `dormitories`; V0c | ID, gender, nama dan level; nama yang sama bisa ada di dua kelompok. |
| `DormitoryRoom` | Arsip/PRESERVE; V7 TERBUKA | Kamar bukan fitur rewrite; akses arsip/riwayat belum diputuskan. |
| `DormitoryHistory` | `dormitory_assignments`; V0b/V7 | Status, `start/end` dan snapshot; tujuh santri memiliki lebih dari satu riwayat berstatus `ACTIVE` dengan `endDate` null. |
| `Track` | `tracks`; V0c/V5 | ID, targetDays, `level`; tidak menyamakan level dengan pivot. |
| `Sks` | `sks` + `sks_versions` usulan; V0c/V5 | 27 interval terbalik dalam snapshot, salah satu mempunyai registrasi; pertahankan dan klasifikasikan sebelum constraint. Audit nonoverlap dan mapping tes. |
| `TestRegistration` | `exam_registrations`; V5 | Student, versi SKS, tanggal, status, subject; seluruh 139 subject null pada snapshot, jangan menebak. Nilai hasil terpisah. |
| `Test` | `exam_results`; V5 | Nilai, passed dan attemptNumber dipertahankan apa adanya; **pengguna mengonfirmasi nilai 2 disengaja**. |
| `Subject` | `subjects`; V0c | Track dan nama; pertahankan relasi jadwal dan tes. |
| `TeacherDormitory` | `teacher_dormitories`; V0d | Pasangan teacher–dormitory dan scope gender/aktif. |
| `DormitoryTrack` | `dormitory_tracks`; V0c | Composite PK, `level` spesifik asrama; validasi hubungan kelas. |
| `Class` | `academic_classes`, wali kelas; V0c/V0d | `teacher` teks vs `teacherId`; unique dan pengajar tidak cocok perlu laporan pengecualian. |
| `TeacherSubjectClass` | PRESERVE/TERBUKA; V0d/V7 | Pivot ada pada schema, nol baris di dump; jangan simpulkan tidak dipakai di sumber lain. |
| `History` | `enrollments`; V0b/V7 | Status, interval, snapshot nama/guru/fan/asrama; makna GRADUATED saat pindah perlu keputusan. |
| `ScheduleSlot` | `schedule_slots`; V0d | Slot dan jam string→time perlu validasi format dan batas hari. |
| `SubstitutionBatch` | `substitution_history`; V2/V7 | Mode/batch/actor; nol baris dump bukan bukti arsip lain kosong. |
| `ScheduleSubstitution` | `substitution_history`; V2/V7 | Unique schedule/dateKey, pengganti, snapshot slot, batch dan merge group. |
| `Schedule` | `schedule_versions`; V0d/V1/V7 | Version validity, dayOfWeek 0–6 dalam dump vs 1–7 pada sebagian kode; aturan konversi harus diverifikasi. |
| `SubstituteTeacherAttendance` | `teacher_attendance`; V2/V7 | Hubungkan teacher utama/pengganti, jadwal dan tanggal; pertahankan relasi. |
| `Absence` | `attendance_sessions` + `attendance_records`; V1/V7 | Legacy tidak punya header: algoritme grouping dan collision harus disepakati; pertahankan ID/`filledByTeacherId`, status, note dan dua tanggal. |
| `Permit` | `legacy_permits` atau arsip; V3/V4/V7 | 14 open-ended; tidak otomatis menjadi gate/UKS/return, data dari role pembuat tidak cukup membuktikan jenis historis. |
| `TeacherAbsence` | `teacher_attendance`; V2/V7 | Unik teacher/schedule/date serta dateKey; `ABSENT` default bukan konfirmasi kehadiran aktual. |
| `Province` | PRESERVE/arsip; V7 TERBUKA | Di luar pengelolaan kependudukan baru; audit pemakaian integrasi/laporan. |
| `Regency` | PRESERVE/arsip; V7 TERBUKA | Relasi province dan santri; jangan hapus sumber. |
| `District` | PRESERVE/arsip; V7 TERBUKA | Relasi regency dan santri; jangan hapus sumber. |
| `Village` | PRESERVE/arsip; V7 TERBUKA | Relasi district/postal dan santri; data referensi besar. |
| `Recipient` | `recipients`; V6b/V7 | Nama/kanal/aktif dan ID tujuan sensitif; verifikasi pemilik/izin sebelum pengiriman. |
| `Period` | `activity_periods`; V6c/V7 | Satu UUID baru per periode CUID sumber; survei dan dauroh memakai periode bersama yang sama, termasuk relasi masing-masing. Pertahankan template JSON dan flag aktif. |
| `Response` | `survey_responses`; V6c/V7 | ID CUID, jawaban JSON dan ringkasan, student nullable dan period wajib; audit PII dan duplikasi sebelum constraint baru. |
| `DaurohVideo` | `dauroh_videos`; V6c/V7 | ID CUID, relasi, metadata dan Drive file ID; file fisik di Drive, inventarisasi izin/link dan ownership. |
| `ShadowEvent` (`shadow_events`) | `shadow_executions`/arsip; V1s/V7 | Nol baris dalam dump; status outbox legacy tidak membuktikan tidak ada event di sumber lain. |
| `Holiday` | `holidays`; V0c/V1 | Scope global/dorm/track/class, recurring/date; dump kosong. Aturan prioritas/validasi harus diputuskan. |

## Mapping kolom dan keputusan yang rawan

1. `Student.id` → UUID internal baru dengan mapping ID sumber; `nis`/`id_anggota` tetap ID bisnis/eksternal. Periksa duplikasi dan null sebelum constraint. Status dan riwayat tidak disimpulkan dari nilai default gender.
2. `History` → enrollment dengan `startDate`, `endDate`, `status`, 4 snapshot nama dan `score`; `DormitoryHistory` tetap catatan terpisah. Jangan overwrite `GRADUATED` historis hanya karena dianggap transfer.
3. `Schedule` → versi jadwal plus ID lama. `ScheduleSlot.startTime/endTime` → tipe `time` setelah validasi. `dayOfWeek` dipetakan lewat tabel eksplisit, bukan cast otomatis.
4. `Absence.date` + `absentDate` → instant dan tanggal operasional; grouping ke header adalah transformasi baru; deteksi dua jadwal versi pada kelas/slot/hari yang sama dan jangan merge diam-diam. `filledByTeacherId` bukan `User.id`.
5. `Permit.endDate`/`permitSTatus`/`allowedSlots` dipertahankan. Tidak ada bukti bahwa endDate adalah waktu kembali aktual atau ada kunjungan UKS. Aktor legacy dan role saat ini tidak cukup untuk mengklasifikasikan ulang secara pasti.
6. `TestRegistration.sksId` merujuk versi legacy; `Test.attemptNumber` tetap termasuk nilai 2 yang disengaja, `passed` dan `score` disimpan sebelum rekalkulasi apa pun. Lampirkan aturan KKM yang dapat dibuktikan, jangan gunakan KKM saat ini untuk memalsukan histori.
7. `DaurohVideo.driveFileId/driveUrl` adalah referensi eksternal; export metadata bukan backup file.

`_prisma_migrations` adalah tabel infrastruktur legacy ke-45 di dump, bukan model bisnis; simpan untuk provenance dan jangan jalankan migrasi legacy pada database rewrite tanpa rencana. Rekonsiliasi count, ID dan checksum agregat serta pengecualian, lalu uji transaksi dan hak akses. Dump berhasil di-restore ke PostgreSQL 16 sementara dengan 0 FK berstatus NOT VALID; itu belum membuktikan kebenaran bisnis atau seluruh arsip. Terdapat **9 kelompok santri–kelas–slot–hari dengan lebih dari satu absensi**; header/constraint baru tidak boleh diterapkan tanpa strategi mapping yang mempertahankan setiap record dan menyelesaikan ambiguitas.
