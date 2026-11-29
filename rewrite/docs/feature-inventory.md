# Inventaris cakupan fitur

Ini peta awal dari audit, bukan bukti tiap fitur masih dipakai atau sudah tersedia di rewrite. Pengguna menetapkan fitur akademik lama dalam cakupan serta keamanan/UKS tersedia sebelum pindah. Kolom keputusan yang belum jelas harus diselesaikan sebelum cutover, tanpa menghapus data atau fitur secara sepihak.

| Kelompok | Kapabilitas legacy atau kebutuhan baru | Arah rewrite | Slice |
|---|---|---|---|
| Fondasi pengembangan | Toolchain, frontend/backend, database uji, observability dan CI | Setup baru yang dapat dijalankan dan diverifikasi tanpa produksi | F0 |
| Identitas dan akses | Login, sesi, logout, user, role, permission, cakupan | Dipertahankan dan diamankan; pemisahan putra/putri | A0/V0/V0a |
| Audit aktivitas pengguna | Legacy punya catatan actor parsial dan shadow event, belum terbukti sebagai audit lengkap | Audit aktivitas lintas fitur, akses sensitif dan UI penelusuran sesuai hak | A0/V0a/V0e dan setiap slice |
| Santri akademik | Cari/detail, identitas minimum, asrama/fan/kelas, status, riwayat dan pemindahan | Dipertahankan dalam batas akademik; sumber identitas dan beberapa transisi terbuka | V0/V0b/V0c |
| Struktur akademik | Asrama, fan, kelas, mata pelajaran, SKS, slot dan jadwal | Dipertahankan; versi dan histori harus direkonsiliasi | V0c/V5 |
| Pengajar | Akun, asrama, jadwal, wali kelas, status aktif | Dipertahankan dalam cakupan akademik | V0d/V2 |
| Absensi | Kehadiran santri dan pengajar, deteksi, koreksi dan validasi | Dipertahankan; aturan dan hak baru diuji | V1/V2 |
| Pengganti | Penugasan harian/massal dan riwayat | Mekanisme baru pasangan satu banding satu otomatis; nasib mode lama ditentukan per kebutuhan | V2/V6c |
| Izin dan keamanan | Izin belajar; keluar, kembali dan alasan | Alur baru dengan waktu aktual dan hubungan izin yang jelas | V3 |
| UKS | Kunjungan, keluhan, inap, pilihan awal izin saat absensi | Fitur baru; hak dan periode izin perlu keputusan | V4 |
| Evaluasi dan laporan | Pendaftaran tes, nilai, target, dashboard, PDF/ZIP dan pengiriman | Dipertahankan yang relevan; rumus dan penerima perlu diverifikasi | V5/V6a |
| Integrasi | API v1/v2, identitas eksternal, WhatsApp, Telegram, Google Drive, ekspor/impor | Inventaris konsumen dan kontrak; jangan hentikan tanpa keputusan | V6b |
| Survei, dauroh dan kepengurusan | Periode/template/respons/statistik, tracking/upload video, ketua/anggota per periode | Jadi acuan rewrite; detail akses responden, penyimpanan file dan batas cakupan perlu dipastikan tanpa menghapus fitur diam-diam. Lihat [analisis](legacy-survey-dauroh-leadership.md). | V6c |
| Kependudukan dan kamar | Profil wilayah dan kamar/asrama hunian | Fitur pengelolaan di luar cakupan baru; kebijakan arsip/akses lama terbuka | V7 |
| Riwayat dan perpindahan | Riwayat akademik dan data dari database/arsip lama | Seluruh riwayat dalam cakupan tersedia dan direkonsiliasi sebelum pindah | V7 |
| Shadow dan monitoring | Outbox/event legacy parsial; replay dan pemantauan belum tersedia | Percontohan end-to-end serta pemantauan hak/cakupan; cakupan diperluas bertahap | V1/V1s/V7 |

Sebelum implementasi suatu kelompok, rinci aktor, use case, dependensi, data, integrasi, hak dan penerimaan dalam dokumen yang terkait slice. Setelah pengguna memutuskan, perbarui baris ini dan `decisions.md`; jangan menandai implementasi selesai hanya karena arah tercatat.
