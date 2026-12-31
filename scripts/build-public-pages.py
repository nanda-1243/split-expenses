#!/usr/bin/env python3
"""Makes Hisaab's public web pages from the app repo's docs (the only place to edit them).

  python3 scripts/build-public-pages.py . HEAD ../hisaab

The last argument is a copy of the public repository nanda-1243/hisaab, which GitHub Pages serves.
Needs pandoc.
"""
import html, re, subprocess, sys
from pathlib import Path

repo, ref, out = sys.argv[1], sys.argv[2], Path(sys.argv[3])
HOLDER = 'nanda-1243'
CONTACT = 'nandagopal1000gb@gmail.com'
PAGES = {'privacy-policy': 'Privacy policy', 'delete-account': 'Delete your account', 'user-guide': 'User guide', 'chat-rules': 'Chat rules'}

def show(path, text=True):
    r = subprocess.run(['git', '-C', repo, 'show', f'{ref}:{path}'], capture_output=True, check=True).stdout
    return r.decode() if text else r

CSS = '''
:root{color-scheme:light}
*{box-sizing:border-box}
body{margin:0;background:#FFFDF7;color:#1B2447;font:17px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header{background:#B3141D;color:#fff}
header div,main,footer{max-width:46rem;margin:0 auto;padding:1rem 1.25rem}
header a{color:#fff;text-decoration:none;margin-right:1.1rem;display:inline-block;padding:.35rem 0}
header a.home{font-weight:700;font-size:1.25rem}
header a[aria-current]{text-decoration:underline;text-underline-offset:.3em}
h1{font-size:1.9rem;line-height:1.25;margin:1rem 0}
h2{font-size:1.35rem;margin:2.2rem 0 .6rem;padding-top:.6rem;border-top:1px solid #E3DCC8}
a{color:#A3121A}
img{max-width:100%;height:auto;border:1px solid #E3DCC8;border-radius:12px;margin:0 .5rem .5rem 0;vertical-align:top}
.scroll{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:.95rem}
th,td{text-align:left;vertical-align:top;padding:.55rem .6rem;border:1px solid #E3DCC8}
code{background:#F3EEDF;padding:.1em .3em;border-radius:4px;font-size:.92em}
footer{border-top:1px solid #E3DCC8;margin-top:3rem;font-size:.9rem;color:#4A5170}
'''

def page(slug, title, body, description):
    nav = ''.join(f'<a href="{s}.html"{" aria-current=page" if s == slug else ""}>{t}</a>' for s, t in PAGES.items())
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)}</title>
<meta name="description" content="{html.escape(description)}">
<link rel="icon" href="icon.png">
<style>{CSS}</style>
</head>
<body>
<header><div><a class="home" href="index.html">Hisaab</a><nav aria-label="Pages">{nav}</nav></div></header>
<main>
{body}
</main>
<footer>© 2026 {HOLDER}. All rights reserved. Questions: <a href="mailto:{CONTACT}">{CONTACT}</a></footer>
</body>
</html>
'''

def render(md):
    h = subprocess.run(['pandoc', '-f', 'gfm+gfm_auto_identifiers', '-t', 'html5', '--wrap=none'], input=md, capture_output=True, text=True, check=True).stdout
    h = re.sub(r'href="([a-z-]+)\.md(#[^"]*)?"', lambda m: f'href="{m[1]}.html{m[2] or ""}"', h)
    h = h.replace('<table>', '<div class="scroll"><table>').replace('</table>', '</table></div>')
    return re.sub(r'<img src="guide/', '<img loading="lazy" src="guide/', h)

out.mkdir(parents=True, exist_ok=True)
(out / 'guide').mkdir(exist_ok=True)
used = set()
for slug, name in PAGES.items():
    body = render(show(f'docs/{slug}.md'))
    used |= set(re.findall(r'src="(guide/[^"]+)"', body))
    (out / f'{slug}.html').write_text(page(slug, f'{name} · Hisaab', body, f'{name} of Hisaab, an expense tracker and bill splitter for Android.'))
for f in sorted(used):
    (out / f).write_bytes(show(f'docs/{f}', text=False))
(out / 'icon.png').write_bytes(show('assets/favicon.png', text=False))
intro = '<h1>Hisaab</h1>\n<p>A free expense tracker and bill splitter for Android. No ads, and your data stays on your phone unless you choose to sync.</p>\n<ul>\n' + '\n'.join(f'<li><a href="{s}.html">{t}</a></li>' for s, t in PAGES.items()) + '\n</ul>'
(out / 'index.html').write_text(page('', 'Hisaab', intro, 'Hisaab, a free expense tracker and bill splitter for Android.'))
(out / '.nojekyll').write_text('')
(out / 'README.md').write_text(f'''# Hisaab: public pages

The privacy policy, account deletion page, user guide and chat rules of Hisaab, an expense tracker and bill splitter for Android.

© 2026 {HOLDER}. All rights reserved. Questions: {CONTACT}
''')
print('pages', len(PAGES) + 1, 'pictures', len(used))
