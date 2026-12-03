# Data, migrasi dan shadow

## Batas sumber

Konfigurasi PostgreSQL lokal yang memisahkan rewrite, salinan legacy dan shadow ada di [local-database](local-database.md); lihat dokumen tersebut untuk bukti dan batas pengujian aktual.

Backup lokal `docs/data/` mengandung data sensitif dan tidak masuk Git; ketersediaannya pada sesi/mesin lain tidak dijamin. Jangan menampilkan baris individual atau hash. Gunakan data sintetis untuk tes rutin. Untuk pemeriksaan backup, pakai pembacaan minimal atau salinan uji terisolasi, identifikasi target nonproduksi secara positif, akses minimum dan hasil agregat. Jangan restore ke database yang ada atau menghapusnya tanpa memastikan target memang khusus uji dan tindakan sesuai izin. Tidak memakai koneksi contoh/produksi sebagai fallback. Script restore harus eksplisit tentang sumber dan target, gagal tertutup bila identitas target ambigu, dan memisahkan dry run dari eksekusi.

## Migrasi

Inventaris semua sumber dan tabel; tentukan field, ID, hubungan, status, timestamp, hak dan cakupan. Buat UUID internal baru untuk tiap entitas yang dimigrasikan dan simpan mapping ID sumber sebagai text, baik CUID maupun UUID legacy; NIS, ID anggota dan ID Drive tetap sebagai identifier bisnis/eksternal. Persist mapping atomik, gunakan ulang pada retry, shadow dan cutover berdasarkan namespace/state yang konsisten, dan uji seluruh FK serta konsumen lama. Buat mapping berversi per sumber/target, alasan transformasi, dan laporan pengecualian yang tidak memaparkan PII. Ambil snapshot konsisten, restore ke target uji, migrasikan berulang, lalu rekonsiliasi ID/jumlah, FK, duplikasi, status/riwayat, agregat akademik dan sampel yang diakses secara aman. Jangan pakai `skipDuplicates` sebagai bukti kesetaraan; penolakan atau ambiguitas harus terlihat. Jangan menyimpulkan waktu kembali aktual dari tanggal akhir izin legacy atau membuat riwayat UKS tanpa bukti.

Migrasikan `Period` menjadi satu periode bersama survei/dauroh dengan satu UUID dan relasi keduanya; `TermLeadership` menjadi periode pengurus terpisah. Rekonsiliasi kedua himpunan relasi dan uji aktivasi periode bersama.

Satu pengganti per pengajar belum terisi di dump yang diperiksa; jangan membuat pasangan fiktif. Pemeriksaan gender dan riwayat asrama perlu klasifikasi sebelum menerapkan constraint baru. Jadwal, izin dan SKS historis memerlukan keputusan tanggal efektif, bukan konversi massal buta.

## Migrasi bertahap untuk pratinjau lokal

Pengguna menginginkan data asli tersedia pada database rewrite lokal **persisten** mengikuti fase yang dikerjakan. Untuk setiap fase dengan padanan legacy: (1) telusuri data, dependensi, aturan dan field yang didukung; (2) siapkan migrasi tambahan dengan mapping UUID sumber yang stabil serta deteksi drift/konflik; (3) uji dengan fixture dan rollback/retry pada database terpisah, lalu rekonsiliasi salinan backup bila relevan; (4) verifikasi identitas, isi dan backup/recovery target persisten sebelum menulis, lindungi data dan perubahan yang sudah ada, serta migrasikan hanya bagian yang aman; (5) periksa hasil pada API/UI yang relevan dan catat snapshot, jumlah agregat, pengecualian dan sisa pekerjaan di STATUS. Untuk fitur baru tanpa data legacy, catat bahwa migrasi tidak berlaku; jangan membuat data fiktif sebagai data sumber.

Target awal dan bukti ada di [panduan migrasi](../migration/README.md). Import awal menolak database berisi data: jangan mengulanginya pada target persisten atau menghapus/menimpa volume. Fase berikutnya membutuhkan migrasi tambahan yang aman untuk target terisi, transaksional dan dapat diulang atau menolak drift secara eksplisit. Jangan mengasumsikan bahwa jumlah yang dilewati, data tersembunyi karena scope atau history yang belum dipindahkan sudah selesai. Jika aturan bisnis atau rekonsiliasi tidak dapat ditentukan dari keputusan dan sumber, tahan kasus tersebut dan catat/ajukan keputusan yang diperlukan tanpa menghalangi bagian independen.

Pratinjau lokal adalah salinan snapshot yang dapat berubah melalui aplikasi, bukan sumber produksi, sinkronisasi otomatis, migrasi lengkap atau kesiapan cutover. Pisahkan target uji, sumber dan pratinjau; jaga hak akses dan data sensitif, jangan menyalin kredensial ke output, dan jangan mengaktifkan akun atau menebak scope di luar yang telah disetujui. Backup, restore, pemindahan ke lingkungan lain dan penulisan ke produksi tetap mengikuti otorisasi yang berlaku.

## Shadow

Legacy adalah sumber kebenaran sampai cutover. Shadow mengeksekusi operasi menggunakan kode bisnis yang sama terhadap database terisolasi, dengan identitas service tepercaya, pemetaan actor dan side effect eksternal disimulasikan. Ukur cakupan event, oldest pending/lag, retry, keberhasilan, kesalahan dan mismatch bisnis; jangan tampilkan data UKS/PII di dashboard/log. Idempotensi harus atomik dengan efek bisnis; urutan dan dependensi per aggregate ditangani eksplisit. Snapshot dan checkpoint sinkron; timestamp/ID maksimum saja tidak cukup. Replay gagal atau tertinggal tidak boleh menghentikan legacy; batasi resource dan koneksi.

Outbox legacy saat ini parsial, aktor/aggregate dan efek event belum konsisten, publisher belum tersedia. Jangan menganggap persentase sukses event membuktikan semua perubahan tercakup. Fitur baru UKS dan keamanan butuh uji aturan baru, bukan semata perbandingan legacy.

## Cutover

Dengan downtime terjadwal, hentikan seluruh writer dan cron/integrasi, snapshot final, migrasi dan rekonsiliasi, verifikasi fitur, hak, integrasi dan riwayat, lalu alihkan. Latih restore dan rencana kembali setelah write baru terjadi; pengalihan traffic semata bukan rollback data. Jangan akses atau ubah produksi/deploy tanpa otorisasi yang sesuai.
