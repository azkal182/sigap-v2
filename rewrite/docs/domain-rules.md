# Aturan domain dan skenario rewrite

Dokumen ini adalah peta persyaratan awal, bukan spesifikasi final. [Keputusan pengguna](decisions.md) mengungguli usulan. Untuk setiap alur, rumuskan state, siapa yang berwenang, waktu efektif, koreksi, riwayat, efek pada domain lain dan contoh uji sebelum implementasi. Perilaku legacy hanya bukti implementasi lama; jangan menyalin bug yang terindikasi tanpa keputusan.

| Domain | Sudah ditetapkan | Skenario dan keputusan yang masih diperlukan |
|---|---|---|
| Santri akademik | Sistem baru fokus akademik dan berelasi dengan asrama, fan, kelas; kependudukan dan kamar tidak dikelola. Santri baru menggunakan integrasi anggota eksternal legacy sebagai sumber identitas; tidak ada login santri. | Field minimum dan kegagalan sumber eksternal; santri baru/tanpa kelas; perubahan kelas/asrama, keluar, lulus, reaktivasi, koreksi dan pelestarian riwayat. Jangan samakan status pindah dan lulus tanpa keputusan. |
| Akses | Putra dan putri dipisah; pengguna tertentu bisa keduanya. | Matriks peran, akses asrama/kelas, override, pengguna nonaktif, API/integrasi dan akses langsung via ID; tentukan apa yang berubah ketika akses dicabut. |
| Jadwal | Akademik terhubung ke kelas dan pengajar. | Hari operasional, slot, libur, jadwal berlaku lintas tanggal, perubahan, takeover dan konflik; tentukan batas waktu lokal dan dampaknya pada catatan lama. |
| Pengajar pengganti | Tiap pengajar utama memiliki satu pengganti; satu pengganti untuk satu utama. Keduanya dapat membuka jadwal; hanya pengisi pertama dapat mengisi absensi. Pengganti hadir dan utama tidak hadir ketika pengganti mengisi. | Pengganti tidak tersedia/bentrok, koreksi setelah absensi terisi, perubahan pasangan dan pengajar lama tanpa pasangan. |
| Absensi | Pengajar perlu mencatat kehadiran dan petugas memvalidasi/memonitor sesuai hak. | Prioritas catatan aktual, izin belajar, cuti/UKS, pengganti, jadwal berubah, hari libur dan koreksi retrospektif. Catatan kosong tidak otomatis hadir tanpa keputusan. |
| Keluar–kembali | Keamanan mencatat waktu keluar dan kembali aktual; saat pengajar melakukan absensi, pilihan awal mengikuti izin selama santri berada di luar. | Pemetaan ke slot, pembatalan, keterlambatan atau pencatatan susulan; siapa dapat mengoreksi; keterkaitan dengan UKS; status di luar tidak berakhir hanya karena waktu rencana lewat. |
| UKS | Keluhan dan inap dapat dicatat; waktu masuk dan kembali ke kamar dicatat manual; saat pengajar melakukan absensi pada slot yang bersinggungan, pilihan awal mengikuti izin. Pengajar boleh mengubahnya sebelum menyimpan; koreksi waktu kunjungan tidak menulis ulang absensi yang telah tersimpan. Detail UKS hanya untuk petugas UKS dan admin dengan hak khusus. | Batas slot tepat pada awal/akhir, kunjungan lintas hari atau di luar jam, kunjungan berulang dan hak/kewenangan koreksi. Jangan menganggap setiap kunjungan pasti menginap. |
| Evaluasi | Progres dan riwayat akademik dalam cakupan tersedia sebelum pindah. | Tes selesai vs lulus, nilai minimum, percobaan berulang, SKS berversi dan hasil historis. Verifikasi sumber nilai per santri, bukan nilai peserta lain. |
| Laporan | Kemampuan akademik yang disepakati, termasuk riwayat, harus tersedia. | Definisi agregat dan periode, tampilan saat data belum lengkap, ekspor dan pengiriman, batas akses, perbandingan hasil lama/baru. |

## Kasus penerimaan lintas domain

- Akses langsung melalui ID santri lintas putra/putri ditolak; akses kedua kelompok hanya untuk actor yang memiliki cakupan tersebut, termasuk pada laporan dan background job.
- Pengajar utama dan pengganti dapat membuka jadwal, tetapi hanya pengisi pertama yang dapat mengisi absensi; pengganti tercatat hadir dan utama tidak hadir jika pengganti yang mengisi. Uji dua permintaan bersamaan agar aturan pengisi pertama tetap konsisten. Pengguna menyatakan bentrok tidak mungkin; cara menangani data yang tidak memenuhi asumsi tersebut dan koreksi masih perlu keputusan. Perubahan pasangan setelah kejadian tidak menulis ulang sejarah.
- Saat pengajar membuka absensi, pilihan awal mengikuti izin UKS selama periode kunjungan dan slot yang bersinggungan; tidak otomatis menyimpan absensi. Uji kunjungan lintas tengah malam dan pastikan keluhan tidak terlihat oleh pengajar tanpa hak.
- Santri yang keluar tetap belum tercatat kembali sampai peristiwa kembali aktual dicatat; waktu perkiraan bukan bukti kepulangan.
- Riwayat lama yang tidak membuktikan kepulangan atau kunjungan UKS dipertahankan sebagai data historis dengan ketidakpastian, bukan diubah menjadi fakta baru.

Skenario tersebut adalah sasaran uji, bukan bukti bahwa implementasi sudah tersedia. Rincian status, pesan dan aturan transisi ditentukan sesuai keputusan yang masih terbuka.
