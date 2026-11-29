# Audit kesiapan rewrite

Status pemeriksaan 29 November 2026. Tujuannya menilai kesiapan memulai fondasi dan membedakannya dari kesiapan cutover; bukan sertifikasi bahwa seluruh kode legacy atau dokumen bebas kesalahan. Implementasi aplikasi tetap menunggu instruksi pengguna.

## Kesimpulan

| Area | Keadaan terbukti | Batas dan pekerjaan tersisa |
|---|---|---|
| Dokumen | Peta dan referensi utama ada: keputusan, aturan domain, backlog, database/migrasi, API/response, arsitektur, audit dan observability. Pemeriksaan otomatis 34 Markdown, 0 link lokal rusak dan 6 contoh JSON valid. | Pemeriksaan sintaks/link bukan bukti seluruh isi semantik sinkron atau kontrak lengkap. Perbedaan pengiriman token pada auth diperjelas di standar respons. Terus tinjau keputusan dan kontrak per slice. |
| Skills | Ada 9 skill proyek; semua lolos `quick_validate`, dan AGENTS menunjukkan sumber referensi proyek. | Validasi memeriksa struktur/frontmatter, bukan perilaku agent. Skill baru dapat memerlukan sesi baru untuk muncul dalam katalog; file tetap dapat dibaca lewat AGENTS. |
| Audit legacy | 44/44 model Prisma memiliki baris pemetaan; ditemukan 68 file route; audit statis terarah dan restore dump PostgreSQL 16 sementara sebelumnya berhasil. | Baris pemetaan belum membuktikan transformasi per kolom, daftar route bukan audit semua handler/call chain; UI, izin, integrasi aktual, job, arsip eksternal dan perilaku runtime belum selesai diaudit. Tidak ada benchmark atau verifikasi deployment. |
| Database/migrasi | Pengguna mengonfirmasi backup lokal mencakup seluruh riwayat database; draft schema, [inventaris 321 field](migration-field-inventory.md) dan [audit data](migration-data-audit.md). Uji terisolasi mencakup mapping dan arsip JSON 163.985 baris, 74 FK, 0 perbedaan JSON/parent tanpa mapping, dan ID stabil pada dua sesi. | Ini baru percobaan mapping dan serialisasi sumber; belum mentransformasi ke schema rewrite atau membuktikan pelestarian tipe/constraint. Mapping per kolom, staging final, rekonsiliasi domain, konsistensi snapshot/shadow dan rollback pasca-write belum dibuktikan. Keberadaan dan akses file fisik di Drive belum diverifikasi. |
| Lingkungan | PostgreSQL 16 lokal dan container PostgreSQL 17 tanpa jaringan dipakai untuk restore dan uji UUID, lalu dibersihkan. Compose tersedia dan sintaks lulus; Docker engine dapat dihubungi di luar sandbox. | Compose PostgreSQL 16 telah diuji untuk startup, health, database terpisah dan binding localhost dengan project sementara; restore dan recovery belum diuji. |
| Implementasi | F0 memiliki backend Rust, frontend React, Compose dan workflow CI awal; lihat [status terkini](../STATUS.md). Migrator SQLx dan baseline tersedia; migrasi domain dan data legacy belum tersedia. | Konfigurasi saja tidak menyelesaikan F0. A0 dan fitur lain belum mulai. |

## Kesiapan bertahap

**Fondasi F0:** sudah dimulai dan belum selesai; keputusan arsitektur tingkat awal dan target stack sudah tersedia. Compose telah dipersiapkan, tetapi runtime perlu diuji; PostgreSQL lokal terisolasi sudah dipakai untuk restore audit. Backend/frontend, health, respons dasar dan workflow CI awal tersedia; lengkapi lint dan tes UI serta hasil CI nyata sesuai F0. Tidak perlu menuntut seluruh aturan fitur final untuk menyiapkan fondasi.

**A0/V0:** butuh penelusuran legacy spesifik, desain sesi, migrasi kredensial, scope/role, matriks hak dan kontrak nyata sebelum perilaku final atau data historis digunakan. Pilihan teknis rutin dapat diputuskan oleh implementer; keputusan produk yang mengubah hak/aturan harus diselesaikan sesuai kebutuhan slice.

**V1–V7 dan cutover:** identitas pelaksanaan absensi dan 9 collision, 230 pengajar aktif tanpa pasangan di snapshot, status izin, hak UKS, laporan dan arsitektur shadow memerlukan klasifikasi/tes. Harus audit setiap alur dan konsumen, petakan semua data dan file eksternal, lakukan dry run/rekonsiliasi lengkap, baseline performa, uji keamanan/UAT dan rollback setelah write. Fitur dalam cakupan dan riwayat harus tersedia sebelum perpindahan; dashboard shadow bukan bukti paritas.

## Fokus verifikasi berikutnya

1. Jalankan pemeriksaan [local-database](local-database.md), lalu verifikasi secara nyata service, port, nama DB, volume dan pemisahan sebelum menggunakan backup. Tidak menjalankan restore hanya karena Compose tersedia.
2. Pertahankan matriks inventaris → alur aktif → actor/permission → data/efek → endpoint/consumer → rewrite slice → acceptance → bukti; tandai bagian yang belum dibaca, belum diuji atau bergantung keputusan, bukan hanya menghitung nama file.
3. Untuk setiap slice, buat kontrak dan data migration berdasarkan bukti legacy dan keputusan pengguna. Uji dengan fixture sintetis terlebih dahulu dan backup hanya pada salinan uji yang teridentifikasi positif.
4. Review semantik docs dan skills ketika keputusan berubah; simpan hasil pemeriksaan dan batasnya pada STATUS. Jangan menyimpulkan semua dokumen sinkron hanya dari jumlah file, validasi link atau format.

## Gerbang kesiapan migrasi: belum lulus

| Gerbang | Status dan bukti yang masih dibutuhkan |
|---|---|
| Cakupan sumber | Pengguna menyatakan backup lokal mencakup seluruh riwayat database. Keberadaan dan akses file video fisik eksternal masih harus dibuktikan. |
| Pemetaan | Inventaris seluruh 321 kolom sumber tersedia; transformasi ke tabel/kolom target, arsip atau pengecualian belum didefinisikan dan diuji untuk semuanya. |
| UUID dan integritas sumber | Rehearsal mapping/serialisasi/FK pada 45 tabel, 163.985 baris dan 74 FK lulus pada salinan uji; ini tidak membuktikan implementasi mapping persisten target dan recovery antar lingkungan. |
| Transformasi domain awal | [Dry run 32 model](migration-domain-rehearsal.md) ke target percobaan lulus pada dua sesi termasuk 46.494 absensi, 387 akun dan struktur pengajar/asrama. Dua belas model lain diuji sebagai arsip/pointer FK; schema aplikasi final, timestamp, seluruh field, hak efektif dan hasil laporan belum diuji. |
| Schema dan migrator | Schema rewrite masih draft; migrasi terarah dan pengecualian 27 interval SKS, username, wali kelas dan collision absensi belum diimplementasikan atau direkonsiliasi pada target. |
| Pengujian hasil | Belum ada full dry run sumber-ke-target, kesetaraan riwayat/izin/laporan, otorisasi, fixture komprehensif, dan tes UI untuk hasil historis. |
| Operasional | Konsistensi snapshot/shadow, file Drive, cutover, rollback setelah write baru, performa serta UAT dan jadwal downtime belum dibuktikan/disepakati. |

Jangan menandai kesiapan migrasi atau cutover selesai hanya berdasarkan sukses restore, kesetaraan serialisasi JSON, mapping UUID, atau angka nol FK yang hilang. Langkah tersebut menunjukkan sebagian fondasi data dan tetap membutuhkan implementasi dan bukti dari setiap gerbang lain.
