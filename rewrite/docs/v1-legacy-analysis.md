# V1 — analisis absensi legacy

Analisis statis 5 Desember 2026; belum membuktikan perilaku produksi maupun migrasi final.

- `prisma/schema.prisma` menyimpan empat status (`PRESENT`, `SICK`, `PERMIT`, `ABSENT`); `Absence` unik per santri, versi jadwal dan tanggal sumber. `TeacherAbsence` berdiri sendiri; `Permit` menyimpan rentang dan nomor slot.
- `src/features/attandence/action.ts` mengubah tanggal UTC yang diterima menjadi tanggal Jakarta. `attandence.service.ts` menyimpan massal dengan `skipDuplicates`, sehingga jumlah input shadow tidak selalu sama dengan perubahan aktual. Action manual memakai akun login; jalur lain menerima ID pengajar dari input dan tidak menjadi model otorisasi rewrite.
- `getClassAbsences` mencari semua versi jadwal yang cocok kelas/slot/hari dan irisan hari, mengambil santri dengan riwayat kelas aktif, memakai absensi tersimpan atau default izin; tanpa izin status awal kosong. Query legacy tidak membuktikan bahwa penempatan saat ini merepresentasikan roster tanggal lampau.
- `src/lib/shadow-testing.ts` dan service absensi menulis event dalam transaksi hanya jika fitur diaktifkan. Event create membawa input walaupun sebagian baris dilewati; update memakai aktor `system`; publisher dan urutan event per aggregate belum tersedia. Event ini belum cukup untuk pembandingan efek nyata yang dapat dipercaya.
- Rehearsal sebelumnya menyimpan 46.494 absensi santri dan 13.890 absensi pengajar secara 1:1; ada 9 kelompok santri–kelas–slot–hari dengan lebih dari satu baris lintas versi. Pengguna memutuskan seluruh catatan ditampilkan sebagai riwayat dan ditandai untuk rekonsiliasi; jangan memilih pemenang atau menghapusnya otomatis. Sumber baru dan FK yang terkait santri yang dikecualikan migrasi memerlukan rekonsiliasi.
- Waktu jadwal legacy diputuskan UTC; keputusan itu tidak otomatis berlaku untuk timestamp absensi, izin atau riwayat penempatan. `absentDate`/`dateKey` harus dipertahankan dan divalidasi tanpa mengasumsikan timestamp lain.

V1 perlu menguji roster dan jadwal menurut tanggal, aturan tanggal dan libur, klaim satu pengisi lintas versi, hak khusus koreksi, migrasi bertahap yang menjaga UUID dan riwayat, serta replay shadow yang aman. UKS dan keamanan belum diimplementasikan sehingga sumber default izin keduanya belum tersedia. Data bermasalah pada V0d harus ditangani sebelum digunakan sebagai dasar absensi.
