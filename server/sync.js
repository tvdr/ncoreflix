import { setTimeout as pause } from 'node:timers/promises';
import { groupFilms } from './ncore.js';

export function createSync({ catalog, source, enrich }) {
  const states = new Map();
  let queue = Promise.resolve();

  function status(year) {
    const saved = catalog.checkpoint(year);
    return { syncedAt: saved?.syncedAt ?? null, revision: 0, ...states.get(year) };
  }

  async function run(year, progress) {
    const started = performance.now();
    const before = catalog.checkpoint(year);
    let latest = before?.latestId ?? 0;
    let previousSignature = '';
    const seen = new Set();
    const candidates = new Map();

    try {
      for (let page = 1; ; page += 1) {
        const { releases, next } = await source({ query: String(year), page });
        const ids = releases.map(release => Number(release.version.id));
        const signature = ids.join(',');
        if ((page > 1 && signature === previousSignature) || (next && !ids.length)) {
          throw new Error('Az nCore ugyanazt vagy egy üres oldalt adta vissza lapozás közben.');
        }
        previousSignature = signature;
        ids.forEach(id => {
          if (!before || id > before.latestId) seen.add(id);
          latest = Math.max(latest, id);
        });
        if (catalog.writePage(year, releases)) progress.revision += 1;
        progress.pages = page;
        progress.added = seen.size;
        if (enrich) {
          for (const film of groupFilms(releases)) {
            if (film.imdbId && !catalog.hasMetadata(film.imdbId)) candidates.set(film.imdbId, film);
          }
        }
        if (!next || (before && ids.every(id => id <= before.latestId))) break;
        await pause(100);
      }
      catalog.finish(year, latest);
      progress.saving = false;
      progress.elapsedMs = Math.round(performance.now() - started);
      console.log(`nCore ${year} · ${progress.pages} oldal · ${progress.added} ${before ? 'új' : 'betöltött'} kiadás · ${progress.elapsedMs} ms`);

      if (enrich && candidates.size) {
        const films = [...candidates.values()];
        for (let start = 0; start < films.length; start += 10) {
          const batch = films.slice(start, start + 10);
          const enriched = await enrich(batch);
          enriched.forEach((film, index) => {
            if (film !== batch[index]) {
              catalog.putMetadata(film);
              progress.revision += 1;
            }
          });
        }
      }
    } catch (error) {
      progress.error = error.message.startsWith('Az nCore') ? error.message :
        'Az nCore-szinkron megszakadt. A helyi katalógus továbbra is elérhető.';
      console.warn(`nCore ${year} · ${progress.error}`);
    } finally {
      progress.saving = false;
      progress.active = false;
    }
  }

  function start(year) {
    const previous = states.get(year);
    if (previous?.active) return status(year);
    const progress = {
      active: true, saving: true, revision: previous?.revision ?? 0, pages: 0, added: 0, error: '',
    };
    states.set(year, progress);
    queue = queue.then(() => run(year, progress));
    return status(year);
  }

  return { start, status };
}
