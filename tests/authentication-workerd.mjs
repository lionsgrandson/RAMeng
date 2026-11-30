// Real Workers request-lifetime regression. No remote service or real KV data.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
const { Miniflare, convertV4MiniflareOptions } = createRequire(resolve('worker/package.json'))('miniflare')
let requests = 0
const provider = createServer((_request, response) => {
  const count = ++requests
  // Keep the first invocation's I/O pending after it returns to its caller.
  if (count === 1) return
  response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ project: 'active' }))
})
await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve))
const endpoint = `http://127.0.0.1:${provider.address().port}`
const harness = `
import { observeKv, sharedRead } from './kvDiagnostics.js';
let base;
export default { async fetch(request, env) {
  base ||= {CONFIG: {get: async () => (await fetch(env.PROVIDER_URL)).json()}};
  const invocation = observeKv(base, {requestId: crypto.randomUUID()}).env;
  if (new URL(request.url).pathname === '/abandon') {
    void sharedRead(invocation, 'config').catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 50));
    return new Response('originating invocation ended');
  }
  try { return Response.json(await sharedRead(invocation, 'config')); }
  catch (error) { return Response.json({requestLifetimeFailure:/request that has since ended|different request/.test(error.message)}, {status:503}); }
}}`
try {
  for (const [name, source] of [
    ['before', execFileSync('git', ['show', '1e02601:worker/src/kvDiagnostics.js'], { encoding: 'utf8' })],
    ['after', await readFile('worker/src/kvDiagnostics.js', 'utf8')],
  ]) {
    requests = 0
    const mf = new Miniflare(convertV4MiniflareOptions({ compatibilityDate: '2026-09-01', modules: [
      { type: 'ESModule', path: 'index.js', contents: harness },
      { type: 'ESModule', path: 'kvDiagnostics.js', contents: source },
    ], bindings: { PROVIDER_URL: endpoint } }))
    try {
      const primed = await mf.dispatchFetch('http://qa.local/abandon'); assert.equal(primed.status, 200); await primed.text()
      const response = await Promise.race([mf.dispatchFetch('http://qa.local/config'), new Promise(resolve => setTimeout(() => resolve(null), 1500))])
      const body = response ? await response.json() : null
      if (name === 'before') {
        assert.ok(!response || (response.status === 503 && body.requestLifetimeFailure)); console.log('PASS reproduced stuck request or request-lifetime failure in previous Worker source')
      } else { assert.equal(response?.status, 200); assert.deepEqual(body, { project: 'active' }); console.log('PASS later invocation reads its own current configuration after abandoned I/O') }
    } finally { provider.closeAllConnections(); await mf.dispose() }
  }
} finally { provider.closeAllConnections(); await new Promise(resolve => provider.close(resolve)) }
