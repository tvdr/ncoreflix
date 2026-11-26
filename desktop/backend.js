import { startServer } from '../server/http.js';

process.parentPort.once('message', async ({ data: options }) => {
  try {
    const { url } = await startServer(options);
    process.parentPort.postMessage({ url });
  } catch {
    process.parentPort.postMessage({ error: 'A helyi katalógus nem indítható el.' });
    process.exitCode = 1;
  }
});
