# Standar implementasi, API dan logging

## Prinsip

- Implementasikan vertical slice sesuai [backlog](../BACKLOG.md). Cari referensi legacy hanya untuk memahami perilaku, lalu cocokkan dengan keputusan yang berlaku.
- Backend: Rust aman secara tipe, `Result` untuk kegagalan yang diharapkan; hindari `unwrap` pada input/IO runtime. Validasi input dan otorisasi pada setiap batas server; transaksi untuk perubahan yang harus atomik. Query terparameterisasi, tidak ada N+1 yang disengaja tanpa alasan terukur. Ukur sebelum menambah cache/indeks.
- Frontend: TypeScript dengan tipe yang relevan, routing dengan `react-router` (`GuestRoute`/`ProtectedRoute`), App Shell area terlindungi dengan `shadcn/ui` `Sidebar`, serta formulir tervalidasi menggunakan `react-hook-form` + `zod` yang sesuai tipe kontrak OpenAPI (`api.generated.ts`). Error dan keadaan kosong terlihat, navigasi keyboard, layout mobile, pembatalan/penanganan permintaan tertunda. Cakupan akses UI tidak menggantikan pemeriksaan backend.
- API: ikuti [standar respons](api-response-standard.md), [kontrak endpoint](api-contract.md) dan [OpenAPI](openapi.md): setiap perubahan endpoint backend wajib menyinkronkan YAML, tipe frontend generated dan tes kontrak pada perubahan yang sama. Status HTTP sesuai hasil, error stabil dan aman dengan request ID, validasi batas ukuran dan pagination. Jangan mengirim stack trace, query mentah atau kredensial ke client. Perubahan breaking harus disertai strategi konsumen dan tes kontrak.
- Simpan waktu kejadian sebagai timestamp dengan zona eksplisit; tanggal operasional sebagai tanggal dengan aturan Asia/Jakarta yang terdokumentasi. Jangan mengonversi field lama berdasarkan nama saja.

## Logging wajib

Kontrak rinci dan persyaratan metrics, trace, propagasi, limits, dashboard, alarm dan pengujian ada di [observability](observability.md). Standar tersebut berlaku pada API, worker, shadow dan frontend sesuai relevansi; audit aktivitas memiliki ketahanan dan hak yang terpisah.

Gunakan structured logs pada batas request, operasi penting dan kegagalan; propagasikan trace context atau span link yang aman melintasi API, worker dan shadow. `request_id`, `trace_id`, `span_id` dan `event_id` memiliki fungsi berbeda, bukan harus bernilai sama. Setiap peristiwa operasional yang relevan memiliki timestamp UTC, level, service/environment, event name, correlation/request ID bila tersedia, outcome, durasi dan kode error aman bila tersedia. Untuk HTTP, catat metode, nama route template dan status; jangan log query string atau body mentah. Gunakan event ID shadow yang tidak mengandung data pribadi. Logger harus memiliki tingkat log terkonfigurasi dan menghindari log duplikat per lapisan.

**Dilarang** mencatat password, token, cookie, authorization header, secret, hash password, dump, body lengkap, keluhan/diagnosis UKS, kontak dan identitas santri tanpa kebutuhan yang disetujui. Identitas teknis internal hanya bila diperlukan untuk pelacakan yang diizinkan; jangan jadikan data sensitif label metrik. Redaksi diterapkan sebelum output dan diuji. Trace ID bukan credential. Error internal terinci hanya di kanal terbatas setelah redaksi.

Audit aktivitas adalah catatan terpisah dari debug log dan diperlukan untuk aktivitas pengguna. Perubahan bisnis berhasil dan auditnya wajib atomik; permintaan gagal/ditolak serta akses data sensitif memerlukan jalur audit tersendiri. Jenis kejadian, aktor, kolom, perlindungan, tampilan dan kondisi gagal dijabarkan di [audit aktivitas](activity-audit-design.md). Retensi, akses operator dan kebijakan detail masih perlu keputusan; jangan menjanjikan kepatuhan tertentu.

## Konfigurasi dan versi

Konfigurasi melalui environment terdokumentasi dengan contoh tanpa nilai nyata; validasi wajib saat startup. Kegagalan secret wajib harus fail closed. Pin versi/toolchain dalam lock/config proyek saat implementasi. Jangan masukkan credential ke repo, fixture, dump, output CLI, laporan atau screenshot. Jangan log seluruh environment.
