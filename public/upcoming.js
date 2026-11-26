const byId = id => document.getElementById(id);
const dates = new Intl.DateTimeFormat('hu-HU', { dateStyle: 'long', timeZone: 'UTC' });
const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function setupUpcoming({ openRelease }) {
  const view = byId('hamarosan');
  const grid = byId('upcoming-grid');
  const status = byId('upcoming-status');
  const retry = byId('upcoming-retry');
  const search = byId('upcoming-search');
  let movies;
  let favorites = new Map();
  let loadError = '';
  let actionError = '';
  let loading = false;
  let onlyFavorites = false;
  let favoritesRevision = 0;
  const pending = new Set();

  async function request(path, options) {
    const response = await fetch('/api/' + path, options);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    return data;
  }

  function showNotifications() {
    const ready = [...favorites.values()].filter(film => film.unread);
    const count = byId('favorite-count');
    count.textContent = String(ready.length);
    count.hidden = !ready.length;
    count.setAttribute('aria-label', `${ready.length} új értesítés`);
    byId('favorite-alert').hidden = !ready.length;
    byId('favorite-message').textContent = ready.length === 1 ? `Elérhető egy kedvenced · ${ready[0].title}` :
      ready.length ? `${ready.length} kedvenced elérhető az nCore-on.` : '';
  }

  function render() {
    showNotifications();
    if (view.hidden) return;
    const term = fold(search.value.trim());
    const items = (onlyFavorites ? [...favorites.values()] : movies ?? []).filter(movie =>
      !term || fold(movie.title).includes(term) || movie.imdbId.includes(term));
    const parts = document.createDocumentFragment();
    const focused = grid.contains(document.activeElement) ? document.activeElement : null;
    const focusedFilm = focused?.closest('[data-imdb]')?.dataset.imdb;
    let nextFocus;
    for (const movie of items) {
      const card = byId('upcoming-template').content.cloneNode(true);
      card.firstElementChild.dataset.imdb = movie.imdbId;
      const favorite = favorites.get(movie.imdbId);
      const button = card.querySelector('.favorite-toggle');
      const open = card.querySelector('.open-available');
      const title = card.querySelector('.upcoming-film-title');
      if (movie.imdbId === focusedFilm) {
        nextFocus = focused.classList.contains('favorite-toggle') ? button :
          focused.classList.contains('open-available') ? open : title;
      }
      button.textContent = favorite ? '★' : '☆';
      button.disabled = pending.has(movie.imdbId);
      button.setAttribute('aria-pressed', String(Boolean(favorite)));
      button.setAttribute('aria-label', favorite ? `${movie.title} eltávolítása a kedvencekből` : `${movie.title} a kedvencekhez`);
      button.title = favorite ? 'Eltávolítás a kedvencekből' : 'Kedvencekhez adás';
      button.addEventListener('click', () => toggleFavorite(movie.imdbId, button));
      if (movie.poster) {
        const img = document.createElement('img');
        img.alt = '';
        img.loading = 'lazy';
        img.src = movie.poster;
        img.addEventListener('error', () => img.remove(), { once: true });
        button.before(img);
      }
      title.textContent = movie.title;
      title.href = `https://www.imdb.com/title/${movie.imdbId}/`;
      const releaseDate = movie.releaseDate ? new Date(movie.releaseDate + 'T00:00:00Z') : null;
      card.querySelector('.upcoming-date').textContent = releaseDate && Number.isFinite(releaseDate.getTime())
        ? dates.format(releaseDate) : 'A premier dátuma még nem ismert';
      if (favorite?.availableYear) {
        const available = card.querySelector('.upcoming-available');
        available.hidden = false;
        available.textContent = favorite.unread ? 'Új · Elérhető az nCore-on' : 'Elérhető az nCore-on';
        open.hidden = false;
        open.addEventListener('click', async () => {
          await changeFavorite(favorite.imdbId, 'PATCH');
          openRelease(favorite.availableYear, favorite.imdbId);
        });
      }
      parts.append(card);
    }
    grid.replaceChildren(parts);
    if (focused) (nextFocus || byId('upcoming-saved')).focus({ preventScroll: true });

    retry.hidden = onlyFavorites || !loadError || Boolean(movies);
    status.textContent = actionError || (!onlyFavorites && loadError) || (items.length ? '' :
      term ? 'Nincs találat.' : onlyFavorites ? 'Még nincs kedvenced.' :
        loading ? 'Bejelentett filmek betöltése…' : movies ? 'Nincs megjeleníthető bejelentett film.' : '');
  }

  async function loadMovies() {
    if (loading || movies) return;
    loading = true;
    loadError = '';
    render();
    try {
      const data = await request('upcoming');
      if (!data.enabled) {
        loadError = 'A bejelentett filmekhez nCore-munkamenet és MDBList API-kulcs szükséges.';
      }
      movies = data.movies;
    } catch (error) {
      loadError = error.message;
    } finally {
      loading = false;
      render();
    }
  }

  async function refreshFavorites() {
    if (pending.size) return;
    const revision = ++favoritesRevision;
    try {
      const data = await request('favorites');
      if (revision !== favoritesRevision) return;
      const updated = new Map(data.favorites.map(movie => [movie.imdbId, movie]));
      if (JSON.stringify([...favorites.values()]) !== JSON.stringify(data.favorites)) {
        favorites = updated;
        render();
      }
    } catch {
      // Keep the last local state if the server is briefly unreachable.
    }
  }

  async function changeFavorite(id, method) {
    if (pending.has(id)) return;
    pending.add(id);
    const revision = ++favoritesRevision;
    actionError = '';
    try {
      const { favorites: saved } = await request('favorites?' + new URLSearchParams({ imdb: id }), { method });
      if (revision === favoritesRevision) favorites = new Map(saved.map(movie => [movie.imdbId, movie]));
    } catch (error) {
      actionError = error.message;
    } finally {
      pending.delete(id);
      render();
      if (!pending.size) refreshFavorites();
    }
  }

  async function toggleFavorite(id, button) {
    button.disabled = true;
    await changeFavorite(id, favorites.has(id) ? 'DELETE' : 'PUT');
  }

  function selectList(saved) {
    onlyFavorites = saved;
    actionError = '';
    byId('upcoming-all').setAttribute('aria-pressed', String(!saved));
    byId('upcoming-saved').setAttribute('aria-pressed', String(saved));
    if (!saved) loadMovies();
    render();
  }

  function selectTab() {
    const show = location.hash === '#hamarosan';
    byId('catalog-view').hidden = show;
    view.hidden = !show;
    byId('upcoming-nav').setAttribute('aria-current', show ? 'page' : 'false');
    byId('catalog-nav').setAttribute('aria-current', show ? 'false' : 'page');
    if (show) {
      refreshFavorites();
      if (!onlyFavorites) loadMovies();
      render();
    }
  }

  byId('upcoming-all').addEventListener('click', () => selectList(false));
  byId('upcoming-saved').addEventListener('click', () => selectList(true));
  byId('favorite-alert-link').addEventListener('click', () => selectList(true));
  retry.addEventListener('click', loadMovies);
  search.addEventListener('input', render);
  window.addEventListener('hashchange', selectTab);
  window.addEventListener('focus', refreshFavorites);
  setInterval(() => { if (!document.hidden) refreshFavorites(); }, 20000);
  selectTab();
  if (view.hidden) refreshFavorites();
  return { refreshFavorites };
}
