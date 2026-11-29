---
name: sigap-api-contract
description: Mendesain, mengubah atau memverifikasi kontrak API antara frontend, backend dan konsumen integrasi SIGAP.
---

# Kontrak API SIGAP

Baca `rewrite/docs/api-response-standard.md`, `api-contract.md`, `engineering.md`, `decisions.md` dan inventaris integrasi yang relevan. Identifikasi pemanggil, tujuan, resource, aktor terautentikasi, permission dan batas putra/putri/asrama, lalu definisikan request/response, validasi, semantik tanggal, pagination, status/error aman dan efek samping. Kontrak operasional yang belum disetujui tetap ditandai terbuka.

Gunakan envelope, status/header, pagination dan retry sesuai standar; jelaskan pengecualian file, batch, 204 dan protokol khusus. Untuk retry idempotent, hasil bisnis/status sama tetapi request ID baru. Periksa konsumen legacy v1/v2 dan integrasi hanya jika terdampak; jangan mengasumsikan endpoint lama aman atau bisa dihapus. Rencanakan versi dan kompatibilitas saat perubahan breaking. Gunakan OpenAPI atau sumber kontrak yang dipilih proyek secara konsisten; verifikasi tipe client dan perilaku server serta kasus hak akses, input tidak valid, error dan retry/idempotensi bila relevan.

Jangan menaruh data UKS, secret, payload aktual atau data santri pada contoh/kontrak. Perbarui dokumentasi dan bukti setelah implementasi, bukan mengklaim API tersedia berdasarkan rancangan.
