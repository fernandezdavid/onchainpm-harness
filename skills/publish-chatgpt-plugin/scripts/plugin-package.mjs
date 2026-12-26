#!/usr/bin/env node
// Checks and builds a ChatGPT plugin package that has one remote MCP server.
//
//   node plugin-package.mjs check <package-dir> [--secret-env NAME,NAME]
//   node plugin-package.mjs build <package-dir> <out.zip> [--secret-env NAME,NAME]
//   node plugin-package.mjs live  <package-dir>
//
// check  reads plugin.json, mcp.json and the icons, and lists what OpenAI would refuse.
// build  runs check, then writes the ZIP with the system `zip`. Never into a git repository.
// live   sends a few read-only requests to the server and the listing links. It signs in nowhere.
//
// Limits: developers.openai.com/plugins/deploy/submission, read 2026-12-26. Node 18+, no packages.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';

const PLACEHOLDER = /<[^<>\n]+>/;
const LISTING_LINKS = ['websiteURL', 'supportURL', 'privacyPolicyURL', 'termsOfServiceURL'];
const LISTING_LIMITS = { displayName: 30, shortDescription: 30, longDescription: 4000, developerName: 80, category: 80,
  websiteURL: 1024, supportURL: 1024, privacyPolicyURL: 1024, termsOfServiceURL: 1024 };
const FORBIDDEN_KEYS = ['test_credentials', 'reviewer_instructions'];
const STATE_LENGTH = 2000;

const isHttps = value => { try { return new URL(value).protocol === 'https:'; } catch { return false; } };
const text = value => typeof value === 'string' && value.trim() !== '';

function walk(value, visit, path = '') {
  visit(path, value);
  if (Array.isArray(value)) value.forEach((v, i) => walk(v, visit, `${path}[${i}]`));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(v, visit, path ? `${path}.${k}` : k);
}

function readJson(dir, name) {
  try { return JSON.parse(readFileSync(join(dir, name), 'utf8')); } catch (error) { throw new Error(`${name}: ${error.message}`); }
}

function iconProblems(dir, key, path) {
  if (!text(path) || !path.startsWith('./') || path.split('/').includes('..')) return [`${key} must be a ./ path inside the package`];
  const file = join(dir, path);
  if (!existsSync(file)) return [`${key}: ${path} does not exist`];
  if (statSync(file).size > 5 * 1024 * 1024) return [`${key}: over 5 MiB`];
  if (!/\.(png|jpe?g|webp|svg)$/i.test(path)) return [`${key} must be PNG, JPEG, WebP or SVG`];
  if (!/\.png$/i.test(path)) return [];
  const buf = readFileSync(file);
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return [`${key}: ${path} is not a PNG`];
  const [width, height] = [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  return width === height && width >= 48 && width <= 4096 ? [] : [`${key} must be square, 48 to 4096 px; it is ${width} x ${height}`];
}

/** Every reason to refuse the package, as plain lines. */
export function packageProblems(dir, plugin, mcp, secretNames = [], env = process.env) {
  const problems = [];
  const add = (bad, line) => { if (bad) problems.push(line); };
  const openai = plugin.extensions?.['com.openai'] || {};
  const ui = openai.interface || {};
  for (const [name, root] of [['plugin.json', plugin], ['mcp.json', mcp]]) {
    walk(root, (path, value) => {
      add(typeof value === 'string' && PLACEHOLDER.test(value), `${name} ${path}: open placeholder ${value}`);
      add(FORBIDDEN_KEYS.includes(path.split('.').pop()), `${name} ${path}: credentials go in the portal form, never in the package`);
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        for (const key of Object.keys(value)) add(PLACEHOLDER.test(key), `${name} ${path}: open placeholder ${key}`);
      }
    });
  }
  add(!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(plugin.name || '') || plugin.name.length > 64, 'name must be lowercase with single hyphens, at most 64 characters');
  add(!/^\d+\.\d+\.\d+/.test(plugin.version || ''), 'version must be a semantic version such as 1.0.0');
  // The field reference allows 4,000 characters; the error list says 1,024. The lower one is safe for both.
  add(!text(plugin.description) || plugin.description.length > 1024, 'description is required, at most 1024 characters');
  for (const [key, max] of Object.entries(LISTING_LIMITS)) {
    add(!text(ui[key]), `${key} is missing`);
    add(text(ui[key]) && ui[key].length > max, `${key} is ${ui[key]?.length} characters; at most ${max}`);
  }
  for (const key of LISTING_LINKS) add(text(ui[key]) && !isHttps(ui[key]), `${key} must be an https URL`);
  add(/\b(mcp|plugin)\b/i.test(ui.displayName || ''), 'displayName must not add "MCP" or "Plugin"');
  add(plugin.author?.name !== ui.developerName, 'author.name and developerName must name the same publisher');
  const prompts = [].concat(ui.defaultPrompt || []);
  add(prompts.length > 3 || prompts.some(p => !text(p) || p.length > 128 || p.includes('@')) || new Set(prompts).size !== prompts.length,
    'defaultPrompt: at most 3 different prompts of 128 characters, without @mentions');
  const capabilities = ui.capabilities || [];
  add(capabilities.length > 20 || capabilities.some(c => !text(c) || c.length > 120), 'capabilities: at most 20, each at most 120 characters');
  add(ui.brandColor !== undefined && !/^#[0-9a-f]{6}$/i.test(ui.brandColor), 'brandColor must be #RRGGBB');
  for (const key of ['logo', 'composerIcon']) problems.push(...iconProblems(dir, key, ui[key]));

  const { positive = [], negative = [] } = openai.review?.test_cases || {};
  add(positive.length !== 5, `exactly 5 positive test cases are required; there are ${positive.length}`);
  add(negative.length !== 3, `exactly 3 negative test cases are required; there are ${negative.length}`);
  for (const [kind, cases, keys] of [['positive', positive, ['description', 'prompt', 'tools_triggered', 'expected_behavior']], ['negative', negative, ['description', 'prompt']]]) {
    cases.forEach((c, i) => { for (const key of keys) add(!text(c?.[key]), `${kind} case ${i + 1}: ${key} is missing`); });
  }
  add(!isHttps(openai.review?.demo_recording_url), 'review.demo_recording_url must be an https link');
  add(!text(openai.publication?.release_notes), 'publication.release_notes is missing');
  add((openai.publication?.countries || []).some(c => !/^[A-Z]{2}$/.test(c)), 'publication.countries must be two-letter uppercase codes');

  const servers = Object.values(mcp.mcpServers || {});
  add(servers.length !== 1, `mcp.json must name exactly one server; it names ${servers.length}`);
  for (const server of servers) {
    const auth = server.extensions?.['com.openai']?.auth || {};
    add(!isHttps(server.url), 'the server url must be https');
    add(Object.keys(server.headers || {}).length > 0, 'the server must not set headers: public listings refuse fixed tokens');
    add(!['none', 'mixed', 'oauth'].includes(auth.type), 'auth.type must be none, mixed or oauth');
    if (auth.type === 'oauth' || auth.type === 'mixed') {
      for (const key of ['authorizationUrl', 'tokenUrl']) add(!isHttps(auth[key]), `auth.${key} must be an https URL`);
      const mode = auth.client?.mode;
      add(!['provided', 'dcr', 'cimd'].includes(mode), 'auth.client.mode must be provided, dcr or cimd');
      add(mode === 'provided' && !text(auth.client.clientId), 'auth.client.clientId is required for provided');
      add(mode === 'dcr' && !isHttps(auth.registrationUrl), 'auth.registrationUrl is required for dcr');
      add(mode === 'cimd' && Object.keys(auth.client).length > 1, 'auth.client holds only mode for cimd');
    }
  }
  const all = (JSON.stringify(plugin) + JSON.stringify(mcp)).toLowerCase();
  for (const name of secretNames) {
    const value = (env[name] || '').trim().toLowerCase();
    // An unset name would make this check pass without checking anything.
    add(!value, `--secret-env ${name} is not set in this shell, so it was not checked`);
    add(value && all.includes(value), `the package holds the value of ${name}`);
  }
  return problems;
}

function insideGitRepo(path) {
  let dir = dirname(resolve(path));
  while (!existsSync(dir)) dir = dirname(dir);
  for (dir = realpathSync(dir); ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return true;
    if (dir === dirname(dir)) return false;
  }
}

function packageFiles(dir, plugin) {
  const ui = plugin.extensions['com.openai'].interface;
  const icons = ['logo', 'logoDark', 'composerIcon', 'composerIconDark'].map(k => ui[k]).filter(Boolean).map(p => p.replace(/^\.\//, ''));
  const skills = [];
  const collect = folder => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) collect(join(folder, entry.name)); else if (entry.isFile()) skills.push(relative(dir, join(folder, entry.name)));
    }
  };
  if (existsSync(join(dir, 'skills'))) collect(join(dir, 'skills'));
  return [...new Set(['plugin.json', 'mcp.json', ...icons, ...skills])];
}

async function get(url, options = {}) {
  try {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000), ...options });
    return { status: res.status, headers: res.headers, body: await res.text() };
  } catch (error) { return { status: 0, headers: new Headers(), body: '', error: error.cause?.code || error.message }; }
}

/** Read-only checks against the running server. Yields [level, line]. */
export async function* liveChecks(plugin, mcp) {
  const server = Object.values(mcp.mcpServers || {})[0] || {};
  if (!isHttps(server.url)) { yield ['FAIL', 'mcp.json has no https server url']; return; }
  const auth = server.extensions?.['com.openai']?.auth || {};
  const call = await get(server.url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  if (auth.type === 'oauth') {
    yield [call.status === 401 && call.headers.get('www-authenticate') ? 'PASS' : 'FAIL', `an unsigned call answers ${call.status}${call.error ? ` (${call.error})` : ''}; 401 with WWW-Authenticate expected`];
  } else yield [call.status && call.status < 500 ? 'PASS' : 'FAIL', `the server answers ${call.status}`];

  if (isHttps(auth.authorizationUrl)) {
    const issuer = new URL(auth.authorizationUrl).origin;
    const meta = await get(`${issuer}/.well-known/oauth-authorization-server`);
    let m = null;
    try { m = JSON.parse(meta.body); } catch { /* reported below */ }
    if (!m) yield ['WARN', `no OAuth metadata at ${issuer}/.well-known/oauth-authorization-server (${meta.status}); an issuer with a path publishes it elsewhere`];
    else {
      yield [m.authorization_endpoint === auth.authorizationUrl && m.token_endpoint === auth.tokenUrl ? 'PASS' : 'FAIL', 'the package and the metadata name the same OAuth endpoints'];
      yield [(m.code_challenge_methods_supported || []).includes('S256') ? 'PASS' : 'FAIL', 'the metadata offers PKCE with S256'];
      if (auth.client?.mode === 'cimd') yield [m.client_id_metadata_document_supported === true ? 'PASS' : 'FAIL', 'the metadata supports client metadata documents (CIMD)'];
      if (auth.client?.mode === 'dcr') yield [m.registration_endpoint === auth.registrationUrl ? 'PASS' : 'FAIL', 'the package and the metadata name the same registration endpoint'];
    }
    if (auth.client?.mode === 'cimd') {
      // Same request twice; only the length of `state` differs. An error redirect counts as refused.
      const ask = async length => {
        const url = new URL(auth.authorizationUrl);
        for (const [k, v] of Object.entries({ response_type: 'code', client_id: 'https://chatgpt.com/oauth/client.json',
          redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect', code_challenge: 'A'.repeat(43), code_challenge_method: 'S256',
          resource: server.url, state: 's'.repeat(length) })) url.searchParams.set(k, v);
        const res = await get(url);
        return { status: res.status, ok: res.status >= 200 && res.status < 400 && !/[?&]error=/.test(res.headers.get('location') || '') };
      };
      const short = await ask(16), long = await ask(STATE_LENGTH);
      if (!short.ok) yield ['WARN', `could not test a long state: a normal request answers ${short.status}. Test one by hand; the portal has sent 765 characters`];
      else yield [long.ok ? 'PASS' : 'FAIL', `the sign-in page accepts a state of ${STATE_LENGTH} characters (${long.status})`];
    } else yield ['WARN', 'test a long OAuth state by hand; the portal has sent 765 characters'];
  }

  const challenge = await get(`${new URL(server.url).origin}/.well-known/openai-apps-challenge`);
  const token = challenge.body.trim();
  if (challenge.status !== 200) yield ['WARN', `no domain token yet (${challenge.status}); the portal gives it after the upload`];
  else yield [token && !/[\s<{[]/.test(token) ? 'PASS' : 'FAIL', 'the domain token is one plain value'];

  const ui = plugin?.extensions?.['com.openai']?.interface || {};
  for (const key of LISTING_LINKS) {
    if (!isHttps(ui[key])) { yield ['WARN', `${key} is not set yet`]; continue; }
    const page = await get(ui[key], { redirect: 'follow' });
    yield [page.status === 200 ? 'PASS' : 'FAIL', `${key} answers ${page.status}`];
    if (page.status === 200 && /privacy|terms/.test(key) && text(ui.developerName) && !PLACEHOLDER.test(ui.developerName)) {
      yield [page.body.includes(ui.developerName) ? 'PASS' : 'WARN', `${key} names the publisher, ${ui.developerName}`];
    }
  }
}

async function main(argv) {
  const args = [...argv];
  let secrets = [];
  const at = args.indexOf('--secret-env');
  if (at >= 0) secrets = (args.splice(at, 2)[1] || '').split(',').map(s => s.trim()).filter(Boolean);
  const [command, dir, out] = args;
  const wanted = { check: 2, live: 2, build: 3 }[command];
  if (!wanted || args.length !== wanted || (at >= 0 && !secrets.length)) {
    console.error('Usage: plugin-package.mjs check|live <package-dir>\n       plugin-package.mjs build <package-dir> <out.zip>\n       check and build also take --secret-env NAME,NAME');
    return 2;
  }
  const plugin = command === 'live' && !existsSync(join(dir, 'plugin.json')) ? {} : readJson(dir, 'plugin.json');
  const mcp = readJson(dir, 'mcp.json');
  if (command === 'live') {
    let failed = 0;
    for await (const [level, line] of liveChecks(plugin, mcp)) { console.log(`${level}  ${line}`); if (level === 'FAIL') failed += 1; }
    return failed ? 1 : 0;
  }
  const problems = packageProblems(dir, plugin, mcp, secrets);
  if (problems.length) { console.error(`${problems.length} problems:\n${problems.map(p => `  ${p}`).join('\n')}`); return 1; }
  if (command === 'check') { console.log('The package passes.'); return 0; }
  const target = resolve(out);
  if (!/\.zip$/i.test(target)) throw new Error('The output must end in .zip');
  if (insideGitRepo(target)) throw new Error('Write the ZIP outside every git repository.');
  if (existsSync(target)) throw new Error(`${target} exists. Remove it or pick another name.`);
  const files = packageFiles(dir, plugin);
  execFileSync('zip', ['-X', '-q', target, '--', ...files], { cwd: dir, stdio: ['ignore', 'inherit', 'inherit'] });
  console.log(`Wrote ${target}: ${files.join(', ')}`);
  return 0;
}

if (process.argv[1] && basename(process.argv[1]) === 'plugin-package.mjs') {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => { console.error(error.message); process.exitCode = 1; });
}
