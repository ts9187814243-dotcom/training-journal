import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';

process.env.PORT = '0';
process.env.GROQ_API_KEY = '';
const { server } = await import('../server.js');
if (!server.listening) await once(server, 'listening');
after(() => server.close());
const origin = 'http://127.0.0.1:' + server.address().port;

test('Express starts and distinguishes the application, assets and API routes', async () => {
  const health = await fetch(origin + '/api/health');
  assert.deepEqual(await health.json(), { ok: true, providers: { groq: false } });
  for (const path of ['/', '/progress']) {
    const page = await fetch(origin + path);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /src="\/js\/app.js"/);
  }
  assert.equal((await fetch(origin + '/js/not-found.js')).status, 404);
  const api = await fetch(origin + '/api/unknown');
  assert.equal(api.status, 404);
  assert.ok((await api.json()).error);
  const invalid = await fetch(origin + '/api/coach', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
  });
  assert.equal(invalid.status, 400);
});

test('all service worker installation assets are available with the correct content type', async () => {
  const worker = await (await fetch(origin + '/service-worker.js')).text();
  const files = worker.match(/const STATIC_FILES = \[([\s\S]*?)\]/)[1].matchAll(/'([^']+)'/g);
  const assets = Array.from(files, match => match[1]);
  assert.ok(assets.includes('/js/journal.js'));
  assert.ok(assets.includes('/js/reorder.js'));
  assert.ok(assets.includes('/js/training.js'));
  assert.ok(assets.includes('/js/workout-tools.js'));
  for (const path of assets) {
    const resource = await fetch(origin + path);
    assert.equal(resource.status, 200, path);
    if (path.endsWith('.js')) assert.match(resource.headers.get('content-type'), /javascript/);
    if (path.endsWith('.css')) assert.match(resource.headers.get('content-type'), /text\/css/);
    assert.ok((await resource.arrayBuffer()).byteLength > 0);
  }
});

test('every catalog illustration is available for offline installation', async () => {
  const { exerciseImages } = await import('../public/js/exercise-images.js');
  for (const file of new Set(Object.values(exerciseImages))) {
    const response = await fetch(origin + '/images/exercises/' + file, { method: 'HEAD' });
    assert.equal(response.status, 200, file);
    assert.equal(response.headers.get('content-type'), 'image/webp', file);
  }
});
