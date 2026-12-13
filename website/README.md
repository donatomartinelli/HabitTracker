# The public page of Cortex

https://donatomartinelli.github.io/cortex/ (Italian) and https://donatomartinelli.github.io/cortex/en/ (English),
served by the portfolio repo: `donatomartinelli.github.io/static/cortex/`.

- `template.html` the page, the same for both languages
- `texts.py` its words, in Italian and in English
- `site.css`, `site.js` how it looks and what moves. The bar at the top runs the app's real parser
- `media/` pictures of the real app with invented data: no real Cortex is in it
- `build.py` writes the two pages, and copies the parser from `tracker-widget/src/js/core/nl-parser.js`

After a change here, or in the parser:

```powershell
python build.py
```

then commit and push `static/cortex/` in the portfolio repo. With a `media/film.mp4` (and its first picture,
`media/film.webp`) the page also gets the section with the film; without it, the section is left out.

The privacy page is written directly in the portfolio repo, `static/cortex/privacy/index.html`.
