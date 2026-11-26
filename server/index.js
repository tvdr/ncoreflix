import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import { normalizeConfig } from './config.js';
import { startServer } from './http.js';

try {
  loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const { url, mode } = await startServer({
  config: normalizeConfig(process.env),
  databasePath: fileURLToPath(new URL('../data/catalog.sqlite', import.meta.url)),
  port: Number(process.env.PORT || 3000),
});
console.log(`ncoreflix · ${url} · ${mode === 'demo' ? 'demó' : 'nCore'}`);
