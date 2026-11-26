import { createServer } from 'node:http';
import { ncoreCookie } from './config.js';
import { readFile } from 'node:fs/promises';
import { createSource, downloadTorrent } from './ncore.js';
import { openCatalog } from './catalog.js';
import { createSync } from './sync.js';
import { createMetadata } from './metadata.js';
import { createRatings, IMDB_ID } from './ratings.js';
import { createUpcoming } from './upcoming.js';
import { demo } from './demo.js';

export async function startServer({ config, databasePath, port = 0, accessToken }) {
  const cookie = ncoreCookie(config);
  const source = cookie ? createSource(cookie) : null;
  const defaultYear = 2026;
  const latestYear = Math.max(defaultYear, new Date().getFullYear());
  const catalog = source ? openCatalog(databasePath) : null;
  const token = config.TMDB_READ_TOKEN;
  const sync = source ? createSync({ catalog, source, enrich: token ? createMetadata(token) : null }) : null;
  const mdblistKey = config.MDBLIST_API_KEY;
  const ratings = catalog ? createRatings({ catalog, key: mdblistKey }) : null;
  const upcoming = catalog && mdblistKey ? createUpcoming(mdblistKey) : null;
  const mode = source ? 'live' : 'demo';
  const root = new URL('../public/', import.meta.url);
  const mime = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8',
    js: 'text/javascript; charset=utf-8', jpg: 'image/jpeg', png: 'image/png', woff2: 'font/woff2' };

  const json = (response, value, status = 200) => {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(value));
  };

  const server = createServer(async (request, response) => {
    const activePort = server.address().port;
    const hosts = [`127.0.0.1:${activePort}`, `localhost:${activePort}`];
    response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' https:; style-src 'self'; frame-src https://www.youtube-nocookie.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');

    if (!hosts.includes(request.headers.host) || request.headers['sec-fetch-site'] === 'cross-site' ||
        (accessToken && request.headers['x-ncoreflix-desktop'] !== accessToken)) {
      return json(response, { error: 'Az alkalmazás a helyi gépről érhető el.' }, 403);
    }
    let url;
    try {
      url = new URL(request.url, 'http://localhost');
    } catch {
      return json(response, { error: 'Érvénytelen kérés.' }, 400);
    }
    const isSync = url.pathname === '/api/sync';
    const isDownload = url.pathname === '/api/download';
    const isFavorites = url.pathname === '/api/favorites';
    const methods = isDownload ? ['GET'] :
      isFavorites ? ['GET', 'HEAD', 'PUT', 'DELETE', 'PATCH'] :
        isSync ? ['GET', 'HEAD', 'POST'] : ['GET', 'HEAD'];
    if (!methods.includes(request.method)) {
      response.setHeader('Allow', methods.join(', '));
      return json(response, { error: 'Ez a HTTP-metódus nincs engedélyezve.' }, 405);
    }

    if (url.pathname === '/api/upcoming') {
      if (!upcoming) return json(response, { movies: [], enabled: false });
      try {
        return json(response, { movies: await upcoming(), enabled: true });
      } catch {
        return json(response, { error: 'Az MDBList bejelentett filmjei most nem érhetők el. Próbáld újra.' }, 502);
      }
    }

    if (isFavorites) {
      if (request.method === 'GET' || request.method === 'HEAD') {
        return json(response, { favorites: catalog?.favorites() ?? [] });
      }
      const imdbId = url.searchParams.get('imdb') ?? '';
      if (!catalog || !IMDB_ID.test(imdbId)) {
        return json(response, { error: 'Ez a film nem jelölhető kedvencnek.' }, 400);
      }
      if (request.method === 'PUT') {
        let film;
        try {
          film = upcoming && (await upcoming()).find(movie => movie.imdbId === imdbId);
        } catch {
          return json(response, { error: 'Az MDBList most nem érhető el. Próbáld újra.' }, 502);
        }
        if (!film) return json(response, { error: 'A film nem található a bejelentett címek között.' }, 404);
        catalog.addFavorite(film);
      }
      if (request.method === 'DELETE') catalog.removeFavorite(imdbId);
      if (request.method === 'PATCH') catalog.seeFavorite(imdbId);
      return json(response, { favorites: catalog.favorites() });
    }

    if (isDownload) {
      const id = url.searchParams.get('id') ?? '';
      if (!/^[1-9]\d{0,11}$/.test(id) || !catalog?.hasRelease(Number(id))) {
        return json(response, { error: 'A kiadás nem található a helyi katalógusban.' }, 404);
      }
      try {
        const file = await downloadTorrent(cookie, id);
        response.writeHead(200, {
          'Content-Type': 'application/x-bittorrent',
          'Content-Disposition': `attachment; filename="ncore-${id}.torrent"`,
          'Content-Length': file.length,
          'Cache-Control': 'no-store',
        });
        return response.end(file);
      } catch (error) {
        const message = error.message.startsWith('Az nCore') ? error.message : 'Az nCore letöltése átmenetileg nem érhető el.';
        return json(response, { error: message }, 502);
      }
    }

    if (url.pathname === '/api/ratings') {
      const ids = [...new Set(url.searchParams.getAll('imdb'))];
      if (ids.length < 1 || ids.length > 30 || !ids.every(id => IMDB_ID.test(id))) {
        return json(response, { error: 'Érvénytelen IMDb-azonosítók.' }, 400);
      }
      return json(response, ratings ? await ratings(ids) : { scores: {}, urls: {}, trailers: {} });
    }

    if (url.pathname === '/api/films' || isSync) {
      const year = Number(url.searchParams.get('year') ?? defaultYear);
      if (!Number.isInteger(year) || year < 1888 || year > latestYear) {
        return json(response, { error: 'Érvénytelen év.' }, 400);
      }
      if (isSync) {
        const status = request.method === 'POST' ? sync?.start(year) : sync?.status(year);
        return json(response, { mode, year, sync: status ?? null }, request.method === 'POST' && status?.active ? 202 : 200);
      }
      const films = catalog ? catalog.films(year) : demo.filter(film => Number(film.year) === year || year === defaultYear);
      return json(response, { mode, year, latestYear, films, ratingsEnabled: Boolean(ratings && mdblistKey), sync: sync?.status(year) ?? null });
    }

    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (!/^(?:index\.html|styles\.css|app\.js|upcoming\.js|art\/[\w-]+\.(?:jpg|png)|fonts\/[\w-]+\.woff2)$/.test(file)) {
      return json(response, { error: 'Az oldal nem található.' }, 404);
    }
    try {
      const data = await readFile(new URL(file, root));
      response.writeHead(200, { 'Content-Type': mime[file.split('.').at(-1)], 'Content-Length': data.length });
      response.end(request.method === 'HEAD' ? undefined : data);
    } catch {
      json(response, { error: 'Az oldal nem található.' }, 404);
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
  sync?.start(defaultYear);
  return { url: `http://127.0.0.1:${server.address().port}`, mode };
}
