#!/usr/bin/env python3
"""
Βελτιστοποίηση φωτογραφιών για το site (προαιρετικό).

Διαβάζει τις φωτογραφίες από το assets/ (χωρίς να τις αλλάζει) και δημιουργεί:
  assets/web/<όνομα>          μέγιστη διάσταση 1600px, JPEG quality ~82
  assets/web/thumbs/<όνομα>   μικρογραφίες 360px
  assets/web/og.jpg           εικόνα 1200x630 για κοινοποιήσεις (Open Graph)

Χρήση (από τον φάκελο του project):
  python3 tools/optimize_images.py            # όλες οι φωτογραφίες
  python3 tools/optimize_images.py --og 2.jpg # ποια φωτογραφία γίνεται og.jpg

Χρειάζεται Pillow (pip3 install Pillow). Αν δεν το έχεις, το site δουλεύει
κανονικά και με τα πρωτότυπα αρχεία του assets/.
"""
import argparse
import sys
from pathlib import Path

try:
    from PIL import Image, ImageOps
except ImportError:
    sys.exit("Το Pillow δεν είναι εγκατεστημένο. Το site θα χρησιμοποιήσει τα πρωτότυπα αρχεία.")

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets"
WEB = SRC / "web"
THUMBS = WEB / "thumbs"
EXTS = {".jpg", ".jpeg", ".png", ".webp"}
MAX_SIDE = 1600
THUMB_SIDE = 360
QUALITY = 82


def save(im, path):
    ext = path.suffix.lower()
    if ext in (".jpg", ".jpeg"):
        im.convert("RGB").save(path, "JPEG", quality=QUALITY, optimize=True, progressive=True)
    elif ext == ".png":
        im.save(path, "PNG", optimize=True)
    else:
        im.save(path, "WEBP", quality=QUALITY)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--og", default="2.jpg", help="φωτογραφία για το og.jpg")
    args = ap.parse_args()

    WEB.mkdir(exist_ok=True)
    THUMBS.mkdir(exist_ok=True)
    files = sorted(p for p in SRC.iterdir() if p.is_file() and p.suffix.lower() in EXTS)
    for p in files:
        im = ImageOps.exif_transpose(Image.open(p))
        big = im.copy()
        big.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
        save(big, WEB / p.name)
        small = im.copy()
        small.thumbnail((THUMB_SIDE, THUMB_SIDE), Image.LANCZOS)
        save(small, THUMBS / p.name)
        print(f"{p.name}: {im.size} -> {big.size}")

    og_src = SRC / args.og
    if og_src.exists():
        im = ImageOps.exif_transpose(Image.open(og_src)).convert("RGB")
        im = ImageOps.fit(im, (1200, 630), Image.LANCZOS, centering=(0.5, 0.55))
        im.save(WEB / "og.jpg", "JPEG", quality=QUALITY, optimize=True, progressive=True)
        print("og.jpg δημιουργήθηκε από", args.og)


if __name__ == "__main__":
    main()
