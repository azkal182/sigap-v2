---
name: sigap-api-contract
description: Mendesain, mengubah atau memverifikasi kontrak API antara frontend, backend dan konsumen integrasi SIGAP.
---

# Kontrak API SIGAP

Baca `rewrite/docs/api-response-standard.md`, `api-contract.md`, `engineering.md`, `decisions.md` dan inventaris integrasi yang relevan. Identifikasi pemanggil, tujuan, resource, aktor terautentikasi, permission dan batas putra/putri/asrama, lalu definisikan request/response, validasi, semantik tanggal, pagination, status/error aman dan efek samping. Kontrak operasional yang belum disetujui tetap ditandai terbuka.

`rewrite/openapi/openapi.yaml` adalah sumber kontrak HTTP berversi untuk endpoint yang benar-benar diimplementasikan; `api-contract.md` memuat penjelasan dan rancangan yang belum diimplementasikan. Setiap penambahan, perubahan, atau penghapusan API backend wajib memperbarui OpenAPI dalam perubahan yang sama: method/path, parameter, body, response/status/header/content type, autentikasi, validasi dan pengecualian yang relevan. Jangan memuat endpoint usulan seolah sudah tersedia. Selaraskan keamanan, batas, kode error dan contoh sintetis dengan perilaku runtime; OpenAPI tidak menggantikan otorisasi atau validasi runtime.

Dari `rewrite/openapi`, jalankan `pnpm install --frozen-lockfile`, `pnpm run generate`, `pnpm run check` dan `pnpm run check:routes`; simpan `rewrite/frontend/src/lib/api.generated.ts` hasil generator, jangan edit manual. Tambahkan uji kontrak nyata untuk operasi/status yang berubah ke `verify-runtime.mjs` atau suite integrasi yang sesuai, dengan fixture sintetis, lalu jalankan terhadap backend uji. Periksa kasus hak akses, error dan idempotensi sesuai risiko. Pemeriksaan rute statis dan beberapa contoh respons tidak membuktikan seluruh perilaku; laporkan batas uji. Ikuti [panduan OpenAPI](../../../rewrite/docs/openapi.md).

Gunakan envelope, status/header, pagination dan retry sesuai standar; jelaskan pengecualian file, batch, 204 dan protokol khusus. Untuk retry idempotent, hasil bisnis/status sama tetapi request ID baru. Periksa konsumen legacy v1/v2 dan integrasi hanya jika terdampak; rencanakan versi dan kompatibilitas saat perubahan breaking.

Jangan menaruh data UKS, secret, payload aktual atau data santri pada contoh/kontrak. Perbarui dokumentasi dan bukti setelah implementasi, bukan mengklaim API tersedia berdasarkan rancangan.

Untuk perubahan kontrak role/cakupan V0f, [rencana transisi](../../../rewrite/docs/access-scope-transition.md) menjelaskan kontrak backend baru dan pekerjaan frontend yang tersisa. Perlakukan penghapusan asrama role sebagai breaking change, inventaris konsumen, sinkronkan server, YAML, tipe dan uji runtime; jangan mendokumentasikan target di OpenAPI sebelum tersedia.
