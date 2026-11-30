---
name: sigap-observability
description: Merancang atau memverifikasi logging, tracing, metrics dan monitoring SIGAP, termasuk pembatasan data sensitif dan biaya resource.
---

# Observability SIGAP

Baca `rewrite/docs/observability.md`, `architecture.md`, `engineering.md` dan, bila menyentuh aktivitas pengguna, `activity-audit-design.md`. Tentukan sinyal operasional, batas proses/worker, actor dan data sensitif; jangan menganggap collector atau dashboard sudah tersedia.

Implementasikan atau tinjau log terstruktur, route template, propagasi trace dan metrik berlabel bounded sesuai standar. Request ID, trace ID dan event ID berbeda; context client bukan identitas. Jangan kirim body, token, NIS, keluhan UKS atau ID ber-kardinalitas tinggi ke telemetry. Audit mutasi harus atomik dan tidak menggunakan jalur exporter lossy.

Jika endpoint health, metrics atau monitoring ditambah/diubah, sinkronkan kontrak OpenAPI, tipe dan pengujian respons khususnya sesuai `rewrite/docs/openapi.md`; jelaskan format non-JSON dan batas akses.

Uji redaksi, otorisasi metrics, validasi context, kehilangan telemetry dan exporter down dengan fixture sintetis; pastikan aplikasi tidak macet dan audit tetap memenuhi kebijakan. Ukur overhead/sampling/penyimpanan sesuai kapasitas; catat yang belum diukur dan jangan mengirim notifikasi atau data ke layanan luar tanpa otorisasi.
