function escapeMarkdownLinkText(value) {
  return value.replace(/[\\[\]]/g, (character) => `\\${character}`);
}

function escapeMarkdownUrl(value) {
  return value.replace(/[()]/g, '\\$&');
}

export function extractGroundedArticle(payload) {
  const responseSteps = Array.isArray(payload.outputs) ? payload.outputs : payload.steps || [];
  const textBlocks = responseSteps
    .filter((step) => step.type === 'model_output')
    .flatMap((step) => step.content || [])
    .filter((block) => block.type === 'text' && typeof block.text === 'string');
  const text = textBlocks.map((block) => block.text).join('\n').trim();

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
    || (article.attraction_id !== undefined && (!Number.isInteger(article.attraction_id) || article.attraction_id < 1))
    || !Array.isArray(article.sections)
    || article.sections.length < 3
    || article.sections.some((section) => (
      typeof section.heading !== 'string'
      || !section.heading.trim()
      || !Array.isArray(section.paragraphs)
      || section.paragraphs.length < 1
      || section.paragraphs.some((paragraph) => typeof paragraph !== 'string' || !paragraph.trim())
    ))
  ) {
    throw new Error('Gemini response does not meet the article structure requirements.');
  }

  article = {
    title: article.title.trim().replace(/[\r\n]+/g, ' ').slice(0, 120),
    excerpt: article.excerpt.trim().replace(/[\r\n]+/g, ' ').slice(0, 300),
    ...(article.attraction_id !== undefined ? { attractionId: article.attraction_id } : {}),
    sections: article.sections.map((section) => ({
      heading: section.heading.trim().replace(/[\r\n]+/g, ' ').slice(0, 120),
      paragraphs: section.paragraphs.map((paragraph) => paragraph.trim().replace(/\s+/g, ' ')),
    })),
  };

  if (!article.title || !article.excerpt) {
    throw new Error('Gemini response is missing a title or excerpt.');
  }

  const sourceMap = new Map();
  for (const block of textBlocks) {
    for (const annotation of block.annotations || []) {
      if (annotation.type !== 'url_citation' || typeof annotation.url !== 'string') {
        continue;
      }

      let url;
      try {
        url = new URL(annotation.url);
      } catch {
        continue;
      }

      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
        continue;
      }

      const sourceUrl = url.href;
      if (!sourceMap.has(sourceUrl)) {
        sourceMap.set(sourceUrl, {
          title: typeof annotation.title === 'string' && annotation.title.trim()
            ? annotation.title.trim().slice(0, 200)
            : url.hostname,
          url: sourceUrl,
        });
      }
    }
  }

  const sources = [...sourceMap.values()];
  if (!sources.length) {
    throw new Error('Gemini response has no grounded source citations; no draft was created.');
  }

  return { article, sources };
}

export function renderDraft({ article, sources, created, type = 'news', attraction }) {
  const introduction = type === 'place'
    ? `> Guida a un luogo del Salento generata con Gemini il ${created} sulla base di fonti trovate con Google Search. Verificare contenuti, accessibilità e dettagli pratici prima della pubblicazione.`
    : `> Bozza riassuntiva generata con Gemini il ${created} sulla base di notizie trovate con Google Search. Verificare contenuti e fonti prima della pubblicazione.`;

  return [
    '---',
    `title: ${JSON.stringify(article.title)}`,
    `description: ${JSON.stringify(article.excerpt)}`,
    `created: ${created}`,
    ...(attraction ? [`attraction_id: ${attraction.id}`, `attraction: ${JSON.stringify(attraction.nome)}`] : []),
    'status: bozza-da-verificare',
    '---',
    '',
    introduction,
    '',
    `# ${article.title}`,
    '',
    article.excerpt,
    '',
    ...article.sections.flatMap((section) => [
      `## ${section.heading}`,
      '',
      ...section.paragraphs,
      '',
    ]),
    '## Fonti consultate',
    '',
    ...sources.map((source) => `- [${escapeMarkdownLinkText(source.title)}](${escapeMarkdownUrl(source.url)})`),
    '',
  ].join('\n');
}