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

Flujo de una consulta: `router` → `IdentityService` (valida DNI de 8 dígitos o RUC de 11) → `ConfigurableHttpProvider` (transporte y auth) → `IdentityNormalizer` (aliases y contrato LUNA).

La interfaz usa un layout dividido en dos columnas iguales (50% / 50%) en escritorio: a la izquierda la búsqueda y el contrato normalizado; a la derecha el visor `raw-response.json` con posición sticky y scroll interno. Por debajo de `960px` colapsa a una sola columna.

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

4. Abre <http://127.0.0.1:8000> en el navegador. La API queda en `/api/v1/identity/consultar?tipo=<dni|ruc>&numero=<digitos>` (se conserva el alias `/api/consultar`).

## Reportes PDF ejecutivos

El módulo `backend/modules/reports/` genera fichas PDF 1.4 ejecutivas con la librería estándar de Python (sin `pip` ni dependencias externas). Transforma el contrato normalizado a etiquetas humanas en español, excluyendo metadatos técnicos del proveedor. El servidor usa `ThreadingHTTPServer` con `daemon_threads` y `allow_reuse_address` para atender peticiones concurrentes y permitir reinicios limpios.

- **Endpoint principal:** `POST /api/v1/reports/pdf` con `Content-Type: application/json` y cuerpo `{"normalized": {...}}`. El frontend reutiliza los datos ya consultados y el servidor genera el PDF sin volver a llamar al proveedor externo.
- **Fallback compatible:** `GET /api/v1/reports/pdf?tipo=<dni|ruc>&numero=<digitos>` (realiza la consulta al proveedor).
- **Respuesta exitosa:** `application/pdf` con `Content-Disposition: attachment; filename="reporte-dni-<numero>.pdf"` o `reporte-ruc-<numero>.pdf`.
- **Errores controlados en JSON:** `400` (datos/parámetros inválidos), `404` (documento no encontrado) y `502` (fallo del proveedor).
- **Interfaz:** botón `Descargar PDF` en la tarjeta de estado, habilitado solo tras una consulta exitosa y con estados `Generando...`, `Descargado` y `Error al generar`. El PDF incluye encabezado con fecha de emisión, bloque destacado del titular/entidad, tabla de datos sin campos vacíos y pie de página con numeración.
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
