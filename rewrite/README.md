# Pengembangan ulang SIGAP

Sistem baru berfokus pada akademik, dengan asrama, fan dan kelas; keamanan keluar–kembali dan UKS tetap termasuk. Pendataan kependudukan dan kamar berada di luar cakupan baru. Kode legacy di root adalah referensi, bukan kontrak kebenaran.

Mulai setiap sesi dengan [STATUS](STATUS.md), [BACKLOG](BACKLOG.md), [keputusan](docs/decisions.md) dan pemeriksaan Git/kode. Instruksi wajib ada di [AGENTS.md](../AGENTS.md). Jika ada konflik, instruksi pengguna terbaru mengungguli dokumen proyek; keputusan yang berubah harus diperbarui pada sumbernya.

| Kebutuhan | Sumber |
|---|---|
| Status aktual, bukti dan serah terima | [STATUS.md](STATUS.md) |
| Urutan dan penerimaan vertical slice | [BACKLOG.md](BACKLOG.md) |
| Keputusan, pertanyaan dan batas produk | [decisions.md](docs/decisions.md) |
| Inventaris cakupan legacy dan rewrite | [feature-inventory.md](docs/feature-inventory.md) |
| Aturan domain dan skenario lintas fitur | [domain-rules.md](docs/domain-rules.md) |
| Peta bukti legacy ke backlog | [traceability.md](docs/traceability.md) |
| Arsitektur dan tanggung jawab direktori | [architecture.md](docs/architecture.md) |
| Logging, tracing, metrics dan operasi | [observability.md](docs/observability.md) |
| Matriks akses dan scope | [access-matrix.md](docs/access-matrix.md) |
| Aturan backend, frontend, API dan logging | [engineering.md](docs/engineering.md) |
| Data, migrasi dan shadow | [data-and-shadow.md](docs/data-and-shadow.md) |
| PostgreSQL lokal dan Compose | [local-database.md](docs/local-database.md) |
| Menjalankan dan memverifikasi F0 | [f0-development.md](docs/f0-development.md) |
| Autentikasi A0 backend dan batas uji | [a0-backend.md](docs/a0-backend.md) |
| Administrasi V0a backend dan serah terima frontend | [v0a-backend.md](docs/v0a-backend.md) |
| Struktur akademik V0c backend dan serah terima frontend | [v0c-backend.md](docs/v0c-backend.md) |
| Status dan kontrak backend absensi V1 | [v1-backend.md](docs/v1-backend.md) |
| Analisis legacy absensi V1 | [v1-legacy-analysis.md](docs/v1-legacy-analysis.md) |
| Analisis awal legacy V0d | [v0d-legacy-analysis.md](docs/v0d-legacy-analysis.md) |
| Backend V0d dan serah terima frontend | [v0d-backend.md](docs/v0d-backend.md) |
| Audit V0e backend dan serah terima frontend | [v0e-backend.md](docs/v0e-backend.md) |
| Audit kesiapan dan keterbatasan | [readiness-audit.md](docs/readiness-audit.md) |
| UX, aksesibilitas dan keamanan | [product-and-security.md](docs/product-and-security.md) |
| Tes, CI dan definition of done | [verification.md](docs/verification.md) |
| Audit legacy dan bukti awal | [audit pondasi](../docs/audit-pondasi-rewrite.md) |
| Alur legacy terperinci dan temuan data | [legacy-audit-detail.md](docs/legacy-audit-detail.md) |
| Analisis survei, dauroh dan kepengurusan | [legacy-survey-dauroh-leadership.md](docs/legacy-survey-dauroh-leadership.md) |
| Prioritas temuan, bukti dan tindak lanjut | [audit-register.md](docs/audit-register.md) |
| Daftar file halaman dan API legacy | [legacy-file-inventory.md](docs/legacy-file-inventory.md) |
| Metode dan penanda lokal seluruh handler API | [legacy-api-inventory.md](docs/legacy-api-inventory.md) |
| Rancangan tabel, relasi dan migrasi | [database-design.md](docs/database-design.md) |
| Rancangan audit aktivitas pengguna | [activity-audit-design.md](docs/activity-audit-design.md) |
| Pemetaan seluruh model database legacy | [migration-mapping.md](docs/migration-mapping.md) |
| Audit agregat dan pengecualian data migrasi | [migration-data-audit.md](docs/migration-data-audit.md) |
| Inventaris 321 field sumber migrasi | [migration-field-inventory.md](docs/migration-field-inventory.md) |
| Uji awal pemetaan UUID | [migration/README.md](migration/README.md) |
| Hasil dry run domain migrasi | [migration-domain-rehearsal.md](docs/migration-domain-rehearsal.md) |
| Alur login dan sumber identitas santri legacy | [legacy-identity-flow.md](docs/legacy-identity-flow.md) |
| Rancangan endpoint dan contoh kontrak | [api-contract.md](docs/api-contract.md) |
| Standar seluruh respons, status dan pagination API | [api-response-standard.md](docs/api-response-standard.md) |
| OpenAPI, tipe frontend dan pemeriksaan kontrak | [openapi.md](docs/openapi.md), [openapi.yaml](openapi/openapi.yaml) |
| Langkah teknis setiap slice | [implementation-plan.md](docs/implementation-plan.md) |
| Alur kerja agent | [skills proyek](../.agents/skills/) |

Dokumen adalah pondasi, bukan bukti bahwa aplikasi atau infrastruktur sudah dibuat. Folder implementasi dibuat saat slice memerlukannya. Keputusan dan kebutuhan yang belum terbukti harus tetap berstatus terbuka.
