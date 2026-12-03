# V0b backend dan serah terima frontend

Backend menyediakan daftar/detail santri, riwayat, pencarian anggota, pembuatan santri, pembaruan nama/NIS dari sumber anggota, pilihan penempatan, keluar/lulus, penempatan awal dan reaktivasi. Scope pengguna (permission, kelompok dan asrama) ditegakkan server. Mutasi memakai sesi, `Origin` dan token CSRF; mutasi yang berhasil dan perubahan status dicatat atomik.

## Kontrak untuk frontend

Sumber tipe adalah `frontend/src/lib/api.generated.ts`, dihasilkan dari `openapi/openapi.yaml`. Endpoint tambahan:

- `GET /api/v1/student-placement-options`: asrama dan kelas dalam scope pengguna dengan `student:add` atau `student:edit`. V0c membatasi pilihan dan penempatan ke kelas dengan status aktif; kelas nonaktif atau statusnya belum diketahui tidak ditawarkan.
- `POST /api/v1/external-members/search`: cari identitas anggota dengan body `{ "search": "..." }`; hasil dibatasi kelompok. Konfigurasi sumber sudah diisi dan pengguna melaporkan integrasi berhasil; permintaan mengembalikan `503` bila layanan tidak tersedia.
- `POST /api/v1/students`: buat santri dari `{ "memberId": "...", "dormitoryId": "UUID" }`; asrama wajib. NIS/nama/kelompok berasal dari sumber anggota.
- `POST /api/v1/students/{id}/refresh-identity`: segarkan nama/NIS dari sumber anggota; `409` berarti perubahan kelompok, duplikasi atau identitas perlu rekonsiliasi. Pengguna tidak dapat mengirim identitas sembarang.
- `POST /api/v1/students/{id}/placement`: `{ "date": "YYYY-MM-DD", "dormitoryId": "UUID", "classId": "UUID", "notes": null }`; untuk santri aktif tanpa kelas. Jika asrama sudah ada, kelas harus dalam asrama yang sama. Penempatan/perpindahan antar asrama adalah pekerjaan V0c.
- `POST /api/v1/students/{id}/exit`: tanggal dan jenis keluar (`GRADUATED`, `RESIGNED`, `EXPELLED`, `TRANSFERRED`); alasan wajib kecuali lulus. `POST /api/v1/students/{id}/reactivate` memakai bentuk penempatan di atas. Konflik data/urutan riwayat menghasilkan `409` untuk rekonsiliasi.
- `GET /api/v1/students/{id}/history?page=1&limit=25`: riwayat kelas, asrama, lifecycle dan catatan keluar legacy yang dapat dilihat actor. `timeBasis=LEGACY_UNKNOWN` tidak boleh ditafsirkan sebagai UTC; `startAt` bisa `null` untuk catatan keluar legacy tanpa tanggal. Riwayat kelas yang asrama historisnya tidak pasti dan detail keluar legacy dibatasi ke scope penuh; jangan menganggap halaman kosong berarti tidak ada data di luar scope.

Gunakan `GET /api/v1/access/me` untuk menyesuaikan tampilan, tetapi backend tetap memeriksa hak saat operasi. Tangani `401`, `403`, `404`, `409`, `503` dan `requestId` sesuai OpenAPI. Pengguna melaporkan telah mencoba alur lain di browser tanpa menemukan anomali; rincian skenario tidak disebutkan. Pengujian dengan layanan identitas anggota asli masih tersisa.

## Migrasi dan batas

Backup legacy diuji pada database terisolasi; pratinjau Compose `sigap-rewrite-local/db-rewrite` telah menerima migrasi berversi dan impor aditif. Terdapat 1.859 riwayat kelas, 2.528 riwayat asrama dan 299 catatan keluar legacy; retry impor berhasil dan UUID santri dipertahankan. Backup pemulihan privat dibuat dan diuji dengan restore terisolasi sebelum perubahan. Ini bukan cutover atau migrasi semua domain.

Sebanyak 264 santri tanpa asrama langsung maupun riwayat dilewati pada import awal baru. Karena mereka sudah terlanjur diimpor pada fase sebelumnya, pratinjau mempertahankan baris dan UUID tetapi menandainya agar tersembunyi dari API santri; migrator menolak penandaan jika data sumber dan target berubah. Dari 1.959 santri lain, 300 tidak memiliki asrama langsung tetapi memiliki riwayat atau ketidaksesuaian; asrama historis tidak ditebak. Catatan historis tetap memerlukan rekonsiliasi saat ambigu.

Sumber identitas anggota mengikuti bentuk legacy dan memiliki timeout, batas respons dan filter kelompok, dan pengguna melaporkan integrasi ke layanan sebenarnya berhasil; rincian skenario tidak disebutkan. `SIGAP_MEMBER_API_BASE_URL` dan `SIGAP_MEMBER_API_KEY` harus diberikan melalui environment yang sah; jangan masukkan rahasia ke repo. Kedua variabel sudah diisi pada pratinjau dan pengguna melaporkan integrasi berhasil; rincian skenario tidak disebutkan. Sumber yang tidak tersedia tidak menghalangi baca data hasil migrasi.

Validasi lokal sesudah refactor: pengujian V0b dengan sumber sintetis dan PostgreSQL sementara, regresi V0/V0a/V0e, 14 unit test Rust, fmt/clippy, pemeriksaan 31 operasi OpenAPI, typecheck dan 30 tes frontend, serta smoke test API melalui proxy pratinjau. Pengguna melaporkan pemeriksaan browser lainnya tanpa anomali; rincian skenario tidak disebutkan. CI GitHub belum dibuktikan; pengguna melaporkan integrasi sumber anggota riil berhasil tanpa merinci skenarionya. Audit dan pembatasan riwayat historis tidak membuktikan seluruh aktivitas lintas modul atau seluruh riwayat migrasi aplikasi.

Backend V0b selesai untuk cakupan lokal: `transport` mengurus HTTP dan autentikasi, use case application mengatur validasi, otorisasi dan audit hasil, sedangkan adapter PostgreSQL serta direktori identitas mengimplementasikan port application. Operasi mutasi dan auditnya tetap atomik; panggilan direktori tidak ditahan dalam transaksi database. Kontrak frontend tidak berubah pada refactor ini.
