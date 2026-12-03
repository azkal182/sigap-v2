# Petunjuk kerja SIGAP

Berlaku untuk seluruh repo. Instruksi pengguna terbaru dan instruksi sistem/developer tetap didahulukan. `src/`, `prisma/` dan konfigurasi root adalah legacy; rewrite berada di `rewrite/`. Jangan mengubah legacy di luar tugas yang disetujui.

## Mulai setiap tugas

1. Periksa `git status --short --branch`, perubahan yang sudah ada dan file relevan; jangan menimpa pekerjaan pengguna.
2. Baca [`rewrite/STATUS.md`](rewrite/STATUS.md), [`rewrite/BACKLOG.md`](rewrite/BACKLOG.md) dan [`rewrite/docs/decisions.md`](rewrite/docs/decisions.md). Baca [`rewrite/README.md`](rewrite/README.md) untuk peta dokumen, lalu hanya referensi domain/teknis yang terkait tugas.
3. Cocokkan status dengan kode, tes, migrasi, riwayat Git yang terlihat dan bukti aktual. Status bukan bukti bahwa fitur benar-benar berfungsi. Jika berbeda, catat perbedaan dan perbaiki status berdasarkan bukti.
4. Untuk pekerjaan rewrite, baca [`.agents/skills/sigap-session/SKILL.md`](.agents/skills/sigap-session/SKILL.md), lalu skill lain yang cocok di [`.agents/skills/`](.agents/skills/). Skill disimpan di lokasi proyek Codex; baca file yang relevan secara eksplisit bila katalog sesi belum memuatnya.
5. Ikuti permintaan pengguna saat ini, bukan secara otomatis mengerjakan backlog berikutnya. Bila aturan bisnis penting belum diputuskan, kerjakan bagian independen dan minta keputusan sebelum membuat perilaku yang bergantung padanya.

Pilih skill berdasarkan pekerjaan: `sigap-legacy-analysis` untuk menelusuri sistem lama; `sigap-backend-module` untuk backend; `sigap-frontend-flow` untuk frontend; `sigap-api-contract` untuk kontrak API; `sigap-observability` untuk logging, tracing, metrics dan monitoring; `sigap-vertical-slice` untuk alur lintas lapisan; `sigap-data-safety` untuk dump, migrasi atau shadow; dan `sigap-quality` untuk verifikasi. Baca hanya yang relevan selain `sigap-session`.

Setiap penambahan, perubahan atau penghapusan API backend wajib menyinkronkan [`rewrite/openapi/openapi.yaml`](rewrite/openapi/openapi.yaml), tipe frontend yang dihasilkan dan uji kontrak dalam perubahan yang sama, termasuk tugas backend saja. Ikuti [`rewrite/docs/openapi.md`](rewrite/docs/openapi.md) dan skill `sigap-api-contract`; jangan menyatakan selesai jika pemeriksaan sinkronisasi belum lulus atau belum dapat dijalankan.

Untuk setiap fase pengembangan dengan data legacy yang relevan, sertakan atau catat pemetaan, uji terisolasi dan migrasi tambahan ke database pratinjau lokal persisten yang telah diotorisasi sesuai [aturan migrasi bertahap](rewrite/docs/data-and-shadow.md#migrasi-bertahap-untuk-pratinjau-lokal). Pertahankan data, perubahan pengguna dan UUID yang sudah ada; jangan jalankan importer awal pada target terisi. Jika fase tidak memiliki sumber legacy atau migrasi belum aman, jelaskan alasannya dan pekerjaan tersisa. Tugas dokumentasi atau frontend murni tidak otomatis memerlukan penulisan database.

Untuk fitur, periksa bagian relevan dari [`domain-rules.md`](rewrite/docs/domain-rules.md), [`traceability.md`](rewrite/docs/traceability.md), [`architecture.md`](rewrite/docs/architecture.md), [`observability.md`](rewrite/docs/observability.md) dan [`access-matrix.md`](rewrite/docs/access-matrix.md). Peta ini membantu mencari bukti, bukan menggantikan penelusuran kode atau keputusan pengguna. Hak yang masih tentatif bukan persetujuan.

Sebelum implementasi, baca bagian relevan dari [`legacy-audit-detail.md`](rewrite/docs/legacy-audit-detail.md), [`legacy-api-inventory.md`](rewrite/docs/legacy-api-inventory.md), [`migration-mapping.md`](rewrite/docs/migration-mapping.md), [`database-design.md`](rewrite/docs/database-design.md), [`api-contract.md`](rewrite/docs/api-contract.md), [`api-response-standard.md`](rewrite/docs/api-response-standard.md) dan [`implementation-plan.md`](rewrite/docs/implementation-plan.md). Skema dan API di dokumen adalah **draft**, bukan implementasi atau keputusan final. Verifikasi call site legacy, data dan keputusan yang terkait slice; jangan menganggap seluruh legacy telah diaudit.

## Saat selesai atau menyerahkan pekerjaan

Untuk perubahan yang memengaruhi implementasi, keputusan, urutan, status atau hasil validasi rewrite, perbarui `STATUS.md` dan, bila berubah, `BACKLOG.md` serta dokumen terkait dalam perubahan yang sama. Cantumkan bukti dan pemeriksaan yang benar-benar dilakukan, sisa pekerjaan, hambatan dan langkah lanjutan. Jangan menandai selesai berdasarkan rencana, perkiraan, hasil agent lain yang belum diperiksa, atau pengujian yang tidak dijalankan. Jika tidak ada perubahan keadaan proyek, jangan mengubah status hanya untuk mencatat percakapan.

Jangan mengungkap data pribadi, hash, kredensial atau isi dump dalam output, fixture, log atau dokumen. `docs/data/` adalah backup sensitif yang diabaikan Git; jangan modifikasi atau gunakan sebagai database aktif. Untuk restore, migrasi atau shadow baca `.agents/skills/sigap-data-safety/SKILL.md`. Jangan mengubah, mencoba keamanan atau mengirim data ke lingkungan produksi/integrasi eksternal tanpa otorisasi yang relevan. Jangan membuat commit, push atau deployment kecuali diminta.
