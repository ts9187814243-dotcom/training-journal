import test from 'node:test';
import assert from 'node:assert/strict';
import { writeCloudJournal } from '../public/js/cloud-sync.js';

function client(result) {
  const calls = [];
  const query = {
    update(payload) { calls.push(['update', payload]); return this; },
    insert(payload) { calls.push(['insert', payload]); return this; },
    eq(key, value) { calls.push(['eq', key, value]); return this; },
    select(value) { calls.push(['select', value]); return this; },
    maybeSingle() { calls.push(['maybeSingle']); return Promise.resolve(result); }
  };
  return { supabase: { from(name) { calls.push(['from', name]); return query; } }, calls };
}

test('updates only the cloud row whose timestamp this device last read', async () => {
  const payload = { user_id: 'u1', logs: [] };
  const { supabase, calls } = client({ data: { updated_at: 'v2' }, error: null });
  const result = await writeCloudJournal(supabase, 'u1', 'v1', payload);
  assert.deepEqual(result, { data: { updated_at: 'v2' }, conflict: false });
  assert.ok(calls.some(call => call[0] === 'eq' && call[1] === 'user_id' && call[2] === 'u1'));
  assert.ok(calls.some(call => call[0] === 'eq' && call[1] === 'updated_at' && call[2] === 'v1'));
  assert.equal(calls.some(call => call[0] === 'insert'), false);
});

test('a missing row after conditional update is reported as a conflict', async () => {
  const { supabase } = client({ data: null, error: null });
  assert.deepEqual(await writeCloudJournal(supabase, 'u1', 'stale', {}), { data: null, conflict: true });
});

test('first save inserts a row when no cloud version exists', async () => {
  const { supabase, calls } = client({ data: { updated_at: 'v1' }, error: null });
  const result = await writeCloudJournal(supabase, 'u1', null, { user_id: 'u1' });
  assert.equal(result.conflict, false);
  assert.ok(calls.some(call => call[0] === 'insert'));
  assert.equal(calls.some(call => call[0] === 'update'), false);
});

test('simultaneous first saves become a version conflict instead of an overwrite', async () => {
  const { supabase } = client({ data: null, error: { code: '23505', message: 'duplicate key' } });
  assert.deepEqual(await writeCloudJournal(supabase, 'u1', null, {}), { data: null, conflict: true });
});

test('non-conflict database errors are surfaced to the caller', async () => {
  const { supabase } = client({ data: null, error: { code: '42501', message: 'permission denied' } });
  await assert.rejects(() => writeCloudJournal(supabase, 'u1', 'v1', {}), /permission denied/);
});

test('a rejected query preserves database details on an Error', async () => {
  const { supabase } = client(Promise.reject({ code: '42501', message: 'permission denied' }));
  await assert.rejects(() => writeCloudJournal(supabase, 'u1', null, {}),
    { name: 'Error', code: '42501', message: 'permission denied' });
});
