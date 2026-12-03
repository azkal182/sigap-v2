# Analisis arsitektur akses untuk rewrite

Status: **analisis; backend, migrasi pratinjau dan frontend model target diterapkan; pengguna mengonfirmasi hasilnya sesuai untuk cakupan lokal**. Cakupan pemeriksaan adalah akses akun, permission, putra/putri dan asrama pada V0/V0a/V0e; bukan audit lengkap keamanan seluruh aplikasi atau bukti kesiapan produksi. Pemeriksaan berikut bersifat pembacaan kode dan tes yang sudah ada, bukan pengujian ulang seluruh alur maupun pemeriksaan beban.

## Kesimpulan

Rekomendasi untuk SIGAP: role mengelompokkan permission; cakupan kelompok dan asrama ditetapkan pada akun. Akses domain adalah gabungan syarat yang relevan: sesi valid, permission, cakupan kelompok, cakupan objek, serta relasi dan aturan domain. Setiap syarat berdiri sendiri dan diperiksa server. Satu model scope tidak menggantikan aturan akses jadwal, pasangan pengajar, UKS, audit atau integrasi. Keputusan target menggantikan penggabungan asrama role dan user; implementasi backend kini memakai model baru; bukti lama di bawah dipertahankan sebagai konteks. Lihat [rencana transisi](access-scope-transition.md).

## Bukti dan masalah saat ini

1. Di legacy, [`get-user-permissions`](../../src/lib/services/get-user-permissions.ts) menggabungkan asrama role dan user dan menerapkan override; [`permissions.ts`](../../src/lib/auth/permissions.ts) memeriksa asrama langsung dan mengembalikan hasil override sebelum pemeriksaan scope. [`permit.service.ts`](../../src/features/permit/permit.service.ts) juga membaca asrama langsung pada jalur tertentu. Ini membuktikan ada perbedaan statis antarjalur, bukan bahwa semua jalur aktif atau dieksploitasi pada produksi. Migrasi tidak boleh menganggap satu fungsi mewakili seluruh perilaku legacy.
2. Rewrite menyimpan [`access_role_dormitories` dan `access_user_dormitories`](../backend/migrations/20261130000001_v0_foundation.sql) dan menggabungkannya di [`access_effective_dormitories`](../backend/migrations/20261202000000_v0a_admin_audit.sql). Kelompok hanya disimpan pada user. Penambahan kelompok dapat mengaktifkan hak asrama role yang sebelumnya tidak efektif; pencabutan asrama langsung tidak mencabut asrama yang berasal dari role.
3. Pembatasan V0 berada pada query [`student/infrastructure.rs`](../backend/src/modules/student/infrastructure.rs); `/access/me` memakai fungsi cakupan dan memfilter kelompok, sedangkan V0e memiliki syarat sendiri di [`audit/infrastructure.rs`](../backend/src/modules/audit/infrastructure.rs). Perubahan harus menyelaraskan seluruh jalur tersebut, bukan hanya UI atau fungsi database.
4. [`access_is_user_within_authority`](../backend/migrations/20261202000000_v0a_admin_audit.sql) juga membandingkan asrama mentah target dengan asrama yang dapat dikelola actor. Asrama target yang belum efektif karena kelompok dapat membatasi kemampuan admin mengelola akun tersebut; ini harus dipertimbangkan saat transisi. Cakupan dormant tidak boleh diam-diam berubah menjadi akses aktif.
5. Role/user detail dan request API menyajikan `dormitoryIds`, `directDormitoryIds` dan permission override; role form dan account form serta importer dan bootstrap bergantung pada bentuk lama. Perubahan kontrak bersifat breaking untuk konsumen saat ini dan perlu disinkronkan secara atomik.
6. Pada migrasi awal [import](../migration/import-v0-local.sql), relasi role/user disimpan terpisah. Pengguna pratinjau dapat mengubah akun dan hak setelahnya; dump tidak boleh dijadikan sumber tunggal untuk merekonstruksi kondisi pratinjau terbaru.
7. Audit V0e saat ini mengambil snapshot hak dalam transaksi repeatable read. Revokasi bersamaan dengan pembacaan sensitif belum dibuktikan perilakunya; penilaian/ujinya perlu mendefinisikan kapan revokasi mulai berlaku, bukan menyatakan ada bypass tanpa reproduksi.

## Rekomendasi model

- **Akun:** status, satu role seperti implementasi sekarang, kelompok eksplisit dan daftar asrama eksplisit. Daftar kosong berarti tidak punya akses ke objek yang memerlukan scope; tidak berarti semua. Tidak menyimpulkan kelompok pengguna dari jenis kelamin asrama.
- **Role:** hanya paket permission operasi. Role tidak menentukan asrama dan tidak otomatis memberikan kelompok. Setiap perubahan role memerlukan audit dan penilaian dampak terhadap pengguna, serta pembatasan delegasi yang setara dengan hak pemberi.
- **Override permission:** untuk kompatibilitas yang telah disepakati, pertahankan allow/deny per akun dengan prioritas eksplisit atas role. Override tidak boleh melewati pembatasan kelompok, asrama atau relasi domain. Apakah override allow layak dibatasi lebih lanjut adalah keputusan kebijakan terpisah; jangan menghapus override legacy tanpa pemetaan dan pengujian.
- **Cakupan efektif:** untuk data santri, gabungan syarat permission + kelompok akun cocok dengan kelompok santri + asrama akun cocok dengan asrama santri; kondisi lain tetap berlaku. Santri tanpa asrama tidak otomatis terlihat dan memerlukan kebijakan khusus yang belum diputuskan.
- **Hak admin penuh:** pilihan akun individual yang eksplisit, bukan asumsi berdasarkan nama role. Pengguna memutuskan admin yang berwenang penuh harus otomatis mencakup asrama baru; backend sudah memiliki mode penuh eksplisit pada akun, termasuk asrama baru; frontend penetapannya tersedia dan pengguna mengonfirmasi hasilnya sesuai. Hak audit penuh dan hak khusus detail UKS tetap terpisah dari nama admin.
- **Template opsional:** template boleh membantu mengisi form saat pembuatan akun; salin hasil ke akun setelah admin meninjau. Template bukan sumber hak runtime dan perubahan template tidak mengubah akun lain secara diam-diam. Ini usulan, bukan persyaratan implementasi awal.
- **Otorisasi domain:** pengajar/pengganti memerlukan pemeriksaan kepemilikan jadwal atau relasi pengganti yang berlaku; akses UKS rincian memerlukan hak khusus; sumber default izin absensi hanya minimum. Bagaimana scope asrama berinteraksi dengan jadwal dan kasus santri berpindah masih perlu keputusan dan implementasi domain.

## Usulan migrasi aman

1. Ambil snapshot transaksional kondisi rewrite aktual: user, role, permission, override, kelompok, penetapan asrama langsung dan dari role; pertahankan UUID dan asal. Backup serta latihan restore sesuai risiko. Jangan mengubah migration SQL yang telah diterapkan; buat migration berversi baru.
2. Hitung per user hasil gabungan sebelum perubahan, asal setiap grant, serta irisan kelompok dan data efektif. Daftar khusus: akun nonaktif, tanpa kelompok, tanpa role, asrama beda kelompok, override deny, asrama hanya-role, dan akun preview/admin. Hitung juga pengguna/asrama terdampak jika role digunakan bersama.
3. Klasifikasikan grant yang tidak sesuai kelompok sebagai **dormant**, jangan otomatis mengaktifkan atau membuangnya. Pengguna memilih simpan sebagai catatan untuk ditinjau dan tetapkan ulang secara eksplisit bila diperlukan; jangan menyalinnya sebagai grant yang otomatis aktif. Catat provenance dan rencana penyelesaian. Jangan menebak kelompok akun legacy.
4. Rencanakan perubahan role/user API, importer legacy, dokumentasi, bootstrap pratinjau, OpenAPI, tipe generated dan UI bersama. Permission dan asrama baru yang masuk kemudian harus memakai aturan yang dinyatakan eksplisit; role admin pratinjau saat ini mempunyai asrama pada role dan harus dimigrasikan juga.
5. Uji pada DB terpisah dengan fixture dan replay, kegagalan, rollback dan drift; rekonsiliasi per user dan per asrama sebelum/sesudah termasuk pengecualian. Baru kemudian, jika hasil aman dan disetujui sesuai aturan proyek, terapkan transaksi tambahan pada pratinjau persisten tanpa menimpa perubahan pengguna. Import awal tidak dijalankan ulang.
6. Siapkan rollback yang memperhitungkan perubahan hak setelah migrasi. Restore snapshot lama setelah ada write baru dapat menghilangkan perubahan; ini tidak cukup disebut rollback aman. Catat operasi dan prosedur rekonsiliasi untuk perubahan pasca-migrasi.

## Pengujian penerimaan sebelum perubahan dinyatakan selesai

- Matriks allow/deny: tanpa permission, role allow + override deny, role deny + override allow, tanpa kelompok, satu/dua kelompok, asrama cocok/berbeda, data tanpa asrama, akun nonaktif dan ID langsung lintas scope.
- Administrasi: actor dibatasi hak sendiri, peran yang dapat diberikan, target dengan hak lebih luas, pemberian/pencabutan asrama dan kelompok, role yang dipakai beberapa orang, akun sendiri, perubahan asrama baru serta role admin khusus; audit atomik dan pencabutan sesi bila relevan.
- List/detail, hitungan, pencarian, ekspor dan background job memfilter sebelum pagination/agregasi, dengan pengujian domain yang ada; konsumen baru tidak diperbolehkan memintas kebijakan. Uji pencabutan sesi/scope secara bersamaan dan definisikan semantik untuk permintaan yang sedang berjalan.
- Tes migrasi pada data sintetis dan salinan sumber terisolasi, termasuk semua UUID/mapping, provenance grant, exception dan drift. Periksa ulang pratinjau dan tidak mengaktifkan akun legacy tanpa otorisasi.
- Kontrak runtime dan generated type sesuai OpenAPI; UI memperlihatkan role, permission, kelompok, asrama, sumber override dan kondisi kosong secara jelas. Pengujian frontend tidak menggantikan pemeriksaan server.

## Keputusan yang belum ditetapkan

1. Admin berwenang penuh otomatis mencakup asrama baru (diputuskan pengguna); cara memberikan dan mencabut kewenangan penuh secara aman belum dirancang.
2. Cakupan dormant disimpan untuk ditinjau dan ditetapkan ulang secara eksplisit bila diperlukan (diputuskan pengguna); format review dan workflow teknis masih perlu dirancang.
3. Hak melihat santri tanpa asrama, riwayat asrama sebelumnya, serta batas scope bagi pengajar, UKS dan keamanan perlu diputuskan dalam domain terkait. Hak UKS khusus tidak otomatis mengikuti akses umum admin.
4. Ketentuan izin khusus per akun dan semantik revokasi request yang sudah berjalan perlu ditegaskan sebelum implementasi keamanan/konkurensi dinyatakan lengkap.
