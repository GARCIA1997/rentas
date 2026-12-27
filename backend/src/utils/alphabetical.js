// Se ordena aquí y no con ORDER BY: la intercalación de Postgres depende de la imagen, y Prisma no
// permite elegirla. `numeric` pone "Casa 2" antes que "Casa 10".
const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

/** Orden alfabético en español: ignora mayúsculas y acentos, y la Ñ va después de la N. */
export const sortAlphabetically = (items, key) => [...items].sort((a, b) => collator.compare(a[key], b[key]));
