# Standar logging, tracing, metrics dan observability

Status: **standar implementasi**. F0 menyediakan log request, korelasi traceparent versi 00 dan metrics agregat terlindungi; belum ada tracer/exporter span, collector, dashboard atau angka kapasitas. Bukti dan batas ada di [panduan F0](f0-development.md). Tujuannya menjawab apakah layanan sehat, apa yang gagal, di mana lambat dan apakah shadow mencakup perubahan. [Audit aktivitas](activity-audit-design.md) adalah catatan terpisah, bukan pengganti log/metric/trace.

## Arsitektur minimum untuk server terbatas

Backend dan worker menghasilkan structured JSON ke stdout/stderr; pengelola proses mengatur pengumpulan, rotasi dan batas penyimpanan. Backend mengekspos metrics internal terlindungi untuk collector jika dipakai; tracing diekspor asynchronous ke collector yang dikonfigurasi, jika kapasitas memungkinkan. Collector/dashboard/penyimpanan boleh berada terpisah; **tidak wajib memasang stack besar pada server aplikasi**. F0 minimal harus membuktikan log terstruktur, correlation, liveness/readiness, pengukuran request dan redaksi lokal; pengumpulan terpusat dan alarm harus disiapkan sebelum cutover berdasarkan kapasitas dan kebutuhan operator. Tidak ada vendor/port/retensi atau SLO yang dianggap disetujui.

Pengiriman telemetry memiliki batas queue/memory dan timeout, tidak membuat transaksi bisnis menunggu exporter atau memblokir shutdown tanpa batas. Counter kehilangan telemetry dan health exporter harus terlihat. Pengecualian: event audit mutasi merupakan data bisnis wajib yang ditulis atomik menurut desain audit; jangan memakai jalur telemetry lossy untuk audit. Kegagalan telemetry tidak boleh menghentikan sistem kecuali kebijakan audit yang terpisah mensyaratkan gagal tertutup. Jangan membuka metrics/traces ke publik; batasi jaringan, service identity dan hak baca.

## Logging: kontrak event

Setiap event diserialisasi JSON satu baris, UTC RFC 3339. Field baku:

| Field | Aturan |
|---|---|
| `timestamp`, `level`, `service`, `environment`, `version` | Waktu UTC; nama service/environment dan versi rilis dari konfigurasi, bukan secret. |
| `event`, `message` | Kode rendah kardinalitas `domain.operation.outcome`, misalnya `attendance.submit.completed`; pesan singkat tanpa data user. |
| `trace_id`, `span_id`, `request_id` | Ada jika konteks tersedia; nullable untuk startup/job independen. ID hanya korelasi, bukan autentikasi dan tidak menjadi label metric. |
| `outcome`, `duration_ms`, `error_code` | Hasil dan durasi numerik; kode kesalahan stabil dan aman. Tidak kirim stack/query mentah ke klien. |
| `http_method`, `http_route`, `http_status` | Hanya pada request; route template seperti `/api/v1/students/{id}`, bukan URL aktual atau query string. |
| `operation`, `dependency` | Nama bounded dari katalog; jangan mengisi ID, nama, NIS, keluhan atau isi body. |

`INFO`: proses mulai/berhenti, request completion dan operasi signifikan yang aman; `WARN`: kondisi bisa pulih/penolakan yang memang perlu analisis, hindari mencatat setiap validasi dua kali; `ERROR`: kegagalan operasional tak tertangani di boundary, sekali dengan kode aman; `DEBUG`: diagnostik nonproduksi/terkontrol, redaksi yang sama. Satu request selesai menghasilkan satu event ringkasan, error tidak diulang pada semua lapisan. Batasi ukuran field/event; jangan log body, query string, headers, cookies, URL bertoken, SQL dengan parameter, environment, kredensial, hash, NIS, kontak, daftar santri atau keluhan/diagnosis UKS. Debug tidak mendapat pengecualian.

## Tracing dan korelasi

Gunakan format propagasi `traceparent`/`tracestate` W3C bila library dipilih mendukungnya. Validasi input, batasi ukuran dan perlakukan context masuk dari luar sebagai tidak tepercaya; jangan gunakan trace untuk menentukan user/scope. Buat span server di boundary, span use case, DB operation dan outgoing HTTP/job yang relevan. Nama span berasal dari operasi atau route template, bukan ID/nama/query mentah. Set atribut bounded: service, operation, hasil dan kategori dependency; dilarang merekam body, bind parameter SQL, URL penuh, token, identitas santri atau informasi kesehatan. Error span memuat kode aman.

Bedakan `request_id` per request, `trace_id` untuk rangkaian panggilan, `span_id` per operasi, `event_id` untuk idempotensi shadow dan `operation_id` audit. ID-id ini tidak harus identik. Propagasikan context yang aman pada job/outbox secara eksplisit dan gunakan parent atau span link sesuai semantik async; pengulangan membuat span baru dengan event ID yang sama. Jangan memasukkan PII ke baggage; baggage dari client dibuang atau allowlist sangat terbatas. Pada frontend tampilkan request ID ketika ada error, tanpa membuka detail server; browser tracing opsional dan harus menjalani redaksi serta batas resource yang sama.

Sampling trace harus konfigurabel dan bounded; mulai dengan sampling rendah sesuai hasil uji, pertahankan visibility error bila mekanisme mendukung. Jangan berjanji semua error terekam saat head sampling membuang trace; metrik/error log tetap memberi hitungan. Sampling, ukuran queue, storage dan overhead ditetapkan berdasarkan benchmark, bukan angka rekaan.

## Katalog metrics minimum

Nama di bawah adalah kontrak usulan; gunakan satu library/format dan satuan konsisten. Counters hanya naik, histogram menggunakan bucket tetap/terdokumentasi, gauges menunjukkan nilai saat ini. Jenis, label yang diizinkan dan sumber didefinisikan saat implementasi. Tidak boleh memakai user/student/teacher ID, NIS, request/trace/event ID, URL nyata, error message, tanggal bebas atau keluhan sebagai label: kardinalitas dan kebocoran akan meningkat.

| Metrik usulan | Jenis / label bounded | Tujuan |
|---|---|---|
| `http_server_requests_total` | counter: `method`, `route_template`, `status_class` | Traffic dan proporsi error 4xx/5xx; `route_template` hanya dari router, unknown digabung. |
| `http_server_request_duration_seconds` | histogram: `method`, `route_template` | Latensi p50/p95/p99 secara agregat; validasi bucket terhadap baseline. |
| `app_db_pool_connections` | gauge: `state` terbatas | Koneksi aktif/idle dan tekanan pool; bedakan maksimum konfigurasi. |
| `app_db_operation_duration_seconds` | histogram: `operation`, `outcome` dari enum | Latensi query terkelompok tanpa SQL atau parameter; status error bounded. |
| `app_dependency_requests_total`, `app_dependency_duration_seconds` | counter/histogram: `dependency`, `operation`, `outcome` dari enum | Kesehatan integrasi anggota/Drive/pengiriman; tidak mengungkap tujuan atau payload. |
| `app_auth_events_total` | counter: `event`, `outcome` dari enum | Kegagalan login/penolakan agregat; bukan audit per user. |
| `app_audit_write_failures_total` | counter: `operation_class` dari enum | Kegagalan menulis event audit; hitungan bukan bukti event audit tersimpan. |
| `app_shadow_events_total` | counter: `event_type`, `outcome` dari katalog bounded | Keberhasilan, gagal, retry, mismatch dan alasan terklasifikasi tanpa payload. |
| `app_shadow_pending`, `app_shadow_oldest_pending_seconds` | gauge: `event_type` | Backlog dan umur event; jangan hitung umur saat kosong sebagai error. |
| `app_shadow_coverage` | gauge: `domain`, `coverage_state` bounded | Cakupan instrumentasi/reconciliation dari inventaris, bukan sukses delivery semata. Definisi numerator/denominator dan snapshot wajib terdokumentasi; gunakan status unknown jika tak terukur. |
| process CPU, resident memory, restart, disk dan DB connection saturation | metrik proses/host collector sesuai platform | Identifikasi batas CPU/RAM/storage; tidak menganggap metrik host otomatis tersedia di aplikasi. |

## Monitoring, alarm dan operasional

Dashboard operator minimal: availability/liveness/readiness; traffic, error rate dan latensi route; penggunaan CPU/RAM/disk, pool/latensi DB; dependency timeout/error; queue shadow, lag, mismatch dan **coverage yang belum diketahui**; kesehatan audit/exporter. Dashboard shadow yang dapat diakses pengguna berwenang terpisah dari dashboard infrastruktur dan hanya menunjukkan data tersanitasi. Filter dan akses mengikuti [matriks akses](access-matrix.md).

Definisikan alarm dengan signal, sumber, jendela waktu, threshold, durasi, severity, penerima, tindakan awal dan tautan runbook. Kandidat: readiness gagal terus, kenaikan 5xx/latensi, disk hampir penuh, pool DB jenuh, audit tidak dapat ditulis, shadow gagal/tertahan dan mismatch. Threshold, SLA/SLO, retensi dan saluran ditentukan setelah baseline dan kapasitas diketahui; jangan mengirim notifikasi eksternal saat uji tanpa konfigurasi terisolasi. Runbook menjelaskan cara mengecek dashboard/log berdasarkan request ID, memeriksa dependency dan eskalasi; tidak meminta operator membuka data kesehatan untuk debugging.

## Verifikasi per slice

1. Test event request berhasil/gagal/ditolak dan korelasi async; pastikan actor audit benar dan trace bukan otorisasi. Uji spoofed/malformed `traceparent`, ID terlalu panjang dan context hilang.
2. Gunakan fixture sintetis berisi marker password/token/NIS/keluhan untuk memverifikasi redaksi seluruh log, span, metric labels, response dan error exporter; marker tidak boleh muncul. Audit mengikuti aturan privasinya sendiri.
3. Uji route template, unit histogram, label bounded, tidak ada ID di label, counter tidak double count dan queue overflow/exporter down; hitung dropped telemetry, pastikan bisnis tidak macet dan audit mutasi tetap atomik.
4. Uji health hidup dan dependency gagal, kontrol akses endpoint metric/dashboard, shadow retry/mismatch/unknown coverage dan sanitasi frontend. Test dengan data uji; bukan produksi.
5. Ukur overhead, baseline p50/p95, CPU, RAM, disk dan ukuran data pada beban representatif; dokumenkan konfigurasi sampling/retensi dan tradeoff. Tidak menandai observability lengkap hanya karena dashboard atau endpoint ada.
