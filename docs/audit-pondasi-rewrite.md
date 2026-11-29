# Audit dan pondasi rewrite SIGAP

Tanggal audit: 29 November 2026  
Basis kode: commit `ae76477`, branch `main` saat audit dilakukan  
Status: audit statis dan rancangan awal; belum menjadi spesifikasi implementasi final.

## Ringkasan dan batas audit

SIGAP mengelola santri, asrama, pengajar, kurikulum, jadwal, absensi, izin, laporan, survei, dauroh, pengguna, dan integrasi. Kebutuhan baru mencakup pencatatan keluar dan kembali ke pondok, UKS, dan pembatasan akses putra–putri. Sistem baru direncanakan sebagai Rust API dan React/Vite dengan shadcn/ui, di repo yang sama dan dikembangkan pada branch baru.

Rekomendasi: bangun modular monolith dengan PostgreSQL dan database baru yang terisolasi untuk pengembangan/shadow, migrasi yang dapat ditelusuri, dan cutover terencana. Pertahankan fungsi dan riwayat dalam cakupan akademik serta fitur keamanan dan UKS sebelum perpindahan. Validasi desain database dan performa dengan data aktual sebelum menetapkan skema final atau menjanjikan penghematan resource.

Audit mencakup inventaris route, model dan integrasi, serta penelusuran statis alur penting dan contoh handler. Inventaris otomatis bukan audit baris demi baris terhadap seluruh handler. Dump berhasil di-restore untuk pemeriksaan agregat pada PostgreSQL sementara; tidak ada akses ke database produksi, konfigurasi jaringan, log, server produksi, pengguna, atau konsumen eksternal. Dependensi aplikasi belum terpasang; build, tes, keamanan runtime, performa dan migrasi rewrite belum dijalankan. Klaim keamanan di bawah didasarkan pada kode, bukan bukti bahwa serangan pernah terjadi atau endpoint dapat dijangkau dari internet.

Repo mencakup 54 file halaman, 68 file API route, 44 model Prisma, 73 migrasi SQL, dan 574 file `src` terlacak. Jumlah file bukan jumlah fitur atau ukuran beban aktual. Setelah audit statis awal, tersedia dump lokal `docs/data/database_sigap_v2_29_11_2026.sql`; hasil pemeriksaan dan restore sementara yang lebih baru berada pada [audit legacy detail](../rewrite/docs/legacy-audit-detail.md).

### Pemeriksaan awal backup lokal

Dump berformat SQL PostgreSQL, menyebut server sumber PostgreSQL 15.14, dan memiliki 45 bagian COPY termasuk tabel migrasi. Jumlah baris yang dihitung langsung dari dump: 2.223 santri, 314 pengajar, 17 asrama, 100 kelas, 1.232 jadwal, 46.494 absensi santri, 13.890 absensi pengajar, dan 1.316 izin. Angka ini hanya menggambarkan isi dump, bukan keadaan produksi saat ini, dan belum membuktikan bahwa semua arsip kurikulum terdahulu ikut disertakan.

Pemeriksaan lanjutan membandingkan nama tabel dan kolom scalar dari 44 model schema saat ini, termasuk `@@map`, dengan bagian COPY; tidak ditemukan perbedaan nama. Dump berhasil di-restore ke PostgreSQL 16 sementara; itu belum membuktikan kesamaan semua tipe dan perilaku aplikasi atau kelengkapan arsip lain.

Pemeriksaan awal berbasis baris dump menemukan 314 dari 314 pengajar belum memiliki `substituteTeacherId`, satu santri dengan nilai gender berbeda dari asrama saat ini, dan tujuh santri dengan lebih dari satu `DormitoryHistory` yang `endDate`-nya kosong. Tidak ditemukan duplikasi `History` akademik dengan status `STUDYING` dan `endDate` kosong menurut pemeriksaan yang sama. Temuan ini bukan vonis kesalahan: validasi lebih lanjut harus memeriksa status, riwayat, konteks dan aturan bisnis sebelum koreksi. Secara khusus, keputusan pasangan pengajar baru membutuhkan pengisian dan validasi sebelum fitur substitusi otomatis dapat diterapkan untuk setiap pengajar.

Dump dapat memuat data pribadi dan hash kata sandi. Folder `docs/data/` diabaikan Git; gunakan salinan terisolasi dengan akses terbatas dan data yang disamarkan bila dibagikan. Restore berhasil pada PostgreSQL 16 sementara; kelengkapan backup dan kesesuaian lingkungan produksi belum diverifikasi. Restore selanjutnya hanya ke database uji yang jelas dan terpisah, setelah memeriksa isi dan instruksi dump.

Peta kerja yang lebih baru berada di [backlog rewrite](../rewrite/BACKLOG.md), [skenario domain](../rewrite/docs/domain-rules.md), dan [peta referensi legacy](../rewrite/docs/traceability.md). Dokumen tersebut melengkapi audit ini; status implementasi tetap di [STATUS](../rewrite/STATUS.md).

## Keputusan pengguna yang sudah diberikan

| Topik | Keputusan |
|---|---|
| Lokasi | Rewrite dalam repo yang sama; pengguna akan memindahkan pekerjaan ke branch baru. |
| Teknologi | Arah yang dipilih: Rust, React/Vite dan shadcn/ui; bentuk komponen rinci tetap divalidasi. |
| Fokus | Sistem baru berorientasi akademik, tetap berelasi dengan asrama, fan, kelas dan struktur akademik. Pendataan profil kependudukan dan pengelolaan kamar berada di luar cakupan baru. |
| Fitur | Fitur lama dalam cakupan akademik wajib tersedia sebelum pindah; kebutuhan keamanan dan UKS tetap termasuk. Pengecualian kependudukan dan kamar memperbarui keputusan sebelumnya yang mencakup semua fitur lama. |
| Riwayat | Seluruh riwayat lama yang berkaitan dengan cakupan baru tetap dapat diakses. Perlakuan riwayat kependudukan dan kamar di luar cakupan perlu diputuskan; data lama tidak otomatis dihapus. |
| Putra–putri | Akses dipisah; pengguna tertentu dapat mengakses keduanya. |
| Perpindahan | Penghentian sementara layanan dapat diterima dengan jadwal yang disepakati. |
| UKS | Saat pengajar melakukan absensi, pilihan awal mengikuti izin selama periode UKS; tidak otomatis menyimpan absensi. |
| Keamanan | Catat waktu keluar aktual dan waktu kembali aktual. |
| Pengajar pengganti | Setiap pengajar memiliki satu pengganti yang sudah ditentukan; satu pengganti hanya untuk satu pengajar utama. Pengganti dapat mengisi absensi tanpa konfirmasi petugas; saat mengisi, pengganti tercatat hadir dan utama tidak hadir. |
| Pengujian | Sistem baru diuji melalui shadow testing dan dapat dimonitor di frontend. |

## Peta sistem saat ini

| Domain | Kemampuan dan dependensi yang harus diinventarisasi untuk paritas | Referensi utama |
|---|---|---|
| Identitas dan akses | Login web, sesi JWT, ganti kredensial, user, role, permission, override, cakupan asrama; API v1 memiliki token tersendiri. | [`auth.config.ts`](../src/lib/auth.config.ts), [`permissions.ts`](../src/lib/auth/permissions.ts), [`user.action.ts`](../src/features/admin/user/user.action.ts) |
| Santri dan wilayah | Pencarian, detail, impor, ID anggota eksternal, alamat, kelas formal dan kamar, penempatan, keluar, lulus, reaktivasi, ekspor. | [`student.service.ts`](../src/features/data/student/student.service.ts), [`student-external.service.ts`](../src/features/data/student/student-external.service.ts) |
| Asrama dan akademik | Asrama, fan/track dan level per asrama, kelas, mata pelajaran, SKS berversi, kelas formal, riwayat belajar dan perpindahan. | [`dormitory.service.ts`](../src/features/data/dormitory/dormitory.service.ts), [`class-transfer.service.ts`](../src/features/data/dormitory/class-transfer.service.ts) |
| Pengajar | Akun terkait pengajar, asrama, status aktif, wali kelas, pengganti tetap, jenjang gaji dan siklus hidup akun. | [`teacher.service.ts`](../src/features/data/teacher/teacher.service.ts), [`class-teacher-sync.service.ts`](../src/features/data/dormitory/class-teacher-sync.service.ts) |
| Jadwal dan substitusi | Slot per asrama, hari dan masa berlaku, konflik, pemindahan/takeover, pengganti satu jadwal atau massal, batch dan snapshot slot. | [`dormitory.service.ts`](../src/features/data/dormitory/dormitory.service.ts), [`substitution/service.ts`](../src/features/dormitory/substitution/service.ts) |
| Absensi dan izin | Absensi santri per jadwal dan hari, deteksi, manual, validasi, absensi pengajar, izin per rentang dan slot, serta status sakit/izin. | [`attandence.service.ts`](../src/features/attandence/attandence.service.ts), [`permit.service.ts`](../src/features/permit/permit.service.ts) |
| Ujian dan laporan | Pendaftaran dan nilai SKS, laporan target, rapor bulanan PDF/ZIP, laporan harian dan penerima Telegram/WhatsApp, dashboard wali kelas. | [`test.service.ts`](../src/features/academic/test.service.ts), [`monthly-report.service.ts`](../src/features/academic/monthly-report/monthly-report.service.ts), [`homeroom.service.ts`](../src/features/teacher/homeroom/homeroom.service.ts) |
| Kepengurusan | Jabatan, periode dan riwayat kepemimpinan santri. | [`leadership.service.ts`](../src/features/data/leadership/leadership.service.ts) |
| Survei dan dauroh | Periode, template dan respons dinamis; unggahan video ke Google Drive, kuota, urutan dan pelacakan per periode. | [`schema.prisma`](../prisma/schema.prisma), [`dauroh.service.ts`](../src/features/dauroh/dauroh.service.ts) |
| Integrasi | API santri eksternal dengan API key, API v1 dan v2, WhatsApp bot, Telegram/WhatsApp laporan, Google Drive, Cloudinary, Redis dan data wilayah. | [`src/app/api`](../src/app/api), [`send-report.ts`](../src/utils/send-report.ts), [`gdrive-video.ts`](../src/lib/upload/gdrive-video.ts) |

Inventaris ini menggambarkan sistem lama, termasuk fungsi kependudukan dan kamar yang tidak termasuk ruang lingkup rewrite. Halaman yang ada tidak membuktikan fitur dipakai; pengguna dan konsumen perlu mengonfirmasi perilaku, pekerjaan terjadwal, kontrak dan prioritas. Kemampuan lama yang berada di cakupan akademik serta fitur keamanan dan UKS harus tersedia sebelum perpindahan, kecuali jika pengguna memutuskan lain.

## Temuan prioritas untuk sistem aktif

### P0: batas autentikasi dan kredensial

1. [`proxy.ts`](../src/proxy.ts) memperlakukan `/api` sebagai `apiAuthPrefix`, sehingga route API dilewati oleh logika login proxy. Setiap endpoint harus memiliki kontrol yang sesuai pada handler atau lapisan lain. Pemeriksaan endpoint secara otomatis hanya menandai kandidat; jangan menyimpulkan seluruh API bermasalah karena sebagian memang mungkin publik.
2. [`reset-credentials`](../src/app/api/v1/auth/reset-credentials/route.ts) mengubah username dan password berdasarkan ID pada body tanpa autentikasi yang terlihat pada handler. [`wabot/reset`](../src/app/api/wabot/reset/route.ts) mengubah password berdasarkan nomor telepon tanpa autentikasi yang terlihat pada handler. Konfirmasi apakah keduanya dapat dijangkau di deployment; segera batasi, nonaktifkan atau amankan melalui kanal terverifikasi sesuai kebutuhan integrasi.
3. [`students/[id]/location`](../src/app/api/students/[id]/location/route.ts) mengubah data lokasi tanpa auth yang terlihat pada handler. [`class-teacher-sync`](../src/app/api/admin/class-teacher-sync/route.ts) menyediakan operasi penautan dan perubahan massal tanpa auth yang terlihat pada handler. Periksa deployment dan kebijakan autentikasi untuk semua operasi semacam ini.
4. [`send-all`](../src/app/api/report/pdf/daily/send-all/route.ts) dapat memicu pengiriman laporan melalui GET ketika parameter tertentu diberikan, tanpa auth yang terlihat pada handler. Audit juga pengiriman satu penerima dan pekerjaan terjadwal; ubah kontrak integrasi secara terkoordinasi.
5. [`lib/api/auth.ts`](../src/lib/api/auth.ts) menggunakan nilai fallback tetap apabila `JWT_SECRET` tidak tersedia. Pastikan secret produksi valid dan acak, hilangkan fallback pada sistem baru, lalu evaluasi rotasi token. [`auth.config.ts`](../src/lib/auth.config.ts) memeriksa password web hanya ketika `NODE_ENV === 'production'`; lingkungan lain tidak boleh diekspos dengan asumsi memiliki autentikasi yang setara.
6. [`.env.example`](../.env.example) terlacak berisi nilai yang tampak seperti kredensial. Identifikasi pemilik dan statusnya, rotasi yang masih berlaku, serta tinjau riwayat Git, artefak dan deployment. Jangan menyalin nilai tersebut ke laporan, tiket, log atau konfigurasi baru.

Penanganan P0 bukan bagian yang aman untuk ditunda hingga cutover. Perubahan aktual memerlukan verifikasi integrasi dan rencana operasional; audit ini tidak mengubah sistem aktif.

### P1: otorisasi dan data sensitif

- Jalur akses efektif [menggabungkan asrama role dan user](../src/lib/services/get-user-permissions.ts), sedangkan [`canAccessWithReason`](../src/lib/auth/permissions.ts) memeriksa `userDormitories` pada konteks tertentu dan mengembalikan override sebelum pemeriksaan cakupan. Uji tiap kombinasi role/override/asrama. Menu tersembunyi bukan kontrol akses server.
- [`v1/create-absense`](../src/app/api/v1/create-absense/route.ts) memakai `withAuth`, tetapi meneruskan body ke action yang menerima `filledByTeacherId` dari client. Verifikasi otorisasi actor terhadap pengajar, jadwal, kelas dan santri; autentikasi token saja tidak membuktikan kewenangan atas objek.
- [`dauroh/upload/init`](../src/app/api/dauroh/upload/init/route.ts) dan [`complete`](../src/app/api/dauroh/upload/complete/route.ts) tidak menunjukkan auth pada handler; periksa apakah publik memang dibutuhkan dan bagaimana identitas santri dibuktikan. Finalisasi menerima `driveFileId`, dapat menghapus berkas lama dan mengatur akses Drive; verifikasi kepemilikan upload, pembatasan file dan isolasi shadow. [`gdrive-video.ts`](../src/lib/upload/gdrive-video.ts) mendukung akses publik berdasarkan konfigurasi.
- API v2 dan sejumlah laporan mengembalikan data santri tanpa auth yang terlihat pada handler; sebagian didokumentasikan untuk integrasi. Identifikasi konsumen dan kontrol jaringan yang ada sebelum mengubahnya. Khusus data UKS, jangan masukkan keluhan ke respons, log, event shadow atau laporan yang tidak membutuhkannya.

### P1: integritas dan ketepatan domain

- [`getStudentsWithFilter`](../src/features/data/student/student.service.ts) mengambil `testRegistration` pada SKS tanpa filter `studentId` yang terlihat di relasi tersebut dan menggunakannya untuk ringkasan santri. Potensi nilai santri lain terbaca harus dibuktikan dengan data uji terisolasi.
- [`getHomeroomStudentAcademicOverview`](../src/features/teacher/homeroom/homeroom.service.ts) menghitung SKS selesai berdasarkan status registrasi `COMPLETED`, sedangkan alur lain membandingkan nilai dengan passing grade. Definisikan apakah selesai berarti ikut tes atau lulus; uji nilai gagal dan beberapa percobaan.
- [`saveTestResult`](../src/features/academic/test.service.ts) mengubah status registrasi lalu menyimpan nilai melalui operasi terpisah; kegagalan di antara langkah dapat meninggalkan status dan nilai tidak konsisten. Fungsi nomor percobaan memakai jumlah registrasi ditambah satu. Pengguna mengonfirmasi nilai 2 di data legacy disengaja, bukan kesalahan; pertahankan nilainya dan pastikan aturan untuk percobaan baru.
- Generator [absensi pengajar](../src/lib/generateDailyTeacherAbsences.ts) menggunakan `weekday % 7` dan query jadwal tanpa filter masa berlaku/aktif yang terlihat di fungsi tersebut. [Substitusi](../src/features/dormitory/substitution/service.ts) menggunakan hari 1–7 dan memeriksa masa berlaku. Periksa konvensi hari aktual, terutama Ahad, versi jadwal dan libur.
- [`moveDormitory`](../src/features/data/dormitory/dormitory.service.ts) menutup riwayat akademik aktif sebagai `GRADUATED` saat pindah asrama. Pastikan apakah ini memang berarti lulus, bukan perpindahan, dan apa yang terjadi sebelum kelas baru ditetapkan.
- [`monthly-report.service.ts`](../src/features/academic/monthly-report/monthly-report.service.ts) dapat mengisi slot kosong sebagai hadir secara implisit. Uji terhadap jadwal, hari libur, kelas pindahan dan izin; jangan perlakukan slot tanpa catatan sebagai hadir tanpa keputusan bisnis.
- Pemeriksaan overlap izin dilakukan sebelum insert di [`permit.service.ts`](../src/features/permit/permit.service.ts); operasi paralel berpotensi lolos bersama. Uji concurrency dan rumuskan constraint/transaksi sesuai aturan bisnis.

### P2: performa dan operasional

- [`getStudentsWithFilter`](../src/features/data/student/student.service.ts) melakukan pagination, tetapi juga memanggil ringkasan wilayah yang mengambil seluruh santri. Ukur dampak dan pertimbangkan agregasi terpisah.
- [`sks-report.service.ts`](../src/features/academic/sks-report/sks-report.service.ts) mengulang query dan perhitungan per asrama/fan; ukur frekuensi, jumlah query, ukuran data, serta rencana PostgreSQL.
- [`homeroom-zip`](../src/app/api/report/student-monthly/homeroom-zip/route.ts) menghasilkan PDF per santri secara berurutan dan mengumpulkannya di memori sebelum membuat ZIP. Ukur waktu dan puncak memori, lalu pertimbangkan batching, streaming atau worker terbatas.
- [`api/metrics`](../src/app/api/metrics/route.ts) saat ini mengembalikan 503. Tidak ditemukan skrip test pada `package.json` atau suite otomatis yang jelas. Workflow [CI/CD](../.github/workflows/ci_cd.yaml) menjalankan migrasi produksi sebelum build dan tidak menunjukkan tahap test/lint; kegagalan build sesudah migrasi dapat meninggalkan versi aplikasi dan skema tidak selaras.
- Temuan performa ini adalah kandidat, bukan hasil profiling. Catat p50/p95, jumlah query, waktu DB, CPU, RAM, disk, ukuran respons dan concurrency pada beban representatif sebelum menetapkan target.

## Model domain untuk rewrite

### Batas modul yang disarankan

Gunakan satu backend Rust yang disusun per domain, dengan batas API dan database yang jelas: identitas/otorisasi; identitas santri untuk akademik; struktur asrama, fan dan kelas; pengajar; jadwal dan substitusi; absensi; izin belajar; keamanan keluar-masuk; UKS; evaluasi; laporan; survei/dauroh; integrasi dan administrasi. Modul bukan berarti masing-masing harus menjadi layanan atau database terpisah. Data kependudukan dan kamar dalam inventaris legacy tidak otomatis menjadi fitur sistem baru; kebutuhan identitas minimal dan integrasi sumber data masih perlu ditetapkan.

Entitas dan nama tabel final ditentukan setelah rekonsiliasi kebutuhan dan data. Pemodelan minimum harus membedakan:

1. **Status keanggotaan santri**: aktif, lulus, pindah, nonaktif dan riwayat penempatan.
2. **Peristiwa keluar-masuk pondok**: waktu keluar aktual, rencana kembali jika ada, waktu kembali aktual, petugas dan riwayat koreksi.
3. **Kunjungan UKS**: waktu mulai/selesai, keluhan dan catatan yang dibatasi hak akses, tindak lanjut, serta periode menginap bila ada.
4. **Izin belajar**: sumber izin, periode/jam yang terdampak dan status yang ditampilkan pada absensi. Saat pengajar membuka absensi, pilihan awal mengikuti periode UKS/keluar pondok; ini tidak otomatis menyimpan absensi dan pengajar dapat mengubahnya sebelum menyimpan. Koreksi absensi yang sudah tersimpan dilakukan petugas berwenang.
5. **Absensi aktual**: catatan kehadiran per jadwal dan tanggal beserta sumber, koreksi dan petugas. Tentukan prioritas saat izin berubah setelah pengajar mengisi absensi.

Izin keluar karena sakit dapat terkait dengan kunjungan UKS dan izin belajar tanpa menyamakan ketiga peristiwa tersebut. Jangan menyimpulkan santri kembali berdasarkan perkiraan waktu atau tanggal izin berakhir.

### Pengajar pengganti yang sudah ditetapkan

Setiap pengajar utama memiliki satu pengganti yang ditetapkan, dan satu pengganti hanya untuk satu pengajar utama. Pengganti dapat melakukan absensi pada jadwal pengajar utama tanpa menunggu konfirmasi petugas; pengganti dicatat hadir dan pengajar utama tidak hadir. Simpan pasangan yang berlaku pada waktu kejadian dan riwayat pengisian aktual agar perubahan pasangan di kemudian hari tidak mengubah laporan lama.

Pada legacy, [`Teacher.substituteTeacherId`](../prisma/schema.prisma) nullable dan unik, sehingga secara skema mendukung paling banyak satu pasangan tetapi belum mewajibkan setiap pengajar memilikinya. Penugasan harian yang ditelusuri pada [`substitution/service.ts`](../src/features/dormitory/substitution/service.ts) dibuat lewat alur substitusi eksplisit dan memeriksa bentrok. Jangan menganggap migrasi pasangan sudah lengkap tanpa audit data atau menganggap otomatisasi baru sudah ada.

Perlu disepakati hak kedua pengajar pada jadwal yang sama, koreksi, serta penanganan pengganti yang tidak tersedia atau bentrok. [`generateDailyTeacherAbsences`](../src/lib/generateDailyTeacherAbsences.ts) membuat status awal `ABSENT`; jangan menganggap status awal itu membuktikan siapa yang benar-benar mengajar. Sistem harus mendeteksi dan menampilkan konflik, tanpa mengasumsikan solusi pengganti kedua yang belum disetujui.

### Pemisahan putra–putri dan akses

Setiap permintaan yang membaca/menulis data terkait santri harus memeriksa permission dan cakupan putra–putri di server; cakupan asrama/kelas dapat membatasi lebih lanjut. Pengguna khusus dapat mengakses keduanya. Uji pencarian, detail berdasarkan ID, laporan, ekspor, worker dan API eksternal agar tidak terjadi kebocoran lintas cakupan. Penyaringan UI hanya membantu navigasi.

[`Student.gender` dan `Dormitory.gender`](../prisma/schema.prisma) nullable dan memiliki default `PUTRA`; pada migrasi, audit nilai kosong, default yang belum diverifikasi dan ketidaksesuaian santri-asrama. Jangan mengubah data berdasarkan asumsi tanpa daftar pengecualian dan keputusan koreksi.

### UX awal

Rancang navigasi berdasarkan pekerjaan pengguna: absensi pengajar; santri dan perpindahan pengurus; daftar belum kembali untuk keamanan; daftar kunjungan/kunjungan menginap UKS; laporan dan administrasi. Pencarian lintas nama/NIS/ID anggota, filter yang diizinkan, status jelas, tampilan mobile dan alur koreksi mengurangi kebutuhan melewati hierarki asrama → fan → kelas untuk setiap tindakan. Validasi prototipe dengan pengguna dari tiap peran; shadcn/ui menyediakan komponen, bukan jaminan UX.

## Database dan seluruh riwayat

Pilihan awal: PostgreSQL database baru pada instance yang sama bila kapasitas memadai, dengan kredensial dan konfigurasi terpisah. Instance sama tetap berbagi CPU, RAM, I/O, disk dan koneksi; batasi beban replay serta ukur dampaknya. Pisahkan instance bila dibutuhkan. Database produksi lama tetap sumber kebenaran hingga cutover; shadow tidak boleh menulis ke sana.

Gunakan UUID internal baru dan pertahankan mapping ID lama yang stabil, termasuk CUID dan UUID legacy, beserta relasi, status, timestamps, versinya, serta sumber dan bukti transformasi untuk cakupan baru. NIS dan ID eksternal tetap dipertahankan. Pengguna mengonfirmasi backup di `docs/data/` mencakup seluruh riwayat database yang harus dipindahkan; ketersediaan file fisik eksternal tetap perlu diverifikasi. Perlakuan dan akses arsip profil kependudukan dan kamar belum diputuskan; keluarnya fitur dari cakupan tidak berarti otorisasi penghapusan data. Riwayat dapat ditampilkan dengan label sumber/ketidakpastian ketika struktur baru tidak memiliki padanan setara. Tidak boleh menyimpulkan waktu kembali aktual dari `Permit.endDate` atau mengubah izin kesehatan lama menjadi kunjungan UKS tanpa bukti.

[`docs/migrasi-database-sigap-v2.md`](migrasi-database-sigap-v2.md) menyatakan migrasi sebelumnya sengaja meninggalkan data kurikulum lama. [`db-export.ts`](../scripts/db-export.ts) mengekspor subset tabel melalui pembacaan berurutan tanpa snapshot bersama yang terlihat di kode; [`db-import.ts`](../scripts/db-import.ts) melakukan batch dengan `skipDuplicates`. Skrip ini bukan bukti migrasi penuh, konsisten atau rekonsiliasi setara.

Bangun migrator berversi dengan inventaris sumber, pemetaan field/status, snapshot konsisten, laporan pengecualian, ID mapping, pengujian berulang dan rekonsiliasi: jumlah dan ID, FK, duplikasi, rentang tanggal, status aktif, agregat absensi dan nilai, data wilayah, berkas eksternal dan sampel per santri. Verifikasi restore backup. Constraint tambahan diterapkan setelah konflik lama diklasifikasi; jangan hilangkan data secara diam-diam. Bedakan `DATE` operasional, waktu kejadian dan zona Asia/Jakarta; lakukan pemeriksaan aktual sebelum konversi.

## Shadow testing dan migrasi adalah dua mekanisme

Legacy tetap sumber kebenaran. Outbox/penangkap perubahan memberi event ke worker terbatas, yang mengirim operasi ke API Rust pada database shadow. Monitoring membaca status, backlog/lag, kesalahan, hasil per domain, versi snapshot dan perbedaan bisnis. Batasi detail sensitif dan izin dashboard. Isolasi WhatsApp, Telegram, Drive dan layanan lain dengan adapter lingkungan uji. Jangan membiarkan header shadow dari publik memilih identitas atau database.

[`shadow-testing.ts`](../src/lib/shadow-testing.ts) menyimpan outbox secara transaksional saat aktif; penerbit Redis belum diimplementasikan. Event baru mencakup sebagian absensi, absensi pengajar dan pembuatan izin. Tidak ada bukti seluruh perubahan domain tertangkap. Pada create absensi, `skipDuplicates` dan payload input dapat membuat item event berbeda dari yang tersimpan; actor kadang berupa teacher ID atau `system`, aggregate create/update berbeda dan versi default bukan urutan monoton yang dijamin. Perbaiki kontrak, actor, actual effects, urutan, idempotensi atomik, retry, pengukuran kehilangan dan rekonsiliasi sebelum mengandalkan hasilnya.

Snapshot harus dikoordinasikan dengan checkpoint perubahan yang benar; timestamp atau ID maksimum saja tidak menjamin tidak ada transaksi yang commit terlambat. Beri label perbedaan disengaja; jangan menyalin bug lama demi hasil cocok. UKS dan keamanan baru memerlukan uji skenario tersendiri karena tidak seluruh perilakunya ada di legacy.

Shadow sukses tidak membuktikan migrasi data lengkap. Dengan downtime terencana, pertimbangkan snapshot final konsisten setelah seluruh penulisan, cron dan integrasi dihentikan; impor, rekonsiliasi dan verifikasi sebelum cutover. Alternatif CDC membutuhkan cakupan lengkap, checkpoint dan operasi yang terukur. Tetapkan ownership setiap data, jangan aktifkan dua writer bebas, dan rencanakan rollback setelah sistem baru menerima tulisan; mengarahkan traffic kembali saja tidak memulihkan data baru.

## Arsitektur dan resource

Usulan awal: Axum/Tokio dan SQLx, PostgreSQL, React/Vite/TypeScript, React Router, TanStack Query, shadcn/ui dan kontrak OpenAPI. Pertahankan satu backend modular; worker atau antrean terpisah hanya ketika beban dan keandalan memerlukannya. Tipe database, ukuran pool, transaksi, pembatasan concurrency, query terukur dan indeks berdasarkan rencana aktual lebih penting daripada mengganti bahasa semata. Rust bisa mengurangi overhead aplikasi, tetapi angka penghematan belum diukur.

Selama transisi resource puncak mencakup aplikasi lama, Rust, database shadow, worker, penyimpanan snapshot dan replay bersamaan. Ukur pada hardware representatif. Buat batas CPU/RAM, koneksi, ruang disk dan penghentian otomatis replay saat berdampak pada produksi. Bangun endpoint health, readiness dan metrik, structured log tanpa data sensitif, audit keamanan, serta kontrol backup dan restore.

Struktur kerja yang diusulkan: `rewrite/backend`, `rewrite/frontend`, `rewrite/migration`, `rewrite/shadow`, `rewrite/docs`; CI dan deployment terpisah dari legacy. Tidak mengimpor langsung kode legacy sebagai dependensi. Kode lama adalah referensi perilaku, bukan spesifikasi yang selalu benar.

## Rencana verifikasi dan gerbang perpindahan

1. **Pemetaan dan baseline:** selesaikan daftar 54 halaman dan 68 route berdasarkan handler aktif, konsumen, pekerjaan terjadwal, role, hak akses, data dan laporan; ukur server/database dan alur teratas; siapkan inventaris fitur dengan pemilik bisnis.
2. **Keamanan aktif:** verifikasi dan mitigasi P0, inventaris credential dan endpoint, lalu uji kontrol tanpa menyerang produksi.
3. **Aturan bisnis dan UX:** sepakati state transition, cakupan akses, alur UKS/izin dan skenario historis; validasi rancangan bersama perwakilan pengguna. Setiap perbedaan lama/baru memiliki keputusan yang dapat ditelusuri.
4. **Vertical slice:** identitas, cakupan putra–putri, pencarian/detail santri, migrasi subset dan monitoring. Bandingkan hasil dan resource dengan dataset serta beban yang setara; evaluasi biaya Rust dan database baru.
5. **Implementasi seluruh domain:** selesaikan fitur lama dalam cakupan akademik, integrasi yang dibutuhkan, fitur keamanan dan UKS, ekspor dan laporan. Tulis uji unit untuk aturan, integrasi PostgreSQL, kontrak API, otorisasi lintas cakupan, concurrency, migrasi dan alur pengguna. Gunakan data sintetis atau disamarkan di luar produksi.
6. **Shadow dan latihan migrasi:** hitung cakupan operasi, backlog dan mismatch; uji gangguan, duplicate/retry, side effects, restore dan migrasi penuh dari semua sumber. Catat perbedaan yang disengaja dan yang belum diselesaikan.
7. **Cutover:** semua fitur dan riwayat dalam cakupan baru dapat diakses serta diuji; data direkonsiliasi; konsumen integrasi siap; uji role dan UAT disetujui; backup/restore serta rollback pasca-write telah dilatih; downtime disetujui; owner/observability aktif. Ukuran ambang performa dan error ditetapkan setelah baseline, bukan ditebak.

## Keputusan lanjutan yang perlu dirumuskan sebelum implementasi domain terkait

- **UKS dan default izin:** pilihan awal pengajar mengikuti periode UKS dan dapat diubah sebelum menyimpan; pastikan batas slot, kunjungan melewati tengah malam dan kewenangan koreksi setelah tersimpan. Bagaimana kunjungan singkat tanpa jam pelajaran dinyatakan.
- **Keluar-masuk:** apakah pencatatan keluar terjadi hanya saat santri benar-benar berangkat, siapa yang boleh mengoreksi waktu, apakah rencana kembali wajib, dan bagaimana kasus lupa mencatat/keluar tanpa kembali diproses.
- **Pengajar pengganti:** definisi tidak hadir yang memicu otomatisasi, penanganan status awal harian, konflik atau ketidakhadiran pengganti, koreksi dan pembatalan penugasan, serta pasangan yang belum terisi dalam data lama.
- **Batas akademik:** identitas santri minimum dan sumbernya, kebutuhan kelas formal atau data profil tertentu, serta arsip dan integrasi untuk riwayat kependudukan/kamar di luar fitur baru.
- **Akses:** matriks role, pengecualian akses lintas putra–putri, otorisasi per asrama, pengajar pengganti dan akses terbatas atas detail UKS.
- **Migrasi dan arsip:** pengguna mengonfirmasi backup lokal mencakup riwayat database; rincian riwayat yang harus dicari/ditampilkan, pemilik dan ketersediaan file fisik eksternal, serta penanganan data ambigu masih perlu ditetapkan.
- **Integrasi:** daftar konsumen API v1/v2, kontrak dan kredensial; jadwal cron; WhatsApp/Telegram; hak akses Drive; ketentuan perubahan kontrak dan masa transisi.
- **Operasional:** spesifikasi server dan PostgreSQL, volume data, pengguna serentak, jam sibuk, downtime maksimal, target pemulihan dan lokasi backup.
- **Akademik:** arti lulus vs tes selesai, percobaan nilai, kurikulum berversi, perpindahan/lulus dan hari operasional yang sebenarnya; putuskan perbedaan dari perilaku lama secara eksplisit.

## Sumber pembanding teknis

- [PostgreSQL: pg_dump dan snapshot konsisten](https://www.postgresql.org/docs/current/app-pgdump.html).
- [PostgreSQL: keterbatasan logical replication](https://www.postgresql.org/docs/current/logical-replication-restrictions.html).
- [PostgreSQL: EXPLAIN dan analisis rencana](https://www.postgresql.org/docs/current/using-explain.html).
- [SQLx: query dan pemeriksaan offline](https://docs.rs/sqlx/latest/sqlx/macro.query.html).
- [shadcn/ui: instalasi Vite](https://ui.shadcn.com/docs/installation/vite).
