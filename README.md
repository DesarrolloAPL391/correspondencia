# Correspondencia — Radicados de Entrada y Salida

PWA (HTML + CSS + JS, sin frameworks ni build tools) para controlar radicados de
entrada y salida entre áreas de una organización, con adjuntos, numeración
consecutiva automática y seguimiento de estado. Backend: Supabase (Postgres +
Auth + Storage).

## 1. Configurar el proyecto de Supabase

1. Entra al SQL Editor de tu proyecto Supabase y ejecuta **completo**, una sola
   vez, el contenido de [`supabase/schema.sql`](supabase/schema.sql). Esto crea
   las tablas, funciones, triggers, políticas RLS y siembra las áreas
   iniciales (Gerencia, Gestión Humana, Contabilidad, Operaciones, Taller,
   Seguridad Vial, Seguridad y Salud en el Trabajo, Procesos Disciplinarios,
   Recepción, Desarrollo Tecnológico, Control y Despacho).
2. Ve a **Storage** y confirma que exista el bucket `adjuntos` marcado como
   **privado** (el script lo crea, pero si no aparece en el dashboard créalo
   manualmente ahí con "Public" desmarcado; las políticas ya quedaron
   definidas por el script).
3. (Opcional, recomendado para pruebas locales) En **Authentication → Providers
   → Email**, si quieres evitar el paso de confirmación por correo mientras
   pruebas, desactiva temporalmente "Confirm email".

### Credenciales del cliente

En [`js/config.js`](js/config.js) ya están cargadas la URL del proyecto y la
clave **publishable** (antes llamada `anon key`). Esa clave es segura de
exponer en el navegador porque el control de acceso real lo hacen las
políticas RLS definidas en `schema.sql`, no el secreto de la clave.

**Nunca pongas aquí** un token que empiece por `sbp_...` — ese es un *Personal
Access Token* de administración de tu cuenta de Supabase (gestiona todos tus
proyectos), no una credencial de cliente. Si compartiste uno por error,
rótalo desde el dashboard de Supabase (Account → Access Tokens).

Si en algún momento cambias de proyecto de Supabase, solo actualiza los dos
valores en `js/config.js`.

## 2. Servir la PWA localmente

El proyecto usa ES modules nativos (`<script type="module">`) y un service
worker, ninguno de los dos funciona abriendo `index.html` directamente con
`file://`. Sírvelo con cualquier servidor estático simple, por ejemplo:

```bash
npx serve .
```

o con la extensión "Live Server" de VS Code. Luego abre la URL que te
indique (ej. `http://localhost:3000`).

## 3. Promover el primer administrador

1. Regístrate desde la app (`/#/registro`) eligiendo tu área.
2. En el SQL Editor de Supabase, ejecuta (reemplazando el correo):

   ```sql
   update public.profiles set rol = 'admin'
   where id = (select id from auth.users where email = 'tu-correo@empresa.com');
   ```
3. Recarga la app: en el menú superior debería aparecer "Administración",
   donde puedes agregar/desactivar áreas y cambiar el área o rol de otros
   usuarios.

## 4. Estructura del proyecto

```
index.html               Shell de la SPA (navegación 100% por hash: #/ruta)
manifest.webmanifest      Metadatos de instalación de la PWA
service-worker.js         Cache del shell estático; nunca intercepta llamadas a *.supabase.co
css/styles.css            Estilos
icons/icon.svg            Ícono de la app
robots.txt                Disallow total (evita indexación de un sistema interno)
js/
  config.js                URL y clave publishable de Supabase
  supabaseClient.js         Cliente supabase-js (importado desde esm.sh, sin npm)
  auth.js                   signUp/signIn/signOut/getSession/onAuthStateChange
  session.js                Sincroniza sesión + perfil actual con state.js
  state.js                  Store observable mínimo (session, profile)
  router.js                 Hash router con guardas de autenticación/rol
  app.js                    Bootstrap: rutas, navegación, service worker, banner offline
  api/
    areas.js                 CRUD de áreas
    perfiles.js               Perfil propio y administración de usuarios
    radicados.js               CRUD, filtros, historial, conteos
    adjuntos.js                 Subida/descarga/borrado en Storage
  views/
    login.js, registro.js, dashboard.js,
    radicarForm.js, listado.js, detalle.js, administracion.js
supabase/
  schema.sql                Todo el DDL, funciones, triggers y políticas RLS
```

## 5. Cómo funciona la numeración de radicados

Cada radicado se crea con `tipo` (`entrada`/`salida`/`comunicado`) y el propio
Postgres (no el cliente) le asigna el número: un trigger `BEFORE INSERT` llama
a la función `generar_numero_radicado`, que usa un `INSERT ... ON CONFLICT DO
UPDATE ... RETURNING` atómico sobre `contadores_radicado` para nunca repetir
ni saltar números, incluso si dos radicados se crean al mismo tiempo. El
formato es `AAAA-ENT-0001` / `AAAA-SAL-0001` / `AAAA-COM-0001` y el
consecutivo reinicia cada año, por separado para cada tipo.

El formulario de radicar muestra arriba el número que recibirá el radicado
**antes de guardarlo** (función `proximo_numero_radicado`, que solo *lee* el
contador y no lo consume — así abandonar el formulario no deja huecos en la
numeración). Es una vista previa: el número definitivo siempre lo asigna el
trigger al insertar, así que si dos personas radican al mismo tiempo el
definitivo puede diferir del que se veía; el aviso "Radicado … creado" y el
detalle muestran siempre el real.

Entradas, salidas y comunicados tienen cada uno su propia sección en el menú
(`#/entradas`, `#/salidas`, `#/comunicados`) con su propio listado (columnas y
búsqueda adaptadas: remitente en entradas, destinatario en salidas) y su
propio rótulo de medio (*Medio de recepción* vs *Medio de envío*). "Todos"
(`#/radicados`) sigue mostrando los tres tipos mezclados.

## 6. Comunicados y flujo de aprobación

Un **comunicado** es un tercer tipo de radicado (junto a entrada/salida) para
anuncios internos que necesitan revisión antes de publicarse:

1. Cualquier usuario, desde cualquier área, crea el comunicado en
   **"Comunicado"** en el menú y adjunta un **borrador** (PDF o Word) — queda
   guardado con `estado_aprobacion = 'pendiente'` y el adjunto marcado con
   `categoria = 'borrador'`.
2. **Lo revisa el jefe inmediato de quien lo crea.** Cada usuario tiene un
   `jefe_id` en su perfil (otra cuenta). Al crear el comunicado, la base guarda
   ese jefe en `radicados.revisor_id`; si quien lo crea no tiene jefe, el
   revisor queda vacío y lo revisa **administración** (cualquier usuario con
   rol `admin`). El revisor, o un administrador, ve la sección **"Aprobación
   del comunicado"** en el detalle, donde puede **aprobar** (subiendo la
   versión final, `categoria = 'final'`) o **rechazar**, con un comentario
   opcional. **Nadie aprueba su propio comunicado.** Se hace vía la función
   `decidir_comunicado` (RPC) y solo sobre uno pendiente; un trigger revierte
   cualquier cambio a `estado_aprobacion` hecho por otra persona, incluso si
   edita la tabla por fuera de la app.
3. Si lo rechazan, quien lo creó sube el borrador corregido y lo **reenvía a
   revisión** (`reenviar_comunicado`): vuelve a quedar pendiente con el
   **mismo número**.
4. La decisión y el comentario quedan en el historial del radicado, igual que
   los cambios de área/estado.

El jefe de cada usuario lo asigna un administrador en **Administración**
(columna "Jefe inmediato"). En el ERP de APL, *📬 Correspondencia → ⚙️ Áreas y
usuarios* sugiere el jefe de cada persona según su cargo y área en el Perfil
(`corr_jefes_perfil`). El permiso viejo `es_aprobador_comunicados` ya no se
usa. Los cambios de base están en `supabase/cambios_desde_erp/` (sql/204 y
sql/205 del ERP).

## 7. Seguridad (resumen)

- Todas las tablas tienen RLS habilitado. La visibilidad de lectura
  (`SELECT`) de radicados, sus adjuntos y su historial está restringida por
  área: cada usuario solo ve los radicados de su propia área o los que él
  mismo creó. Los usuarios con rol `admin` ven absolutamente todo, sin
  restricción.
  > **Detalle técnico importante**: esa política de `SELECT` compara las
  > columnas de la fila directamente (`area_actual_id = mi_area_id() or ...`)
  > en vez de reutilizar la función `puede_gestionar_radicado(id)` (que sí se
  > usa para `UPDATE`). Volver a consultar `radicados` por `id` desde dentro
  > de una política de `SELECT` sobre esa misma tabla rompe `INSERT ...
  > RETURNING`: Postgres no ve la fila recién insertada en esa sub-consulta y
  > rechaza la respuesta con "new row violates row-level security policy",
  > aunque la fila sí cumpliría la condición. Si necesitas tocar esta
  > política, mantén la comparación inline.
- Cambiar de área/estado un radicado (`UPDATE`) solo lo puede hacer quien
  pertenece al área actual del radicado, quien lo creó, o un admin — esto se
  hace vía la función `reasignar_radicado` (RPC) o directamente por
  `update`, ambos caminos están protegidos por la misma política RLS.
- Solo el revisor del comunicado (el jefe inmediato de quien lo creó) o un
  administrador, y nunca quien lo creó, puede aprobar/rechazar un comunicado
  o subir su versión final (`categoria = 'final'`) — protegido con
  `corr_puede_decidir` en la política de `radicado_adjuntos` y en un trigger
  sobre `radicados` que revierte `estado_aprobacion` (y `revisor_id`) si lo
  cambia cualquier otra persona. El revisor ve el comunicado, sus adjuntos y
  su historial aunque sea de otra área.
- Los adjuntos del bucket `adjuntos` solo los ve, sube o borra quien puede
  gestionar ese radicado (ruta `<id del radicado>/<archivo>`).
- Nadie puede auto-asignarse el rol `admin` ni cambiar su propia área ni su
  jefe inmediato: un
  trigger en `profiles` revierte esos campos si quien edita no es admin. El
  alta de perfiles ocurre únicamente vía un trigger sobre `auth.users`, nunca
  por un `INSERT` directo del cliente.
- El número de radicado, año, consecutivo y creador se fijan siempre en el
  servidor (triggers), nunca confían en lo que mande el cliente.
- El registro de usuarios es abierto (cualquiera con la URL puede crear una
  cuenta); como mitigación de bajo costo, `robots.txt` bloquea indexación.
  Si necesitas restringirlo a un dominio de correo corporativo, puedes
  configurar un Auth Hook "Before User Created" desde el dashboard de
  Supabase (Authentication → Hooks) — no es necesario para el uso interno,
  pero queda documentado aquí como mejora opcional.

## 8. Notificación por webhook (Pabbly Connect)

Al crear cualquier radicado (entrada o salida), un trigger `AFTER INSERT` en
Postgres (`trg_radicados_notificar_webhook`, ver el final de
[`supabase/schema.sql`](supabase/schema.sql)) envía automáticamente un `POST`
a un webhook externo con los datos del radicado, incluyendo un campo `html`
ya formateado (tarjeta con número, asunto, remitente/destinatario, área,
fecha y un botón "Ver radicado") listo para usarse como cuerpo de un correo
en un escenario de Pabbly Connect u otra herramienta de automatización.

- La URL del webhook **vive únicamente en la base de datos** (dentro de la
  función, en el proyecto de Supabase), nunca en este repositorio ni en el
  código del cliente — así no queda expuesta en el repo público de GitHub.
- Requiere la extensión `pg_net` (`create extension if not exists pg_net;`),
  ya habilitada en el proyecto de producción.
- El envío es asíncrono (no bloquea la creación del radicado) y cualquier
  falla del webhook se ignora silenciosamente: nunca puede impedir que se
  cree un radicado.
- Para cambiar la URL del webhook, edita la línea `url := '...'` dentro de
  `trg_radicados_notificar_webhook` directamente en el SQL Editor de
  Supabase.

## 9. Prueba end-to-end sugerida

1. Ejecuta `schema.sql`; confirma las áreas y las tablas con RLS activo.
2. Confirma el bucket `adjuntos` (privado).
3. Sirve la app (`npx serve .`) y regístrate como usuario A en un área.
4. Promuévelo a admin por SQL (paso 3 de este README) y confirma que ve
   "Administración".
5. Registra un usuario B en un área distinta.
6. Como A: crea un radicado de entrada (debería salir `2026-ENT-0001`), otro
   más (`2026-ENT-0002`), y uno de salida (`2026-SAL-0001`, consecutivo
   independiente).
7. Adjunta un archivo al radicado y verifica que se pueda abrir desde el
   detalle.
8. Como B (sin ser creador/admin/área actual del radicado): intenta
   reasignarlo o cambiarle el estado → debe fallar.
9. Como A: reasigna ese radicado al área de B. Como B: ahora sí debe poder
   gestionarlo, y el historial debe mostrar el cambio de área.
10. Instala la PWA desde el navegador y ábrela en modo standalone.
11. Desconecta la red y recarga: el shell debe seguir cargando desde caché;
    el banner de "sin conexión" debe aparecer.
12. Como A (admin): en Administración ponle a B un jefe inmediato C. Como B:
    crea un comunicado con un borrador adjunto (sale `2026-COM-0001`); el
    detalle dice "Lo revisa C".
13. Como B: no ve botones de aprobar, y por la API `decidir_comunicado` falla
    ("Nadie aprueba su propio comunicado"). Como otro usuario del área de B:
    también falla.
14. Como C: entra al comunicado (aunque sea de otra área), sube la versión
    final y apruébalo → "Aprobado", el adjunto final queda marcado y el
    historial registra la decisión con el comentario. (Si lo rechaza, B lo
    reenvía y vuelve a pendiente con el mismo número.)
