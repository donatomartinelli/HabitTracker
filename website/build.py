"""Builds the public page of Cortex into the portfolio repo, in Italian and in English.

    python build.py            (from this folder)

Writes static/cortex/ there: index.html, en/index.html, site.css, site.js, nl-parser.js, media/.
The privacy page is not touched: it lives only in the portfolio repo.
"""
import hashlib, pathlib, re, shutil, sys
from texts import IT, EN

HERE = pathlib.Path(__file__).resolve().parent
APP = HERE.parent / 'tracker-widget' / 'src'
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent.parent / 'donatomartinelli.github.io' / 'static' / 'cortex'

template = (HERE / 'template.html').read_text(encoding='utf-8')
# without the film file the section stays out, instead of a player that plays nothing
if not (HERE / 'media' / 'film.mp4').exists():
    template = re.sub(r'\s*<!--FILM-->.*?<!--/FILM-->', '', template, flags=re.S)
template = re.sub(r'\s*<!--/?FILM-->', '', template)

(OUT / 'en').mkdir(parents=True, exist_ok=True)
for name, src in {'site.css': HERE / 'site.css', 'site.js': HERE / 'site.js', 'nl-parser.js': APP / 'js' / 'core' / 'nl-parser.js'}.items():
    shutil.copyfile(src, OUT / name)
(OUT / 'media').mkdir(exist_ok=True)
for f in sorted((HERE / 'media').iterdir()):
    shutil.copyfile(f, OUT / 'media' / f.name)

# the address of css and js changes when they do, or old copies stay in the browsers
version = hashlib.sha256(b''.join((OUT / n).read_bytes() for n in ('site.css', 'site.js', 'nl-parser.js'))).hexdigest()[:8]
assert set(IT) == set(EN), set(IT) ^ set(EN)
for texts, path in ((IT, OUT / 'index.html'), (EN, OUT / 'en' / 'index.html')):
    used = set()
    def fill(m, texts=texts, used=used):
        used.add(m.group(1))
        return version if m.group(1) == 'v' else texts[m.group(1)]
    page = re.sub(r'\{\{(\w+)\}\}', fill, template)
    path.write_text(page, encoding='utf-8', newline='\n')
    print(path, len(page), 'unused:', sorted(set(texts) - used) or 'none')
