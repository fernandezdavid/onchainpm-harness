#!/usr/bin/env bash
# Tests for skills/publish-chatgpt-plugin/scripts/plugin-package.mjs. Called by smoke.sh.
#   bash tests/plugin-package.sh <skill-dir> <empty-work-dir>
# No network: the live checks run against a stubbed fetch.
set -uo pipefail
SKILL="$1"; W="$2"; TOOL="$SKILL/scripts/plugin-package.mjs"
mkdir -p "$W/good/assets"
failed=0
expect() { # expect <code> <text in the output> <command...>
  local want="$1" needle="$2"; shift 2
  local out got; out="$("$@" 2>&1)"; got=$?
  if [ "$got" != "$want" ] || ! printf '%s' "$out" | grep -qF -- "$needle"; then
    echo "      exit $got, want $want with \"$needle\": $*"; printf '%s\n' "$out" | sed 's/^/        /'; failed=1
  fi
}

# Fill the skill's own templates, so a template that drifts from the checker fails here.
node - "$SKILL/assets" "$W/good" <<'JS' || exit 1
const fs = require('fs'); const [from, to] = process.argv.slice(2);
const set = (path, value) => {
  if (/URL$|^homepage$|\.url$|Url$|recording_url$/i.test(path) || value.startsWith('<https')) return 'https://example.com/x';
  return { 'name': 'demo-notes', 'extensions.com.openai.interface.brandColor': '#2357C6' }[path] || value.replace(/<[^<>]+>/g, path.includes('author.name') || path.includes('developerName') ? 'Demo Ltd' : 'Demo text');
};
const fill = (v, p = '') => typeof v === 'string' ? (/<[^<>]+>/.test(v) ? set(p, v) : v)
  : Array.isArray(v) ? v.map((x, i) => fill(x, `${p}[${i}]`))
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k.startsWith('<') ? 'demo' : k, fill(x, p ? `${p}.${k}` : k)])) : v;
for (const f of ['plugin.json', 'mcp.json']) fs.writeFileSync(`${to}/${f}`, JSON.stringify(fill(JSON.parse(fs.readFileSync(`${from}/${f}`))), null, 2));
const png = (w, h) => { const b = Buffer.alloc(33); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4); b.writeUInt32BE(13, 8); b.write('IHDR', 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
fs.writeFileSync(`${to}/assets/icon.png`, png(512, 512)); fs.writeFileSync(`${to}/assets/wide.png`, png(512, 256));
JS

variant() { # variant <name> <js that edits plugin (p) and mcp (m)>
  cp -R "$W/good" "$W/$1"
  node -e 'const fs=require("fs"),d=process.argv[1],r=f=>JSON.parse(fs.readFileSync(d+"/"+f));const p=r("plugin.json"),m=r("mcp.json"),o=p.extensions["com.openai"],s=Object.values(m.mcpServers)[0];eval(process.argv[2]);fs.writeFileSync(d+"/plugin.json",JSON.stringify(p));fs.writeFileSync(d+"/mcp.json",JSON.stringify(m));' "$W/$1" "$2" || failed=1
}
refuses() { variant "$1" "$2"; expect 1 "$3" node "$TOOL" check "$W/$1"; }

expect 2 "Usage" node "$TOOL"
expect 0 "The package passes" node "$TOOL" check "$W/good"
expect 1 "open placeholder" node "$TOOL" check "$SKILL/assets"
refuses six-cases 'o.review.test_cases.positive.push(o.review.test_cases.positive[0])' "exactly 5 positive"
refuses long-name 'o.interface.displayName="x".repeat(31)' "at most 30"
refuses credentials 'o.review.test_credentials={user:"a"}' "never in the package"
refuses header-token 's.headers={Authorization:"Bearer x"}' "must not set headers"
refuses wide-icon 'o.interface.logo="./assets/wide.png"' "must be square"
refuses outside-icon 'o.interface.logo="./../good/assets/icon.png"' "inside the package"
refuses two-publishers 'p.author.name="Other"' "same publisher"
refuses dcr-without-url 's.extensions["com.openai"].auth.client={mode:"dcr"}' "registrationUrl"
expect 1 "the package holds the value of DEMO_CODE" env DEMO_CODE="Demo Ltd" node "$TOOL" check "$W/good" --secret-env DEMO_CODE
expect 1 "was not checked" env -u DEMO_CODE node "$TOOL" check "$W/good" --secret-env DEMO_CODE

mkdir -p "$W/repo/.git" "$W/out"
expect 1 "outside every git repository" node "$TOOL" build "$W/good" "$W/repo/new/a.zip"
expect 0 "Wrote" node "$TOOL" build "$W/good" "$W/out/a.zip"
expect 1 "exists" node "$TOOL" build "$W/good" "$W/out/a.zip"
expect 0 "assets/icon.png" unzip -l "$W/out/a.zip"

# A server that refuses a state over 512 characters must fail; one that takes it must pass.
cat > "$W/live.mjs" <<'JS'
import { readFileSync } from 'node:fs';
const [tool, dir, limit] = process.argv.slice(2);
const { liveChecks } = await import(tool);
const read = f => JSON.parse(readFileSync(`${dir}/${f}`));
const auth = 'https://example.com/x';
globalThis.fetch = async (url, options = {}) => {
  const u = new URL(url);
  if (options.method === 'POST') return new Response('', { status: 401, headers: { 'www-authenticate': 'Bearer' } });
  if (u.pathname.endsWith('oauth-authorization-server')) return Response.json({ authorization_endpoint: auth, token_endpoint: auth, code_challenge_methods_supported: ['S256'], client_id_metadata_document_supported: true });
  if (u.searchParams.has('state')) return new Response('', { status: u.searchParams.get('state').length > Number(limit) ? 400 : 200 });
  if (u.pathname.endsWith('openai-apps-challenge')) return new Response('token-1');
  return new Response('Demo Ltd');
};
for await (const [level, line] of liveChecks(read('plugin.json'), read('mcp.json'))) if (level !== 'PASS') console.log(level, line);
console.log('done');
JS
expect 0 "FAIL the sign-in page accepts a state" node "$W/live.mjs" "$TOOL" "$W/good" 512
out="$(node "$W/live.mjs" "$TOOL" "$W/good" 4096 2>&1)"
if [ "$out" != done ]; then echo "      a healthy server reported: $out"; failed=1; fi
exit "$failed"
