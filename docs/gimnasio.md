# Gimnasio (tipo `GIMNASIO`)

Cuarto tipo de negocio. Primer cliente previsto: Somara. **Construidas las etapas 0 (Cimientos), 1 (Catálogo), 2 (Recepción), 3a (Reservas), 3b (Pase de lista y cierre automático), 4a (Tienda del socio: acceso y reservas) 4b (Pedir un paquete y pagarlo en recepción), 5a (Cobro con tarjeta y clase de prueba) y 5b (Pagos, reembolsos y disputas).** Los reportes (5c) **todavía no existen** en el código.

## Estado: etapas 0 y 1

- **Tipo:** `TipoStorefront.GIMNASIO` (migración `20261216120000_gimnasio_enum`, solo agrega el valor, con `IF NOT EXISTS` porque alguna base de desarrollo ya lo tenía agregado a mano).
- **Permisos:** «conocido» (`TIPOS_SOPORTADOS`) no da acceso a nada. Cada función lista qué admite (`TIPOS_COMERCIO` = menudeo, mayoreo, hotel; o su propia lista), en `backend/src/common/tipo-negocio.ts`.
- **Panel (API):** `TipoNegocioRutaGuard` (global, entre JWT y roles) responde 403 `TIPO_NEGOCIO_NO_SOPORTADO` en toda ruta con sesión que no esté marcada con `@AdmiteTipos(GIMNASIO)`. Abiertas: `GET /auth/me`, `PATCH /auth/change-password`, `/users` y `/gimnasio/*`. **Cada ruta nueva de gimnasio se abre con `@RutaDeGimnasio()`** (`backend/src/gimnasio/solo-gimnasio.guard.ts`: además la cierra a los otros tipos) y sus `@Roles`.
- **Público:** las rutas de comercio (tienda de menudeo, lealtad, portal de mayoreo) responden 404 / «no disponible» también con la tienda publicada; el bot (`/internal/bot-config`) 403. El gimnasio tiene rutas propias (ver «Tienda del socio»).
- **Procesos:** el barrido de reglas lo omite sin reportar; el webhook de Stripe y la revisión de cobros no procesan cobros suyos (hoy no pueden existir; si apareciera uno, se reporta).
- **Alta:** solo `POST /platform/tenants` y **solo fuera del proyecto de producción** (`RAILWAY_PROJECT_NAME`; en `aelika-production` responde 400). El alta autoservicio siempre crea menudeo. Nace con `estadoTienda = BORRADOR`, `estadoCuenta = ACTIVA`, sin marca.

## Panel del gimnasio (etapa 1)

El gimnasio usa **el mismo armazón, componentes y estilo del resto del panel** ([panel-admin-estilo.md](panel-admin-estilo.md)); **no usa el estilo visual nuevo del diseño de pantallas**, que sirve solo de referencia de estructura y contenido. Las etapas siguientes se construyen con estos mismos componentes (`app/dashboard/_components/`). En `app/dashboard/gimnasio/` solo viven sus pantallas y lo que no es visual (`ui.tsx`: carga de datos, permisos y bloques de formulario con las clases del panel). El menú es `NAV_GIMNASIO` (`nav-items.ts`) en la barra lateral de siempre: **Hoy, Clases, Socios y Ajustes** (el Operador ve «Hoy» y «Socios», sin barra de Ajustes; el Gerente entra a Ajustes solo para Paquetes); en teléfono es el cajón de ☰, sin barra inferior.

**Ajustes** (`/dashboard/gimnasio/ajustes`) se organiza como el de los comercios: un índice de tarjetas por submódulo (`app/dashboard/_components/GruposAjustes.tsx`, compartido) y cada submódulo en su ruta, con «← Volver a Ajustes». Los submódulos y sus roles están en `app/dashboard/gimnasio/ajustes/secciones.ts`; uno nuevo se agrega ahí (y en `RUTAS_PANEL_GIMNASIO`). `/dashboard/gimnasio/paquetes` y `/usuarios` redirigen a su lugar en Ajustes. Disciplinas queda junto a Clases. Las rutas de la API no cambiaron. El rol `DUENO` se muestra como «Dueño».

| Pantalla (web) | API | Operador | Gerente | Dueño |
|---|---|---|---|---|
| Hoy (`/dashboard`), solo lectura | `GET /gimnasio/hoy` | sí | sí | sí |
| Clases | `GET/POST /gimnasio/clases`, `PATCH /:id`, `POST /:id/cancelar` | no | sí | sí |
| Ajustes (índice) | — | no | sí | sí |
| Ajustes › Negocio (`ajustes/negocio`) | `GET/PATCH /gimnasio/ajustes` | no | no | sí |
| Ajustes › Paquetes (`ajustes/paquetes`) | `GET/POST /gimnasio/paquetes`, `PATCH /:id`, `PUT /orden` | no | sí | sí |
| Ajustes › Usuarios (`ajustes/usuarios`) | `GET/POST/PATCH /users` | no | no | sí |
| Socios (`/dashboard/gimnasio/socios`, `/socios/<id>`) | `GET/POST /gimnasio/socios`, `GET /:id` | sí | sí | sí |
| Corregir nombre y teléfono de un socio | `PATCH /gimnasio/socios/:id` | no (403) | sí | sí |
| Registrar compra en recepción (desde Hoy y Socios) | `POST /gimnasio/compras`, `GET /gimnasio/paquetes-vendibles` | sí | sí | sí |
| Deshacer / Anular una compra | `POST /gimnasio/compras/:id/deshacer`, `/anular` | no (403) | sí | sí |
| Disciplinas (desde Clases y Ajustes › Negocio) | `GET/POST /gimnasio/disciplinas`, `PATCH/DELETE /:id` | no | sí | sí |

- **Paquetes:** no se borran, se ocultan. Precio mínimo $10, al menos un método de pago, vigencia fija de 30 días, un solo «Más elegido». La **clase suelta es un paquete normal**. La **clase de prueba** es una sola por gimnasio, siempre 1 clase, solo tarjeta y una por persona, con precio obligatorio; un paquete no puede volverse ni dejar de ser la prueba.
- **Disciplinas:** no se quita una con clases por venir. Quitarla la marca (`eliminadaAt`): las clases pasadas conservan su nombre.
- **Clases:** sueltas o repetidas (una serie = una hora). Instructor, disciplina, cupo y duración obligatorios. Dos clases pueden coincidir a la misma hora. Las que ya empezaron no se editan ni se cancelan, y una cancelada no se reactiva. Cancelar solo marca. El cupo no baja de los lugares ocupados. En «Nueva clase», el día marcado al repetir es el de la fecha de inicio y la sigue hasta que se toca un día a mano; después, cambiar la fecha no los mueve. La clase o la serie se crea solo con «Guardar clase».
- **Series:** al crear una clase repetida se elige la duración (1 semana, 2 semanas, 1 mes o 2 meses; por defecto 1 semana), contada en fechas de calendario desde la fecha de inicio: 7 o 14 días, o hasta un día antes del mismo día del mes siguiente o del subsiguiente (si ese día no existe, hasta fin de mes). Al guardar se crean **todas** sus clases; ningún proceso crea clases después. Si no queda ninguna (los días elegidos ya pasaron), se rechaza. Llave única (serie, fecha original). Editar y cancelar van en fila por negocio (advisory lock). El aviso de «Esta y las siguientes» da la fecha de la **última clase real afectada** de la serie (la última no cancelada, `serie.hasta` en la API), no el fin de la ventana; si no queda ninguna, no muestra fecha y lo dice.
- **Clases cargadas:** la pantalla Clases muestra hasta qué fecha hay clases por venir sin cancelar (`cargadasHasta`), o avisa que no hay ninguna.
- **«Esta y las siguientes»:** parte la serie. Las anteriores no cambian; de las siguientes, las canceladas y las editadas «solo esta» conservan sus datos. No cambia días ni fecha final (se cancela la serie y se crea otra).
- **Ajustes › Negocio** (solo Dueño): nombre, logo, datos de recepción, color de marca y horas de anticipación para cancelar (1, 2, 4, 6, 12, 24 o 48; 12 por defecto; `Tenant.horasCancelacionGimnasio`). Las horas solo se guardan.
- **Logo:** `POST /gimnasio/ajustes/logo` (multipart: `file` y `fondo` = `NINGUNO`/`CLARO`/`OSCURO`; sin archivo solo cambia el fondo) y `DELETE /gimnasio/ajustes/logo`, solo Dueño. Las reglas del archivo son las del comercio (`TenantMarcaService`: PNG o JPG comprobado por contenido, hasta 5 MB y 5000 × 5000, guardado en R2 bajo `logos/{tenantId}/`; reemplazar o quitar borra el anterior). El fondo vive en `Tenant.logoFondo` (`FondoLogo`, null = sin fondo; migración `20261228100000_gimnasio_logo_fondo`). El panel muestra la vista previa y hasta «Guardar logo» no sube nada.
- **Datos de recepción** (`gimnasio/recepcion-datos.ts`, sin columnas propias): dirección (`Tenant.ubicacion`, hasta 500 caracteres), teléfono (`Tenant.numeroAtencion`; se valida con `telefonoGimnasio` y se guardan 10 dígitos) y horario por día (`Tenant.horarioAtencion`). En la API son `direccion`, `telefono` y `horario` de `PATCH /gimnasio/ajustes`: si no se mandan no cambian; vacíos (o todos los días cerrados) se borran. Los tres son opcionales y también se pueden capturar al dar de alta el negocio, salvo el teléfono.
- **Usuarios:** (la ayuda de roles dice que el Gerente entra a Ajustes solo para Paquetes y no a Usuarios). El Dueño crea Operador o Gerente con contraseña temporal (no se envía correo) y los desactiva. Un solo Dueño: la API rechaza crear o ascender a otro.

## Recepción (etapa 2)

Código en `backend/src/gimnasio/` (`socios.service.ts`, `compras.service.ts`, `compras.ts` reglas puras, `recepcion-vista.ts`, `recepcion.controller.ts`, `telefono.ts`) y `frontend/app/dashboard/gimnasio/socios/`. Migración aditiva `20261217180000_gimnasio_recepcion` (2 enums y 3 tablas nuevas; no toca nada existente).

- **Socio propio:** `SocioGimnasio` (`socios_gimnasio`, único por `tenantId` + teléfono) es un registro **del gimnasio, no un `Cliente` de menudeo**: no se toca el cliente compartido ni `normalizarTelefono`. Operador alta con un solo campo «Nombre» y teléfono, y la pantalla muestra ambos para confirmar antes de guardar. Gerente y Dueño corrigen nombre y teléfono (queda quién, cuándo y el valor anterior en `socios_correcciones`); el Operador no (403). Sin baja ni fusión.
- **Teléfono** (`telefono.ts`, espejo en `modelo.ts` del frontend; decide la API): 10 dígitos mexicanos; acepta espacios, guiones, paréntesis y el prefijo «+52» o «52» con 10 dígitos; rechaza todo lo demás, incluido «+521» de 13 dígitos, con un mensaje claro. Nunca toma «los últimos 10». Un teléfono repetido en el mismo gimnasio responde 409 `TELEFONO_DUPLICADO` con el `socioId` existente.
- **Compra** (`CompraPaquete`, `compras_paquete`): el saldo (`clasesTotales`/`clasesUsadas`) y el estado viven en **cada compra**, nunca en el socio (la etapa 3 devolverá clases a un paquete anterior). Se guardan solo tres estados: `CONFIRMADA`, `DESHECHA`, `ANULADA` (las dos últimas son finales; cada cierre guarda quién, cuándo y el motivo). «En cola» es una confirmada sin `inicioDia`; «vencida» se calcula. Al confirmar se copian nombre, precio, clases y vigencia, así que cambiar el paquete después no altera lo vendido. `origen` es `RECEPCION` o `EN_LINEA` (pagada por el socio con tarjeta, etapa 5a; `esPrueba` marca la clase de prueba). **No usa `Order` ni `Payment`**: la compra en línea cuelga de su `IntentoPagoPaquete` (ver «Cobro con tarjeta»).
- **Registrar compra en recepción:** socio existente o nuevo, paquete y «Confirmar pago recibido»; no se captura método de pago. Registro y confirmación son un solo paso (el pago pendiente, su caducidad y «un solo pendiente» son de la etapa 4). Se venden los paquetes **visibles que aceptan efectivo** (incluida la clase suelta); la prueba y los ocultos los rechaza el servidor. `GET /gimnasio/paquetes-vendibles` (los 3 roles) da solo id, nombre, clases, precio y vigencia, sin abrir la administración de Paquetes; los demás permisos de la API no cambian.
- **Doble toque:** cada intento lleva una `llave` (única por `tenantId`). Reenviar el mismo intento devuelve la misma compra (`reutilizada: true`); una segunda compra intencional lleva otra llave y entra a la cola. El panel conserva la llave mientras no cambie el socio ni el paquete. Las escrituras toman advisory locks (teléfono, luego socio) dentro de la transacción: dos operadores a la vez no duplican ni rompen la regla.
- **Vigencia:** el día de activación es el día 1; vence al final del día 30, hora de Ciudad de México (activado el 7 de dic → último instante el 5 de ene 23:59:59; el 6 de ene 00:00 ya está vencido). «Por vencer» = faltan 7 días o menos contando hoy (vence el 5 de ene: Por vencer desde el 30 de dic; el 29 sigue Activo).
- **Cola:** un activo y como máximo uno en cola. Sin paquete, con el activo vencido o con 0 clases, el nuevo se activa al confirmar (día 1 = hoy). Con un activo vigente queda en cola, con día 1 = el día siguiente al fin del activo; la pantalla dice «empieza como máximo el … o antes si se agotan las clases». **La entrada de la cola no depende de un proceso programado:** se calcula al leer (`resolverCompras`) y se guarda en la siguiente escritura (`alDia`). Se rechaza con mensaje claro antes de confirmar: ya hay activo y cola, o se rebasa el límite por persona (de por vida, por paquete; cuentan confirmadas y anuladas, una deshecha no; se aplica el valor actual del paquete; sin límite = sin tope). Con la etapa 3a el «activo» es el paquete **más antiguo vigente con saldo** y la cola entra el mismo día en que ningún vigente tiene saldo.
- **Deshacer y Anular** (detalle del socio, solo Gerente y Dueño, motivo de texto libre obligatorio, sin plazo): Deshacer solo si no se usó ni tiene **ninguna reservación activa** (las canceladas con devolución no estorban; igual con Ilimitado; deja de contar para el límite); Anular por reembolso admite uso, **cancela las reservaciones futuras y libera sus lugares** (sin devolver clases), sigue contando para el límite y solo marca la compra (el dinero en efectivo se devuelve por fuera; las pagadas con tarjeta se reembolsan, ver «Pagos y reembolsos»). Si se deshace o anula el activo y hay cola, esta empieza en ese momento (día 1 = hoy); anular una en cola o vencida solo la marca.
- **Estado del socio** (se calcula): «Sin paquete» si no le queda ninguna compra confirmada, «Vencido» si tiene alguna vencida; prioridad Vencido, Sin clases, Por vencer, Activo. «Prueba» (azul) se calcula cuando lo vigente es la clase de prueba pagada con tarjeta (etapa 5a); va después de «Sin clases» en prioridad.
- **Lista de socios:** búsqueda por nombre o teléfono (por dígitos) y paginación de 20, un chip de estado por socio. **Detalle:** paquete activo, en cola e historial de compras; con la tabla «Reservaciones» y «Reservar clase» (etapa 3a).
- **Fuera de esta etapa:** reservas y lista de asistencia (3), tienda y acceso del socio (4), compras en línea, Pagos, Reportes y estado «Prueba» (5), avisos por WhatsApp (6).

### Antes de crear el primer gimnasio real

1. El código con el valor nuevo debe estar desplegado: una versión anterior no sabe leer `GIMNASIO` y fallarían los procesos que recorren todos los negocios. Para revertir el despliegue, primero hay que quitar o cambiar de tipo a los gimnasios.
2. Quitar el candado de producción en `AuthService.crearNegocioDirecto`.
3. Somara no existe en staging ni producción (según el dueño, 2026-12-15) y se creará directamente como gimnasio; no se convierte un negocio de menudeo existente.

## Reservas (etapa 3a)

Código en `backend/src/gimnasio/` (`reservaciones.service.ts`, `reservas.ts` reglas puras, `liquidacion.ts`, `clases.service.ts`, `compras.service.ts`) y `frontend/app/dashboard/gimnasio/`. Migración aditiva `20261218120000_gimnasio_reservas`: 3 enums, `compras_paquete.extendidaHasta`, tablas `reservaciones` y `movimientos_clases` y un `CHECK` en `clases` (`ocupados` entre 0 y `cupo`). No toca `Order`, `Payment`, Stripe ni enums compartidos.

- **API (3 roles):** `GET /gimnasio/agenda`, `POST /gimnasio/reservaciones` (`socioId`, `claseId`, `llave`), `POST /gimnasio/reservaciones/:id/cancelar` (`devolver?`, `motivo?`). Hoy lleva las reservaciones de cada clase. Operador ve la agenda y puede reservar y cancelar; solo Gerente y Dueño devuelven una clase tarde (Operador 403; sin motivo 400).
- **Reservar:** una sola transacción con candados en este orden: socio, filas de clase (por id) y compras del socio. Valida ventana (hoy a +7 días naturales, fechas de Ciudad de México, hasta que empiece), vigencia con extensión, una reservación por clase y socio, y ninguna otra a la misma hora de inicio. Descuenta del paquete **vigente más antiguo con saldo que cubra la fecha** y toma el lugar. El último lugar es de quien llega primero; el otro recibe 409 `CLASE_LLENA` («Esta clase se acaba de llenar») sin cambiar saldo. Doble toque: misma `llave` = misma reservación. Una reservación cancelada se reutiliza al volver a reservar (única por clase y socio); el historial vive en `movimientos_clases`.
- **Errores 409:** `CLASE_LLENA`, `YA_RESERVADA`, `MISMA_HORA`, `YA_CANCELADA`, `CLASE_EMPEZADA`, `CLASE_CANCELADA`, `FUERA_DE_VENTANA`, `SIN_PAQUETE`, `CLASE_FUERA_DE_VIGENCIA`, `SIN_SALDO`, `LLAVE_OTRA_RESERVA`, `CAMBIO_CON_RESERVACIONES` (con `reservaciones`), `CLASE_MISMA_HORA`.
- **Cancelar una reservación:** con N horas o más de anticipación (límite exacto incluido; N sale de Ajustes) se devuelve la clase; con menos se pierde. No se cancela una clase empezada. Si la reservación es «cancelación libre» siempre se devuelve hasta antes de la clase.
- **El gimnasio cancela una clase** (solo esta o esta y siguientes): se marca cancelada y luego se liquida socio por socio (una transacción por socio): devuelve la clase y extiende vigencia. Si el paquete ya no es el activo, conserva la clase devuelta y se gasta primero. Si el proceso falla a medias, reintentar completa lo que falta sin duplicar (la devolución solo ocurre en la transición ACTIVA a CANCELADA; la extensión es idempotente porque toma la fecha mayor); también se completa al leer la ficha, reservar, cancelar, Deshacer o Anular.
- **Cambiar día u hora con reservaciones:** 409 `CAMBIO_CON_RESERVACIONES` con el número; la pantalla pide confirmar y las reservaciones quedan como «cancelación libre». Cambiar instructor o disciplina no lo pide. Crear una clase o serie con la misma disciplina y hora que otra avisa (409 `CLASE_MISMA_HORA`) y se puede confirmar. Editar, cancelar y reservar no se bloquean entre sí (la edición toma los mismos candados de clase y relee el cupo; el cupo no baja de lo reservado, ni en concurrencia).
- **Extensión de vigencia:** si el paquete vence antes de 7 días después de la clase cancelada, se extiende al final del 7.º día posterior (la fecha mayor manda). Se guarda en `extendidaHasta`, sin alterar los 30 días; «Por vencer», «Vence» y «empieza como máximo el…» de la cola usan la vigencia con extensión.
- **Estado del socio:** «Sin clases» solo con saldo 0 y sin reservaciones por venir.
- **Pantallas:** «Reservar clase» (ficha, Hoy y Clases), tabla «Reservaciones» con «Cancelar», Hoy con reservaciones y ocupación, ocupación en Clases. El pase de lista es la etapa 3b (sección siguiente). No hay avisos por WhatsApp (etapa 6): las pantallas lo dicen.
- **Decisiones y desviaciones:** el `CHECK` de cupo en la base es una defensa extra; leer la ficha de un socio puede completar una liquidación pendiente (escribe en un GET); con Ilimitado no se incrementa `clasesUsadas`.

## Lista de asistencia (etapa 3b)

Código: `backend/src/gimnasio/lista.ts` (reglas puras), `lista.service.ts` (marcar, cerrar, reabrir, agregar, quitar), `cierre-listas.service.ts` (cierre automático); frontend `app/dashboard/gimnasio/lista/[id]/`. Migraciones `20261219120000_gimnasio_lista_enum` (valor `QUITADA_EN_LISTA` de `ResultadoReservacion`) y `20261219130000_gimnasio_lista` (enums `AsistenciaReservacion`, `OrigenMarca`; columnas opcionales en `reservaciones` y `clases`; sin restricciones nuevas).

- **Marcar:** «Asistió», «No asistió» o sin marcar, desde 1 hora antes de que empiece la clase (el límite exacto cuenta) y mientras la lista esté abierta. No mueve el saldo. Se guarda quién marcó y si fue una persona o el sistema (`marcadaPor`). Tocar la marca activa la quita.
- **Cerrar lista (a mano):** solo desde que la clase empieza. Quien no se marcó queda «No asistió» puesto por el sistema; el diálogo dice cuántas personas son.
- **Reabrir:** Operador, solo clases de hoy y de ayer; Gerente y Dueño, cualquier día. Las marcas del sistema vuelven a «sin marcar»; las de una persona se conservan. Se vuelve a cerrar sola en el siguiente corte.
- **Corte:** una lista se cierra a las 3 am (CDMX, con `Intl`) del día siguiente a la clase (una clase de la 01:00 cierra a las 03:00 del día siguiente); reabierta, cierra en el mayor entre ese corte y la primera 3 am después de reabrir. `listaCerrada(clase, ahora)` es la única función que decide si está cerrada (cierra si hay `listaCerradaAt` o ya pasó el corte); la API, las pantallas y las reglas la usan, de modo que lo que se ve no depende de que el servicio haya corrido.
- **Cierre automático:** `CierreListasService` cierra toda lista abierta cuyo corte ya pasó (no «a las 3:00»), cada hora y al arrancar; solo negocios de gimnasio, una transacción por clase con candado de su fila, idempotente y sin duplicar con dos instancias; una clase que falla no frena a las demás y se reporta a Sentry (`reportar`). No está en el barrido de reglas de notificación. Las clases canceladas no tienen lista.
- **Agregar persona (recepción):** solo con la lista abierta; descuenta una clase del paquete vigente el día de la clase (misma regla de elección que reservar) y valida vigencia, saldo, cupo y dos clases a la misma hora; no aplica la ventana de 7 días ni «la clase ya empezó». Se guarda como reservación normal con `agregadaEnRecepcion`. Sin saldo o clase llena: 409 con el motivo. Quitar: solo a quien se agregó así y con la lista abierta; devuelve la clase (`QUITADA_EN_LISTA`). A quien reservó se le cancela con la regla de siempre.
- **Cancelar una reservación marcada:** no se puede (409 `YA_MARCADA`, con el motivo); con la lista abierta se puede quitar la marca y luego cancelar con la regla de horas. El diálogo de cancelar muestra el tiempo real que falta.
- **Permisos y días:** Operador, Gerente y Dueño toman lista. El Operador pide solo hoy o ayer (`GET /gimnasio/hoy?dia=`, `/clases/:id/lista`; 403 antes de ayer) y entra por «Hoy» con el selector «Hoy / Ayer»; Gerente y Dueño, desde Clases y por cualquier día.
- **Endpoints:** `GET /gimnasio/clases/:id/lista`, `POST …/lista/cerrar|reabrir|agregar`, `PATCH /gimnasio/reservaciones/:id/asistencia`, `POST /gimnasio/reservaciones/:id/quitar`.

## Reglas del producto

### Paquetes y cobro

- Todo lo que se vende es un paquete: nombre, número de clases o ilimitado, vigencia, precio (mínimo $10), métodos de pago (tarjeta, efectivo o ambos), límite de compras por persona, visible u oculto y «Más elegido».
- Vigencia: 30 días fijos en esta fase (el campo existe, no es editable). Vence al final del día 30, hora de Ciudad de México.
- La clase suelta es un paquete normal de 1 clase (el gimnasio elige sus métodos de pago). La clase de prueba es un paquete de 1 clase con precio obligatorio, solo con tarjeta, una por persona y una sola por gimnasio.
- El socio paga exactamente el precio que ve. Por omisión la comisión de Stripe la paga Aelika y el gimnasio recibe el 100 %. Si el gimnasio la quiere cargar al socio, sube sus precios y se le pone en `GIMNASIO_COMISION_SLUGS`: Aelika retiene 3.6 % + $3 más IVA de cada cobro (`comisionRetenida`) y la devuelve al reembolsar. El precio es el mismo en recepción; las tarjetas extranjeras cuestan más y la diferencia la paga Aelika.
- Sin SPEI, cobro recurrente, congelar, renovación automática ni reglamento.
- Pago en recepción: el operador solo confirma «pago recibido» (no se captura el método). El paquete se activa al confirmar.
- Pagos separa por origen: «En línea» y «En recepción».
- El pago pendiente en recepción caduca al final del tercer día.

### Saldo, cola y límites

- Un paquete activo y como máximo uno en cola. El de la cola empieza cuando el activo vence o se agota, lo que pase primero. Si se anula el activo, empieza en ese momento.
- Las clases sobrantes se pierden al vencer.
- Estados del socio (se calculan, no se guardan): Activo, Por vencer (7 días o menos), Vencido, Sin clases, Prueba.
- Prueba: solo quien nunca ha tenido un paquete confirmado, una por teléfono, y no puede quedar en cola.
- Límite por persona: de por vida en ese gimnasio; cuentan las compras confirmadas y las anuladas por reembolso (también para la prueba); una confirmación deshecha, no.

### Clases, reservaciones y asistencia

- Disciplina (editable por gimnasio), horario, cupo e instructor (texto libre). Los días cerrados no aplican.
- Series repetidas; al editar o cancelar: «solo esta» o «esta y las siguientes».
- Reservar gasta una clase. Se reserva hasta 7 días calendario antes y hasta que la clase empieza, solo dentro de la vigencia del paquete activo (si la clase es posterior al vencimiento se rechaza con un mensaje claro).
- Ilimitado: sin límite diario. Nadie puede tener dos reservas a la misma hora de inicio ni la misma clase dos veces (aplica a todos los paquetes).
- Cancelar con la anticipación mínima (12 h por defecto; opciones 1, 2, 4, 6, 12, 24 o 48) devuelve la clase. Cancelar tarde o «No asistió» la pierde. Sin lista de espera ni «Cambiar horario».
- Tomar un lugar es atómico. Si la clase se llenó: «Esta clase se acaba de llenar», sin descontar.
- Si el gimnasio cancela una clase, devuelve la clase y avisa. Si el paquete vence antes de 7 días después de esa clase, se extiende hasta ese séptimo día (solo ese paquete).
- Pase de lista: Asistió / No asistió. La lista se cierra sola a las 3 am del día siguiente y los no marcados quedan «No asistió». Se puede reabrir; si no se vuelve a cerrar, la cierra el siguiente corte de las 3 am (detalle en «Lista de asistencia (etapa 3b)»).

### Correcciones y reembolsos (solo Gerente y Dueño, siempre con motivo)

- **Deshacer** una confirmación: solo si no hay uso ni reservas.
- **Anular por reembolso:** admite uso y cancela las reservas futuras sin penalizar; las clases tomadas no se revierten.
- Reembolso con tarjeta: desde Pagos (no desde el panel de Stripe, que no anula el paquete). En efectivo: se devuelve fuera de Aelika y se marca anulado.

### Roles

| Rol | Puede |
|---|---|
| Operador | Hoy, tomar lista, agregar persona (alta de socio con nombre y teléfono), reservar por un socio, ver socios, registrar compra y confirmar pago. Sin Pagos, Paquetes ni Reportes ni barra de Ajustes |
| Gerente | Lo anterior más clases, corregir socios, Deshacer y Anular, paquetes (en Ajustes › Paquetes), pagos y reportes. Sin Usuarios ni Ajustes › Negocio |
| Dueño | Lo anterior más Ajustes y Usuarios. «Mi plan» queda fuera de esta fase |

Sin paquete se puede crear el socio, pero no reservar.

Reportes: ventas por periodo y origen (por fecha de confirmación, sin anuladas), asistencia por clase y disciplina, ocupación, socios por vencer y vencidos.

### Acceso del socio y avisos

- Tienda: `pide.aelika.com/{slug}` (Somara: `somara`). Registro con nombre, teléfono, correo opcional y código por WhatsApp; sin contraseñas. Solo teléfonos de México a 10 dígitos; se **rechaza** cualquier otro formato (no se recorta a los últimos 10). Sin menores de edad en esta fase.
- WhatsApp sale de un número propio del gimnasio con plantillas propias, no del bot compartido.
- Recordatorios: clase la noche anterior (alrededor de las 8 pm), vencimiento 3 días antes y saldo agotado (cuando, tras reservar, queda en cero). Con paquete en cola no se avisa vencimiento ni saldo agotado.
- **8 plantillas:** código, confirmación de reservación, recordatorio de clase, recordatorio de vencimiento, confirmación de compra, clase cancelada, cambio de horario y saldo agotado.

## Tienda del socio (etapa 4a)

Pantallas en `frontend/app/gimnasio/[slug]/` (en el host de la tienda, `pide.aelika.com/{slug}`); API en `/public/gimnasio/:slug` (`backend/src/gimnasio/tienda/`). Pedir un paquete está en la sección siguiente. No incluye tarjeta, clase de prueba ni avisos (etapas 5 y 6). El encabezado queda fijo arriba y cada pantalla abre al inicio, también con «atrás» o al recargar (el navegador no restaura el desplazamiento).

- **Publicar:** solo el operador de la plataforma, `POST /platform/tenants/:idOSlug/publicar` (llave `X-Platform-Key`), solo para gimnasios, idempotente y **sin arrancar la prueba gratis** ni tocar el plan. No hay botón en el panel ni forma de despublicar.
- **Proxy:** `GET /public/tenants/:slug` sigue en 404 para un gimnasio; si está publicado, el cuerpo trae `tipoStorefront: "GIMNASIO"` y solo con eso `frontend/proxy.ts` manda a `/gimnasio`.
- **Visitante:** horario de hoy y 7 días más (lugares e instructor, nunca nombres de socios) y paquetes visibles que aceptan efectivo (con Stripe, también los de tarjeta y la clase de prueba visible, marcada «Solo tarjeta»); para pedir o comprar uno se le manda a entrar.
- **Acceso:** teléfono de 10 dígitos (`gimnasio/telefono.ts`), código de 6 dígitos (30 min, 5 intentos, reenvío a los 60 s; reenviar repite el mismo código). Un número nuevo verifica y se registra (nombre, correo opcional sin verificar, casilla de aviso de privacidad y mayoría de edad). A un socio de recepción se le pregunta «¿Eres Mariana L.?»; conserva su nombre; con «No» se le manda a recepción. La primera vez acepta la misma casilla antes de entrar (se guardan versión y fecha); quien ya la aceptó no la vuelve a ver, y una sesión sin aceptación deja de valer. Las siguientes veces entra directo.
- **Sesión:** cookie `__Host-gimnasio_<slug>`, 90 días renovables, tabla `sesiones_socio` (solo el hash). «Cerrar sesión» siempre visible. Cambiar el teléfono del socio en el panel borra sus sesiones y su `telefonoVerificadoAt`.
- **Límites:** por teléfono 5/hora y 10/día; por gimnasio 100/día (con un aviso al equipo al llegar). Claves de Redis `gym:*`, aparte de las de mayoreo. **No hay tope por IP:** la petición llega por Vercel y Railway y la IP que ve la API es la de un servidor de borde compartido, no la del socio; reenviar la real desde el frontend solo sería confiable con un secreto compartido con el proxy (no existe). Tras 5 códigos erróneos el código queda bloqueado y los siguientes intentos lo dicen hasta pedir uno nuevo. Sin captcha.
- **Base visual** (maquetas de Claude Design): `layout.tsx` (fuente Figtree), `tienda.css` (colores, radios y componentes, todo bajo `.gym`) y `ui.tsx` (botones, avisos, píldoras, menú con íconos, campos con error debajo, «Atrás» y pie). El color de marca pinta logo, bloque de inicio, íconos, avatares, tarjeta del paquete, barra de avance y avisos informativos; el botón principal es tinta `#0b0b14`, «Pagar» es el único azul fijo, las advertencias son violeta y los errores rosa. Sin color, Tinta. El logo del pie se importa como recurso (en el host de la tienda `proxy.ts` reescribiría `/marca/…`).
- **Entrar, código y registro** (`acceso.tsx`, `codigo.tsx`): el teléfono lleva «+52» fijo. El código son 6 casillas (`CasillasCodigo`): teclado numérico, avance y retroceso, pegar el código completo y autocompletado del teléfono (`one-time-code`; por eso no llevan `maxLength`). Estados con aviso: no coincide (casillas abiertas), venció e intentos agotados (casillas bloqueadas, «Pedir otro código» con la cuenta de 60 s), «Demasiadas solicitudes» (el botón se suelta al cambiar de número) y la espera entre códigos (cuenta en el botón). El estado lo dice la API en `tipoError` (lista en `backend/src/gimnasio/tienda/acceso-errores.ts`): `CODIGO_INCORRECTO`, `CODIGO_VENCIDO`, `INTENTOS_AGOTADOS`, `ESPERA_REENVIO`, `DEMASIADAS_SOLICITUDES` (los dos 429 conservan `code: DEMASIADOS_INTENTOS`), `PASO_VENCIDO`, `TELEFONO_INVALIDO`, `CODIGO_INVALIDO`, `NOMBRE_INVALIDO`, `CORREO_INVALIDO`, `FALTA_AVISO`, `ACCESO_NO_DISPONIBLE` y `SERVICIO_NO_DISPONIBLE`. La pantalla nunca interpreta el texto, así que se puede redactar libremente; sin tipo conocido muestra un aviso genérico (salvo sin conexión). Los errores de los DTO toman su tipo de `MSG_DATOS` en ese mismo archivo (un mensaje de validación nuevo va ahí), y ningún tipo depende de que el teléfono tenga cuenta. El registro muestra los errores bajo cada campo y conserva la casilla del aviso; «¿Eres…?» enseña iniciales y terminación del teléfono; «Habla con recepción» muestra «Dónde» (con la dirección), horario y teléfono con «Llamar a recepción» (`tel:+52…`); sin ningún dato queda solo «Recepción de {gimnasio}». En el acceso el encabezado no repite «Entrar».
- **Encabezado y «Mi cuenta»:** con sesión, el avatar abre `?v=cuenta`: nombre y «Cerrar sesión» (teléfono y menú pendientes: el API del socio no manda el teléfono).
- **Logo en la tienda** (`components/gimnasio/logo-gimnasio.tsx`): reemplaza a las iniciales del encabezado, que es el mismo en inicio, acceso y cuenta. Se ve completo, con esquinas redondeadas, 36 px de alto y de 36 a 112 px de ancho según su proporción; con fondo lleva un margen. Sin logo, o si la imagen no carga, las iniciales de siempre. Las maquetas solo dibujan las iniciales.
- **Recepción en la tienda** (`recepcion.tsx`): `GET /public/gimnasio/:slug` manda `ubicacion`, `telefono` y `horario` (null sin dato; el horario, también si ningún día está abierto). Se ven en el inicio del visitante (tarjeta de contacto) y en «Habla con recepción». El teléfono solo sale por esta ruta de la tienda publicada de ese gimnasio y por los Ajustes de su Dueño. El socio con sesión no tiene todavía una pantalla con estos datos.
- **Inicio del visitante:** bloque de color («Entrena con nosotros» y un subtítulo fijo; no lista disciplinas), tarjeta de contacto (`TarjetaContacto` en `recepcion.tsx`: una fila con dos celdas a partes iguales —si falta una, la otra ocupa todo el ancho—: «Ver en mapa», con la calle y el número (lo anterior a la primera coma) en una línea, que abre Google Maps con la dirección completa en otra pestaña; y «Recepción», con el horario corto como «Lun a vie · 6 a 21 h»; abajo, un botón compacto «Llamar a recepción»; cada dato solo si existe y sin ninguno no se pinta), «Probar una clase · $precio» si hay prueba visible (lleva a Paquetes) y menú de tres filas. Horario: aviso y «Elegir paquete». Paquetes: ver «Paquetes y compra» abajo.
- **Pantallas:** el visitante toca una clase y ve su detalle (ver «Reservar y cancelar» abajo). Los paquetes marcan «Más elegido» y el precio por clase. El inicio del socio lleva la **tarjeta del paquete** (`paquete.tsx`: nombre, píldora de estado, saldo «de N clases disponibles», barra con un tramo por clase —continua con más de 20—, vigencia y el paquete en cola como «Siguiente»), que abre «Mi paquete»; debajo, «Tu próxima clase» (lleva a Mis reservaciones; sin clases por venir y pudiendo reservar, invita a reservar) y el menú Reservar clase, Mis reservaciones y Comprar paquete. Estados: Activo, Por vencer y Prueba (los del servidor); **Sin clases** con saldo 0, aunque queden reservaciones por venir (solo en pantalla: el estado que calcula el servidor no cambia), con «Comprar otro paquete» si no hay cola; sin paquete («Ver paquetes»); **Pendiente de pago** («Ver solicitud»); **Caducado** («Comprar paquete»; el API no manda la fecha en que venció). «Mi paquete» es la misma tarjeta en grande. «Reservar clase» dice cuántas clases tiene y hasta cuándo puede reservar (lo primero entre el fin de vigencia y la ventana de 8 días) y la confirmación, cuántas le quedarán. El diálogo de cancelar dice cuánto falta. De una clase movida no se guarda la hora anterior, así que no se muestra.
- **Envío:** plantilla y número propios (`Tenant.gimnasioWhatsappNumero`, `gimnasioPlantillaNombre`, `gimnasioPlantillaIdioma`, más `botWebhookUrl`); hoy se capturan directo en la base. Sin ellos la tienda no ofrece «Entrar» ni genera códigos.
- **Pruebas sin Meta:** `GIMNASIO_CODIGO_EN_LOG=true` escribe el código en el log (con los últimos 4 dígitos). Solo vale en local (sin variables de Railway) o en el proyecto `aelika-staging`; nunca sale en una respuesta HTTP.
- **Reservas:** las mismas reglas que el panel (`gimnasio/reservaciones-nucleo.ts`), con textos dirigidos al socio. El socio sale de la sesión; la reservación de otro responde 404. Los avisos que mandan a comprar (sin paquete, sin clases, clase posterior a la vigencia) dicen dónde según lo que ese socio ve en venta (la prueba cuenta solo si la puede comprar): «en recepción», «aquí con tarjeta» o «aquí o en recepción» (tarjeta solo si el gimnasio puede cobrar hoy); si no hay ninguno comprable, no dicen dónde. Lo mismo en la tienda (`textosDeCompra` en `comunes.tsx`) y en la API (`MENSAJES_DE_COMPRA` en `tienda.service.ts`). Las horas de cancelación salen de Ajustes.
- **Cambios del gimnasio:** el inicio y «Mis reservaciones» muestran las clases canceladas por el gimnasio (con la devolución) y las que cambiaron de horario (cancelables sin perder la clase).
- **Autoría:** `creadoPorOrigen`, `creadaPorOrigen`, `canceladaPorOrigen` y `porOrigen` (`PANEL` | `SOCIO`); con `SOCIO`, el id guardado es el del socio.
- **Aviso de privacidad:** `/{slug}/aviso-de-privacidad` es un **borrador** marcado como tal (`aviso-de-privacidad/page.tsx`); al poner el definitivo, subir `VERSION_AVISO`.

## Pedir un paquete y pagarlo en recepción (etapa 4b)

Una solicitud (`SolicitudPaquete`, tabla `solicitudes_paquete`, migración `20261223100000_gimnasio_solicitudes`) **no es una compra**: no toca saldos ni aparece en el historial de compras. Lógica en `backend/src/gimnasio/solicitudes.ts` y `solicitudes.service.ts`.

- **Qué se puede pedir:** paquetes visibles que aceptan efectivo (ni la prueba ni los de solo tarjeta). Al pedir se copian nombre, precio, clases y vigencia: **vale lo que el socio vio**, aunque el paquete cambie o se oculte. Si el precio cambió entre que lo vio y que lo pidió, se le avisa y no se crea (`PRECIO_CAMBIO`).
- **Una pendiente por socio** (columna única `pendienteDe`). Pedir con la misma llave devuelve la misma. Teniendo una, ve «Ya tienes una solicitud»: «Cambiar paquete» (la nueva **conserva la fecha límite**) o «Cancelar solicitud» (con confirmación).
- **Caducidad:** el día que se pide es el día 1; vale hasta el final del día 3, hora de Ciudad de México. No hay proceso en segundo plano: se calcula al leer (`CADUCADA` no se guarda). Se conserva, sale de recepción y el socio ve «Tu solicitud caducó» con «Pedir de nuevo», hasta que pida otra o tenga una compra posterior.
- **Cola y límite por persona** se validan al pedir y otra vez al confirmar (`COLA_LLENA`, `LIMITE_POR_PERSONA`). Si ya no procede no se confirma y se dice por qué; la pendiente queda para descartarla.
- **Confirmar** crea la `CompraPaquete` en ese momento, con las reglas de vigencia y cola de la etapa 2, `origen = RECEPCION` y quién confirmó. Bajo el bloqueo del socio: dos confirmaciones a la vez activan el paquete una sola vez.
- **Panel (los 3 roles):** «Pendientes» en el menú (con cuántas hay), tarjeta en «Hoy» y pantalla `dashboard/gimnasio/pendientes/` (tabla en pantallas anchas, tarjetas debajo) con «Confirmar pago» y «Descartar» (motivo opcional).
- **Registrar compra** de un socio con pendiente: la muestra y ofrece confirmarla. Vender el mismo paquete la confirma al precio pedido; vender otro la descarta. La API exige haber visto la pendiente (`solicitudId`, si no 409 `SOLICITUD_PENDIENTE`).
- **API:** socio `POST /public/gimnasio/:slug/yo/solicitudes` y `…/:id/cancelar` (la de otro responde 404; la solicitud vigente o caducada va en `GET …/yo`); panel `GET /gimnasio/solicitudes` (`?socioId`), `GET …/resumen`, `POST …/:id/confirmar` y `…/:id/descartar`.
- **Límites conocidos:** una solicitud descartada no se le anuncia al socio (simplemente desaparece) y no hay avisos por WhatsApp (etapa 6).

## Cobro con tarjeta y clase de prueba (etapa 5a)

El socio con sesión paga un paquete con tarjeta y queda activo (o en cola) al instante; el Dueño conecta la cuenta de Stripe del gimnasio. **No entra:** reportes (5c) ni avisos por WhatsApp (etapa 6: el aviso de reembolso automático es correo + tarjeta en «Hoy»). Lógica en `backend/src/gimnasio/pagos-gimnasio.ts` (reglas puras), `pagos-gimnasio.service.ts`, `caducidad-intentos.service.ts`, `pagos-panel.controller.ts`; migraciones `20261224100000_gimnasio_pago_enum` y `20261224110000_gimnasio_pago_tarjeta`.

- **Intento de pago** (`IntentoPagoPaquete`, `intentos_pago_paquete`): sin `Order`, sin tocar `Cliente`. Copia nombre, precio, clases y vigencia: vale lo que el socio vio (`PRECIO_CAMBIO` si cambió). Estados `PENDIENTE`, `PAGADO`, `REEMBOLSO_PENDIENTE`, `REEMBOLSADO`, `CANCELADO`. **Un intento abierto por socio** (columna única `pendienteDe`): abrir otro cancela el anterior y su PaymentIntent. Una llave por pestaña/clic evita crear dos (único `tenantId + llave`). Sin pagar caduca a las **2 h** (`caducar`, cada 10 min y al arrancar; no cuenta para nada y el cobro ya pagado nunca se cancela).
- **La `CompraPaquete` nace solo cuando Stripe confirma** (`payment_intent.succeeded`, o la consulta de estado de la pantalla si el webhook tarda), en una transacción bajo el mismo orden de bloqueos de las etapas 2/4b (socio → clase → paquete), con `origen = EN_LINEA` y las mismas reglas de vigencia, cola y límite por persona. `compraId` es único: doble clic y webhooks repetidos o en paralelo no crean dos compras ni reactivan un paquete reembolsado.
- **Cobro:** destination charge a la cuenta del negocio (`transfer_data.destination`), sin comisión para Aelika (`application_fee_amount` solo en los gimnasios de `GIMNASIO_COMISION_SLUGS`, ver arriba), `payment_method_types: ['card']`, mínimo $10, metadatos `aelikaTipo = GIMNASIO_PAQUETE`, `intentoId`, `tenantId`, `slug`. Llaves de idempotencia `gim-pi-<intento>` y `gim-reembolso-<intento>`. En el gimnasio manda la opción «tarjeta» de cada paquete + Stripe conectado (`stripeConectado`); `Tenant.aceptaTarjeta` no aplica.
- **Reembolso automático:** si Stripe cobró y el paquete ya no se puede activar (cola llena, límite por persona alcanzado entre pagar y confirmar, prueba comprada dos veces, paquete ya no disponible) se reembolsa solo (`reverse_transfer`), queda registrado (`motivoReembolso`, `mensajeReembolso`, `stripeRefundId`), se avisa por correo a Gerente y Dueño activos, aparece una tarjeta en «Hoy» (`GET /gimnasio/reembolsos-automaticos`, últimos 30 días) y el socio lo ve («Te reembolsamos tu pago» + motivo). Si el reembolso falla queda `REEMBOLSO_PENDIENTE`, se reporta y el webhook responde 500 para que Stripe reintente.
- **Clase de prueba** (`Paquete.esPrueba`): 1 clase, **solo tarjeta**, una vez por persona, nunca en cola. Elegible solo quien nunca tuvo una compra confirmada y verificó su teléfono con código. Se valida al mostrar (se oculta si no es elegible), al crear el intento y al confirmar; dos pestañas a la vez no dan dos pruebas (la segunda se reembolsa). Nuevo estado calculado del socio «Prueba».
- **Sin Stripe conectado y activo:** visitante y socio solo ven paquetes de efectivo. La prueba se oculta sin aviso (tampoco hay botón «Probar una clase»); si además hay paquetes de solo tarjeta ocultos, se avisa «Pago con tarjeta no disponible por ahora». El Dueño ve en «Hoy» el aviso para conectar.
- **Pagos en Ajustes** (solo Dueño): `dashboard/gimnasio/ajustes/pagos/` con estado «Sin conectar / En proceso / Conectada»; `GET /gimnasio/ajustes/pagos` (consulta a Stripe) y `POST …/conectar` (devuelve la URL de Stripe; regreso a esa misma pantalla con `?stripe=volvio`). Reutiliza `TenantService.createOrContinueStripeAccount` con destino `gimnasio`.
- **Anular/Deshacer** una compra pagada con tarjeta por la vía de efectivo se bloquea (409 `REEMBOLSO_CON_TARJETA`): «Anular» es el reembolso de la etapa 5b; «Deshacer» sigue bloqueado porque conservaría el dinero. Descartar un paquete pedido en recepción al pagar otro con tarjeta se hace en la misma operación, con motivo «Se pagó otro paquete con tarjeta».
- **Webhook:** rama propia en `StripeWebhookController.handleClassicEvent`, reconocida por el metadato del PaymentIntent, **antes** de la ruta de pedidos (que no cambia). La revisión de cobros (`monitoreo/revision-cobros.service.ts`) reconoce los cobros del gimnasio por el mismo metadato y solo alerta si uno `succeeded` no tiene intento `PAGADO`/`REEMBOLSADO`.
- **Tienda del socio (`frontend/app/gimnasio/[slug]/pagar.tsx`):** «Tu compra» (tarjeta o recepción; en cola con fecha de inicio), formulario de Stripe, «Verificando tu pago» (consulta cada 2 s hasta 1 min), «Pago recibido» (activo o En cola), error de tarjeta (se queda en el formulario, «No se hizo ningún cargo»), reembolso automático y «prueba ya usada». Todos los paquetes, también los de solo efectivo, pasan por «Tu compra»; solo «Cambiar paquete» pide directo.
- **API (socio):** `GET /public/gimnasio/:slug/yo/paquetes`, `GET …/yo/paquetes/:id/compra`, `POST …/yo/pagos`, `GET …/yo/pagos/:id`; en `GET …` y `…/yo` llegan `tarjetaDisponible`, `hayPaquetesSoloTarjeta`, `pruebaYaUsada`, `pagoReembolsado`.
- **Variables:** `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET(_V2)`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`; el destino del webhook debe incluir `payment_intent.succeeded`, `.payment_failed` y `.canceled`.

### Reservar y cancelar (pantallas, `socio.tsx`)

- **Detalle de clase:** día, hora, instructor y lugares **libres** (el servidor no manda el cupo, así que no se dice «2 de 14»). El visitante ve «Elegir paquete» y «Ya soy socio · Entrar» (la prueba se menciona solo si está en venta); con la clase llena, «Ver otras clases»; sin forma de entrar, que pregunte en recepción.
- **Confirmar:** aviso «Se usará 1 clase» con el paquete y lo que quedará (no sale con paquete ilimitado) y la regla de cancelación.
- **Clase reservada** (`?v=reservada&c=<clase>`): solo se muestra si el socio la tiene reservada; si no, el inicio.
- **Rechazos** (por el `code` del 409, o lo que ya se sabe al abrir): título y dos salidas propias, con «Confirmar reserva» apagado. Con la clase llena no hay botón apagado, solo «Ver otras clases». Con un paquete en cola no se ofrece comprar otro. Un error que no es un rechazo (red, 500) deja reintentar con la misma llave.
- **Mis reservaciones:** tarjeta con iniciales de la disciplina y estado (Confirmada, Cambió de horario, Cancelada por el gimnasio), «Anteriores» y diálogo inferior para cancelar (cierra con la X); si la clase se pierde dice cuántas quedan.

### Paquetes y compra (pantallas)

- **Paquetes** (`ElegirPaquete` en `pedir.tsx`, visitante y socio): opciones de radio con «Continuar»; «Más elegido» llega marcado; la prueba dice «Solo tarjeta» y «una por persona»; cada opción dice su forma de pago. «Todos duran N días» solo si coinciden; con paquete activo se avisa en su lugar que el nuevo queda en cola.
- **El visitante elige antes de entrar:** «Continuar» va a `?v=entrar&p=<paquete>` y al terminar de entrar o registrarse aterriza en `?v=compra&p=<paquete>`. Si ya no puede comprarlo (prueba usada, cola llena, límite) lo dice «Tu compra»; con una solicitud pendiente ve «Ya tienes una solicitud».
- **Tu compra** (`pagar.tsx`): la tarjeta va elegida si se acepta, así que **abrirla crea un intento de pago** (y cancela el anterior del socio; sin usar caduca a las 2 horas). En recepción la solicitud se crea hasta tocar «Pedir para pagar en recepción». El formulario de Stripe usa la letra, colores y radios de la tienda (`APARIENCIA`; la letra se carga en el iframe desde Google Fonts).
- **Formulario viejo:** si el intento se canceló (compra abierta en otra pestaña o equipo, o pasó su vigencia), al volver a la pantalla o al tocar «Pagar» se avisa «Este formulario ya no sirve» y se puede cargar uno nuevo. Sin foco nuevo (dos equipos a la vez) el aviso sale hasta tocar «Pagar».
- **Resultados** (ícono al centro): pago recibido (la prueba, «Reservar mi clase»), en cola, verificando, reembolsado, tarjeta no disponible y prueba ya usada. Ninguno promete avisos por WhatsApp.

## Pagos y reembolsos (etapa 5b)

«Pagos» (`/dashboard/gimnasio/pagos`, **solo Gerente y Dueño**: el Operador no la ve y la API le responde 403) muestra el dinero que entra al gimnasio. Lógica en `backend/src/gimnasio/pagos-panel.ts` (reglas puras), `pagos-panel.service.ts`, `reembolsos-gimnasio.service.ts`, `compras-cierre.ts` y `pagos-panel.controller.ts`; migración `20261225100000_gimnasio_pagos_reembolsos` (solo aditiva, sobre `intentos_pago_paquete`). No usa `Order`, `Payment` ni `/payments`.

| Ruta | Qué hace |
|---|---|
| `GET /gimnasio/pagos?canal=EN_LINEA\|RECEPCION&desde&hasta&estado&q&pagina` | Filas, total y totales del periodo (por fecha del cobro; por omisión el mes en curso; máximo un año; 50 por página) |
| `GET /gimnasio/pagos/disputas` | Disputas abiertas, para la tarjeta de «Hoy» |
| `POST /gimnasio/pagos/:id/reembolsar` `{ motivo, confirmar: true }` | Reembolso total (o anular el paquete si el dinero ya salió) |

- **En línea:** intentos `PAGADO`, `REEMBOLSO_PENDIENTE` y `REEMBOLSADO` (los cancelados o sin pagar no aparecen). Estados que se muestran: Pagado, En reembolso, Reembolsado, Reembolsado fuera de Aelika, En disputa, Disputa perdida. **En recepción:** compras `RECEPCION` (Pagado, Anulado, Deshecho), con quién la confirmó.
- **Totales:** cobrado − reembolsado = neto. Las disputas perdidas **no restan**: salen aparte como «Disputas perdidas: por recuperar» (política en docs/stripe-pagos.md). Una compra deshecha no cuenta (fue un error de captura).
- **Reembolso:** siempre total, con `reverse_transfer`, aunque el paquete tenga uso. El paquete **no cambia hasta que Stripe lo confirma**; entonces se anula con el mismo camino que «Anular» (`cerrarCompraEnTx`: cancela reservaciones futuras, libera lugares, arranca la cola) y queda quién, cuándo y por qué. La compra anulada sigue contando para el límite por persona.
- **Uno solo:** quien pide toma `reembolsoSolicitadoAt` bajo el candado del socio; otra petición en los siguientes 60 s recibe 409 `REEMBOLSO_EN_CURSO`. Llave `gim-reembolso-panel-<intento>-<versión>`.
- **Rechazo** de Stripe (petición inválida o tarjeta): se suelta la marca, sube la versión y se responde 409 `REEMBOLSO_RECHAZADO`. **Sin confirmar** (red, error de Stripe o reembolso `pending`): la marca se queda, la fila dice «En reembolso» y lo resuelven «Revisar reembolso», el evento `charge.refunded` o el ciclo de cada 10 minutos.
- **Socio:** ve «Te reembolsamos tu pago de …» con el motivo en su inicio (30 días).
- **Reembolso hecho en Stripe:** con `charge.refunded` se marca «Reembolsado fuera de Aelika»; el paquete sigue activo, se avisa en la fila y «Anular paquete» lo quita sin pedirle nada a Stripe. Un reembolso parcial hecho fuera deja además «Reembolsar» por el resto.
- **Disputas:** `charge.dispute.created` marca «En disputa», avisa por correo a Gerente y Dueño (una vez) y muestra la tarjeta en «Hoy»; no anula nada y el reembolso queda bloqueado. `charge.dispute.closed` deja «Disputa perdida» (`lost`) o vuelve a «Pagado» (`won`, `warning_closed`).
- **Disputas perdidas:** las absorbe Aelika de momento y se le cobran al gimnasio a mano (docs/stripe-pagos.md, «Disputas perdidas del gimnasio»).
- **Efectivo:** se devuelve fuera de Aelika; en «En recepción», «Marcar anulado» es la misma operación que «Anular».

## Decisiones sobre los casos difíciles

| Caso | Decisión |
|---|---|
| A. El paquete se agota, empieza el de la cola y luego se cancela una reserva | El anterior conserva la clase devuelta hasta su vencimiento y se gasta primero |
| B. Un pago exitoso rompe una regla (cola llena, prueba ya no válida) | Validar al crear y al confirmar, un solo pago pendiente por socio y, si aun así choca, reembolso automático que queda registrado y avisa a Gerente y Dueño |
| C. Deshacer frente a anular | Dos acciones separadas (ver «Correcciones y reembolsos») |
| D. Cambio de horario con reservas (puede chocar con otra o caer tras el vencimiento) | Se conserva la reserva, se avisa y se puede cancelar sin costo hasta que la clase empiece |

## Diseño técnico (referencia; 5 en adelante, por construir)

### Modelo

Todas las tablas nuevas llevan `tenantId` y se registran en `TenantPrismaService`.

| Pieza | Contenido |
|---|---|
| `SocioGimnasio` (existe; propio, no es un `Cliente`) | Nombre y teléfono único por gimnasio; la etapa 4a sumó correo, `telefonoVerificadoAt` y la aceptación del aviso |
| `CompraPaquete` (existe; sin `Order` en la etapa 2) | Condiciones copiadas al comprar, origen (recepción / en línea), estado, día 1, clases totales y usadas, cierre y motivo, quién confirmó. La etapa 5 la vinculará a `Order` y `Payment` |
| `Paquete` (existe) | Definición de lo que se vende |
| `Disciplina`, `SerieClase`, `Clase` (existen) | Inicio, cupo, lugares ocupados, instructor, cancelación |
| `SolicitudPaquete` (existe) | Lo que el socio pidió en la tienda para pagar en recepción |
| `Reservacion` | Estado, asistencia, marca de «cancelación libre», quién la creó |
| `MovimientoClases` | Historial de cada descuento y devolución |
| `EnvioGimnasio` | Una fila única por aviso, para no duplicar |

### Qué se reutiliza y con qué cuidado

- **Stripe** (PaymentIntent, huella de checkout, webhook, `Payment`, reembolso). El webhook necesita rama por tipo (hoy encola «pedido recibido» y «pago confirmado» con texto de pedido). La activación del paquete va **en la misma transacción** que marca el pago. Un `succeeded` reenviado tras un reembolso no debe reactivar.
- `Order.estadoPago` nace `PAGADO` por defecto: una compra en recepción debe nacer `PENDIENTE`.
- `Payment` exige PaymentIntent: «En recepción» se lee de `Order` y su detalle.
- La revisión de cobros busca pedidos `B2C`: debe reconocer las compras de paquete antes de cobrar con tarjeta.
- Códigos por WhatsApp (`CodigosStore`, `EnviarCodigoAccesoService`, `SesionPortal`, límites): el registro del gimnasio manda códigos a números no autorizados de antemano; revisar límites contra abuso.
- El motor de reglas no se usa para los recordatorios (servicio y bitácora propios).

### Operaciones delicadas

- **Orden de bloqueo único:** socio → clase → paquete. El bloqueo del socio protege la cola y la regla de la misma hora. El lugar se toma solo si `ocupados < cupo`, junto con el descuento de la clase. Bajar el cupo por debajo de los inscritos se rechaza.
- **Cancelar una clase completa:** se marca cancelada primero y luego se devuelve socio por socio, reanudable.
- **Cola:** las fechas del paquete en cola no se fijan al comprar; se activa dentro de la reserva que agota el saldo, o con fecha igual al vencimiento del anterior.
- **Recordatorios:** insertar la fila única antes de enviar; ventana de 20:00 a 23:00.

## Etapas

| Etapa | Contenido | Estado |
|---|---|---|
| 0. Cimientos | Tipo, permisos, menú propio; arrancar el número de WhatsApp y las plantillas (trámite externo, por confirmar) | Código construido; despliegue por confirmar |
| 1. Catálogo | Paquetes, disciplinas, clases y series | Código construido; despliegue por confirmar |
| 2. Recepción | Socios, compras en recepción, cola, Deshacer y Anular (la caducidad del pago pendiente pasa a la etapa 4) | Código construido y en `staging` |
| 3a. Reservas | Reservar, cancelar (con devolución o pérdida), cancelación de clase por el gimnasio, extensión de vigencia, agenda, Hoy y ocupación; migración `20261218120000_gimnasio_reservas` | Código en `staging` |
| 3b. Lista | Pase de lista, cerrar y reabrir, agregar/quitar en lista y cierre automático a las 3 am; migraciones `20261219120000_gimnasio_lista_enum` y `20261219130000_gimnasio_lista` | Código en `staging` |
| 4a. Acceso del socio | Publicar, código, sesión, tienda, reservar y cancelar; migración `20261222100000_gimnasio_tienda` | Código en `staging` |
| 4b. Pedir paquetes | Pedir en la tienda, pagar en recepción, «Pendientes» en el panel; migración `20261223100000_gimnasio_solicitudes` | Código construido; despliegue por confirmar |
| 5a. Tarjeta | Cobro con tarjeta, clase de prueba, reembolso automático, Stripe en Ajustes, revisión de cobros; migraciones `20261224100000_gimnasio_pago_enum` y `20261224110000_gimnasio_pago_tarjeta` | Código en `staging` |
| 5b. Pagos | Pantalla Pagos, reembolsos con tarjeta, reembolsos hechos fuera, disputas; migración `20261225100000_gimnasio_pagos_reembolsos`; eventos `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed` | Código en `staging` |
| 5c. Reportes | Reportes | Por construir |
| 6. Avisos | Las 8 plantillas y recordatorios | Por construir |

Cada etapa usa migraciones aditivas; un valor de enum nuevo va en su propia migración.

## Pruebas

`backend/src/common/tipo-gimnasio.spec.ts`, `backend/test/characterization/gimnasio.char-spec.ts` (recorre **todas** las rutas con sesión y exige 403 salvo las abiertas a propósito), `backend/test/characterization/gimnasio-catalogo.char-spec.ts` (permisos por rol, reglas de paquetes, series y aislamiento), `backend/test/characterization/gimnasio-recepcion.char-spec.ts` (socios, teléfono, compras, cola, límite, idempotencia y concurrencia, Deshacer y Anular, roles y aislamiento; necesita Postgres local), `backend/test/characterization/gimnasio-reservas.char-spec.ts` (reservas, último lugar, concurrencia, ventana, cancelaciones, extensión, reintento y aislamiento), `backend/src/gimnasio/telefono.spec.ts`, `compras.spec.ts` y `reservas.spec.ts` (reglas puras), `frontend/app/dashboard/gimnasio.test.tsx`, `frontend/app/dashboard/gimnasio/gimnasio-pantallas.test.tsx` y `gimnasio-recepcion.test.tsx` y `gimnasio-reservas.test.tsx` (incluye clics reales en los botones de opción: ninguno envía el formulario). Etapa 4a: `backend/test/characterization/gimnasio-tienda.char-spec.ts` (publicar, límites, caducidad e intentos, vinculación, sesiones, aislamiento entre socios y que los otros tipos no cambian), `backend/src/gimnasio/tienda/tienda.spec.ts`, `frontend/app/gimnasio/[slug]/page.test.tsx` y `frontend/proxy.test.ts`. Etapa 4b: `backend/test/characterization/gimnasio-solicitudes.char-spec.ts` (una pendiente, caducidad y reintento, precio fijado, confirmación doble, cola y límite, ajenos, otros tipos), `frontend/app/dashboard/gimnasio/gimnasio-pendientes.test.tsx` y los casos de 4b en `page.test.tsx`. Etapa 5a: `backend/test/characterization/gimnasio-tarjeta.char-spec.ts` (webhook y doble clic idempotentes, reembolso automático por cola llena o límite, fallo de reembolso, prueba y su carrera, intento caducado, solicitud descartada, gimnasio sin Stripe, Anular/Deshacer bloqueados, Ajustes › Pagos, aislamiento), `backend/src/monitoreo/revision-cobros.service.spec.ts`, `frontend/app/gimnasio/[slug]/pagar.test.tsx` y `frontend/app/dashboard/gimnasio/ajustes/pagos/page.test.tsx`. Etapa 5b: los casos «Pagos y reembolsos (5b)» de `gimnasio-tarjeta.char-spec.ts` (roles, reembolso total e idempotente, concurrente, rechazado y tardío, reservas futuras, fuera de Aelika, disputas), uno en `b2c-stripe-webhook.char-spec.ts` (los eventos nuevos no tocan comercio) y `frontend/app/dashboard/gimnasio/pagos/page.test.tsx`.
