import { writeFile } from 'node:fs/promises';
import { createApp, openApi } from './application';
async function generate(): Promise<void> {
  const app = await createApp();
  try { await app.init(); await writeFile('docs/openapi.json', JSON.stringify(openApi(app), null, 2) + '\n'); }
  finally { await app.close(); }
}
void generate().catch(() => { process.exitCode = 1; });
