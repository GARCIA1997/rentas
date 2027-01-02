# KsaRed — contexto del proyecto

Este archivo es el mapa completo del repo para cualquier sesión de Claude Code que trabaje aquí:
qué es, cómo está armado, y las decisiones que no son obvias leyendo un archivo suelto. Léelo
antes de tocar código que no conozcas.

## Qué es

**KsaRed** es una PWA de gestión de rentas para un administrador de propiedades en México
(Coahuayana de Hidalgo, Michoacán y Villa de Álvarez, Colima — son las dos únicas ciudades que
el sistema acepta hoy, ver `frontend/lib/api.ts:VALID_CITIES`). Cubre el ciclo completo:

1. Alta de propiedades e inquilinos (perfiles separados — ver más abajo por qué).
2. Creación de contratos de arrendamiento con generación automática del calendario de pagos.
3. Generación de PDFs de contrato con fundamento legal real (ver sección Marco Legal) y de
   recibos de pago.
4. Registro de pagos, cobro de renta, seguimiento de vencidos.
5. Renovación manual de contratos con sugerencia de aumento de renta.
6. Portal del inquilino: cada inquilino con cuenta ve su contrato, su historial de pagos y
   descarga sus propios recibos/contrato.
7. Avisos automáticos al inquilino por WhatsApp (recibos, recordatorios, contratos, reportes)
   con un worker aparte — ver "WhatsApp". Los botones que abren `wa.me` siguen como envío a mano.

Hay un solo rol administrador de facto (`ADMIN`) más los inquilinos (`INQUILINO`); no hay
multi-tenancy entre distintos administradores/dueños de propiedades.

## Stack

| Capa | Tecnología |
|---|---|
| Frontend | Next.js 16 (App Router), React, TypeScript, Tailwind CSS v4 |
| Backend | Node.js (ESM, `"type": "module"`), Express |
| ORM / DB | Prisma 5 + PostgreSQL 16 |
| PDFs | Puppeteer (Chromium del sistema en Alpine, no el bundle de Puppeteer) |
| Auth | JWT (access 30 días + refresh 7 días), passwords con bcryptjs |
| Contenedores | Docker Compose (postgres + backend + frontend) |
| CI/CD | GitHub Actions — `ci.yml` (verificación) + `deploy.yml` (build in-situ y despliegue por SSH) |

No hay framework de testing externo: el backend usa el test runner nativo de Node
(`node --test`), sin Jest ni Vitest.

## Estructura del repo

```
rentas/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma          # fuente de verdad del modelo de datos
│   │   └── migrations/            # una carpeta por migración, nunca se editan a mano
│   ├── src/
│   │   ├── index.js                # entrypoint Express; sólo escucha si es el entrypoint real
│   │   │                            # (pathToFileURL check — permite importar `app` en tests)
│   │   ├── routes/                 # un archivo por recurso, mapea verbo+path → controller
│   │   ├── controllers/            # valida input (express-validator) y llama al service
│   │   ├── services/                # toda la lógica de negocio y las queries de Prisma viven aquí
│   │   ├── middleware/              # authenticateJWT, requireAdmin, requireTenant, errorHandler
│   │   ├── db/
│   │   │   ├── seed.js              # datos iniciales — credenciales del admin por env vars
│   │   │   ├── contractTemplates.js # las 4 plantillas HTML de contrato (ver Contratos)
│   │   │   └── legalFramework.js    # fundamento legal por jurisdicción (ver Marco Legal)
│   │   ├── utils/rentCalculation.js # sugerencia de renta, elegibilidad de renovación
│   │   └── assets/icon.png          # logo embebido como data-URI en los PDFs
│   ├── scripts/
│   │   ├── smoke-test.js            # integración end-to-end contra Postgres real (usa `app`)
│   │   ├── audit-contract-templates.js  # detecta/corrige contratos con plantilla equivocada
│   │   ├── preview-contract-pdf.js  # genera PDFs de muestra de cada plantilla y estado
│   │   └── preview-documents.js     # lo mismo con recibos, acta, liquidación y avisos
│   └── src/**/*.test.js             # unit tests junto al código que prueban
│
├── frontend/
│   ├── app/
│   │   ├── (app)/                   # route group: todo lo detrás de login vive aquí
│   │   │   ├── layout.tsx           # ProtectedRoute + AppShell centralizados
│   │   │   ├── dashboard/           # KPIs admin / resumen de pagos del inquilino
│   │   │   ├── properties/          # listado + [id] perfil de propiedad
│   │   │   ├── tenants/             # listado + [id]/profile
│   │   │   ├── contracts/           # listado + [id] detalle + [id]/renew + new (wizard)
│   │   │   ├── payments/            # listado con segmentos (vencidos/próximos/pagados)
│   │   │   ├── profile/             # perfil del inquilino (portal): tabs Perfil/Reportes,
│   │   │   │   └── reports/[id]/    #   conversación de un reporte (lado inquilino)
│   │   │   ├── tenants/[id]/reports/[reportId]/  # misma conversación, lado admin
│   │   │   ├── settings/            # representantes + tema + perfil admin
│   │   │   │   └── reports/         #   inbox global de reportes (todos los tenants)
│   │   │   └── reports/             # reportes financieros del admin — sin relación con
│   │   │                            #   los reportes de mantenimiento de arriba, mismo
│   │   │                            #   nombre por coincidencia de dominio
│   │   ├── login/, register/, reset-password/  # fuera del route group, sin AppShell
│   │   ├── firmar/                  # firma electrónica del inquilino, pública (ver Firma electrónica)
│   │   └── globals.css              # design tokens claro/oscuro + materiales (ver Colorimetría)
│   ├── components/                  # AppShell, Modal, TenantFormModal, ToastProvider, icons…
│   │   ├── ios/                     # barra, campos y controles (ver Colorimetría)
│   │   └── ReportConversation.tsx   # chat compartido tenant/admin (ver Reportes de mantenimiento)
│   ├── lib/
│   │   ├── api.ts                   # ÚNICO punto de contacto con el backend — todo tipado aquí
│   │   ├── authContext.tsx          # User type vive aquí; login/logout/refresh
│   │   ├── navigationStack.ts       # profundidad de pantallas, para que atrás haga pop
│   │   ├── themeContext.tsx         # claro/oscuro/sistema, persistido en localStorage
│   │   └── formatDate.ts
│   ├── hooks/
│   │   ├── useAuth.ts
│   │   ├── useAppNavigation.ts      # goBack / finishTo
│   │   └── usePushNotifications.ts  # registra el service worker, suscribe/desuscribe Web Push
│   └── public/sw.js                 # service worker: push + notificationclick (deep-link)
│
├── backup/                           # respaldo cifrado fuera del VPS (ver Respaldos)
│
├── docker-compose.yml                # dev: bind mounts + hot reload en los tres servicios
├── docker-compose.prod.yml           # prod: build real, sin bind mounts, puertos en 127.0.0.1
├── .github/workflows/
│   ├── ci.yml                       # lint + tests + Postgres real + smoke test + build de imágenes
│   └── deploy.yml                    # SSH al VPS, build in-situ y despliegue — se salta limpio
│                                      # si faltan secretos, no falla en rojo
└── .env.example                      # variables de entorno documentadas, valores dummy
```

## Cómo correrlo local

```bash
cp .env.example .env    # ajustar si hace falta; los defaults ya sirven para Docker Compose
docker compose up -d
docker compose exec backend npx prisma migrate deploy
docker compose exec backend npm run db:seed
```

Backend en `:4000`, frontend en `:3000`, Postgres expuesto en `:5442` (host) → `5432` (contenedor).
El `SEED_ADMIN_PASSWORD`/`SEED_ADMIN_PHONE` los define quien despliega — sin ellos, el seed usa
una contraseña de desarrollo conocida y avisa por consola. **El repo es público: nunca commitear
credenciales reales.**

Comandos backend relevantes (`backend/package.json`):
- `npm run dev` — servidor con `--watch`
- `npm test` / `npm run test:ci` — unit tests (`node --test "src/**/*.test.js"`)
- `npm run test:smoke` — integración contra una base ya migrada y sembrada
- `npm run test:signature` — firma electrónica completa (ver "Firma electrónica")
- `npm run lint` / `npm run lint:fix`
- `npm run db:templates` — actualiza en la base sólo las plantillas de contrato
- `npm run db:seed`, `prisma:migrate`, `prisma:studio`

Frontend: `npm run dev`, `npm run build`, `npm run lint`, `npx tsc --noEmit`.

## Modelo de datos — decisiones que no son obvias

- **`Tenant` no tiene `propertyId`.** Un inquilino es sólo un perfil de persona. Qué propiedad
  ocupa, desde cuándo y en qué términos vive enteramente en `Contract` (`tenantId` +
  `propertyId` + `startDate`). Esto permite que un mismo inquilino tenga contratos históricos
  en distintas propiedades sin relación directa Tenant→Property.
- **`Contract.durationMonths` + `paymentDay`, no sólo `startDate`/`endDate`.** `endDate` existe
  por compatibilidad pero se deriva de `startDate + durationMonths`. El calendario de pagos se
  genera completo al firmar el contrato (`markAsSigned`), no pago por pago a mano.
- **`Contract.templateUsed` es `String` NOT NULL** (migración `make_template_required`, agosto
  2026). Antes era nullable y eso permitió contratos sin plantilla que no podían generar PDF ni
  renovarse — ver `backend/src/services/CONTRACT_RENEWAL_CHECKLIST.md` para el post-mortem
  completo y la lista de campos que deben/no deben heredarse en una renovación.
- **`ContractTemplate.propertyType`** (`HOUSE` | `LOCAL` | `null`) evita que un local comercial
  reciba el clausulado de casa habitación (o viceversa) — pasó en producción antes de agregar
  esta validación. `resolveTemplateForProperty()` en `contractService.js` la hace cumplir al
  crear y al renovar; `scripts/audit-contract-templates.js [--fix]` audita/corrige lo existente.
- **El historial de cobros no se borra en cascada.** `Contract` y `RentPayment` usan
  `onDelete: Restrict` hacia propiedad, inquilino y contrato. Se puede **archivar** (`archivedAt`:
  sale de listas y selectores, sin contrato abierto) o eliminar con todo su historial, sólo por
  `deletionService.js` — ver "Eliminar inquilinos, contratos y pagos". Una propiedad con contratos o
  gastos sólo se archiva.
- **La firma toma un candado** sobre la propiedad y el contrato (`lockForSigning`), así dos
  toques no duplican el calendario, y rechaza empalmes con otro contrato activo
  (`utils/contractOverlap.js`). `@@unique([contractId, paymentType, paymentNumber])` lo refuerza.
- **`Contract.previousContractId`** enlaza una renovación con el contrato del que viene
  (auto-relación `ContractRenewal`). Una renovación es un contrato nuevo en `DRAFT`, no una
  edición del anterior.
- **Todos los montos son `Decimal(12,2)`** — nunca `Float`, por precisión en dinero. Llegan al
  frontend como `string` (así serializa Prisma `Decimal` a JSON); convertir con `Number()`
  antes de operar o formatear.
- **`RegistrationInvite`** es el único camino para crear una cuenta — ver sección
  "Alta de cuentas" más abajo. `token` es de un solo uso (`usedAt`) y vence
  (`expiresAt`, 7 días); `tenantId` sólo aplica a invitaciones de `INQUILINO`.
- **`MaintenanceReport` es el asunto de una conversación, no el mensaje completo.** El texto
  inicial vive en `description`; todo lo posterior (de cualquiera de las dos partes) va en
  `ReportMessage[]`. `senderId` en `ReportMessage` apunta a `User.id` (admin o el `User` ligado
  al `Tenant`) — no hay un campo "role" propio en el mensaje, el rol se resuelve al leer vía la
  relación a `User`. Ver la sección "Reportes de mantenimiento" más abajo.
- **`PushSubscription` es 1:N con `User`**, no 1:1 — un mismo usuario puede tener varias
  suscripciones activas (un navegador/dispositivo por suscripción). `endpoint` es único a nivel
  de tabla porque es el identificador real de esa suscripción ante el navegador/push service.
- **`RentPayment.upcomingReminderSentAt`/`dueReminderSentAt`/`overdueReminderSentAt`** son la marca de "ya se
  avisó" del cron de recordatorios de pago (ver sección "Recordatorios de pago" más abajo) —
  sin ellos, cada corrida diaria reenviaría el mismo push. No confundir con `status`, que sólo
  se recalcula al escribir el registro.

## Autenticación y autorización

- JWT firmado con `JWT_SECRET` (access, 30 días) y `JWT_REFRESH_SECRET` (refresh, 7 días).
  Access token viaje en `Authorization: Bearer <token>`; no hay cookies httpOnly, el frontend
  guarda `accessToken`/`user` en `localStorage` (`authContext.tsx`).
- `middleware/auth.js`: `authenticateJWT` decodifica y setea `req.user`; `requireAdmin` exige
  `role === 'ADMIN'`; `requireTenant` acepta ambos roles (nombre engañoso — en realidad es "estás
  logueado", casi todo lo usa así de facto vía `authenticateJWT` en `/api/me/*`).
- **Cada petición consulta al usuario en la base.** El token lleva `sessionVersion` y deja de servir
  si ya no coincide con `User.sessionVersion` o si la cuenta está `INACTIVE`. Cambiar la contraseña
  o quitar el acceso sube la versión y cierra las demás sesiones al instante.
- **Contraseña olvidada**: el administrador crea un enlace desde el perfil del inquilino
  (`/reset-password?token=`, un solo uso, 24 h; en la base sólo está su hash). Si el que se queda
  fuera es un administrador: `docker compose ... exec backend npm run password-reset -- <teléfono>`.
- Casi todas las rutas admin llevan `router.use(authenticateJWT, requireAdmin)` al inicio del
  archivo — mirar el `router.use` antes de asumir que un endpoint es público.

### Alta de cuentas: sólo por invitación, no hay registro público

`POST /api/auth/register` **no existe** (se quitó agosto 2026, ver más abajo). La única forma
de crear una cuenta es aceptando una invitación:

- Un admin genera una invitación (`POST /api/invites`, requiere sesión de admin):
  `{ role: 'ADMIN' }` o `{ role: 'INQUILINO', tenantId }` — para inquilinos, el `Tenant` ya
  debe existir (dado de alta antes por el admin) y no tener `userId` todavía.
- El link (`{FRONTEND_URL}/register?token=...`) lo comparte el admin por fuera de la app
  (WhatsApp, lo que sea). `GET /api/invites/:token` es público y sólo devuelve lo necesario
  para pintar la pantalla: el rol, y si es de inquilino, `tenant.fullName`/`tenant.phone` de
  solo lectura — nunca datos sensibles adicionales.
- `POST /api/invites/:token/accept` (público) consume el token — de un solo uso, vence a los
  7 días (`RegistrationInvite.expiresAt`). Para invitación de inquilino sólo pide **contraseña**
  (nombre y teléfono ya vienen del `Tenant`); para invitación de admin pide los datos completos.
  El `Tenant.userId` se liga **por id explícito** desde la invitación, no por coincidencia de
  teléfono como antes — elimina el caso raro de que dos registros compartieran teléfono.
- **Por qué se quitó el registro público**: se consideró hacer que el registro público creara
  cuentas `ADMIN` directamente (para simplificar el alta del propio admin en el primer deploy) —
  eso habría dejado acceso total de administrador a cualquiera que encontrara la URL, sin
  invitación. En vez de eso se rediseñó todo el flujo hacia invitaciones de un solo uso, que de
  paso cierra también el registro abierto de `INQUILINO` que existía antes. Decisión de
  seguridad deliberada, agosto 2026 — nunca reintroducir un endpoint de registro sin invitación.

## Rutas del API (todas bajo `/api`)

```
POST   /auth/login | /auth/refresh | /auth/logout

POST   /invites                    ← requiere sesión de admin
GET    /invites/:token             ← público
POST   /invites/:token/accept      ← público, consume el token

GET    /properties | /properties/:id | /properties/:id/detail
POST   /properties            PUT /properties/:id            DELETE /properties/:id

GET    /tenants | /tenants/:id
POST   /tenants                PUT /tenants/:id               DELETE /tenants/:id
GET    /tenants/:id/reports        ← reportes de ese inquilino, para el admin (vía perfil)

GET    /representatives | /representatives/:id
POST   /representatives        PUT /representatives/:id       DELETE /representatives/:id

GET    /contract-templates

GET    /contracts/renewal-alerts   ← DEBE ir antes de /contracts/:id (colisión de rutas)
GET    /contracts | /contracts/:id
POST   /contracts/legal-check      ← avisos legales de un contrato aún sin crear
POST   /contracts              PUT /contracts/:id             DELETE /contracts/:id
POST   /contracts/:id/generate-pdf     GET /contracts/:id/pdf
POST   /contracts/:id/mark-signed
POST   /contracts/:id/cancel
POST   /contracts/:id/renew

GET|POST|DELETE /contracts/:id/signature              ← firma electrónica: estado, enviar y cancelar
POST   /contracts/:id/signature/resend   GET /contracts/:id/signature/document
GET    /signatures/:token | /signatures/:token/document     ← públicos: el token es la credencial
POST   /signatures/:token/code           POST /signatures/:token   ← pide el código | firma con él

GET    /contracts/:id/transfer           ← cambio de propiedad sin firmar: qué pasa con el anterior

GET    /contracts/:id/records            ← copia firmada y actas (la renovación hereda la entrega)
GET    /contracts/:id/signed-copy        POST /contracts/:id/signed-copy   ← un PDF o fotos de hojas
POST   /contracts/:id/handovers          ← { type: ENTREGA | DEVOLUCION }
GET|POST|DELETE /contracts/:id/deposit-settlement     ← cuentas, liquidar y deshacer
POST|DELETE     /contracts/:id/deposit-settlement/refund   ← dinero ya devuelto
GET    /contracts/:id/deposit-settlement/pdf   (inquilino: /me/contracts/:id/deposit-settlement/pdf)
GET    /handovers/:id | /handovers/:id/pdf      PUT|DELETE /handovers/:id
POST   /handovers/:id/photos | /handovers/:id/close
GET    /handovers/photos/:photoId/file[?thumb]  DELETE /handovers/photos/:photoId

GET    /{tenants,contracts,rent-payments}/:id/deletion   ← qué se borraría y qué lo impide
       (su DELETE lleva { confirmation: <nombre del inquilino> } si hay historial)

GET    /rent-payments | /rent-payments/:id
GET    /rent-payments/filter/overdue | /rent-payments/filter/upcoming
GET    /rent-payments/export/csv
POST   /rent-payments          PUT /rent-payments/:id         DELETE /rent-payments/:id
POST   /rent-payments/:id/mark-paid
POST   /rent-payments/:id/transactions     ← registra un abono
DELETE /rent-payments/:id/transactions[/:transactionId]  ← revierte todos, o uno
POST   /rent-payments/:id/late-fee         ← crea el cobro del recargo
GET    /payment-proofs | /payment-proofs/:id/file
POST   /payment-proofs/:id/approve | /payment-proofs/:id/reject
GET    /expenses?propertyId=&from=         POST /expenses   PUT|DELETE /expenses/:id
POST   /me/payments/:id/proofs             ← el inquilino envía su comprobante (multipart)
GET    /rent-payments/:id/receipt

GET    /dashboard/stats | /dashboard/income | /dashboard/payment-stats

GET    /me/tenant | /me/contracts | /me/payments | /me/settings
PUT    /me/settings
GET    /me/contracts/:id/pdf | /me/payments/:id/receipt
GET    /me/contracts/:id/signed-copy | /me/handovers/:id/pdf   ← el acta, sólo si está cerrada

POST   /me/reports                 ← inquilino reporta una incidencia (crea la conversación)
GET    /me/reports                 ← inquilino ve sus propios reportes
GET    /me/reports/:id             ← inquilino ve el detalle/hilo de un reporte propio
POST   /me/reports/:id/messages    ← inquilino responde en el hilo (403 si está CLOSED)
GET    /reports                    ← admin ve todos los reportes (inbox global, todas las propiedades)
GET    /reports/:id                ← admin ve el detalle/hilo de un reporte
POST   /reports/:id/messages       ← admin responde en el hilo (403 si está CLOSED)
PUT    /reports/:id/status         ← admin cambia el estatus (REPORTED/IN_PROGRESS/CLOSED, notifica al inquilino)

PUT    /me/password            ← { currentPassword, newPassword }; responde una sesión nueva
GET    /password-resets/:token     POST /password-resets/:token   ← públicos, un solo uso
POST   /tenants/:id/password-reset     PUT /tenants/:id/access { enabled }
POST   /tenants/:id/archive|unarchive  POST /properties/:id/archive|unarchive
       (GET /tenants y /properties aceptan ?archived=true)
POST   /contracts/:id/stop-renewal
GET    /audit?cursor=              ← bitácora, sólo admin

GET    /me/notifications | /me/notifications/unread-count
PUT    /me/notifications/read-all  ← mismo endpoint para admin e inquilino, cada quien ve las suyas

POST   /me/push-subscriptions      ← guarda una suscripción Web Push del dispositivo actual
DELETE /me/push-subscriptions      ← la da de baja (body: { endpoint })

PUT    /tenants/:id/whatsapp-consent   ← { optIn } — sin esto no se le envía nada

GET    /whatsapp/status        ← todo /whatsapp es sólo admin; incluye el QR (no-store)
POST   /whatsapp/link | /whatsapp/unlink     ← órdenes al worker; link acepta { phone } para código
PUT    /whatsapp/settings      ← { enabled }, interruptor general
POST   /whatsapp/test          ← mensaje al teléfono del propio admin
GET    /whatsapp/messages      POST /whatsapp/messages/:id/retry

GET    /legal/profile          ← público: responsable de los datos personales
PUT    /legal/profile          ← sólo admin

GET    /health                 ← sin auth, usado por el healthcheck de deploy
```

## Contratos: generación de PDF y plantillas

Cuatro plantillas HTML en `backend/src/db/contractTemplates.js`, sembradas por `seed.js`,
renderizadas con reemplazo simple de placeholders `{{variable}}` (`renderTemplate()` en
`pdfService.js` — no es un motor de templates real, es un `.replace` con regex).

**⚠️ El HTML que se renderiza vive en la base de datos (`ContractTemplate.templateContent`),
no se lee del archivo en cada generación.** Editar `contractTemplates.js` no tiene efecto hasta
correr `npm run db:templates`; `deploy.yml` lo hace en cada despliegue, después de migrar. No usar
`db:seed` en producción para eso: también reescribe las propiedades de ejemplo.

**El PDF de un contrato firmado no se regenera** (`generateContractPdf`): se conserva el texto que
se firmó. Todo dato capturado pasa por `escapeHtml` antes de entrar al HTML.

Los datos del tenant que llegan al PDF son los que el `select` de Prisma en
`contractService.js` (`includeRelations.tenant`) decide traer — campos que existen en la
BD pero no están en ese `select` nunca llegan a `buildContractVariables()`, aunque el
tenant los tenga. Ya pasó con `curp`/`address` (capturados por el escaneo del INE desde
hace varias versiones, pero ausentes del `select` hasta que se agregaron explícitamente).

- **`CASA_TEMPLATE`** — casa habitación (`propertyType: 'HOUSE'`).
- **`LOCAL_TEMPLATE`** — local comercial (`propertyType: 'LOCAL'`).
- **`AMUEBLADA_TEMPLATE`** — casa amueblada (`HOUSE` + `isFurnished`). Comparte `houseTemplate()`
  con la de casa, para no corregir dos veces el clausulado. Ver "Casa amueblada".
- **`COAHUAYANA_TEMPLATE`** — versión enriquecida con inventario, reglas de convivencia,
  estacionamiento y testigo (`propertyType: null`, agnóstica — se puede asignar a cualquiera).

Estructura legal: proemio con términos definidos (EL ARRENDADOR / EL ARRENDATARIO / EL INMUEBLE
o EL LOCAL) → sección Declaraciones (I, II, III) → cláusulas numeradas en ordinales (Primera,
Segunda...). `buildContractVariables()` en `pdfService.js` arma las ~30 variables que rellenan
la plantilla: montos formateados en MXN, fechas en español, textos condicionales según si el
agua está incluida, si hay penalización pactada, si el contrato se renueva automático, etc.

**PDF real** se genera con Puppeteer contra Chromium del sistema (no el bundle propio — ver
`PUPPETEER_EXECUTABLE_PATH` en el Dockerfile del backend, necesario porque Alpine + el Chromium
que trae Puppeteer no son compatibles de forma confiable).

Las cláusulas que cambian por entidad o por mobiliario se arman en `services/contractClauses.js`;
lo demás en `buildContractVariables()`.

### Casa amueblada

`Contract.isFurnished` + `inventory` (`[{name, quantity, condition, value, notes}]`) +
`furnitureRent`, que es **parte** de `monthlyRent`, no un cobro extra. En Michoacán la Ley
Inquilinaria (art. 13) pide que los muebles vayan en contrato por separado: el mismo PDF trae dos
instrumentos con sus firmas, y renta y depósito se reparten (`splitFurnitureAmounts`). En Colima es
un contrato con anexo. La plantilla y `isFurnished` deben coincidir (`resolveTemplateForProperty`).

### Marco legal (`backend/src/db/legalFramework.js`)

El arrendamiento es materia **local** en México — lo rige el código civil de cada estado, no el
federal. `resolveJurisdiction(city)` mapea la ciudad de la propiedad a su entidad:

| Ciudad | Entidad | Particularidad |
|---|---|---|
| Coahuayana de Hidalgo | Michoacán de Ocampo | **Ley Inquilinaria** especial para vivienda |
| Villa de Álvarez, Colima | Colima | Sólo Código Civil estatal |

**Fuentes, fechas y qué falta cotejar: encabezado de `legalFramework.js`** (consultadas el 27 de
diciembre de 2026). ⚠️ La Ley Inquilinaria que circula en ordenjuridico.gob.mx es la de 1986 y está
superada: la vigente es la reformada en 2010 y 2016. Reglas de Michoacán para vivienda:
- Depósito: máximo 1 mes (art. 15). Fiador permitido (el art. 16 se derogó).
- Aumento de renta: una vez al año y hasta 10% (art. 4).
- Duración mínima de 1 año, forzosa sólo para el arrendador; el inquilino sale avisando con 2 meses
  ante dos testigos o fedatario (art. 14).
- Rescisión sólo por las causas del art. 31: **dos rentas consecutivas**, no una.
- Registrar el contrato ante la Oficina Rentística es optativo.

`checkStatutoryCompliance()` revisa depósito, duración, aumento y renta de los muebles; el asistente
lo muestra antes de crear (`POST /contracts/legal-check`) y `getContract()` en `legalWarnings`.
Avisa, no bloquea.

**Con renovación automática el contrato sigue mes a mes**, con la misma renta, hasta renovar o avisar
con dos meses (`autoRenewalText`). La cláusula y lo que hace la app se cambian juntas.

**Pendiente:** revisión de un abogado antes de usar los textos en firma real.

### Páginas legales públicas (`/legal`)

Reglas Generales, aviso de privacidad, términos de uso y leyes aplicables, sin sesión. **`/legal` es el
único enlace que se comparte y que cita el contrato**, junto con la versión de las reglas; la portada
enlaza también las versiones anteriores. No quitar `/legal/reglas/<versión>` ni `/legal/privacidad`: los
citan contratos ya generados. `lib/legal/laws.ts` y `legalFramework.js` se cambian juntos.
**Una versión publicada de las reglas no se edita**, se agrega otra en `frontend/lib/legal/rules.ts` y
se cambia `RULES_VERSION` en `lib/legal/version.ts` y en `backend/src/db/legalPages.js` (una prueba
compara las dos). El responsable de los datos vive en
`LegalProfile` y se captura en Ajustes › Datos legales, nunca en el repo, que es público.
**Si la app empieza a guardar o compartir otro dato, el aviso de privacidad cambia en el mismo PR.**

## Escaneo del INE (alta de inquilinos)

`/tenants/new` es un wizard de pantallas dedicadas que captura el frente y el reverso de
la credencial, lee los datos con OCR y prellena el formulario. El teléfono nunca sale del
INE, siempre se captura a mano.

**⚠️ El OCR corre ENTERAMENTE EN EL CLIENTE.** `tesseract.js` procesa el blob recién
capturado en el navegador, *antes* de subir la foto. Esto ya causó una confusión completa:
se agregó preprocesamiento con `sharp` en el backend creyendo que mejoraría la lectura, y
no cambió nada — el OCR ya había terminado cuando la imagen llegaba al servidor.
`backend/src/services/imagePreprocessor.js` **sólo** normaliza la copia que se archiva
(orientación EXIF + resolución acotada), y a propósito **no** altera tonos: esa copia es
el respaldo de la identificación y una versión alterada vale menos como evidencia.

El preprocesamiento que sí determina si se lee algo vive en el frontend:

| Archivo | Responsabilidad |
|---|---|
| `lib/cardFrame.ts` | Geometría del marco guía → ROI. Aparte del componente para poder verificarla numéricamente |
| `lib/imagePreprocess.ts` | Pipeline en canvas: recorte ROI → giro → escalado → gris → contraste → umbral adaptativo |
| `lib/ineOcr.ts` | `IneReader`: sesión del worker de Tesseract y las pasadas (frente, reverso, MRZ) |
| `lib/frameQuality.ts` | Luz, reflejo, movimiento y nitidez del encuadre en vivo (puro) |
| `lib/cardBounds.ts` | Contorno de la credencial para la copia que se guarda (puro) |
| `lib/archiveIne.ts` | Copia del expediente: recortada, derecha y reducida |
| `lib/mrzParser.ts` | MRZ del reverso, formato **TD1** (3 líneas × 30) con dígitos verificadores ICAO |
| `lib/ineParser.ts` | Regex del frente + fusión de fuentes por campo |
| `components/IneCamera.tsx` | Cámara a pantalla completa, marco vertical, linterna |

Decisiones que no son obvias:

- **El marco guía es vertical y la credencial se coloca girada 90°.** Con el teléfono en
  retrato, una credencial de pie ocupa el lado largo del sensor: ~50% más de píxeles por
  milímetro que acostada. El texto de la CURP mide ~2 mm, así que esa diferencia decide si
  el motor puede resolverlo. La imagen se gira de vuelta antes del OCR, y si el puntaje sale
  muy bajo se reintenta con el giro opuesto (por si se giró la credencial al otro lado).
- **El motor carga al abrir la cámara y el frente se lee mientras se toma el reverso.** Hay un solo
  worker, así que las lecturas van en fila: en paralelo se cambiarían los parámetros entre sí.
- **Los giros se prueban hasta que uno se lee**: dos en fotos de la cámara (el marco es vertical) y
  los cuatro en fotos de galería.
- **La cámara dispara sola** tras cuatro cuadros buenos seguidos; al repetir una foto queda en
  manual. La nitidez se mide a 1280 px de alto, para que el umbral no dependa de la cámara. Los
  umbrales de `frameQuality.ts` se calibraron con imágenes sintéticas, no con credenciales reales.
- **La copia que se guarda se recorta aparte de la lectura.** El OCR usa la captura original;
  `archiveIne` busca después las cuatro orillas y gira la imagen según el giro que se leyó. Si hay
  duda no recorta: guarda lo que se vio en pantalla, o la foto completa si es de galería. No
  relajar los umbrales de `cardBounds.ts` sin probar que no se corten datos.
- **El recorte a la ROI es la mejora más grande.** Sin él Tesseract intenta segmentar toda
  la escena (mesa, mano, sombra) y acaba leyendo el fondo. Junto con `PSM.SINGLE_BLOCK` y
  `user_defined_dpi=300` es la diferencia entre "no lee nada" y leer los campos.
- **El marco guía usa la mayor parte de la pantalla** (`FRAME_WIDTH_RATIO`/
  `FRAME_MAX_HEIGHT_RATIO` en `cardFrame.ts`, ~0.92×0.90) — más marco es más píxeles reales
  de la credencial, que es la palanca más directa para mejorar la lectura. El recorte fino
  automático (`detectCardBounds`) corre siempre después, pero es deliberadamente
  conservador (tope 18%, nunca pierde texto): ajusta el margen que ya quedó dentro del
  marco, no sustituye tener un marco grande — con el marco muy ajustado a la credencial casi
  no encuentra nada que recortar, lo cual es "estar funcionando" y no "no estar corriendo".
- **Ninguna fuente manda sola: se cruzan** (`parseIneData`). La fecha y el CIC salen del MRZ si
  cuadra su dígito verificador; la CURP valida el suyo (`lib/curp.ts`); el nombre se toma del
  frente cuando coincide con el MRZ, porque el MRZ no tiene Ñ y se corta a 30 caracteres. Cada
  campo sale `verified` o `review`, y las contradicciones y la vigencia vencida van en `warnings`.
- **El dígito verificador de la CURP avisa, no bloquea.** Hay CURP reales que no cuadran.
- **La `M` del sexo en el MRZ es ambigua** (masculino en ICAO, mujer en español) y se ignora.
- **El siglo de nacimiento NO se lee del diferenciador de la CURP** (posición 16), aunque
  la norma lo codifique ahí. Es justo la posición donde el OCR confunde `0` con `O`, y
  equivocarla mueve la fecha un siglo en silencio (1985 → 2085). Se deduce por
  plausibilidad, y luego se usa ese siglo para corregir el carácter al revés.
- El umbral es **adaptativo** (Bradley-Roth sobre imagen integral), no global: una foto de
  credencial casi siempre tiene un lado más iluminado, y cualquier corte único deja media
  credencial en negro.
- **El recorte fino al contorno se detecta por textura, no por brillo** (`detectCardBounds`):
  se suma la diferencia entre píxeles vecinos por fila y columna, y se aprieta el margen
  mientras el detalle sea bajo. La credencial está impresa (detalle alto), la mesa no. Keyear
  en brillo se cae en cuanto la superficie es clara. Sólo recorta hacia adentro y con tope del
  18%, así que el peor caso es no recortar — nunca perder texto.
- **El nombre se valida antes de aceptarse** (`looksLikePersonName`). El modo de falla del OCR
  del frente no es devolver nada, es devolver *algo*: media etiqueta, un pedazo del domicilio,
  ruido del holograma. Si ninguna fuente pasa el filtro el campo se deja **vacío a propósito**:
  un campo vacío se ve y se llena, un nombre equivocado se firma en el contrato.
- **El nombre va en orden apellidos-primero** en las dos fuentes (MRZ y frente), igual que
  impreso en la credencial. Que coincidan importa porque el admin compara el campo contra la
  credencial que tiene en la mano.

Estas reglas tienen pruebas con datos inventados: `npm test` en `frontend/`. Nunca subir fotos de
credenciales reales al repo, es público.

### Permisos sobre los datos del INE

Sólo el administrador toca esta información. Verificado end-to-end contra el backend:

| Acción del inquilino | Resultado |
|---|---|
| `PUT /tenants/:id` (propio o ajeno) | 403 |
| `GET /tenants`, `DELETE /tenants/:id` | 403 |
| `GET /tenants/:id/ine-front` / `-back` | 403 |
| `PUT /me/settings` con `fullName`/`curp`/`role` inyectados | campos ignorados (allowlist de un solo campo) |

`updateMySettings` acepta **únicamente** `notificationsEnabled`; es un allowlist explícito, no
un filtro por lista negra. El portal del inquilino no tiene campos editables de datos
personales. Las fotos se sirven sólo por rutas de admin (`router.use(authenticateJWT,
requireAdmin)`), así que no se pueden poner en un `<img src>`: el perfil las trae con `fetch` +
header de auth y arma un object URL (mismo patrón que los PDFs).

### Orientación

La app está pensada para retrato: el manifest declara `orientation: 'portrait'`, y `IneCamera`
además intenta `screen.orientation.lock()`. **El lock sólo funciona en la PWA instalada** o en
pantalla completa según el navegador (Safari no lo soporta), así que el layout sigue siendo
responsive — forzar vertical no es algo que la web permita garantizar desde una pestaña.

**Techo conocido:** tesseract.js sobre fotos reales de INE tiene un techo de precisión. El
formulario de revisión siempre es editable y marca de qué fuente vino cada campo por eso.
Si se necesita más exactitud, el siguiente paso es un OCR en la nube (Google Vision,
AWS Textract) llamado desde el backend — tiene costo por imagen, se descartó a propósito
por ahora a favor de la opción sin costo.

## Renovación de contratos

La renovación con términos nuevos es manual (la prórroga automática está en "Cobranza"). `getContractsNeedingRenewal()` encuentra contratos `ACTIVE` cuyo
`endDate` cae dentro de los próximos 2 meses (`isContractRenewalEligible` en
`rentCalculation.js`) — se muestran como alertas en el dashboard y en `/contracts`.

`renewContract(previousContractId, data)`:
1. Valida elegibilidad (ACTIVE + dentro de 2 meses) y que el contrato anterior tenga los campos
   críticos (`templateUsed`, `paymentDay`, `tenantId`, `propertyId`) — si no, corta con un
   mensaje claro en vez de arrastrar un contrato incompleto a la renovación.
2. Crea un contrato nuevo en `DRAFT`, `startDate` = día siguiente al `endDate` del anterior,
   hereda términos (agua, penalidades, reglas, plantilla — revalidada por
   `resolveTemplateForProperty`, no copiada a ciegas), permite editar `monthlyRent` y
   `durationMonths`.
3. **No genera pago de depósito** (se asume que el depósito original sigue en garantía).
4. La renta sugerida: `calculateSuggestedRent()` = 7% de aumento redondeado hacia arriba a la
   decena más cercana (`Math.ceil(rent * 1.07 / 10) * 10`).

Formulario en `frontend/app/(app)/contracts/[id]/renew/page.tsx`: muestra el contrato original,
permite editar duración/renta con botón "usar sugerencia", **requiere elegir representante**
(el PDF no se puede generar sin uno).

## Cláusulas adicionales de casa habitación (CASA_TEMPLATE y COAHUAYANA_TEMPLATE)

Tres cláusulas se agregan siempre en `buildContractVariables()` (`pdfService.js`) y se insertan
vía placeholder en ambas plantillas de vivienda — **no** en `LOCAL_TEMPLATE`. Usan el mismo
patrón que `tenancy_law_text`: bloque HTML autocontenido con su propia etiqueta, insertado con
sufijo "BIS" o sin ordinal fijo en vez de renumerar las cláusulas existentes.

- **Terminación anticipada por EL ARRENDATARIO** (`early_termination_clause`) — **jurisdiction-aware
  a propósito**: en Michoacán (vivienda, `tenancyLaw.tenantMayTerminate`) el aviso es de
  **2 meses**, citando el art. 14 de la Ley Inquilinaria como derecho irrenunciable (art. 2). Un
  contrato que pactara 1 mes ahí sería letra muerta frente al inquilino — no es una cláusula que
  se pueda generalizar a "1 mes" sin verificar primero si hay una ley especial protegiendo un
  plazo mayor. Fuera de esa jurisdicción (Colima, o vivienda sin ley especial) sí se pacta 1 mes.
  En ambos casos, no dar el aviso deja el depósito a disposición del arrendador.
- **Estacionamiento** (`parking_text`, condicionado a `Contract.hasParking`) — declara
  explícitamente si hay o no cajón asignado, en cualquiera de los dos sentidos. Callar la
  cláusula cuando no hay estacionamiento dejaría la duda de si se pactó tácitamente. Cuando
  sí hay cajón, la cláusula también obliga a EL ARRENDATARIO a mantener el acceso libre y sin
  obstrucciones — sin esa línea el cajón podía usarse para almacenar cosas u obstruir el paso
  de otros vehículos sin que el contrato lo prohibiera explícitamente.
  `hasParking` se establece en el wizard (checkbox "Establecer espacio de estacionamiento",
  visible sólo para propiedades `HOUSE`) y se hereda en renovaciones igual que `waterIncluded`.
- **Silencio nocturno** (`noise_clause`, 23:00–07:00, siempre presente) — deliberadamente
  **aparte** de `convivance_rules` (que ya menciona ruido moderado desde las 22:00, pero es
  texto que el admin puede sobrescribir por completo vía `contract.convivanceRules`). Si esta
  regla viviera dentro de ese texto, un admin que personalizara la convivencia la borraría sin
  querer.

Como con cualquier cambio a `contractTemplates.js`, **hay que correr `npm run db:templates`** para que
tome efecto — ver la nota de arriba sobre dónde vive el HTML real.

## Reportes de mantenimiento: conversación + Web Push

El inquilino reporta incidencias desde el tab **Reportes** de `/profile` (aparte del tab Perfil,
no mezclado con el resto — botón "+ Reportar incidencia" → crea el reporte y navega directo al
hilo). Cada reporte **es una conversación**, no un campo de estatus estático: tenant y admin se
responden ida y vuelta hasta que el admin la marca `CLOSED`, momento en el que se bloquea (403)
cualquier mensaje nuevo de cualquiera de las dos partes — `assertNotClosed()` en
`reportService.js` lo hace cumplir en el backend, no sólo en el UI. El primer "mensaje" del hilo
es siempre `MaintenanceReport.description` (créditado al tenant); todo lo posterior vive en
`ReportMessage[]`. `ReportConversation.tsx` es el componente de chat compartido entre
`/profile/reports/[id]` (tenant) y `/tenants/[id]/reports/[reportId]` (admin) — mismo hilo,
sólo cambia `viewerRole` (qué lado pinta cada burbuja) y un slot `headerExtra` (los botones de
cambio de estatus, sólo del lado admin).

**Navegación del admin: perfil del inquilino → reportes de ese inquilino**, no al revés. Desde
`/tenants/:id/profile` hay una sección "Reportes" con la lista de conversaciones de ese tenant,
cada una linkeando a `/tenants/:id/reports/:reportId`. `/settings/reports` sigue existiendo como
inbox global de **todos** los tenants (útil para ver qué necesita atención de un vistazo), pero
ya no tiene botones de estatus inline — cada fila es un link al mismo detalle con el hilo
completo.

**Reutiliza infraestructura que ya existía migrada en el schema pero nunca se conectó a nada**:
`MaintenanceReport` y `NotificationLog` estaban ahí desde la migración inicial, sin service, sin
controller, sin ruta. En vez de crear modelos nuevos se conectaron los existentes:

- `MaintenanceReport.status` se convirtió de `String` libre a un enum propio
  (`MaintenanceReportStatus`: `REPORTED` / `IN_PROGRESS` / `CLOSED` — renombrado desde
  `RESOLVED` para que "cerrado" describa el estado del hilo, no sólo que el problema físico ya se
  resolvió) para consistencia con el resto del schema. `propertyId` ganó una relación real a
  `Property` (antes era un `String?` suelto, sin FK). `priority` se dejó tal cual (sin UI
  todavía, no se pidió).
- `propertyId` se resuelve **automáticamente** del contrato activo del inquilino al crear el
  reporte (mismo patrón que `getMyTenant`) — no se le pide elegir la propiedad, ya vive implícita
  en su contrato.
- `NotificationLog.whatsappMessage` (`@db.Text NOT NULL`) se reusa como el texto de la
  notificación in-app/push — es el único campo de texto que trae el modelo, y el nombre es un
  remanente de un diseño original pensado para WhatsApp que nunca se conectó. Renombrarlo
  hubiera sido una migración sin beneficio real; se documenta aquí para que no confunda.
- `NotificationType` ganó `REPORT_STATUS_CHANGED` (nuevo); `MAINTENANCE_REPORT` ya existía y se
  reusa para "nuevo reporte creado" y para cada mensaje nuevo del hilo.
- "Marcar como leídas" es de una sola pasada (`PUT /me/notifications/read-all`, marca todas las
  no leídas del usuario) en vez de tracking por notificación individual — se dispara al abrir la
  campana. Suficiente para el volumen de esta app; no hay endpoint de marcar una sola.

`notificationService.js` centraliza el fan-out en `notifyUsers()`/`notifyAdmins()`: crea el `NotificationLog`
(in-app, lo que ve la campana) **y** llama a `sendPushToUsers()` (push real, ver abajo) con la
misma URL de deep-link. Nuevo reporte → fan-out a todos los admins
(`prisma.user.findMany({ where: { role: 'ADMIN' } })`); nuevo mensaje o cambio de estatus →
notifica al otro lado de la conversación (admin↔tenant), nunca al propio emisor.

### Web Push real (Push API del navegador + `web-push`)

Esto es push de verdad — llega aunque la PWA esté cerrada — no el sondeo in-app de la campana
(ese sigue existiendo aparte, cada 60s, y cubre "la tengo abierta pero no la miré"). Piezas:

- **`backend/src/services/pushService.js`** — usa la librería `web-push` (npm). `sendPushToUser`
  itera las `PushSubscription` del usuario y llama `webpush.sendNotification()`; si la respuesta
  es 404/410 (suscripción vencida/revocada en el navegador) la borra de la tabla en vez de
  reintentar. Todo el servicio está guardado detrás de un check `vapidConfigured` — si faltan las
  env vars VAPID, la función no truena, simplemente no manda push (las notificaciones in-app
  siguen funcionando normal). `sendPushToUsers()` es la que usa `reportService.js`.
- **`PushSubscription`** (modelo nuevo) — `endpoint` (único), `p256dh`, `auth`, `userId`. Un
  usuario puede tener varias (un dispositivo por suscripción). `POST/DELETE /me/push-subscriptions`
  las gestiona.
- **`frontend/public/sw.js`** — service worker mínimo, sin cache offline. Dos listeners: `push`
  (pinta la notificación del sistema con `event.data.json()`) y `notificationclick` (busca una
  ventana/tab ya abierta con `clients.matchAll` y hace `focus()` + `navigate()` a la URL del
  deep-link; si no hay ninguna, abre una con `clients.openWindow()`). Esa URL es la que arma
  `reportService.js` (`tenantReportUrl`/`adminReportUrl`) — **el push abre directo la
  conversación**, no una página genérica de notificaciones.
- **`frontend/hooks/usePushNotifications.ts`** — registra el service worker al montar, expone
  `isSupported` (requiere `serviceWorker` + `PushManager` en el navegador **y**
  `NEXT_PUBLIC_VAPID_PUBLIC_KEY` presente), `permission` (el valor real de
  `Notification.permission` — en HTTP sin TLS o en un navegador que lo bloqueó queda `denied` y
  el toggle lo refleja en vez de fallar en silencio), `isSubscribed`, y `subscribe()`/`unsubscribe()`
  que hablan con `/me/push-subscriptions`. UI en `/settings` (toggle "Notificaciones push",
  sólo visible si `isSupported`).

**VAPID (Voluntary Application Server Identification)** — el par de llaves que identifica a este
servidor ante los navegadores para poder mandarles push sin que nadie más pueda suplantarlo.
`VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_SUBJECT` (backend) y
`NEXT_PUBLIC_VAPID_PUBLIC_KEY` (frontend, **debe ser la misma pública** que el backend) — ver
`.env.example` para cómo generarlas (`npx web-push generate-vapid-keys`). Documentadas ahí con
detalle porque:

- **Nunca reusar las llaves de desarrollo en producción** — son el equivalente a una identidad
  del servidor; si se comparten entre entornos, un entorno puede leer/falsificar el otro.
- **`NEXT_PUBLIC_VAPID_PUBLIC_KEY` se hornea en el build de Next** (como cualquier
  `NEXT_PUBLIC_*`), así que en prod tiene que llegar como build ARG a `docker-compose.prod.yml`
  (`frontend.build.args`), no sólo como env var en runtime — mismo patrón que
  `NEXT_PUBLIC_API_URL`. Si sólo se pone en `environment:` sin pasar por `build.args`, el bundle
  del navegador nunca la ve y `isSupported` queda en `false` sin error visible.
- **Antes de operar con inquilinos reales, generar un par de llaves VAPID propio para el VPS**
  y ponerlo en el `.env` de producción: es fácil de dejar en los valores de
  desarrollo por descuido y que el push simplemente no llegue en producción, en silencio (cae al
  camino sin-VAPID descrito arriba, que no falla, sólo no manda nada).

### Recordatorios de pago (cron + Web Push)

`backend/src/scheduler.js` registra un cron con **`node-cron`** (`'0 9 * * *'`, zona
`America/Mexico_City` — fija, sin horario de verano) que corre
`paymentReminderService.sendPaymentReminders()` una vez al día. Se arranca sólo dentro
del bloque `isEntryPoint` de `index.js` — igual que `app.listen()` — para que **no**
se dispare al importar `app` en los tests ni en el smoke test.

- Cada `RentPayment` recibe **como máximo tres** avisos: cuando faltan 1 a 3 días, el mismo día del
  vencimiento y una vez ya vencido (hasta 7 días de atraso). Las marcas `*ReminderSentAt` evitan repetirlos.
- **`utils/paymentNotice.js` decide qué se avisa y en qué etapa**, para el push y para WhatsApp: no poner
  otro filtro en cada servicio. Compara `dueDate` contra `mexicoToday()`, no contra el instante actual.
- **Sin copia con firmas no hay avisos** (`hasSignedCopy`, lo pidió Alejandro): ni recordatorios, ni recibo
  automático, ni fin de contrato, ni WhatsApp de reportes. `signedAt` no basta, porque un contrato se puede
  marcar como firmado sin estarlo. Quedan fuera los mensajes de la propia firma y, en la app, las respuestas
  a reportes y comprobantes que inició el inquilino.
- "En la app" (`User.notificationsEnabled`) sólo gobierna la bandeja; el push se apaga por dispositivo.
  Ambos pasan por `notifyUsers()`.
- `PushPrompt`, en Inicio, ofrece activar el push: el navegador no permite encenderlo sin un toque.
- Sólo se notifica a tenants con cuenta vinculada (`tenant.userId` no nulo) — mismo
  criterio que reportes. El deep-link del push apunta a `/dashboard` (ahí vive el
  resumen "Próximo pago" del inquilino).
- Usa `notificationService.js` (`NotificationLog` + Web Push), bajo `NotificationType.PAYMENT_REMINDER`
  (existía en el enum desde la migración inicial, sin conectar hasta ahora).

## Cobranza: abonos, mora, comprobantes y gastos

- **`PaymentTransaction` es la verdad de lo cobrado.** `RentPayment.amountPaid`, `paidDate` y
  `status` se derivan de sus abonos en un solo lugar, `syncPayment()`, y nadie más los escribe:
  `PUT /rent-payments/:id` los rechaza con 422. `paidDate` sólo existe si el pago está liquidado.
  Al liquidarse se encola ahí mismo el recibo de WhatsApp. Cada abono bloquea la fila
  (`FOR UPDATE`) para que dos simultáneos no superen el saldo.
- **El recargo por mora lo decide el administrador**, no un cron. El detalle del pago lo sugiere
  según `penaltyRules.latePaymentPercentage` y, si se cobra, es un `RentPayment` `EXTRA` aparte
  con `lateFeeForId`. Condonarlo es eliminarlo.
- **`PaymentProof`**: el inquilino sube una imagen o PDF y sólo al aprobarlo existe el abono. Una
  revisión pendiente por pago. Los archivos viven en `uploads/payment-proofs` y se sirven sólo a
  administradores.
- **`Expense`** es por propiedad; en `/reports` se resta de lo cobrado, sin contar depósitos.
- **Un contrato `EXPIRED` sigue debiendo.** Los filtros de cobranza excluyen sólo `CANCELLED`.
- **Término del contrato** (`contractLifecycleService.js`, cron 00:10): sin renovación automática se
  expira, sin liberar la propiedad; con ella se prorroga `renewalPeriodMonths`, moviendo `endDate` y
  generando las rentas. Los contratos firmados antes de existir ese campo se prorrogan por periodos
  iguales, como dice su cláusula; los nuevos, mes a mes. No se prorroga si hay una renovación en
  borrador o ya hay otro contrato activo posterior en la propiedad, y las rentas de más de 7 días
  atrás no se generan solas: se avisa. "No prorrogar" en el contrato lo detiene.
- **`endDate` es el último día de vigencia** (`utils/contractTerm.js`, con copia en
  `frontend/lib/contractTerm.ts`): 12 meses desde el 1 de enero terminan el 31 de diciembre.
- **Editar un borrador borra `documentUrl`**: hay que volver a generar el PDF.
- **Fechas**: se guardan a medianoche UTC y son días de calendario. Comparar siempre contra
  `mexicoToday()` (backend) o `todayIso()`/`daysUntil()` (frontend), nunca contra `new Date()`.
- El login se bloquea 15 minutos tras 5 fallos por cuenta e IP, o 50 por IP (en memoria).

## Recibos y avisos

- El recibo está redactado como uno en papel ("Recibimos de … la cantidad de …"). Los títulos usan una
  tipografía con serifa que en producción es FreeSerif, de `ttf-freefont` en el Dockerfile.
- `services/pdfDocument.js` es el membrete, los estilos y el pie con el enlace legal de recibos, actas y
  liquidación. Los contratos no lo usan: su formato vive en la plantilla con la que se firmaron.
- **Hay recibo desde el primer abono**, no sólo al liquidar: las reglas publicadas y la Ley Inquilinaria
  (art. 10) piden uno por cada pago. Con saldo sale como "Recibo de pago parcial". Por WhatsApp automático
  sólo se envía el del pago liquidado; el de un abono se envía desde el detalle del pago.
- Todo aviso de WhatsApp termina con el enlace a `/legal` y cómo darse de baja (`compose` en
  `whatsapp/messages.js`). Los que se mandan a mano están en `frontend/lib/whatsappMessages.ts`, con el mismo
  formato: se cambian juntos. El push no lleva el enlace, porque el texto se corta.
- El worker de WhatsApp también genera recibos, así que necesita `FRONTEND_URL`.
- `node scripts/preview-documents.js [carpeta]` genera ejemplos de todo con datos ficticios.

## Eliminar inquilinos, contratos y pagos

Lo pidió Alejandro (diciembre 2026); antes sólo se archivaba. Todo pasa por `deletionService.js`, con
`DeleteRecordModal` en la app.

- **La base sigue en `Restrict`.** Se borra de forma explícita, en orden y en una transacción, con los
  candados de la firma. Una tabla nueva ligada a contratos o pagos se agrega ahí, o el borrado da 409.
- **El servidor exige el nombre del inquilino** si hay firma, pagos o dinero, no sólo la pantalla. No
  pide acentos ni mayúsculas. Antes se muestra qué se borrará (`GET .../deletion`).
- **Eliminar un inquilino** se lleva sus contratos, pagos, reportes, archivos y su cuenta: su sesión deja
  de servir en la siguiente petición. Si dos perfiles comparten cuenta, se va con el último.
- **Un contrato se elimina del más nuevo al más viejo**: con una renovación o un cambio de propiedad
  posterior responde 409. También si una liquidación mueve dinero entre él y otro contrato: hay que
  deshacerla antes. Eliminar el contrato nuevo de un cambio no reactiva el anterior.
- **Eliminar un pago** se lleva sus abonos, comprobantes y recargo. Si es parte de una liquidación, 409.
- La propiedad queda `LIBRE` sólo si la ocupaba lo eliminado y no hay otro contrato activo.
- Los archivos se borran después de confirmar la transacción; si alguno falla, queda en el log.
- La bitácora conserva el nombre y los importes de lo eliminado.

Inquilinos y propiedades se listan en orden alfabético con `utils/alphabetical.js` y no con `ORDER BY`:
la intercalación de Postgres depende de la imagen y no garantiza acentos ni Ñ.

## Bitácora y conservación del INE

- `recordAudit(tx, …)` anota en `AuditLog` dentro de la misma transacción: borrados, archivado,
  firmas, cancelaciones, pagos revertidos o cambiados y accesos. El autor sale de la petición en curso
  (`AsyncLocalStorage`); lo de un cron queda como "Sistema". Toda operación delicada nueva debe
  anotarse. Se lee en Ajustes → Bitácora y no se borra.
- `ineRetentionService.js` borra las fotos del INE `INE_RETENTION_MONTHS` después del último contrato,
  si el inquilino no debe nada. Producción usa 12 (decisión de Alejandro) y el aviso de privacidad
  anuncia ese plazo: cambiar uno obliga a cambiar el otro. Vacío no borra.

## Firma electrónica

Firma electrónica **simple**, aprobada por Alejandro (enero 2027). La firma en papel sigue disponible. Todo está en
`contractSignatureService.js`; `/firmar?token=` es la página pública del inquilino.

1. El administrador firma en la app por el representante, o usa la que guardó en Ajustes › Representantes, y envía. Se guarda el PDF exacto y su SHA-256.
2. El inquilino recibe el enlace (7 días), abre el contrato, lo acepta y traza su firma.
3. La confirma con un código de 6 dígitos que llega al WhatsApp de su perfil (10 minutos, 5 intentos, 8 códigos).
4. Se agrega la hoja de firmas (`signatureSheetPdf.js`), se activa el contrato y la copia sale a las dos partes.

- **Nada cambia hasta que firma el inquilino**: no hay calendario ni propiedad ocupada. Todo ocurre después en
  `activateContract()`, la misma función que usa la firma en papel.
- **Un contrato pendiente de firma no se edita ni se regenera su PDF**; hay que cancelar el envío. Marcarlo firmado en papel lo cancela.
- **Lo que impediría activarlo se revisa antes de enviar** (`findBlockers`), y si algo falla al final se avisa a los
  administradores. Un contrato con testigo sólo se firma en papel.
- El PDF firmado lleva adjunto el original intacto (`contrato-original.pdf`): es el que da la huella de la hoja.
- La firma se guarda como trazos (`utils/signatureStrokes.js`), no como imagen. `SignaturePad.tsx` usa el mismo lienzo.
- **Siempre se firma en pantalla completa** (`SignatureField`, en `SignaturePad.tsx`): en un teléfono de pie el lienzo va
  girado 90° para usar el lado largo. Nunca un recuadro dentro de un formulario, que queda muy pequeño.
- **"Firmar contrato" es la única entrada** (`SignContractModal`): Digital sigue ahí mismo hasta enviarlo, y Papel lo
  registra. No volver a ofrecer "digital, hecho fuera de la app": se confundía con firmar y activaba el contrato sin firmas.
- **Un contrato activo sin copia con firmas también se firma así**, desde Expediente › Contrato con firmas (lo pidió
  Alejandro: uno se activó por error sin enviarse). `attachSignature()` sólo agrega la firma: no toca pagos, estado ni
  propiedad. Subir la copia en papel anula el envío.
- **`Representative.signature`** es la firma guardada. El servidor la toma de ahí cuando no llega un trazo, la hoja de
  firmas lo dice (`isLandlordSignatureSaved`) y guardarla o quitarla queda en la bitácora.
- **El administrador no debe abrir el enlace del inquilino**: abrirlo queda como prueba de que éste leyó el contrato.
- El código nunca llega al administrador: ni la API ni Ajustes › WhatsApp lo muestran.
- **Sustento**: Colima, Código Civil arts. 1702 y 1725 Bis. En Michoacán no se ha confirmado, así que no se cita
  ningún artículo y el administrador ve un aviso (`electronicSignatureBasis`). Los pagarés van en papel.

`npm run test:signature` lo prueba completo contra Postgres, con PDFs reales y un WhatsApp falso.

## Expediente del contrato: copia firmada y actas

- **`SignedCopy` no es `documentUrl`.** `documentUrl` es el PDF generado, sin firmas; `SignedCopy`
  es el papel firmado y digitalizado, o el PDF de la firma electrónica, que no se puede reemplazar. Las
  fotos de hojas se unen en un PDF con Puppeteer.
- **`Handover`** es el acta de `ENTREGA` o `DEVOLUCION`, una de cada tipo por contrato. Es editable
  hasta cerrarse; el candado está en `lockOpen()`. El inquilino sólo descarga actas cerradas.
- **Una renovación no vuelve a entregar el inmueble**: `findDelivery()` sube por
  `previousContractId` hasta la entrega original, y la devolución va en el contrato vigente.
- El descuento escrito en el acta no mueve dinero ni cerrarla libera la propiedad: eso lo hace la
  liquidación del depósito.
- **`ON DELETE RESTRICT` a propósito**: la copia firmada y las actas sólo se van con su contrato, por
  `deletionService.js`.
- Las fotos se reducen en el teléfono (`lib/compressPhoto.ts`) y se suben de una en una. Cada una
  guarda además `thumb-<archivo>`, que es lo que pinta la cuadrícula.
- Subir archivos: `middleware/upload.js` recibe y `services/uploadStorage.js` normaliza y guarda.

## Liquidación del depósito

Se hace desde el expediente, con el acta de devolución cerrada (`depositSettlementService.js`).

- **Todo pasa por los pagos.** Cada descuento es un `RentPayment` `EXTRA`, y lo que cubre el depósito
  son abonos con método `DEPOSITO`. Lo que no alcanza queda por cobrar, y la utilidad de `/reports`
  cuadra sola. El dashboard excluye `DEPOSITO`: ese dinero ya se contó al recibir el depósito.
- **`DepositSettlement` es la foto de ese día**, la que imprime el PDF. Sus pagos no se editan ni se
  revierten por separado (409): se deshace la liquidación completa.
- Junta depósito y adeudos de toda la cadena de renovaciones (`contractChain`). La renta que vence
  después de la salida no se cobra: se elimina.
- **La app no supone dinero.** Sin registro del depósito pregunta cuánto se recibió; si está a medias,
  exige registrarlo o confirmar que no se recibió. `expectedRefund` rechaza liquidar con otro importe
  si un pago cambió mientras se revisaba.
- Termina el contrato como `EXPIRED`, no `CANCELLED`, porque los cancelados salen de la cobranza, y
  adelanta `endDate` a la salida. Libera la propiedad si no hay otro contrato activo.
- Liquidar y devolver el dinero son dos pasos (`refundedAt`). Deshacer sólo corrige importes: el
  contrato sigue terminado.
- Cancelar un contrato borra sus rentas vencidas sin pagar; si el inquilino ya salió, se liquida en
  vez de cancelar.

## Cambio de propiedad

Un inquilino pasa de una propiedad a otra con un contrato nuevo ligado por `transferredFromId`
(`contractTransferService.js`). Se inicia en el contrato actual, "Cambiar de propiedad", que abre el
asistente con `?from=<id>`.

- **No usa `previousContractId`.** Esa relación significa "misma propiedad": comparte entrega, depósito
  y tope de aumento.
- **Nada cambia hasta firmar el nuevo.** `closePreviousContract()` termina entonces el anterior el día
  previo al cambio, apaga su prórroga y elimina sus rentas posteriores. Si alguna tiene dinero, no firma.
- **La renta no se cobra dos veces**: los días ya cobrados en la anterior (`unusedRent`) se descuentan
  de las primeras rentas (`applyRentCredit`). El administrador puede cambiar el importe al firmar.
- **La propiedad anterior se libera al liquidar su depósito**, no al firmar.
- **El depósito se traspasa en la liquidación**, después de adeudos y daños: es un abono `DEPOSITO` al
  depósito del contrato nuevo, que se genera ahí. Lo que falte queda por cobrar y lo que sobre se
  devuelve. Deshacer la liquidación quita el traspaso, no el cobro.
- Entre la firma y el cambio hay dos contratos activos. Para saber dónde vive el inquilino se usa
  `currentContract()`, con copia en `frontend/lib/contractTerm.ts`, no el más reciente.
- `lockProperties()` bloquea ambas propiedades en orden.
- Cancelar el contrato nuevo no reactiva el anterior.

## WhatsApp: cola en Postgres + worker de Baileys

La API **nunca habla con WhatsApp**: inserta en `WhatsAppMessage` (outbox) dentro de la misma
transacción que el cambio de negocio, y `src/whatsappWorker.js`, un contenedor aparte, envía.
Si WhatsApp se cae, cobrar sigue funcionando.

| Archivo (`backend/src/whatsapp/`) | Responsabilidad |
|---|---|
| `messages.js` | Texto y clave de idempotencia de cada aviso (puro) |
| `policy.js` | Horario 8–20 h, pausa de 8–20 s, tope diario, reintentos, caducidad (puro) |
| `outbox.js` | Encolar, tomar, marcar estados, acuses, baja |
| `deliver.js` | Entrega un mensaje: revalida, arma el PDF y llama al proveedor |
| `baileysProvider.js` | **Único que conoce Baileys.** Para pasar a WhatsApp Cloud API se reemplaza éste |
| `session.js` | Fila única `WhatsAppSession`: estado, órdenes de la API y arrendamiento del worker |

Qué se encola: recibo al liquidar un pago (`rentPaymentService`), la copia con firmas al firmar
electrónicamente (`contractService`) o al subir la de papel (`signedCopyService`), respuestas y cambios de estatus de un reporte (`reportService`), y a las
9:00 los pagos próximos, del día y vencidos, y el fin de contrato a 60 y 30 días (`whatsappNoticeService`).

**Tres candados antes de que salga algo**: el contenedor sólo existe con
`COMPOSE_PROFILES=whatsapp`; el interruptor `WhatsAppSession.enabled`, que nace encendido (lo pidió
Alejandro) pero sin número vinculado no acumula nada; y cada inquilino necesita `whatsappOptInAt`. La prueba al admin es lo único que ignora los dos últimos. El código de firma ignora sólo la
autorización y el horario, porque lo pide el propio inquilino en ese momento.

- **La autorización se obtiene al firmar** (decisión de Alejandro), no se da por hecha: el inquilino la ve
  encendida en `/firmar` y puede apagarla; en papel la marca el administrador. Una baja queda en
  `whatsappOptOutAt` y firmar en papel no la revierte (`optIn` en `outbox.js`).
- **La idempotencia es `dedupeKey` único**, no una marca en `RentPayment`. Repetir un evento o el
  cron no duplica; mover el vencimiento o volver a registrar un pago revertido sí genera otro.
- **Un mensaje interrumpido queda `UNCONFIRMED` y no se reenvía solo**: no se sabe si llegó.
- **Se revalida al enviar**: si ya pagó, revirtió, retiró la autorización o pasaron 72 h, se cancela.
- **Registrar pagos o contratos viejos no avisa** (`isBackfilled`): poner al día el sistema no es
  un evento para el inquilino.
- **Un solo número para todos los administradores** (decisión de Alejandro): `requestLink` responde
  409 si ya hay uno vinculado o en proceso; para cambiarlo hay que desvincular primero.
- **Nunca dos workers con el mismo número**: se desconectan entre sí y corrompen la sesión. Por eso
  el arrendamiento con latido; tras una caída brusca el siguiente espera 45 s.
- **La sesión vive en el volumen `ksared_whatsapp_session`, no en Postgres**, para que un respaldo
  de la base no permita enviar como el número. Quien copie ese volumen sí puede.
- El sqlite es `node:sqlite`, incluido en Node ≥ 22.13: por eso la imagen dejó Node 20.
- Baileys no es oficial y el número puede ser bloqueado. Está fijado a versión exacta; antes de
  subirla, probar con otro número y revisar sus avisos de seguridad.

`npm run test:whatsapp` prueba todo contra Postgres con un proveedor falso (vacía la cola de esa
base). Encenderlo: `COMPOSE_PROFILES=whatsapp` en el `.env`, `up -d`, y vincular el número en Ajustes → WhatsApp.
Apagarlo: `docker compose ... stop whatsapp` además de quitar la variable, porque `up -d` no
detiene un contenedor cuyo perfil se desactivó.

## Colorimetría y sistema de diseño (iOS 27)

Tailwind v4 configurado **en CSS** (`frontend/app/globals.css`, `@theme inline`); no existe
`tailwind.config.js`. La interfaz usa la fuente del sistema (SF Pro en iPhone); Montserrat 700 se
carga sólo para el logotipo. Identidad: navy `#173a5f` + verde sobre fondo crema.

### Tokens

Toda la app pinta con tokens semánticos (`bg-canvas`, `bg-surface`, `bg-fill`, `border-line`,
`text-heading`, `text-subtle`, `text-muted`, `text-accent`, `text-warning`, `text-danger`…).
**Nunca escribir hex ni paletas de Tailwind (`emerald-600`) en un componente**: el modo oscuro
consiste únicamente en redefinir las variables `--c-*` bajo `.dark`, y un color suelto se queda
en claro. Era justo la razón por la que el tema oscuro no hacía nada antes.

`accent`/`warning`/`danger` son colores de **texto**; para un fondo sólido con texto blanco van
`accent-fill`/`warning-fill`/`danger-fill`. En oscuro el texto se aclara y el relleno no puede.

Los campos del contrato viven en `components/contracts/`: los comparten el asistente y la hoja de edición.

### Componentes (`frontend/components/ios/`)

| Componente | Uso |
|---|---|
| `NavigationBar` | Barra de toda pantalla. `large` en las raíces de pestaña (el título colapsa al hacer scroll); `backHref` u `onBack` en las demás. `showAccount` pinta campana + avatar |
| `BarButton` | Acciones de la barra; una sola con `isProminent` |
| `Form.tsx` | `Form` + `FormSection` + `TextField`, `PasswordField`, `MoneyField`, `PhoneField`, `SelectField`, `SwitchField`, `TextAreaField`, `ChoiceRow`, `ListRow`, `ValueRow`, `FormError` |
| `Controls.tsx` | `SegmentedControl`, `FilterChips`, `SearchField`, `Switch`, `ListSkeleton`, `EmptyState` |
| `ActionBar` | Acción principal fija al pie en pantallas de tarea (sin tab bar) |
| `buttons.ts` | Clases de botón |
| `../Modal` | Hoja: se arrastra para cerrar, la acción va arriba a la derecha (`action`) para quedar visible con el teclado abierto, y pide confirmar si ya se escribió algo |

- **Todo formulario usa `Form`**, no `<form>`: marca el error bajo cada campo, enfoca el primero y, en
  el teléfono, la tecla de avanzar pasa al siguiente campo. `onSubmit` sólo guarda; si lanza, `Form`
  muestra el error. Las reglas son los atributos nativos más `validate`. El `name` del campo debe ser
  el que valida el backend: así un 422 (`errors[].path`) o un `{ field }` cae en su campo (`ApiError`).
- **Los mensajes de error del backend se le muestran al usuario**: van en español.
- `MoneyField` es de texto, no `number`, para mostrar y pegar montos con comas.
- **Los campos miden 17px a propósito**: con menos de 16px iOS hace zoom al enfocar. No volver a
  `maximumScale: 1`, que lo tapaba quitándole el zoom al usuario.
- **La barra de navegación es sólida, del color del fondo** (decisión de Alejandro): translúcida, el
  contenido se transparentaba bajo el título como un degradado.
- **`backdrop-filter` en un contenedor atrapa a sus hijos `fixed`.** Por eso las hojas se montan con
  un portal en `body`.

### Navegación

- **Pestañas** (`components/AppShell.tsx`): administrador Inicio/Propiedades/Inquilinos/Contratos/
  Pagos, inquilino Inicio/Mi renta/Ajustes. Cinco es el máximo de iOS, por eso Ajustes del
  administrador se abre desde el avatar. Tocar la pestaña activa sube al inicio. En `≥ sm` hay
  sidebar.
- **La tab bar sólo aparece en la raíz de cada pestaña** (`isTabRoot`): perfiles, detalles, altas,
  chat y las pantallas de Ajustes van sin ella y se sale con Volver. Es una lista de lo permitido:
  una pantalla nueva no tiene que registrarse. Una barra fija al pie lleva `data-bottom-bar`, que
  quita el margen inferior del contenido.
- **Al volver, la pantalla sigue como estaba.** Las listas usan `useScreenState` (datos, búsqueda y
  filtro en memoria; se borra al entrar o salir de la cuenta) y se actualizan por detrás; `AppShell`
  recupera el scroll. La sección abierta de un detalle va en la URL con `useTabParam`.
- Abrir y volver con el botón se animan; el gesto de atrás no, porque iOS ya pone la suya.
- **Deslizar hacia abajo actualiza** (`usePullToRefresh(cargar)`), porque la app instalada no tiene cómo
  recargar. Va en pantallas que muestran datos, nunca en formularios. `cargar` no debe pintar el
  esqueleto; el gesto sólo avisa del error si la promesa rechaza.
- **Regresar hace pop, no push.** Usar `useAppNavigation()`: `goBack(padre)` para volver y
  `finishTo(href)` al terminar una tarea, para que el gesto de atrás no regrese al formulario ya
  enviado. Nunca `router.push` para volver. `lib/navigationStack.ts` lleva la cuenta.

## CI/CD

**`ci.yml`** (en cada push/PR a `main`): cuatro jobs.
1. `backend` — lint, unit tests contra `node --test "src/**/*.test.js"` (falla si corren menos
   de 20 pruebas — guarda contra que el glob se rompa y el job pase en falso verde, ya pasó una
   vez), `prisma migrate deploy` contra Postgres real del job, `prisma migrate diff` para
   detectar schema sin migración (usa una base **desechable aparte** para el shadow — nunca la
   de desarrollo, ver nota abajo), seed, smoke test end-to-end, auditoría de plantillas.
2. `frontend` — lint, `tsc --noEmit`, build de Next.
3. `backup` — respaldo, simulacro y restauración reales con `docker-compose.prod.yml`
   (`backup/test.sh`).
4. `docker` — construye ambas imágenes (sin publicar) para validar que los Dockerfile siguen
   funcionando.

**`deploy.yml`** (dispara cuando `ci.yml` termina en éxito sobre `main`, o manual vía
`workflow_dispatch`): un job `preflight` detecta si existen los secretos del VPS
(`VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `DEPLOY_PATH`, y opcionalmente `VPS_PORT`); si faltan,
el job de despliegue se **salta limpio** (no falla en rojo). Si están, entra por SSH y hace,
dentro de `DEPLOY_PATH` en el VPS:

```
git pull origin main
docker compose -f docker-compose.prod.yml --env-file .env build
docker compose -f docker-compose.prod.yml --env-file .env run --rm backend npx prisma migrate deploy
docker compose -f docker-compose.prod.yml --env-file .env run --rm backend npm run db:templates
docker compose -f docker-compose.prod.yml --env-file .env up -d
```

seguido de un health check contra `/api/health` con reintentos. Antes de entrar, un paso aparte
espera hasta unos 5 minutos a que el VPS conteste por SSH. **Sólo se reintenta esa conexión**: si
falla un comando ya dentro del VPS, el despliegue se detiene y no se repite. **No publica a ningún registro
de imágenes** (no hay Docker Hub de por medio) — construye directamente en el VPS con
`docker-compose.prod.yml`, que es el compose de *producción* (sin bind mounts, backend sin
`--watch`, ver más abajo) y vive versionado en el repo; el `.env` con los secretos reales
**nunca** se versiona, sólo existe en el VPS.

⚠️ **`prisma migrate diff --shadow-database-url <URL>` borra el contenido de esa base** — Prisma
la usa como scratch. Nunca apuntarlo a una base de desarrollo o producción real (ya pasó: se
perdieron datos locales probando esto a mano).

### Despliegue real: VPS compartido con Kredired

La instancia productiva vive en `https://ksared.kredired.cloud`, en el mismo VPS de Hostinger
que otra aplicación (Kredired) que **no es de este repo y nunca se toca** desde aquí. Aislamiento:

| | Kredired (ajeno) | ksared (este repo) |
|---|---|---|
| Carpeta en el VPS | `~/kredired` | `~/ksared` (= `DEPLOY_PATH`) |
| Contenedores | `kredired-app-1`, `kredired-db-1` | `ksared_postgres`, `ksared_backend`, `ksared_frontend`, `ksared_whatsapp` (opcional) |
| Puertos de host (127.0.0.1) | 3000, 5432 | 3001 (frontend), 4001 (backend), 5433 (postgres) |
| Vhost nginx | `/etc/nginx/sites-available/kredired` | `/etc/nginx/sites-available/ksared` |
| Certificado SSL | `kredired.cloud` | `ksared.kredired.cloud` |

`docker compose` sin `-p` usa el nombre del directorio como namespace del proyecto, así que
operar dentro de `~/ksared` es estructuralmente incapaz de tocar los contenedores de Kredired,
incluso si algo saliera mal en el deploy.

**nginx multiplexa un solo dominio por path**: `/` va al contenedor `frontend` (3001), `/api/`
va al contenedor `backend` (4001). `NEXT_PUBLIC_API_URL` apunta al propio dominio
(`https://ksared.kredired.cloud`) para que el navegador llame a la API en el mismo origen que
sirve las páginas — el backend nunca queda expuesto en un puerto público aparte.

**La llave SSH del pipeline (`VPS_SSH_KEY`) es dedicada** — un keypair generado sólo para que
GitHub Actions entre como `deploy@VPS`, añadido a `~deploy/.ssh/authorized_keys` sin reemplazar
las entradas ya existentes (la del admin, la del propio pipeline de Kredired). Nunca se reusa
la llave personal de quien despliega a mano.

**Redeploy manual** (si hace falta sin pasar por Actions):
```bash
ssh deploy@187.127.248.213
cd ~/ksared && git pull
docker compose -f docker-compose.prod.yml --env-file .env build
docker compose -f docker-compose.prod.yml --env-file .env run --rm backend npx prisma migrate deploy
docker compose -f docker-compose.prod.yml --env-file .env run --rm backend npm run db:templates
docker compose -f docker-compose.prod.yml --env-file .env up -d
```

**Login del admin en producción**: el teléfono sembrado (`SEED_ADMIN_PHONE` en el `.env` del VPS)
quedó como *placeholder* al desplegar por primera vez — cambiarlo antes de operar con datos
reales de inquilinos.

## Respaldos

El servicio `backup` de `docker-compose.prod.yml` respalda la base y `uploads/` (fotos del INE y
contratos) el **día primero de cada mes** después de las 3 am, hora de México. La frecuencia
mensual la eligió Alejandro sabiendo que se pueden perder hasta 31 días de pagos; se cambia con
`BACKUP_FREQUENCY` (`weekly`, `daily`), sin tocar código. Va apagado hasta poner
`COMPOSE_PROFILES=backup` en el `.env` del VPS.

- **Cifrado con llave pública (`age`).** El VPS sólo conoce la pública (`BACKUP_AGE_RECIPIENT`):
  quien entre al servidor o al destino no puede leer respaldos anteriores. La privada la guarda
  el dueño fuera del VPS, en dos lugares. **Si se pierde, los respaldos no se pueden abrir.**
- **El destino es la única fuente de verdad**, no hay estado local. Cada hora se pregunta si ya
  existe un respaldo completo de este mes; si el VPS estaba apagado el día primero o falló la
  subida, se reintenta. Por lo mismo, al encenderlo hace el primero sin esperar al día primero.
- `SHA256SUMS` se sube al final: una carpeta sin ese archivo es una subida incompleta y se ignora.
- Se conservan 12 (`BACKUP_KEEP`). Los datos de un inquilino borrado siguen en las copias hasta
  que éstas caducan.
- **No incluye** el `.env` del VPS (guardarlo aparte, en un gestor de contraseñas).
- Si falla, lo dice `docker logs ksared_backup`. Para que alguien se entere, poner en
  `BACKUP_PING_URL` un monitor tipo healthchecks.io: avisa también si el VPS entero murió.

### Encenderlo (destino: Google Drive)

Destino elegido por Alejandro. El permiso `drive.file` limita al VPS a los archivos que creó
`rclone`: no puede ver ni tocar el resto del Drive.

1. En [Google Cloud Console](https://console.cloud.google.com/): crear un proyecto, activar la
   *Google Drive API*, configurar la pantalla de consentimiento (tipo *Externo*, sólo el permiso
   `drive.file`) y crear un cliente OAuth de tipo *App de escritorio*. Hace falta uno propio:
   el que `rclone` comparte entre todos sus usuarios está por retirarse.
2. **Publicar la app** (estado *En producción*). En estado *Prueba*, Google vence el acceso a los
   7 días y el respaldo del mes siguiente fallaría. Si el botón sale gris, pide antes la página
   de inicio y la de privacidad. No requiere verificación para uso personal.
3. En la computadora del dueño:

```bash
brew install age rclone
age-keygen -o ~/ksared-respaldos.key    # imprime la llave pública (age1...) y guarda la privada

# Abre el navegador para autorizar
rclone config create copias drive scope=drive.file client_id=<id> client_secret=<secreto>

# Pasa el acceso al VPS sin dejarlo en el repo ni en el .env
R="cd ksared && docker compose -f docker-compose.prod.yml --env-file .env"
ssh deploy@<vps> "$R build backup restore"
rclone config show copias | ssh deploy@<vps> \
  "$R run --rm -T backup sh -c 'umask 077; cat > /config/rclone/rclone.conf'"
```

4. En el `.env` del VPS: `BACKUP_AGE_RECIPIENT=age1...`, `BACKUP_DESTINATION=copias:ksared-respaldos`
   y `COMPOSE_PROFILES=backup`. Después, en `~/ksared`:

```bash
docker compose -f docker-compose.prod.yml --env-file .env up -d backup
docker logs -f ksared_backup            # debe terminar en "Respaldo completo"
```

Los respaldos viejos que se borran pasan a la papelera de Drive, no desaparecen al instante.
Si cambia la contraseña de Google o se revoca el acceso, hay que repetir el `rclone config` y
volver a pasarlo. Para usar otro destino basta otro remoto de `rclone`.

### Restaurar

La llave privada viaja por stdin, así que nunca se guarda en el servidor. Sin `--apply` es un
simulacro: restaura en una base temporal, cuenta registros y la borra. Conviene correrlo tras
encender el servicio y un par de veces al año.

```bash
R="cd ksared && docker compose -f docker-compose.prod.yml --env-file .env"
ssh deploy@<vps> "$R run --rm -T restore latest" < ~/ksared-respaldos.key

# De verdad: con la app detenida (se niega si hay conexiones abiertas)
ssh deploy@<vps> "$R stop backend"
ssh deploy@<vps> "$R run --rm -T restore --apply latest" < ~/ksared-respaldos.key
ssh deploy@<vps> "$R run --rm backend npx prisma migrate deploy"
ssh deploy@<vps> "$R up -d"
```

La base reemplazada queda como `<base>_antes_<fecha>`; borrarla con `dropdb` cuando ya no haga
falta. En `uploads/` se sobrescriben los archivos del respaldo y no se borra ninguno.

## Cosas que ya se rompieron una vez (para no repetir)

- **`property.propertyType` sin seleccionar en el `include` de Prisma** → el destino declarado en
  el PDF ("uso de casa habitación") salía mal para locales comerciales. Ahora
  `contractService.js` lo incluye explícitamente con un comentario explicando por qué.
- **Contratos con `templateUsed = null`** → no podían generar PDF ni renovarse. Resuelto con
  constraint `NOT NULL` + `resolveTemplateForProperty()` con fallback automático.
- **Plantilla de casa habitación asignada a un local comercial** (y viceversa) → el contrato
  declaraba un destino falso. Resuelto con `ContractTemplate.propertyType` +
  `scripts/audit-contract-templates.js`.
- **Hooks de React (`useMemo`) llamados después de un `return` condicional** en el perfil del
  inquilino → orden de hooks inestable entre renders. Siempre mover los hooks arriba de
  cualquier `if (...) return`.
- **`node --test src`** (sin el glob de archivos) trata el directorio como un solo test y
  reporta 1 verde sin correr nada — hay que pasar el patrón `"src/**/*.test.js"` entre comillas
  explícitamente.
- **Credenciales reales del admin en `seed.js`** (teléfono y contraseña en texto plano) — el
  repo es público. Movidas a `SEED_ADMIN_PHONE`/`SEED_ADMIN_PASSWORD`, nunca hardcodear datos
  reales en scripts o seeds de un repo público.
- **`uploads/` sin volumen en `docker-compose.prod.yml`** → las fotos del INE vivían en la
  capa de escritura del contenedor, y el deploy hace `build` + `up -d` en cada push a `main`:
  eso recrea el contenedor y **borraba todas las identificaciones guardadas**. Resuelto con el
  volumen nombrado `ksared_uploads:/app/uploads`. Cualquier archivo nuevo que el backend
  escriba a disco necesita su volumen, o se pierde en el siguiente deploy.
- **Paquete npm nuevo instalado sólo en el host, no en el contenedor** → `/app/node_modules`
  del backend es un volumen anónimo aparte, así que `npm install <pkg>` en el host no lo ve.
  Ya pasó con Prisma y volvió a pasar con `sharp`: el código nuevo no corría y no era obvio
  (los archivos se guardaban con el comportamiento viejo, sin error visible). Tras agregar una
  dependencia: `docker compose exec backend npm install` y reiniciar el contenedor.
- **`curl` dentro de un `while read` se come el stdin del loop** y sólo se procesa la primera
  línea. Pasó limpiando datos de prueba y quedó un registro sin borrar. Usar `curl < /dev/null`.
- **Carpeta de ruta dinámica nueva agregada bajo `app/(app)/.../[algo]/` mientras el contenedor
  del frontend ya estaba corriendo** → Next la compiló pero siguió sirviendo 404 para esa ruta
  (pasó con `profile/reports/[id]/`). El watcher del dev server no siempre recoge una carpeta
  anidada nueva bajo un segmento dinámico existente. Si una ruta nueva da 404 pese a que el
  archivo existe y el resto del build está sano, `docker compose restart frontend` antes de
  seguir debuggeando el código.
