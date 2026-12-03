---
name: sigap-data-safety
description: Menangani dump SIGAP, desain atau pelaksanaan migrasi, rekonsiliasi dan replay shadow pada lingkungan uji terisolasi.
---

# Data dan shadow SIGAP

Baca `rewrite/docs/data-and-shadow.md`, `rewrite/docs/decisions.md`, dan bagian audit terkait. Identifikasi sumber, cakupan, sensitivitas dan target sebelum tindakan; gunakan fixture sintetis bila cukup. Jangan menampilkan data individu, hash password atau credential. Jangan menghubungkan ke produksi atau memakai URL produksi/contoh sebagai fallback.

Restore/migrasi hanya pada target nonproduksi yang terbukti terpisah, yaitu database uji sementara atau pratinjau lokal persisten yang telah diotorisasi; periksa isi serta efek skrip, hak dan keberadaan target sebelum eksekusi. Tindakan terhadap target yang sudah berisi data memerlukan penanganan sesuai otorisasi dan risiko. Validasi pemetaan dan pengecualian: entitas mendapat UUID baru, ID sumber CUID/UUID dipertahankan sebagai mapping stabil, FK dan riwayat direkonsiliasi; duplikat yang di-skip tidak membuktikan kesetaraan.

## Migrasi bertahap per fase

Pengguna mengotorisasi penggunaan backup untuk database pratinjau rewrite lokal yang persisten agar fitur yang selesai dapat dipantau dengan data asli. Untuk setiap fase yang memiliki padanan legacy: telusuri sumber dan dependensi, tentukan field/relasi yang didukung fase serta pengecualian, lalu siapkan migrasi tambahan yang mempertahankan mapping UUID dan data yang sudah ada. Jangan menjalankan ulang importer awal yang menolak target terisi; jangan menghapus, reset, restore di atas, atau menimpa perubahan pengguna. Jika target belum dapat diidentifikasi positif atau perubahan sumber/target memerlukan kebijakan yang belum diputuskan, berhenti pada bagian yang bergantung pada keputusan itu dan laporkan.

Uji fixture sintetis dan rollback/retry pada database sementara terpisah, lalu uji salinan backup terisolasi bila relevan. Sebelum menulis ke pratinjau persisten yang diotorisasi, verifikasi identitas target, keadaan dan backup/recovery yang sesuai risiko; lakukan perubahan transaksional, idempotent atau dengan penolakan drift yang eksplisit, rekonsiliasi count, ID, FK dan nilai penting, dan catat pengecualian secara aman. Verifikasi hasil lewat API/UI yang relevan dan perbarui status fase, sumber/snapshot, target, jumlah agregat, keterbatasan dan langkah berikutnya. Import lokal bukan sinkronisasi legacy, migrasi lengkap, persetujuan aktivasi akun atau cutover; jangan membuat hak, kelompok, riwayat, atau data yang belum pasti. Detail awal dan perintah ada di [migration/README.md](../../../rewrite/migration/README.md).

Untuk shadow, periksa snapshot/checkpoint, event coverage, actor, urutan, idempotensi dan isolasi side effect. Keberhasilan replay bukan bukti kelengkapan migrasi. Catat lingkungan dan hasil aktual tanpa PII; jangan menyimpulkan restore berhasil sebelum mengujinya.

Untuk migrasi hak V0f, ikuti [transisi akses](../../../rewrite/docs/access-scope-transition.md): rekonsiliasi snapshot aktual per user dan provenance role/user; simpan grant beda kelompok atau tanpa kelompok untuk review, jangan aktifkan otomatis atau menebak kelompok. Jaga perubahan pratinjau, UUID dan mapping; uji rollback/retry/drift sebelum migrasi tambahan.
