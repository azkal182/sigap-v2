# Draft kontrak API rewrite SIGAP

Status: peta dan rancangan sebagian endpoint, termasuk penjelasan A0 yang sedang diimplementasikan. [OpenAPI](../openapi/openapi.yaml) adalah sumber berversi untuk kontrak endpoint yang sudah ada; dokumen ini juga berisi usulan yang belum tersedia. Rujukan perilaku: [audit detail legacy](legacy-audit-detail.md), keputusan pengguna dan [database draft](database-design.md). Jangan menganggap path, nama field atau status di sini adalah kontrak legacy; konsumen v1/v2 harus diinventarisasi sebelum perubahan.

## Konvensi lintas endpoint

- Base path usulan `/api/v1`, JSON UTF-8; tanggal akademik `YYYY-MM-DD`, waktu kejadian RFC 3339 dengan offset (`2026-01-05T08:00:00+07:00` sebagai contoh sintetis). Field menggunakan `camelCase`.
- Identitas user dan scope diambil dari sesi/token tervalidasi, tidak dari body. Setiap read/write memeriksa permission dan putra/putri/asrama sesuai kebijakan server. Tidak ada login santri. Detail UKS hanya petugas UKS atau admin berhak khusus.
- Bentuk sukses/error, 201/202/204, pagination default `page`/`limit`, cursor opt-in, batch, file, header, retry dan katalog status mengikuti sumber tunggal [standar respons API](api-response-standard.md); pengecualian endpoint harus tertulis di kontraknya.
- Tindakan tulis yang diretry (terutama submit absensi dan replay) menggunakan `Idempotency-Key` yang dibatasi actor/endpoint dan request hash, disimpan atomik dengan efek. Key sama + body sama mengembalikan hasil bisnis/status sama dengan request ID baru; key sama + body berbeda ditolak; key berbeda tidak boleh mengalahkan aturan pengisi pertama. Retensi idempotensi perlu keputusan.
- `X-Request-Id` dibuat/diterima dengan validasi panjang/karakter; log menggunakan route template, bukan body atau query string. Sesi web memakai cookie dan CSRF; autentikasi konsumen integrasi masih perlu desain dan uji. Health tidak membocorkan URL DB.
- ID internal pada kontrak rewrite menggunakan UUID baru. Konsumen lama mungkin masih mengirim ID legacy; adaptor/lookup harus memakai `legacy_id_map` yang diotorisasi, bukan memperlakukan CUID sebagai UUID. NIS dan ID anggota tetap identifier eksternal. Kompatibilitas dan masa transisi tiap konsumen harus diuji.

## Peta endpoint usulan

### A0 backend dalam pengembangan

`POST /api/v1/auth/login` menerima JSON `{ "username": "...", "password": "..." }` dan header `Origin` yang sama persis dengan konfigurasi `SIGAP_WEB_ORIGIN`. Login tidak dibatasi role pengajar dan tidak mewajibkan pergantian password. Respons berhasil mengatur cookie `sigap_session` HttpOnly, SameSite=Strict dan Secure di production, serta mengembalikan `data.user` dan `data.csrfToken`; token sesi hanya ada di cookie. Flag legacy `mustChangeCredentials` tidak disajikan sebagai kewajiban baru. `GET /api/v1/auth/me` menggunakan cookie dan mengembalikan identitas serta token CSRF. `POST /api/v1/auth/logout` mengharuskan cookie, origin yang sesuai dan `X-CSRF-Token`; sukses mencabut sesi server-side. Respons autentikasi memakai `Cache-Control: no-store`. Sesi berlaku paling lama 8 jam. Tanpa origin yang dikonfigurasi, login dinonaktifkan. Token, password dan hash tidak masuk log.

`POST /api/v1/auth/change-password` adalah perubahan password sukarela; menerima `currentPassword` dan `newPassword`, serta cookie, Origin dan `X-CSRF-Token`. Password baru harus berbeda, dengan panjang 8–72 byte; bcrypt baru memakai cost 12. Sukses memperbarui kredensial dan mencabut seluruh sesi akun secara atomik bersama audit; respons meminta login ulang. Password salah, CSRF tidak valid, audit gagal dan sesi yang sudah dicabut ditolak. Mekanisme reset oleh admin belum termasuk endpoint ini.

Role/permission dan cakupan diterapkan pada endpoint V0/V0a; akun legacy belum diaktifkan, dan sesi bukan pengganti otorisasi fitur. Frontend harus menggunakan origin yang dikonfigurasi dan menyimpan token CSRF dalam memori, bukan localStorage. Saat ada lebih dari satu deployment frontend, dukungan origin tidak boleh ditambahkan tanpa aturan dan pengujian CSRF.

| Slice | Method dan path | Aktor / hasil |
|---|---|---|
| F0 | `GET /health/live`, `GET /health/ready` | Liveness tanpa data sensitif; readiness memverifikasi dependensi yang diwajibkan tanpa mengembalikan rahasia. |
| A0 | `POST /api/v1/auth/login`, `GET /api/v1/auth/me`, `POST /api/v1/auth/logout` | Akun operasional; login username/password, sesi, identitas dan hak; logout mencabut sesi sesuai mekanisme yang dipilih. Bukan login santri. |
| V0a | `GET/POST /api/v1/users`, `GET/PATCH /api/v1/users/{id}`, `GET /api/v1/admin/catalog/{kind}`, `PUT /api/v1/users/{id}/access` | Admin sesuai hak; pembatasan scope, override dan siklus kredensial. Reset admin memeriksa sesi, origin, CSRF, hak dan cakupan; sesi target dicabut. |
| V0 | `GET /api/v1/students`, `GET /api/v1/students/{id}` | Daftar/detail santri akademik; filter `search`, `dormitoryId`, status dan pagination dibatasi cakupan. |
| V0b | `GET /api/v1/external-members?search=...`, `POST /api/v1/students`, `POST /api/v1/students/{id}/exit`, `POST /api/v1/students/{id}/reactivate`, `GET /api/v1/students/{id}/history` | Petugas sesuai hak; identitas anggota dari integrasi legacy, penempatan dan transisi mempertahankan riwayat. Data penduduk/kamar bukan domain pengelolaan rewrite. |
| V0c | `GET/POST /api/v1/dormitories`, `/tracks`, `/classes`, `/subjects`, `/sks`; `PATCH /api/v1/{resource}/{id}` | Admin akademik; hubungan asrama–fan dan level, kelas serta versi SKS dengan tanggal efektif. Daftar yang boleh dibuat/diubah diatur per permission. |
| V0c | `POST /api/v1/classes/{id}/enrollments`, `POST /api/v1/enrollments/transfer` | Penempatan/pindah/naik fan, hasil batch per santri; aturan atomicity belum final. |
| V0d | `GET/POST /api/v1/teachers`, `PATCH /api/v1/teachers/{id}`, `PUT /api/v1/teachers/{id}/substitute`, `GET/POST /api/v1/schedules`, `GET /api/v1/me/schedules` | Admin/pengajar; pasangan satu banding satu, slot/masa berlaku dan riwayat jadwal. |
| V1 | `GET /api/v1/attendance-sessions/preview?classId=...&date=...&slotId=...`, `POST /api/v1/attendance-sessions`, `GET /api/v1/attendance-sessions/{id}` | Preview roster/default izin; submit pertama per pelaksanaan mengunci actor serta menyimpan absensi santri dan pengajar secara atomik. |
| V1 | `PATCH /api/v1/attendance-sessions/{id}/records/{recordId}` | Koreksi hanya petugas yang diberi hak; syarat, audit dan alasan koreksi menunggu keputusan. |
| V2 | `GET /api/v1/me/schedules`, `GET /api/v1/teacher-attendance` | Pengajar utama/pengganti melihat jadwal terkait; pengisi pertama sesuai keputusan. Query/aktor harus diperiksa terhadap pasangan dan cakupan. |
| V3 | `POST /api/v1/gate-visits`, `GET /api/v1/gate-visits?status=outside`, `POST /api/v1/gate-visits/{id}/return` | Keamanan mencatat waktu keluar/kembali aktual, tidak menutup otomatis pada rencana kembali. |
| V4 | `POST /api/v1/health-visits`, `GET /api/v1/health-visits`, `GET /api/v1/health-visits/{id}`, `POST /api/v1/health-visits/{id}/return` | UKS/admin berhak khusus; kunjungan, keluhan, inap dan waktu kembali manual. Pengajar tidak memperoleh detail keluhan. |
| V5 | `POST /api/v1/exam-registrations`, `GET /api/v1/exam-registrations`, `PUT /api/v1/exam-registrations/{id}/result`, `GET /api/v1/students/{id}/academic-progress` | Registrasi, nilai, percobaan, status dan progres; rumus legacy perlu validasi sebelum kontrak final. |
| V6a | `GET /api/v1/reports/attendance`, `GET /api/v1/reports/academic-progress`, `POST /api/v1/reports/monthly-exports`, `GET /api/v1/reports/monthly-exports/{id}` | Laporan sesuai hak; job async/streaming hanya jika perlu dan disetujui, bukan klaim sudah tersedia. |
| V6b | `GET /api/v1/integrations/students/by-nis/{nis}`, `GET /api/v1/integrations/students/by-member/{id}` | Usulan integrasi berautentikasi dan scope minimum; bandingkan kebutuhan konsumen legacy sebelum mengganti endpoint publik. |
| V6c | `GET/POST /api/v1/activity-periods`, `POST /api/v1/activity-periods/{id}/activate`, `POST /api/v1/activity-periods/{id}/survey-responses`, `GET /api/v1/activity-periods/{id}/survey-statistics` | Satu periode untuk survei dan dauroh; usulan administrasi, respons dan statistik. Autentikasi responden luar dan aturan duplikasi/aktivasi rinci belum final. |
| V6c | `GET /api/v1/activity-periods/{id}/dauroh-tracking`, `POST /api/v1/dauroh-upload-sessions`, `POST /api/v1/dauroh-upload-sessions/{id}/complete` | Usulan tracking dan upload dengan binding sesi ke periode bersama; akses pengunggah, kuota, retry, Drive dan hak file belum final. |
| V6c | `GET/POST /api/v1/leadership-groups`, `GET/POST /api/v1/leadership-terms`, `GET/POST /api/v1/leadership-terms/{id}/assignments` | Usulan kelola kepengurusan, periode, ketua dan anggota dengan scope. Metode koreksi dan constraint menunggu aturan/data. |
| V1s | `GET /api/v1/admin/shadow/summary`, `GET /api/v1/admin/shadow/events`, `GET /api/v1/admin/shadow/events/{id}` | Monitoring admin; status, lag, cakupan dan perbandingan tersanitasi tanpa payload sensitif. Replay worker bukan endpoint publik. |

Tabel adalah peta kapabilitas. Operasi detail seperti pengelolaan slot, kelas, siswa, izin, nilai, role, ekspor, koreksi dan integrasi masih perlu kontrak CRUD lengkap sebelum slice terkait dianggap siap. Rincian sumber dan skenario V6c ada di [analisis survei, dauroh dan kepengurusan](legacy-survey-dauroh-leadership.md); identitas responden luar, file Drive dan aturan akses masih memerlukan keputusan.

## Kontrak konkret contoh: preview dan submit absensi

**Preview:** `GET /api/v1/attendance-sessions/preview?classId={id}&date=2026-01-05&slotId={id}`. Server validasi jadwal aktif sesuai tanggal Jakarta, scope user dan pasangan utama/pengganti. Contoh sintetis:

```json
{
  "data": {
    "classId": "00000000-0000-4000-8000-000000000001",
    "scheduleId": "00000000-0000-4000-8000-000000000002",
    "slotId": "00000000-0000-4000-8000-000000000003",
    "date": "2026-01-05",
    "canSubmit": true,
    "students": [
      { "id": "00000000-0000-4000-8000-000000000004", "name": "Santri Contoh", "defaultStatus": "PERMIT", "source": "HEALTH" }
    ]
  },
  "meta": { "requestId": "req-example" }
}
```

`source` usulan hanya kategori aman; tidak mengirim keluhan UKS. Untuk periode keluar pondok gunakan kategori keamanan yang disepakati. Jika tidak ada izin, bentuk default `null`/`PRESENT` **belum diputuskan**. Slot bersinggungan dengan periode UKS mengikuti keputusan pengguna, tetapi batas tepat endpoint tanggal dan aturan keluar masih terbuka.

**Submit:** `POST /api/v1/attendance-sessions` dengan `Idempotency-Key`; actor tidak ada dalam payload:

```json
{
  "scheduleId": "00000000-0000-4000-8000-000000000002",
  "date": "2026-01-05",
  "records": [
    { "studentId": "00000000-0000-4000-8000-000000000004", "status": "PERMIT", "note": null }
  ]
}
```

Validasi semua santri pada kelas/cakupan dan tidak duplikat, jadwal/slot benar, pasangan pengajar berlaku, actor aktif, pilihan status valid. Pengajar boleh mengubah default sebelum submit. Secara atomik klaim pengisi pertama, simpan semua item serta kehadiran pengajar; jika pengganti mengisi, pengganti hadir dan utama tidak hadir. Penulis kedua dengan key berbeda mendapat `409 ATTENDANCE_ALREADY_SUBMITTED`. Key sama + payload sama mengikuti aturan retry. Jangan membocorkan identitas pengisi pertama di error jika tidak berhak. Koreksi setelah tersimpan hanya petugas berwenang; tindakan koreksi periode UKS/keamanan tidak mengubah absensi tersimpan.

**Uji minimum:** sukses utama; sukses pengganti; dua submit serentak menghasilkan satu pemenang; retry sama; key sama body berbeda; salah role/scope; santri kelas lain; jadwal tanggal berbeda; default UKS/keamanan dan perubahan default; transaksi rollback jika satu item gagal; error aman tanpa data kesehatan.

## Kontrak konkret contoh: UKS dan keamanan

- `POST /api/v1/health-visits` input usulan `{ "studentId": "...", "arrivedAt": "2026-01-05T08:00:00+07:00", "complaint": "keluhan sintetis" }`. Sesi UKS menentukan actor; server validasi scope dan simpan kunjungan, **bukan** membuat absensi final. Status inap opsional dan model detail perlu keputusan.
- `POST /api/v1/health-visits/{id}/return` input `{ "returnedAt": "2026-01-05T10:00:00+07:00" }`; catat actor/waktu kembali aktual, validasi tidak lebih awal dari masuk, dan tetapkan bagaimana koreksi auditable ditangani. Istilah kembali ke kamar tidak membuat fitur kamar.
- `POST /api/v1/gate-visits` input usulan `{ "studentId": "...", "leftAt": "2026-01-05T10:00:00+07:00", "reason": "keperluan keluarga" }`; `POST .../{id}/return` mencatat `returnedAt` dan actor. Perkiraan kembali opsional hanya jika disepakati; belum kembali berarti tidak ada waktu kembali tercatat.
- Kedua contoh menggunakan teks sintetis. Mekanisme pengisi tanggal aktual vs koreksi manual, izin cakupan, persimpangan periode dan laporan audit harus dipastikan sebelum implementasi.

## Migrasi kontrak dan keamanan

Inventarisasi jalur `api/student`, v1/v2, integrasi anggota, laporan Telegram/WhatsApp, Drive dan jadwal pekerjaan beserta owner/konsumen. Buat matriks lama → baru → perbedaan → rencana uji → fase pemutusan; dokumentasikan endpoint lama yang sengaja publik dan penggantian autentikasinya. Jangan memakai JWT legacy fallback atau membagikan akses shadow melalui header yang dapat dipalsukan. Laporan API dan log tidak boleh mencakup identitas/keluhan melebihi izin. Lihat [peta legacy](traceability.md).

### Integrasi V0 backend

Kontrak implementasi ada di [`openapi.yaml`](../openapi/openapi.yaml), dan tipe TypeScript dihasilkan di [`api.generated.ts`](../frontend/src/lib/api.generated.ts). Gunakan cookie sesi A0. Daftar mendukung `page`, `limit`, `search`, `status`, dan `dormitoryId`; respons menyertakan `meta.pagination`. Detail menggunakan UUID. Tangani 401 (login ulang), 403 (tidak ada permission), 404 detail (tidak ditemukan atau di luar cakupan), 400 dan 503. Daftar kosong juga dapat berarti pengguna tidak memiliki scope; jangan menyimpulkan tidak ada data di seluruh sistem. API tidak memberikan daftar opsi asrama atau pengelolaan data; pengelolaan akses dan struktur termasuk slice berikutnya.

### V0a backend

Endpoint akun, role, permission dan cakupan, termasuk reset password, dijelaskan pada [panduan V0a](v0a-backend.md). OpenAPI mencatat kontrak endpoint yang diimplementasikan. Frontend V0a telah diimplementasikan; aktivasi migrasi produksi masih tersisa.

## Implementasi V0e

`GET /api/v1/audit-events` dan `GET /api/v1/audit-events/{id}` sudah tersedia untuk penelusuran metadata audit; kontrak aktual, filter, kode respons dan tipe ada pada [OpenAPI](../openapi/openapi.yaml), sedangkan batas akses dan sumber dicatat pada [panduan V0e](v0e-backend.md).

## Kontrak akses V0f — backend tersedia

Backend sekarang mengatur scope pada akun dan mendukung mode semua asrama eksplisit. Role tidak menerima daftar asrama nonkosong; field lama role kosong dipertahankan sementara. Kontrak dan tipe sudah diperbarui dan diuji pada backend; frontend telah diselaraskan dan pengguna mengonfirmasi hasilnya sesuai. Lihat [serah terima frontend](v0f-frontend-handoff.md).
