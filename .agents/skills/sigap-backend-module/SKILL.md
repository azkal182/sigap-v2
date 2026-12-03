---
name: sigap-backend-module
description: Merancang atau mengubah modul backend Rust SIGAP, dari aturan domain dan otorisasi hingga transaksi, API dan pengujian yang relevan.
---

# Modul backend SIGAP

Baca `rewrite/docs/decisions.md`, `architecture.md`, `engineering.md`, `api-response-standard.md`, `observability.md`, `access-matrix.md`, dan backlog slice terkait. Gunakan `sigap-legacy-analysis` saat perlu menelusuri legacy dan `sigap-api-contract` untuk kontrak API; jangan mengasumsikan stack atau folder yang belum ada sudah berjalan.

Sebelum implementasi, petakan setiap tanggung jawab ke lokasi di `architecture.md` dan periksa file aktual. Pertahankan `main.rs` untuk bootstrap, `app.rs` untuk perakitan, dan `config.rs` untuk konfigurasi; letakkan logging, tracing dan metrics yang memang dibutuhkan di `shared/observability`, serta kode domain pada modul pemilik sesuai batas yang disepakati. Pindahkan kode yang salah tempat bila termasuk cakupan pekerjaan, tanpa mengubah perilaku; jangan membuat folder kosong atau lapisan passthrough. Jika ada alasan konkret untuk berbeda, dokumentasikan dan selaraskan arsitektur, bukan diam-diam menyimpang.

1. Tentukan aktor, use case, batas domain, input/output, permission putra/putri dan asrama, serta aturan yang telah disetujui. Pisahkan hal yang perlu keputusan.
2. Tentukan data dan invariant, identitas, waktu Jakarta, transaksi dan concurrency. Buat atau ubah migrasi berversi bila dibutuhkan; periksa dampak data lama dan rollback. Gunakan DB uji terisolasi.
3. Implementasikan validasi pada batas, use case, query terparameterisasi, dan handler/API sesuai tanggung jawab `architecture.md`; hindari lapisan passthrough. Aktor berasal dari autentikasi server, bukan input client.
4. Terapkan batas domain/application/infrastructure/transport; response mengikuti standar. Tambahkan log/trace/metrics dan audit sesuai risiko, tanpa data sensitif dan dengan isolasi side effect. Verifikasi aturan, otorisasi silang, transaksi dan kegagalan yang relevan, lalu perbarui kontrak dan status berdasarkan bukti.

Setiap fase backend dengan data legacy harus mencakup atau secara eksplisit mencatat pekerjaan pemetaan, uji migrasi terisolasi, dan migrasi tambahan ke pratinjau lokal persisten yang diotorisasi. Gunakan `sigap-data-safety`; pertahankan data dan UUID yang telah ada, hindari importer awal pada target terisi, serta catat pengecualian dan bukti tanpa data pribadi. Tidak ada data legacy untuk fitur baru adalah alasan yang dicatat, bukan alasan membuat data fiktif sebagai migrasi.

Setiap penambahan/perubahan/penghapusan API wajib disertai perubahan `rewrite/openapi/openapi.yaml`, regenerasi tipe frontend, pemeriksaan kesesuaian rute dan uji respons runtime terkait dalam perubahan yang sama, bahkan untuk tugas backend saja. Ikuti `sigap-api-contract` dan `rewrite/docs/openapi.md`; jangan menyatakan selesai jika kontrak atau bukti sinkronisasi tertinggal.

Urutan ini panduan; sesuaikan dengan perubahan kecil. Jangan menandai vertical slice selesai jika UI, integrasi atau pengujian yang diminta belum ada.

Saat menyentuh role atau scope, gunakan keputusan target [V0f](../../../rewrite/docs/access-scope-transition.md): role hanya permission; kelompok/asrama pada akun; cakupan penuh eksplisit mencakup asrama baru, tanpa bypass permission/UKS. Backend dan frontend memakai scope akun; penerimaan vertikal masih memerlukan pengujian pengguna. Periksa query domain, delegasi, sesi, audit, importer dan konsumen sebelum mengubah aturan.
