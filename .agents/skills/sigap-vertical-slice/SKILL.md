---
name: sigap-vertical-slice
description: Merancang atau mengimplementasikan perubahan fitur SIGAP sebagai alur pengguna vertikal lintas UI, API, otorisasi, data dan tes yang relevan.
---

# Vertical slice SIGAP

Baca `rewrite/BACKLOG.md`, `rewrite/docs/decisions.md`, `rewrite/docs/architecture.md`, dan dokumen domain terkait. Nyatakan aktor, hasil, cakupan, keputusan yang dibutuhkan dan bukti penerimaan sebelum memilih file. Sertakan frontend, API, penyimpanan, validasi dan otorisasi sejauh relevan pada tugas; tugas parsial yang diminta pengguna tetap boleh dikerjakan, tetapi jangan tandai slice selesai.

Ikuti batas `architecture.md`, `engineering.md`, `api-response-standard.md`, `observability.md` dan `access-matrix.md` yang relevan. Gunakan data sintetis, periksa putra/putri dan asrama di server, serta pastikan error dan keadaan kosong dapat dipahami. Untuk perubahan waktu, izin, UKS atau pengajar pengganti, jangan menetapkan aturan yang masih terbuka. Tulis pengujian yang menguji hasil dan risiko, bukan mencerminkan implementasi. Perbarui kontrak dan status setelah verifikasi.

Untuk setiap slice yang memiliki data legacy, sertakan pemetaan dan migrasi bertahap ke pratinjau lokal persisten sesuai [data-and-shadow](../../../rewrite/docs/data-and-shadow.md#migrasi-bertahap-untuk-pratinjau-lokal), berikut uji terisolasi dan rekonsiliasinya. Jika data tidak ada, fitur baru, atau migrasi belum aman/siap, catat alasan, batas dan pekerjaan lanjutan; jangan menganggap data produksi atau riwayat lengkap. Tugas parsial frontend tetap tidak mewajibkan agent frontend menulis database.

Jika slice mengubah API, sinkronkan OpenAPI, tipe generated dan uji backend terhadap kontrak sesuai `rewrite/docs/openapi.md`, termasuk ketika UI dikerjakan terpisah.
