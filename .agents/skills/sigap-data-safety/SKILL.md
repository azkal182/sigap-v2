---
name: sigap-data-safety
description: Menangani dump SIGAP, desain atau pelaksanaan migrasi, rekonsiliasi dan replay shadow pada lingkungan uji terisolasi.
---

# Data dan shadow SIGAP

Baca `rewrite/docs/data-and-shadow.md`, `rewrite/docs/decisions.md`, dan bagian audit terkait. Identifikasi sumber, cakupan, sensitivitas dan target sebelum tindakan; gunakan fixture sintetis bila cukup. Jangan menampilkan data individu, hash password atau credential. Jangan menghubungkan ke produksi atau memakai URL produksi/contoh sebagai fallback.

Restore/migrasi hanya pada target yang terbukti khusus uji dan terpisah; periksa isi serta efek skrip, hak dan keberadaan target sebelum eksekusi. Tindakan terhadap target yang sudah berisi data memerlukan penanganan sesuai otorisasi dan risiko. Validasi pemetaan dan pengecualian: entitas mendapat UUID baru, ID sumber CUID/UUID dipertahankan sebagai mapping stabil, FK dan riwayat direkonsiliasi; duplikat yang di-skip tidak membuktikan kesetaraan.

Untuk shadow, periksa snapshot/checkpoint, event coverage, actor, urutan, idempotensi dan isolasi side effect. Keberhasilan replay bukan bukti kelengkapan migrasi. Catat lingkungan dan hasil aktual tanpa PII; jangan menyimpulkan restore berhasil sebelum mengujinya.
