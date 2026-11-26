// Adapted from nCore-scraper by Norbert Fodor. See LICENSE-ncore-scraper.
import { loadBuffer } from 'cheerio';

const origin = 'https://ncore.pro';
const languages = new Map([['hd_hun', 'hu'], ['hd', 'en']]);
const qualityPattern = /(?:^|[^a-z0-9])(2160p|1080[pi]|720p|UHD|4K|BD25|BD50)(?=$|[^a-z0-9])/i;

function address(value) {
  if (!value) return null;
  try {
    return new URL(value, origin);
  } catch {
    return null;
  }
}

function posterFrom(row) {
  const image = row.find('.infobar img[onmouseover]').first();
  const attribute = image.attr('onmouseover') ?? '';
  const source = attribute.match(/['"](https?:\/\/[^'"]+|\/[^'"]+)['"]/i)?.[1];
  if (!source) return null;
  const url = address(source);
  return url?.protocol === 'https:' && !url.username && !url.password ? url.href : null;
}

function releaseInfo(name) {
  const formatMatch = name.match(qualityPattern);
  const beforeQuality = name.slice(0, formatMatch?.index ?? name.length);
  const yearMatch = [...beforeQuality.matchAll(/(?:^|[. _(-])((?:19|20)\d{2})(?=$|[. _)-])/g)].at(-1);
  const cutAt = yearMatch?.index ?? beforeQuality.length;
  const title = name.slice(0, cutAt).replace(/[._]+/g, ' ').trim() || name;
  const format = formatMatch?.[1].toLowerCase();
  const resolution = { uhd: '2160p', '4k': '2160p', bd25: '1080p', bd50: '1080p' }[format] ?? format ?? 'HD';
  return { title, year: yearMatch?.[1] ?? '', resolution };
}

export function parseListing(buffer, page) {
  const $ = loadBuffer(buffer, { encoding: { defaultEncoding: 'UTF-8' } });
  if ($('form[action*="login.php"], input[name="nev"][type="text"]').length &&
      !$('.box_torrent').length) {
    throw new Error('Az nCore-munkamenet lejárt. Frissítsd a sütit a .env fájlban, majd indítsd újra az alkalmazást.');
  }

  const rows = $('.box_torrent');
  if (!rows.length && !$('#pager_top, .box_torrent_all, form[action*="torrents.php"]').length &&
      !/nincs\s+(?:találat|megjeleníthető torrent)|no\s+(?:results|torrents)/i.test($('body').text())) {
    throw new Error('Az nCore válaszában nem található a torrentlista.');
  }

  const releases = [];
  rows.each((_, element) => {
    const row = $(element);
    const link = row.find('[class^="torrent_txt"] > a[href*="id="], .tabla_szoveg a[href*="id="]').first();
    const id = address(link.attr('href'))?.searchParams.get('id');
    const name = (link.attr('title') || link.text()).trim();
    const category = row.find('.box_alap_img');
    const type = address(category.find('a').attr('href'))?.searchParams.get('tipus');
    const alt = (category.find('img').attr('alt') ?? '').toLowerCase();
    const language = languages.get(type) ?? (/\bhd\s*\/\s*(?:hun|hu)\b/.test(alt) ? 'hu' :
      /\bhd\s*\/\s*(?:eng|en)\b/.test(alt) ? 'en' : null);
    if (!id || !/^\d+$/.test(id) || !name || !language) return;

    const imdbId = row.find('a[href*="imdb.com/title/tt"], a.infolink').toArray()
      .map(anchor => $(anchor).attr('href')?.match(/(?:^|\W)(tt\d{7,})(?!\d)/i)?.[1]?.toLowerCase())
      .find(Boolean) ?? null;
    const { title, year, resolution } = releaseInfo(name);
    const seedText = row.find('.box_s2').text().replace(/\s/g, '');
    const seeders = /^\d+$/.test(seedText) ? Number(seedText) : null;
    releases.push({
      imdbId, title, year, poster: posterFrom(row),
      version: {
        id, name, language, resolution, seeders,
        size: row.find('.box_meret2').text().trim(),
        url: `${origin}/torrents.php?action=details&id=${id}`,
      },
    });
  });

  if (rows.length && !releases.length) {
    throw new Error('Az nCore-lista sorait nem sikerült HD filmként beolvasni.');
  }

  const next = $('#pager_top a[href], #pager_bottom a[href], a[href*="oldal="]').toArray()
    .some(anchor => Number(address($(anchor).attr('href'))?.searchParams.get('oldal')) > page);
  return { releases, next };
}

export function filmKey({ imdbId, title, year, version }) {
  if (imdbId) return imdbId;
  if (!year) return `torrent:${version.id}`;
  const normalized = title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return `${normalized}:${year}`;
}

export function groupFilms(releases) {
  const films = new Map();
  for (const release of releases) {
    const { imdbId, title, year, poster, version } = release;
    const key = filmKey(release);
    if (!films.has(key)) {
      films.set(key, { key, imdbId, title, year, poster, versions: [] });
    }
    const film = films.get(key);
    film.poster ||= poster;
    if (!film.versions.some(entry => entry.id === version.id)) film.versions.push(version);
  }
  return [...films.values()];
}

async function requestNcore(cookie, url, accept, referer) {
  const headers = { Cookie: cookie, 'Accept-Language': 'hu', Accept: accept };
  if (referer) headers.Referer = referer;
  const response = await fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(12000) });
  if (response.status >= 300 && response.status < 400 && response.headers.get('location')?.includes('login')) {
    throw new Error('Az nCore-munkamenet lejárt. Frissítsd a sütit a .env fájlban, majd indítsd újra az alkalmazást.');
  }
  return response;
}

export function createSource(cookie) {
  async function download(params) {
    const response = await requestNcore(cookie, `${origin}/torrents.php?${params}`, 'text/html');
    if (!response.ok) throw new Error(`Az nCore nem adta vissza a katalógust (${response.status}).`);
    return parseListing(Buffer.from(await response.arrayBuffer()), Number(params.get('oldal')));
  }

  return async ({ query = '', page = 1 }) => {
    const byImdb = /^tt\d{7,}$/i.test(query);
    const params = new URLSearchParams({
      tipus: 'kivalasztottak_kozott',
      miben: byImdb ? 'imdb' : 'name',
      mire: byImdb ? query.toLowerCase() : query,
      oldal: String(page),
      miszerint: 'fid',
      hogyan: 'DESC',
    });
    for (const category of languages.keys()) params.append('kivalasztott_tipus[]', category);

    return download(params);
  };
}

export async function downloadTorrent(cookie, id) {
  const details = `${origin}/torrents.php?action=details&id=${id}`;
  const page = await requestNcore(cookie, details, 'text/html');
  if (!page.ok) throw new Error('Az nCore torrentadatlapja nem érhető el.');

  const $ = loadBuffer(Buffer.from(await page.arrayBuffer()), { encoding: { defaultEncoding: 'UTF-8' } });
  const link = $('a[href*="action=download"]').toArray()
    .map(anchor => address($(anchor).attr('href')))
    .find(url => url?.origin === origin && !url.username && !url.password &&
      url.pathname === '/torrents.php' && url.searchParams.get('action') === 'download' &&
      url.searchParams.get('id') === id);
  if (!link) throw new Error('Az nCore adatlapján nincs elérhető letöltés ehhez a kiadáshoz.');

  const file = await requestNcore(cookie, link, 'application/x-bittorrent, application/octet-stream', details);
  if (!file.ok || !file.body) throw new Error('Az nCore nem adta vissza a .torrent fájlt.');

  const chunks = [];
  let length = 0;
  for await (const chunk of file.body) {
    length += chunk.length;
    if (length > 32 * 1024 * 1024) throw new Error('Az nCore .torrent fájlja túllépi a letöltési mérethatárt.');
    chunks.push(chunk);
  }
  const data = Buffer.concat(chunks, length);
  if (data[0] !== 0x64 || data.at(-1) !== 0x65 || !data.includes('4:info')) {
    throw new Error('Az nCore válasza nem .torrent fájl.');
  }
  return data;
}
