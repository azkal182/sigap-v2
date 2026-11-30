# OpenAPI dan tipe frontend

`rewrite/openapi/openapi.yaml` adalah sumber kontrak HTTP berversi untuk endpoint rewrite yang sudah diimplementasikan. [api-contract.md](api-contract.md) tetap menyimpan penjelasan bisnis dan rancangan endpoint mendatang; jangan menambah endpoint usulan ke OpenAPI seolah sudah tersedia. OpenAPI menggambarkan perilaku runtime, bukan bukti suatu fitur atau akses sudah lengkap. Tidak ada endpoint untuk menyajikan OpenAPI yang otomatis terbuka ke publik.

## Aturan wajib setiap perubahan API backend

1. Dalam perubahan yang sama, perbarui YAML untuk setiap penambahan, perubahan dan penghapusan method/path; cantumkan request, respons per status, header, content type, keamanan, validasi, limit dan efek yang relevan. Ikuti [standar respons](api-response-standard.md); dokumentasikan pengecualian, termasuk metrics/file/204. Contoh hanya data sintetis, tanpa secret atau data pribadi.
2. Perbarui backend dan tes kontrak runtime untuk operasi, status, izin, error serta kasus concurrency yang relevan. Dokumen kontrak dan kode tidak boleh saling bertentangan. Perubahan breaking memerlukan analisis konsumen dan rencana transisi; jangan menghapus integrasi hanya berdasarkan asumsi.
3. Regenerasi tipe TypeScript dan sertakan file generated pada perubahan yang sama, termasuk bila frontend dikerjakan oleh orang/agent lain. Frontend menggunakan tipe tersebut pada boundary API; tipe bukan validasi runtime dan tidak boleh digunakan untuk melewati validasi input/otorisasi.
4. Jalankan pemeriksaan di bawah dan perbarui status. Jika tidak bisa dijalankan atau terdapat perbedaan, laporkan dan jangan menandai perubahan API selesai.

## Perintah

Tooling terpisah mengunci `openapi-typescript` dan TypeScript 5 karena frontend menggunakan TypeScript 7; ini tidak mengubah versi compiler frontend. Prasyarat Node.js 24+ dan pnpm sesuai `rewrite/openapi/package.json`.

```sh
cd rewrite/openapi
pnpm install --frozen-lockfile
pnpm run generate
pnpm run check
pnpm run check:routes
```

Hasilnya [api.generated.ts](../frontend/src/lib/api.generated.ts) di-commit dan tidak diedit manual. Contoh tipe:

```ts
import type { components, paths } from '@/lib/api.generated'
type LoginRequest = components['schemas']['LoginRequest']
type ReadinessResponse = paths['/health/ready']['get']['responses'][200]['content']['application/json']
```

Dari root repo jalankan `bash rewrite/scripts/check-a0.sh` setelah dependensi tooling dipasang. Script memakai DB dan akun sintetis sementara lalu memanggil `verify-runtime.mjs` untuk membandingkan respons health dan autentikasi dengan schema; tambahkan skenario baru saat API berubah. Tes UI, akses, CSRF, batas dan transaksi tetap wajib sesuai risiko; verifikasi runtime saat ini hanya mencakup sebagian status/skenario. `check:routes` memeriksa bentuk `.route` sederhana di `backend/src/app.rs`; jika router dipecah atau menggunakan `nest`/`merge`, perbarui mekanisme pemeriksaan sebelum menambah rute. Pemeriksaan statis bukan bukti bahwa seluruh status/error cocok.

CI rewrite menjalankan pemeriksaan tipe generated dan rute, dan uji backend mencakup pembandingan respons sintetis. CI GitHub baru dapat diklaim lulus setelah ada hasil run aktual. Jangan menganggap perubahan OpenAPI, tipe generated, atau contoh uji menggantikan validasi request/response di server atau client.
