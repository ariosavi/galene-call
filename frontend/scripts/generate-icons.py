#!/usr/bin/env python3
"""Draw the Galene Call home-screen icons. No third-party image library."""
import math
import struct
import zlib
from pathlib import Path

BG = (12, 15, 18, 255)
MINT = (62, 224, 176, 255)
INK = (6, 40, 30, 255)
OUT = Path(__file__).resolve().parents[1] / "public"


def chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_png(path: Path, width: int, height: int, pixels: bytearray) -> None:
    raw = b"".join(b"\x00" + bytes(pixels[y * width * 4:(y + 1) * width * 4]) for y in range(height))
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    path.write_bytes(png)


def set_pixel(buf: bytearray, width: int, height: int, x: int, y: int, color: tuple[int, int, int, int]) -> None:
    ix, iy = int(x), int(y)
    if 0 <= ix < width and 0 <= iy < height:
        i = (iy * width + ix) * 4
        buf[i:i + 4] = bytes(color)


def fill_circle(buf: bytearray, width: int, height: int, cx: float, cy: float, radius: float, color: tuple[int, int, int, int]) -> None:
    r2 = radius * radius
    for y in range(int(cy - radius) - 1, int(cy + radius) + 2):
        for x in range(int(cx - radius) - 1, int(cx + radius) + 2):
            if (x - cx) ** 2 + (y - cy) ** 2 <= r2:
                set_pixel(buf, width, height, x, y, color)


def fill_round_rect(
    buf: bytearray,
    width: int,
    height: int,
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    radius: float,
    color: tuple[int, int, int, int],
) -> None:
    for y in range(int(y0), int(y1) + 1):
        for x in range(int(x0), int(x1) + 1):
            dx = dy = 0.0
            inside = True
            if x < x0 + radius and y < y0 + radius:
                dx, dy = x - (x0 + radius), y - (y0 + radius)
            elif x > x1 - radius and y < y0 + radius:
                dx, dy = x - (x1 - radius), y - (y0 + radius)
            elif x < x0 + radius and y > y1 - radius:
                dx, dy = x - (x0 + radius), y - (y1 - radius)
            elif x > x1 - radius and y > y1 - radius:
                dx, dy = x - (x1 - radius), y - (y1 - radius)
            else:
                inside = True
            if dx or dy:
                inside = dx * dx + dy * dy <= radius * radius
            if inside:
                set_pixel(buf, width, height, x, y, color)


def draw_phone(buf: bytearray, size: int, scale: float) -> None:
    cx = cy = (size - 1) / 2
    half_w = 0.34 * scale
    half_h = 0.48 * scale
    radius = 0.12 * scale
    fill_round_rect(buf, size, size, cx - half_w, cy - half_h, cx + half_w, cy + half_h, radius, INK)
    inset = 0.07 * scale
    fill_round_rect(
        buf, size, size,
        cx - half_w + inset, cy - half_h + inset * 1.6,
        cx + half_w - inset, cy + half_h - inset * 2.4,
        radius * 0.7, MINT,
    )
    fill_circle(buf, size, size, cx, cy + half_h - inset * 1.15, 0.035 * scale, INK)


def icon(size: int, maskable: bool) -> bytearray:
    buf = bytearray(BG * (size * size))
    cx = cy = (size - 1) / 2
    diameter = 0.52 if maskable else 0.74
    fill_circle(buf, size, size, cx, cy, size * diameter / 2, MINT)
    draw_phone(buf, size, size * (0.34 if maskable else 0.46))
    return buf


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    files = {
        "icon-192.png": icon(192, False),
        "icon-512.png": icon(512, False),
        "icon-maskable-192.png": icon(192, True),
        "icon-maskable-512.png": icon(512, True),
        "apple-touch-icon.png": icon(180, False),
    }
    for name, pixels in files.items():
        side = int(math.sqrt(len(pixels) / 4))
        write_png(OUT / name, side, side, pixels)
        print(name, side)


if __name__ == "__main__":
    main()
