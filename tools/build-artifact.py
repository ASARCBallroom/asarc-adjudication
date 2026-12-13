#!/usr/bin/env python3
"""Bundle the app into one self-contained HTML file (demo mode) for sharing as a prototype.
Usage: python3 tools/build-artifact.py dist/asarc-demo.html"""
import base64, pathlib, re, sys
root = pathlib.Path(__file__).resolve().parent.parent
html = (root / 'index.html').read_text()
logo = base64.b64encode((root / 'assets/asarc-logo-white.png').read_bytes()).decode()
html = html.replace('<link rel="icon" href="assets/asarc-logo-white.png">\n', '')
html = html.replace('assets/asarc-logo-white.png', 'data:image/png;base64,' + logo)
html = re.sub(r'<script src="config.js"></script>\n<script>if \(window.ASARC_CONFIG.*?</script>\n', '', html, flags=re.S)
for name in ['engine', 'sample', 'sync', 'app']:
    js = (root / f'src/{name}.js').read_text()
    html = html.replace(f'<script src="src/{name}.js"></script>', '<script>\n' + js + '\n</script>')
out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else root / 'dist/asarc-demo.html')
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(html)
print(f'wrote {out} ({len(html):,} bytes)')
