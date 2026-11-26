import { IMDB_ID } from './ratings.js';

const endpoint = 'https://api.mdblist.com/lists/official/anticipated/items';
const sixHours = 6 * 60 * 60 * 1000;

export function createUpcoming(key) {
  let saved;
  let pending;
  let retryAfter = 0;

  async function requestMovies() {
    const params = new URLSearchParams({
      apikey: key, mediatype: 'movie', limit: '50', append_to_response: 'poster',
    });
    const response = await fetch(`${endpoint}?${params}`, {
      redirect: 'error', signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) {
      if (response.status === 429) retryAfter = Date.now() + (Number(response.headers.get('Retry-After')) || 60) * 1000;
      throw new Error('Az MDBList bejelentett filmjeinek listája most nem érhető el.');
    }
    const { movies } = await response.json();
    if (!Array.isArray(movies)) throw new Error('Az MDBList válaszában nincs filmlista.');

    const list = new Map();
    for (const movie of movies) {
      const imdbId = movie.ids?.imdb ?? movie.imdb_id;
      const title = typeof movie.title === 'string' ? movie.title.trim() : '';
      if (!IMDB_ID.test(imdbId ?? '') || !title || movie.adult) continue;
      const releaseDate = /^\d{4}-\d{2}-\d{2}$/.test(movie.release_date ?? '') ? movie.release_date : null;
      const poster = /^https:\/\/image\.tmdb\.org\/t\/p\/w\d+\/[\w.-]+$/.test(movie.poster ?? '') ? movie.poster : null;
      list.set(imdbId, { imdbId, title, releaseDate, poster });
    }
    return [...list.values()];
  }

  return async () => {
    if (saved && (saved.expiry > Date.now() || retryAfter > Date.now())) return saved.movies;
    if (retryAfter > Date.now()) throw new Error('Az MDBList filmlistáját később lehet újra lekérni.');
    if (!pending) {
      pending = requestMovies().then(movies => {
        saved = { movies, expiry: Date.now() + sixHours };
        return movies;
      }).catch(error => {
        if (saved) {
          saved.expiry = Date.now() + 60000;
          return saved.movies;
        }
        throw error;
      }).finally(() => { pending = null; });
    }
    return pending;
  };
}
