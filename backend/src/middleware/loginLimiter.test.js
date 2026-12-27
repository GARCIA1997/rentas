import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createLoginLimiter } from './loginLimiter.js';

const attempt = (limiter, { phone = '3120000000', ip = '1.1.1.1', result = 401 } = {}) => {
  const res = new EventEmitter();
  let blocked = false;
  res.setHeader = () => {};
  res.status = (code) => {
    res.statusCode = code;
    return { json: () => { blocked = true; } };
  };
  limiter({ ip, body: { phone } }, res, () => {
    res.statusCode = result;
    res.emit('finish');
  });
  return blocked;
};

test('bloquea al sexto intento fallido y se libera al vencer la ventana', () => {
  let time = 0;
  const limiter = createLoginLimiter({ now: () => time });
  for (let i = 0; i < 5; i += 1) assert.equal(attempt(limiter), false);
  assert.equal(attempt(limiter), true);
  time = 15 * 60 * 1000;
  assert.equal(attempt(limiter), false);
});

test('un acceso correcto reinicia la cuenta', () => {
  const limiter = createLoginLimiter();
  for (let i = 0; i < 4; i += 1) attempt(limiter);
  attempt(limiter, { result: 200 });
  for (let i = 0; i < 5; i += 1) assert.equal(attempt(limiter), false);
});

test('el bloqueo de una cuenta no afecta a otra ni a otra IP', () => {
  const limiter = createLoginLimiter();
  for (let i = 0; i < 5; i += 1) attempt(limiter);
  assert.equal(attempt(limiter, { phone: '3121111111' }), false);
  assert.equal(attempt(limiter, { ip: '2.2.2.2' }), false);
});
