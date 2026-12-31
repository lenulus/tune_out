#!/usr/bin/env python3
"""Puts the font, recordings and scripts into one standalone page: ../index.html"""
import base64, pathlib
src = pathlib.Path(__file__).resolve().parent
b64 = lambda p: base64.b64encode((src / p).read_bytes()).decode()
page = (src / "page.html").read_text()
code = "\n".join((src / f).read_text() for f in ("sound.js", "voice.js", "scene.js", "app.js"))
page = page.replace("{{SCRIPT}}", code).replace("{{FONT}}", b64("figtree.woff2"))
for name in ("beach", "fire", "birds"):
    page = page.replace("{{REC:%s}}" % name, b64(f"recordings/{name}.mp3"))
out = src.parent / "index.html"
out.write_text(page)
print(f"{out}  {out.stat().st_size / 1e6:.1f} MB")
