/**
 * Work written down to be done behind the answer: finished once, carried on
 * where it was cut short, tried again when it fails, and given up in the end.
 */
import assert from 'node:assert/strict';
import { useFixtures } from './fixtures.mjs';

await useFixtures();
const api = new URL('../api/dist/api/src/', import.meta.url);
const { getRepository } = await import(new URL('data/index.js', api));
const { runDueJobs, runLater } = await import(new URL('jobs.js', api));
const { JOBS } = await import(new URL('job-kinds.js', api));
const repository = await getRepository();

let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`  ok  ${name}`); };
const waiting = () => repository.listSiteContentRange('job-', 'job.');
const settled = async () => { for (let n = 0; n < 200 && (await waiting()).some((row) => row.data.heldUntil > Date.now() || row.data.tries === 0); n += 1) await new Promise((done) => { setTimeout(done, 5); }); };
const MIN = 60_000;

await check('a job starts at once, behind the answer, and leaves nothing behind', async () => {
  let done = 0;
  JOBS.plain = async (_, data) => { await new Promise((next) => { setTimeout(next, 20); }); done += data.by; return null; };
  await runLater(repository, 'plain', { by: 3 });
  assert.equal(done, 0, 'whoever asked is not kept waiting');
  assert.equal((await waiting()).length, 1, 'and it is already written down');
  assert.equal(await runDueJobs(repository), 0, 'the clock leaves alone what somebody is doing');
  await settled();
  assert.equal(done, 3);
  assert.equal((await waiting()).length, 0);
});

await check('one that fails is tried again later, from the part it had reached', async () => {
  const seen = [];
  let broken = true;
  JOBS.parts = async (_, data) => {
    if (data.left.length === 2 && broken) throw new Error('the service is down');
    seen.push(data.left[0]);
    return data.left.length > 1 ? { left: data.left.slice(1) } : null;
  };
  await runLater(repository, 'parts', { left: ['a', 'b', 'c'] });
  await settled();
  assert.deepEqual(seen, ['a']);
  assert.equal(await runDueJobs(repository), 0, 'not before its wait is over');
  broken = false;
  assert.equal(await runDueJobs(repository, Date.now() + 6 * MIN), 1);
  assert.deepEqual(seen, ['a', 'b', 'c'], 'nobody is told twice');
  assert.equal((await waiting()).length, 0);
});

await check('one whose instance was put away is finished by the clock', async () => {
  let done = 0;
  JOBS.lost = async () => { done += 1; return null; };
  const now = new Date().toISOString();
  const row = (heldUntil) => ({ id: 'job-lost', data: { kind: 'lost', data: {}, tries: 0, dueAt: Date.now() - 5 * MIN, heldUntil }, updatedBy: null, createdAt: now, updatedAt: now });
  await repository.saveSiteContent(row(Date.now() + MIN));
  assert.equal(await runDueJobs(repository), 0);
  await repository.saveSiteContent(row(Date.now() - 1));
  assert.deepEqual((await Promise.all([runDueJobs(repository), runDueJobs(repository)])).sort(), [0, 1], 'by one of two clocks');
  assert.equal(done, 1);
});

await check('one that never works is given up, and says so', async () => {
  let goes = 0;
  JOBS.hopeless = async () => { goes += 1; throw new Error('never'); };
  await runLater(repository, 'hopeless', {});
  await settled();
  let at = Date.now();
  for (let n = 0; n < 10; n += 1) { at += 13 * 60 * MIN; await runDueJobs(repository, at); }
  assert.equal(goes, 6);
  assert.equal((await waiting()).length, 0);
});

await check('an announcement reaches every follower once, however many there are', async () => {
  const audience = Array.from({ length: 250 }, (_, n) => `usr_fan_${n}`);
  await runLater(repository, 'announcement', { shop: 'Arjun Collects', channelId: 'usr_x', body: 'Friday', link: '/social', audience });
  await settled();
  for (const id of audience) {
    const told = await repository.listNotifications(id, 10);
    assert.equal(told.length, 1, id);
    assert.equal(told[0].title, 'Arjun Collects posted an announcement');
    assert.equal(told[0].count, 1);
  }
  assert.equal((await waiting()).length, 0);
});

console.log(`\n${passed} job checks passed.`);
