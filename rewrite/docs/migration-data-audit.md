# Audit data dan risiko migrasi lanjutan

Pemeriksaan snapshot `docs/data/` pada 29 November 2026: backup dipulihkan ke cluster PostgreSQL 16 baru di direktori sementara berizin terbatas, tanpa listener TCP, lalu query dijalankan dalam transaksi `READ ONLY`. Cluster dan salinan sementara dihentikan/dihapus setelah pemeriksaan. Output hanya agregat. Pengguna mengonfirmasi backup ini mencakup seluruh riwayat database yang harus dipindahkan; snapshot bukan bukti kondisi produksi saat ini atau ketersediaan berkas eksternal. Perhitungan belum menguji migrasi ke schema rewrite.

Uji lanjutan [rehearsal UUID](../migration/README.md) pada salinan terisolasi PostgreSQL 16 dan container PostgreSQL 17 membuat mapping dan representasi arsip untuk 163.985 baris pada 45 tabel (termasuk pivot/infrastruktur), dengan 0 perbedaan pada perbandingan representasi JSON, serta memeriksa 74 constraint FK; tidak ada FK yang gagal memiliki mapping induk. Mapping stabil pada retry dan dua sesi yang memakai state database uji yang sama. Fixture FK yatim ditolak dan transaksi uji lokal rollback. Ini bukan migrasi target, dan perbandingan JSON bukan bukti pelestarian tipe/constraint atau pemetaan field, aturan bisnis, recovery pasca-crash, maupun konsistensi lintas lingkungan.

## Hasil agregat

| Pemeriksaan | Hasil | Konsekuensi pada rewrite |
|---|---:|---|
| `Sks` | 206 baris | Pertahankan setiap ID versi sumber dalam mapping. |
| `Sks.validTo < validFrom` | **27 baris**, semua `deletedAt` null | Interval tidak dapat langsung masuk ke constraint rentang normal. Ini bukan keputusan otomatis bahwa isi SKS salah: pertahankan nilai asli pada staging/arsip, klasifikasi sebelum membentuk versi baru. `deletedAt` null tidak membuktikan saat ini berlaku. |
| SKS interval terbalik yang direferensikan registrasi | **1 versi, 1 registrasi** | Jangan menyaring seluruh versi berinterval terbalik atau kehilangan relasi registrasi/nilai. Tampilkan dan rekonsiliasi referensi historis; perlakuan data operasional diputuskan setelah verifikasi. |
| Pasangan versi SKS dengan track/key sama dan rentang bersinggungan | 1 pasangan jika memasukkan SKS soft-deleted; **0** jika keduanya `deletedAt` null | Query memakai batas inklusif dan tidak menganggap dua record yang dihapus aktif. Pengujian batas dan penanganan histori tetap diperlukan. |
| `Sks` key kosong/null atau track null | 0 / 0 | Hanya snapshot ini; tidak membuktikan seluruh arsip atau versi tambahan aman. |
| Pendaftaran tes | 139 | Semua mempunyai `scheduledAt`; semua **139 memiliki `subjectId` null**. Jangan mewajibkan FK subject pada data migrasi atau menebak subject dari fan. |
| Hasil tes | 138; 0 hasil pada registrasi berstatus selain COMPLETED; 0 nilai nonfinite | Preservasi semua nilai, status dan percobaan. Nilai `attemptNumber=2` telah dikonfirmasi sengaja; jangan memperbaikinya. |
| Username bertabrakan setelah `lower(trim(username))` | **9 kelompok, 19 akun** | Jika rewrite menormalkan username tanpa membedakan huruf besar-kecil/spasi, constraint tersebut tidak langsung dapat diterapkan. Jangan merge akun, menimpa hak, atau memaksa reset tanpa kebijakan. Login legacy melakukan lookup username yang diberikan secara tepat. |
| Pencocokan teks wali kelas terhadap nama pengajar, trim/casefold | **6 kelas** mempunyai lebih dari satu kecocokan; **7 kelas** tanpa kecocokan | Ini hanya heuristik nama, bukan identifikasi aktor. `teacherId` kosong pada seluruh 100 kelas snapshot; setiap relasi perlu validasi, bukan pemetaan otomatis berdasarkan nama. |
| Periode survei/dauroh, respons survei, video | 3 periode, 86 respons, 2 video | Tidak ada periode dalam snapshot ini yang mempunyai **keduanya**; keputusan produk tetap satu periode bersama dan tidak disimpulkan dari distribusi ini. Jaga seluruh ID sumber/relasi dan verifikasi video sebenarnya di Drive. |
| Respons tanpa santri / kelompok respons ganda santri-periode | 0 / 0 | Schema mengizinkan student null; snapshot tunggal tidak membuktikan arsip lain memenuhi constraint yang lebih ketat. |
| Kepengurusan | 33 jenis, 2 periode, 267 penugasan | Pindahkan relasi serta periode kepengurusan terpisah dengan ID baru dan mapping. |
| Duplikasi pengurus/santri/periode, duplikasi ketua/jenis/periode, pasangan periode tumpang tindih | 0 / 0 / 0 | Query rentang periode memakai batas inklusif; hasil tidak membuktikan aturan bisnis yang tepat. |
| Slot dengan format jam tidak valid / jam akhir tidak setelah awal / kelompok nomor slot duplikat per asrama | 0 / 0 / 0 | Pemeriksaan hanya format `HH:MM` dan urutan dalam hari pada snapshot, bukan bukti aturan lintas tengah malam untuk data lain. |
| Santri gender null / status null; asrama gender null | 0 / 0 / 0 | Tetap cek nilai saat migrasi final; tidak boleh mengisi gender berdasarkan asumsi. |
| Santri dengan >1 `History` STUDYING tanpa endDate | 0 | Ini tidak meniadakan 7 konflik `DormitoryHistory` aktif terbuka yang sudah dicatat terpisah. |
| ID `Student` / `User` yang bukan bentuk UUID | 0 / 0 | Berlaku dua tabel tersebut saja; pengguna menetapkan UUID **baru** dan mapping untuk semua entitas, termasuk ID lama berbentuk UUID. |

## Asal interval SKS dan batas kesimpulan

Pembacaan [`updateSksVersioned`](../../src/features/data/dormitory/dormitory.service.ts) menunjukkan versi lama bisa ditutup pada satu milidetik sebelum `validFrom` versi baru saat rentang bertabrakan. Secara statis, penggantian dengan awal sama atau lebih awal dari awal versi lama **dapat** menciptakan interval terbalik; belum ada bukti bahwa jalur ini penyebab setiap satu dari 27 baris. Bila versi overlap lain dipecah, kode membuat tail tanpa eksplisit menyertakan `sksKey`; snapshot ini tidak punya key null, tetapi jalur historis/lainnya tetap memerlukan uji. Jangan merekonstruksi rentang sebenarnya dari dugaan ini tanpa bukti sumber.

## Langkah migrasi yang wajib dibuktikan

1. Staging read-only mempertahankan field mentah, ID sumber dan keterkaitan, termasuk interval terbalik, username dan seluruh registrasi. Rekam run/sumber dan pengecualian tanpa PII; jangan mengubah snapshot sumber.
2. Buat pemetaan UUID stabil dengan sumber, tabel, ID sumber dan target; satu ID sumber ke satu target untuk entitas 1:1, dengan pemetaan eksplisit pada transformasi 1:N/N:1. Peta relasi FK melalui ID sumber, bukan nama. Simulasi rerun, partial failure, shadow dan cutover dengan state mapping yang sama.
3. Sebelum mengaktifkan constraint interval, username, wali kelas atau subject, keluarkan daftar pengecualian yang dapat ditindaklanjuti petugas berwenang; tentukan representasi untuk data ambigu tanpa menyembunyikan histori. Hak akses ke laporan rinci diatur terpisah, laporan umum hanya agregat.
4. Rekonsiliasi sumber ke target secara berulang: hitung per tabel/status, setiap ID dan FK, event historis, agregat laporan per periode dan sampel yang ditinjau secara berwenang. Ekspor DB hanya metadata file eksternal; inventaris Drive harus dilakukan melalui akses yang memang diotorisasi.
5. Uji di target baru teridentifikasi positif menggunakan data sintetis, baru subset backup dan full dry run terisolasi; uji rollback pasca-write dan verifikasi tidak ada penulisan ke sistem aktif. Belum ada migrator atau schema rewrite yang dijalankan.
