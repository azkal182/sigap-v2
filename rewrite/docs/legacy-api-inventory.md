# Inventaris handler API legacy

Pemeriksaan statis otomatis pada 68 file route; bukan pengujian runtime atau audit keamanan tuntas. Metode hanya dihitung dari ekspor aktif setelah komentar disisihkan; penanda auth/operasi hanyalah heuristik dalam file, bukan bukti keamanan: helper yang dipanggil dapat memeriksa akses atau mengubah data. Semua `/api` dilewati oleh prefix di proxy menurut `src/routes.ts` dan `src/proxy.ts`; proxy eksternal belum diketahui. Setiap baris memerlukan peninjauan call chain dan penetapan konsumen sebelum migrasi.

| Handler legacy | Ekspor terdeteksi | Penanda lokal |
|---|---|---|
| [`api/admin/class-teacher-sync/route.ts`](../../src/app/api/admin/class-teacher-sync/route.ts) | GET, POST, PATCH, DELETE | tidak ada penanda lokal terdeteksi |
| [`api/admin/class-teacher-sync/teachers/route.ts`](../../src/app/api/admin/class-teacher-sync/teachers/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/attendance/detection/route.ts`](../../src/app/api/attendance/detection/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/attendance/report/absent/route.ts`](../../src/app/api/attendance/report/absent/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/attendance/report/daily/route.ts`](../../src/app/api/attendance/report/daily/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/attendance/report/monthly/route.tsx`](../../src/app/api/attendance/report/monthly/route.tsx) | GET | tidak ada penanda lokal terdeteksi |
| [`api/attendance-teacher/absent/route.ts`](../../src/app/api/attendance-teacher/absent/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/attendance-teacher/report/daily/route.ts`](../../src/app/api/attendance-teacher/report/daily/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/auth/[...nextauth]/route.ts`](../../src/app/api/auth/[...nextauth]/route.ts) | GET, POST (handlers) | tidak ada penanda lokal terdeteksi |
| [`api/dashboard/student-monitoring/route.ts`](../../src/app/api/dashboard/student-monitoring/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/dauroh/periods/route.ts`](../../src/app/api/dauroh/periods/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/dauroh/students/route.ts`](../../src/app/api/dauroh/students/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/dauroh/tracking/options/route.ts`](../../src/app/api/dauroh/tracking/options/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/dauroh/tracking/route.ts`](../../src/app/api/dauroh/tracking/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/dauroh/upload/complete/route.ts`](../../src/app/api/dauroh/upload/complete/route.ts) | POST | external |
| [`api/dauroh/upload/init/route.ts`](../../src/app/api/dauroh/upload/init/route.ts) | POST | external |
| [`api/dauroh/upload/route.ts`](../../src/app/api/dauroh/upload/route.ts) | POST | tidak ada penanda lokal terdeteksi |
| [`api/dauroh/videos/route.ts`](../../src/app/api/dauroh/videos/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/export/sample/route.ts`](../../src/app/api/export/sample/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/export/students/route.ts`](../../src/app/api/export/students/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/export/teachers/route.ts`](../../src/app/api/export/teachers/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/external-students/route.ts`](../../src/app/api/external-students/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/generate/dailly/teacher-absence/route.ts`](../../src/app/api/generate/dailly/teacher-absence/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/geo/districts/route.ts`](../../src/app/api/geo/districts/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/geo/provinces/route.ts`](../../src/app/api/geo/provinces/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/geo/regencies/route.ts`](../../src/app/api/geo/regencies/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/geo/villages/route.ts`](../../src/app/api/geo/villages/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/maintenance/route.ts`](../../src/app/api/maintenance/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/metrics/route.ts`](../../src/app/api/metrics/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/periods/[id]/activate/route.ts`](../../src/app/api/periods/[id]/activate/route.ts) | PATCH, DELETE | Prisma write |
| [`api/periods/[id]/comments/route.ts`](../../src/app/api/periods/[id]/comments/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/periods/[id]/responses/route.ts`](../../src/app/api/periods/[id]/responses/route.ts) | POST | Prisma write |
| [`api/periods/[id]/stats/route.ts`](../../src/app/api/periods/[id]/stats/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/periods/active/route.ts`](../../src/app/api/periods/active/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/periods/route.ts`](../../src/app/api/periods/route.ts) | GET, POST | Prisma write |
| [`api/permission/me/route.ts`](../../src/app/api/permission/me/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/report/monthly/route.ts`](../../src/app/api/report/monthly/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/report/pdf/daily/route.ts`](../../src/app/api/report/pdf/daily/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/report/pdf/daily/send-all/route.ts`](../../src/app/api/report/pdf/daily/send-all/route.ts) | GET | external |
| [`api/report/pdf/daily/send-one/route.ts`](../../src/app/api/report/pdf/daily/send-one/route.ts) | GET | external |
| [`api/report/student-monthly/homeroom-zip/route.ts`](../../src/app/api/report/student-monthly/homeroom-zip/route.ts) | GET | auth() |
| [`api/report/student-monthly/pdf/route.ts`](../../src/app/api/report/student-monthly/pdf/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/report/student-monthly/route.ts`](../../src/app/api/report/student-monthly/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/report/student-monthly/students/route.ts`](../../src/app/api/report/student-monthly/students/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/schedules/empty/route.ts`](../../src/app/api/schedules/empty/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/student/[nis]/route.ts`](../../src/app/api/student/[nis]/route.ts) | GET, PATCH | Prisma write |
| [`api/student/id-anggota/[idAnggota]/route.ts`](../../src/app/api/student/id-anggota/[idAnggota]/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/student/route.ts`](../../src/app/api/student/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/students/[id]/location/route.ts`](../../src/app/api/students/[id]/location/route.ts) | PATCH | Prisma write |
| [`api/students/nis/[nis]/route.ts`](../../src/app/api/students/nis/[nis]/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/v1/auth/login/route.ts`](../../src/app/api/v1/auth/login/route.ts) | POST | tidak ada penanda lokal terdeteksi |
| [`api/v1/auth/logout/route.ts`](../../src/app/api/v1/auth/logout/route.ts) | POST | tidak ada penanda lokal terdeteksi |
| [`api/v1/auth/me/route.ts`](../../src/app/api/v1/auth/me/route.ts) | GET | withAuth |
| [`api/v1/auth/reset-credentials/route.ts`](../../src/app/api/v1/auth/reset-credentials/route.ts) | POST | Prisma write |
| [`api/v1/create-absense/route.ts`](../../src/app/api/v1/create-absense/route.ts) | POST | withAuth |
| [`api/v1/get-schedule/route.ts`](../../src/app/api/v1/get-schedule/route.ts) | GET | withAuth |
| [`api/v1/get-student/route.ts`](../../src/app/api/v1/get-student/route.ts) | GET | withAuth |
| [`api/v1/update-absense/route.ts`](../../src/app/api/v1/update-absense/route.ts) | POST | withAuth |
| [`api/v2/permits/id-anggota/[idAnggota]/route.ts`](../../src/app/api/v2/permits/id-anggota/[idAnggota]/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/v2/permits/nis/[nis]/route.ts`](../../src/app/api/v2/permits/nis/[nis]/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/v2/permits/route.ts`](../../src/app/api/v2/permits/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/v2/students/id-anggota/[idAnggota]/academic/route.ts`](../../src/app/api/v2/students/id-anggota/[idAnggota]/academic/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/v2/students/id-anggota/[idAnggota]/attendance/route.ts`](../../src/app/api/v2/students/id-anggota/[idAnggota]/attendance/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/v2/students/nis/[nis]/academic/route.ts`](../../src/app/api/v2/students/nis/[nis]/academic/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/v2/students/nis/[nis]/attendance/route.ts`](../../src/app/api/v2/students/nis/[nis]/attendance/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/v2/students/nis/[nis]/permit/route.ts`](../../src/app/api/v2/students/nis/[nis]/permit/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/wabot/info/route.ts`](../../src/app/api/wabot/info/route.ts) | GET | tidak ada penanda lokal terdeteksi |
| [`api/wabot/reset/route.ts`](../../src/app/api/wabot/reset/route.ts) | GET | Prisma write |

## Prioritas peninjauan manual

- Reset kredensial, ubah data santri, pengiriman laporan dan perubahan administratif memerlukan pemeriksaan endpoint serta jaringan deployment sebelum menyatakan eksposur.
- Route yang sengaja publik (mis. survei/dauroh atau integrasi lama) harus diidentifikasi pengguna/konsumennya; tidak diasumsikan aman maupun harus tetap publik.
- `dauroh/upload/route.ts` adalah placeholder `410`, berbeda dari init/complete; metadata file saja tidak menjelaskan perilaku.
- Laporan bulanan per santri, daftar dan PDF tidak boleh diasumsikan terlindungi karena varian ZIP memeriksa sesi; audit setiap handler/helper.
- Tulis peta lama → keputusan → API rewrite → uji kontrak pada slice terkait; endpoint yang belum selesai diperiksa tidak ditandai selesai.
