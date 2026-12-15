# LUNA

Inspector local ligero escrito en Python (servidor HTTP) y JavaScript vanilla para auditar respuestas y contratos de consultas DNI y RUC de APIsPeru.

## Estructura

```
LUNA/
├── ApisPeru.py       # Servidor local y proxy de consultas a APIsPeru
├── static/
│   ├── index.html    # Interfaz del inspector
│   ├── app.js        # Lógica de consulta, resumen y visor JSON
│   └── styles.css    # Estilos
├── .env.example      # Variables de entorno de ejemplo
├── .gitignore
└── README.md
```

## Configuración y ejecución

1. Copia el archivo de ejemplo y coloca tu token de APIsPeru:

   ```bash
   cp .env.example .env
   ```

   Edita `.env`:

   ```env
   APISPERU_BASE_URL=https://dniruc.apisperu.com/api/v1
   APISPERU_TOKEN=tu_token_aqui
   ```

2. Inicia el servidor:

   ```bash
   python3 ApisPeru.py
   ```

3. Abre <http://127.0.0.1:8000> en el navegador.
