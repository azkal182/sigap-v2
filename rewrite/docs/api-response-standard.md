# Standar respons HTTP API rewrite

Status: standar proyek; envelope dasar, request ID, 404/405 dan readiness telah diimplementasikan untuk F0. Bentuk lain menunggu slice terkait. Berlaku untuk API JSON rewrite versi pertama; endpoint legacy tidak otomatis berubah. Kontrak endpoint, permission dan aturan bisnis tetap di [api-contract](api-contract.md). Nilai pagination di bawah adalah default teknis yang dapat diubah dengan alasan dan tes sebelum implementasi; bukan hasil benchmark. Contoh hanya menggunakan data sintetis.

## Aturan dasar

- JSON UTF-8 memakai `Content-Type: application/json`, properti `camelCase`; respons sukses hanya memiliki `data` dan `meta`, respons gagal hanya `error` dan `meta`. `data` boleh object, array atau `null` sesuai endpoint; tidak gunakan flag `success`/pesan berbeda sebagai sumber status kedua.
- `meta.requestId` wajib untuk setiap respons JSON yang berhasil melalui aplikasi, sama dengan header `X-Request-Id` yang dihasilkan/divalidasi server. Request ID adalah korelasi, bukan identitas atau trace ID. Kesalahan proxy/HTTP server sebelum aplikasi dapat berada di luar jaminan ini; dokumentasikan dan konfigurasi gateway sejauh mampu.
- Format waktu RFC 3339 dengan offset; tanggal operasional `YYYY-MM-DD`, Jakarta sesuai domain. UUID internal baru direpresentasikan sebagai string; ID legacy/NIS/ID anggota tidak dipaksakan menjadi UUID.
- Response tidak memuat password, hash, stack trace, SQL, parameter, detail infrastruktur, data UKS atau PII di luar hak. Token/cookie tidak boleh muncul dalam respons umum, error atau log; bila mekanisme autentikasi yang dipilih memang memerlukan pengiriman kredensial sesi melalui header/cookie/body, definisikan pengecualian terbatas dan perlindungannya di kontrak auth, tanpa menganggap mekanismenya sudah diputuskan. Actor/scope ditentukan server. Filtering dan hitung pagination setelah pembatasan scope. `message` untuk manusia, client memakai `error.code` yang stabil untuk logika.

## Sukses dan daftar kosong

**200 OK** untuk GET atau perubahan yang mengembalikan representasi; `data` adalah objek hasil atau `null` bila endpoint secara eksplisit memiliki hasil kosong yang valid.

```json
{ "data": { "id": "00000000-0000-4000-8000-000000000001", "name": "Contoh" }, "meta": { "requestId": "req-example" } }
```

**201 Created** saat resource dibuat dan sudah tersedia: data representasi resource atau objek hasil yang didokumentasikan, header `Location` berupa path resource jika alamat resource tunggal ada. **202 Accepted** hanya saat pekerjaan belum selesai: response `data` memuat `jobId` dan `status`, `Location` menunjuk URL status yang diotorisasi; 202 bukan bukti sukses pekerjaan. **204 No Content** untuk operasi berhasil tanpa representasi; tanpa body maupun `Content-Type` JSON, tetapi tetap menyertakan `X-Request-Id`. HEAD mengikuti status/header GET tanpa body. Jangan mengembalikan body JSON pada 204.

```json
{ "data": { "jobId": "00000000-0000-4000-8000-000000000002", "status": "PENDING" }, "meta": { "requestId": "req-example" } }
```

Daftar tanpa hasil mengembalikan **200**, `data: []` dan metadata pagination. Resource detail yang tidak ada memakai 404, bukan data kosong; jika kebijakan penyembunyian akses menggunakan 404, perilakunya harus konsisten.

## Pagination

Default daftar adalah `?page=1&limit=25`; `page` berbasis 1, bilangan bulat positif, `limit` 1–100, default 25. Input nonangka, nol, negatif atau di atas batas ditolak `400 INVALID_QUERY`; jangan diam-diam clamp. Endpoint boleh menetapkan batas lebih rendah berdasarkan biaya; dokumentasikan pengecualian dan uji. Urutan default serta opsi sorting adalah allowlist dan **harus deterministik** dengan tie-breaker unik. Total dihitung setelah otorisasi/filter; `totalPages = ceil(total / limit)`, dan bernilai 0 bila `total = 0`. Halaman melebihi akhir mengembalikan array kosong dengan metadata aktual, bukan error. Query dan hitungan pada data yang berubah bersamaan tidak menjamin snapshot konsisten kecuali endpoint mendefinisikannya.

```json
{
  "data": [],
  "meta": {
    "requestId": "req-example",
    "pagination": { "page": 1, "limit": 25, "total": 0, "totalPages": 0 }
  }
}
```

Cursor pagination diperbolehkan untuk dataset besar/hot path dengan justifikasi dan kontrak endpoint eksplisit: parameter `limit` dan `cursor`, urutan stabil, batas, `nextCursor` null bila habis, masa berlaku, dan penerapan ulang scope server. Jangan mencampur cursor dengan page pada satu request. Token cursor opak bukan otorisasi dan tidak boleh memuat PII; `total` tidak diwajibkan untuk cursor. Tipe pagination yang dipakai ditetapkan pada endpoint dan diuji.

## Error

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Periksa kembali data yang dikirim.",
    "details": [{ "field": "records[0].status", "code": "REQUIRED", "message": "Status wajib diisi." }]
  },
  "meta": { "requestId": "req-example" }
}
```

`error.code` adalah identifier `UPPER_SNAKE_CASE` stabil; `details` selalu array, kosong `[]` jika tidak ada rincian yang aman. Detail validasi hanya path field, kode dan pesan aman, tidak mengulang nilai masukan. Field response tidak bergantung pada teks exception atau terjemahan database. Validasi gagal harus tidak melakukan mutasi kecuali endpoint batch secara eksplisit mengizinkan keberhasilan parsial.

| HTTP | Kode dasar | Kapan |
|---|---|---|
| 400 | `INVALID_REQUEST`, `INVALID_QUERY` | JSON rusak, tipe/parameter/sintaks salah. |
| 401 | `UNAUTHENTICATED` | Sesi/token tidak sah atau belum tersedia; jangan bocorkan apakah username ada. Sertakan `WWW-Authenticate` bila skema autentikasi HTTP mengharuskannya. |
| 403 | `FORBIDDEN` | Actor dikenali tetapi tidak berhak. Untuk objek lintas scope dapat memakai 404 sesuai kebijakan konsisten. |
| 404 | `NOT_FOUND` | Resource tidak ada atau disembunyikan. |
| 405 | `METHOD_NOT_ALLOWED` | Method tidak didukung; kirim header `Allow`. |
| 409 | `CONFLICT` atau kode domain stabil | Konflik state/concurrency/idempotency; absensi sudah tersimpan memakai `ATTENDANCE_ALREADY_SUBMITTED`. |
| 413 | `PAYLOAD_TOO_LARGE` | Ukuran melebihi batas. |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | `Content-Type` tidak didukung. |
| 422 | `VALIDATION_FAILED` atau kode domain | Bentuk valid tetapi validasi field/aturan bisnis gagal; buat pemetaan per endpoint, bukan semua error domain 500. |
| 429 | `RATE_LIMITED` | Terkena batas; sertakan `Retry-After` saat tersedia. |
| 500 | `INTERNAL_ERROR` | Kegagalan tidak terduga, pesan generik dan request ID. |
| 502/503/504 | `DEPENDENCY_ERROR` / `SERVICE_UNAVAILABLE` / `DEPENDENCY_TIMEOUT` | Gangguan dependency, layanan belum siap, atau timeout gateway/dependency sesuai asalnya; jangan membuka detail internal. `Retry-After` boleh untuk 503 bila tersedia. |

Request yang valid secara sintaks tetapi tidak memenuhi syarat bisa 422; konflik dengan state saat ini adalah 409. Jangan menganggap semua 4xx dapat di-retry atau semua 5xx aman di-retry. Tipe/kode khusus domain dicatat pada kontrak endpoint dan diuji.

## Batch, file dan endpoint khusus

- Batch atomik: seluruh item berhasil atau seluruh transaksi rollback; bila gagal kembalikan satu error, **jangan** membuat respons yang seolah sebagian tersimpan. Absensi mengikuti aturan atomik pengisi pertama.
- Batch yang secara eksplisit mendukung parsial: HTTP 200 dengan `data.items` berisi `index`, `outcome` (`SUCCESS`/`FAILED`) dan `result` atau objek `error` aman per item; `data.summary` berisi `total`, `succeeded`, `failed`. Hasil mencerminkan efek yang benar-benar committed; urutan/input-identifikasi dan retry harus didokumentasikan. Jangan memakai 207 secara default atau mencatat input sensitif.
- File unduhan sukses memakai content type asli, `Content-Disposition` aman dan streaming bila sesuai; bukan envelope JSON. Kegagalan **sebelum** header dikirim menggunakan envelope JSON standar. Setelah streaming dimulai, tidak bisa mengganti status menjadi JSON; tutup stream, catat error aman dan jelaskan konsekuensinya ke client. Metadata/preparation job tetap JSON.
- Liveness/readiness, metrics, webhook pihak ketiga dan protokol upload dapat memiliki format khusus sesuai protokol; dokumentasikan pengecualian. Jangan memaksa envelope JSON pada metrics atau file. OpenAPI harus menyebut content type dan respons khusus tersebut.

## Idempotensi dan korelasi

Untuk endpoint yang mewajibkan `Idempotency-Key`, server membatasi panjang/karakter, scope actor + operasi dan menyimpan hash request beserta hasil/efek secara atomik. Retry dengan key dan isi sama mengembalikan **hasil bisnis dan status yang sama**, tanpa efek ganda, tetapi memakai `X-Request-Id`/`meta.requestId` baru untuk request retry; jangan mengembalikan request ID lama. Key sama dengan isi berbeda menghasilkan `409 IDEMPOTENCY_KEY_REUSED`. Kebijakan concurrent request yang masih diproses dan retensi key ditetapkan per endpoint sebelum implementasi. Untuk absensi, key berbeda tetap tidak dapat melewati pengisi pertama. Audit/trace membedakan retry dari mutasi baru.

## Bukti penerimaan

Setiap endpoint harus punya definisi status, body, header, contoh sintetis, schema validasi, scope dan pengecualian yang relevan dalam [OpenAPI](openapi.md). Setiap perubahan API wajib menyinkronkan YAML dan tipe generated serta menguji kesesuaian runtime pada perubahan yang sama. Tes API/client memeriksa sukses 200/201/202/204 sesuai penggunaan, empty/list/page boundaries, error dan validasi, 401/403/404, 409 bersamaan, retry/idempotensi, batas payload, file/stream dan data sensitif yang tidak bocor. Jangan mengklaim ada tes atau endpoint sebelum implementasi.
