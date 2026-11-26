const genres = new Map([
  [28, 'Akció'], [12, 'Kaland'], [16, 'Animáció'], [35, 'Vígjáték'], [80, 'Bűnügyi'],
  [99, 'Dokumentumfilm'], [18, 'Dráma'], [10751, 'Családi'], [14, 'Fantasy'],
  [36, 'Történelmi'], [27, 'Horror'], [10402, 'Zene'], [9648, 'Misztikus'],
  [10749, 'Romantikus'], [878, 'Sci-fi'], [53, 'Thriller'], [10752, 'Háborús'], [37, 'Western'],
]);

const picture = (size, path) =>
  typeof path === 'string' && /^\/[\w.-]+$/.test(path) ? `https://image.tmdb.org/t/p/${size}${path}` : null;

export function createMetadata(token) {
  const cache = new Map();
  const inFlight = new Map();
  let retryAfter = 0;

  async function find(imdbId) {
    if (retryAfter > Date.now()) return null;
    const response = await fetch(`https://api.themoviedb.org/3/find/${imdbId}?external_source=imdb_id&language=hu-HU`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
      redirect: 'error',
    });
    if (!response.ok) {
      if ([401, 403, 429].includes(response.status)) retryAfter = Date.now() + 60000;
      throw new Error('A TMDB filmadatai átmenetileg nem érhetők el.');
    }
    const { movie_results } = await response.json();
    const movie = movie_results?.[0];
    if (!movie) return null;
    return {
      title: movie.title,
      originalTitle: movie.original_title,
      year: movie.release_date?.slice(0, 4),
      poster: picture('w500', movie.poster_path),
      backdrop: picture('w1280', movie.backdrop_path),
      overview: movie.overview,
      genres: (movie.genre_ids ?? []).map(id => genres.get(id)).filter(Boolean),
    };
  }

  function lookup(imdbId) {
    const entry = cache.get(imdbId);
    if (entry?.expires > Date.now()) return entry.value;
    if (!inFlight.has(imdbId)) {
      inFlight.set(imdbId, find(imdbId).then(value => {
        cache.set(imdbId, { value, expires: Date.now() + (value ? 86400000 : 60000) });
        if (cache.size > 2000) cache.delete(cache.keys().next().value);
        return value;
      }).catch(() => null).finally(() => inFlight.delete(imdbId)));
    }
    return inFlight.get(imdbId);
  }

  return async films => {
    if (!token) return films;
    const queue = films.filter(film => film.imdbId).entries();
    const patches = new Map();
    const worker = async () => {
      for (const [, film] of queue) {
        const data = await lookup(film.imdbId);
        if (data) patches.set(film.key, data);
      }
    };
    await Promise.all(Array.from({ length: Math.min(films.length, 10) }, worker));
    return films.map(film => {
      const patch = patches.get(film.key);
      if (!patch) return film;
      return {
        ...film, ...patch,
        title: patch.title || film.title,
        year: patch.year || film.year,
        poster: patch.poster || film.poster,
      };
    });
  };
}
