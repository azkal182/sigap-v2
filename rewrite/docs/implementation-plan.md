# Rencana teknis implementasi per slice

Status: rencana, tidak ada implementasi. Referensi utama: [audit legacy](legacy-audit-detail.md), [rancangan database](database-design.md), [draft API](api-contract.md), [keputusan](decisions.md) dan [backlog](../BACKLOG.md). Perubahan yang diminta terbaru oleh pengguna mengungguli dokumen. Pekerjaan dilakukan bertahap **setelah pengguna memerintahkan mulai**; status siap bukan bukti hasil selesai.

## F0: aplikasi dan lingkungan uji

1. Buat Rust backend modular sesuai arsitektur dengan pinned toolchain, Cargo.lock, konfigurasi validasi, HTTP server, shutdown, structured logger, request ID dan health/live vs ready. Jangan log body, query atau URL DB.
2. Buat frontend Vite/React/TypeScript, shadcn dan token dasar; API client yang memakai path relatif atau origin dikonfigurasi, tidak memasukkan secret; tampilkan keberhasilan/kegagalan health pada lingkungan pengembangan.
3. PostgreSQL khusus uji/lokal, user dan DB terpisah, koneksi eksplisit tanpa fallback. Migrasi awal hanya data sintetis; jangan restore dump ke target yang tidak terverifikasi. Dokumentasikan setup dan pembersihan yang tepat target.
4. Tulis dan jalankan build/format/lint/typecheck/test yang berlaku, health berhasil/gagal, redaksi logging, serta CI rewrite terpisah tanpa deploy/migrasi produksi. F0 belum selesai jika lingkungan yang diwajibkan belum diuji; verifikasi CI hasil run aktual.

## A0 dan V0: login serta baca santri menurut scope

1. Telusuri [`auth.config`](../../src/lib/auth.config.ts), [`user actions`](../../src/features/admin/user/user.action.ts), [analisis identitas](legacy-identity-flow.md), role/cakupan serta konsumen API v1. Snapshot memuat 9 kelompok username bertabrakan setelah trim/casefold dan legacy User tidak memiliki status active. Spesifikasikan aktor operasional (bukan santri), data akun, password hashing legacy, kebijakan migrasi dan sesi, logout/revokasi, brute-force, CSRF jika cookie.
2. Rancang/migrasikan user/role/permission/scope pada database baru; pertahankan override sesuai keputusan; union asrama-role/user hanya perilaku implementasi lama dan harus ditransisikan ke scope per akun pada V0f. Pastikan akses putra/putri berdasarkan identitas server dan uji admin yang diberi kedua akses. Jangan merancang login santri.
3. Bangun formulir/login/API/me/logout dan halaman daftar/detail santri akademik. Dataset sintetis menunjukkan dua kelompok, hak satu/dua kelompok dan penolakan akses langsung ID. Identitas santri baru berikutnya memakai API anggota eksternal, field minimum dan fallback masih terbuka.
4. Tes password salah/nonaktif/sesi kedaluwarsa/logout/akses langsung, scope silang, error aman dan redaksi log. Uji migrasi subset data; jangan percaya hash akun tanpa uji kompatibilitas. Putuskan apakah sesi legacy diputus saat cutover dan cara reset aman.

## Migrasi per fase ke pratinjau

Untuk fase dengan padanan data legacy, sertakan migrasi tambahan ke database pratinjau lokal persisten setelah fixture/rollback dan rekonsiliasi pada target terpisah lulus. Pemetaan harus memakai UUID yang sudah tersimpan dan menjaga perubahan pengguna; jangan mengulang import awal pada target terisi. Catat sumber/snapshot, cakupan, hasil agregat, exception dan langkah berikutnya. Fitur baru tanpa sumber legacy atau aturan yang belum diputuskan dicatat secara eksplisit. Ikuti [data dan shadow](data-and-shadow.md#migrasi-bertahap-untuk-pratinjau-lokal) dan [bukti import awal](../migration/README.md).

## V0a–V0d: administrasi dan struktur

- **V0f:** [transisi scope akses](access-scope-transition.md): role hanya permission, scope per akun, admin penuh otomatis asrama baru dan review grant dormant; sertakan migrasi serta UI/API dan tes lintas batas.
- **V0a:** UI/API user dan role, pemberian/cabut permission serta scope, siklus akun dan audit. Uji perubahan hak berlaku untuk request berikutnya dan user tak berhak tidak dapat menaikkan akses.
- **V0b/V0c:** integrasi anggota dan santri; transaksi penempatan/perpindahan/exit/reactivate; CRUD asrama/fan/kelas/subject/SKS berversi. Peta `Student`, `History`, `DormitoryHistory`, `DormitoryTrack`, `Class`, `Sks` dengan ID dan snapshot. Uji data tanpa kelas, tujuh riwayat asrama ambigu dalam dump secara agregat, dan 10 ID anggota kosong tanpa membocorkan data.
- **V0d:** pengajar/akun, asrama, wali kelas, slot, jadwal berversi dan konflik. Audit `Class.teacher` vs `teacherId`; konversi hari legacy 0–6 yang berpotensi berbeda dari logika substitusi 1–7. Pertahankan versi jadwal untuk laporan. Uji pertengahan malam dan slot bertumpuk sesuai keputusan.
- **V0e:** sediakan pencarian audit untuk petugas yang berhak, termasuk filter rentang waktu, actor, aksi, hasil dan objek yang diizinkan serta pagination. Audit tersedia sejak A0 dan ditambahkan di setiap slice; lihat [desain audit aktivitas](activity-audit-design.md) untuk transaksi, event ditolak dan akses UKS.

## V1, V1s dan V2: absensi, shadow dan pengganti

- Implementasikan preview berdasarkan pelaksanaan jadwal, roster dan periode UKS/keamanan; berikan pilihan awal izin yang **dapat diubah**, tanpa keluhan UKS. Tidak menyimpan absensi sebelum submit.
- Implementasikan satu klaim pengisi pertama per pelaksanaan yang telah didefinisikan, idempotency key + request hash, seluruh record dan status guru dalam satu transaksi. Kunci logis tidak boleh ditetapkan sebelum aturan versi/gabung kelas diuji. Pemenang pengganti → pengganti hadir, utama tidak hadir. Uji dua request paralel dan rollback.
- Petugas berwenang mengoreksi absensi tersimpan; koreksi waktu UKS/keamanan tidak mengubahnya otomatis. Tentukan aktor dan aturan koreksi sebelum API correction final.
- Bangun outbox/replay secara bertahap dan DB shadow terisolasi; catat efek aktual bukan hanya input yang di-skip. Terapkan actor mapping, ordering/checkpoint, idempotensi, retry, isolasi Drive/WA/Telegram. Monitoring admin menampilkan cakupan, hasil/cocok/beda/belum dibandingkan, lag dan kegagalan tanpa PII. Lihat [data dan shadow](data-and-shadow.md).
- Pengganti tetap terhubung satu banding satu. Sebanyak 230 pengajar aktif pada dump belum punya pasangan; sediakan proses pengisian oleh petugas dan pengecualian migrasi, jangan membuat pasangan fiktif. Pengguna menyatakan tidak mungkin bentrok; cek integritas data tanpa mengarang alur penanganan.

## V3/V4: keluar–kembali dan UKS

- V3: actor keamanan, waktu keluar/kembali aktual, daftar belum kembali, koreksi berjejak. V4: actor UKS, waktu masuk/kembali ke kamar, keluhan dan inap. UKS detail hanya UKS/admin dengan hak khusus. Semua mencatat waktu dengan zona eksplisit.
- Keduanya menjadi sumber pilihan awal izin pada absensi, **bukan** operasi otomatis yang menulis absensi. Uji default dapat diubah, data tersimpan tetap setelah koreksi kunjungan, periode yang melewati tengah malam dan slot bersinggungan. Batas tepat dan penanganan dua sumber bersamaan belum diputuskan.
- Uji akses langsung silang, perubahan setelah keluar/kembali, waktu tidak valid, audit koreksi dan isolasi informasi kesehatan di API/log/monitoring.

## V5/V6: penilaian, laporan dan integrasi

- V5: migrasi registrasi/hasil/versi SKS dengan semua legacy ID, nilai dan nomor percobaan; klasifikasikan 27 interval SKS terbalik dan jangan mengarang subject bagi 139 registrasi dengan subject null dalam snapshot. Tes `COMPLETED` vs lulus, percobaan ulang, ambang nilai historis dan kegagalan parsial transaksi. Pengguna menegaskan nomor percobaan `2` pada data lama disengaja: pertahankan nilainya, jangan menganggapnya kesalahan.
- V6a: tetapkan hasil laporan dan perilaku missing attendance, lalu implementasikan dashboard, rapor, PDF/ZIP dan pengiriman yang disetujui; ukur jumlah query, waktu dan memori dengan data representatif. Output, periode dan scope diuji melawan contoh referensi yang disepakati.
- V6b: inventaris konsumen nyata endpoint v1/v2, API anggota, WhatsApp, Telegram dan sumber autentikasi; tulis peta lama→baru dan uji kontrak sebelum pemutusan. Logging dan health tidak membocorkan credential atau PII.
- V6c: petakan survei, dauroh, kepengurusan serta keterikatan Google Drive menjadi alur, role, data/file dan migrasi, lalu turunkan slice vertikal dengan penerimaan. Semua fitur lama wajib tersedia sebelum pindah, dengan pengecualian pendataan kependudukan dan kamar yang telah diminta; bila ada batas cakupan yang belum jelas, jangan memutuskan penghapusan sendiri. Data di DB tidak mencakup file Drive.

## V7: validasi dan perpindahan

Periksa semua sumber/arsip, restore dan dry run berulang, kunci referensi, rekonsiliasi per tabel dan agregat bisnis, exception report, transaksi/constraint, test actor/scope, kompatibilitas konsumen, UAT dan baseline performa. Latih menghentikan penulisan/cron, snapshot final konsisten, migrasi, verifikasi, cutover dan rollback **setelah** sistem baru menerima write; trafik kembali saja bukan rollback. Waktu downtime dan keputusan perpindahan disetujui pengguna. Rekam apa yang terbukti dan belum, bukan sekadar persentase event shadow.
