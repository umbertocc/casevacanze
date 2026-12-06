import assert from 'node:assert/strict';
import test from 'node:test';
import { extractGroundedArticle, renderDraft } from './blog-article.mjs';

const article = {
  title: 'Novità nel Salento',
  excerpt: 'Una notizia utile a chi viaggia nel Salento.',
  sections: [
    { heading: 'La notizia', paragraphs: ['Descrizione verificata della notizia.'] },
    { heading: 'Il contesto', paragraphs: ['Informazioni utili per inquadrare la notizia.'] },
    { heading: 'Per chi viaggia', paragraphs: ['Indicazioni da controllare prima della partenza.'] },
  ],
};

function createResponse(annotations = []) {
  return {
    outputs: [{
      type: 'model_output',
      content: [{ type: 'text', text: JSON.stringify(article), annotations }],
    }],
  };
}

test('extracts a valid article and deduplicated grounded citations', () => {
  const result = extractGroundedArticle(createResponse([
    { type: 'url_citation', title: 'Fonte locale', url: 'https://news.example.it/articolo' },
    { type: 'url_citation', title: 'Fonte locale', url: 'https://news.example.it/articolo' },
    { type: 'url_citation', title: 'Non valida', url: 'javascript:alert(1)' },
  ]));

  assert.equal(result.article.title, article.title);
  assert.deepEqual(result.sources, [{
    title: 'Fonte locale',
    url: 'https://news.example.it/articolo',
  }]);
});

test('does not accept an article without grounded citations', () => {
  assert.throws(() => extractGroundedArticle(createResponse()), /no grounded source citations/);
});

test('rejects a response that does not contain enough article sections', () => {
  const shortArticle = { ...article, sections: article.sections.slice(0, 2) };
  const response = createResponse([{ type: 'url_citation', url: 'https://news.example.it/articolo' }]);
  response.outputs[0].content[0].text = JSON.stringify(shortArticle);

  assert.throws(() => extractGroundedArticle(response), /article structure requirements/);
});

test('renders source attribution in the review draft', () => {
  const result = extractGroundedArticle(createResponse([
    { type: 'url_citation', title: 'Fonte [locale]', url: 'https://news.example.it/articolo' },
  ]));
  const markdown = renderDraft({ ...result, created: '2026-12-07' });

  assert.match(markdown, /## Fonti consultate/);
  assert.ok(markdown.includes('- [Fonte \\[locale\\]](https://news.example.it/articolo)'));
  assert.match(markdown, /status: bozza-da-verificare/);
});