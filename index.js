/**
 * Host half of @local/zhipu-quota.
 *
 * Registers a same-origin route `GET|POST|DELETE /zhipu-quota/*` that the Client
 * panel polls. All Zhipu (智谱 GLM) calls happen here so the API key never
 * reaches the page: the key is resolved per request from the DSH credential
 * store (ref ZHIPU_API_KEY) and only sent to https://open.bigmodel.cn.
 * Responses expose whitelisted fields only.
 *
 * Endpoints used (all undocumented console APIs, Bearer auth):
 *   GET /api/biz/account/query-customer-account-report  → 余额 / 充值 / 消费
 *   GET /api/biz/tokenAccounts/list/my                  → 资源包（剩余量、到期日）
 *   GET /api/monitor/usage/quota/limit                  → GLM Coding Plan 限额（仅订阅用户有）
 *
 * Zhipu has no public per-day spend endpoint, so the burn rate is measured from
 * this plugin's own samples of the remaining token balance, persisted under
 * ~/.dsh/zhipu-quota-history.json so it survives restarts.
 */
import http from 'node:http';
import tls from 'node:tls';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';

export const inject = ['webServer', 'credentials'];

const API_KEY_REF = 'ZHIPU_API_KEY';
const ROUTE_PREFIX = '/zhipu-quota';

const BALANCE_PATH = '/api/biz/account/query-customer-account-report';
const PACKAGES_PATH = '/api/biz/tokenAccounts/list/my';
const PLAN_PATH = '/api/monitor/usage/quota/limit';

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function upstreamErrorText(payload, status) {
  const upstream = payload && (typeof payload.msg === 'string' ? payload.msg
    : payload.error && typeof payload.error.message === 'string' ? payload.error.message : null);
  const message = upstream || (status ? 'HTTP ' + status + ' from bigmodel.cn' : 'Zhipu request failed');
  return { status, message };
}

/* ------------------------------------------------------------------ *
 * Transport
 *
 * Node's global fetch ignores HTTP(S)_PROXY, and this host often reaches
 * open.bigmodel.cn only through a local proxy. So requests go over a
 * hand-rolled HTTP/1.1 GET on a TLS socket, trying "direct" and "explicit
 * proxy" (CONNECT tunnel) in turn and remembering whichever worked.
 * ------------------------------------------------------------------ */

const HOST = 'open.bigmodel.cn';
const REQUEST_TIMEOUT_MS = 12000;
let preferredTransport = null; // 'direct' | 'proxy'

export function readProxyUrl() {
  const env = process.env;
  const raw = env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy
    || env.ALL_PROXY || env.all_proxy || '';
  if (!raw) return null;
  const noProxy = String(env.NO_PROXY || env.no_proxy || '')
    .split(',').map((entry) => entry.trim().replace(/^\./, '').toLowerCase()).filter(Boolean);
  const hostLower = HOST.toLowerCase();
  for (const entry of noProxy) {
    if (hostLower === entry || hostLower.endsWith('.' + entry)) return null;
  }
  try {
    const parsed = new URL(raw);
    if (!parsed.hostname) return null;
    return { host: parsed.hostname, port: Number(parsed.port) || (parsed.protocol === 'https:' ? 443 : 80), auth: parsed.username ? parsed.username + ':' + parsed.password : null };
  } catch {
    return null;
  }
}

export function openTunnel(proxy, timeoutMs) {
  return new Promise((resolve, reject) => {
    const headers = { host: HOST + ':443' };
    if (proxy.auth) headers['proxy-authorization'] = 'Basic ' + Buffer.from(proxy.auth).toString('base64');
    const req = http.request({
      host: proxy.host,
      port: proxy.port,
      method: 'CONNECT',
      path: HOST + ':443',
      headers,
      timeout: timeoutMs,
    });
    req.once('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        reject(new Error('proxy CONNECT rejected: HTTP ' + res.statusCode));
        return;
      }
      resolve(socket);
    });
    req.once('timeout', () => { req.destroy(); reject(new Error('proxy CONNECT timeout')); });
    req.once('error', reject);
    req.end();
  });
}

function openTls(underlyingSocket, timeoutMs) {
  return new Promise((resolve, reject) => {
    const options = { servername: HOST, ALPNProtocols: ['http/1.1'] };
    if (underlyingSocket) options.socket = underlyingSocket;
    else { options.host = HOST; options.port = 443; }
    const socket = tls.connect(options);
    const fail = (error) => { socket.destroy(); reject(error); };
    const timer = setTimeout(() => fail(new Error('TLS handshake timeout')), timeoutMs);
    socket.once('secureConnect', () => { clearTimeout(timer); socket.setTimeout(timeoutMs); resolve(socket); });
    socket.once('error', (error) => { clearTimeout(timer); reject(error); });
  });
}

/** Decode a chunked HTTP/1.1 body. */
function decodeChunked(buffer) {
  const chunks = [];
  let index = 0;
  while (index < buffer.length) {
    const lineEnd = buffer.indexOf('\r\n', index);
    if (lineEnd === -1) break;
    const size = parseInt(buffer.subarray(index, lineEnd).toString('ascii').split(';')[0].trim(), 16);
    if (!Number.isFinite(size)) break;
    if (size === 0) break;
    const start = lineEnd + 2;
    const end = start + size;
    if (end > buffer.length) break;
    chunks.push(buffer.subarray(start, end));
    index = end + 2;
  }
  return Buffer.concat(chunks);
}

/** Parse a complete raw HTTP/1.1 response buffer into { status, payload, raw }. */
export function parseHttpResponse(raw) {
  const headerEnd = raw.indexOf('\r\n\r\n');
  if (headerEnd === -1) throw new Error('malformed HTTP response');
  const head = raw.subarray(0, headerEnd).toString('utf8').split('\r\n');
  const statusLine = head[0] || '';
  const status = Number((statusLine.match(/^HTTP\/1\.[01] (\d{3})/) || [])[1] || 0);
  const headerMap = {};
  for (const line of head.slice(1)) {
    const at = line.indexOf(':');
    if (at > 0) headerMap[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim();
  }
  let body = raw.subarray(headerEnd + 4);
  if (String(headerMap['transfer-encoding'] || '').toLowerCase().includes('chunked')) body = decodeChunked(body);
  const text = body.toString('utf8');
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
  return { status, payload, raw: text };
}

/**
 * Minimal HTTP/1.1 GET over an established TLS socket. Implemented by hand so
 * the proxied path never depends on `https.request` agent internals: the same
 * function serves a direct socket and a CONNECT-tunnelled one.
 */
function httpGetOverTls(socket, requestPath, headers) {
  return new Promise((resolve, reject) => {
    const lines = ['GET ' + requestPath + ' HTTP/1.1', 'Host: ' + HOST];
    for (const [name, value] of Object.entries(headers)) lines.push(name + ': ' + value);
    lines.push('Accept-Encoding: identity', 'Connection: close', '', '');
    const buffers = [];
    let settled = false;
    const done = (fn, value) => { if (!settled) { settled = true; socket.destroy(); fn(value); } };
    socket.on('data', (chunk) => buffers.push(chunk));
    socket.once('end', () => {
      try {
        done(resolve, parseHttpResponse(Buffer.concat(buffers)));
      } catch (error) {
        done(reject, error);
      }
    });
    socket.once('timeout', () => done(reject, new Error('response timeout')));
    socket.once('error', (error) => done(reject, error));
    socket.write(lines.join('\r\n'));
  });
}

async function requestOnce(requestPath, headers, transport, timeoutMs) {
  let underlying = null;
  if (transport === 'proxy') {
    const proxy = readProxyUrl();
    if (!proxy) throw new Error('no proxy configured');
    underlying = await openTunnel(proxy, timeoutMs);
  }
  let socket;
  try {
    socket = await openTls(underlying, timeoutMs);
  } catch (error) {
    if (underlying) underlying.destroy();
    throw error;
  }
  return httpGetOverTls(socket, requestPath, headers);
}

/** `authStyle` is 'bearer' for the console APIs and 'raw' for the monitor API. */
export async function requestZhipu(requestPath, apiKey, authStyle = 'bearer') {
  const authorization = authStyle === 'raw' ? apiKey : 'Bearer ' + apiKey;
  const headers = { authorization, accept: 'application/json' };
  const candidates = preferredTransport
    ? [preferredTransport, preferredTransport === 'direct' ? 'proxy' : 'direct']
    : ['direct', 'proxy'];
  const failures = [];
  for (const transport of candidates) {
    if (transport === 'proxy' && !readProxyUrl()) continue;
    try {
      const result = await requestOnce(requestPath, headers, transport, REQUEST_TIMEOUT_MS);
      preferredTransport = transport;
      return result;
    } catch (error) {
      failures.push(transport + ': ' + (error && error.message ? error.message : String(error)));
    }
  }
  return { status: 0, payload: null, error: failures.join(' | ') || 'network unreachable' };
}

function num(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * Shaping
 * ------------------------------------------------------------------ */

function pickAccount(data) {
  if (!data || typeof data !== 'object') return null;
  return {
    availableBalance: num(data.availableBalance) ?? num(data.balance),
    balance: num(data.balance),
    rechargeAmount: num(data.rechargeAmount),
    giveAmount: num(data.giveAmount),
    totalSpendAmount: num(data.totalSpendAmount),
    todaySpendAmount: num(data.todaySpendAmount),
    frozenBalance: num(data.frozenBalance),
    creditStatus: typeof data.creditStatus === 'string' ? data.creditStatus : null,
  };
}

/**
 * One resource package. Zhipu mixes token quotas (millions) with count quotas
 * (a few hundred image/search calls), so the unit is inferred from the
 * package magnitude: >= 10000 means the number is a token count.
 */
function pickPackages(payload) {
  const rows = payload && Array.isArray(payload.rows) ? payload.rows : [];
  const packages = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const magnitude = num(row.tokensMagnitude) ?? 0;
    const remaining = num(row.availableBalance) ?? num(row.tokenBalance);
    if (remaining === null && magnitude <= 0) continue;
    packages.push({
      id: num(row.id),
      name: typeof row.resourcePackageName === 'string' ? row.resourcePackageName : '资源包',
      type: typeof row.type === 'string' ? row.type : null,
      status: typeof row.status === 'string' ? row.status : null,
      unit: magnitude >= 10000 ? 'token' : 'count',
      remaining,
      total: magnitude > 0 ? magnitude : null,
      expiresAt: typeof row.expirationTime === 'string' ? row.expirationTime : null,
      models: typeof row.suitableModel === 'string' ? row.suitableModel : null,
    });
  }
  packages.sort((a, b) => {
    if (a.unit !== b.unit) return a.unit === 'token' ? -1 : 1;
    return (b.remaining ?? 0) - (a.remaining ?? 0);
  });
  return packages;
}

function summarise(packages) {
  let tokenRemaining = 0;
  let tokenTotal = 0;
  let countRemaining = 0;
  let countTotal = 0;
  let soonest = null;
  for (const pkg of packages) {
    if (pkg.unit === 'token') {
      tokenRemaining += pkg.remaining ?? 0;
      tokenTotal += pkg.total ?? 0;
    } else {
      countRemaining += pkg.remaining ?? 0;
      countTotal += pkg.total ?? 0;
    }
    if (pkg.expiresAt && (!soonest || pkg.expiresAt < soonest.expiresAt)) {
      soonest = { name: pkg.name, expiresAt: pkg.expiresAt };
    }
  }
  return {
    packageCount: packages.length,
    tokenRemaining: Math.round(tokenRemaining),
    tokenTotal: Math.round(tokenTotal),
    tokenPct: tokenTotal > 0 ? (tokenRemaining / tokenTotal) * 100 : null,
    countRemaining: Math.round(countRemaining),
    countTotal: Math.round(countTotal),
    soonestExpiry: soonest ? soonest.expiresAt : null,
    soonestName: soonest ? soonest.name : null,
  };
}

function pickPlan(payload) {
  if (!payload || payload.success !== true || !payload.data) return null;
  const normalize = (bucket) => {
    if (!bucket || typeof bucket !== 'object') return null;
    const total = num(bucket.total) ?? num(bucket.currentValue) ?? null;
    const used = num(bucket.used) ?? (total !== null && num(bucket.remaining) !== null ? total - num(bucket.remaining) : null);
    const remaining = num(bucket.remaining) ?? (total !== null && used !== null ? total - used : null);
    return {
      used,
      total,
      remaining,
      pct: typeof bucket.percentage === 'number' ? bucket.percentage : (total && used !== null ? (used / total) * 100 : null),
      resetAt: typeof bucket.nextResetTime === 'string' ? bucket.nextResetTime : null,
    };
  };
  return {
    limits: Array.isArray(payload.data.limits) ? payload.data.limits.map(normalize).filter(Boolean) : [],
    level: typeof payload.data.level === 'string' ? payload.data.level : null,
  };
}

/* ------------------------------------------------------------------ *
 * Burn rate — measured from our own samples of the remaining tokens
 * ------------------------------------------------------------------ */

const HISTORY_FILE = path.join(os.homedir(), '.dsh', 'zhipu-quota-history.json');
const HISTORY_MAX_SAMPLES = 1000;
const SAMPLE_INTERVAL_MS = 3 * 60 * 1000;

let history = null; // [{ t: epoch ms, remaining: tokens }]

async function loadHistory() {
  if (history) return history;
  try {
    const text = await fs.readFile(HISTORY_FILE, 'utf8');
    const parsed = JSON.parse(text);
    history = Array.isArray(parsed) ? parsed.filter((s) => s && Number.isFinite(s.t) && Number.isFinite(s.remaining)) : [];
  } catch {
    history = [];
  }
  return history;
}

async function saveHistory() {
  try {
    await fs.mkdir(path.dirname(HISTORY_FILE), { recursive: true });
    await fs.writeFile(HISTORY_FILE, JSON.stringify(history), 'utf8');
  } catch {
    /* history is a convenience; a read-only home must not break the panel */
  }
}

/**
 * Record one sample and derive a burn rate. Only samples taken at least
 * `SAMPLE_INTERVAL_MS` apart are kept, and only the last 7 days are used.
 */
async function recordSample(remaining) {
  const samples = await loadHistory();
  const now = Date.now();
  const last = samples[samples.length - 1];
  if (remaining !== null && (!last || now - last.t >= SAMPLE_INTERVAL_MS || remaining !== last.remaining)) {
    samples.push({ t: now, remaining });
    if (samples.length > HISTORY_MAX_SAMPLES) samples.splice(0, samples.length - HISTORY_MAX_SAMPLES);
    await saveHistory();
  }
  const cutoff = now - 7 * 86400000;
  const recent = samples.filter((s) => s.t >= cutoff && Number.isFinite(s.remaining));
  if (recent.length < 2) {
    return { samples: recent.length, measuredHours: 0, tokensPerHour: null, tokensPerDay: null, daysLeft: null, exhaustDate: null, source: null };
  }
  const first = recent[0];
  const lastSample = recent[recent.length - 1];
  const hours = (lastSample.t - first.t) / 3600000;
  const burned = first.remaining - lastSample.remaining;
  if (hours < 0.5 || burned <= 0) {
    return {
      samples: recent.length,
      measuredHours: Math.round(hours * 10) / 10,
      tokensPerHour: 0,
      tokensPerDay: 0,
      daysLeft: burned <= 0 && hours >= 0.5 ? Number.POSITIVE_INFINITY : null,
      exhaustDate: null,
      source: hours >= 0.5 ? '近 ' + Math.round(hours) + ' 小时实测' : null,
    };
  }
  const perHour = burned / hours;
  const perDay = perHour * 24;
  const daysLeft = perDay > 0 ? lastSample.remaining / perDay : null;
  const exhaustDate = daysLeft !== null && Number.isFinite(daysLeft) && daysLeft < 36500
    ? new Date(now + daysLeft * 86400000).toISOString().slice(0, 10) : null;
  return {
    samples: recent.length,
    measuredHours: Math.round(hours * 10) / 10,
    tokensPerHour: Math.round(perHour),
    tokensPerDay: Math.round(perDay),
    daysLeft,
    exhaustDate,
    source: '近 ' + (hours >= 24 ? Math.round(hours / 24) + ' 天' : Math.round(hours) + ' 小时') + '实测',
  };
}

/* ------------------------------------------------------------------ *
 * Route handlers
 * ------------------------------------------------------------------ */

async function resolveKey(ctx) {
  const resolved = await ctx.credentials.resolve(API_KEY_REF);
  const value = resolved && typeof resolved.value === 'string' ? resolved.value.trim() : '';
  return value || null;
}

async function statusPayload(ctx) {
  const described = await ctx.credentials.describe(API_KEY_REF);
  return {
    configured: described.configured === true,
    masked: described.masked ?? null,
    historyFile: HISTORY_FILE,
  };
}

async function overview(ctx) {
  const apiKey = await resolveKey(ctx);
  if (!apiKey) {
    return jsonResponse({ error: { code: 'not-configured', message: '还没有配置 ZHIPU_API_KEY：在下方粘贴智谱 API Key 即可。' } }, 200);
  }
  const [balanceResult, packagesResult, planResult] = await Promise.all([
    requestZhipu(BALANCE_PATH, apiKey),
    requestZhipu(PACKAGES_PATH, apiKey),
    // Only GLM Coding Plan subscribers get an answer here; anyone else gets
    // `{"code":500,"msg":"当前用户不存在coding plan"}`, which is not an error.
    requestZhipu(PLAN_PATH, apiKey, 'raw').catch(() => null),
  ]);

  const accountStatus = balanceResult.status;
  if (accountStatus === 401 || accountStatus === 403) {
    return jsonResponse({ error: { code: 'invalid-key', message: '智谱拒绝了这个 Key（HTTP ' + accountStatus + '）。请到「密钥设置」换一个。' } }, 200);
  }
  if (accountStatus === 0 || accountStatus < 200 || accountStatus >= 300) {
    const detail = balanceResult.error ? String(balanceResult.error) : upstreamErrorText(balanceResult.payload, accountStatus).message;
    return jsonResponse({ error: { code: 'upstream', message: '智谱账户接口请求失败：' + detail } }, 200);
  }
  // The console APIs answer 200 with `{ success:false, code, msg }` for a bad
  // or expired key, so the body has to be inspected as well as the status.
  const reported = balanceResult.payload;
  if (reported && reported.success === false) {
    const code = reported.code === 401 || reported.code === 403 ? 'invalid-key' : 'upstream';
    return jsonResponse({
      error: {
        code,
        message: code === 'invalid-key'
          ? '智谱拒绝了这个 Key（' + (reported.msg || '校验不通过') + '）。请到「密钥设置」换一个。'
          : '智谱接口返回失败：' + (reported.msg || JSON.stringify(reported)),
      },
    }, 200);
  }
  const account = pickAccount(balanceResult.payload && balanceResult.payload.data);
  if (!account) {
    return jsonResponse({ error: { code: 'upstream', message: '智谱账户接口没有返回账户数据，稍后重试。' } }, 200);
  }
  const packages = packagesResult.status >= 200 && packagesResult.status < 300
    ? pickPackages(packagesResult.payload)
    : [];
  const totals = summarise(packages);
  const burn = await recordSample(totals.tokenRemaining);
  const plan = planResult && planResult.status >= 200 && planResult.status < 300 ? pickPlan(planResult.payload) : null;

  return jsonResponse({
    account,
    packages,
    totals,
    plan,
    burn,
    packagesError: packagesResult.status >= 200 && packagesResult.status < 300
      ? null : upstreamErrorText(packagesResult.payload, packagesResult.status).message,
    transport: preferredTransport,
    proxyConfigured: readProxyUrl() !== null,
    fetchedAt: new Date().toISOString(),
  });
}

export function apply(ctx) {
  const dispose = ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_PREFIX,
    resource: async (request) => {
      const url = new URL(request.url);
      const sub = url.pathname.slice(ROUTE_PREFIX.length) || '/';
      try {
        if (request.method === 'GET' && sub === '/status') {
          return jsonResponse(await statusPayload(ctx));
        }
        if (request.method === 'GET' && sub === '/overview') {
          return await overview(ctx);
        }
        if (request.method === 'POST' && sub === '/key') {
          const body = await request.json().catch(() => null);
          const apiKey = body && typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
          if (!apiKey) return jsonResponse({ error: { code: 'bad-request', message: 'Key 是空的。' } }, 400);
          await ctx.credentials.set(API_KEY_REF, apiKey);
          return jsonResponse(await statusPayload(ctx));
        }
        if (request.method === 'DELETE' && sub === '/key') {
          await ctx.credentials.unset(API_KEY_REF).catch(() => {});
          return jsonResponse(await statusPayload(ctx));
        }
        return jsonResponse({ error: { code: 'not-found', message: 'Unknown route: ' + request.method + ' ' + sub } }, 404);
      } catch (error) {
        return jsonResponse({ error: { code: 'internal', message: String(error) } }, 500);
      }
    },
  });
  ctx.effect(() => dispose);
}
