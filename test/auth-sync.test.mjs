// Spustenie: node --import ./test/register.mjs --test test/*.test.mjs
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fake as firestore } from './mocks/firebase-firestore.mjs';
import { fake as auth } from './mocks/firebase-auth.mjs';
import { initAuth, manualSync, waitForCloudData } from '../js/auth.js';
import { state } from '../js/state.js';

const user = { uid: 'u1', email: 'test@example.com' };

initAuth();
console.error = () => {}; // očakávané chyby načítania nezahlcujú výstup

let started = false;
beforeEach(async () => {
    // Odhlásiť, aby každý test začínal od prvého načítania. Pred prvým testom
    // nie: štartovací promise (waitForCloudData) sa rieši len raz za beh appky.
    if (started) await auth.listener(null);
    started = true;
    firestore.reset();
    state.tasks = [];
});

test('zlyhané prvé čítanie neprepíše cloud lokálnymi úlohami', async () => {
    state.tasks = [{ text: 'lokálna úloha', done: false }];
    firestore.getDoc = async () => { throw new Error('offline'); };

    await auth.listener(user);

    assert.equal(await waitForCloudData(), false);
    assert.deepEqual(await manualSync(), {
        success: false,
        message: 'Cloud data not loaded yet. Try again in a moment.'
    });
    const retry = await manualSync({ retryLoad: true });
    assert.equal(retry.success, false);
    assert.equal(firestore.writes.length, 0, 'setDoc sa nesmie zavolať');
    assert.equal(firestore.snapshotListeners, 0, 'listener nesmie bežať (pri chýbajúcom dokumente by zapisoval)');
});

test('sync po neskoršom úspešnom načítaní zapíše až zladené dáta', async () => {
    firestore.getDoc = async () => { throw new Error('offline'); };
    await auth.listener(user);
    assert.equal(firestore.writes.length, 0);

    const cloud = { tasks: [{ text: 'z cloudu', done: false }], memos: [], archive: [], totalCompleted: 3 };
    firestore.getDoc = async () => ({ exists: () => true, data: () => cloud });

    const result = await manualSync({ retryLoad: true });

    assert.equal(result.success, true);
    assert.equal(firestore.writes.length, 1);
    assert.deepEqual(firestore.writes[0].data.tasks, cloud.tasks);
    assert.equal(firestore.writes[0].data.totalCompleted, 3);
    assert.equal(firestore.snapshotListeners, 1);
});

test('po úspešnom prvom načítaní sync zapisuje', async () => {
    await auth.listener(user);
    assert.equal(firestore.snapshotListeners, 1);

    const result = await manualSync();

    assert.equal(result.success, true);
    assert.equal(firestore.writes.length, 1);
    assert.equal(firestore.writes[0].path, 'users/u1');
});
