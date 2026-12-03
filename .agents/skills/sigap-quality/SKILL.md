---
name: sigap-quality
description: Memverifikasi kualitas, logging, keamanan dan penyelesaian perubahan rewrite SIGAP berdasarkan risiko dan bukti yang tersedia.
---

# Verifikasi SIGAP

Baca `rewrite/docs/engineering.md`, `rewrite/docs/product-and-security.md` dan `rewrite/docs/verification.md`; untuk API dan telemetry baca `api-response-standard.md`, `observability.md`, `activity-audit-design.md` dan `access-matrix.md` sesuai relevansi. Pilih pemeriksaan yang relevan untuk perubahan: aturan, akses server lintas cakupan, transaksi/DB, API, UI, log, migrasi atau shadow. Gunakan data sintetis dan uji hasil nyata; jangan menambah tes yang hanya mencerminkan kode.

Periksa response/status/pagination bila relevan, structured logging/tracing/metrics dan redaksi, audit terpisah dari telemetry, akses lintas scope, tidak ada secret/PII, error aman, tidak ada side effect eksternal tak disengaja, serta konfigurasi tidak fallback ke produksi. Jalankan perintah yang tersedia sesuai lingkungan. Catat apa yang lulus, gagal atau tidak dapat dijalankan beserta penyebab; hanya tandai slice selesai jika definition of done dan bukti terpenuhi. Jangan mengubah produksi saat memverifikasi.

Periksa penempatan kode dan arah dependensi terhadap `architecture.md`, termasuk isi file, bukan hanya keberadaan folder. Periksa bahwa `main.rs`/`app.rs` tidak mengumpulkan tanggung jawab yang seharusnya menjadi modul, dan bahwa observability atau kode feature ditempatkan sesuai pemiliknya. Jika ada penyimpangan yang belum terselesaikan dalam cakupan slice, catat secara spesifik dan jangan tandai bagian itu selesai; tidak adanya folder kosong bukan penyimpangan.

Untuk fase dengan data legacy, verifikasi bukti migrasi bertahap: target pratinjau yang benar, preservasi data/mapping sebelumnya, hasil tes fixture dan rollback/retry, rekonsiliasi dan pengecualian, serta bukti data fase dapat digunakan. Bedakan uji sementara, pratinjau persisten dan kesiapan cutover; jika migrasi yang diwajibkan belum aman atau belum dijalankan, catat dengan jelas dan jangan menyatakan bagian migrasi selesai.

Untuk perubahan API, wajib periksa OpenAPI, tipe generated, daftar rute dan uji kontrak runtime untuk perilaku yang berubah sesuai `rewrite/docs/openapi.md`. Generator/typecheck saja tidak membuktikan kesesuaian server; identifikasi status dan operasi yang benar-benar diuji dan jangan tandai selesai jika belum sinkron.

Untuk transisi scope V0f, uji matriks role/override/kelompok/asrama, admin penuh terhadap asrama baru, grant dormant tidak aktif, delegasi dan revokasi bersamaan; rekonsiliasi per user/provenance sebelum dan sesudah migrasi. Kriteria lengkap ada di [V0f](../../../rewrite/docs/access-scope-transition.md); pisahkan pengujian otomatis yang lulus dari penerimaan pengguna yang belum selesai.
