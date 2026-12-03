> **Perhatian:** Dokumen ini merekam runtime V0a sebelum V0f. Backend dan frontend telah diselaraskan pada V0f dan telah dikonfirmasi pengguna untuk cakupan lokal; lihat [V0f](access-scope-transition.md).

# V0a backend: administrasi akun dan akses

Status: backend tersedia untuk pengembangan lokal dan frontend; frontend V0a, aktivasi akun legacy, penyusunan cakupan putra/putri dan cutover belum selesai. Kontrak rinci dan tipe ada di [OpenAPI](../openapi/openapi.yaml) dan [tipe generated](../frontend/src/lib/api.generated.ts). Gunakan data sintetis untuk pengembangan.

| Kebutuhan frontend | API |
|---|---|
| Hak efektif sesi untuk navigasi | `GET /api/v1/access/me` |
| Daftar, pencarian, pagination dan pembuatan akun | `GET /api/v1/users`, `POST /api/v1/users` |
| Detail, nama, username dan status akun | `GET /api/v1/users/{id}`, `PATCH /api/v1/users/{id}` |
| Role, kelompok, asrama langsung dan override akun | `PUT /api/v1/users/{id}/access` |
| Reset password akun lain | `POST /api/v1/users/{id}/reset-password` |
| Pilihan role, permission dan asrama yang boleh dikelola | `GET /api/v1/admin/catalog/{kind}` dengan `roles`, `permissions`, atau `dormitories` |
| Detail, pembuatan, perubahan dan penghapusan role | `GET/PUT/DELETE /api/v1/roles/{id}`, `POST /api/v1/roles` |

Hak actor ditentukan server pada setiap request. `user:view/add/edit/delete` dan `role:view/add/edit/delete` sesuai operasi; penonaktifan memakai `user:delete`, sedangkan aktivasi, username, dan nama memakai `user:edit`; katalog dapat diakses dengan hak administrasi yang relevan. Admin hanya mengelola permission, kelompok, asrama dan akun dalam kewenangannya; asrama harus berada dalam cakupan asrama sekaligus kelompok actor; deny override dan permission role yang sedang tidak efektif juga diperhitungkan. Tidak ada admin otomatis berdasarkan nama role. Objek tersembunyi memakai 404 untuk detail; mutasi yang tidak diizinkan memakai 403. Daftar dan hitung hanya mencakup data yang dapat dikelola.

Pembuatan akun menerima password dan secara default membuat akun nonaktif; password tidak pernah dikembalikan. Pergantian password secara sukarela tetap pada A0. Reset admin, penonaktifan, perubahan username, perubahan akses user dan perubahan role mencabut sesi yang terdampak. `PUT /users/{id}/access` mengganti seluruh role dan penetapan langsung; gunakan `groupScopes`, `directDormitoryIds` dan `permissionOverrides` dari detail untuk menyusun formulir, sedangkan `dormitoryIds` dan `permissionIds` adalah hak efektif. Perubahan akses diri sendiri dan perubahan role milik actor ditolak untuk mencegah eskalasi. Role legacy dengan `canEdit=false` dan role yang masih digunakan tidak dapat dihapus.

Mutasi memerlukan cookie, `Origin` dan `X-CSRF-Token` sesuai A0. Tangani 400, 401, 403, 404, 409 (konflik username/nama role), 422, 429 dan 503 sesuai kontrak endpoint dan tampilkan `requestId` saat gagal. Pembuatan/reset password dibatasi per actor; audit kegagalan harus berhasil agar respons penolakan dapat diberikan. Perubahan hak mencatat actor, target, hasil, ID permintaan dan metadata perubahan tanpa password, hash, username atau nama; perubahan dan audit berada dalam transaksi yang sama.

Pengujian otomatis: `bash rewrite/scripts/check-v0.sh` memerlukan Docker PostgreSQL 17 lokal; seluruh fixture sintetis dan container sementara dibuang. Script menguji V0 dan V0a, OpenAPI runtime, pembatasan scope, override deny, benturan identitas, CSRF, sesi, batas percobaan, rollback audit dan concurrency pencabutan permission/sesi. `bash rewrite/migration/rehearse-v0a-access.sh docs/data/<backup.sql>` hanya untuk rehearsal backup pada PostgreSQL 16 tmpfs tanpa jaringan dengan database sumber dan target terpisah; hasil dan batas dijelaskan di [migration/README](../migration/README.md).

**Frontend yang perlu dikerjakan:** layar daftar/detail akun, buat/edit/nonaktifkan, reset password, pengaturan role dan hak langsung, pengaturan cakupan putra/putri/asrama, serta daftar/buat/edit/hapus role. Sertakan loading, empty, validasi, konfirmasi dampak pencabutan sesi, error/request ID dan state tanpa hak. Jangan mengandalkan penyembunyian menu sebagai otorisasi dan jangan menyimpan password atau token sesi di localStorage.

**Sebelum cutover:** seluruh akun rehearsal tetap nonaktif. Akun bertabrakan memerlukan rekonsiliasi; cakupan putra/putri belum ditetapkan dari legacy dan tidak boleh ditebak. Penetapan awal admin dan cakupan yang disetujui perlu prosedur operator dan audit sebelum aktivasi. Migrasi seluruh domain, UAT, keamanan, performa, integrasi luar dan CI GitHub tetap terpisah dari bukti lokal ini.

Migrasi V0a masih belum di-commit. Jika versi sebelumnya dari migrasi yang sama sudah pernah diterapkan pada database lokal, SQLx dapat mendeteksi checksum berbeda; gunakan database uji baru yang terpisah. Jangan menghapus atau mereset database yang sudah berisi data tanpa penanganan yang sesuai.
