//! Pure-Rust multi-page PDF 1.4 formal academic report card ("rapot") and stored ZIP archive
//! generators (zero extra dependencies).

/// Single SKS / exam result row rendered inside the formal report card.
#[derive(Debug, Clone)]
pub struct ReportSksRow {
    pub sks_name: String,
    pub kkm: f64,
    pub score: Option<f64>,
    pub passed: Option<bool>,
}

/// Single attendance date row with `(slot_number, short_code)` entries (e.g. `(1, "H")`).
#[derive(Debug, Clone)]
pub struct ReportAttendanceDayRow {
    pub date: String,
    pub slots: Vec<(i32, &'static str)>,
}

/// Structured input for rendering a formal Indonesian monthly academic report card ("Rapor Bulanan").
#[derive(Debug, Clone)]
pub struct StudentReportPdfData {
    /// Period key in `YYYY-MM` format (e.g. `"2026-12"`).
    pub month: String,
    /// Human-readable Indonesian period label (e.g. `"Desember 2026"`).
    pub period_label: String,
    /// Printed date label in Indonesian format (e.g. `"12 Desember 2026"`).
    pub printed_date_label: String,
    pub student_name: String,
    pub nis: String,
    pub group_scope: String,
    pub dormitory_name: Option<String>,
    pub class_name: Option<String>,
    pub track_name: Option<String>,
    pub homeroom_teacher_name: Option<String>,
    pub days_studied: i64,
    pub target_days: i32,
    pub target_status: &'static str,
    pub present: i64,
    pub sick: i64,
    pub permit: i64,
    pub absent: i64,
    pub attendance_percent: f64,
    pub passed_sks: i64,
    pub total_sks: i64,
    pub sks_percent: f64,
    pub sks_rows: Vec<ReportSksRow>,
    pub attendance_days: Vec<ReportAttendanceDayRow>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PdfFont {
    Regular, // /F1 Helvetica
    Bold,    // /F2 Helvetica-Bold
    Italic,  // /F3 Helvetica-Oblique
    Mono,    // /F4 Courier
}

impl PdfFont {
    fn resource_name(self) -> &'static str {
        match self {
            Self::Regular => "/F1",
            Self::Bold => "/F2",
            Self::Italic => "/F3",
            Self::Mono => "/F4",
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct Rgb(f64, f64, f64);

const COLOR_TEAL: Rgb = Rgb(0.059, 0.463, 0.431); // #0f766e
const COLOR_TEAL_DARK: Rgb = Rgb(0.067, 0.369, 0.349); // #115e59
const COLOR_INK: Rgb = Rgb(0.118, 0.161, 0.231); // #1e293b
const COLOR_MUTED: Rgb = Rgb(0.392, 0.455, 0.545); // #64748b
const COLOR_SURFACE: Rgb = Rgb(0.945, 0.976, 0.973); // #f1f9f8
const COLOR_ZEBRA: Rgb = Rgb(0.973, 0.980, 0.988); // #f8fafc
const COLOR_BORDER: Rgb = Rgb(0.796, 0.835, 0.882); // #cbd5e1
const COLOR_WHITE: Rgb = Rgb(1.0, 1.0, 1.0);
const COLOR_GREEN: Rgb = Rgb(0.086, 0.502, 0.290); // #16804a
const COLOR_AMBER: Rgb = Rgb(0.706, 0.325, 0.035); // #b45309
const COLOR_RED: Rgb = Rgb(0.725, 0.110, 0.110); // #b91c1c

const PAGE_WIDTH: f64 = 595.0;
const PAGE_HEIGHT: f64 = 842.0;
const MARGIN_X: f64 = 42.0;
const CONTENT_WIDTH: f64 = PAGE_WIDTH - 2.0 * MARGIN_X; // 511.0
const TOP_START_Y: f64 = 804.0;
const FOOTER_LIMIT_Y: f64 = 56.0;

fn fmt_coord(v: f64) -> String {
    let rounded = (v * 100.0).round() / 100.0;
    if (rounded.fract()).abs() < 1e-6 {
        format!("{}", rounded as i64)
    } else {
        let s = format!("{rounded:.2}");
        s.trim_end_matches('0').to_string()
    }
}

fn escape_pdf_ascii(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '(' => out.push_str("\\("),
            ')' => out.push_str("\\)"),
            c if c.is_ascii() && !c.is_ascii_control() => out.push(c),
            '–' | '—' => out.push('-'),
            '‘' | '’' => out.push('\''),
            '“' | '”' => out.push('"'),
            '\u{00A0}' => out.push(' '),
            _ => out.push('?'),
        }
    }
    out
}

/// Estimates horizontal width in PDF points for standard Type1 Helvetica/Courier fonts.
fn estimate_text_width(font: PdfFont, size: f64, text: &str) -> f64 {
    if font == PdfFont::Mono {
        return text.chars().count() as f64 * size * 0.60;
    }
    let bold_scale = if font == PdfFont::Bold { 1.05 } else { 1.0 };
    let mut units = 0.0;
    for ch in text.chars() {
        let w = match ch {
            ' ' | 'i' | 'l' | 't' | 'f' | 'j' | 'I' | '.' | ',' | ':' | ';' | '\'' | '!' | '|' => {
                0.28
            }
            'r' | '(' | ')' | '[' | ']' | '-' | '/' => 0.34,
            'm' | 'w' | 'M' | 'W' | '@' | '%' => 0.80,
            'A'..='Z' => 0.67,
            '0'..='9' => 0.56,
            _ => 0.53,
        };
        units += w;
    }
    units * size * bold_scale
}

/// Truncates text with `...` so its estimated rendered width stays within `max_width` pt.
fn truncate_to_width(font: PdfFont, size: f64, text: &str, max_width: f64) -> String {
    if estimate_text_width(font, size, text) <= max_width {
        return text.to_string();
    }
    let ellipsis = "...";
    let ellipsis_w = estimate_text_width(font, size, ellipsis);
    let mut out = String::new();
    for ch in text.chars() {
        let mut candidate = out.clone();
        candidate.push(ch);
        if estimate_text_width(font, size, &candidate) + ellipsis_w > max_width {
            break;
        }
        out.push(ch);
    }
    let trimmed = out.trim_end();
    format!("{trimmed}{ellipsis}")
}

/// Wraps a sequence of whitespace-delimited tokens into lines that fit `max_width` pt.
fn wrap_tokens(
    font: PdfFont,
    size: f64,
    tokens: &[String],
    sep: &str,
    max_width: f64,
) -> Vec<String> {
    if tokens.is_empty() {
        return vec!["-".to_string()];
    }
    let mut lines = Vec::new();
    let mut current = String::new();
    for tok in tokens {
        let candidate = if current.is_empty() {
            tok.clone()
        } else {
            format!("{current}{sep}{tok}")
        };
        if !current.is_empty() && estimate_text_width(font, size, &candidate) > max_width {
            lines.push(current);
            current = tok.clone();
        } else {
            current = candidate;
        }
    }
    if !current.is_empty() {
        lines.push(current);
    }
    lines
}

fn format_group_scope(scope: &str) -> &str {
    match scope {
        "PUTRA" => "Putra",
        "PUTRI" => "Putri",
        other => other,
    }
}

fn format_target_status(status: &str) -> (&str, Rgb) {
    match status {
        "AMAN" => ("AMAN", COLOR_GREEN),
        "WASPADA" => ("WASPADA", COLOR_AMBER),
        "TELAT" => ("TELAT", COLOR_RED),
        other => (other, COLOR_INK),
    }
}

/// Formats `YYYY-MM` into an Indonesian month-year string (e.g. `"2026-12"` -> `"Desember 2026"`).
pub fn format_indonesian_month(ym: &str) -> String {
    let mut parts = ym.split('-');
    let Some(year) = parts.next() else {
        return ym.to_string();
    };
    let Some(month) = parts.next() else {
        return ym.to_string();
    };
    let month_name = match month {
        "01" => "Januari",
        "02" => "Februari",
        "03" => "Maret",
        "04" => "April",
        "05" => "Mei",
        "06" => "Juni",
        "07" => "Juli",
        "08" => "Agustus",
        "09" => "September",
        "10" => "Oktober",
        "11" => "November",
        "12" => "Desember",
        _ => return ym.to_string(),
    };
    format!("{month_name} {year}")
}

/// Formats `YYYY-MM-DD` into an Indonesian date string (e.g. `"2026-12-09"` -> `"9 Desember 2026"`).
pub fn format_indonesian_date(ymd: &str) -> String {
    let mut parts = ymd.split('-');
    let Some(year) = parts.next() else {
        return ymd.to_string();
    };
    let Some(month) = parts.next() else {
        return ymd.to_string();
    };
    let Some(day) = parts.next() else {
        return ymd.to_string();
    };
    let day_num = day
        .parse::<u32>()
        .map(|d| d.to_string())
        .unwrap_or_else(|_| day.to_string());
    let month_year = format_indonesian_month(&format!("{year}-{month}"));
    format!("{day_num} {month_year}")
}

struct PdfCanvas {
    pages: Vec<String>,
    current: String,
    y: f64,
    running_header: String,
    footer_left: String,
}

impl PdfCanvas {
    fn new(running_header: String, footer_left: String) -> Self {
        Self {
            pages: Vec::new(),
            current: String::with_capacity(4096),
            y: TOP_START_Y,
            running_header,
            footer_left,
        }
    }

    fn set_fill(&mut self, c: Rgb) {
        self.current
            .push_str(&format!("{:.3} {:.3} {:.3} rg\n", c.0, c.1, c.2));
    }

    fn set_stroke(&mut self, c: Rgb) {
        self.current
            .push_str(&format!("{:.3} {:.3} {:.3} RG\n", c.0, c.1, c.2));
    }

    fn fill_rect(&mut self, x: f64, y: f64, w: f64, h: f64, fill: Rgb) {
        self.set_fill(fill);
        self.current.push_str(&format!(
            "{} {} {} {} re f\n",
            fmt_coord(x),
            fmt_coord(y),
            fmt_coord(w),
            fmt_coord(h)
        ));
    }

    #[allow(clippy::too_many_arguments)]
    fn fill_and_stroke_rect(
        &mut self,
        x: f64,
        y: f64,
        w: f64,
        h: f64,
        fill: Rgb,
        stroke: Rgb,
        line_width: f64,
    ) {
        self.set_fill(fill);
        self.set_stroke(stroke);
        self.current.push_str(&format!(
            "{} w {} {} {} {} re B\n",
            fmt_coord(line_width),
            fmt_coord(x),
            fmt_coord(y),
            fmt_coord(w),
            fmt_coord(h)
        ));
    }

    fn draw_line(&mut self, x1: f64, y1: f64, x2: f64, y2: f64, stroke: Rgb, line_width: f64) {
        self.set_stroke(stroke);
        self.current.push_str(&format!(
            "{} w {} {} m {} {} l S\n",
            fmt_coord(line_width),
            fmt_coord(x1),
            fmt_coord(y1),
            fmt_coord(x2),
            fmt_coord(y2)
        ));
    }

    fn draw_text(&mut self, x: f64, y: f64, font: PdfFont, size: f64, color: Rgb, text: &str) {
        self.set_fill(color);
        let escaped = escape_pdf_ascii(text);
        self.current.push_str(&format!(
            "BT {} {} Tf 1 0 0 1 {} {} Tm ({escaped}) Tj ET\n",
            font.resource_name(),
            fmt_coord(size),
            fmt_coord(x),
            fmt_coord(y)
        ));
    }

    fn draw_text_centered(
        &mut self,
        center_x: f64,
        y: f64,
        font: PdfFont,
        size: f64,
        color: Rgb,
        text: &str,
    ) {
        let w = estimate_text_width(font, size, text);
        self.draw_text(center_x - w / 2.0, y, font, size, color, text);
    }

    fn draw_text_right(
        &mut self,
        right_x: f64,
        y: f64,
        font: PdfFont,
        size: f64,
        color: Rgb,
        text: &str,
    ) {
        let w = estimate_text_width(font, size, text);
        self.draw_text(right_x - w, y, font, size, color, text);
    }

    /// Starts a new continuation page with a clean running header.
    fn start_new_page(&mut self) {
        let finished = std::mem::replace(&mut self.current, String::with_capacity(4096));
        self.pages.push(finished);
        self.y = TOP_START_Y;

        // Compact formal continuation header
        self.fill_rect(MARGIN_X, self.y + 4.0, CONTENT_WIDTH, 2.5, COLOR_TEAL);
        self.y -= 10.0;
        let hdr = self.running_header.clone();
        self.draw_text(MARGIN_X, self.y, PdfFont::Bold, 8.5, COLOR_TEAL_DARK, &hdr);
        self.draw_text_right(
            MARGIN_X + CONTENT_WIDTH,
            self.y,
            PdfFont::Italic,
            8.0,
            COLOR_MUTED,
            "Lanjutan Rapor Bulanan",
        );
        self.y -= 6.0;
        self.draw_line(
            MARGIN_X,
            self.y,
            MARGIN_X + CONTENT_WIDTH,
            self.y,
            COLOR_BORDER,
            0.7,
        );
        self.y -= 16.0;
    }

    /// Ensures `needed_height` pt is available above the footer; otherwise starts a new page.
    /// Returns `true` if a page break occurred.
    fn ensure_space(&mut self, needed_height: f64) -> bool {
        if self.y - needed_height < FOOTER_LIMIT_Y {
            self.start_new_page();
            true
        } else {
            false
        }
    }

    fn draw_section_heading(&mut self, title: &str, subtitle: Option<&str>) {
        self.ensure_space(34.0);
        // Left teal indicator bar + uppercase section heading
        self.fill_rect(MARGIN_X, self.y - 3.0, 3.5, 13.0, COLOR_TEAL);
        self.draw_text(
            MARGIN_X + 9.0,
            self.y,
            PdfFont::Bold,
            10.0,
            COLOR_TEAL_DARK,
            title,
        );
        if let Some(sub) = subtitle {
            self.draw_text_right(
                MARGIN_X + CONTENT_WIDTH,
                self.y + 0.5,
                PdfFont::Italic,
                8.0,
                COLOR_MUTED,
                sub,
            );
        }
        self.y -= 6.0;
        self.draw_line(
            MARGIN_X,
            self.y,
            MARGIN_X + CONTENT_WIDTH,
            self.y,
            COLOR_BORDER,
            0.6,
        );
        self.y -= 10.0;
    }

    fn finish(mut self) -> Vec<u8> {
        self.pages.push(self.current);
        let page_count = self.pages.len();

        // Append consistent footer with page numbering ("Halaman X dari Y") to every page
        let footer_left = self.footer_left.clone();
        for (idx, content) in self.pages.iter_mut().enumerate() {
            let page_label = format!("Halaman {} dari {page_count}", idx + 1);
            let page_label_w = estimate_text_width(PdfFont::Bold, 7.5, &page_label);
            let footer_y = 26.0;
            let rule_y = 38.0;
            content.push_str(&format!(
                "{:.3} {:.3} {:.3} RG 0.5 w {} {} m {} {} l S\n",
                COLOR_BORDER.0,
                COLOR_BORDER.1,
                COLOR_BORDER.2,
                fmt_coord(MARGIN_X),
                fmt_coord(rule_y),
                fmt_coord(MARGIN_X + CONTENT_WIDTH),
                fmt_coord(rule_y)
            ));
            content.push_str(&format!(
                "{:.3} {:.3} {:.3} rg BT /F1 7.5 Tf 1 0 0 1 {} {} Tm ({}) Tj ET\n",
                COLOR_MUTED.0,
                COLOR_MUTED.1,
                COLOR_MUTED.2,
                fmt_coord(MARGIN_X),
                fmt_coord(footer_y),
                escape_pdf_ascii(&footer_left)
            ));
            content.push_str(&format!(
                "{:.3} {:.3} {:.3} rg BT /F2 7.5 Tf 1 0 0 1 {} {} Tm ({}) Tj ET\n",
                COLOR_MUTED.0,
                COLOR_MUTED.1,
                COLOR_MUTED.2,
                fmt_coord(MARGIN_X + CONTENT_WIDTH - page_label_w),
                fmt_coord(footer_y),
                escape_pdf_ascii(&page_label)
            ));
        }

        assemble_pdf(&self.pages)
    }
}

/// Assembles a valid PDF 1.4 document with 4 built-in Type1 fonts (`/F1`..`/F4`) and A4 pages.
fn assemble_pdf(page_streams: &[String]) -> Vec<u8> {
    let page_count = page_streams.len().max(1);
    // Object numbering:
    // 1: Catalog
    // 2: Pages
    // 3: /F1 Helvetica
    // 4: /F2 Helvetica-Bold
    // 5: /F3 Helvetica-Oblique
    // 6: /F4 Courier
    // For page i (0..page_count):
    //   page_obj = 7 + 2*i
    //   content_obj = 8 + 2*i
    let total_stream_bytes: usize = page_streams.iter().map(String::len).sum();
    let mut pdf = Vec::with_capacity(2048 + total_stream_bytes);
    pdf.extend_from_slice(b"%PDF-1.4\n");

    let mut offsets = Vec::with_capacity(7 + page_count * 2);
    offsets.push(0usize);

    // 1: Catalog
    offsets.push(pdf.len());
    pdf.extend_from_slice(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

    // 2: Pages
    offsets.push(pdf.len());
    let kids: Vec<String> = (0..page_count)
        .map(|i| format!("{} 0 R", 7 + i * 2))
        .collect();
    pdf.extend_from_slice(
        format!(
            "2 0 obj\n<< /Type /Pages /Kids [{}] /Count {} >>\nendobj\n",
            kids.join(" "),
            page_count
        )
        .as_bytes(),
    );

    // 3..6: Built-in Type1 Fonts
    for (obj_id, base_font) in [
        (3, "Helvetica"),
        (4, "Helvetica-Bold"),
        (5, "Helvetica-Oblique"),
        (6, "Courier"),
    ] {
        offsets.push(pdf.len());
        pdf.extend_from_slice(
            format!(
                "{obj_id} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /{base_font} >>\nendobj\n"
            )
            .as_bytes(),
        );
    }

    for (idx, stream) in page_streams.iter().enumerate() {
        let page_obj = 7 + idx * 2;
        let content_obj = page_obj + 1;
        let content_bytes = stream.as_bytes();

        // Page object
        offsets.push(pdf.len());
        pdf.extend_from_slice(
            format!(
                "{page_obj} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {PAGE_WIDTH:.0} {PAGE_HEIGHT:.0}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> /Contents {content_obj} 0 R >>\nendobj\n"
            )
            .as_bytes(),
        );

        // Content stream object
        offsets.push(pdf.len());
        pdf.extend_from_slice(
            format!(
                "{content_obj} 0 obj\n<< /Length {} >>\nstream\n",
                content_bytes.len()
            )
            .as_bytes(),
        );
        pdf.extend_from_slice(content_bytes);
        pdf.extend_from_slice(b"\nendstream\nendobj\n");
    }

    let xref_offset = pdf.len();
    pdf.extend_from_slice(format!("xref\n0 {}\n0000000000 65535 f \n", offsets.len()).as_bytes());
    for off in &offsets[1..] {
        pdf.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
    }
    pdf.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{}\n%%EOF\n",
            offsets.len(),
            xref_offset
        )
        .as_bytes(),
    );
    pdf
}

/// Generates a formal Indonesian academic report card ("Rapor Bulanan Akademik Santri") as a
/// multi-page A4 PDF 1.4 document with kop surat, identity card, attendance & SKS summary boxes,
/// bordered tables with repeated headers across page breaks, and a formal signature block.
pub fn build_formal_student_report_pdf(data: &StudentReportPdfData) -> Vec<u8> {
    let running_header = format!(
        "RAPOR BULANAN SANTRI - {} ({}) | {}",
        truncate_to_width(PdfFont::Bold, 8.5, &data.student_name, 220.0),
        data.nis,
        data.period_label
    );
    let footer_left = format!(
        "SIGAP Akademik - Dokumen Rapor Bulanan Resmi | {} ({})",
        truncate_to_width(PdfFont::Regular, 7.5, &data.student_name, 190.0),
        data.nis
    );
    let mut canvas = PdfCanvas::new(running_header, footer_left);

    // -------------------------------------------------------------------------
    // 1. KOP SURAT / FORMAL INSTITUTIONAL HEADER
    // -------------------------------------------------------------------------
    let center_x = PAGE_WIDTH / 2.0;
    canvas.fill_rect(MARGIN_X, canvas.y + 6.0, CONTENT_WIDTH, 4.0, COLOR_TEAL);
    canvas.y -= 10.0;

    canvas.draw_text_centered(
        center_x,
        canvas.y,
        PdfFont::Bold,
        12.5,
        COLOR_INK,
        "SIGAP AKADEMIK - SISTEM INFORMASI AKADEMIK PONDOK",
    );
    canvas.y -= 16.0;

    canvas.draw_text_centered(
        center_x,
        canvas.y,
        PdfFont::Bold,
        11.0,
        COLOR_TEAL_DARK,
        "LAPORAN HASIL BELAJAR & KEHADIRAN SANTRI (RAPOR BULANAN)",
    );
    canvas.y -= 13.0;

    let subtitle = format!("Periode Laporan: {} ({})", data.period_label, data.month);
    canvas.draw_text_centered(
        center_x,
        canvas.y,
        PdfFont::Italic,
        8.5,
        COLOR_MUTED,
        &subtitle,
    );
    canvas.y -= 9.0;

    // Classic Indonesian formal double horizontal rule (thick teal + thin dark ink)
    canvas.draw_line(
        MARGIN_X,
        canvas.y,
        MARGIN_X + CONTENT_WIDTH,
        canvas.y,
        COLOR_TEAL,
        1.8,
    );
    canvas.draw_line(
        MARGIN_X,
        canvas.y - 3.0,
        MARGIN_X + CONTENT_WIDTH,
        canvas.y - 3.0,
        COLOR_INK,
        0.5,
    );
    canvas.y -= 16.0;

    // -------------------------------------------------------------------------
    // 2. BLOK IDENTITAS SANTRI (2-COLUMN BORDERED CARD)
    // -------------------------------------------------------------------------
    let card_height = 74.0;
    let card_bottom = canvas.y - card_height;
    canvas.fill_and_stroke_rect(
        MARGIN_X,
        card_bottom,
        CONTENT_WIDTH,
        card_height,
        COLOR_SURFACE,
        COLOR_BORDER,
        0.75,
    );
    canvas.fill_rect(MARGIN_X, card_bottom, 3.5, card_height, COLOR_TEAL);

    let left_label_x = MARGIN_X + 12.0;
    let left_colon_x = MARGIN_X + 86.0;
    let left_val_x = MARGIN_X + 94.0;
    let left_val_max = 154.0;

    let right_label_x = MARGIN_X + 260.0;
    let right_colon_x = MARGIN_X + 340.0;
    let right_val_x = MARGIN_X + 348.0;
    let right_val_max = 154.0;

    // Vertical divider between left & right identity columns
    canvas.draw_line(
        MARGIN_X + 252.0,
        card_bottom + 8.0,
        MARGIN_X + 252.0,
        canvas.y - 8.0,
        COLOR_BORDER,
        0.5,
    );

    let left_rows = [
        ("Nama Santri", data.student_name.as_str()),
        ("NIS", data.nis.as_str()),
        ("Kelompok", format_group_scope(&data.group_scope)),
        ("Asrama", data.dormitory_name.as_deref().unwrap_or("-")),
    ];
    let (target_label, target_color) = format_target_status(data.target_status);
    let target_text = format!(
        "{} / {} hari ({target_label})",
        data.days_studied, data.target_days
    );
    let right_rows: [(&str, &str, Rgb); 4] = [
        (
            "Kelas",
            data.class_name.as_deref().unwrap_or("-"),
            COLOR_INK,
        ),
        (
            "Fan / Track",
            data.track_name.as_deref().unwrap_or("-"),
            COLOR_INK,
        ),
        (
            "Wali Kelas",
            data.homeroom_teacher_name.as_deref().unwrap_or("-"),
            COLOR_INK,
        ),
        ("Target Belajar", target_text.as_str(), target_color),
    ];

    for i in 0..4 {
        let row_y = canvas.y - 16.0 - (i as f64 * 16.0);
        let (ll, lv) = left_rows[i];
        canvas.draw_text(left_label_x, row_y, PdfFont::Regular, 8.5, COLOR_MUTED, ll);
        canvas.draw_text(left_colon_x, row_y, PdfFont::Regular, 8.5, COLOR_MUTED, ":");
        let lv_fit = truncate_to_width(
            if i == 0 {
                PdfFont::Bold
            } else {
                PdfFont::Regular
            },
            8.5,
            lv,
            left_val_max,
        );
        canvas.draw_text(
            left_val_x,
            row_y,
            if i == 0 {
                PdfFont::Bold
            } else {
                PdfFont::Regular
            },
            8.5,
            COLOR_INK,
            &lv_fit,
        );

        let (rl, rv, rc) = right_rows[i];
        canvas.draw_text(right_label_x, row_y, PdfFont::Regular, 8.5, COLOR_MUTED, rl);
        canvas.draw_text(
            right_colon_x,
            row_y,
            PdfFont::Regular,
            8.5,
            COLOR_MUTED,
            ":",
        );
        let rv_font = if i == 3 {
            PdfFont::Bold
        } else {
            PdfFont::Regular
        };
        let rv_fit = truncate_to_width(rv_font, 8.5, rv, right_val_max);
        canvas.draw_text(right_val_x, row_y, rv_font, 8.5, rc, &rv_fit);
    }

    canvas.y = card_bottom - 18.0;

    // -------------------------------------------------------------------------
    // 3. SECTION I: RINGKASAN KEHADIRAN & CAPAIAN SKS (6 METRIC BOXES)
    // -------------------------------------------------------------------------
    let total_att = data.present + data.sick + data.permit + data.absent;
    canvas.draw_section_heading(
        "I. RINGKASAN KEHADIRAN & CAPAIAN SKS",
        Some(&format!("Total Pertemuan: {total_att} sesi")),
    );

    let box_gap = 6.0;
    let box_count = 6usize;
    let box_w = (CONTENT_WIDTH - box_gap * (box_count as f64 - 1.0)) / box_count as f64;
    let box_h = 46.0;
    let box_bottom = canvas.y - box_h;

    let metrics: [(&str, String, String, Rgb); 6] = [
        (
            "HADIR",
            data.present.to_string(),
            "sesi".to_string(),
            COLOR_GREEN,
        ),
        (
            "SAKIT",
            data.sick.to_string(),
            "sesi".to_string(),
            COLOR_AMBER,
        ),
        (
            "IZIN",
            data.permit.to_string(),
            "sesi".to_string(),
            COLOR_TEAL,
        ),
        (
            "ALPA",
            data.absent.to_string(),
            "sesi".to_string(),
            if data.absent > 0 {
                COLOR_RED
            } else {
                COLOR_INK
            },
        ),
        (
            "KEHADIRAN",
            format!("{:.1}%", data.attendance_percent),
            format!("dari {total_att} sesi"),
            COLOR_TEAL_DARK,
        ),
        (
            "CAPAIAN SKS",
            format!("{}/{}", data.passed_sks, data.total_sks),
            format!("{:.1}% lulus", data.sks_percent),
            COLOR_TEAL_DARK,
        ),
    ];

    for (idx, (label, value, sub, accent)) in metrics.iter().enumerate() {
        let bx = MARGIN_X + idx as f64 * (box_w + box_gap);
        canvas.fill_and_stroke_rect(
            bx,
            box_bottom,
            box_w,
            box_h,
            COLOR_WHITE,
            COLOR_BORDER,
            0.65,
        );
        // Subtle top accent line inside each KPI card
        canvas.fill_rect(bx, box_bottom + box_h - 2.5, box_w, 2.5, *accent);

        let cx = bx + box_w / 2.0;
        canvas.draw_text_centered(
            cx,
            box_bottom + 32.0,
            PdfFont::Bold,
            7.0,
            COLOR_MUTED,
            label,
        );
        canvas.draw_text_centered(cx, box_bottom + 16.5, PdfFont::Bold, 12.0, *accent, value);
        canvas.draw_text_centered(
            cx,
            box_bottom + 5.5,
            PdfFont::Regular,
            6.8,
            COLOR_MUTED,
            sub,
        );
    }

    canvas.y = box_bottom - 20.0;

    // -------------------------------------------------------------------------
    // 4. SECTION II: RINCIAN SKS & NILAI UJIAN (BORDERED TABLE)
    // -------------------------------------------------------------------------
    let sks_heading = format!("II. RINCIAN SKS & NILAI (s.d. {})", data.month);
    let sks_subtitle = format!(
        "Lulus {}/{} ({:.1}%)",
        data.passed_sks, data.total_sks, data.sks_percent
    );
    canvas.draw_section_heading(&sks_heading, Some(&sks_subtitle));

    // Column widths sum to CONTENT_WIDTH (511.0)
    const SKS_COL_NO: f64 = 32.0;
    const SKS_COL_NAME: f64 = 265.0;
    const SKS_COL_KKM: f64 = 56.0;
    const SKS_COL_SCORE: f64 = 62.0;
    const SKS_COL_STATUS: f64 = 96.0;

    let draw_sks_table_header = |c: &mut PdfCanvas| {
        let h = 20.0;
        let bottom = c.y - h;
        c.fill_and_stroke_rect(
            MARGIN_X,
            bottom,
            CONTENT_WIDTH,
            h,
            COLOR_TEAL,
            COLOR_TEAL_DARK,
            0.7,
        );

        let x0 = MARGIN_X;
        let x1 = x0 + SKS_COL_NO;
        let x2 = x1 + SKS_COL_NAME;
        let x3 = x2 + SKS_COL_KKM;
        let x4 = x3 + SKS_COL_SCORE;
        let ty = bottom + 6.5;

        c.draw_text_centered(
            x0 + SKS_COL_NO / 2.0,
            ty,
            PdfFont::Bold,
            8.2,
            COLOR_WHITE,
            "No",
        );
        c.draw_text(
            x1 + 6.0,
            ty,
            PdfFont::Bold,
            8.2,
            COLOR_WHITE,
            "Nama SKS / Materi",
        );
        c.draw_text_right(x3 - 8.0, ty, PdfFont::Bold, 8.2, COLOR_WHITE, "KKM");
        c.draw_text_right(x4 - 8.0, ty, PdfFont::Bold, 8.2, COLOR_WHITE, "Nilai");
        c.draw_text_centered(
            x4 + SKS_COL_STATUS / 2.0,
            ty,
            PdfFont::Bold,
            8.2,
            COLOR_WHITE,
            "Status",
        );

        c.y = bottom;
    };

    if data.sks_rows.is_empty() {
        canvas.ensure_space(28.0);
        let h = 24.0;
        let bottom = canvas.y - h;
        canvas.fill_and_stroke_rect(
            MARGIN_X,
            bottom,
            CONTENT_WIDTH,
            h,
            COLOR_ZEBRA,
            COLOR_BORDER,
            0.6,
        );
        canvas.draw_text_centered(
            center_x,
            bottom + 8.5,
            PdfFont::Italic,
            8.5,
            COLOR_MUTED,
            "Belum ada daftar SKS pada fan ini untuk periode terpilih.",
        );
        canvas.y = bottom - 18.0;
    } else {
        canvas.ensure_space(40.0);
        draw_sks_table_header(&mut canvas);

        let row_h = 18.0;
        let mut graded_sum = 0.0_f64;
        let mut graded_count = 0usize;

        for (idx, row) in data.sks_rows.iter().enumerate() {
            if canvas.ensure_space(row_h) {
                draw_sks_table_header(&mut canvas);
            }
            let bottom = canvas.y - row_h;
            let bg = if idx % 2 == 1 {
                COLOR_ZEBRA
            } else {
                COLOR_WHITE
            };
            canvas.fill_and_stroke_rect(
                MARGIN_X,
                bottom,
                CONTENT_WIDTH,
                row_h,
                bg,
                COLOR_BORDER,
                0.45,
            );

            let x0 = MARGIN_X;
            let x1 = x0 + SKS_COL_NO;
            let x2 = x1 + SKS_COL_NAME;
            let x3 = x2 + SKS_COL_KKM;
            let x4 = x3 + SKS_COL_SCORE;

            // Internal vertical column dividers
            for vx in [x1, x2, x3, x4] {
                canvas.draw_line(vx, bottom, vx, canvas.y, COLOR_BORDER, 0.45);
            }

            let ty = bottom + 5.8;
            canvas.draw_text_centered(
                x0 + SKS_COL_NO / 2.0,
                ty,
                PdfFont::Regular,
                8.2,
                COLOR_MUTED,
                &(idx + 1).to_string(),
            );

            let name_fit =
                truncate_to_width(PdfFont::Regular, 8.2, &row.sks_name, SKS_COL_NAME - 12.0);
            canvas.draw_text(x1 + 6.0, ty, PdfFont::Regular, 8.2, COLOR_INK, &name_fit);

            let kkm_text = format!("{:.0}", row.kkm);
            canvas.draw_text_right(x3 - 8.0, ty, PdfFont::Regular, 8.2, COLOR_MUTED, &kkm_text);

            let score_text = match row.score {
                Some(v) => {
                    graded_sum += v;
                    graded_count += 1;
                    format!("{v:.1}")
                }
                None => "-".to_string(),
            };
            canvas.draw_text_right(
                x4 - 8.0,
                ty,
                if row.score.is_some() {
                    PdfFont::Bold
                } else {
                    PdfFont::Regular
                },
                8.2,
                COLOR_INK,
                &score_text,
            );

            let (status_label, status_color) = match row.passed {
                Some(true) => ("LULUS", COLOR_GREEN),
                Some(false) => ("BELUM LULUS", COLOR_RED),
                None => ("BELUM UJIAN", COLOR_AMBER),
            };
            canvas.draw_text_centered(
                x4 + SKS_COL_STATUS / 2.0,
                ty,
                PdfFont::Bold,
                7.8,
                status_color,
                status_label,
            );

            canvas.y = bottom;
        }

        // Summary footer row at bottom of SKS table
        if canvas.ensure_space(20.0) {
            draw_sks_table_header(&mut canvas);
        }
        let sum_h = 20.0;
        let sum_bottom = canvas.y - sum_h;
        canvas.fill_and_stroke_rect(
            MARGIN_X,
            sum_bottom,
            CONTENT_WIDTH,
            sum_h,
            COLOR_SURFACE,
            COLOR_BORDER,
            0.6,
        );
        let avg_label = if graded_count > 0 {
            format!(
                "Rata-rata Nilai Ujian: {:.1}",
                graded_sum / graded_count as f64
            )
        } else {
            "Rata-rata Nilai Ujian: -".to_string()
        };
        canvas.draw_text(
            MARGIN_X + 8.0,
            sum_bottom + 6.5,
            PdfFont::Bold,
            8.2,
            COLOR_TEAL_DARK,
            &format!(
                "Ringkasan SKS: {} dari {} SKS dinyatakan LULUS ({:.1}%)",
                data.passed_sks, data.total_sks, data.sks_percent
            ),
        );
        canvas.draw_text_right(
            MARGIN_X + CONTENT_WIDTH - 8.0,
            sum_bottom + 6.5,
            PdfFont::Bold,
            8.2,
            COLOR_INK,
            &avg_label,
        );
        canvas.y = sum_bottom - 18.0;
    }

    // -------------------------------------------------------------------------
    // 5. SECTION III: MATRIKS KEHADIRAN PER TANGGAL & JAM (BORDERED TABLE)
    // -------------------------------------------------------------------------
    let att_heading = format!("III. MATRIKS KEHADIRAN PER TANGGAL & JAM ({})", data.month);
    canvas.draw_section_heading(
        &att_heading,
        Some("Keterangan: H = Hadir, S = Sakit, I = Izin, A = Alpa"),
    );

    const ATT_COL_DATE: f64 = 105.0;
    const ATT_COL_SLOTS: f64 = CONTENT_WIDTH - ATT_COL_DATE; // 406.0

    let draw_att_table_header = |c: &mut PdfCanvas| {
        let h = 19.0;
        let bottom = c.y - h;
        c.fill_and_stroke_rect(
            MARGIN_X,
            bottom,
            CONTENT_WIDTH,
            h,
            COLOR_TEAL,
            COLOR_TEAL_DARK,
            0.7,
        );
        let ty = bottom + 6.0;
        c.draw_text_centered(
            MARGIN_X + ATT_COL_DATE / 2.0,
            ty,
            PdfFont::Bold,
            8.2,
            COLOR_WHITE,
            "Tanggal",
        );
        c.draw_text(
            MARGIN_X + ATT_COL_DATE + 8.0,
            ty,
            PdfFont::Bold,
            8.2,
            COLOR_WHITE,
            "Rincian Kehadiran per Jam",
        );
        c.y = bottom;
    };

    if data.attendance_days.is_empty() {
        canvas.ensure_space(28.0);
        let h = 24.0;
        let bottom = canvas.y - h;
        canvas.fill_and_stroke_rect(
            MARGIN_X,
            bottom,
            CONTENT_WIDTH,
            h,
            COLOR_ZEBRA,
            COLOR_BORDER,
            0.6,
        );
        canvas.draw_text_centered(
            center_x,
            bottom + 8.5,
            PdfFont::Italic,
            8.5,
            COLOR_MUTED,
            "Belum ada catatan kehadiran pada bulan ini.",
        );
        canvas.y = bottom - 20.0;
    } else {
        canvas.ensure_space(38.0);
        draw_att_table_header(&mut canvas);

        for (idx, day) in data.attendance_days.iter().enumerate() {
            let slot_tokens: Vec<String> = day
                .slots
                .iter()
                .map(|(sl, code)| format!("Jam {sl}:{code}"))
                .collect();
            let wrapped = wrap_tokens(PdfFont::Mono, 8.2, &slot_tokens, "  ", ATT_COL_SLOTS - 16.0);
            let line_count = wrapped.len().max(1);
            let row_h = 8.0 + line_count as f64 * 11.5;

            if canvas.ensure_space(row_h) {
                draw_att_table_header(&mut canvas);
            }

            let bottom = canvas.y - row_h;
            let bg = if idx % 2 == 1 {
                COLOR_ZEBRA
            } else {
                COLOR_WHITE
            };
            canvas.fill_and_stroke_rect(
                MARGIN_X,
                bottom,
                CONTENT_WIDTH,
                row_h,
                bg,
                COLOR_BORDER,
                0.45,
            );
            canvas.draw_line(
                MARGIN_X + ATT_COL_DATE,
                bottom,
                MARGIN_X + ATT_COL_DATE,
                canvas.y,
                COLOR_BORDER,
                0.45,
            );

            canvas.draw_text_centered(
                MARGIN_X + ATT_COL_DATE / 2.0,
                canvas.y - 13.0,
                PdfFont::Regular,
                8.2,
                COLOR_INK,
                &day.date,
            );

            for (li, line) in wrapped.iter().enumerate() {
                let ly = canvas.y - 13.0 - (li as f64 * 11.5);
                canvas.draw_text(
                    MARGIN_X + ATT_COL_DATE + 8.0,
                    ly,
                    PdfFont::Mono,
                    8.2,
                    COLOR_INK,
                    line,
                );
            }

            canvas.y = bottom;
        }
        canvas.y -= 20.0;
    }

    // -------------------------------------------------------------------------
    // 6. BLOK PENGESAHAN / TANDA TANGAN FORMAL (KEEP TOGETHER)
    // -------------------------------------------------------------------------
    canvas.ensure_space(126.0);

    canvas.draw_line(
        MARGIN_X,
        canvas.y,
        MARGIN_X + CONTENT_WIDTH,
        canvas.y,
        COLOR_BORDER,
        0.6,
    );
    canvas.y -= 16.0;

    canvas.draw_text_right(
        MARGIN_X + CONTENT_WIDTH,
        canvas.y,
        PdfFont::Regular,
        8.5,
        COLOR_INK,
        &format!("Tanggal Cetak: {}", data.printed_date_label),
    );
    canvas.y -= 18.0;

    let sig_col_w = CONTENT_WIDTH / 3.0;
    let c1 = MARGIN_X + sig_col_w * 0.5;
    let c2 = MARGIN_X + sig_col_w * 1.5;
    let c3 = MARGIN_X + sig_col_w * 2.5;

    // Column titles
    canvas.draw_text_centered(
        c1,
        canvas.y,
        PdfFont::Regular,
        8.5,
        COLOR_MUTED,
        "Mengetahui,",
    );
    canvas.draw_text_centered(
        c2,
        canvas.y,
        PdfFont::Regular,
        8.5,
        COLOR_MUTED,
        "Wali Kelas,",
    );
    canvas.draw_text_centered(
        c3,
        canvas.y,
        PdfFont::Regular,
        8.5,
        COLOR_MUTED,
        "Orang Tua / Wali Santri,",
    );
    canvas.y -= 12.0;

    let class_caption = data
        .class_name
        .as_deref()
        .map(|c| truncate_to_width(PdfFont::Bold, 8.5, c, sig_col_w - 14.0))
        .unwrap_or_else(|| "Kelas".to_string());
    canvas.draw_text_centered(
        c1,
        canvas.y,
        PdfFont::Bold,
        8.5,
        COLOR_INK,
        "Bagian Akademik",
    );
    canvas.draw_text_centered(c2, canvas.y, PdfFont::Bold, 8.5, COLOR_INK, &class_caption);

    // Signature space (~46 pt)
    canvas.y -= 48.0;

    let line_half = 58.0;
    for cx in [c1, c2, c3] {
        canvas.draw_line(
            cx - line_half,
            canvas.y,
            cx + line_half,
            canvas.y,
            COLOR_INK,
            0.65,
        );
    }

    canvas.y -= 11.0;
    let homeroom_label = data
        .homeroom_teacher_name
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(|s| truncate_to_width(PdfFont::Bold, 8.2, s, sig_col_w - 12.0))
        .unwrap_or_else(|| "( Nama Terang )".to_string());

    canvas.draw_text_centered(
        c1,
        canvas.y,
        PdfFont::Regular,
        8.0,
        COLOR_MUTED,
        "( Nama Terang )",
    );
    canvas.draw_text_centered(
        c2,
        canvas.y,
        if data.homeroom_teacher_name.is_some() {
            PdfFont::Bold
        } else {
            PdfFont::Regular
        },
        8.2,
        if data.homeroom_teacher_name.is_some() {
            COLOR_INK
        } else {
            COLOR_MUTED
        },
        &homeroom_label,
    );
    canvas.draw_text_centered(
        c3,
        canvas.y,
        PdfFont::Regular,
        8.0,
        COLOR_MUTED,
        "( Nama Terang )",
    );

    canvas.finish()
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &b in data {
        crc ^= u32::from(b);
        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
        }
    }
    !crc
}

/// Generates a valid uncompressed (STORE, method 0) ZIP archive from `(filename, bytes)` entries.
pub fn build_stored_zip(entries: &[(String, Vec<u8>)]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut central = Vec::new();

    for (name, data) in entries {
        let name_bytes = name.as_bytes();
        let local_offset = out.len() as u32;
        let checksum = crc32(data);
        let size = data.len() as u32;

        // Local file header
        out.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
        out.extend_from_slice(&20u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&checksum.to_le_bytes());
        out.extend_from_slice(&size.to_le_bytes());
        out.extend_from_slice(&size.to_le_bytes());
        out.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(name_bytes);
        out.extend_from_slice(data);

        // Central directory header
        central.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
        central.extend_from_slice(&20u16.to_le_bytes());
        central.extend_from_slice(&20u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&checksum.to_le_bytes());
        central.extend_from_slice(&size.to_le_bytes());
        central.extend_from_slice(&size.to_le_bytes());
        central.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u32.to_le_bytes());
        central.extend_from_slice(&local_offset.to_le_bytes());
        central.extend_from_slice(name_bytes);
    }

    let central_offset = out.len() as u32;
    let central_size = central.len() as u32;
    let count = entries.len() as u16;
    out.extend_from_slice(&central);

    // End of central directory record
    out.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&central_size.to_le_bytes());
    out.extend_from_slice(&central_offset.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_report(sks_count: usize, day_count: usize) -> StudentReportPdfData {
        let sks_rows = (1..=sks_count)
            .map(|i| ReportSksRow {
                sks_name: format!("SKS {i} - Materi Fikih & Nahwu Tingkat {i}"),
                kkm: 75.0,
                score: if i % 3 == 0 {
                    None
                } else {
                    Some(85.0 + (i % 10) as f64)
                },
                passed: if i % 3 == 0 { None } else { Some(i % 4 != 0) },
            })
            .collect();
        let attendance_days = (1..=day_count)
            .map(|d| ReportAttendanceDayRow {
                date: format!("2026-12-{d:02}"),
                slots: vec![(1, "H"), (2, "H"), (3, "S")],
            })
            .collect();
        StudentReportPdfData {
            month: "2026-12".to_string(),
            period_label: format_indonesian_month("2026-12"),
            printed_date_label: format_indonesian_date("2026-12-12"),
            student_name: "Ahmad Fulan".to_string(),
            nis: "2026001".to_string(),
            group_scope: "PUTRA".to_string(),
            dormitory_name: Some("Asrama Putra 1".to_string()),
            class_name: Some("Kelas 1A".to_string()),
            track_name: Some("Fan Nahwu".to_string()),
            homeroom_teacher_name: Some("Ustadz H. Fauzan".to_string()),
            days_studied: 45,
            target_days: 180,
            target_status: "AMAN",
            present: 20,
            sick: 1,
            permit: 1,
            absent: 0,
            attendance_percent: 90.9,
            passed_sks: 2,
            total_sks: sks_count as i64,
            sks_percent: 50.0,
            sks_rows,
            attendance_days,
        }
    }

    #[test]
    fn formats_indonesian_month_and_date() {
        assert_eq!(format_indonesian_month("2026-12"), "Desember 2026");
        assert_eq!(format_indonesian_date("2026-06-05"), "5 Juni 2026");
    }

    #[test]
    fn generates_valid_multipage_formal_rapot_pdf_and_zip() {
        let data = sample_report(30, 20);
        let pdf = build_formal_student_report_pdf(&data);
        assert!(pdf.starts_with(b"%PDF-1.4\n"));
        assert!(pdf.ends_with(b"%%EOF\n"));
        let as_str = String::from_utf8_lossy(&pdf);
        assert!(as_str.contains("/BaseFont /Helvetica-Bold"));
        assert!(as_str.contains("LAPORAN HASIL BELAJAR & KEHADIRAN SANTRI"));
        assert!(as_str.contains("RINCIAN SKS & NILAI"));
        assert!(as_str.contains("MATRIKS KEHADIRAN PER TANGGAL & JAM"));
        assert!(as_str.contains("Jam 1:H"));
        assert!(as_str.contains("Ustadz H. Fauzan"));
        assert!(as_str.contains("Bagian Akademik"));
        assert!(as_str.contains("Halaman 1 dari"));
        assert!(as_str.contains("Halaman 2 dari"));

        let zip = build_stored_zip(&[("rapor-1.pdf".into(), pdf)]);
        assert!(zip.starts_with(b"PK\x03\x04"));
        assert!(zip.windows(4).any(|w| w == b"PK\x01\x02"));
        assert!(zip.windows(4).any(|w| w == b"PK\x05\x06"));
    }
}
