# Verifikasi dan penyelesaian kerja

## Uji berdasarkan risiko

Gunakan fixture sintetis. Uji aturan domain, waktu dan batas status; integrasi API + PostgreSQL untuk transaksi, constraint dan concurrency; role/cakupan putra–putri/asrama termasuk akses silang; kontrak dan error API; frontend untuk alur pengguna termasuk loading/empty/error; migrasi/rekonsiliasi dan idempotensi/shadow untuk perubahan yang menyentuhnya. Perilaku baru UKS tidak bisa divalidasi hanya dengan membandingkan legacy. Jangan menulis tes yang hanya menyalin detail implementasi atau mengklaim tes lengkap dari unit test semata.

Untuk fase dengan data legacy, verifikasi juga migrasi bertahap: uji fixture dan kegagalan/rollback pada DB terpisah, identitas dan keamanan target pratinjau persisten, preservasi UUID/data yang ada, rekonsiliasi jumlah/FK/nilai yang relevan, pengecualian serta akses hasil melalui alur fase. Catat apakah migrasi benar-benar dijalankan, tidak berlaku, atau masih terhalang; bedakan pratinjau lokal dari kesiapan produksi.

Setiap perubahan API wajib menyertakan dan menguji [OpenAPI, tipe generated, inventaris rute dan respons runtime](openapi.md). Catat operasi/status yang benar-benar diuji; pemeriksaan generator atau inventaris rute saja tidak membuktikan seluruh server sesuai kontrak.

Gunakan [matriks akses](access-matrix.md) dan uji logging, tracing, metrics, redaksi, kegagalan exporter serta health sesuai [observability](observability.md). Pastikan audit mutasi diuji terpisah dari pengiriman telemetry yang boleh mengalami kehilangan.

Untuk API, uji envelope, status/header, empty/pagination, 204, validasi, otorisasi, retry idempotent dan pengecualian file/batch sesuai [standar respons](api-response-standard.md) jika relevan pada slice.

Saat backend tersedia jalankan formatter, lint dan tes yang berlaku (`cargo fmt --check`, `cargo clippy`, `cargo test` dengan konfigurasi proyek). Saat frontend tersedia jalankan typecheck, lint, tes dan build yang disediakan proyek. Gunakan database test khusus; tidak ada default ke produksi. Jalankan hanya pemeriksaan relevan, kemudian perluas jika ada risiko/temuan baru. Perintah pasti dan dependensi diperbarui saat proyek ada.

## Definition of done

1. Alur slice yang diminta dapat digunakan melalui UI dan API dengan penyimpanan/otorisasi yang relevan; aturan terbuka tidak diam-diam diasumsikan.
2. Pemeriksaan yang relevan lulus, atau keterbatasan dinyatakan dan item tidak ditandai selesai. Bukti menyebut perintah, hasil dan lingkungan yang relevan.
3. Kontrak, migrasi, hak akses, efek samping, log dan penanganan error ditinjau sesuai risiko. Perubahan breaking/integrasi didokumentasikan.
4. `STATUS.md`, backlog dan keputusan yang berubah diperbarui berdasarkan bukti aktual; perubahan pengguna lain tetap utuh.
5. Tidak ada credential/PII yang sengaja masuk repo, fixture, log atau laporan. Build dan CI rewrite tidak menulis ke DB produksi; deployment tidak dilakukan tanpa instruksi.

Sebelum cutover lakukan UAT, verifikasi seluruh fitur/riwayat yang disepakati, rekonsiliasi data, uji beban berbasis baseline, backup/restore, integrasi serta rollback setelah sistem baru menerima write. Syarat lulus numerik ditetapkan setelah baseline dan kebutuhan pengguna tersedia.
