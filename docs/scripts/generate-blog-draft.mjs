import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { requestWithRetry } from './gemini-api.mjs';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const apiKey = process.env.GEMINI_API_KEY;
const requestTimeoutMs = 300_000;

if (!apiKey) {
  throw new Error('Missing GEMINI_API_KEY secret.');
}

const topic = process.env.BLOG_TOPIC?.trim().slice(0, 300) || 'un consiglio pratico per organizzare una vacanza nel Salento';
const responseSchema = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    excerpt: { type: 'STRING' },
    sections: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          heading: { type: 'STRING' },
          paragraphs: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['heading', 'paragraphs'],
      },
    },
  },
  required: ['title', 'excerpt', 'sections'],
};

const prompt = `Scrivi in italiano una bozza originale per il blog di un sito di case vacanza a Torre Pali, nel Salento. Tema: ${topic}.
Prepara un titolo informativo, un estratto di massimo 35 parole e almeno quattro sezioni, ognuna con almeno due paragrafi.
Usa un tono accogliente e concreto, senza promozioni inventate. Non inventare date, orari, prezzi, indirizzi, servizi o dettagli locali non verificabili; evita informazioni temporanee e presenta i suggerimenti come indicazioni da controllare prima della pubblicazione. Non affermare di aver visitato luoghi. Non includere HTML, link, Markdown, introduzioni fuori tema o dati personali.`;

const response = await requestWithRetry(() => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'x-goog-api-key': apiKey,
  },
  body: JSON.stringify({
    systemInstruction: {
      parts: [{ text: 'Genera contenuti editoriali in italiano accurati e prudenti. Il testo è una bozza che sarà revisionata da una persona.' }],
    },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema,
      temperature: 0.6,
      maxOutputTokens: 2500,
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
  const guidance = response.status >= 500
    ? 'Gemini may be temporarily unavailable; retry the workflow later.'
    : 'Check the API key, model access, and quota.';
  throw new Error(`Gemini API request failed with status ${response.status} after automatic retries. ${guidance}`);
}

const payload = await response.json();
const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('').trim();
if (!text) {
  throw new Error('Gemini returned no article text.');
}

let article;
try {
  article = JSON.parse(text);
} catch {
  throw new Error('Gemini returned invalid structured content.');
}

if (
  typeof article.title !== 'string'
  || typeof article.excerpt !== 'string'
  || !Array.isArray(article.sections)
  || article.sections.length < 4
  || article.sections.some((section) => (
    typeof section.heading !== 'string'
    || !Array.isArray(section.paragraphs)
    || section.paragraphs.length < 2
    || section.paragraphs.some((paragraph) => typeof paragraph !== 'string' || !paragraph.trim())
  ))
) {
  throw new Error('Gemini response does not meet the article structure requirements.');
}

const title = article.title.trim().replace(/[\r\n]+/g, ' ').slice(0, 120);
const excerpt = article.excerpt.trim().replace(/[\r\n]+/g, ' ').slice(0, 300);
if (!title || !excerpt) {
  throw new Error('Gemini response is missing a title or excerpt.');
}

const slug = title
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '')
  .slice(0, 60)
  .replace(/-$/g, '') || 'articolo-salento';
const created = new Date().toISOString().slice(0, 10);
const outputPath = join(repositoryRoot, 'blog-drafts', `${created.slice(0, 7)}-${slug}.md`);
const markdown = [
  '---',
  `title: ${JSON.stringify(title)}`,
  `description: ${JSON.stringify(excerpt)}`,
  `created: ${created}`,
  'status: bozza-da-verificare',
  '---',
  '',
  `> Bozza generata con Gemini il ${created}. Verificare fatti, fonti, link e informazioni locali prima della pubblicazione.`,
  '',
  `# ${title}`,
  '',
  excerpt,
  '',
  ...article.sections.flatMap((section) => [
    `## ${section.heading.trim()}`,
    '',
    ...section.paragraphs.map((paragraph) => paragraph.trim()),
    '',
  ]),
].join('\n');

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `${markdown}\n`, 'utf8');

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `title=${title.replace(/[\r\n]/g, ' ')}\n`, 'utf8');
}

console.log(`Draft generated: ${outputPath}`);