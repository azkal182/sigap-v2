---
name: sigap-session
description: Memulai, melanjutkan, dan menyerahkan pekerjaan pada rewrite SIGAP berdasarkan status repo dan bukti aktual; gunakan untuk setiap tugas rewrite, bukan sebagai pengganti instruksi pengguna.
---

# Sesi rewrite SIGAP

1. Baca `AGENTS.md`, `rewrite/STATUS.md`, `rewrite/BACKLOG.md`, `rewrite/docs/decisions.md` dan peta `rewrite/README.md`; periksa branch, status Git, file relevan dan bukti implementasi/tes. Dokumentasi yang menyatakan selesai tidak cukup tanpa bukti.
2. Identifikasi slice yang relevan, perubahan pengguna yang sudah ada, keputusan terbuka dan apa yang benar-benar diminta pengguna saat ini. Jangan otomatis mulai slice berikutnya.
Untuk setiap tugas pengembangan fase yang menyentuh data, periksa [migrasi bertahap](../../../rewrite/docs/data-and-shadow.md#migrasi-bertahap-untuk-pratinjau-lokal), status migrasi aktual dan data yang diperlukan. Sertakan rencana migrasi data legacy yang relevan ke database pratinjau persisten yang telah diotorisasi, atau catat alasan dan tahap penyelesaiannya bila fase tidak memiliki sumber legacy atau belum siap. Ini tidak memerintahkan migrasi pada tugas dokumentasi atau frontend murni, dan tidak mengubah batas otorisasi pengguna.

3. Pilih sumber sesuai jenis bukti: instruksi pengguna terbaru menentukan tujuan; `decisions.md` mencatat keputusan yang disepakati; kode dan hasil tes aktual membuktikan implementasi; audit/legacy menyediakan referensi dengan keterbatasannya. Jika sumber bertentangan, jangan menyamakan rencana dengan kenyataan: laporkan perbedaan, perbarui status berdasarkan bukti, dan klarifikasi aturan bisnis yang benar bila perlu.
4. Baca dokumen teknis dan skill lokal yang berkaitan. Jika keputusan penting belum ada, jangan membuatnya sendiri; tanyakan sambil melanjutkan pekerjaan independen.
   Untuk implementasi, bandingkan struktur dan tanggung jawab file aktual dengan `rewrite/docs/architecture.md` sebelum mengubah kode. Tentukan lokasi setiap tanggung jawab baru; perbaiki penyimpangan yang termasuk cakupan tugas. Jika penyimpangan di luar cakupan atau belum diperbaiki, catat file, dampak dan pekerjaan tersisa di `STATUS.md`, serta jangan menyatakan bagiannya selesai.
   Untuk tugas yang mengubah API, gunakan `sigap-api-contract` dan sinkronkan OpenAPI serta tipe generated dalam perubahan yang sama, termasuk ketika tugas hanya backend.
5. Setelah perubahan yang memengaruhi status/keputusan, perbarui `STATUS.md` dan backlog/keputusan seperlunya: bukti, pemeriksaan aktual, sisa pekerjaan, hambatan dan langkah berikutnya. Jangan mengklaim hasil uji yang tidak dijalankan. Pertahankan perubahan lain.
6. Respons akhir menjelaskan hasil, lokasi, verifikasi dan keterbatasan. Jangan memasukkan data pribadi atau secret dari dump.

Untuk pekerjaan akses, baca [transisi V0f](../../../rewrite/docs/access-scope-transition.md): backend, migrasi pratinjau dan frontend telah menerapkan model baru; penerimaan pengguna masih tersisa. Jangan memilih backlog selanjutnya tanpa instruksi pengguna.
