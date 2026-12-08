# Backlog rewrite SIGAP

Backlog ini menunjukkan jalan menuju aplikasi akademik baru yang siap menggantikan sistem lama, termasuk keamanan dan UKS. Setiap baris adalah **hasil yang dapat digunakan atau diverifikasi**, bukan sekadar pembuatan tabel, endpoint, atau halaman. Rinci tugas teknis ketika slice dimulai; daftar ini bukan janji bahwa kebutuhan, durasi, atau urutan sudah final.

Status: **belum mulai**, **berjalan**, **terhambat**, **selesai**. Status perencanaan dan bukti aktual ada di [STATUS.md](STATUS.md). F0 **selesai berdasarkan pemeriksaan lokal dan konfirmasi pengguna**; A0 **selesai untuk cakupan lokal (backend, frontend termasuk perbaikan error logout sidebar & concurrency, OpenAPI, dan rehearsal staging akun backup)**; rekonsiliasi 19 akun dan aktivasi produksi tetap menjadi gerbang cutover. V0 **selesai untuk cakupan lokal** berdasarkan pengujian otomatis, rehearsal subset 100 santri dan konfirmasi pengujian pengguna; V0a **selesai untuk cakupan lokal** berdasarkan pengujian otomatis, pemeriksaan API melalui proxy dan konfirmasi tes manual pengguna; V0e dan V0f **selesai untuk cakupan lokal** berdasarkan pengujian otomatis, pemeriksaan API melalui proxy dan konfirmasi pengguna; V0b **berjalan** (backend, migrasi pratinjau, dan frontend otomatis lokal tersedia; backend lokal telah diselesaikan; pengguna melaporkan pengujian browser lainnya tanpa anomali; pengguna juga melaporkan integrasi identitas berhasil; rincian skenario belum disebutkan). V0c **selesai untuk cakupan lokal** berdasarkan pengujian otomatis dan konfirmasi pengguna atas pengujian browser; pemindahan mata pelajaran antar fan ditunda hingga relasi jadwal/ujian ditangani pada V0d/V5, dan koreksi otomatis SKS bermasalah belum tersedia. V0d **selesai untuk cakupan lokal** berdasarkan pemeriksaan otomatis dan konfirmasi pengguna atas uji browser; rekonsiliasi operasional tetap diperlukan sebelum absensi V1 atau cutover. V1 **berjalan**: backend lokal, migrasi pratinjau, dan frontend otomatis lokal termasuk perbaikan 2 temuan review tersedia (lulus lint, typecheck, 49 tes, build, OpenAPI 77 operasi), dan pengguna mengonfirmasi testing awal secara manual di browser berhasil (rincian skenario tidak disebutkan); integrasi UKS/keamanan (V3/V4), shadow live, dan pembuktian CI GitHub masih diperlukan. Urutan menunjukkan dependensi yang disarankan, bukan kewajiban mengerjakan satu per satu tanpa mempertimbangkan tugas pengguna.

## Fondasi yang berjalan bersama setiap slice

Untuk setiap alur, terapkan API dan frontend yang relevan, data dan transaksi, autentikasi/otorisasi server, pemisahan putra–putri dan cakupan lain, error/loading/empty, logging aman, tes dan pembaruan dokumentasi. Jika alur punya padanan legacy atau data historis, sertakan pemetaan, migrasi uji dan pembandingan hasil sejak slice itu dikerjakan. Shadow bertahap dimulai pada V1 dan diperluas sesuai cakupan event; bukan pekerjaan yang ditunda seluruhnya sampai V7.

Setiap perubahan API backend wajib menyinkronkan [OpenAPI](openapi/openapi.yaml), tipe frontend generated dan uji kontrak runtime sesuai [panduan](docs/openapi.md), termasuk saat backend dikerjakan terpisah dari UI.

Audit aktivitas pengguna merupakan kebutuhan lintas slice: fondasi dan login mencatat aktivitas dasar, setiap fitur menambahkan kejadian domain dan akses sensitifnya, serta petugas berwenang dapat menelusuri catatan. Rancangan dan pengujian ada di [audit aktivitas](docs/activity-audit-design.md); jangan menunggu cutover untuk mulai mencatat.

Logging, trace, metrics dan observability diterapkan bertahap sesuai [standar](docs/observability.md): fondasi menyediakan instrumentasi dasar, slice menambah sinyal yang relevan, dan pengumpulan/alarm operasional dibuktikan sebelum cutover. Matriks hak dan scope tersedia di [access-matrix](docs/access-matrix.md); hak tentatif tidak otomatis disetujui.

Setiap fase yang memiliki padanan data legacy menyertakan pemetaan, uji migrasi terisolasi, rekonsiliasi dan migrasi tambahan yang aman ke database pratinjau lokal persisten sesuai [aturan](docs/data-and-shadow.md#migrasi-bertahap-untuk-pratinjau-lokal). Pertahankan data dan UUID yang sudah ada; fitur baru tanpa sumber legacy mencatat migrasi tidak berlaku. Jika belum aman atau terhalang keputusan, catat sisa pekerjaan tanpa mengklaim migrasinya selesai. Ini berlaku juga saat backend dikerjakan terpisah; frontend murni tidak otomatis menulis DB.

Mulai dengan data sintetis. Backup lokal dapat dipakai pada lingkungan uji terisolasi setelah sumber dan target diverifikasi. Tidak ada penulisan ke database produksi dari sistem shadow. Lihat [data dan shadow](docs/data-and-shadow.md), [standar](docs/engineering.md), dan [verifikasi](docs/verification.md). Kebutuhan belum diputuskan ada di [decisions](docs/decisions.md); keputusan tersebut tidak boleh ditebak sebagai perilaku final.

## Vertical slice

| ID | Hasil yang dapat diverifikasi | Dependensi dan keputusan utama |
|---|---|---|
| **F0 — Setup fondasi pengembangan** | Developer dapat menjalankan frontend, backend dan database uji terisolasi, memeriksa konektivitas melalui alur health, serta menjalankan pemeriksaan dasar secara lokal dan pada CI rewrite. | Konfigurasi aman tanpa fallback produksi; stack Rust/React dan toolchain disiapkan sesuai arsitektur. Ini prasyarat teknis, bukan fitur bisnis yang selesai. |
| **A0 — Login, sesi dan logout** | Pengguna operasional dapat login, mengakses halaman dan API terlindungi, memeriksa sesi, serta logout; kredensial salah atau sesi tidak sah ditolak. Tidak ada login santri. | F0; gunakan aktor dan alur legacy sebagai acuan; mekanisme sesi, migrasi akun, aturan reset dan cakupan akses dipastikan sebelum implementasi final. |
| **V0 — Akses dan santri** | Pengguna yang terautentikasi dapat membuka daftar/detail santri akademik dalam cakupannya; pengguna putra, putri dan yang berwenang untuk keduanya hanya melihat data yang diizinkan. | F0/A0; identitas minimum dan matriks akses; mulailah dengan data sintetis. |
| **V0a — Administrasi akun dan cakupan** | Admin yang berwenang dapat mengelola akun, role/permission dan cakupan putra–putri/asrama, serta menangani perubahan kredensial dengan aman. | V0; backend/frontend diuji lokal dan pengguna mengonfirmasi tes manual sesuai. Penetapan admin awal dan kelompok untuk migrasi memerlukan rekonsiliasi. |
| **V0e — Penelusuran audit aktivitas** | Pengguna yang diberi hak audit dapat menelusuri aktivitas dan kejadian keamanan dengan filter, cakupan dan detail aman; akses ke audit itu sendiri tercatat. | Backend dan frontend terimplementasi serta lulus tes otomatis lokal; API melalui proxy frontend lulus; pengguna mengonfirmasi sudah sesuai. `audit:view` memerlukan kedua kelompok dan seluruh asrama; retensi sementara tanpa penghapusan otomatis. Metadata UKS belum tersedia. |
| **V0f — Transisi cakupan akses per akun** | Role hanya mengatur permission; kelompok/asrama di akun, admin berwenang penuh otomatis mencakup asrama baru, dan grant lama yang dormant ditinjau sebelum aktif. | Backend, OpenAPI, migrasi pratinjau, dan frontend telah diimplementasikan serta lulus tes otomatis lokal; API melalui proxy pratinjau lulus; pengguna mengonfirmasi sudah sesuai. Lihat [handoff frontend](docs/v0f-frontend-handoff.md). |
| **V0b — Data dan riwayat santri** | Petugas dapat mencari, memasukkan/memperbarui data akademik minimum, menetapkan kelas/asrama yang tersedia, melakukan transisi keluar/lulus/reaktivasi dan melihat riwayatnya. | V0; sumber identitas, transisi dan pemetaan historis. Gunakan referensi kelas/asrama sintetis terkontrol sebelum pengelolaan struktur tersedia di V0c; pengelolaan kependudukan/kamar di luar cakupan. |
| **V0c — Struktur akademik dan penempatan** | Petugas mengelola asrama, fan, kelas, mata pelajaran dan SKS/versi; menetapkan atau memindahkan santri dalam struktur tersebut dan melihat riwayatnya. | V0a/V0b; aturan kelas formal, kurikulum, masa berlaku dan perpindahan. |
| **V0d — Pengajar dan jadwal** | Petugas mengelola pengajar, wali kelas, slot dan jadwal; pengajar melihat jadwal berlakunya, dan bentrok atau perubahan jadwal ditangani sesuai aturan. | V0a/V0c; hubungan pengajar, jam, hari, masa berlaku dan bentrok. |
| **V1 — Absensi dan shadow percontohan** | Pengajar melihat jadwal serta mengisi/mengkoreksi absensi santri per kelas dan slot; petugas memantau absensi yang belum terisi. Alur yang setara dapat dibandingkan melalui shadow awal. | V0d; status, hari libur, izin dan hak pengajar. Implementasi shadow harus benar-benar mencatat cakupan serta hasil, tidak mengirim efek samping nyata. |
| **V1s — Monitoring shadow** | Admin berwenang melihat event yang diproses/menunggu/gagal, lag, cakupan dan perbedaan hasil per domain; dapat menelusuri event melalui ID tanpa melihat keluhan atau kredensial. | V1; sumber hasil, identitas worker, snapshot, retry, idempotensi dan batas akses. Tidak menyamakan respons sukses dengan data setara. |
| **V2 — Kehadiran dan pengganti** | Utama dan pengganti tetap satu banding satu dapat membuka jadwal yang sama; hanya pengisi pertama mengisi absensi. Jika pengganti mengisi, pengganti hadir dan utama tidak hadir. | V0d/V1; pengguna menyatakan bentrok tidak mungkin; cara menangani data yang bertentangan, koreksi dan pasangan yang belum terisi masih terbuka. |
| **V3 — Keamanan keluar–kembali** | Petugas mencatat keluar dan kembali aktual serta melihat santri yang belum kembali; pilihan awal absensi mengikuti izin saat santri berada di luar. Pengajar dapat mengubah pilihan sebelum menyimpan. | V0b/V1; pemetaan ke slot, kewenangan koreksi dan perkiraan kembali. |
| **V4 — UKS dan izin belajar** | Petugas UKS mencatat masuk dan kembali ke kamar secara manual, keluhan dan inap; pilihan awal absensi mengikuti izin untuk slot yang bersinggungan dengan periode kunjungan dan dapat diubah pengajar sebelum menyimpan. | V0b/V1; batas slot dan kewenangan koreksi. Detail kesehatan hanya untuk petugas UKS/admin berhak khusus. |
| **V5 — Ujian dan progres SKS** | Pengguna akademik mengelola pendaftaran ujian, nilai dan percobaan; santri/kelas menampilkan progres SKS yang benar untuk periode relevan. | V0b/V0c; arti lulus, nilai dan versi kurikulum. |
| **V6a — Laporan akademik** | Pengguna berwenang melihat dashboard, target, kehadiran dan laporan wali kelas serta menghasilkan rapor/PDF/ZIP sesuai cakupan dan riwayat. | V1/V5; rumus laporan, izin dan performa pada data representatif. |
| **V6b — Integrasi dan distribusi** | Konsumen yang disetujui mendapatkan data melalui kontrak yang aman; impor/ekspor akademik dan pengiriman laporan yang masih dibutuhkan dapat dijalankan dan dipantau. | Konsumen mobile/integrasi login API v1 legacy masih ada; pengguna menyatakan aplikasi integrasi akan menyesuaikan kontrak baru. Inventaris konsumen, kontrak autentikasi baru dan pengujian perpindahan tetap diperlukan sebelum cutover. Sertakan API v1/v2, sumber identitas, Telegram/WhatsApp dan integrasi lain yang masih diperlukan. |
| **V6c — Kemampuan legacy dan penyesuaian cakupan** | Survei, dauroh, kepengurusan serta kemampuan legacy lain dipetakan sampai tuntas dan disiapkan agar tersedia sebelum perpindahan, dengan penyesuaian yang diminta pengguna. | Semua fitur lama wajib tersedia sebelum pindah sesuai keputusan pengguna; pendataan kependudukan dan kamar dikecualikan dari aplikasi baru. Jika hubungan suatu fitur dengan batas cakupan belum jelas, catat untuk keputusan, jangan menghapusnya diam-diam. Termasuk Google Drive dan arsip. |
| **V7 — Riwayat, kesiapan dan cutover** | Seluruh riwayat dalam cakupan dapat dicari/dilihat dan direkonsiliasi; seluruh alur yang diwajibkan, shadow, migrasi final, operasional, UAT dan rollback pasca-write dilatih untuk perpindahan terjadwal. | Semua slice yang masuk cakupan; inventaris seluruh sumber termasuk arsip, persetujuan downtime dan penerimaan pengguna. |

## Penerimaan per slice

Sebelum menyatakan satu slice selesai, agent harus menunjukkan:

1. **Alur dan cakupan:** aktor dapat menyelesaikan pekerjaan melalui UI dan API yang relevan; pengguna tanpa hak serta akses lintas cakupan ditolak di server.
2. **Data dan perubahan:** data tersimpan dengan benar, transaksi/koreksi relevan diuji, dan alur historis punya pemetaan serta uji migrasi yang diperlukan. Aturan yang belum disepakati tidak diasumsikan.
3. **Perbandingan dan integrasi:** bila ada padanan legacy, perilaku atau perbedaan yang disengaja diuji; shadow dicatat sesuai cakupan yang memang tersedia. Untuk fitur baru, gunakan skenario yang disepakati. Integrasi eksternal dan efek samping shadow terisolasi.
4. **Operasional dan bukti:** pengujian relevan, aksesibilitas/responsif, error, logging dan data sensitif diperiksa; kontrak, status dan langkah tersisa diperbarui dengan hasil nyata. Bila belum dapat dijalankan, slice belum selesai.

Syarat ini disesuaikan dengan slice: F0 adalah prasyarat teknis dengan penerimaan tersendiri, A0 adalah alur login/logout utuh, dan data sintetis cukup untuk membuktikan V0 awal tetapi tidak membuktikan seluruh riwayat sudah termigrasi. Tidak ada item yang otomatis selesai hanya karena rancangan atau folder sudah dibuat.

## F0 — Setup fondasi pengembangan

- Siapkan proyek backend Rust, frontend React/Vite/TypeScript dan integrasi dasar shadcn/ui sesuai [arsitektur](docs/architecture.md), disertai toolchain dan dependency yang terkunci.
- Siapkan konfigurasi contoh tanpa secret nyata, validasi konfigurasi saat startup, dan database PostgreSQL **khusus uji/lokal** beserta cara menjalankan migrasi awal. Tidak boleh ada fallback ke database produksi atau penggunaan dump nyata sebagai fixture.
- Konfigurasi [Compose](compose.yaml) telah diuji dengan PostgreSQL 16 untuk startup, health, database terpisah dan binding loopback dalam project sementara. Container berbagi jaringan; restore dan recovery belum diuji.
- Backend menyediakan health/readiness yang tidak membocorkan data; frontend dapat berjalan dan menampilkan status koneksi melalui alur yang aman. Standar error, request ID dan structured logging/redaksi diterapkan pada jalur dasar.
- Siapkan fondasi respons/API client menurut [standar respons](docs/api-response-standard.md) sesuai cakupan F0; uji envelope/error dan request ID. Status lain, pagination dan batch dibuktikan pada slice yang menggunakannya.
- Instrumentasikan pengukuran request dasar dan propagasi korelasi sesuai [observability](docs/observability.md); buktikan di lingkungan lokal dan uji redaksi/akses. Exporter dan dashboard terpusat disiapkan sesuai kapasitas sebelum cutover, bukan asumsi selesai pada F0.
- Sediakan perintah yang terdokumentasi untuk menjalankan proyek, format/lint, typecheck, build dan tes dasar yang relevan. Tambahkan CI rewrite yang menjalankan pemeriksaan tanpa migrasi ke produksi dan tanpa mengganggu workflow legacy.
- **Bukti selesai:** instruksi yang telah dicoba, hasil perintah lokal dan CI, hasil health, serta bukti bahwa target DB adalah uji. Jika sebagian lingkungan belum tersedia, tulis yang belum diverifikasi dan jangan tandai F0 selesai. Setup ini tidak menggantikan slice bisnis.

## A0 — Login, sesi dan logout

- Putuskan model login, sesi dan siklus kredensial bersama pengguna sebelum menetapkan kontrak final. Buat alur end-to-end dengan akun dan data sintetis: formulir login → API → pemeriksaan kredensial → sesi → halaman terlindungi → logout.
- Identitas dan hak ditentukan di server. Lindungi halaman dan API; periksa password salah, pengguna atau sesi tidak sah/kedaluwarsa, logout, dan upaya akses tanpa sesi. Tidak ada password default universal atau secret fallback; batasi informasi error dan log.
- Tentukan dan uji penyimpanan/pengiriman sesi, perlindungan CSRF bila menggunakan cookie, kontrol brute force dan kebijakan pergantian/reset sesuai model yang disepakati. Jangan menetapkan pilihan teknis tersebut diam-diam sebagai keputusan pengguna.
- **Bukti selesai:** kontrak API, migrasi/fixture sintetis untuk akun uji, tes backend dan UI untuk alur berhasil dan gagal, hasil pemeriksaan serta instruksi menjalankan. Pengelolaan user/role dan cakupan tetap dilengkapi pada V0a; A0 tidak menyatakan bahwa seluruh otorisasi domain sudah selesai.

## V0 — kontrak dan validasi vertikal

- Putuskan bersama pengguna data minimum santri akademik, autentikasi serta peran/cakupan yang diperlukan untuk alur ini.
- Bangun alur minimum yang menyentuh penyimpanan uji, API, otorisasi server, frontend dan tes. Periksa akses silang yang ditolak dan akses sah untuk kedua kelompok.
- Tunjukkan keadaan kosong dan kesalahan, kontrak API, instruksi menjalankan, serta hasil pemeriksaan. Jika runtime atau database belum tersedia, catat keterbatasan dan jangan tandai selesai.
- Setelah alur sintetis berjalan, uji pemetaan subset data yang relevan secara aman; ini tidak menggantikan migrasi penuh pada V7.

## V1s — bukti minimum monitoring shadow

- Perlihatkan sumber/snapshot dan waktu terakhir diproses, jumlah event diterima/menunggu/berhasil/gagal, umur event tertua, percobaan, jenis event dan detail kesalahan yang aman. Bedakan cakupan event yang **belum ditangkap** dari event yang sudah berhasil.
- Untuk alur yang punya aturan pembanding, tampilkan hasil cocok, berbeda, belum dibandingkan atau perbedaan yang disepakati. Tidak menandai hasil cocok hanya karena API mengembalikan sukses.
- Uji akses admin/penolakan akses, event gagal dan retry, backlog/lag, duplikasi, idempotensi serta isolasi database dan integrasi luar. Gunakan data sintetis dan hindari PII.
- Bukti selesai menyertakan event uji end-to-end dari sumber sampai tampilan, kontrak, hasil pengujian serta cakupan yang belum tersedia. Dashboard saja tidak membuktikan kesiapan cutover atau kelengkapan sinkronisasi.

## V6c — hasil yang harus ditelusuri

- **Survei:** pengelolaan periode bersama dauroh/template, pengisian oleh responden yang berwenang, statistik/komentar dan ekspor; migrasi respons dan lampiran yang dapat dibuktikan. Uji template dan perbedaan rumus serta hak akses.
- **Dauroh:** tracking, pencarian, upload dan penggantian video dengan alur terputus/retry yang aman; rekonsiliasi metadata serta file Drive dan cakupan putra/putri.
- **Kepengurusan:** pengelolaan jenis dan periode terpisah dari survei/dauroh, penugasan ketua dan anggota, serta histori per periode dengan cakupan dan audit.
- Ketiganya dirinci menjadi slice vertikal saat dikerjakan. Rujukan perilaku, risiko migrasi, kandidat model dan penerimaan ada di [analisis domain](docs/legacy-survey-dauroh-leadership.md); data dan konsumen legacy tetap perlu diverifikasi, dan keputusan terbuka tidak boleh ditebak.

## Gerbang sebelum pindah

Seluruh fitur dan riwayat **dalam cakupan yang telah disepakati** tersedia dan diuji; keputusan untuk kemampuan yang masih terbuka sudah dibuat; konsumen integrasi siap; data direkonsiliasi; UAT, keamanan dan performa diuji; backup/restore serta rollback setelah sistem baru menerima penulisan telah dilatih. Pengguna menyepakati jendela downtime dan keputusan perpindahan. Keberhasilan shadow sendiri bukan bukti bahwa data atau fitur sudah lengkap.
