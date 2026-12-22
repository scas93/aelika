# Suite de caracterización (Órdenes centralizadas, Etapa 0)

Congela el **contrato HTTP** actual de pedidos B2C para validar el refactor
(`Order` base + tablas de detalle). Corre la app de Nest completa por HTTP
(supertest) contra un Postgres real.

## Comando

```bash
npm run test:char                      # TODA la suite, en tandas de ~25 suites (un proceso de Jest por tanda) y total único
npm run test:char -- b2b-folio gimnasio  # solo las suites cuyo nombre coincida (un solo proceso, sin tandas)
npm run test:char:una                  # Jest directo, todo en un solo proceso (más lento y con fallos falsos por memoria)
npx jest --config ./test/characterization/jest.config.js --randomize   # orden aleatorio
```

Es independiente de `npm test` (unitario, `src/**/*.spec.ts`).

## Base de pruebas

- Base dedicada `<nombre-dev>_test` en el **mismo Postgres local** (contenedor
  `aelika-postgres`). Se deriva de `DATABASE_URL` en `backend/.env` cambiando
  solo el nombre de la base, o se fija con `TEST_DATABASE_URL`.
- **Guarda** (`db-guard.ts`): la suite se niega a correr si la base no termina
  en `_test` o el host no es local. Staging/producción nunca son base de tests.
- `global-setup.ts` crea la base si no existe y aplica las migraciones del repo
  (`prisma migrate deploy`). Cada test empieza con la base vacía (ver «Limpieza entre pruebas»).
- Ejecución **en serie** (`maxWorkers: 1`): una sola base compartida.
- **Tandas** (`correr-suite.js`): Jest acumula memoria suite tras suite en un mismo proceso (hasta ~4.5 GB en las 99
  suites; en una máquina de 8 GB entra en swap y las últimas suites van 5 veces más lentas, con tiempos de espera falsos).
  Por eso `npm run test:char` reparte las suites en tandas de ~25 (`TANDA_SUITES=40` cambia el tamaño), una por proceso, en
  serie, e imprime un total único. Sale con código distinto de cero si falla cualquier tanda, si una tanda no corre todas sus
  suites o si no se corrió alguna. Mide ~17 min en una máquina de 8 GB (1 corrida sin tandas: 28–38 min).

## Limpieza entre pruebas (`db.ts`, `truncateAll`)

- **Por omisión: `TRUNCATE ... CASCADE`** de todas las tablas antes de cada prueba (0.5–1.4 s por prueba; ~60 % del tiempo).
- `CHAR_LIMPIEZA=borrado` (opcional, **no estable todavía**): primera limpieza de cada suite completa; después `DELETE FROM`
  de todas las tablas en orden de dependencias. El orden se calcula leyendo las claves foráneas de `pg_catalog` (una migración
  con una tabla o clave foránea nueva se incorpora sola; no hay lista a mano que quede desactualizada). Si no puede dejar la
  base vacía falla con un mensaje que nombra la tabla (`[limpieza] ...`). Suite completa en ~7 min, **pero** dos pruebas de
  concurrencia (`b2c-reutilizacion-tarjeta` «dos requests simultáneos sobre un candidato rechazado» y
  `regla-ejecutar-ahora-reservas` «dos ejecuciones simultáneas de la misma regla») fallan ~8 % de las veces (0 de 70 con
  TRUNCATE). Descartado: pausa tras la limpieza, candado exclusivo previo, VACUUM, calentar el pool, fijar el horizonte de
  limpieza de Postgres. Sospecha sin confirmar: con el reloj congelado todas las filas comparten `createdAt` y consultas con
  `orderBy createdAt desc` sin desempate resuelven los empates por el orden físico o el plan, que cambia tras un DELETE.
  No usar como método por omisión hasta resolverlo.
- `CHAR_LIMPIEZA=comparar`: en cada prueba aplica ambos métodos desde el mismo estado dentro de una transacción que se
  deshace, compara tabla por tabla y exige que ambos dejen todo vacío (`CHAR_LIMPIEZA_LOG=<archivo>` anota cada
  comparación). Lento: solo para validar. Resultado medido: 1,195 comparaciones, 54 tablas, todas iguales y vacías.
- Hechos medidos para quien retome esto: no hay secuencias (`serial`/identity) en el esquema, así que `RESTART IDENTITY` no
  hace nada; hay 29 claves foráneas `RESTRICT`, 6 tablas sin `tenantId` y ningún ciclo de claves foráneas.

## Tareas de fondo apagadas en la suite (`harness.ts`)

`CierreListasService` (cierre automático de listas del gimnasio, al arrancar y cada hora) se sustituye por un objeto que solo
expone `cerrarVencidas` (las pruebas de `gimnasio-lista` lo llaman a mano) y `RevisionCobrosCronService` (cada 10 min) por
`{}`; la revisión de cobros conserva su prueba directa en `src/monitoreo/revision-cobros.service.spec.ts`. Antes el cierre de
listas, que arranca con la app, chocaba con el borrado de la base (deadlock 40P01).

## Sustitutos de servicios externos (`harness.ts`)

| Servicio | Cómo |
|---|---|
| Cola BullMQ de notificaciones | `queue.add` mock (`fakes.queueAdd`); el processor no corre |
| Stripe | cliente real (firma de webhook real) con `paymentIntents.create` y `refunds.create` mock |
| Reglas EVENTO_PEDIDO / Botpress | `dispararSeguro` mock; el barrido `@Cron` se anula |
| Redis (token de Telegram) | provider sustituido |

## Cero red saliente (`network-guard.ts` + `after-env.ts`)

Todo socket (http, https, tls, fetch, Stripe, Resend, Telegram, Botpress)
pasa por `net.Socket.prototype.connect`. Cualquier host que no sea local se
bloquea y se registra; `after-env.ts` hace **fallar el test** que lo provocó
aunque el código bajo prueba haya tragado el error. Postgres y el servidor
efímero de supertest (locales) sí se permiten. Auto-verificado en
`network-guard.char-spec.ts`.

## Snapshots

Los textos largos (recibo de Telegram, HTML del correo, CSV) se congelan con
`toMatchSnapshot()` en `__snapshots__/`. Si el refactor cambia una salida, el
test falla: NO correr `jest -u` para "arreglarlo"; el objetivo es que el
texto no cambie.

## Reloj

Solo se falsea `Date` (`freezeClock`); timers reales. Nota: Prisma genera
`createdAt`/`updatedAt` (`@default(now())`/`@updatedAt`) del lado del cliente,
así que **también** siguen el reloj falso.

## Fixtures

Solo tenant, usuarios, catálogo (y punto de envío) se insertan directo, en
`db.ts:seedBase`. Los pedidos se crean por `POST` de checkout.

## Fire-and-forget

Lo que termina después de la respuesta HTTP (`encolarPedidoRecibido`,
`dispararSeguro`, etc.) se espera con `waitForCalls(mock)`, sin `sleep`.

## Servidor de pruebas: enlace exacto a 127.0.0.1
`harness.ts` hace `app.listen(0, '127.0.0.1')` una sola vez en vez de `app.init()`. Sin eso, supertest hace `listen(0)` por
cada petición (Node enlaza en `::`), y en macOS un proceso ajeno con el mismo puerto en 127.0.0.1 (los reenvíos SSH de
Lima/Docker) recibe la conexión y responde un banner `SSH-2.0-OpenSSH…`: el test falla con
`Parse Error: Expected HTTP/, RTSP/ or ICE/`, ~1 de cada 6000 peticiones, en tests distintos cada vez.
