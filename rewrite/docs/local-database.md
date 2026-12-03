# Database lokal untuk rewrite

Status: Compose PostgreSQL 16 diuji melalui proyek sementara dengan ketiga service sehat, database terpisah dan port loopback; volume uji telah dibersihkan. Restore dump, isolasi jaringan antar-container dan recovery Compose belum diuji.

| Service | Profil | Database | Port localhost default | Kegunaan |
|---|---|---|---:|---|
| `db-rewrite` | default | `sigap_rewrite_dev` | 55432 | Schema rewrite dan fixture sintetis |
| `db-legacy-copy` | `migration` | `sigap_legacy_copy` | 55433 | Salinan backup legacy terisolasi, hanya setelah target diverifikasi |
| `db-shadow` | `shadow` | `sigap_shadow_test` | 55434 | Replay shadow terisolasi |

Ketiganya memakai volume dan akun terpisah; port hanya bind `127.0.0.1`. DB/akun ini khusus lokal dan memiliki hak administratif untuk inisialisasi database-nya; bukan model hak minimum production. Service berbagi jaringan default Compose, sehingga pemisahan ini bukan isolasi jaringan antar-container; setiap proses dengan koneksi dan kredensial yang sesuai tetap dapat mengakses database. Port loopback membatasi akses jaringan, bukan akses oleh user lokal lain. Docker host pada WSL/Windows mungkin menangani bind/mount secara berbeda: verifikasi perilaku deployment lokal sebelum memasukkan backup. Tiap port dapat diubah dengan variabel Compose masing-masing bila bentrok.

## Menyiapkan

1. Nyalakan Docker Desktop dan pastikan Linux engine dapat diakses. Dari folder `rewrite/`, buat `.env` lokal yang tidak di-commit, dengan tiga variabel `SIGAP_REWRITE_DB_PASSWORD`, `SIGAP_LEGACY_COPY_DB_PASSWORD`, `SIGAP_SHADOW_DB_PASSWORD`, masing-masing berisi password lokal acak yang berbeda. Compose memvalidasi semua variabel ini meskipun profil belum aktif. Jangan menempelkan password asli ke chat, log, perintah yang terekam history atau issue.
2. Jalankan `docker compose config -q` untuk validasi format tanpa mencetak konfigurasi. Kemudian `docker compose up -d db-rewrite`; aktifkan yang dibutuhkan dengan `docker compose --profile migration up -d db-legacy-copy` dan/atau `docker compose --profile shadow up -d db-shadow`. Ini dapat mengunduh image `postgres:16`; versi major bukan digest yang terkunci, jadi tetapkan digest yang telah diuji sebelum CI/cutover.
3. Periksa health dan target spesifik dengan `docker compose ps`; service/volume di atas tidak menggunakan nama database produksi. Koneksi aplikasi harus dikonfigurasi eksplisit untuk service yang benar, tanpa fallback. Password `POSTGRES_PASSWORD` hanya berlaku saat volume pertama diinisialisasi; mengubah `.env` tidak otomatis mengganti password dalam volume lama.

## Data pratinjau bertahap

Pengguna telah mengotorisasi data asli pada target rewrite lokal persisten untuk fase yang dikerjakan. Target awal dan hasilnya tercatat di [migration/README](../migration/README.md); volume tersebut dapat berisi data sensitif dan perubahan pengguna. Untuk fase berikutnya gunakan migrasi tambahan yang diuji pada database terpisah, verifikasi target dan backup/recovery sesuai risiko, dan pertahankan mapping serta data yang sudah ada. Import awal menolak target terisi; jangan reset atau restore di atas volume untuk melanjutkan fase. Pratinjau bukan produksi atau sinkronisasi otomatis.

## Backup dan siklus hidup

- Compose tidak me-mount dump dan tidak menjalankan restore otomatis. Sebelum memakai dump sensitif, baca [data dan shadow](data-and-shadow.md), pastikan identitas host/service/database/volume, status isi target dan sumber. Restore hanya ke salinan uji yang diketahui kosong, setelah prosedur restore dan pemeriksaan target disiapkan; jangan menampilkan isi dump. File dump tetap di `docs/data/` yang diabaikan Git.
- `docker compose stop` menghentikan service tanpa menghapus data. Volume bersifat persisten dan dapat mengandung data sensitif; batasi akses host dan rencanakan pembersihan terotorisasi. Jangan menjalankan `docker compose down -v`, menghapus volume atau me-restore di atas data tanpa memastikan target dan otorisasi. Tidak ada konfigurasi ini yang menyentuh produksi.
- Ganti password lokal sesuai kebutuhan sebelum database dibuat, batasi akses `.env`, dan jangan menyimpan backup di image, Git, log atau konteks build. Konektivitas tiga DB, isolasi, restore/recovery, migrasi, dan shadow baru dapat dinyatakan terbukti setelah diuji nyata dengan Docker berjalan.

Konfigurasi lengkap untuk Compose dan launcher pratinjau tersedia di [`rewrite/.env.example`](../.env.example). `scripts/run-local-backend.sh` membaca `rewrite/.env`, membentuk URL database dari password lokal, dan memperlakukan variabel anggota serta token metrics yang kosong sebagai nonaktif. Isi `SIGAP_MEMBER_API_BASE_URL` dan `SIGAP_MEMBER_API_KEY` sekaligus, kemudian mulai ulang backend untuk mengaktifkan integrasi; mengisi salah satu saja membuat konfigurasi ditolak. Binary backend yang dijalankan langsung membaca environment proses, bukan `.env` secara otomatis. `SIGAP_BACKEND_ORIGIN` opsional untuk proses Vite dan bukan otomatis dimuat dari `rewrite/.env`.
