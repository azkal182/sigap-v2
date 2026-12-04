# Matriks akses dan cakupan rewrite

Status: **rancangan kerja**, bukan pemberian hak final. `D` = disepakati pengguna dan tetap memerlukan cek scope; `T` = tentatif sesuai fungsi/legacy, belum disetujui; `—` = tidak diasumsikan mempunyai akses. `T` bukan izin implementasi produksi: tentukan permission saat slice dirancang, uji dan catat keputusan. Tidak ada login santri. Admin tidak otomatis boleh melihat semua data, mengakses kedua kelompok atau detail UKS.

| Operasi | Pengajar utama / pengganti | Petugas akademik / admin operasional | Keamanan | Petugas UKS | Admin dengan hak khusus | Responden/integrasi |
|---|---|---|---|---|---|---|
| Login operasional | T | T | T | T | T | Sesuai mekanisme yang disepakati; bukan login santri |
| Daftar/detail santri akademik dalam scope | T | T | T untuk tugas | T untuk tugas | T | Kontrak khusus, belum final |
| Lihat dan isi absensi jadwal utama | D: utama atau pengganti yang ditetapkan, pengisi pertama | T jika diberi hak | — | — | T jika diberi hak | — |
| Koreksi absensi yang tersimpan | — kecuali diberi hak khusus yang disepakati | D: hanya petugas berwenang; peran spesifik terbuka | — | — | T | — |
| Default izin pada absensi | D: dapat melihat pilihan awal dan mengubah sebelum submit; tanpa rincian keluhan | T menurut kebutuhan | — | — | T | — |
| Catat santri keluar/kembali | — | T jika diberi hak | D untuk fungsi keamanan | — | T jika diberi hak | — |
| Catat kunjungan/keluhan/inap UKS | — | — kecuali admin diberi hak UKS khusus | — | D | D hanya admin dengan hak khusus | — |
| Baca keluhan/catatan rinci UKS | — | — kecuali admin diberi hak khusus | — | D | D hanya admin dengan hak khusus | — |
| Kelola user, role dan scope | — | T bila diberi hak administrasi akses | — | — | T menurut permission; admin UKS tidak otomatis admin akses | — |
| Telusuri audit aktivitas | — | T hanya permission audit | — | — | T dengan permission audit dan batas metadata UKS | — |
| Dashboard infrastruktur / shadow | — | T hanya permission monitoring | — | — | T hanya permission monitoring; tanpa detail UKS | — |
| Isi survei / upload dauroh | — kecuali mekanisme responden yang disepakati | T untuk administrasi | — | — | T untuk administrasi | T: model akses responden luar dan konsumen harus diputuskan |

## Model V0f — diterapkan dan dikonfirmasi pengguna untuk cakupan lokal

Role hanya menyimpan permission; cakupan kelompok dan asrama ditetapkan pada akun. Admin yang secara eksplisit berwenang penuh harus otomatis mencakup asrama baru, tanpa menjadikan nama role sebagai bypass. Hak asrama lama yang belum aktif karena kelompok berbeda disimpan untuk ditinjau dan baru diberikan kembali secara eksplisit. Pengajar utama/pengganti tetap memerlukan relasi jadwal dan pasangan berlaku; cakupan kelompok dan asrama akun juga harus sesuai dengan jadwal (keputusan 4 Desember 2026). Detail dan migrasi: [V0f](access-scope-transition.md).

## Aturan enforcement

1. Setiap akses domain memerlukan identitas terpercaya, permission operasi, scope putra/putri, lalu scope asrama/kelas/relasi objek yang berlaku. User hanya melihat kedua kelompok jika memang mendapat hak keduanya. Scope `null`, role bernama admin atau kepemilikan ID tidak otomatis memberi akses global.
2. Untuk query daftar, filter diterapkan di server **sebelum** hitung/pagination/agregasi; detail, ekspor, file, job dan endpoint turunan memeriksa objek juga. Jangan mengungkap keberadaan data lintas scope lewat hitungan atau pesan error. Tentukan kebijakan 403/404 konsisten.
3. **Runtime V0 sebelumnya (sebelum V0f):** permission `student:view` mengikuti legacy: override user allow/deny mengalahkan permission role. Scope asrama adalah gabungan asrama role dan user. Pengguna harus memiliki permission, scope putra/putri dan scope asrama sekaligus; tanpa salah satunya data tidak dapat diakses. Scope putra/putri diberikan eksplisit per user. Perubahan hak diperiksa ulang pada setiap request; jangan menjadikan cache frontend sumber hak. Aturan domain lain dan administrasi akses tetap perlu ditetapkan pada slice terkait.
4. Pengajar pengganti hanya mengakses jadwal yang terhubung melalui pasangan berlaku; satu pengisi pertama dikunci secara atomik. Untuk UKS, sumber default absensi menyampaikan minimum yang diperlukan tanpa keluhan. Akses dan koreksi sensitif dicatat sesuai [audit](activity-audit-design.md).
5. Worker/integrasi memakai identitas layanan dan permission sempit; jika bertindak atas nama user, simpan initiator yang terbukti dan periksa scope. Shadow terisolasi, tidak menggunakan header publik untuk memalsukan aktor. Hak monitoring dan hak membaca audit adalah permission terpisah.

## Kriteria penerimaan per slice

Tambahkan baris operasi nyata, permission server, objek dan scope, actor yang boleh, kondisi penolakan, hasil audit dan referensi tes sebelum fitur dinyatakan selesai. Uji user putra, putri, user berhak dua kelompok, user tanpa scope, akses ID langsung, pencarian/aggregate, ekspor, hak dicabut, worker dan akses detail UKS. Tidak ada role atau override yang dianggap diberikan hanya karena namanya tercantum di sini.

## Implementasi parsial V0d backend

`GET /api/v1/teachers` memerlukan `teacher:view` atau `dormitory.teacher:view`; hasil dan jumlah hanya mencakup pengajar yang ditugaskan pada asrama yang berada dalam cakupan kelompok dan asrama akun. Daftar asrama pada setiap pengajar juga disaring. Akses dan penolakan dicatat pada `academic_teacher_audit_events` dan tersedia melalui penelusuran audit untuk pengguna berwenang; endpoint belum diuji pada pratinjau.

`GET /api/v1/schedules` memerlukan `dormitory.schedule:view` untuk seluruh jadwal dalam scope atau `teacher.schedule:view` untuk jadwal utama sendiri dan pasangan pengganti yang berlaku, tetap dengan batas kelompok/asrama. `POST /api/v1/schedules` memerlukan `dormitory.schedule:create` untuk jadwal baru atau `dormitory.schedule:edit/update` untuk penggantian versi; penggantian bentrok juga memerlukan `dormitory.schedule:edit` atau `dormitory.schedule:update` serta scope semua asrama terdampak. Konfirmasi harus sesuai daftar bentrok terkini dan transaksi menyimpan jejak penutupan serta pembuatan.

`POST /api/v1/teachers` memerlukan izin membuat pengajar, kewenangan atas akun target dan semua asrama penugasan; tidak memberikan scope akun. `GET/PUT /api/v1/teachers/{id}/substitute` memeriksa permission dan scope pengajar terkait; pengganti aktif unik dan riwayat pasangan disimpan. `GET/PUT /api/v1/classes/{id}/homeroom` memerlukan `dormitory:view/edit` dan scope kelas; pengajar wali harus aktif dan ditugaskan di asrama kelas, dan satu pengajar hanya boleh menjadi wali aktif satu kelas. `GET/POST /api/v1/schedule-slots` memerlukan `dormitory.schedule:view/create` dan scope asrama.

## Implementasi V0 backend

`GET /api/v1/students` dan `GET /api/v1/students/{id}` menggunakan sesi server dan `student:view`. Tanpa sesi: 401; tanpa permission: 403; data di luar scope atau tidak ada: 404 pada detail; daftar tanpa scope kosong. Scope diterapkan sebelum hitung dan pagination. Tidak ada akses otomatis berdasarkan nama role dan migrasi skema tidak memberikan hak. Event baca/penolakan mencatat actor, action, outcome, request ID dan waktu tanpa kata pencarian atau data santri. Pengelolaan hak dan migrasi hak legacy termasuk V0a.

## Implementasi administrasi V0a backend

Operasi akun menggunakan `user:view/add/edit/delete`, dan role menggunakan `role:view/add/edit/delete`; katalog menerima permission administrasi yang relevan. Admin hanya mengelola akun dan penetapan yang hak serta cakupannya berada dalam kewenangannya; asrama harus berada dalam cakupan asrama dan kelompok actor sekaligus. Permission yang masih ada pada role atau override deny ikut diperiksa. Perubahan akses diri sendiri, perubahan role milik actor, pengubahan role legacy yang dilindungi, dan penghapusan role yang masih dipakai ditolak. Semua mutasi mengunci dan memeriksa sesi serta hak dalam transaksi; perubahan dan audit disimpan bersama. Detail endpoint dan batas migrasi ada di [panduan](v0a-backend.md).

## Implementasi audit V0e backend

Daftar dan detail audit memerlukan `audit:view`, kedua kelompok dan seluruh asrama saat request; tanpa permission atau cakupan lengkap ditolak. Tidak ada role yang otomatis mendapat hak. Hanya sumber identitas, akses santri, administrasi dan audit sendiri yang tersedia; metadata UKS belum disajikan. Lihat [V0e backend](v0e-backend.md).
