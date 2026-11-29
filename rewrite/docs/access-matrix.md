# Matriks akses dan cakupan rewrite

Status: **rancangan kerja**, bukan pemberian hak final. `D` = disepakati pengguna dan tetap memerlukan cek scope; `T` = tentatif sesuai fungsi/legacy, belum disetujui; `—` = tidak diasumsikan mempunyai akses. `T` bukan izin implementasi produksi: tentukan permission saat slice dirancang, uji dan catat keputusan. Tidak ada login santri. Admin tidak otomatis boleh melihat semua data, mengakses kedua kelompok atau detail UKS.

| Operasi | Pengajar utama / pengganti | Petugas akademik / admin operasional | Keamanan | Petugas UKS | Admin dengan hak khusus | Responden/integrasi |
|---|---|---|---|---|---|---|
| Login operasional | T | T | T | T | T | Sesuai mekanisme yang disepakati; bukan login santri |
| Daftar/detail santri akademik dalam scope | T | T | T untuk tugas | T untuk tugas | T | Kontrak khusus, belum final |
| Lihat dan isi absensi jadwal utama | D: utama atau pengganti yang ditetapkan, pengisi pertama | T jika diberi hak | — | — | T jika diberi hak | — |
| Koreksi absensi yang tersimpan | — kecuali diberi hak khusus yang disepakati | D: hanya petugas berwenang; peran spesifik terbuka | — | — | T | — |
| Default izin pada absensi | D: dapat melihat pilihan awal dan mengubah sebelum submit; tanpa rincian keluhan | T menurut kebutuhan | — | — | T | — |
| Catat santri keluar/kembali | — | T jika diberi hak | D untuk fungsi keamanan | — | T jika diberi hak | — |
| Catat kunjungan/keluhan/inap UKS | — | — kecuali admin diberi hak UKS khusus | — | D | D hanya admin dengan hak khusus | — |
| Baca keluhan/catatan rinci UKS | — | — kecuali admin diberi hak khusus | — | D | D hanya admin dengan hak khusus | — |
| Kelola user, role dan scope | — | T bila diberi hak administrasi akses | — | — | T menurut permission; admin UKS tidak otomatis admin akses | — |
| Telusuri audit aktivitas | — | T hanya permission audit | — | — | T dengan permission audit dan batas metadata UKS | — |
| Dashboard infrastruktur / shadow | — | T hanya permission monitoring | — | — | T hanya permission monitoring; tanpa detail UKS | — |
| Isi survei / upload dauroh | — kecuali mekanisme responden yang disepakati | T untuk administrasi | — | — | T untuk administrasi | T: model akses responden luar dan konsumen harus diputuskan |

## Aturan enforcement

1. Setiap akses domain memerlukan identitas terpercaya, permission operasi, scope putra/putri, lalu scope asrama/kelas/relasi objek yang berlaku. User hanya melihat kedua kelompok jika memang mendapat hak keduanya. Scope `null`, role bernama admin atau kepemilikan ID tidak otomatis memberi akses global.
2. Untuk query daftar, filter diterapkan di server **sebelum** hitung/pagination/agregasi; detail, ekspor, file, job dan endpoint turunan memeriksa objek juga. Jangan mengungkap keberadaan data lintas scope lewat hitungan atau pesan error. Tentukan kebijakan 403/404 konsisten.
3. Hak role, override allow/deny, scope role/user dan prioritas belum final; implementasi fail closed pada kombinasi yang tidak ditetapkan. Perubahan hak harus berlaku sesuai kebijakan sesi yang disepakati dan diuji; jangan menjadikan cache frontend sebagai sumber hak.
4. Pengajar pengganti hanya mengakses jadwal yang terhubung melalui pasangan berlaku; satu pengisi pertama dikunci secara atomik. Untuk UKS, sumber default absensi menyampaikan minimum yang diperlukan tanpa keluhan. Akses dan koreksi sensitif dicatat sesuai [audit](activity-audit-design.md).
5. Worker/integrasi memakai identitas layanan dan permission sempit; jika bertindak atas nama user, simpan initiator yang terbukti dan periksa scope. Shadow terisolasi, tidak menggunakan header publik untuk memalsukan aktor. Hak monitoring dan hak membaca audit adalah permission terpisah.

## Kriteria penerimaan per slice

Tambahkan baris operasi nyata, permission server, objek dan scope, actor yang boleh, kondisi penolakan, hasil audit dan referensi tes sebelum fitur dinyatakan selesai. Uji user putra, putri, user berhak dua kelompok, user tanpa scope, akses ID langsung, pencarian/aggregate, ekspor, hak dicabut, worker dan akses detail UKS. Tidak ada role atau override yang dianggap diberikan hanya karena namanya tercantum di sini.
