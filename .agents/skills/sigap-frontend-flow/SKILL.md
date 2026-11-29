---
name: sigap-frontend-flow
description: Merancang dan mengimplementasikan alur frontend SIGAP dengan React/Vite dan shadcn/ui, termasuk integrasi API, aksesibilitas dan keadaan pengguna.
---

# Alur frontend SIGAP

Baca `rewrite/docs/product-and-security.md`, `architecture.md`, `api-response-standard.md`, `observability.md`, `decisions.md` dan slice terkait. Identifikasi peran, tugas, data yang boleh dilihat, langkah utama dan kondisi belum diputuskan; jangan menyalin navigasi legacy secara otomatis.

Sebelum menambah kode, cocokkan file aktual dan lokasi tanggung jawab dengan struktur frontend dalam `architecture.md`: komposisi di `app`, alur milik domain di `features/<domain>`, komponen UI dasar di `components/ui`, dan utilitas lintas feature yang benar-benar dipakai di `lib` atau `components/shared`. Perbaiki penyimpangan yang termasuk cakupan tugas; catat yang tersisa. Jangan membuat folder kosong atau memindahkan kode di luar cakupan hanya demi menyerupai diagram.

Rancang alur dan struktur feature sesuai tugas, gunakan token dan komponen shadcn yang telah ada, lalu hubungkan kontrak API yang disepakati. Tangani loading, kosong, pagination, error code dan field validation, izin ditolak serta request ID aman. Ikuti pengecualian 204/file dan jangan cache data sensitif lintas sesi/scope. Pastikan tampilan mobile, label, fokus, navigasi keyboard dan status yang tidak bergantung pada warna. Hindari mengungkap keluhan UKS atau informasi lain di luar haknya.

Uji alur dan integrasi yang relevan dengan fixture aman; labeli mock atau API yang belum tersedia. Penyembunyian UI bukan otorisasi. Catat hasil, keterbatasan dan sisa pekerjaan; jangan menyatakan slice selesai hanya karena halaman dirender.
