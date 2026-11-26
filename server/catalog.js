import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { groupFilms } from './ncore.js';

export function openCatalog(path) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS releases (
      year INTEGER NOT NULL,
      id INTEGER NOT NULL,
      data TEXT NOT NULL,
      PRIMARY KEY (year, id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS year_sync (
      year INTEGER PRIMARY KEY,
      latest_id INTEGER NOT NULL,
      synced_at TEXT NOT NULL
    ) STRICT;
    BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS mdblist_ratings (
      imdb_id TEXT PRIMARY KEY,
      score INTEGER CHECK (score BETWEEN 0 AND 100),
      checked_at INTEGER NOT NULL,
      url TEXT,
      trailer_id TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS movie_metadata (
      imdb_id TEXT PRIMARY KEY,
      data TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS favorites (
      imdb_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      poster TEXT,
      release_date TEXT,
      available_year INTEGER,
      seen INTEGER NOT NULL DEFAULT 0
    ) STRICT;
  `);
  try {
    const columns = new Set(db.prepare('PRAGMA table_info(mdblist_ratings)').all().map(column => column.name));
    if (!columns.has('url')) {
      db.exec('ALTER TABLE mdblist_ratings ADD COLUMN url TEXT; UPDATE mdblist_ratings SET checked_at = 0 WHERE score IS NOT NULL;');
    }
    if (!columns.has('trailer_id')) {
      db.exec('ALTER TABLE mdblist_ratings ADD COLUMN trailer_id TEXT; UPDATE mdblist_ratings SET checked_at = 0;');
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  const upsert = db.prepare(`
    INSERT INTO releases (year, id, data) VALUES (?, ?, ?)
    ON CONFLICT (year, id) DO UPDATE SET data = excluded.data WHERE data <> excluded.data
  `);
  const listing = db.prepare('SELECT data FROM releases WHERE year = ? ORDER BY id DESC');
  const release = db.prepare('SELECT 1 FROM releases WHERE id = ? LIMIT 1');
  const checkpoint = db.prepare('SELECT latest_id AS latestId, synced_at AS syncedAt FROM year_sync WHERE year = ?');
  const finished = db.prepare(`
    INSERT INTO year_sync (year, latest_id, synced_at) VALUES (?, ?, ?)
    ON CONFLICT (year) DO UPDATE SET latest_id = max(latest_id, excluded.latest_id), synced_at = excluded.synced_at
  `);
  const metadata = db.prepare('SELECT data FROM movie_metadata WHERE imdb_id = ?');
  const rating = db.prepare('SELECT score, url, trailer_id AS trailerId, checked_at AS checkedAt FROM mdblist_ratings WHERE imdb_id = ?');
  const saveRating = db.prepare('INSERT OR REPLACE INTO mdblist_ratings (imdb_id, score, checked_at, url, trailer_id) VALUES (?, ?, ?, ?, ?)');
  const saveMetadata = db.prepare('INSERT OR REPLACE INTO movie_metadata VALUES (?, ?)');
  const listFavorites = db.prepare(`
    SELECT imdb_id AS imdbId, title, poster, release_date AS releaseDate,
      available_year AS availableYear, available_year IS NOT NULL AND seen = 0 AS unread
    FROM favorites ORDER BY unread DESC, rowid DESC
  `);
  const addFavorite = db.prepare(`
    INSERT INTO favorites (imdb_id, title, poster, release_date, available_year, seen)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (imdb_id) DO NOTHING
  `);
  const existingYear = db.prepare(`
    SELECT year FROM releases WHERE json_extract(data, '$.imdbId') = ?
    ORDER BY year DESC LIMIT 1
  `);
  const updateAvailability = db.prepare(`
    UPDATE favorites SET available_year = ?, seen = 0
    WHERE available_year IS NULL AND imdb_id IN (
      SELECT json_extract(data, '$.imdbId') FROM releases WHERE year = ?
    )
  `);
  const removeFavorite = db.prepare('DELETE FROM favorites WHERE imdb_id = ?');
  const markFavoriteSeen = db.prepare('UPDATE favorites SET seen = 1 WHERE imdb_id = ? AND available_year IS NOT NULL');

  function writePage(year, releases) {
    db.exec('BEGIN IMMEDIATE');
    try {
      let changes = 0;
      for (const release of releases) {
        changes += upsert.run(year, Number(release.version.id), JSON.stringify(release)).changes;
      }
      db.exec('COMMIT');
      return changes;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function films(year) {
    return groupFilms(listing.all(year).map(row => JSON.parse(row.data))).map(film => {
      const saved = film.imdbId && metadata.get(film.imdbId);
      const score = film.imdbId ? rating.get(film.imdbId) : null;
      return { ...film, ...(saved ? JSON.parse(saved.data) : {}),
        rottenTomatoes: score?.score ?? null, rottenTomatoesUrl: score?.url ?? null,
        trailerId: score?.trailerId ?? null };
    });
  }

  return {
    writePage, films,
    hasRelease: id => Boolean(release.get(id)),
    getRating: imdbId => rating.get(imdbId),
    putRating: (imdbId, { score, url, trailerId }, checkedAt) => saveRating.run(imdbId, score, checkedAt, url, trailerId),
    checkpoint: year => checkpoint.get(year),
    finish: (year, id) => {
      db.exec('BEGIN IMMEDIATE');
      try {
        finished.run(year, id, new Date().toISOString());
        updateAvailability.run(year, year);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    favorites: () => listFavorites.all(),
    addFavorite: ({ imdbId, title, poster, releaseDate }) => {
      const year = existingYear.get(imdbId)?.year ?? null;
      addFavorite.run(imdbId, title, poster, releaseDate, year, year === null ? 0 : 1);
    },
    removeFavorite: imdbId => removeFavorite.run(imdbId),
    seeFavorite: imdbId => markFavoriteSeen.run(imdbId),
    hasMetadata: imdbId => Boolean(metadata.get(imdbId)),
    putMetadata: ({ imdbId, title, originalTitle, year, poster, backdrop, overview, genres }) => {
      saveMetadata.run(imdbId, JSON.stringify({ title, originalTitle, year, poster, backdrop, overview, genres }));
    },
  };
}
