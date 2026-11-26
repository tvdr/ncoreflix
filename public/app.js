import { setupUpcoming } from './upcoming.js';

const $ = (selector, root = document) => root.querySelector(selector);
const grid = $('#film-grid');
const cardTemplate = $('#film-template');
const search = $('#search');
const quality = $('#quality');
const sort = $('#sort');
const more = $('#more');
const retry = $('#retry');
const dialog = $('#film-dialog');
const trailer = $('#detail-trailer');
const trailerButton = $('#detail-trailer-button');
const trailerPlayer = $('#trailer-player');
const yearSelect = $('#year');
const refresh = $('#refresh');
const PAGE_SIZE = 30;

const state = {
  films: new Map(), mode: null, year: 2026, latestYear: 2026, limit: PAGE_SIZE, language: '',
  loading: false, ratingsEnabled: false, error: '', request: null, featured: null, sync: null,
};

const sizes = new Map([['2160p', '4K'], ['1080p', '1080p'], ['1080i', '1080i'], ['720p', '720p'], ['HD', 'HD']]);
const rank = new Map([...sizes.keys()].map((key, index) => [key, index]));
const languageNames = { hu: 'Magyar', en: 'Angol' };
const collator = new Intl.Collator('hu');
const fold = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const dotJoin = items => items.filter(Boolean).join(' · ');

function create(tag, className, value = '') {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = value;
  return element;
}

function setText(selector, value) {
  const element = $(selector);
  element.textContent = value;
  element.hidden = !value;
}

function poster(container, source, eager = false) {
  if (!source) return;
  const img = document.createElement('img');
  img.alt = '';
  img.loading = eager ? 'eager' : 'lazy';
  img.decoding = 'async';
  img.addEventListener('error', () => img.remove(), { once: true });
  img.src = source;
  container.append(img);
}

function visibleVersions(film) {
  return film.versions.filter(version =>
    (!state.language || version.language === state.language) &&
    (!quality.value || version.resolution === quality.value));
}

const scores = new Map();
const ratingUrls = new Map();
const trailers = new Map();
const requestedRatings = new Set();
const pendingRatings = new Set();
let ratingRequestActive = false;

function showRating(badge, score, url) {
  const detail = badge.id === 'detail-rating';
  badge.hidden = !Number.isInteger(score);
  if (detail) {
    if (!badge.hidden && url) badge.href = url;
    else badge.removeAttribute('href');
  }
  if (badge.hidden) {
    delete badge.dataset.tone;
    return;
  }
  const tone = score >= 75 ? 'high' : score >= 60 ? 'medium' : 'low';
  const description = { high: 'jó', medium: 'közepes', low: 'gyenge' }[tone];
  badge.dataset.tone = tone;
  badge.textContent = detail ? `Rotten Tomatoes · ${score}%${url ? ' ↗' : ''}` : `RT ${score}%`;
  badge.title = `Rotten Tomatoes · ${score}% Tomatometer · ${description} értékelés`;
  if (!detail) badge.setAttribute('aria-label', badge.title);
}

function fillRating(badge, film) {
  badge.dataset.rating = film.imdbId ?? '';
  const score = scores.has(film.imdbId) ? scores.get(film.imdbId) : film.rottenTomatoes;
  showRating(badge, score, ratingUrls.get(film.imdbId) ?? film.rottenTomatoesUrl);
}

async function loadRatings() {
  if (ratingRequestActive || !pendingRatings.size) return;
  ratingRequestActive = true;
  const ids = [...pendingRatings].slice(0, 30);
  const query = new URLSearchParams();
  for (const id of ids) {
    pendingRatings.delete(id);
    query.append('imdb', id);
  }

  try {
    const response = await fetch(`/api/ratings?${query}`);
    if (!response.ok) return;
    const data = await response.json();
    for (const [id, score] of Object.entries(data.scores)) scores.set(id, score);
    for (const [id, url] of Object.entries(data.urls ?? {})) ratingUrls.set(id, url);
    for (const [id, trailerId] of Object.entries(data.trailers ?? {})) trailers.set(id, trailerId);
    for (const badge of document.querySelectorAll('[data-rating]')) {
      const id = badge.dataset.rating;
      if (scores.has(id)) showRating(badge, scores.get(id), ratingUrls.get(id));
    }
    const trailerId = trailers.get(trailerButton.dataset.imdb);
    if (dialog.open && trailerId) setTrailer(trailerId);
  } catch {
    // The cached scores remain available when the request fails.
  } finally {
    ratingRequestActive = false;
    loadRatings();
  }
}

function queueRating(id) {
  if (!state.ratingsEnabled || !id || requestedRatings.has(id)) return;
  requestedRatings.add(id);
  pendingRatings.add(id);
}

const ratingObserver = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    ratingObserver.unobserve(entry.target);
    queueRating($('.card-rating', entry.target).dataset.rating);
  }
  loadRatings();
});

function render() {
  const term = fold(search.value.trim());
  const films = [...state.films.values()].map(film => ({ film, versions: visibleVersions(film) }))
    .filter(({ film, versions }) => {
      if (!versions.length) return false;
      if (!term) return true;
      return [film.title, film.originalTitle, film.imdbId, ...film.versions.map(version => version.name)]
        .some(value => value && fold(value).includes(term));
    });
  if (sort.value === 'year') films.sort((a, b) => Number(b.film.year) - Number(a.film.year));
  if (sort.value === 'name') films.sort((a, b) => collator.compare(a.film.title, b.film.title));

  const previousKey = grid.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  let restoreFocus;
  const cards = document.createDocumentFragment();
  for (const { film, versions } of films.slice(0, state.limit)) {
    const card = cardTemplate.content.cloneNode(true);
    const button = $('.film-button', card);
    button.dataset.key = film.key;
    if (film.key === previousKey) restoreFocus = button;
    const best = versions.reduce((selected, version) => rank.get(version.resolution) < rank.get(selected)
      ? version.resolution : selected, versions[0].resolution);
    const art = $('.film-art', card);
    poster(art, film.poster, cards.childElementCount < 6);
    const badge = $('.card-rating', card);
    fillRating(badge, film);
    art.append($('.quality-tag', card), badge);
    $('.quality-tag', card).textContent = sizes.get(best) ?? best;
    $('.film-title', card).textContent = film.title;
    $('.film-year', card).textContent = film.year;
    $('.film-versions', card).textContent = `${versions.length} változat`;
    cards.append(card);
  }
  ratingObserver.disconnect();
  grid.replaceChildren(cards);
  if (state.ratingsEnabled) {
    for (const button of grid.querySelectorAll('.film-button')) ratingObserver.observe(button);
  }
  restoreFocus?.focus({ preventScroll: true });

  $('#result-count').textContent = state.loading ? '' : `${films.length} film`;
  grid.setAttribute('aria-busy', String(state.loading));
  const noResults = state.sync?.saving ? 'Az év filmjeinek betöltése folyamatban van…' : 'Nincs találat a megadott feltételekkel.';
  $('#catalog-status').textContent = state.error || (state.loading
    ? 'Helyi katalógus betöltése…'
    : !films.length ? noResults : '');
  more.hidden = films.length <= state.limit;
  retry.hidden = !state.error;
  renderSync();
}

function setSource(mode) {
  if (!mode) return;
  state.mode = mode;
  setText('#source', mode === 'demo' ? 'Demókatalógus' : 'nCore katalógus');
}

function setFeatured() {
  if (state.featured) return;
  const films = [...state.films.values()];
  const film = films.find(entry => entry.backdrop) ?? films.find(entry => entry.poster);
  if (!film) return;

  state.featured = film;
  $('#hero').hidden = false;
  $('#hero-title').textContent = film.title;
  setText('#hero-meta', dotJoin([film.year, ...(film.genres ?? [])]));
  setText('#hero-description', film.overview ? film.overview.slice(0, 275) : '');
  const image = $('#hero-art');
  image.classList.toggle('hero-poster', !film.backdrop);
  image.addEventListener('error', () => { image.hidden = true; }, { once: true });
  image.src = film.backdrop ?? film.poster;
  image.hidden = false;
}

let polling;

function renderSync() {
  const sync = state.sync;
  refresh.hidden = state.mode !== 'live';
  refresh.disabled = Boolean(sync?.active);
  const date = sync?.syncedAt && new Intl.DateTimeFormat('hu-HU', { dateStyle: 'short', timeStyle: 'short' })
    .format(new Date(sync.syncedAt));
  $('#sync-status').textContent = sync?.error || (sync?.saving
    ? (sync.pages ? `${sync.pages} oldal · ${sync.added} ${date ? 'új' : 'betöltött'} kiadás` : 'Szinkron előkészítése…')
    : date ? `Utolsó szinkron: ${date}` : '');
}

function selectYear(value) {
  if (!yearSelect.options.length || Number(yearSelect.options[0].value) !== state.latestYear) {
    const options = [];
    for (let year = state.latestYear; year >= 1888; year -= 1) {
      options.push(new Option(String(year), String(year)));
    }
    yearSelect.replaceChildren(...options);
  }
  yearSelect.value = String(value);
  $('#older-year').disabled = value <= 1888;
  $('#newer-year').disabled = value >= state.latestYear;
}

async function api(endpoint, signal, method = 'GET') {
  const response = await fetch(`/api/${endpoint}?year=${state.year}`, { signal, method });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

async function readYear(signal) {
  const { mode, films, sync, latestYear, ratingsEnabled } = await api('films', signal);
  if (signal.aborted) return;
  setSource(mode);
  state.ratingsEnabled = ratingsEnabled;
  $('#ratings-setup').hidden = mode !== 'live' || ratingsEnabled;
  state.latestYear = latestYear;
  selectYear(state.year);
  state.films = new Map(films.map(film => [film.key, film]));
  state.sync = sync;
  state.loading = false;
  setFeatured();
  render();
}

function monitor(signal) {
  if (signal.aborted || !state.sync?.active) return;
  polling = setTimeout(async () => {
    try {
      const { sync } = await api('sync', signal);
      if (signal.aborted) return;
      if (sync.revision !== state.sync.revision) await readYear(signal);
      else {
        state.sync = sync;
        render();
      }
      if (!sync.active) upcoming.refreshFavorites();
      monitor(signal);
    } catch (error) {
      if (!signal.aborted) showError(error);
    }
  }, 1600);
}

function showError(error) {
  state.loading = false;
  state.error = error instanceof TypeError ? 'A helyi szerver nem válaszol.' : error.message;
  render();
}

async function openYear(year) {
  clearTimeout(polling);
  state.request?.abort();
  state.request = new AbortController();
  const { signal } = state.request;
  state.year = year;
  state.limit = PAGE_SIZE;
  state.films.clear();
  state.sync = null;
  state.featured = null;
  $('#hero').hidden = true;
  state.loading = true;
  state.error = '';
  selectYear(year);
  render();

  try {
    await readYear(signal);
    if (signal.aborted) return;
    if (state.mode === 'live' && !state.sync.syncedAt && !state.sync.active && !state.sync.error) {
      const { sync } = await api('sync', signal, 'POST');
      if (signal.aborted) return;
      state.sync = sync;
      render();
    }
    monitor(signal);
  } catch (error) {
    if (!signal.aborted) showError(error);
  }
}

async function downloadVersion(version, button, status) {
  button.disabled = true;
  button.textContent = 'Letöltés…';
  status.textContent = '';
  status.hidden = true;
  const label = 'Letöltés ↓';
  try {
    const response = await fetch(`/api/download?id=${encodeURIComponent(version.id)}`);
    if (!response.ok) throw new Error((await response.json()).error);
    const objectUrl = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    const name = version.name.replace(/[<>:"/\\|?*]/g, '_').slice(0, 170).trim();
    link.href = objectUrl;
    link.download = `${name || 'ncore-' + version.id}.torrent`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
  } catch (error) {
    status.textContent = error instanceof TypeError ? 'A letöltés megszakadt. Próbáld újra.' : error.message;
    status.hidden = false;
  } finally {
    button.textContent = label;
    button.disabled = false;
  }
}

function renderVersions(versions) {
  const sorted = versions.toSorted((a, b) =>
    (rank.get(a.resolution) ?? 99) - (rank.get(b.resolution) ?? 99) || (b.seeders ?? 0) - (a.seeders ?? 0));
  $('#detail-count').textContent = `${versions.length} változat`;
  $('#version-list').replaceChildren(...sorted.map(version => {
    const row = create('article', 'version');
    const info = document.createElement('div');
    info.append(create('p', 'version-name', version.name), create('p', 'version-meta', dotJoin([
      version.resolution, languageNames[version.language], version.size,
      version.seeders == null ? '' : `${version.seeders} seedelő`,
    ])));
    row.append(info);
    if (version.url) {
      const button = create('button', 'secondary-button version-download', 'Letöltés ↓');
      button.type = 'button';
      const status = create('p', 'download-status');
      status.setAttribute('role', 'status');
      status.hidden = true;
      info.append(status);
      button.addEventListener('click', () => downloadVersion(version, button, status));
      row.append(button);
    }
    return row;
  }));
}

function setTrailer(id) {
  const valid = typeof id === 'string' && /^[\w-]{11}$/.test(id);
  trailerButton.hidden = !valid;
  trailerButton.dataset.video = valid ? id : '';
}

function closeTrailer() {
  trailer.hidden = true;
  trailerPlayer.replaceChildren();
  trailerButton.setAttribute('aria-expanded', 'false');
}

trailerButton.addEventListener('click', () => {
  if (!trailer.hidden) {
    closeTrailer();
    return;
  }
  const id = trailerButton.dataset.video;
  if (!id) return;
  const iframe = document.createElement('iframe');
  iframe.title = `${$('#detail-title').textContent} – előzetes`;
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  iframe.allowFullscreen = true;
  iframe.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`;
  $('#trailer-watch').href = `https://www.youtube.com/watch?v=${id}`;
  trailerPlayer.append(iframe);
  trailer.hidden = false;
  trailerButton.setAttribute('aria-expanded', 'true');
});
dialog.addEventListener('close', closeTrailer);

function openFilm(key) {
  const film = state.films.get(key) ?? (state.featured?.key === key ? state.featured : null);
  if (!film) return;

  const holder = $('#detail-poster');
  holder.replaceChildren($('.poster-fallback', cardTemplate.content).cloneNode(true));
  poster(holder, film.poster, true);
  $('#detail-title').textContent = film.title;
  setText('#detail-meta', dotJoin([film.year, ...(film.genres ?? [])]));
  setText('#detail-overview', film.overview ?? '');
  setText('#detail-status', state.mode === 'live' && !state.sync?.syncedAt ? 'Az év eddig szinkronizált kiadásai.' : '');
  const imdbLink = $('#detail-imdb');
  imdbLink.hidden = !film.imdbId;
  if (film.imdbId) imdbLink.href = `https://www.imdb.com/title/${film.imdbId}/`;
  fillRating($('#detail-rating'), film);
  closeTrailer();
  trailerButton.dataset.imdb = film.imdbId ?? '';
  setTrailer(trailers.get(film.imdbId) ?? film.trailerId);
  queueRating(film.imdbId);
  loadRatings();
  renderVersions(film.versions);
  dialog.showModal();
}

grid.addEventListener('click', event => {
  const button = event.target.closest('.film-button');
  if (button) openFilm(button.dataset.key);
});
$('#hero-details').addEventListener('click', () => openFilm(state.featured.key));
dialog.addEventListener('click', event => {
  if (event.target !== dialog) return;
  const bounds = dialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
});

function updateFilters() {
  state.limit = PAGE_SIZE;
  render();
}
search.addEventListener('input', updateFilters);
$('#filters').addEventListener('submit', event => {
  event.preventDefault();
  updateFilters();
});
$('.language-tabs').addEventListener('click', event => {
  const selected = event.target.closest('[data-language]');
  if (!selected) return;
  state.language = selected.dataset.language;
  for (const button of $('.language-tabs').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button === selected));
  }
  updateFilters();
});
quality.addEventListener('change', updateFilters);
sort.addEventListener('change', updateFilters);
more.addEventListener('click', () => {
  state.limit += PAGE_SIZE;
  render();
});
retry.addEventListener('click', () => openYear(state.year));
yearSelect.addEventListener('change', () => openYear(Number(yearSelect.value)));
$('#older-year').addEventListener('click', () => openYear(state.year - 1));
$('#newer-year').addEventListener('click', () => openYear(state.year + 1));
refresh.addEventListener('click', async () => {
  const { signal } = state.request;
  clearTimeout(polling);
  refresh.disabled = true;
  state.error = '';
  try {
    const { sync } = await api('sync', signal, 'POST');
    if (signal.aborted) return;
    state.sync = sync;
    render();
    monitor(signal);
  } catch (error) {
    if (!signal.aborted) showError(error);
  }
});

if (window.ncoreflixDesktop) {
  const button = $('#desktop-settings');
  button.hidden = false;
  button.addEventListener('click', () => window.ncoreflixDesktop.openSettings());
}

const upcoming = setupUpcoming({
  openRelease: async (year, imdbId) => {
    location.hash = '#katalogus';
    search.value = imdbId;
    await openYear(year);
    if (state.year === year) openFilm(imdbId);
  },
});

openYear(state.year);
