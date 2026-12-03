# Rancangan audit aktivitas pengguna

Status: **rancangan menyeluruh**; penelusuran metadata untuk sumber yang sudah tersedia diimplementasikan sebagian pada [V0e backend](v0e-backend.md). Pengguna meminta seluruh aktivitas terkait user dapat dicatat. Audit ini adalah rekam kejadian yang dapat ditelusuri; log teknis dan shadow memiliki tujuan, hak akses dan retensi berbeda. Aktivitas dipetakan per endpoint dan aksi bisnis, termasuk akses sensitif; detail seperti pencatatan klik, IP dan lama penyimpanan masih memerlukan kebijakan. Jangan mengklaim ada audit lengkap sebelum cakupan dan ketahanannya diuji.

## Bukti legacy

- [`createAbsences`](../../src/features/attandence/attandence.service.ts) menulis ID pengajar ke `filledByTeacherId`; itu bukan catatan semua aktivitas user dan tidak otomatis mengidentifikasi user pada tiap kejadian.
- Pada [`updateAbsences`](../../src/features/attandence/attandence.service.ts), event shadow berisi `userId: 'system'`; [action](../../src/features/attandence/action.ts) tidak meneruskan actor. Sumber identitas perubahan tidak dapat dipulihkan dari event itu saja. Tidak semua perubahan memiliki event shadow.
- [`getClassAbsences`](../../src/features/attandence/attandence.service.ts) menulis sampel dan hasil absensi beserta identitas ke console. Ada jalur [action](../../src/features/attandence/action.ts) dan [query client](../../src/features/attandence/query.ts); aktivasi dan tujuan log deployment belum diverifikasi. Jangan menyalin detail ini ke logger baru.
- [`logger`](../../src/lib/logger.ts) mengirim error ke Telegram saat konfigurasi non-development; apakah layanan aktif, siapa penerima dan apakah error berisi data sensitif tidak dibuktikan oleh pembacaan kode. Audit event bukan pengganti pengamanan log tersebut.
- Tidak ditemukan model audit umum pada `schema.prisma` yang diperiksa; beberapa model mempunyai actor/waktu atau catatan shadow. Jangan membuat riwayat aktivitas lama secara fiktif: simpan event lama yang ada dengan asal, batas kelengkapan dan actor tidak diketahui bila memang tidak tersedia.

## Jenis kejadian minimum

| Kategori | Contoh wajib dicatat | Hasil |
|---|---|---|
| Identitas dan sesi | Login berhasil/gagal, logout, sesi ditolak/revokasi, reset dan perubahan kredensial; kegagalan tanpa user yang dapat dipercaya tidak diberi actor palsu. | Berhasil/ditolak/gagal; jangan simpan password, token atau username mentah yang belum diverifikasi sebagai identitas actor. |
| Akses dan administrasi | Pembuatan/nonaktif user, perubahan role, permission dan cakupan, akses ditolak, perubahan konfigurasi, penggunaan dan ekspor audit. | Actor, jenis perubahan, target dan hasil; jangan simpan credential. |
| Aksi bisnis | Buat/ubah/nonaktif data akademik, jadwal, pasangan pengganti, submit/koreksi absensi, ujian/nilai, izin, kunjungan UKS/keamanan, impor/ekspor/pengiriman dan operasi berpengaruh lain. | Actor, target, waktu, hasil dan perubahan aman yang relevan. Batch memiliki operation ID dan hubungan ke item agar item yang benar-benar berubah dapat ditelusuri. |
| Membaca dan menggunakan data | Akses detail UKS, ekspor/unduh dan pencarian/baca yang ditetapkan dalam katalog akses. Catat permintaan berhasil dan ditolak; akses audit sendiri wajib tercatat. | Metadata akses minimal; jangan salin data yang dibaca. Cakupan semua baca dan navigasi UI ditentukan eksplisit agar tidak ada celah tersembunyi atau klaim semua klik telah tercatat. |
| Otomasi | Worker, integrasi dan migrasi yang bertindak atas nama user atau sistem. | `actor_kind` dan service actor yang sebenarnya, `initiator_user_id` bila terbukti, correlation dan provenance; jangan gunakan `system` untuk menutupi actor user yang tersedia. |

Setiap slice memiliki katalog action, actor, resource, outcome, apakah akses baca dicatat, titik pencatatan, risiko dan tes. Periksa frontend, API, job dan integrasi; daftar ini tidak bergantung pada nama halaman. Untuk kebutuhan interpretasi “semua aktivitas”, inventaris juga harus mengidentifikasi navigasi/klik yang belum tercatat; apakah merekam tiap klik dan field teknis perangkat perlu diputuskan, bukan diam-diam diasumsikan.

## Tabel usulan

`audit_events` (semua nama/tipe draft):

| Kolom | Aturan |
|---|---|
| `event_id uuid`, `occurred_at timestamptz`, `recorded_at timestamptz` | ID unik, instant UTC; tampilan Jakarta. Waktu kejadian dan waktu penyimpanan dibedakan; urutan tidak disimpulkan hanya dari timestamp. |
| `actor_kind`, `actor_user_id`, `service_actor`, `initiator_user_id` | User dari sesi server terverifikasi; service/anonymous dinyatakan eksplisit. Kolom user null jika tidak diketahui; jangan percaya ID actor dari body. FK dan strategi penghapusan user menjaga riwayat, dengan snapshot minimal bila perlu. |
| `action`, `resource_type`, `resource_id`, `operation_id` | Kode action berversi stabil; referensi internal minimal. `operation_id` menghubungkan batch dan item tanpa menyalin body. Bulk harus menyatakan objek yang benar-benar berubah, bukan sekadar diminta. |
| `scope_group`, `scope_dormitory_id`, `outcome`, `reason_code` | Cakupan yang relevan dan hasil `success`, `denied`, `failure` atau kode lain yang didefinisikan; reason adalah kode aman, bukan pesan/error mentah. Scope null tidak otomatis berarti semua. |
| `request_id`, `source`, `schema_version` | Korelasi request/job/migrasi, jenis asal dan versi skema audit; request ID bukan bukti identitas. Idempotensi dan deduplikasi event harus mempertahankan kejadian yang berbeda. |
| `change_summary` | Objek JSON allowlist per action dengan nama field dan nilai lama/baru hanya bila diperlukan dan diperbolehkan. Field sensitif disembunyikan atau cukup nama field; ukuran dibatasi. Tidak boleh menyimpan keluhan/diagnosis, token, password, hash, body, kontak atau PII mentah. |

Audit tindakan atas catatan UKS hanya menyatakan bahwa akses/perubahan terjadi dan target yang diizinkan; tidak memasukkan isi keluhan. Akses metadata UKS dan ID rujukannya juga sensitif dan dibatasi secara terpisah. Tidak mengirimnya ke log teknis atau dashboard shadow.

## Atomisitas, keandalan dan akses

1. Untuk mutasi bisnis yang berhasil, tulis efek bisnis dan audit event dalam **transaksi database yang sama**; jika audit gagal, rollback mutasi dan beri error aman. Tulis event dari efek yang benar-benar disimpan. Jika satu batch memiliki item yang ditolak/di-skip, hasil item dan operasi harus dibedakan.
2. Peristiwa login gagal, otorisasi ditolak dan transaksi rollback tidak dapat mengandalkan transaksi bisnis yang dibatalkan. Gunakan jalur penulisan audit terpisah yang andal, membatasi laju dan volume; tentukan perilaku jika penyimpanan audit tidak tersedia. Untuk akses detail UKS yang berhasil, rancangan harus memastikan event tercatat sebelum respons sensitif dilepas. Ketersediaan, antrean dan risiko kehilangan perlu diuji; jangan menjanjikan pencatatan tanpa celah selama outage.
3. Role aplikasi hanya bisa menambah event sesuai fungsi yang dibatasi, tidak mengubah/menghapusnya; akses baca audit harus diotorisasi server menurut role, putra/putri dan asrama, termasuk audit akses UKS. Admin operasional bukan otomatis admin audit atau berhak melihat metadata kesehatan. Database owner/superuser tetap berkuasa; append-only pada role aplikasi **bukan** bukti anti-tamper absolut. Evaluasi penyimpanan/backup terpisah dan deteksi perubahan untuk ancaman administrator.
4. Sediakan UI dan API daftar/detail bagi petugas berhak: filter rentang waktu, actor, aksi, outcome dan objek yang boleh diakses; pagination deterministik, batas rentang, audit atas tampilan/ekspor, empty/error state. Isi sensitif tidak diekspos melalui filter, ekspor atau log.
5. Rencanakan indeks sesuai pola filter dan volume terukur, misalnya `(occurred_at, event_id)` dan kandidat `(actor_user_id, occurred_at)` atau `(resource_type, resource_id, occurred_at)`. Validasi dengan `EXPLAIN`, ukuran dan beban tulis; jangan membuat semua indeks atau partisi sejak awal tanpa bukti. Retensi, penyimpanan arsip, penghapusan terotorisasi, kapasitas dan backup/restore menunggu kebijakan operasional.

## Penerimaan dan verifikasi

- Uji setiap action terdaftar untuk user yang berhak dan yang ditolak, termasuk user kedua kelompok dan akses silang. Identitas berasal dari server meski body berisi ID palsu.
- Paksa error penyimpanan audit dan rollback: tidak boleh ada mutasi bisnis berhasil tanpa event yang diwajibkan; uji terpisah event gagal/ditolak, kegagalan penyimpanan, retry dan duplikasi.
- Simulasikan batch yang hanya sebagian berubah, koreksi absensi, nilai, role dan akses UKS. Validasi perubahan dan actor, termasuk petugas pengganti, worker, migrasi dan actor lama yang tak diketahui.
- Pastikan pengguna yang tak berhak tidak dapat melihat atau mengekspor audit lintas scope maupun metadata UKS, dan bahwa akses audit tercatat. Uji bahwa secrets, keluhan dan PII tidak muncul di audit/log/shadow.
- Uji query berhalaman, beban dan pertumbuhan storage menggunakan data sintetis; uji backup dan restore di lingkungan terisolasi. Catat batas cakupan event, retensi dan kegagalan yang belum terbukti.
