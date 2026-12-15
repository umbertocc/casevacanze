import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  extractBlogArticles,
  extractBlogArticleContents,
  getAvailableAttractions,
  parseAttractions,
  resolveAttraction,
} from './place-attractions.mjs';

const attractions = [
  { id: 1, nome: 'Spiaggia di Torre Pali', localita: 'Torre Pali', categoria: 'spiaggia' },
  { id: 2, nome: 'Grotta Zinzulusa', localita: 'Castro', categoria: 'grotta' },
  { id: 3, nome: 'Basilica di Santa Croce', localita: 'Lecce', categoria: 'religioso' },
];

test('parses the Salento attraction catalog', () => {
  const json = readFileSync(new URL('../../input/attrazioni_salento.json', import.meta.url), 'utf8');
  const catalog = parseAttractions(json);

  assert.equal(catalog.length, 50);
  assert.equal(catalog[0].nome, 'Spiaggia di Torre Pali');
});

test('rejects invalid attraction catalogs and duplicate IDs', () => {
  assert.throws(() => parseAttractions('{'), /not valid JSON/);
  assert.throws(() => parseAttractions('{"attrazioni":[]}'), /non-empty/);
  assert.throws(() => parseAttractions(JSON.stringify({ attrazioni: [attractions[0], attractions[0]] })), /unique positive id/);
});

test('resolves a name from the list while ignoring case and accents', () => {
  assert.equal(resolveAttraction('  grotta zinzulusa ', attractions).id, 2);
  assert.throws(() => resolveAttraction('Castello di Castro', attractions), /not an exact name/);
});

test('filters attractions covered by blog cards, linked pages, and existing drafts', () => {
  const blogHtml = `<div class="article-grid">
    <article class="article-card"><a href="/torre-pali"><h3>Guida: Spiaggia di Torre Pali</h3></a></article>
    <article class="article-card"><a href="/castro"><h3>Castro</h3></a></article>
  </div>`;
  const contents = extractBlogArticleContents(blogHtml, {
    castro: '<article><h1>Grotta Zinzulusa</h1></article>',
  });
  const drafts = ['---\nattraction_id: 3\nattraction: "Basilica di Santa Croce"\n---'];

  assert.deepEqual(getAvailableAttractions(attractions, [...contents, ...drafts]), []);
});

test('does not mark an attraction covered by a partial name match', () => {
  const covered = getAvailableAttractions(attractions, ['<h1>Guida al litorale di Torre Pali</h1>']);

  assert.deepEqual(covered.map(({ id }) => id), [1, 2, 3]);
});

test('builds an available-topic pool from the current blog and draft files', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const docsDirectory = join(root, 'docs');
  const blogHtml = readFileSync(join(docsDirectory, 'blog.html'), 'utf8');
  const catalog = parseAttractions(readFileSync(join(root, 'input', 'attrazioni_salento.json'), 'utf8'));
  const detailPagesByRoute = Object.fromEntries(extractBlogArticles(blogHtml)
    .map(({ route }) => route)
    .filter(Boolean)
    .filter((route) => existsSync(join(docsDirectory, `${route}.html`)))
    .map((route) => [route, readFileSync(join(docsDirectory, `${route}.html`), 'utf8')]));
  const draftsDirectory = join(root, 'blog-drafts');
  const drafts = readdirSync(draftsDirectory)
    .filter((filename) => filename.endsWith('.md'))
    .map((filename) => readFileSync(join(draftsDirectory, filename), 'utf8'));
  const available = getAvailableAttractions(catalog, [
    ...extractBlogArticleContents(blogHtml, detailPagesByRoute),
    ...drafts,
  ]);

  assert.ok(available.length > 0);
  assert.ok(available.length < catalog.length);
  assert.ok(available.every(({ id }) => catalog.some((attraction) => attraction.id === id)));
});