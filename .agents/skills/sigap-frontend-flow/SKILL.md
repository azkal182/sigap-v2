---
name: sigap-frontend-flow
description: Merancang dan mengimplementasikan alur frontend SIGAP dengan React/Vite dan shadcn/ui, termasuk integrasi API, aksesibilitas dan keadaan pengguna.
---

# Alur frontend SIGAP

Baca `rewrite/docs/product-and-security.md`, `architecture.md`, `api-response-standard.md`, `observability.md`, `decisions.md` dan slice terkait. Identifikasi peran, tugas, data yang boleh dilihat, langkah utama dan kondisi belum diputuskan; jangan menyalin navigasi legacy secara otomatis.

Sebelum menambah kode, cocokkan file aktual dan lokasi tanggung jawab dengan struktur frontend dalam `architecture.md`: komposisi di `app`, alur milik domain di `features/<domain>`, komponen UI dasar di `components/ui`, dan utilitas lintas feature yang benar-benar dipakai di `lib` atau `components/shared`. Perbaiki penyimpangan yang termasuk cakupan tugas; catat yang tersisa. Jangan membuat folder kosong atau memindahkan kode di luar cakupan hanya demi menyerupai diagram.

Rancang alur dan struktur feature sesuai tugas, gunakan token dan komponen shadcn yang telah ada, lalu hubungkan kontrak API yang disepakati. Gunakan `react-router` untuk routing halaman dan batas sesi (`GuestRoute`/`ProtectedRoute`), komponen `Sidebar` shadcn/ui pada App Shell (`src/app/AppShell.tsx`) untuk navigasi area terlindungi, serta `react-hook-form` + `zod` (`@hookform/resolvers/zod`) di `features/<domain>/schemas/` untuk validasi formulir. Tangani loading, kosong, pagination, error code dan field validation, izin ditolak serta request ID aman. Ikuti pengecualian 204/file dan jangan cache data sensitif lintas sesi/scope. Pastikan tampilan mobile, label, fokus, navigasi keyboard dan status yang tidak bergantung pada warna. Hindari mengungkap keluhan UKS atau informasi lain di luar haknya.

Gunakan tipe endpoint/schema dari `src/lib/api.generated.ts` yang dihasilkan dari `rewrite/openapi/openapi.yaml`; jangan menulis duplikat DTO sebagai kontrak lain atau mengedit file generated. Gunakan validasi runtime pada data tidak tepercaya: tipe TypeScript tidak memvalidasi JSON. Jika API belum ada di OpenAPI atau perilakunya berbeda, selaraskan backend dan OpenAPI bersama, jangan mengarang tipe; jalankan pemeriksaan pada `rewrite/docs/openapi.md`.

Uji alur dan integrasi yang relevan dengan fixture aman; labeli mock atau API yang belum tersedia. Penyembunyian UI bukan otorisasi. Catat hasil, keterbatasan dan sisa pekerjaan; jangan menyatakan slice selesai hanya karena halaman dirender.

Untuk administrasi akses, lihat [V0f](../../../rewrite/docs/access-scope-transition.md): saat target sudah tersedia, tampilkan permission role, kelompok/asrama akun, cakupan penuh eksplisit dan grant yang menunggu review dengan jelas. Backend, kontrak dan frontend telah diselaraskan; periksa bukti verifikasi pada STATUS.
