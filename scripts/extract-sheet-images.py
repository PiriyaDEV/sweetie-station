#!/usr/bin/env python3
"""Extract Google Sheets-exported drawing images into row-keyed data URIs."""
from __future__ import annotations

import argparse
import base64
import io
import json
import sys
from collections import defaultdict
from pathlib import Path
from datetime import date, datetime, time

try:
    from openpyxl import load_workbook
    from PIL import Image, ImageOps
except ImportError as exc:
    raise SystemExit(
        f"Missing Python dependency: {exc.name}. Install with: "
        "python3 -m pip install -r scripts/requirements-image-transform.txt"
    ) from exc

MAX_CELL_PAYLOAD_CHARS = 30_000
MAX_DIMENSION = 480
QUALITY_STEPS = (72, 64, 56, 48, 40)


def webp_data_url(raw: bytes, max_chars: int) -> str:
    with Image.open(io.BytesIO(raw)) as source:
        image = ImageOps.exif_transpose(source)
        if image.mode not in ("RGB", "RGBA"):
            image = image.convert("RGBA" if "transparency" in image.info else "RGB")
        image.thumbnail((MAX_DIMENSION, MAX_DIMENSION), Image.Resampling.LANCZOS)

        while True:
            for quality in QUALITY_STEPS:
                output = io.BytesIO()
                image.save(output, format="WEBP", quality=quality, method=3)
                encoded = base64.b64encode(output.getvalue()).decode("ascii")
                data_url = f"data:image/webp;base64,{encoded}"
                if len(data_url) <= max_chars:
                    return data_url
            next_width = max(96, int(image.width * 0.82))
            next_height = max(96, int(image.height * 0.82))
            if (next_width, next_height) == image.size:
                raise ValueError("An image could not be compressed below the app cell limit.")
            image = image.resize((next_width, next_height), Image.Resampling.LANCZOS)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("workbook", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    if not args.workbook.is_file():
        raise SystemExit(f"Master workbook export not found: {args.workbook}")

    workbook = load_workbook(args.workbook, read_only=False, data_only=True)
    sheets = []
    total_images = 0
    max_chars = 0
    for sheet_index, worksheet in enumerate(workbook.worksheets, start=1):
        images_by_row: dict[str, list[str]] = defaultdict(list)
        column_counts: dict[str, int] = defaultdict(int)
        headers = [worksheet.cell(1, column).value for column in range(1, worksheet.max_column + 1)]
        rows = []
        for row_number, row_values in enumerate(worksheet.iter_rows(min_row=2, max_row=worksheet.max_row, max_col=worksheet.max_column, values_only=True), start=2):
            cells = []
            for value in row_values:
                if isinstance(value, (datetime, date, time)):
                    cells.append(value.isoformat())
                elif isinstance(value, (str, int, float, bool)) or value is None:
                    cells.append(value)
                else:
                    cells.append(str(value))
            while cells and cells[-1] in (None, ''):
                cells.pop()
            if any(value not in (None, '') for value in cells):
                rows.append({"rowNumber": row_number, "cells": cells})
        records = []
        for image in getattr(worksheet, "_images", []):
            anchor = getattr(image, "anchor", None)
            marker = getattr(anchor, "_from", None)
            if marker is None:
                continue
            row_number = int(marker.row) + 1
            column_number = int(marker.col) + 1
            records.append((row_number, column_number, image._data()))
            column_counts[str(column_number)] += 1

        counts_by_row: dict[int, int] = defaultdict(int)
        for row_number, _, _ in records:
            counts_by_row[row_number] += 1
        for row_number, column_number, raw in records:
            target_chars = max(6_000, (MAX_CELL_PAYLOAD_CHARS - 2) // counts_by_row[row_number])
            data_url = webp_data_url(raw, target_chars)
            images_by_row[str(row_number)].append(data_url)
            total_images += 1
            max_chars = max(max_chars, len(data_url))
        row_numbers = {row["rowNumber"] for row in rows}
        for image_row in images_by_row:
            row_number = int(image_row)
            if row_number not in row_numbers:
                rows.append({"rowNumber": row_number, "cells": []})
        rows.sort(key=lambda row: row["rowNumber"])
        sheets.append({
            "title": worksheet.title,
            "sourceSheetId": str(sheet_index),
            "headers": headers,
            "rows": rows,
            "imagesByRow": dict(images_by_row),
            "imageColumns": dict(column_counts),
        })

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps({"sheets": sheets}, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({"sheetsWithImages": len(sheets), "images": total_images, "maxDataUrlChars": max_chars, "output": str(args.output)}))


if __name__ == "__main__":
    main()
