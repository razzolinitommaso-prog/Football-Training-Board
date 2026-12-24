const assert = require('node:assert/strict');

module.exports = async ({ pg, base, call, routes, bcrypt }) => {
  const parent = { 'x-role': 'parent' };
  const secretary = { 'x-role': 'secretary' };
  const coach = { 'x-role': 'coach' };
  const write = (path, method, body, headers = secretary) => fetch(base + path, {
    method,
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  await pg.exec('UPDATE players SET created_at=now(), updated_at=now()');
  assert.equal((await call('/players/102', parent)).status, 403);
  assert.equal((await call('/players/102/activity-summary', parent)).status, 403);
  const visiblePlayer = await call('/players/102', secretary);
  assert.equal(visiblePlayer.status, 200, JSON.stringify(visiblePlayer.data));
  const ownPlayer = await call('/parent/player-card', parent);
  assert.equal(ownPlayer.status, 200, JSON.stringify(ownPlayer.data));
  assert.equal((await call('/players/201', secretary)).status, 404);
  assert.equal((await call('/boards', parent)).status, 403);
  assert.equal((await call('/boards/1', secretary)).status, 403);
  assert.equal((await call('/boards', coach)).status, 200);
  assert.equal((await call('/registrations', parent)).status, 403);
  assert.equal((await write('/registrations', 'POST', { playerId: 101 }, coach)).status, 403);
  assert.equal((await write('/registrations', 'POST', { playerId: 201 })).status, 404);
  const created = await write('/registrations', 'POST', { playerId: 101 });
  assert.equal(created.status, 201, await created.clone().text());
  const { id } = await created.json();
  assert.equal((await write(`/registrations/${id}`, 'PATCH', { status: 'pending' }, parent)).status, 403);
  assert.equal((await write(`/registrations/${id}`, 'PATCH', { status: 'pending' }, { ...secretary, 'x-club': '2' })).status, 404);
  assert.equal((await write(`/registrations/${id}`, 'PATCH', { status: 'pending' })).status, 200);
  assert.equal((await write(`/registrations/${id}`, 'DELETE', undefined)).status, 204);

  const password = 'Synthetic-password-1';
  const hash = await bcrypt.hash(password, 4);
  await pg.query("INSERT INTO users(id,email,password_hash,first_name,last_name,is_super_admin) VALUES(901,'security@example.test',$1,'Security','Test',true)", [hash]);
  const login = input => write('/auth/login', 'POST', { email: 'security@example.test', password: input });
  assert.equal((await login(hash)).status, 401);
  assert.equal((await login(password)).status, 200);
  for (let attempt = 2; attempt < 20; attempt++) assert.equal((await login('invalid')).status, 401);
  const limited = await login(password);
  assert.equal(limited.status, 429);
  assert.ok(limited.headers.has('retry-after'));

  const env = process.env;
  const originalNodeEnv = env.NODE_ENV;
  const originalSecret = env.SESSION_SECRET;
  try {
    env.NODE_ENV = 'production';
    delete env.SESSION_SECRET;
    assert.throws(() => routes.sessionSecret(), /SESSION_SECRET/);
    env.SESSION_SECRET = 'secret';
    assert.throws(() => routes.sessionSecret(), /SESSION_SECRET/);
    env.SESSION_SECRET = 'synthetic-only-configured-secret';
    assert.equal(routes.sessionSecret(), env.SESSION_SECRET);
  } finally {
    if (originalNodeEnv === undefined) delete env.NODE_ENV; else env.NODE_ENV = originalNodeEnv;
    if (originalSecret === undefined) delete env.SESSION_SECRET; else env.SESSION_SECRET = originalSecret;
  }
  console.log('PASS first-phase access, club isolation, login and production session configuration');
};
