'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AudioQueue, getConfig } = require('../index');
const auth = { REBROADCAST_AUTHORIZED: 'yes', KICK_STREAM_URL: 'rtmps://example.test:443/app', KICK_STREAM_KEY: 'secret' };
test('requires affirmative rebroadcast authorization', () => {
  assert.throws(() => getConfig({}, false), /disabled/);
});
test('preview never uses live stream settings', () => {
  const config = getConfig({}, true);
  assert.equal(config.radio, null);
  assert.match(config.destination, /preview\.flv$/);
});
test('valid config builds destination and reads host port', () => {
  const config = getConfig({ ...auth, SERVER_PORT: '12345' }, false);
  assert.equal(config.destination, 'rtmps://example.test:443/app/secret');
  assert.equal(config.port, 12345);
});
test('reject unsafe or repeated key and unsupported URL', () => {
  assert.throws(() => getConfig({ ...auth, KICK_STREAM_KEY: 'bad/key' }, false));
  assert.throws(() => getConfig({ ...auth, KICK_STREAM_URL: 'https://example.test' }, false));
  assert.throws(() => getConfig({ ...auth, KICK_STREAM_URL: 'rtmps://example.test/app/secret' }, false));
});
test('audio queue buffers complete frames, clears, bounds memory', () => {
  const q = new AudioQueue();
  q.push(Buffer.alloc(10, 3));
  assert.equal(q.take(11), null);
  assert.equal(q.take(10)[0], 3);
  q.push(Buffer.alloc(1000000, 1));
  assert.ok(q.length <= 384000);
  q.clear();
  assert.equal(q.length, 0);
});
