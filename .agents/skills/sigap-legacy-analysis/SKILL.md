---
name: sigap-legacy-analysis
description: Menelusuri alur dan aturan SIGAP legacy sebagai referensi rewrite, termasuk saat membedakan perilaku aktual, bug dan keputusan yang belum disepakati.
---

# Analisis legacy SIGAP

Baca `AGENTS.md`, `rewrite/STATUS.md`, `rewrite/docs/decisions.md` dan bagian relevan dari `docs/audit-pondasi-rewrite.md`. Mulai dari alur yang diminta, lalu telusuri halaman dan interaksi → action/API → validasi dan service → query/skema/transaksi → integrasi atau laporan yang terdampak. Ikuti call site dan implementasi aktif; bedakan komentar, UI, endpoint, migrasi dan dokumentasi dari perilaku yang benar-benar dijalankan.

Catat referensi file/fungsi, actor, input, hak/cakupan, transisi, tanggal Jakarta, efek samping, error dan perbedaan antarjalur. Tandai hasil sebagai fakta statis, hasil uji nyata, dugaan, atau keputusan pengguna; jangan anggap kode legacy atau dump membuktikan aturan yang benar. Jika perilaku belum jelas dan akan mengubah keputusan bisnis, tanyakan sebelum menetapkan, sambil meneruskan pekerjaan independen.

Periksa `rewrite/docs/feature-inventory.md` dan perbarui dokumen keputusan hanya bila penemuan atau keputusan yang diverifikasi mengubahnya. Jangan mengekspos data individu/secret, menjalankan perubahan di legacy, atau menyalin logika bermasalah tanpa keputusan.
