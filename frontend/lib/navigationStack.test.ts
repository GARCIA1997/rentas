import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canGoBack, markPop, markPopState, markReplace, trackNavigation } from './navigationStack.ts';

test('distingue abrir, volver, deslizar y reemplazar, y lleva la profundidad', () => {
  assert.equal(trackNavigation('/tenants'), null);
  assert.equal(canGoBack(), false);

  assert.equal(trackNavigation('/tenants/1/profile'), 'push');
  assert.equal(canGoBack(), true);

  // Volver con el botón: markPop llega antes que el popstate que provoca router.back().
  markPop();
  markPopState('/tenants');
  assert.equal(trackNavigation('/tenants'), 'pop');
  assert.equal(canGoBack(), false);

  trackNavigation('/tenants/1/profile');
  markPopState('/tenants');
  assert.equal(trackNavigation('/tenants'), 'swipe');
  assert.equal(canGoBack(), false);

  trackNavigation('/tenants/new');
  markReplace();
  assert.equal(trackNavigation('/tenants/2/profile'), 'replace');
  assert.equal(canGoBack(), true);
});

test('un popstate en la misma pantalla no afecta a la siguiente navegación', () => {
  trackNavigation('/profile');
  markPopState('/profile');
  assert.equal(trackNavigation('/settings'), 'push');
});
