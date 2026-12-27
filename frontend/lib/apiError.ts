interface ErrorBody {
  error?: string;
  /** Campo al que corresponde `error`, cuando el servidor lo sabe. */
  field?: string;
  /** Formato de express-validator. */
  errors?: { path?: string; msg?: string }[];
}

/** Error del servidor; `fields` dice qué campo del formulario marcar. */
export class ApiError extends Error {
  readonly fields: Record<string, string>;

  constructor(body: ErrorBody, fallback: string) {
    const list = body.errors ?? [];
    super(body.error || list[0]?.msg || fallback);
    this.name = 'ApiError';
    this.fields = {};
    if (body.field && body.error) this.fields[body.field] = body.error;
    for (const { path, msg } of list) {
      if (path && msg) this.fields[path] ??= msg;
    }
  }
}
