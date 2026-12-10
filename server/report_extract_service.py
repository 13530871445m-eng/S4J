import base64
import io
import json
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")


def _extract_with_pypdf(pdf_bytes: bytes) -> tuple[str, int]:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(pdf_bytes))
    pages = []
    for page in reader.pages:
      text = page.extract_text() or ""
      if text.strip():
        pages.append(text.strip())
    return "\n\n".join(pages).strip(), len(reader.pages)


def _extract_with_pdfplumber(pdf_bytes: bytes) -> tuple[str, int]:
    import pdfplumber

    pages = []
    with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
        for page in pdf.pages:
            text = page.extract_text() or ""
            if text.strip():
                pages.append(text.strip())
        return "\n\n".join(pages).strip(), len(pdf.pages)


def main() -> None:
    try:
        payload = json.loads(sys.stdin.read() or "{}")
        file_base64 = payload.get("fileBase64") or ""
        if not file_base64:
            print(json.dumps({"status": "failed", "message": "Missing fileBase64"}, ensure_ascii=False))
            return

        pdf_bytes = base64.b64decode(file_base64)
        text = ""
        page_count = 0
        errors = []

        try:
            text, page_count = _extract_with_pypdf(pdf_bytes)
        except Exception as exc:
            errors.append(f"pypdf:{exc}")

        if not text.strip():
            try:
                text, page_count = _extract_with_pdfplumber(pdf_bytes)
            except Exception as exc:
                errors.append(f"pdfplumber:{exc}")

        if not text.strip():
            print(json.dumps({
                "status": "failed",
                "message": "Unable to extract readable text from PDF",
                "details": errors
            }, ensure_ascii=False))
            return

        print(json.dumps({
            "status": "ok",
            "text": text,
            "pageCount": page_count,
            "details": errors
        }, ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({"status": "failed", "message": str(exc)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
