const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const source = fs.readFileSync('artifacts/api-server/src/lib/administrative-technical-access.ts', 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const access = { exports: {} };
new Function('exports', compiled)(access.exports);
const { restrictAdministrativeTechnicalApi } = access.exports;
function status(role, path, method = 'GET') {
  let result;
  const res = { status(code) { result = code; return this; }, json() {} };
  restrictAdministrativeTechnicalApi({ session: { role }, path, method }, res, () => { result = 200; });
  return result;
}
const blocked = [
  ['/training-sessions'], ['/training-sessions/22/planning', 'PUT'], ['/training-rosters/1'],
  ['/exercises/1'], ['/boards'], ['/attendance-register'], ['/attendance/1', 'PATCH'],
  ['/member-services/attendance'], ['/championships/lnd/sync', 'POST'],
  ['/championship-fixtures/1/result', 'PATCH'], ['/callups/1', 'DELETE'],
  ['/matches/1/callups/pdf'], ['/matches/1/plan', 'PUT'], ['/matches/1/tournament-day'],
  ['/matches/1', 'PATCH'], ['/shared-tournaments'], ['/tournament-ai/parse', 'POST'],
  ['/training-calendar-overrides/closure', 'POST'], ['/teams/1/training-program', 'PUT'],
  ['/players/1/activity-summary'], ['/MATCHES/1/CALLUPS/'],
];
for (const [path, method] of blocked) {
  assert.equal(status('admin', path, method), 403, path);
  for (const role of ['presidente', 'director', 'technical_director', 'sporting_director', 'coach', 'secretary', 'team_manager', 'parent']) {
    assert.equal(status(role, path, method), 200, `${role}: ${path}`);
  }
}
for (const path of ['/matches', '/training-calendar-overrides', '/teams', '/players', '/secretary/payments', '/member-services/compensations', '/calendar-extra-events', '/dashboard/stats']) {
  assert.equal(status('admin', path), 200, path);
}
console.log('Administrative API permissions: all checks passed');
