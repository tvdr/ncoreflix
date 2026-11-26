const DAY = 24 * 60 * 60 * 1000;
export const IMDB_ID = /^tt\d{7,12}$/;

function movieUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value, 'https://www.rottentomatoes.com');
    if (url.origin === 'https://www.rottentomatoes.com' &&
        !url.username && !url.password && /^\/m\/[\w-]+\/?$/.test(url.pathname)) {
      return url.origin + url.pathname;
    }
  } catch {
    // Ignore invalid links returned by the provider.
  }
  return null;
}

function youtubeId(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    let id;
    if (url.hostname === 'youtu.be') id = url.pathname.slice(1);
    if (['www.youtube.com', 'youtube.com', 'm.youtube.com'].includes(url.hostname)) {
      id = url.pathname === '/watch' ? url.searchParams.get('v') : url.pathname.match(/^\/embed\/([^/]+)$/)?.[1];
    }
    return typeof id === 'string' && /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function createRatings({ catalog, key }) {
  const inFlight = new Map();
  let retryAfter = 0;

  async function fetchRating(id) {
    const query = new URLSearchParams({ apikey: key });
    const response = await fetch(`https://api.mdblist.com/imdb/movie/${id}?${query}`, {
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    });
    if (response.status === 401 || response.status === 403 || response.status === 429) {
      retryAfter = Date.now() + 5 * 60 * 1000;
    }
    if (response.status === 404) return { score: null, url: null, trailerId: null };
    if (!response.ok) throw new Error('MDBList HTTP error');
    const result = await response.json();
    const imdbId = result.ids?.imdb ?? result.imdbid ?? result.imdb_id;
    if (imdbId !== id || !Array.isArray(result.ratings)) {
      throw new Error('Invalid MDBList response');
    }
    const rating = result.ratings.find(rating => rating.source === 'tomatoes');
    const score = rating?.value;
    return {
      score: Number.isInteger(score) && score >= 0 && score <= 100 ? score : null,
      url: movieUrl(rating?.url),
      trailerId: youtubeId(result.trailer),
    };
  }

  async function lookup(id) {
    const saved = catalog.getRating(id);
    const ttl = saved?.score == null ? 2 * DAY : 30 * DAY;
    if (!key || retryAfter > Date.now() || (saved && Date.now() - saved.checkedAt < ttl)) {
      return saved;
    }

    if (!inFlight.has(id)) {
      inFlight.set(id, fetchRating(id).then(rating => {
        catalog.putRating(id, rating, Date.now());
        return rating;
      }).catch(() => saved).finally(() => inFlight.delete(id)));
    }
    return inFlight.get(id);
  }

  return async ids => {
    const scores = {};
    const urls = {};
    const trailers = {};
    const queue = ids.values();
    await Promise.all(Array.from({ length: Math.min(ids.length, 6) }, async () => {
      for (const id of queue) {
        const rating = await lookup(id);
        scores[id] = rating?.score ?? null;
        if (rating?.url) urls[id] = rating.url;
        if (rating?.trailerId) trailers[id] = rating.trailerId;
      }
    }));
    return { scores, urls, trailers };
  };
}
