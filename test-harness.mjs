/**
 * Local harness for dsh-zhipu-quota: drives the registered route with a mocked
 * Cordis Context, so the real network / credential path is exercised without
 * booting DSH.
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as plugin from './index.js';

const CRED = path.join(os.homedir(), '.dsh', '.credentials.yaml');

async function readKey() {
  const text = await fs.readFile(CRED, 'utf8');
  const match = /ZHIPU_API_KEY:\s*(\S+)/.exec(text);
  return match ? match[1].trim() : null;
}

const values = new Map();
const ctx = {
  credentials: {
    async resolve(ref) { return { value: values.get(ref) || null }; },
    async describe(ref) {
      const value = values.get(ref);
      return value
        ? { configured: true, masked: value.slice(0, 6) + '…' + value.slice(-4) }
        : { configured: false, masked: null };
    },
    async set(ref, value) { values.set(ref, value); },
    async unset(ref) { values.delete(ref); },
  },
  webServer: { register(options) { ctx._route = options; return () => {}; } },
  effect(fn) { ctx._dispose = fn(); },
};

plugin.apply(ctx);

async function call(method, url) {
  const response = await ctx._route.resource(new Request('http://127.0.0.1:1' + url, { method }));
  const text = await response.text();
  return { status: response.status, json: JSON.parse(text) };
}

const key = await readKey();
console.log('key present:', Boolean(key));
values.set('ZHIPU_API_KEY', key);

const status = await call('GET', '/zhipu-quota/status');
console.log('status:', JSON.stringify(status.json));

const overview = await call('GET', '/zhipu-quota/overview');
const body = overview.json;
if (body.error) {
  console.log('overview ERROR:', body.error);
} else {
  console.log('account:', JSON.stringify(body.account));
  console.log('totals:', JSON.stringify(body.totals));
  console.log('burn:', JSON.stringify(body.burn));
  console.log('plan:', JSON.stringify(body.plan));
  console.log('transport:', body.transport, '| packages:', body.packages.length);
  for (const pkg of body.packages) {
    console.log('  -', pkg.name, '|', pkg.unit, pkg.remaining, '/', pkg.total, '| exp', pkg.expiresAt, '|', pkg.models);
  }
}

// no-key path
values.clear();
const empty = await call('GET', '/zhipu-quota/overview');
console.log('no-key ->', JSON.stringify(empty.json.error));

// bad key path
values.set('ZHIPU_API_KEY', 'invalid-key-for-test');
const bad = await call('GET', '/zhipu-quota/overview');
console.log('bad-key ->', JSON.stringify(bad.json.error));
