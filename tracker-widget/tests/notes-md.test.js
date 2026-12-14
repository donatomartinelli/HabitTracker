// A note written out as a page (src/js/modules/notes-md.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/js/core/notes-store.js';
import '../src/js/modules/notes-md.js';
const { html, toggle, headings } = globalThis.CortexNoteMd;
const known = { resolve: (t) => t !== 'Nowhere' };

test('nothing in a note can become code of the page', () => {
    const out = html('<img src=x onerror=alert(1)> **<b>x</b>** [[<script>]] [a](javascript:alert(1)) `<i>`\n\n| a |\n|---|\n| <u>z</u> |', known);
    assert.ok(!/<(img|script|i|u|b)\b/.test(out), out);
    assert.ok(!/href="javascript/.test(out));
    assert.ok(html('[x](https://a.b/"onmouseover="y)').includes('&quot;onmouseover'));
});

test('links between notes, embeds, tags and days', () => {
    const out = html('See [[Limits|the limits]] and [[Nowhere]] #maths @2026-12-14', known);
    assert.match(out, /data-note="Limits"[^>]*>the limits</);
    assert.match(out, /md-link is-new" data-note="Nowhere"/);
    assert.match(out, /data-tag="maths"/);
    assert.match(out, /data-day="2026-12-14"/);
    assert.match(html('![[Limits]]', { embed: (t) => `<section>${t}</section>` }), /<section>Limits<\/section>/);
});

test('lists inside lists, and checkboxes that know their line', () => {
    const out = html('intro\n\n- one\n  - two\n- [ ] three\n- [x] four', known);
    assert.match(out, /<ul><li class="">one<ul><li class="">two<\/li><\/ul><\/li>/);
    assert.match(out, /data-check="4"/);
    assert.match(out, /is-check is-done/);
    assert.equal(toggle('a\n- [ ] b', 1), 'a\n- [x] b');
    assert.equal(toggle('a\n- [x] b', 1), 'a\n- [ ] b');
    assert.match(html('3. c\n4. d'), /<ol start="3">/);
});

test('money is not a formula, a formula is', () => {
    assert.ok(!html('it costs $5 or $10').includes('md-tex'));
    assert.match(html('so $x^2 < 1$ holds'), /data-tex="x\^2 &lt; 1"/);
    assert.match(html('$$\n\\int f\n$$'), /data-tex="\\int f" data-block/);
    assert.ok(html('`$a$`').includes('<code>$a$</code>'));
});

test('headings, quotes, callouts, code and tables', () => {
    const out = html('# One\n> quoted\n\n> [!theorem] Weierstrass\n> text\n\n```js\na < b\n```\n\n| a | b |\n|---|--:|\n| 1 | 2 |');
    assert.match(out, /<h2 data-line="0">One<\/h2><blockquote><p>quoted/);
    assert.match(out, /md-call is-theorem"><b>Weierstrass<\/b><p>text/);
    assert.match(out, /<pre><code>a &lt; b<\/code><\/pre>/);
    assert.match(out, /<td style="text-align:right">2<\/td>/);
    assert.deepEqual(headings('# A\n```\n# no\n```\n## B').map(h => h.text), ['A', 'B']);
});

test('emphasis does not break words, formulas or stars alone', () => {
    assert.equal(html('a **b** *c* ==d== ~~e~~ snake_case_name 2 * 3 * 4'), '<p>a <strong>b</strong> <em>c</em> <mark>d</mark> <s>e</s> snake_case_name 2 * 3 * 4</p>');
});
