PAGE_WIDTH = 595
PAGE_HEIGHT = 842
MARGIN = 50
FOOTER_LIMIT = 62

DARK = (0.06, 0.09, 0.16)
MUTED = (0.39, 0.45, 0.55)
ACCENT = (0.145, 0.388, 0.922)
BORDER = (0.886, 0.91, 0.941)
SUBTLE = (0.945, 0.961, 0.976)
WHITE = (1.0, 1.0, 1.0)


def _escape_text(text: str) -> str:
    clean = str(text).replace("\r", " ").replace("\n", " ")
    clean = clean.encode("cp1252", errors="replace").decode("cp1252")
    return clean.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _char_factor(bold: bool) -> float:
    return 0.56 if bold else 0.52


def text_width(text: str, size: float, bold: bool = False) -> float:
    return len(str(text)) * size * _char_factor(bold)


def wrap_text(text: str, max_width: float, size: float, bold: bool = False) -> list:
    words = str(text).split()
    if not words:
        return [""]
    lines = []
    current = ""
    for word in words:
        candidate = word if not current else f"{current} {word}"
        if text_width(candidate, size, bold) <= max_width:
            current = candidate
            continue
        if current:
            lines.append(current)
            current = ""
        while text_width(word, size, bold) > max_width:
            max_chars = max(1, int(max_width / (size * _char_factor(bold))))
            chunk = word[:max_chars]
            while max_chars > 1 and text_width(chunk, size, bold) > max_width:
                max_chars -= 1
                chunk = word[:max_chars]
            lines.append(chunk)
            word = word[max_chars:]
        current = word
    if current:
        lines.append(current)
    return lines or [""]


class PDFBuilder:
    def __init__(self) -> None:
        self._pages = []
        self.y = PAGE_HEIGHT - 56
        self._new_page()

    def _new_page(self) -> None:
        self._pages.append([])
        self.y = PAGE_HEIGHT - 56

    def _add(self, op: str) -> None:
        self._pages[-1].append(op)

    def ensure_space(self, height: float) -> bool:
        if self.y - height < FOOTER_LIMIT:
            self._new_page()
            return True
        return False

    def rect(self, x: float, y: float, w: float, h: float, fill=WHITE) -> None:
        r, g, b = fill
        self._add(f"{r:.3f} {g:.3f} {b:.3f} rg {x:.2f} {y:.2f} {w:.2f} {h:.2f} re f")

    def line(self, x1: float, y1: float, x2: float, y2: float, color=BORDER, width: float = 0.7) -> None:
        r, g, b = color
        self._add(f"{r:.3f} {g:.3f} {b:.3f} RG {width:.2f} w {x1:.2f} {y1:.2f} m {x2:.2f} {y2:.2f} l S")

    def text(self, x: float, y: float, text: str, size: float = 10, bold: bool = False, color=DARK) -> None:
        font = "F2" if bold else "F1"
        r, g, b = color
        escaped = _escape_text(text)
        self._add(
            f"BT /{font} {size:.2f} Tf {r:.3f} {g:.3f} {b:.3f} rg "
            f"{x:.2f} {y:.2f} Td ({escaped}) Tj ET"
        )

    def _add_footers(self) -> None:
        total = len(self._pages)
        for index, ops in enumerate(self._pages, start=1):
            r, g, b = BORDER
            ops.append(f"{r:.3f} {g:.3f} {b:.3f} RG 0.60 w {MARGIN:.2f} 52.00 m {PAGE_WIDTH - MARGIN:.2f} 52.00 l S")
            left = "Documento informativo generado por LUNA"
            right = f"Página {index} de {total}"
            r, g, b = MUTED
            left_esc = _escape_text(left)
            right_esc = _escape_text(right)
            ops.append(
                f"BT /F1 8.00 Tf {r:.3f} {g:.3f} {b:.3f} rg "
                f"{MARGIN:.2f} 38.00 Td ({left_esc}) Tj ET"
            )
            right_x = PAGE_WIDTH - MARGIN - text_width(right, 8)
            ops.append(
                f"BT /F1 8.00 Tf {r:.3f} {g:.3f} {b:.3f} rg "
                f"{right_x:.2f} 38.00 Td ({right_esc}) Tj ET"
            )

    def build(self) -> bytes:
        self._add_footers()
        page_count = len(self._pages)
        streams = []
        for ops in self._pages:
            content = "\n".join(ops).encode("cp1252", errors="replace")
            streams.append(b"stream\n" + content + b"\nendstream")

        page_ids = [5 + i * 2 for i in range(page_count)]
        objects = {}
        objects[1] = b"<< /Type /Catalog /Pages 2 0 R >>"
        kids = " ".join(f"{pid} 0 R" for pid in page_ids)
        objects[2] = f"<< /Type /Pages /Kids [{kids}] /Count {page_count} >>".encode("ascii")
        objects[3] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"
        objects[4] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"

        for i in range(page_count):
            page_id = 5 + i * 2
            content_id = page_id + 1
            page_dict = (
                f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {PAGE_WIDTH} {PAGE_HEIGHT}] "
                f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {content_id} 0 R >>"
            ).encode("ascii")
            objects[page_id] = page_dict
            stream = streams[i]
            objects[content_id] = f"<< /Length {len(stream)} >>\n".encode("ascii") + stream

        total_objects = 4 + page_count * 2
        out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets = {}
        for number in range(1, total_objects + 1):
            offsets[number] = len(out)
            out.extend(f"{number} 0 obj\n".encode("ascii"))
            out.extend(objects[number])
            out.extend(b"\nendobj\n")

        xref_offset = len(out)
        out.extend(f"xref\n0 {total_objects + 1}\n".encode("ascii"))
        out.extend(b"0000000000 65535 f \n")
        for number in range(1, total_objects + 1):
            out.extend(f"{offsets[number]:010d} 00000 n \n".encode("ascii"))
        out.extend(
            (
                f"trailer\n<< /Size {total_objects + 1} /Root 1 0 R >>\n"
                f"startxref\n{xref_offset}\n%%EOF"
            ).encode("ascii")
        )
        result = bytes(out)
        assert result.startswith(b"%PDF-1.4") and result.endswith(b"%%EOF")
        return result


def build_report_pdf(report: dict) -> bytes:
    pdf = PDFBuilder()
    content_width = PAGE_WIDTH - MARGIN * 2

    for line in wrap_text(report["title"], content_width, 16, bold=True):
        pdf.text(MARGIN, pdf.y, line, 16, bold=True, color=DARK)
        pdf.y -= 20
    pdf.y -= 2
    pdf.text(MARGIN, pdf.y, report["subtitle"], 9.5, color=MUTED)
    pdf.y -= 16
    pdf.line(MARGIN, pdf.y, PAGE_WIDTH - MARGIN, pdf.y, color=BORDER, width=1.0)
    pdf.y -= 22

    headline_lines = wrap_text(report["headline"], content_width - 28, 15, bold=True)
    block_height = 70 + (len(headline_lines) - 1) * 19
    pdf.ensure_space(block_height)
    top_y = pdf.y
    bottom_y = top_y - block_height
    pdf.rect(MARGIN, bottom_y, content_width, block_height, fill=SUBTLE)
    pdf.rect(MARGIN, bottom_y, 4, block_height, fill=ACCENT)
    pdf.text(MARGIN + 14, top_y - 16, report["headline_label"], 8, bold=True, color=ACCENT)
    name_y = top_y - 38
    for line in headline_lines:
        pdf.text(MARGIN + 14, name_y, line, 15, bold=True, color=DARK)
        name_y -= 19
    pdf.text(MARGIN + 14, name_y - 1, report["document_label"], 10, bold=True, color=DARK)
    pdf.y = bottom_y - 24

    table_title = "DETALLE DE LA INFORMACIÓN"

    def draw_table_heading() -> None:
        pdf.text(MARGIN, pdf.y, table_title, 9, bold=True, color=ACCENT)
        pdf.y -= 20

    pdf.ensure_space(54)
    draw_table_heading()

    label_width = 180
    value_x = MARGIN + label_width + 12
    value_width = content_width - label_width - 22

    for index, (label, value) in enumerate(report["rows"]):
        value_lines = wrap_text(value, value_width, 10)
        row_height = max(30, 27 + (len(value_lines) - 1) * 14)
        if pdf.ensure_space(row_height):
            draw_table_heading()
        top = pdf.y
        if index % 2 == 0:
            pdf.rect(MARGIN, top - row_height, content_width, row_height, fill=(0.973, 0.98, 0.988))
        pdf.text(MARGIN, top - 17, label, 9, bold=True, color=MUTED)
        line_y = top - 17
        for value_line in value_lines:
            pdf.text(value_x, line_y, value_line, 10, color=DARK)
            line_y -= 14
        pdf.line(MARGIN, top - row_height, PAGE_WIDTH - MARGIN, top - row_height, color=BORDER, width=0.6)
        pdf.y = top - row_height

    return pdf.build()
