# Produk, UX dan keamanan

## Alur dan desain

Utamakan tugas menurut peran: pengajar melihat jadwal dan mengisi absensi; pengurus melihat kelas/fan/asrama akademik; keamanan melihat santri yang belum tercatat kembali; UKS mengelola kunjungan dan inap; akademik memantau ujian serta laporan. Pencarian nama/NIS/ID anggota mematuhi cakupan. Hindari memaksa pengguna menelusuri semua level hierarki untuk tugas harian.

Gunakan shadcn/ui sebagai komponen milik repo, token visual konsisten, formulir jelas, feedback sukses/gagal, pagination, navigasi keyboard, fokus dan label yang benar, serta layout mobile yang nyaman. Pilihan warna bukan satu-satunya penanda status. Alur dan tampilan harus diuji dengan pengguna; jangan menganggap mockup sebagai validasi.

## Keamanan

Pemisahan putra/putri dan akses asrama/kelas adalah kebijakan server untuk setiap operasi, termasuk pencarian, ID langsung, laporan, ekspor, background job dan monitoring. Role dapat memiliki override hanya menurut aturan yang disetujui; uji pengguna dengan satu dan dua cakupan serta penolakan silang. Aktor berasal dari identitas terverifikasi, tidak dari body. Pastikan pengajar/pengganti hanya mengakses jadwal yang berwenang.

Keluhan dan catatan UKS dibatasi pada petugas berwenang; pihak lain menerima hanya informasi izin belajar yang dibutuhkan. Gunakan [matriks akses](access-matrix.md), lengkapi keputusan terbuka dan uji sebelum membangun fitur; baris tentatif bukan pemberian hak. Auth layanan shadow terpisah dan tidak menerima header identitas dari publik. Validasi file upload dan akses integrasi; efek samping eksternal shadow dinonaktifkan melalui konfigurasi terisolasi yang dapat diuji.

Temuan P0 legacy ada pada [audit](../../docs/audit-pondasi-rewrite.md). Jangan anggap sistem baru atau jaringan deployment sudah aman hanya karena dokumen ini ada. Jangan menguji eksploitasi sistem aktif; mitigasi dan perubahan integrasi memerlukan cakupan dan otorisasi yang relevan.
