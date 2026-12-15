import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApiErrorMessage, requestWithRetry } from './gemini-api.mjs';
import { extractGroundedArticle, renderDraft } from './blog-article.mjs';
import { buildPlacePrompt } from './place-prompt.mjs';
import {
  extractBlogArticles,
  extractBlogArticleContents,
  getAvailableAttractions,
  parseAttractions,
  resolveAttraction,
} from './place-attractions.mjs';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const apiKey = process.env.GEMINI_API_KEY;
const requestTimeoutMs = 300_000;

if (!apiKey) {
  throw new Error('Missing GEMINI_API_KEY secret.');
}

const placeInput = process.env.BLOG_PLACE?.trim()
  .replace(/[^\p{L}\p{N}\s,.'’-]/gu, ' ')
  .replace(/\s+/g, ' ')
  .slice(0, 160) || '';
const docsDirectory = join(repositoryRoot, 'docs');
const attractions = parseAttractions(readFileSync(join(repositoryRoot, 'input', 'attrazioni_salento.json'), 'utf8'));
const blogHtml = readFileSync(join(docsDirectory, 'blog.html'), 'utf8');
const detailPagesByRoute = Object.fromEntries(extractBlogArticles(blogHtml)
  .map(({ route }) => route)
  .filter(Boolean)
  .filter((route) => existsSync(join(docsDirectory, `${route}.html`)))
  .map((route) => [route, readFileSync(join(docsDirectory, `${route}.html`), 'utf8')]));
const draftDirectory = join(repositoryRoot, 'blog-drafts');
const existingDrafts = readdirSync(draftDirectory)
  .filter((filename) => filename.endsWith('.md'))
  .map((filename) => readFileSync(join(draftDirectory, filename), 'utf8'));
const existingContents = [
  ...extractBlogArticleContents(blogHtml, detailPagesByRoute),
  ...existingDrafts,
];
const availableAttractions = getAvailableAttractions(attractions, existingContents);
const requestedAttraction = placeInput ? resolveAttraction(placeInput, attractions) : null;

if (requestedAttraction && !availableAttractions.some(({ id }) => id === requestedAttraction.id)) {
  throw new Error(`Attraction "${requestedAttraction.nome}" is already covered by a blog article or draft.`);
}

if (!requestedAttraction && !availableAttractions.length) {
  throw new Error('All attractions in input/attrazioni_salento.json are already covered by blog articles or drafts.');
}

const responseSchema = {
  type: 'object',
  properties: {
    attraction_id: { type: 'integer' },
    title: { type: 'string' },
    excerpt: { type: 'string' },
    sections: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          heading: { type: 'string' },
          paragraphs: { type: 'array', items: { type: 'string' } },
        },
        required: ['heading', 'paragraphs'],
      },
    },
  },
  required: ['attraction_id', 'title', 'excerpt', 'sections'],
};

const response = await requestWithRetry(() => fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'x-goog-api-key': apiKey,
  },
  body: JSON.stringify({
    model,
    input: buildPlacePrompt({ requestedAttraction, availableAttractions }),
    store: false,
    tools: [{ type: 'google_search' }],
    generation_config: {
      max_output_tokens: 2500,
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: responseSchema,
    },
  }),
  signal: AbortSignal.timeout(requestTimeoutMs),
})).catch((error) => {
  if (error.name === 'TimeoutError') {
    throw new Error(`Gemini did not respond within ${requestTimeoutMs / 1000} seconds. Please retry later or check Gemini API availability and quota.`);
  }
  throw error;
});

if (!response.ok) {
  const providerMessage = await getApiErrorMessage(response);
  const guidance = response.status === 429
    ? 'Gemini is rate-limiting requests or the API quota is exhausted. Check the project quota and usage in Google AI Studio; wait for the quota window to reset or adjust the plan before rerunning.'
    : response.status >= 500
      ? 'Gemini may be temporarily unavailable; retry the workflow later.'
      : 'Check the API key, model access, and quota.';
  const details = providerMessage ? ` Gemini details: ${providerMessage}` : '';
  throw new Error(`Gemini API request failed with status ${response.status} after automatic retries. ${guidance}${details}`);
}

const { article, sources } = extractGroundedArticle(await response.json());
const selectedAttraction = availableAttractions.find(({ id }) => id === article.attractionId);

if (!selectedAttraction || (requestedAttraction && selectedAttraction.id !== requestedAttraction.id)) {
  throw new Error('Gemini selected an attraction that was not authorized by the available catalog. No draft was created.');
}

const title = article.title;

const slug = title
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '')
  .slice(0, 60)
  .replace(/-$/g, '') || 'luogo-salento';
const created = new Date().toISOString().slice(0, 10);
const outputPath = join(repositoryRoot, 'blog-drafts', `${created.slice(0, 7)}-${slug}.md`);
const markdown = renderDraft({ article, sources, created, type: 'place', attraction: selectedAttraction });

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `${markdown}\n`, 'utf8');

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `title=${title.replace(/[\r\n]/g, ' ')}\n`, 'utf8');
}

console.log(`Place draft generated: ${outputPath}`);