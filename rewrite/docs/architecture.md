# Arsitektur dan struktur direktori rewrite

Status: **standar arsitektur**; implementasi fondasi telah dimulai, tetapi belum ada benchmark. Target modular monolith: satu backend Rust, frontend React/Vite + shadcn/ui, PostgreSQL, dan proses worker hanya ketika diperlukan. Worker memakai use case yang sama, bukan salinan aturan bisnis. Legacy tetap di root repo sebagai referensi; semua aplikasi baru di `rewrite/`. Hindari microservice, cache dan infrastruktur tambahan tanpa kebutuhan terukur.

## Struktur root

```text
rewrite/
  backend/                  # aplikasi Rust dan akses DB baru
  frontend/                 # aplikasi React/Vite
  migration/                # mapping legacy, transformasi, rekonsiliasi
  shadow/                   # adaptor/replay uji; bukan domain implementasi kedua
  docs/                     # kontrak, aturan, keputusan dan hasil audit
  openapi/                  # kontrak HTTP berversi dan tooling tipe/tes
  BACKLOG.md                # urutan dan penerimaan slice
  STATUS.md                 # kondisi aktual dan pekerjaan berikutnya
```

Ini struktur target: folder dibuat ketika dibutuhkan, bukan bukti ada runtime. Toolchain, framework HTTP, library DB, deploy dan versi diputuskan F0 berdasarkan kebutuhan uji; jangan membuat kontrak khusus framework sebagai domain. Semua konfigurasi memakai environment terverifikasi, tanpa fallback produksi atau secret di repo.

## Backend Rust

```text
backend/
  Cargo.toml, Cargo.lock
  src/
    main.rs                 # bootstrap, konfigurasi, shutdown; tanpa aturan bisnis
    app.rs                  # perakitan dependency, router, middleware, lifecycle
    config.rs               # parse dan validasi environment, tanpa mencetak secret
    shared/
      auth/                 # identitas tervalidasi, policy/scope bersama
      db/                   # pool dan transaksi umum, bukan query domain
      errors/               # klasifikasi kesalahan dan pemetaan umum
      observability/        # logging, trace, metrics, redaksi dan konfigurasi
      time/                 # konversi instant/tanggal operasional Jakarta
    modules/
      system/               # endpoint teknis health dan metrics, bukan aturan bisnis
      attendance/           # contoh batas domain; modul lain dibuat saat diperlukan
        mod.rs              # public interface modul dan perakitan internal
        domain/             # entitas, nilai, aturan murni dan error domain
        application/        # use case, actor/scope, transaksi dan kontrak port
        infrastructure/     # query SQL, adapter eksternal dan implementasi port
        transport/          # handler HTTP, validasi sintaks, DTO dan mapping error
      identity/             # akun/sesi/policy; tanpa profil kependudukan
      ...                   # student, academic structure, schedule, UKS, gate dst.
    bin/                    # entry point worker/migrator hanya bila diperlukan
  migrations/               # migrasi database rewrite berurutan dan immutable
  tests/                    # integrasi DB/API/lintas modul, fixture sintetis
```

`domain`, `application`, `infrastructure`, `transport` adalah batas tanggung jawab, bukan kewajiban membuat folder/file kosong; modul sederhana boleh memakai file setara. Contoh nama bukan janji nama framework atau modul sudah ada.

### Arah dependensi dan transaksi

1. `transport → application → domain`; `infrastructure` mengimplementasikan port yang dimiliki application/domain. `app.rs` merakit implementasi. Domain tidak mengimpor HTTP, SQL, session, env, logger, framework atau DTO; transport tidak melakukan query SQL atau memutuskan aturan bisnis.
2. Setiap use case menerima actor/scope dari server terverifikasi dan input tervalidasi. Validasi bentuk di boundary, invariant dan otorisasi objek pada use case/domain; frontend bukan batas keamanan. `shared/auth` menyuplai mekanisme, sedangkan keputusan domain tetap pada use case.
3. Application menetapkan batas satu transaksi untuk efek yang harus atomik, termasuk audit mutasi dan klaim absensi pertama; repository memakai koneksi/transaction yang diberikan. Jangan membuka transaksi tersembunyi per item dan jangan menahan transaksi DB saat panggilan jaringan. Integrasi eksternal memakai state/outbox/kompensasi yang dapat direkonsiliasi, bukan klaim transaksi atomik lintas sistem.
4. Modul lain tidak mengakses tabel privat langsung: gunakan interface/use case pemilik, atau query baca lintas domain yang jelas pemiliknya dengan izin dan tes. Hindari circular dependency. Laporan lintas domain boleh menggunakan query baca teroptimasi sebagai adapter laporan; definisi aturan tetap terdokumentasi pada pemilik domain.
5. `shared/` hanya untuk mekanisme yang benar-benar dipakai lintas domain; tidak boleh berisi service raksasa, aturan UKS/absensi, atau akses bypass otorisasi. Jangan memperkenalkan repository/trait per fungsi jika tidak mengisolasi batas atau memudahkan tes yang bermakna.
6. UUID internal baru; ID legacy, NIS dan ID eksternal ditangani sesuai [desain database](database-design.md). Migrasi DB terpisah dari transformasi data legacy; tidak mengubah file migrasi yang sudah dijalankan pada lingkungan bersama.

### Unit kerja transaksional V0d

V0d memakai variasi batas transaksi yang lebih sempit dari butir 3: application menentukan satu use case, memvalidasi input dan memanggil satu port unit kerja yang spesifik; adapter PostgreSQL membuka serta menutup **satu transaksi untuk keseluruhan unit kerja itu**. Pengecualian ini digunakan karena pemeriksaan sesi, permission, cakupan, konflik lintas asrama, perubahan, dan audit harus menggunakan kunci dan keadaan database yang sama. Application dan domain tetap tidak bergantung pada SQL/HTTP; aturan waktu slot dan keputusan konfirmasi konflik yang murni berada di domain. Adapter tidak boleh menyembunyikan transaksi per item, memanggil layanan jaringan, menerima actor dari client, atau memecah perubahan dan audit menjadi commit terpisah.

Untuk variasi ini, operasi harus menyediakan tes perubahan hak/cakupan, konfirmasi usang, konkurensi dan rollback ketika audit gagal sesuai risiko; keputusan domain murni tidak boleh diduplikasi dalam query atau handler. Struktur `teaching/transport/` dipisah menurut pengajar, jadwal/slot dan wali kelas; `teaching/infrastructure.rs` mengimplementasikan port database dan saat ini masih besar, sehingga pemecahan adapter lebih lanjut adalah pekerjaan pemeliharaan, bukan alasan menambah bypass ke domain lain.

V1 menggunakan pola satu unit kerja PostgreSQL yang sama untuk transaksi pengisian dan koreksi absensi: validasi input dan port ada di application, sementara adapter mengunci sesi, permission, scope, roster, klaim, perubahan dan audit dalam satu transaksi. Aturan set roster dan status berada di domain. Pola ini masih **dalam pengerjaan**; rollback ketika audit gagal telah lulus uji sintetis; review aturan tanggal lintas versi serta kelengkapan shadow dan akses historis tetap diperlukan sebelum V1 dinyatakan selesai. Adapter tidak boleh memanggil jaringan atau membuat commit terpisah untuk tiap santri.

### Pembuatan modul

Telusuri alur legacy dan keputusan → tulis skenario, actor, scope dan invariant → tetapkan model/mapping data dan transaksi → desain kontrak API → implementasikan use case dan adapter → hubungkan UI → uji migrasi/otorisasi/concurrency yang relevan → tambahkan observability dan audit → perbarui status. Urutan dapat diiterasi, tetapi setiap slice selesai harus memenuhi seluruh penerimaan [backlog](../BACKLOG.md). Detail yang belum diputuskan tidak diubah menjadi aturan fiktif.

## Frontend React/Vite

```text
frontend/
  src/
    app/                    # entry, router, providers, layout dan batas sesi
    features/<domain>/
      api/                  # fungsi panggil API dan pemetaan DTO feature
      components/           # komponen yang khusus alur feature
      hooks/                # query/mutation dan state alur yang relevan
      pages/                # komposisi halaman/rute feature
      schemas/              # validasi input/form dan tipe lokal seperlunya
    components/ui/          # primitive shadcn yang dimiliki repo
    components/shared/      # pola UI terbukti dipakai lintas feature
    lib/                    # API client, format dan utilitas lintas feature
    styles/                 # token, tema dan global styles
  tests/                    # alur lintas halaman jika relevan
```

`app` mengomposisi feature; feature tidak mengimpor internal feature lain. Jika benar-benar berbagi, ekspor API publik feature atau pindahkan hanya konsep yang terbukti lintas feature ke `components/shared`/`lib`. `components/ui` tidak memuat fetch atau aturan domain. Hindari barrel export yang menyebabkan cycle. Routing halaman dan batas sesi (`GuestRoute`/`ProtectedRoute`) dikelola dengan `react-router` di `src/app/` bersama layout App Shell berbasis `shadcn/ui` `Sidebar` untuk area terlindungi. Validasi formulir di `features/<domain>/schemas/` menggunakan `zod` yang diintegrasikan dengan `react-hook-form` (`@hookform/resolvers/zod`) dan diselaraskan dengan tipe dari `src/lib/api.generated.ts`. Server state berada di cache query sesuai konfigurasi; local form/UI state di komponen; global state hanya untuk kebutuhan lintas halaman. Setelah mutasi, invalidasi query relevan; batasi cache dan bersihkan saat logout/perubahan scope agar data tidak bocor antar pengguna.

Frontend menggunakan API client bersama untuk base URL relatif/terkonfigurasi, timeout/error aman, request correlation dan penanganan sesi. Tidak ada akses DB, secret server atau klaim otorisasi berdasarkan data client. Jangan memasukkan nama/NIS/keluhan/ID sensitif ke URL navigasi, analytics atau error reporter. Keluhan UKS tidak disimpan di localStorage; perilaku cache data sensitif harus ditinjau dan diuji. Beri state loading/empty/error/forbidden dan aksesibilitas sesuai [produk](product-and-security.md). Kontrak frontend/backend memiliki satu sumber berversi dan pemeriksaan kesesuaian, bukan dua spesifikasi manual yang saling drift.

Sumber kontrak endpoint yang terimplementasi adalah [OpenAPI YAML](../openapi/openapi.yaml); tipe TypeScript dihasilkan dan diverifikasi sesuai [panduan](openapi.md). Perubahan backend wajib menyinkronkan kontrak, tipe dan tes meskipun implementasi UI berada pada tugas lain.

## Proses, resource dan kegagalan

Backend membuat pool database terbatas dan timeout per dependensi; angka mengikuti kapasitas server dan uji beban. HTTP request dan worker punya batas concurrency, deadline dan backpressure; pekerjaan besar menggunakan pagination/streaming atau job bila ukuran pengujian membuktikan kebutuhan. Startup gagal jika konfigurasi penting/secret tidak valid; readiness memeriksa dependensi wajib secara ringan dan bounded, liveness tidak bergantung DB. Shutdown berhenti menerima pekerjaan, menyelesaikan transaksi dalam deadline dan membebaskan pool. Worker shadow tidak boleh menulis DB produksi atau mengirim efek eksternal; identity service dan konfigurasi terisolasi diuji.

## Aturan lintas modul

- Semua endpoint, job dan integrasi mengikuti [observability](observability.md), [audit aktivitas](activity-audit-design.md) dan [matriks akses](access-matrix.md); aktivitas pengguna bukan log teknis.
- Error domain stabil dipetakan sekali di boundary menjadi response aman; jangan menelan error, memaparkan query atau mencatat stack berulang. Waktu kejadian UTC, tanggal bisnis Jakarta dan interval eksplisit.
- Test unit untuk invariant murni; test integrasi untuk transaksi, hak, query dan API dengan DB uji; test UI untuk alur lintas lapisan bila relevan. Bukti uji harus tersedia sebelum slice selesai.
- Tambah dependensi sesuai manfaat dan biaya resource, pin versinya, dan dokumentasikan keputusan. Hindari abstraction, folder `utils`, shared mutable state, wildcard permission, log body, atau query lintas scope yang tidak teruji.
