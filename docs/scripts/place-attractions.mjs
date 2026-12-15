export function parseAttractions(jsonText) {
  let catalog;
  try {
    catalog = JSON.parse(jsonText);
  } catch {
    throw new Error('input/attrazioni_salento.json is not valid JSON.');
  }

  if (!Array.isArray(catalog?.attrazioni) || !catalog.attrazioni.length) {
    throw new Error('input/attrazioni_salento.json must contain a non-empty "attrazioni" array.');
  }

  const ids = new Set();
  return catalog.attrazioni.map((attraction) => {
    if (
      !Number.isInteger(attraction.id)
      || attraction.id < 1
      || typeof attraction.nome !== 'string'
      || !attraction.nome.trim()
      || typeof attraction.localita !== 'string'
      || !attraction.localita.trim()
      || typeof attraction.categoria !== 'string'
      || !attraction.categoria.trim()
      || ids.has(attraction.id)
    ) {
      throw new Error('Every attraction must have a unique positive id, a name, a locality, and a category.');
    }
    ids.add(attraction.id);
    return {
      id: attraction.id,
      nome: attraction.nome.trim(),
      localita: attraction.localita.trim(),
      categoria: attraction.categoria.trim(),
    };
  });
}

export function normalizeAttractionText(value) {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('it')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function resolveAttraction(input, attractions) {
  const normalizedInput = normalizeAttractionText(input);
  const matches = attractions.filter((attraction) => normalizeAttractionText(attraction.nome) === normalizedInput);

  if (matches.length !== 1) {
    throw new Error(`Attraction "${input}" is not an exact name in input/attrazioni_salento.json. Choose a value from the catalog.`);
  }

  return matches[0];
}

export function extractBlogArticles(blogHtml) {
  return [...blogHtml.matchAll(/<article\b[^>]*class=["'][^"']*\barticle-card\b[^"']*["'][^>]*>([\s\S]*?)<\/article>/gi)]
    .map(([, html]) => ({
      route: html.match(/<a\b[^>]*href=["']\/([a-z0-9-]+)(?:[?#][^"']*)?["']/i)?.[1] || null,
      html,
    }));
}

export function extractBlogArticleContents(blogHtml, detailPagesByRoute = {}) {
  return extractBlogArticles(blogHtml).flatMap(({ route, html }) => [
    html,
    route ? detailPagesByRoute[route] : null,
  ].filter(Boolean));
}

export function getAvailableAttractions(attractions, existingContents) {
  const normalizedContents = existingContents.map((content) => normalizeAttractionText(content.replace(/<[^>]*>/g, ' ')));
  const coveredIds = new Set();

  for (const content of existingContents) {
    for (const [, id] of content.matchAll(/^\s*attraction_id:\s*(\d+)\s*$/gim)) {
      coveredIds.add(Number(id));
    }
  }

  return attractions.filter((attraction) => {
    if (coveredIds.has(attraction.id)) {
      return false;
    }

    const name = normalizeAttractionText(attraction.nome);
    return !normalizedContents.some((content) => ` ${content} `.includes(` ${name} `));
  });
}