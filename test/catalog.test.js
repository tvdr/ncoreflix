import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import test from 'node:test';
import { openCatalog } from '../server/catalog.js';
import { createSync } from '../server/sync.js';

const release = (id, imdbId = 'tt1234567') => ({
  imdbId, title: 'Tesztfilm', year: '2026', poster: null,
  version: { id: String(id), name: 'Test.Movie.2026.1080p', language: 'hu', resolution: '1080p' },
});

async function finish(sync, year) {
  sync.start(year);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const status = sync.status(year);
    if (!status.active) return status;
    await pause(10);
  }
  throw new Error('A szinkron nem fejeződött be.');
}

test('az éves import, az inkrementális frissítés és a megszakadt frissítés helyreállítása', async () => {
  const path = mkdtempSync(join(tmpdir(), 'ncoreflix-'));
  try {
    const file = join(path, 'catalog.sqlite');
    const catalog = openCatalog(file);
    let pages = new Map([
      ['2026', [[release(10), release(9)], [release(8, 'tt7654321')]]],
      ['2025', [[release(6)]]],
    ]);
    const calls = [];
    let fail = false;
    const sync = createSync({
      catalog,
      source: async ({ query, page }) => {
        calls.push([query, page]);
        if (fail && page === 2) throw new Error('Network error');
        const year = pages.get(query);
        return { releases: year[page - 1], next: page < year.length };
      },
    });
    assert.equal((await finish(sync, 2026)).pages, 2);
    assert.equal(catalog.films(2026)[0].versions.length, 2);
    assert.equal((await finish(sync, 2025)).added, 1);
    assert.equal(catalog.films(2025)[0].versions.length, 1);
    assert.equal(openCatalog(file).films(2026).length, 2);

    pages = new Map([['2026', [
      [release(12), release(11)], [release(10), release(9)], [release(8, 'tt7654321')],
    ]]]);
    calls.length = 0;
    fail = true;
    assert.match((await finish(sync, 2026)).error, /megszakadt/);
    assert.equal(catalog.checkpoint(2026).latestId, 10);
    assert.equal(catalog.films(2026)[0].versions.length, 4);

    calls.length = 0;
    fail = false;
    assert.equal((await finish(sync, 2026)).added, 2);
    assert.deepEqual(calls, [['2026', 1], ['2026', 2]]);
    assert.equal(catalog.checkpoint(2026).latestId, 12);
    assert.equal(catalog.films(2026)[0].versions.length, 4);
    calls.length = 0;
    assert.equal((await finish(sync, 2026)).added, 0);
    assert.deepEqual(calls, [['2026', 1]]);
  } finally {
    rmSync(path, { recursive: true, force: true });
  }
});

test('a kedvencről a sikeres szinkron után egyszer értesít', () => {
  const catalog = openCatalog(':memory:');
  const imdbId = 'tt1234567';
  const movie = { imdbId, title: 'Tesztfilm', poster: null, releaseDate: '2026-12-01' };
  catalog.addFavorite(movie);
  assert.equal(catalog.favorites()[0].availableYear, null);

  catalog.writePage(2026, [release(42, imdbId)]);
  assert.equal(catalog.favorites()[0].unread, 0);
  catalog.finish(2026, 42);
  assert.equal(catalog.favorites()[0].availableYear, 2026);
  assert.equal(catalog.favorites()[0].unread, 1);

  catalog.seeFavorite(imdbId);
  catalog.finish(2026, 42);
  assert.equal(catalog.favorites()[0].unread, 0);
  catalog.removeFavorite(imdbId);
  assert.equal(catalog.favorites().length, 0);
  catalog.addFavorite(movie);
  assert.equal(catalog.favorites()[0].availableYear, 2026);
  assert.equal(catalog.favorites()[0].unread, 0);
});
