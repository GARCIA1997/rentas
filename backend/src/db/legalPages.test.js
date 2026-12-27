import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RULES_VERSION } from './legalPages.js';

const frontendVersion = new URL('../../../frontend/lib/legal/version.ts', import.meta.url);

// Dentro de la imagen del backend no está el frontend; en CI y en el repo sí.
test('el contrato cita la misma versión de las reglas que publica el frontend', { skip: !fs.existsSync(frontendVersion) }, () => {
  assert.ok(fs.readFileSync(frontendVersion, 'utf8').includes(`'${RULES_VERSION}'`));
});
