const byId = id => document.getElementById(id);
const form = byId('settings');
const settings = window.ncoreflixSettings;
let saving = false;

function setMessage(id, value) {
  const element = byId(id);
  element.textContent = value;
  element.hidden = !value;
}

function fill(values) {
  for (const [key, value] of Object.entries(values)) {
    const field = form.elements.namedItem(key);
    if (field) field.value = value;
  }
  byId('separate-cookies').open = !values.NCORE_COOKIE && Boolean(values.NCORE_USER || values.NCORE_PASS);
}

async function save(values) {
  if (saving) return;
  saving = true;
  const buttons = [...document.querySelectorAll('button:not(:disabled)')];
  buttons.forEach(button => { button.disabled = true; });
  const saveButton = byId('save');
  const previousLabel = saveButton.textContent;
  saveButton.textContent = 'Mentés…';
  setMessage('error', '');
  try {
    const result = await settings.save(values);
    if (result?.error) setMessage('error', result.error);
  } catch {
    setMessage('error', 'A beállítások mentése nem sikerült.');
  } finally {
    buttons.forEach(button => { button.disabled = false; });
    saveButton.textContent = previousLabel;
    saving = false;
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  save(Object.fromEntries(new FormData(form)));
});
byId('demo').addEventListener('click', () => save({}));
byId('cancel').addEventListener('click', () => settings.cancel());
byId('import-env').addEventListener('click', async () => {
  setMessage('error', '');
  try {
    const values = await settings.importEnv();
    if (!values) return;
    fill(values);
    setMessage('import-status', 'A .env értékei betöltve. A Mentés gombbal alkalmazhatod őket.');
  } catch {
    setMessage('error', 'A .env fájl nem importálható. Ellenőrizd a formátumát.');
  }
});
byId('import-catalog').addEventListener('click', async () => {
  setMessage('error', '');
  try {
    const name = await settings.importCatalog();
    if (name) setMessage('import-status', `${name} · a katalógus mentéskor kerül át.`);
  } catch {
    setMessage('error', 'Az adatbázis nem választható ki.');
  }
});

try {
  const { firstRun, canImportCatalog, error, values } = await settings.load();
  byId('title').textContent = firstRun ? 'Első indítás' : 'Beállítások';
  byId('intro').textContent = firstRun ? 'Add meg a kapcsolati adatokat, vagy indítsd el a demót.' : 'A módosítások mentéskor lépnek életbe.';
  byId('import-catalog').hidden = !canImportCatalog;
  byId('demo').hidden = !firstRun;
  byId('cancel').hidden = firstRun;
  fill(values);
  setMessage('error', error);
} catch {
  setMessage('error', 'A beállítások betöltése nem sikerült.');
}
