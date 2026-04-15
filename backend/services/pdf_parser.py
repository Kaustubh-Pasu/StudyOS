import io

from fastapi import UploadFile
from pypdf import PdfReader


async def extract_text(file: UploadFile) -> str:
    """Extract plain text from an uploaded PDF file.

    Returns the concatenated text of all pages. Returns empty string if
    pypdf cannot extract text (scanned/image-based PDFs).
    """
    contents = await file.read()
    buffer = io.BytesIO(contents)
    reader = PdfReader(buffer)
    pages = [page.extract_text() or "" for page in reader.pages]
    return "\n".join(pages)
