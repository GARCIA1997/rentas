// Textos legales publicados en el frontend (/legal/*) que el contrato cita.
//
// Cada contrato cita la versión de las Reglas Generales vigente al generarse, así que una
// versión publicada no se edita: se agrega otra en frontend/lib/legal/ y se cambia aquí.
// Una prueba comprueba que las dos partes nombren la misma.
export const RULES_VERSION = '2026-12-27';

const baseUrl = () => (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');

export const appUrl = (path) => `${baseUrl()}${path}`;

/** Portada pública con las reglas, el aviso de privacidad y los términos: el único enlace que se comparte. */
export const legalUrl = () => appUrl('/legal');
