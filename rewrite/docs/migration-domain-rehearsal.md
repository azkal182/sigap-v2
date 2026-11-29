# Hasil dry run transformasi domain terbatas

Status 29 November 2026: **eksperimen, bukan schema aplikasi atau migrator produksi**. [Runner](../migration/README.md) memulihkan backup yang disediakan ke PostgreSQL 17 dalam container sementara tanpa jaringan dan tanpa port, kemudian membuat ID UUID, arsip sumber dan tabel target percobaan. Data hanya ada di database sementara dan container dihapus. Satu run sempat berakhir dengan kesalahan sintaks karena runner diperbarui ketika masih berjalan; run setelah skrip final selesai dengan exit code 0 dan hasil di bawah pada kedua sesi.

| Sumber → target percobaan | Baris | Hasil pemeriksaan field yang dipilih dan relasi |
|---|---:|---|
| `Student` → `students` | 2.223 | 0 perbedaan UUID, NIS, ID anggota, nama, gender, status. Field kependudukan/sumber lain tidak masuk tabel target percobaan; masih tersedia pada arsip JSON sementara. |
| `Period` → `activity_periods` | 3 | 0 perbedaan; satu periode menjadi referensi bersama survei/dauroh. |
| `Response` → `survey_responses` | 86 | 0 perbedaan termasuk UUID periode/santri, jawaban, ringkasan dan timestamp sumber. |
| `DaurohVideo` → `dauroh_videos` | 2 | 0 perbedaan metadata, relasi dan timestamp; keberadaan file fisik di Drive **belum diuji**. |
| `Leadership` → `leadership_groups` | 33 | 0 perbedaan pada field target. |
| `TermLeadership` → `leadership_terms` | 2 | 0 perbedaan; periode terpisah dari periode survei/dauroh. |
| `PositionHistoryLeadership` → `leadership_assignments` | 267 | 0 perbedaan termasuk relasi santri, kelompok, periode, role dan notes. |
| `Track` → `tracks` | 63 | 0 perbedaan pada field target. |
| `Subject` → `subjects` | 156 | 0 perbedaan termasuk hubungan fan. |
| `Sks` → `sks_versions` | 206 | 0 perbedaan termasuk 27 interval sumber terbalik yang **dipertahankan**, belum ditetapkan cara koreksinya. |
| `TestRegistration` → `exam_registrations` | 139 | 0 perbedaan; semua 139 subject null dipertahankan. |
| `Test` → `exam_results` | 138 | 0 perbedaan; 136 nilai attempt 2 dipertahankan sesuai keputusan pengguna. |

## Riwayat, absensi dan akses

Uji lanjut memakai target percobaan terpisah dan mempertahankan baris historis secara 1:1, **belum** membentuk `attendance_sessions` final atau menafsirkan izin lama sebagai kunjungan UKS/keluar pondok. Seluruh hasil berikut adalah snapshot yang sama dan nol perbedaan pada field/relasi yang diperiksa, dalam dua sesi:

| Data | Baris | Catatan |
|---|---:|---|
| `Schedule` | 1.232 | Nilai hari dan tanggal lama dipertahankan tanpa konversi. |
| `History` / `DormitoryHistory` | 1.859 / 2.528 | ID santri, kelas/asrama, tanggal, status dan snapshot diperiksa. |
| `Absence` / `TeacherAbsence` | 46.494 / 13.890 | Seluruh baris disimpan; 9 kelompok santri–kelas–slot–hari dengan lebih dari satu baris tetap ada. |
| `Permit` | 1.316 | Termasuk 14 izin tanpa akhir; alasan, slot, aktor sumber dan waktu tetap dipertahankan di database uji. |
| `User` / `Role` / `Permission` | 387 / 9 / 69 | Username dan hash dibandingkan di database uji tanpa dicetak; 9 kelompok username yang bentrok setelah normalisasi tetap ada. Ini bukan uji login atau hak efektif. |
| `RolePermission` / `UserPermission` | 173 / 11 | Pasangan dan nilai allow/deny dipertahankan, tanpa memutuskan prioritas hak. |
| `UserDormitory` / `role_dormitory` | 51 / 26 | Relasi sumber direkonsiliasi; scope putra/putri baru belum diuji. |

## Struktur akademik dan pengajar

Field sumber serta relasi dalam tujuh tabel berikut juga direkonsiliasi dalam dua sesi; seluruh pemeriksaan yang dijalankan menghasilkan 0 perbedaan.

| Data | Baris | Catatan |
|---|---:|---|
| `Teacher` | 314 | Field profil pengajar, relasi akun dan pengganti dipertahankan; 230 pengajar aktif tidak memiliki pengganti di snapshot. Tidak ada pasangan buatan. |
| `Dormitory` / `Class` / `ScheduleSlot` | 17 / 100 / 23 | Nama, gender, level, relasi, jam string dan timestamp sumber diperiksa; seluruh 100 kelas tidak memiliki teacher ID dan teks wali tetap disimpan. |
| `TeacherDormitory` / `DormitoryTrack` | 260 / 63 | Pasangan UUID dan level hubungan fan–asrama diperiksa. |
| `TeacherSubjectClass` | 0 | Tabel tetap tercakup; data kosong pada snapshot tidak membuktikan perilaku pada sumber lain. |

## Arsip percobaan untuk 12 model lain

Dua sesi di PostgreSQL 17 merekonsiliasi **91.772 baris** dan **91.653 relasi FK** untuk 12 model berikut; tidak ada perbedaan pada referensi UUID/arsip yang diuji. Data tetap berbentuk arsip JSON sumber dengan pointer ID baru, **belum** menjadi model domain atau fitur yang bisa digunakan.

| Model | Baris |
|---|---:|
| `FormalClass` / `DormitoryRoom` | 75 / 99 |
| `Province` / `Regency` / `District` / `Village` | 38 / 514 / 7.277 / 83.763 |
| `Recipient` | 6 |
| `SubstitutionBatch` / `ScheduleSubstitution` / `SubstituteTeacherAttendance` / `Holiday` / `shadow_events` | 0 masing-masing |

Relasi FK yang eksplisit dipetakan ke UUID baru; nilai referensi yang bukan FK, misalnya `shadow_events.aggregate_id`, tetap data sumber dan tidak otomatis terhubung ke model baru. Uji sintetis mencakup baris tidak kosong untuk seluruh 12 model serta mendeteksi relasi arsip yang sengaja salah. Kamar/wilayah tetap arsip percobaan; uji ini tidak menambah fitur pengelolaan kependudukan atau kamar.

Pemetaan sumber mencakup 45 tabel/163.985 baris dengan 0 perbedaan serialisasi JSON, 74 FK diperiksa dan 0 induk tak termapping. Dua sesi menggunakan state UUID yang sama dan menghasilkan perbandingan tanpa selisih. Fixture sintetis mencakup survei anonim, periode bersama, SKS berinterval terbalik, subject null, attempt 2, izin terbuka dan absensi berbenturan. Pengubahan target sintetis yang disengaja pada sesi kedua untuk field domain, status absensi dan hak akses menghasilkan error rekonsiliasi, sehingga `ON CONFLICT DO NOTHING` tidak disalahartikan sebagai bukti kesetaraan.

## Batas dan langkah berikutnya

- Target percobaan belum memuat semua field sumber, belum memisahkan SKS logis dari versinya, dan tidak menerapkan seluruh constraint bisnis/akses. Timestamp sumber tetap `timestamp without time zone`; belum ada konversi ke instant UTC/Jakarta atau bukti semantiknya.
- Tabel riwayat, akses dan struktur di atas adalah representasi percobaan, bukan migrasi schema target final. Referensi riwayat memakai tabel ID terpisah dari tabel struktur; seluruh field `Student` belum masuk tabel target. `attendance_sessions`, hak efektif, konversi waktu dan tabel lain belum ditransformasi lengkap. Arsip JSON sementara bukan jaminan histori dapat ditampilkan aplikasi baru.
- Dari 44 model sumber, 32 model memiliki transformasi field/relasi percobaan dan 12 lainnya memiliki pointer arsip serta relasi FK percobaan. Penyimpanan dan akses arsip final belum diputuskan/diuji; cakupan 44 model **bukan** bukti seluruh fitur dan histori siap ditampilkan pada rewrite.
- Script menggunakan sumber dan target pada database sementara yang sama, bukan replika live atau migrator antara database berbeda; belum ada crash recovery, checksum lintas lingkungan, shadow checkpoint, cutover/rollback pasca-write, UAT atau penilaian performa.
- Perubahan sumber/data sensitif tidak dicetak. Jangan menerapkan script pada produksi atau menganggap prototipe ini sebagai schema final. Lanjutkan pemetaan field 321 kolom, klasifikasi pengecualian dan uji tiap domain sesuai [audit data](migration-data-audit.md), [mapping](migration-mapping.md) dan [gerbang kesiapan](readiness-audit.md).
