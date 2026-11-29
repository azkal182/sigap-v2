# Audit legacy: login dan identitas santri baru

Status: pembacaan statis terarah; tidak menguji API eksternal, alur web sebenarnya, konsumen mobile atau deployment. Ini referensi untuk A0/V0b/V6b, bukan instruksi mengubah legacy.

## Login dan akun

- Login web menggunakan username/password di [`auth.config.ts`](../../src/lib/auth.config.ts), mencari `User.username` tepat dan melampirkan role; verifikasi bcrypt dijalankan pada cabang `NODE_ENV=production`. Sesi web memakai JWT dan claim username/role/flag. Callback update sesi menerima beberapa nilai dari session; cara pemakaiannya dan proteksi server akhir perlu diuji sebelum menilai dampak aktual.
- [`api/v1/auth/login`](../../src/app/api/v1/auth/login/route.ts) selalu memeriksa bcrypt lewat [`password.ts`](../../src/lib/api/password.ts), membatasi role `PENGAJAR`, mengembalikan token dan status reset tertentu. [`signToken`](../../src/lib/api/auth.ts) menetapkan masa berlaku satu jam. JWT web dan v1 adalah alur berbeda; keduanya tidak otomatis dapat dipakai di backend baru.
- [`User`](../../prisma/schema.prisma) tidak mempunyai field `active`; `Teacher.active` adalah status guru, bukan bukti semua akun nonaktif/aktif dengan makna sama. Tentukan kebijakan migrasi status akun dari bukti dan keputusan, jangan default semua data otomatis dianggap berhak.
- Snapshot memiliki 9 kelompok username yang bertabrakan setelah trim/casefold, melibatkan 19 akun. Preserve seluruh akun dan role/override; jika mengubah normalisasi login, lakukan rekonsiliasi dan kebijakan penyelesaian, bukan menimpa. Lihat [audit data](migration-data-audit.md).
- Rewrite: tidak ada login santri; identitas actor dari sesi/token yang tervalidasi server. Uji kompatibilitas bcrypt menggunakan fixture sintetis, session revoke, perubahan role/scope dan alur perubahan kredensial; jangan menggunakan password, hash, token atau akun dump sebagai fixture atau log. Kontrak lama v1 harus dipetakan dan konsumennya diverifikasi sebelum diganti.

## Pencarian anggota dan santri baru

1. [Modal impor](../../src/features/data/student/components/student-import-modal.tsx) memakai [query frontend](../../src/features/data/student/student-external.query.ts) ke [API internal](../../src/app/api/external-students/route.ts). Pencarian <2 karakter menghasilkan daftar kosong.
2. [External service](../../src/features/data/student/student-external.service.ts) memanggil endpoint `/anggota?search=...` dengan API key konfigurasi; menerima `items` langsung atau `data.items`. Lookup ID anggota dilakukan dengan pencarian lalu kecocokan tepat pada hasil, bukan endpoint lookup ID yang terbukti. Respons aktual, pagination, batas hasil dan SLA provider belum diketahui.
3. [`addStudent`](../../src/features/data/student/student.service.ts) mensyaratkan asrama, melakukan lookup ID anggota kembali, memakai NIS eksternal atau fallback ID anggota, nama eksternal, dan fallback sejumlah field input, lalu memeriksa duplikasi NIS/ID anggota. Pembuatan `Student` dan `DormitoryHistory` dilakukan dalam transaksi. Gender hasil mapping memakai label eksternal yang dikenal atau input sebagai fallback.
4. Rewrite harus menggunakan sumber identitas anggota eksternal sesuai keputusan pengguna, tetapi tidak otomatis mewarisi pengelolaan keluarga, kontak, wilayah, kamar, fallback NIS atau field kependudukan. Tentukan field akademik, arti/keunikan NIS, penanganan gender yang tidak dikenal, konflik data dan gangguan provider sebelum kontrak final. Jangan log API key atau data hasil pencarian.

**Skenario uji sintetis:** format respons alternatif; pencarian dibatasi, tidak menemukan ID tepat meski hasil ada; timeout, error, hasil tak lengkap/pagination; NIS hilang dan konflik; dua input bersamaan; scope putra/putri; kegagalan transaksi; source tidak tersedia. Validasi bahwa data di luar cakupan tidak otomatis tersimpan/terlihat. Mekanisme final diputuskan saat slice, bukan dari asumsi bahwa API eksternal telah diuji.
