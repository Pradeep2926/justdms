const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { sameEmail } = require('../lib/requestUser');

// Loads instagram.routes with stubbed auth and storage, then runs a route's handler chain.
function harness(user) {
  const routes = new Map(), reads = [];
  const register = method => (path, ...handlers) => routes.set(`${method} ${path}`, handlers);
  const router = { get: register('GET'), post: register('POST') };
  vm.runInNewContext(fs.readFileSync(require.resolve('./instagram.routes'), 'utf8'), {
    module: { exports: {} }, console: { ...console, error() {} }, process: { env: {} },
    require(name) {
      if (name === 'express') return { Router: () => router };
      if (name === '../lib/requestUser') return { getRequestUser: async () => user, sameEmail };
      if (name === '../services/instagramSync.service') return {
        getDashboard: async email => { reads.push(email); return { connected: true, account: { username: 'creator' }, media: [], comments: [] }; },
        syncAccount: async () => true,
      };
      return {};
    },
  });
  async function call(method, path, email) {
    const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    const req = { params: { email }, headers: {}, body: {} };
    const handlers = routes.get(`${method} ${path}`);
    let index = 0;
    const next = async () => { const handler = handlers[index++]; if (handler) await handler(req, res, next); };
    await next();
    return res;
  }
  return { call, reads };
}

const protectedRoutes = [['GET', '/me/:email'], ['GET', '/dashboard/:email'], ['POST', '/sync/:email'], ['GET', '/posts/:email'], ['GET', '/comments/:email'], ['GET', '/messaging-status/:email']];

for (const [method, path] of protectedRoutes) {
  test(`${method} ${path} rejects signed-out requests before reading data`, async () => {
    const h = harness(null);
    const res = await h.call(method, path, 'owner@example.com');
    assert.equal(res.code, 401);
    assert.equal(h.reads.length, 0);
  });

  test(`${method} ${path} rejects another user's email`, async () => {
    const h = harness({ id: 'u1', email: 'attacker@example.com' });
    const res = await h.call(method, path, 'owner@example.com');
    assert.equal(res.code, 403);
    assert.equal(h.reads.length, 0);
  });
}

test('the signed-in owner still gets their dashboard, whatever the email case', async () => {
  const h = harness({ id: 'u1', email: 'Owner@Example.com' });
  const res = await h.call('GET', '/dashboard/:email', 'owner@example.com');
  assert.equal(res.code, 200);
  assert.equal(res.body.connected, true);
  assert.deepEqual(h.reads, ['owner@example.com']);
});
