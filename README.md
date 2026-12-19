# LUNA

Inspector y adaptador local agnóstico de proveedores para consultas DNI y RUC, escrito en Python vanilla (solo librería estándar) y HTML/CSS/JavaScript vanilla con ES Modules nativos.

LUNA permite conectar cualquier API REST de consulta de identidad cambiando únicamente variables de entorno: construcción de la petición, autenticación, extracción de datos y mapeo al contrato normalizado. El frontend muestra la tabla del Contrato Normalizado LUNA, el visor del payload crudo del proveedor y permite descargar fichas ejecutivas en PDF sin dependencias externas.

## Arquitectura: Monolito Modular

El proyecto separa estrictamente backend y frontend, organizando cada dominio en módulos de responsabilidad única:

```text
LUNA/
├── .env.example
├── .gitignore
├── LICENSE
├── README.md
├── backend/
│   ├── __init__.py
│   ├── main.py                        # Punto de entrada y ensamblado de dependencias
│   ├── core/
│   │   ├── config.py                  # Cargador nativo de .env y AppConfig
│   │   └── server.py                  # ThreadingHTTPServer concurrente, rutas API y estáticos
│   └── modules/
│       ├── providers/
│       │   ├── base.py                # Contrato base IdentityProvider / ProviderResponse
│       │   └── http_adapter.py        # Transporte HTTP configurable
│       ├── identity/
│       │   ├── contracts.py           # Contrato canónico LUNA y normalización
│       │   ├── service.py             # Validación y orquestación de consultas
│       │   └── router.py              # Endpoint /api/v1/identity/consultar
│       └── reports/
│           ├── pdf_builder.py         # Motor PDF 1.4 nativo en Python puro
│           ├── templates.py           # Transformación a ficha humana en español
│           ├── service.py             # Orquestación consulta + PDF
│           └── router.py              # Endpoint /api/v1/reports/pdf
└── frontend/
    ├── index.html                     # Shell HTML
    ├── assets/css/
    │   ├── tokens.css                 # Variables, paleta, tipografías y reset
    │   ├── layout.css                 # Contenedores, búsqueda y tarjeta de estado
    │   └── components.css             # Resumen, tabla de contrato y editor JSON
    └── src/
        ├── main.js                    # Orquestador de la UI
        ├── services/identityApi.js    # Cliente HTTP del backend
        └── modules/
            ├── search/searchForm.js
            └── inspector/
                ├── summaryView.js
                ├── contractTable.js
                └── jsonEditorView.js
```

Flujo de una consulta: `router` → `IdentityService` (valida DNI de 8 dígitos o RUC de 11) → `ConfigurableHttpProvider` (transporte y auth) → `IdentityNormalizer` (aliases y contrato LUNA) → clasificación semántica, métricas y respuesta uniforme.

La interfaz usa un layout dividido en dos columnas iguales (50% / 50%) en escritorio: a la izquierda la búsqueda y el contrato normalizado; a la derecha el visor `raw-response.json` con posición sticky y scroll interno. Por debajo de `960px` colapsa a una sola columna.

## API local de consulta

El frontend consulta mediante `POST /api/v1/identity/consultar` con `Content-Type: application/json` para evitar exponer DNI/RUC en URLs y logs:

```json
{
  "tipo": "dni",
  "numero": "61298912"
}
```

Respuesta uniforme (los valores son reales, no simulados):

```json
{
  "status": 200,
  "semantic_status": "success",
  "provider": "apisperu",
  "endpoint": "/dni/61298912",
  "requested_at": "2026-12-19T15:30:25.120Z",
  "timings": { "provider_ms": 84.42, "luna_ms": 0.83 },
  "normalization": {
    "mapped_fields": 5,
    "total_fields": 7,
    "coverage_percent": 71.43,
    "missing_fields": ["apellidoMaterno", "codVerifica"]
  },
  "error": null,
  "raw": {},
  "normalized": { "tipo": "dni", "fields": {}, "mappings": {} }
}
```

- `semantic_status`: `success`, `partial`, `mapping_error`, `not_found`, `invalid_request`, `invalid_response`, `provider_auth_error`, `rate_limited`, `provider_busy` o `provider_error`.
- `provider_busy` devuelve HTTP `503` con cabecera `Retry-After: 2` cuando se alcanza el límite de consultas simultáneas al proveedor (`PROVIDER_MAX_CONCURRENT_REQUESTS`, entero 1–16, por defecto 4). No confundir con HTTP `429` del proveedor externo.
- `provider_ms` mide la petición externa completa; `luna_ms` mide solo el procesamiento local (normalización, clasificación y respuesta). `requested_at` es UTC ISO 8601.
- `normalization` excluye de la cobertura los campos calculados por LUNA (`computed`).
- Los errores controlados usan `{"error": {"code": "...", "message": "..."}}` y nunca exponen excepciones internas ni secretos.
- El campo `endpoint` se sanea para visualización: los números de documento en rutas se enmascaran (`/dni/••••8912`) y los query strings sensibles se ocultan (`?••••`).
- Se conservan temporalmente `GET /api/v1/identity/consultar` y `GET /api/consultar` como rutas heredadas por compatibilidad; el frontend nunca las usa y los logs no registran sus parámetros query.

## Diagnóstico local

- `GET /api/v1/health`: comprueba solo que LUNA está activo (`status`, `service`, `version`), sin red externa ni datos sensibles.
- `GET /api/v1/diagnostics/config`: muestra estados no sensibles de servidor, proveedor, autenticación configurada (booleanos), mapeos presentes y validación; nunca devuelve tokens ni valores de `Authorization`.
- `POST /api/v1/diagnostics/provider`: comprueba la ruta opcional `PROVIDER_HEALTH_PATH` (relativa a `PROVIDER_BASE_URL`) usando la autenticación configurada, timeout y latencia real. Si no está configurada responde `not_configured` sin llamar al proveedor. Diferencia conexión, autenticación rechazada, ruta no disponible, timeout y error de red. El botón `Probar proveedor` solo se ejecuta al pulsarlo.
- Por defecto, un HTTP 2xx del endpoint de salud solo confirma conexión (`authentication: "unknown"`); no se asume que la ruta sea protegida. Con `PROVIDER_HEALTH_AUTH_REQUIRED=true` y credencial enviada, un 2xx puede reportar `accepted` únicamente si el proveedor documenta que el endpoint requiere autenticación. HTTP 401/403 reportan `rejected`; timeout, error de red, 404 y ausencia de credenciales mantienen `unknown`.

## Validación de configuración y seguridad

- `AppConfig.validate()` devuelve errores y advertencias estructurados (`[CONFIG ERROR]` / `[CONFIG WARNING]`). Los errores impiden el arranque; las advertencias (por ejemplo token ausente) no bloquean la interfaz local.
- Se validan `SERVER_PORT` (1–65535), `PROVIDER_TIMEOUT` (0–120 s), `PROVIDER_BASE_URL` HTTP/HTTPS sin credenciales embebidas, paths con `{numero}`, método de autenticación y aliases de mapeo.
- Los logs solo muestran método, ruta y código HTTP (`[LUNA] POST /api/v1/identity/consultar -> 200`), nunca DNI, RUC, bodies, tokens ni query strings.
- Los cuerpos POST se limitan a 16 KB (HTTP 413 si se exceden) y deben ser objetos JSON UTF-8 válidos.
- El servidor mantiene `127.0.0.1` por defecto y advierte si se expone en una interfaz pública.

## Inspector JSON avanzado

El visor `raw-response.json` permite buscar claves y valores (con contador y resaltado), expandir/colapsar nodos individuales de objetos y arrays, copiar rutas JSON (`$.data.persona.nombres`, `$.telefonos[0]`, con corchetes para claves especiales), expandir cadenas largas con `Ver más`/`Ver menos`, alternar formateado/minificado y conservar la numeración de líneas y el copiado completo. Las tablas del contrato truncan valores extensos con las mismas acciones y copian el valor completo.

- La búsqueda usa debounce (160 ms) y un índice construido al recibir cada JSON; los recorridos son iterativos y aplican límites de profundidad, nodos renderizados y coincidencias. Las ramas grandes se colapsan automáticamente y el renderizado se monta por lotes.
- El botón `Ocultar datos` (alternable con `aria-pressed`) enmascara en pantalla y al copiar valores de claves sensibles como DNI/RUC, documentos, nombres, apellidos, nacimiento, teléfonos, correos y direcciones, incluidos objetos/arrays anidados. El objeto original no se modifica; esta opción es una ayuda visual, no una frontera de seguridad frente a herramientas de desarrollo.
- Si el documento o tipo cambian tras una consulta exitosa, el resultado visible se marca como obsoleto (`Resultado anterior · El documento ha cambiado.`), se bloquean `Descargar PDF` y `Copiar Normalizado`, y se recupera automáticamente si el formulario vuelve a coincidir con la consulta mostrada. Cambiar el formulario durante una petición activa aborta la petición local y evita respuestas tardías cruzadas.

## Pruebas locales y CI

Backend (sin dependencias externas, proveedores simulados):

```bash
python -m compileall -q backend tests
python -m unittest discover -s tests -v
```

Frontend (requiere Node.js LTS, sin `npm install`):

```bash
node --check frontend/src/main.js
node --test tests/frontend/frontend.test.mjs
```

El pipeline `.github/workflows/ci.yml` se ejecuta en `push`, `pull_request` y `workflow_dispatch`, con permisos mínimos (`contents: read`), concurrencia por rama/PR y acciones oficiales fijadas a SHA completo. Jobs: `backend-tests` (Python 3.10 y 3.14), `frontend-tests` (Node 22 y 24) y `ci-result` consolidado. `ci-result` usa `if: ${{ !cancelled() }}` y verifica explícitamente que ambos resultados sean `success`, por lo que fallos u omisiones hacen fallar el consolidado sin ocultar errores. No despliega, no publica y no usa secretos ni llamadas a proveedores reales.

Para protección de ramas, el propietario del repositorio puede configurar en GitHub **Settings → Rules → Rulesets**: exigir Pull Requests, exigir los checks `backend-tests`, `frontend-tests` y `ci-result`, y bloquear merges con pruebas fallidas. Esta configuración es manual y no se modifica desde el código.

## Configuración y ejecución

1. Copia la plantilla y edita `.env`:

   ```bash
   cp .env.example .env
   ```

2. Configura servidor, proveedor, autenticación y mapeos en `.env`:

   ```env
   SERVER_HOST=127.0.0.1
   SERVER_PORT=8000

   PROVIDER_NAME=apisperu
   PROVIDER_BASE_URL=https://dniruc.apisperu.com/api/v1
   PROVIDER_DNI_PATH=/dni/{numero}
   PROVIDER_RUC_PATH=/ruc/{numero}
   PROVIDER_TIMEOUT=10
   PROVIDER_DATA_ROOT=

   PROVIDER_AUTH_TYPE=bearer
   PROVIDER_AUTH_KEY=Authorization
   PROVIDER_AUTH_PREFIX=Bearer
   PROVIDER_TOKEN=tu_token_aqui

   MAP_DNI_DOCUMENTO=dni
   MAP_DNI_NOMBRES=nombres
   MAP_DNI_APELLIDO_PATERNO=apellidoPaterno
   MAP_DNI_APELLIDO_MATERNO=apellidoMaterno
   MAP_DNI_NOMBRE_COMPLETO=nombreCompleto,nombresCompletos
   MAP_DNI_COD_VERIFICA=codVerifica
   MAP_DNI_COD_VERIFICA_LETRA=codVerificaLetra
   ```

   Las variables `MAP_RUC_*` siguen el mismo esquema; consulta `.env.example` para la lista completa.

3. Inicia el servidor desde la raíz del proyecto (cualquiera de las dos formas):

   ```bash
   python3 -m backend.main
   ```

   ```bash
   python3 backend/main.py
   ```

4. Abre <http://127.0.0.1:8000> en el navegador. La API principal es `POST /api/v1/identity/consultar` con cuerpo JSON `{"tipo":"dni|ruc","numero":"..."}` (las rutas GET anteriores quedan como compatibilidad heredada).

## Reportes PDF ejecutivos

El módulo `backend/modules/reports/` genera fichas PDF 1.4 ejecutivas con la librería estándar de Python (sin `pip` ni dependencias externas). Transforma el contrato normalizado a etiquetas humanas en español, excluyendo metadatos técnicos del proveedor. El servidor usa `ThreadingHTTPServer` con `daemon_threads` y `allow_reuse_address` para atender peticiones concurrentes y permitir reinicios limpios.

- **Endpoint principal:** `POST /api/v1/reports/pdf` con `Content-Type: application/json` y cuerpo `{"normalized": {...}, "semantic_status": "success|partial"}`. El frontend reutiliza los datos ya consultados y el servidor genera el PDF sin volver a llamar al proveedor externo.
- **Fallback compatible:** `GET /api/v1/reports/pdf?tipo=<dni|ruc>&numero=<digitos>` (realiza la consulta al proveedor; ruta heredada).
- **Respuesta exitosa:** `application/pdf` con `Content-Disposition: attachment; filename="reporte-dni-<numero>.pdf"` o `reporte-ruc-<numero>.pdf`. Las respuestas parciales se etiquetan como «Información parcial»; no se genera PDF para `mapping_error` ni respuestas inválidas.
- **Errores controlados en JSON:** `400` (datos/parámetros inválidos o mapeo no disponible), `404` (documento no encontrado) y `502` (fallo del proveedor), con `{"error":{"code":"...","message":"..."}}`.
- **Interfaz:** botón `Descargar PDF` debajo del visor JSON, habilitado tras consultas `success` o `partial` con datos útiles y con estados `Generando...`, `Descargado` y `Error al generar`. El PDF incluye encabezado con fecha de emisión, bloque destacado del titular/entidad, tabla de datos sin campos vacíos y pie de página con numeración.
- **Conexiones:** respuestas con `HTTP/1.1` y `Connection: close`, manejo de cierres abruptos (`BrokenPipeError`/`ConnectionResetError`) y `204 No Content` para `/favicon.ico`.

## Adaptar otro proveedor

Solo cambia las variables `PROVIDER_*` y `MAP_*` en `.env`, sin tocar código. Ejemplo con autenticación por query (la clave `token` es el nombre del parámetro en la URL; el valor real se toma de `PROVIDER_TOKEN`):

```env
PROVIDER_NAME=apisnet
PROVIDER_BASE_URL=https://api.apis.net.pe/v1
PROVIDER_DNI_PATH=/dni?numero={numero}
PROVIDER_RUC_PATH=/ruc?numero={numero}
PROVIDER_DATA_ROOT=result.persona
PROVIDER_AUTH_TYPE=query
PROVIDER_AUTH_KEY=token
PROVIDER_AUTH_PREFIX=
PROVIDER_TOKEN=tu_token_aqui

MAP_DNI_DOCUMENTO=numeroDocumento
MAP_DNI_NOMBRES=nombres
MAP_DNI_APELLIDO_PATERNO=apellidoPaterno
MAP_DNI_APELLIDO_MATERNO=apellidoMaterno
MAP_DNI_NOMBRE_COMPLETO=nombreCompleto
```

Notas:

- `PROVIDER_AUTH_TYPE` acepta `bearer`, `query`, `header` o `none`.
- `APP_AUTHOR_NAME`, `APP_AUTHOR_URL`, `APP_REPO_NAME` y `APP_REPO_URL` son opcionales y configuran los créditos del pie de página mediante `GET /api/v1/meta`. Si las URLs faltan o no son `http/https`, el pie permanece oculto.
- Cada `MAP_*` acepta varios alias separados por coma; se usa el primer valor no vacío encontrado.
- `PROVIDER_DATA_ROOT` admite rutas anidadas con puntos, por ejemplo `data` o `result.persona`.
- Si el documento no viene en la respuesta, el adaptador lo rellena con el número consultado. Si falta `nombreCompleto` en DNI, se calcula a partir de nombres y apellidos. Ambos casos se marcan como `computed` / `calculado`.
