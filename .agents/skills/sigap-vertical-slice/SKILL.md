---
name: sigap-vertical-slice
description: Merancang atau mengimplementasikan perubahan fitur SIGAP sebagai alur pengguna vertikal lintas UI, API, otorisasi, data dan tes yang relevan.
---

# Vertical slice SIGAP

Baca `rewrite/BACKLOG.md`, `rewrite/docs/decisions.md`, `rewrite/docs/architecture.md`, dan dokumen domain terkait. Nyatakan aktor, hasil, cakupan, keputusan yang dibutuhkan dan bukti penerimaan sebelum memilih file. Sertakan frontend, API, penyimpanan, validasi dan otorisasi sejauh relevan pada tugas; tugas parsial yang diminta pengguna tetap boleh dikerjakan, tetapi jangan tandai slice selesai.

Ikuti batas `architecture.md`, `engineering.md`, `api-response-standard.md`, `observability.md` dan `access-matrix.md` yang relevan. Gunakan data sintetis, periksa putra/putri dan asrama di server, serta pastikan error dan keadaan kosong dapat dipahami. Untuk perubahan waktu, izin, UKS atau pengajar pengganti, jangan menetapkan aturan yang masih terbuka. Tulis pengujian yang menguji hasil dan risiko, bukan mencerminkan implementasi. Perbarui kontrak dan status setelah verifikasi.

Jika slice mengubah API, sinkronkan OpenAPI, tipe generated dan uji backend terhadap kontrak sesuai `rewrite/docs/openapi.md`, termasuk ketika UI dikerjakan terpisah.
