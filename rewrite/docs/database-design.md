# Rancangan database rewrite

Status: **draft teknis untuk ditinjau**, bukan skema yang sudah disetujui, migrasi atau bukti data dapat dipindahkan. Berdasarkan [audit legacy](legacy-audit-detail.md), [keputusan](decisions.md) dan dump yang dibaca secara agregat. PostgreSQL tetap dipakai; nama tabel/kolom dan aturan usulan di bawah harus diuji dengan data uji dan keputusan domain sebelum dibuat sebagai migration.

## Perbedaan legacy dan optimasi yang direncanakan

Ini **bukan salinan skema 1:1**. Model akademik baru dirancang ulang, sementara data lama dipetakan dan direkonsiliasi; jenis optimasi di bawah adalah usulan desain, bukan bukti penghematan performa yang sudah diukur.

| Legacy | Rancangan baru dan manfaat yang diharapkan | Perlindungan migrasi |
|---|---|---|
| `Absence` per santri/jadwal tanpa header batch dan `filledByTeacherId` opsional | Header `attendance_sessions` + item `attendance_records`; satu klaim pengisi dan transaksi per pelaksanaan. | Setiap ID absensi lama dipetakan; 9 kelompok berpotensi bentrok tidak digabung atau dibuang otomatis. Header historis adalah hasil transformasi, tidak boleh dianggap fakta sumber. |
| `Schedule` menyimpan validitas; tanggal pelajaran juga hadir sebagai string dan `DateTime` | Pisahkan versi jadwal, tanggal operasional `date`, instant `timestamptz` dan jam slot `time`; mengurangi ambiguitas dan mendukung query rentang. | Konvensi Ahad 0/7 dan zona legacy harus dibuktikan; simpan nilai asal dan laporan pengecualian sampai rekonsiliasi. |
| `Sks` memuat identitas logis dan versi dalam satu model | Usulan `sks` + `sks_versions` memisahkan identitas dari perubahan kurikulum dan mempertahankan relasi nilai historis. | Audit `sksKey`, interval dan duplikasi dulu; setiap ID versi lama memiliki mapping eksplisit, tidak gabung asumtif. |
| Relasi `History` dan `DormitoryHistory` serta teks snapshot | Riwayat kelas dan penempatan asrama tetap terpisah, dengan FK dan snapshot; hindari laporan historis mengikuti penempatan sekarang. | Simpan ID, status, rentang dan snapshot asli; konflik aktif ditandai, bukan ditimpa. |
| Sebagian perubahan mencatat actor, event shadow parsial, tidak ada model audit umum | Audit user terpisah dari log teknis/shadow, termasuk koreksi dan akses sensitif. | Hanya data audit yang benar-benar ada dapat dibawa; actor/waktu yang tidak tersedia ditandai tidak diketahui. |
| Belum ada kunjungan UKS dan catatan keluar-kembali aktual yang dapat dibuktikan dari izin | Model kunjungan baru dengan waktu aktual dan hak UKS terpisah. | `Permit` dipertahankan sebagai riwayat dengan asalnya; jangan mengarang data UKS atau waktu kembali. |

Optimasi query dirancang dari pola penggunaan: kandidat indeks jadwal per pengajar/hari/masa berlaku, absensi per sesi/santri/tanggal, riwayat per santri/masa, dan audit per waktu/actor. Kolom urutan, indeks parsial dan jumlah indeks harus dibuktikan dengan query nyata, `EXPLAIN (ANALYZE, BUFFERS)` pada data uji representatif, ukuran indeks serta beban tulis. Index baru bukan jaminan cepat; indeks, cache, denormalisasi dan partisi hanya dipilih setelah pengukuran. Jangan menjalankan `EXPLAIN ANALYZE` mutasi terhadap data nyata.

Strategi tujuan: data aktif yang dinormalisasi secukupnya, snapshot historis yang disengaja, staging/arsip sumber dan `legacy_id_map`. Migrasi bisa dinyatakan berhasil hanya setelah dry run yang dapat diulang, rekonsiliasi tiap sumber/relasi/jumlah/aturan bisnis serta penanganan seluruh pengecualian; sejauh ini belum ada migrasi ke skema baru.

## Konvensi yang diusulkan

- Nama `snake_case`, ID internal entitas `uuid` baru, FK eksplisit `ON DELETE RESTRICT` untuk riwayat, timestamp `timestamptz` UTC, tanggal akademik `date`, waktu slot `time`. Semua ID entitas legacy, termasuk yang sudah berbentuk UUID dan CUID, disimpan utuh sebagai acuan di mapping berjenis text; jangan cast, jadikan PK baru, atau hilangkan ID sumber. Relasi tabel rewrite memakai UUID baru hasil mapping. NIS/ID anggota dan ID file Drive tetap identifier bisnis/eksternal. Tabel relasi boleh memakai composite key dari UUID FK.
- `created_at`, `updated_at`, `created_by`/`updated_by` pada entitas yang perlu jejak; jangan menghapus riwayat. `created_by` boleh null pada migrasi yang tidak memiliki aktor valid dengan provenance, bukan actor fiktif.
- Tanggal/jam operasional memakai `Asia/Jakarta`; `timestamptz` mencatat instant. Usulan interval `[start,end)` harus diuji untuk legacy `endOfDay` inklusif, open-ended dan batas slot; **jangan** mengubah arti tanggal lama tanpa mapping dan uji.
- Kolom identitas minimum dan autentikasi belum final; keluhan UKS dibatasi akses di API/DB role dan tidak masuk log. Tabel yang disebut di sini adalah rancangan logis, bukan izin membuat constraint sebelum data dibersihkan.

## Relasi utama

```mermaid
erDiagram
  student ||--o{ enrollment : memiliki
  dormitory ||--o{ dormitory_track : menawarkan
  track ||--o{ dormitory_track : tersedia
  track ||--o{ academic_class : memiliki
  dormitory ||--o{ academic_class : menyelenggarakan
  academic_class ||--o{ enrollment : riwayat
  academic_class ||--o{ schedule_version : mempunyai
  schedule_slot ||--o{ schedule_version : slot
  teacher ||--o{ schedule_version : pengajar
  schedule_version ||--o{ attendance_session : pelaksanaan
  attendance_session ||--o{ attendance_record : mengandung
  student ||--o{ attendance_record : memiliki
  student ||--o{ gate_visit : keluar
  student ||--o{ health_visit : berkunjung
  sks_version ||--o{ exam_registration : diujikan
  student ||--o{ exam_registration : mendaftar
  exam_registration ||--o| exam_result : menghasilkan
  activity_period ||--o{ survey_response : memuat
  activity_period ||--o{ dauroh_video : memuat
  leadership_term ||--o{ leadership_assignment : memuat
```

Diagram menunjukkan relasi utama; akses, history dan outbox dijelaskan di bawah. `gate_visit`/`health_visit` tidak membuat catatan absensi atau tabel izin belajar terpisah secara otomatis. Default pada formulir dihitung dari kunjungan relevan; saat submit pengajar dapat mengubahnya. Koreksi kunjungan tidak mengubah absensi tersimpan; koreksi dilakukan petugas berwenang.

## Identitas dan akses

| Tabel / kolom utama | Aturan dan pemetaan |
|---|---|
| `users(id, username, display_name, password_hash, must_change_credentials, active, created_at, updated_at)` | `User.id/name/username/password/mustChangeCredentials`; autentikasi hanya pengguna operasional. Legacy `User` tidak mempunyai status active, dan 9 kelompok/19 akun bertabrakan pada trim/casefold. Normalisasi, status akun dan migrasi bcrypt/rehash perlu kebijakan dan uji; jangan gabung akun atau log hash. |
| `roles(id,name)`, `permissions(id,resource,action)`, `user_roles(user_id,role_id)`, `role_permissions(role_id,permission_id)`, `user_permission_overrides(user_id,permission_id,allow)` | Role legacy adalah satu per user; tabel relasi banyak-role adalah usulan, **jangan mengaktifkan** kemampuan multi-role tanpa keputusan. Atau pertahankan satu FK jika itu lebih sesuai. Pertahankan ID/mapping role/permission dan ujikan override. |
| Cakupan kelompok dan asrama per akun; pilihan cakupan semua asrama eksplisit untuk admin berwenang | Target disetujui, nama/kolom belum final. Role tidak menentukan asrama. Kosong bukan semua; cakupan penuh mencakup asrama baru. Catatan hak lama dormant dan provenance disimpan terpisah untuk review. Backend pratinjau V0f telah memakai scope akun; lihat [transisi](access-scope-transition.md). |
| `teachers(id,user_id,name,active,deleted_at,salary_grade)` | `Teacher` 1:1 `User` di legacy, termasuk 314 user-linked; historis salary grade dan status dipetakan meski relevansi gaji baru perlu ditetapkan. |
| `teacher_substitute_pairs(id,primary_teacher_id,substitute_teacher_id,valid_from,valid_to)` | Satu pengganti per pengajar utama dan pengganti hanya untuk satu utama **pada waktu bersamaan**; rumus constraint waktu/identitas harus diuji, termasuk larangan self-pair dan perubahan historis. Dump belum memiliki pasangan, jadi data baru harus diisi petugas, bukan dibuat otomatis. Apakah semua akun pengajar harus dapat menjadi pengganti/utama belum diputuskan. |
| `sessions(...)`, `audit_events(...)` | Bentuk sesi (DB/cookie/token), rotasi, logout/revokasi dan migration credential belum diputuskan. Desain audit aktivitas seluruh pengguna, transaksi, akses dan batas datanya dirinci di [audit aktivitas](activity-audit-design.md). |

## Santri dan struktur akademik

| Tabel / kolom utama | Aturan dan pemetaan |
|---|---|
| `students(id, nis, external_member_id, name, group_scope, status, created_at, updated_at)` | `Student.id/nis/id_anggota/name/gender/status`. NIS unik; external ID nullable dan unik bila tersedia. Sumber identitas santri baru adalah integrasi anggota legacy. Data nama/gender dapat berubah, kebijakan sinkronisasi dan sumber otoritatif belum diputuskan. |
| `dormitories(id,name,group_scope,level,...)`, `tracks(id,name,target_days,...)`, `dormitory_tracks(dormitory_id,track_id,level)` | Peta `Dormitory`, `Track`, `DormitoryTrack`; level pivot tidak otomatis sama dengan `Track.level`. Nama asrama tidak dijamin unik lintas PUTRA/PUTRI. |
| `academic_classes(id,dormitory_id,track_id,name,active,...)`, `class_homeroom_assignments(class_id,teacher_id,valid_from,valid_to,...)` | `Class` dan `teacherId`; simpan `teacher` teks dan snapshot historis saat mapping jika tidak dapat dicocokkan. Keunikan/masa wali kelas bergantung keputusan. |
| `enrollments(id,student_id,class_id,start_date,end_date,status,class_name_snapshot,track_name_snapshot,dormitory_name_snapshot,teacher_name_snapshot,...)` | Kandidat migrasi `History`; `DormitoryHistory` perlu tabel riwayat penempatan sendiri karena ada masa tanpa kelas. Pertahankan kedua sumber/ID untuk rekonsiliasi. Usulan satu enrollment aktif harus diaudit terhadap data lama dahulu. |
| `dormitory_assignments(id,student_id,dormitory_id,start_date,end_date,status,name_snapshot,...)` | Peta `DormitoryHistory`; dump berisi tujuh santri dengan lebih dari satu riwayat `ACTIVE` yang `endDate` null. Klasifikasikan sebelum constraint. |
| `subjects(id,track_id,name,...)`, `sks(id,track_id,logical_key,...)`, `sks_versions(id,sks_id,name,passing_grade,valid_from,valid_to,deleted_at,...)` | `Subject`, `Sks` berversi. Snapshot mengandung 27 interval SKS terbalik, satu direferensikan pendaftaran. Pertahankan nilai sumber dan relasi dalam staging/arsip, klasifikasikan sebelum constraint; jangan buang riwayat. Simpan mapping versi legacy secara 1:1. |

`FormalClass`, data wilayah, kontak dan `DormitoryRoom` belum otomatis dipindahkan ke fitur baru. Putuskan field identitas/kebutuhan laporan serta akses arsip; jangan menghapus data sumber atau menganggap di luar cakupan berarti data boleh hilang.

## Jadwal, pelaksanaan dan absensi

| Tabel / kolom utama | Aturan dan pemetaan |
|---|---|
| `schedule_slots(id,dormitory_id,slot_number,start_time,end_time)` | `ScheduleSlot`; `CHECK(start_time < end_time)`, `UNIQUE(dormitory_id,slot_number)` hanya setelah cek data dan aturan. Parse string jam lama tanpa silent fallback. |
| `schedule_versions(id,class_id,subject_id,teacher_id,slot_id,day_of_week,valid_from,valid_to,active,...)` | `Schedule` = versi historis. Pilih konvensi baru hari eksplisit; dump 0–6, beberapa kode memakai 1–7. Mapping harus mempertahankan hari yang benar; validasi dengan tanggal/jadwal nyata yang aman. |
| `attendance_sessions(id,schedule_version_id,operational_date,slot_id,primary_teacher_id,actual_teacher_id,submitted_by_user_id,submitted_at,...)` | Entitas **baru yang tidak ada di legacy** sebagai header batch dan sumber klaim pertama. Kunci pelaksanaan logis mis. `class_id+slot_id+operational_date` butuh aturan versi jadwal dan kelas gabungan; jangan menganggap unik sampai data dan kebutuhan diverifikasi. Gunakan insert/lock atomik; semua item + kehadiran pengajar satu transaksi. |
| `attendance_records(id,session_id,student_id,status,note,default_source_type,default_source_id,...)` | Peta `Absence`, unik `(session_id,student_id)` jika satu record final disepakati. `default_source_*` menyimpan provenance minimal hanya bila berguna dan aman, tanpa keluhan UKS; status akhir adalah pilihan pengajar. Semua ID `Absence` dipetakan. |
| `teacher_attendance(id,schedule_version_id,operational_date,teacher_id,status,note,...)` | Peta `TeacherAbsence` dan `SubstituteTeacherAttendance` dengan klasifikasi sumber; preserve `date`/`dateKey` dan ID pada staging. Jangan menyimpulkan nilai hadir dari status default. Satu pengisi pertama; bila pengganti mengisi, pengganti PRESENT dan utama ABSENT pada pelaksanaan tersebut. |
| `substitution_history(...)` | Peta `ScheduleSubstitution`, `SubstitutionBatch`, `SubstituteTeacherAttendance` untuk arsip dan aktor/slot snapshots; model pelaksanaan baru tidak boleh kehilangan history lama. |

Pisahkan klaim pengisian pertama dari upsert item: dua request bersamaan harus menghasilkan tepat satu pemenang dan transaksi lainnya 409, tetapi semantik retry dengan idempotency key sama harus mengembalikan hasil sebelumnya. Otorisasi menentukan actor dari sesi, bukan `teacherId` dari client. Aturan koreksi pasca-submit dan implementasi teknis kunci masih memerlukan keputusan dan pengujian.

## UKS, keamanan dan izin legacy

| Tabel / kolom utama | Aturan dan pemetaan |
|---|---|
| `gate_visits(id,student_id,reason_category,reason_note,left_at,returned_at,left_by_user_id,returned_by_user_id,...)` | Fitur baru. `returned_at IS NULL` berarti belum tercatat kembali; tidak otomatis ditutup saat melewati perkiraan. Riwayat koreksi aktor/waktu wajib. Pemetaan legacy `Permit` ke keluar aktual tidak boleh dilakukan tanpa bukti. |
| `health_visits(id,student_id,arrived_at,departed_at,arrived_by_user_id,departed_by_user_id,...)` | Fitur baru; field keluhan rinci dapat ditempatkan pada `health_notes` terpisah. Catatan kembali ke kamar adalah peristiwa penutupan, bukan modul kamar. Batasi akses pada petugas UKS dan admin berhak khusus. |
| `health_notes(id,visit_id,author_user_id,complaint,created_at,...)`, `health_stays(id,visit_id,start_at,end_at,...)` | Rancangan usulan untuk riwayat keluhan/inap; beberapa catatan/inap dan siapa boleh mengubah perlu disepakati. Jangan memaparkan isi pada default absensi, shadow atau log. |
| `legacy_permits(id,legacy_student_id,start_at,end_at,allowed_slots,legacy_status,legacy_creator_id,...)` | Penyimpanan read-only/staging adalah usulan untuk menjaga `Permit` historis. Jangan menyatakan pencipta role `KEAMANAN` membuktikan santri keluar atau `endDate` membuktikan kembali. Peta ke model izin umum masih perlu klasifikasi. |

Untuk default, hitung irisan periode UKS/keluar dengan slot operasional dan kembalikan hanya status default serta sumber aman; tidak mengirim keluhan ke pengajar. Pengguna menetapkan slot UKS yang bersinggungan berlaku; batas tepat pada ujung dan pemetaan keluar pondok ke slot belum diputuskan. Catatan absensi yang disimpan tidak ditulis ulang bila periode dikoreksi.

## Ujian, laporan dan operasional

| Tabel / kolom utama | Aturan dan pemetaan |
|---|---|
| `exam_registrations(id,student_id,sks_version_id,scheduled_at,status,created_at,...)`, `exam_results(id,registration_id,score,passed,attempt_number,...)` | Peta `TestRegistration` dan `Test` 1:1; 139 registrasi pada snapshot memiliki subjectId null, jangan mewajibkannya untuk histori atau mengarang nilainya. Pertahankan `attemptNumber` lama; pengguna menegaskan nilai 2 memang disengaja. Tentukan definisi percobaan/lulus untuk data baru dan snapshot ambang historis. Transisi registrasi dan nilai harus atomik. |
| `recipients(...)`, `delivery_jobs(...)` | `Recipient` dan pengiriman laporan legacy; job/output idempotent dan akses aman hanya bila diperlukan. Status dan target integrasi perlu keputusan. |
| `activity_periods(id uuid,name,starts_at,ends_at,is_active,...)` | **Satu periode bersama** survei dan dauroh, dipetakan dari `Period` dengan UUID baru dan ID CUID sumber di `legacy_id_map`. Satu baris/aktivasi digunakan kedua domain; mekanisme waktu/aktivasi rinci diuji, jangan membuat dua entitas periode. |
| `survey_templates`, `survey_template_versions`, `survey_responses`, `survey_attachments` | Template/versi dan respons berelasi ke `activity_periods`; pertahankan template/jawaban, nilai ringkasan dan mapping ID CUID sumber. Jangan memaksakan satu respons sebelum duplikasi diklasifikasi. Lihat [analisis domain](legacy-survey-dauroh-leadership.md). |
| `dauroh_upload_sessions`, `dauroh_videos` | Metadata video dan sesi upload memakai `activity_periods` yang sama dengan survei. Pertahankan mapping CUID `DaurohVideo` dan Drive ID asli; integritas Drive–DB memerlukan workflow dan rekonsiliasi. |
| `leadership_groups`, `leadership_terms`, `leadership_assignments` | Peta `Leadership`, `TermLeadership`, `PositionHistoryLeadership` beserta student/role/notes dan tanggal sumber; `leadership_terms` terpisah dari `activity_periods`. Constraint satu pengurus/ketua per periode dan cakupan gender belum final. |
| `shadow_executions(event_id,source_version,event_type,status,attempts,occurred_at,processed_at,error_code,comparison_status,...)` | Metadata terpisah dari data bisnis di database shadow; event ID dan idempotensi atomik dengan efek. Jangan simpan payload keluhan, password atau body mentah. Outbox/snapshot/cakupan dibahas pada [data dan shadow](data-and-shadow.md). |
| `migration_runs`, `legacy_id_map(source,source_table,source_id text,target_table,target_id uuid,run_id)`, `migration_issues(...)` | Mapping permanen menyimpan ID sumber apa adanya dan UUID baru; keunikan `(source,source_table,source_id,target_table)` dan `(target_table,target_id)` untuk entitas 1:1 yang dimigrasi, dengan pengecualian transformasi multi-target didesain eksplisit. Generate sekali, simpan secara atomik dan gunakan ulang pada retry/dry run yang memakai namespace dan state mapping sama; tidak boleh menghasilkan UUID berbeda pada replay. Rekonsiliasi setiap relasi dan laporkan referensi tanpa mapping. |

Survei, dauroh, video Drive dan kepengurusan masih memerlukan penelusuran rinci; semua fitur lama tetap menjadi acuan sebelum cutover dengan pengecualian kependudukan dan kamar yang diminta. Jangan mengabaikan data atau menghapus fitur berdasarkan asumsi. Semua 44 nama model ditemukan pada dump, tetapi keberadaan tabel tidak membuktikan kesesuaian kolom/constraint atau arsip sebelumnya.

## Rencana mapping dan gerbang data

1. Restore **hanya** dump ke PostgreSQL uji terpisah setelah target terverifikasi; rekam checksum snapshot tanpa membagikan data. Validasi versi/schema/constraint dan hitungan.
2. Staging data mentah tetap terisolasi, pertahankan ID dan nilai sumber. Buat laporan agregat untuk ID invalid/duplikat, `gender`, history aktif, null tanggal, referensi yang hilang, user/role, jadwal hari, nilai dan berkas eksternal.
3. Migrasi berurutan: akses/master → santri/struktur/riwayat → jadwal/versi → absensi/izin historis → ujian/hasil → fitur/integrasi yang disetujui. Catat pengecualian dan rekonsiliasi per batch; migrasi harus dapat diulang tanpa menggandakan.
4. Verifikasi perhitungan per santri dan kelas, status/dayKey pada batas Jakarta, relasi dan agregat. Uji rollback, snapshot/checkpoint dan tidak ada dua writer sebelum cutover.
