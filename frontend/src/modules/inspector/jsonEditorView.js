import { copyText } from "../../services/clipboard.js";
import { buildJsonPath } from "./jsonPath.js";

export const MAX_RENDER_DEPTH = 25;
export const MAX_RENDER_NODES = 1500;
export const MAX_SEARCH_MATCHES = 200;
export const MAX_SEARCH_DEPTH = 100;
export const MAX_SEARCH_ENTRIES = 50000;
export const AUTO_COLLAPSE_THRESHOLD = 50;
export const SEARCH_DEBOUNCE_MS = 160;
export const MASK_VALUE = "••••••";
const RENDER_BATCH_SIZE = 150;

const SENSITIVE_KEYS = new Set([
  "dni", "ruc", "documento", "numerodocumento", "numerodedocumento", "numerodni",
  "numeroruc", "documentonumero", "documentoidentidad", "numerodocumentoidentidad",
  "documentnumber", "documentid", "docnumber", "numerodoc", "nrodocumento",
  "nombres", "nombre", "nombrecompleto", "nombrescompletos", "apellidos", "apellido",
  "apellidopaterno", "apellidomaterno", "primerapellido", "segundoapellido",
  "nombresyapellidos", "nombresapellidos", "firstname", "lastname", "firstlastname",
  "secondlastname", "fullname", "givenname", "familyname", "surname", "surnames",
  "fechanacimiento", "nacimiento", "birthdate", "dateofbirth", "dob",
  "telefono", "telefonos", "celular", "celulares", "telefonocelular", "phone", "phones",
  "mobile", "movil", "whatsapp", "phonenumber", "mobilephone", "contactphone",
  "telephone", "telephones",
  "correo", "correoelectronico", "correos", "email", "emails", "mail", "emailaddress",
  "direccion", "direccionfiscal", "direccioncompleta", "direcciondomicilio", "domicilio",
  "address", "addressstreet", "ubicacion", "ubicacionpersonal", "departamento",
  "provincia", "distrito", "ubigeo", "localidad", "ciudad",
]);

export function esClaveSensible(clave) {
  const normalizada = String(clave ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
  if (!normalizada) return false;
  if (SENSITIVE_KEYS.has(normalizada)) return true;
  return (
    /^(numero|nro|num|number|id)?(documento|document)(numero|number|nro|id)?$/.test(normalizada) &&
    normalizada !== "documento"
      ? true
      : /(numero|nro|number|id)(documento|document)|(documento|document)(numero|number|nro|id)/.test(normalizada)
  );
}

export function enmascararDatos(raw) {
  if (raw === null || typeof raw !== "object") return raw;
  const raiz = Array.isArray(raw) ? [] : {};
  const pila = [{ original: raw, copia: raiz, ramaEnmascarada: false }];
  while (pila.length) {
    const { original, copia, ramaEnmascarada } = pila.pop();
    if (Array.isArray(original)) {
      for (let i = original.length - 1; i >= 0; i -= 1) {
        const valor = original[i];
        if (valor !== null && typeof valor === "object") {
          const sub = Array.isArray(valor) ? [] : {};
          copia[i] = sub;
          pila.push({ original: valor, copia: sub, ramaEnmascarada });
        } else {
          copia[i] = ramaEnmascarada ? MASK_VALUE : valor;
        }
      }
    } else {
      const claves = Object.keys(original);
      for (let i = claves.length - 1; i >= 0; i -= 1) {
        const clave = claves[i];
        const valor = original[clave];
        const sensible = ramaEnmascarada || esClaveSensible(clave);
        if (valor !== null && typeof valor === "object") {
          const sub = Array.isArray(valor) ? [] : {};
          copia[clave] = sub;
          pila.push({ original: valor, copia: sub, ramaEnmascarada: sensible });
        } else {
          copia[clave] = sensible ? MASK_VALUE : valor;
        }
      }
    }
  }
  return raiz;
}

export function serializarJson(raw, { minificado = false, privacidad = false } = {}) {
  const data = privacidad ? enmascararDatos(raw) : raw;
  return minificado ? JSON.stringify(data) : JSON.stringify(data, null, 2);
}

export function construirIndice(raw) {
  const indice = [];
  const pila = [{
    value: raw,
    segments: [],
    keyName: null,
    isArrayItem: false,
    maskedParent: false,
    depth: 0,
  }];
  while (pila.length && indice.length < MAX_SEARCH_ENTRIES) {
    const { value, segments, keyName, isArrayItem, maskedParent, depth } = pila.pop();
    const keyStr = !isArrayItem && keyName !== null && keyName !== undefined ? String(keyName) : null;
    const sensitive = maskedParent || (keyStr !== null && esClaveSensible(keyStr));
    const isContainer = value !== null && typeof value === "object";
    indice.push({
      segments,
      pathKey: JSON.stringify(segments),
      keyLower: keyStr !== null ? keyStr.toLowerCase() : null,
      value: isContainer ? null : value,
      isContainer,
      sensitive,
    });
    if (isContainer && depth < MAX_SEARCH_DEPTH) {
      if (Array.isArray(value)) {
        for (let i = value.length - 1; i >= 0; i -= 1) {
          pila.push({
            value: value[i],
            segments: [...segments, i],
            keyName: null,
            isArrayItem: true,
            maskedParent: sensitive,
            depth: depth + 1,
          });
        }
      } else {
        const claves = Object.keys(value);
        for (let i = claves.length - 1; i >= 0; i -= 1) {
          const clave = claves[i];
          pila.push({
            value: value[clave],
            segments: [...segments, clave],
            keyName: clave,
            isArrayItem: false,
            maskedParent: sensitive,
            depth: depth + 1,
          });
        }
      }
    }
  }
  return indice;
}

export function buscarEnIndice(indice, consulta, { privacidad = false } = {}) {
  const q = String(consulta ?? "").trim().toLowerCase();
  const matches = new Set();
  const ancestors = new Set();
  let count = 0;
  let truncated = false;
  if (!q) return { matches, ancestors, count, truncated };

  for (const entrada of indice) {
    let coincide = entrada.keyLower !== null && entrada.keyLower.includes(q);
    if (!coincide && !entrada.isContainer) {
      const textoValor = privacidad && entrada.sensitive
        ? MASK_VALUE
        : entrada.value === null
          ? "null"
          : String(entrada.value);
      coincide = textoValor.toLowerCase().includes(q);
    }
    if (!coincide) continue;
    if (count >= MAX_SEARCH_MATCHES) {
      truncated = true;
      break;
    }
    count += 1;
    matches.add(entrada.pathKey);
    for (let i = 0; i < entrada.segments.length - 1; i += 1) {
      ancestors.add(JSON.stringify(entrada.segments.slice(0, i + 1)));
    }
  }
  return { matches, ancestors, count, truncated };
}

export function buscarCoincidencias(raw, consulta, opciones = {}) {
  return buscarEnIndice(construirIndice(raw), consulta, opciones);
}

export function calcularColapsadosIniciales(raw) {
  const colapsados = new Set();
  const pila = [{ value: raw, segments: [], depth: 0 }];
  while (pila.length) {
    const { value, segments, depth } = pila.pop();
    if (value === null || typeof value !== "object") continue;
    const claves = Array.isArray(value)
      ? value.map((_, idx) => idx)
      : Object.keys(value);
    if (claves.length > AUTO_COLLAPSE_THRESHOLD || depth >= MAX_RENDER_DEPTH) {
      colapsados.add(JSON.stringify(segments));
      continue;
    }
    for (let i = claves.length - 1; i >= 0; i -= 1) {
      const clave = claves[i];
      pila.push({ value: value[clave], segments: [...segments, clave], depth: depth + 1 });
    }
  }
  return colapsados;
}

function escaparHtml(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

function resaltarLinea(linea) {
  return linea.replace(
    /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g,
    (match) => {
      let cls = "j-num";
      if (/^"/.test(match)) {
        cls = /:$/.test(match) ? "j-key" : "j-str";
      } else if (match === "null") {
        cls = "j-null";
      } else if (match === "true" || match === "false") {
        cls = "j-bool";
      }
      return `<span class="${cls}">${escaparHtml(match)}</span>`;
    }
  );
}

function formatearBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(2)} KB`;
}

function pathKeyOf(segments) {
  return JSON.stringify(segments);
}

function crearTextoConResaltado(texto, clase, consulta) {
  const span = document.createElement("span");
  if (clase) span.className = clase;
  const textoStr = String(texto);
  if (!consulta) {
    span.textContent = textoStr;
    return span;
  }
  const lowerTexto = textoStr.toLowerCase();
  const lowerConsulta = consulta.toLowerCase();
  if (!lowerTexto.includes(lowerConsulta)) {
    span.textContent = textoStr;
    return span;
  }
  let pos = 0;
  while (pos < textoStr.length) {
    const idx = lowerTexto.indexOf(lowerConsulta, pos);
    if (idx === -1) {
      span.appendChild(document.createTextNode(textoStr.slice(pos)));
      break;
    }
    if (idx > pos) span.appendChild(document.createTextNode(textoStr.slice(pos, idx)));
    const mark = document.createElement("span");
    mark.className = "json-match";
    mark.textContent = textoStr.slice(idx, idx + consulta.length);
    span.appendChild(mark);
    pos = idx + consulta.length;
  }
  return span;
}

function textoSimple(texto, clase) {
  const span = document.createElement("span");
  if (clase) span.className = clase;
  span.textContent = texto;
  return span;
}

function claseValorOriginal(value) {
  if (typeof value === "string") return "j-str";
  if (typeof value === "number") return "j-num";
  if (typeof value === "boolean") return "j-bool";
  if (value === null) return "j-null";
  return "json-punct";
}

export function createJsonEditorView({
  root,
  body,
  meta,
  buttonFormat,
  buttonCollapse,
  buttonCopy,
  privacyButton = null,
  searchInput = null,
  searchCount = null,
  searchClear = null,
}) {
  let rawData = null;
  let minificado = false;
  let colapsado = false;
  let timerCopia = null;
  let query = "";
  let collapsedPaths = new Set();
  let collapsedAntesBusqueda = null;
  let expandedStrings = new Set();
  let indiceBusqueda = [];
  let privacidadActiva = false;
  let debounceTimer = null;
  let renderVersion = 0;
  let frameHandle = null;
  let frameKind = null;

  function textoActivo() {
    if (rawData === null) return "";
    return serializarJson(rawData, { minificado, privacidad: privacidadActiva });
  }

  function actualizarMeta() {
    const texto = textoActivo();
    const lineas = texto ? texto.split("\n").length : 1;
    const plural = lineas === 1 ? "línea" : "líneas";
    meta.textContent = `${lineas} ${plural} · ${formatearBytes(new Blob([texto]).size)}`;
  }

  function actualizarBotonPrivacidad() {
    if (!privacyButton) return;
    privacyButton.setAttribute("aria-pressed", String(privacidadActiva));
    privacyButton.classList.toggle("active", privacidadActiva);
    privacyButton.textContent = privacidadActiva ? "Mostrar datos" : "Ocultar datos";
  }

  function cancelarRenderPendiente() {
    renderVersion += 1;
    if (frameHandle !== null) {
      if (frameKind === "raf" && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frameHandle);
      else clearTimeout(frameHandle);
      frameHandle = null;
      frameKind = null;
    }
  }

  function crearBotonRuta(segments) {
    const path = buildJsonPath(segments);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "json-path-btn";
    btn.textContent = "copiar ruta";
    btn.title = path;
    btn.setAttribute("aria-label", `Copiar ruta ${path}`);
    let timer = null;
    btn.addEventListener("click", async (event) => {
      event.stopPropagation();
      btn.disabled = true;
      btn.textContent = "Copiando...";
      try {
        await copyText(path);
        btn.textContent = "Copiado";
      } catch (_) {
        btn.textContent = "No se pudo copiar";
      } finally {
        btn.disabled = false;
        clearTimeout(timer);
        timer = setTimeout(() => {
          btn.textContent = "copiar ruta";
        }, 1400);
      }
    });
    return btn;
  }

  function crearBotonExpandir(pathKey, expandido) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "json-expand-btn";
    btn.textContent = expandido ? "Ver menos" : "Ver más";
    btn.setAttribute("aria-expanded", String(expandido));
    btn.addEventListener("click", () => {
      if (expandido) expandedStrings.delete(pathKey);
      else expandedStrings.add(pathKey);
      renderTree();
    });
    return btn;
  }

  function crearFila(numero, nodes) {
    const fila = document.createElement("div");
    fila.className = "json-line";

    const gutter = document.createElement("span");
    gutter.className = "json-gutter";
    gutter.textContent = String(numero);

    const contenido = document.createElement("span");
    contenido.className = "json-content";
    nodes.forEach((node) => contenido.appendChild(node));

    fila.append(gutter, contenido);
    return fila;
  }

  function renderMinified() {
    cancelarRenderPendiente();
    const texto = textoActivo() || "null";
    const fila = document.createElement("div");
    fila.className = "json-line";

    const gutter = document.createElement("span");
    gutter.className = "json-gutter";
    gutter.textContent = "1";

    const contenido = document.createElement("span");
    contenido.className = "json-content";
    contenido.innerHTML = resaltarLinea(texto) || " ";

    fila.append(gutter, contenido);
    body.replaceChildren(fila);
    actualizarMeta();
  }

  function montarLineas(lineas, version) {
    if (version !== renderVersion) return;
    if (lineas.length <= RENDER_BATCH_SIZE) {
      const fragmento = document.createDocumentFragment();
      lineas.forEach((nodes, idx) => fragmento.appendChild(crearFila(idx + 1, nodes)));
      body.replaceChildren(fragmento);
      return;
    }

    body.replaceChildren();
    const pendiente = document.createElement("div");
    pendiente.className = "editor-pending";
    let siguiente = 0;

    const paso = () => {
      if (version !== renderVersion) return;
      const fin = Math.min(siguiente + RENDER_BATCH_SIZE, lineas.length);
      const fragmento = document.createDocumentFragment();
      for (; siguiente < fin; siguiente += 1) {
        fragmento.appendChild(crearFila(siguiente + 1, lineas[siguiente]));
      }
      body.appendChild(fragmento);
      if (siguiente < lineas.length) {
        pendiente.textContent = `Renderizando… ${siguiente}/${lineas.length} nodos`;
        body.appendChild(pendiente);
        if (typeof requestAnimationFrame === "function") {
          frameKind = "raf";
          frameHandle = requestAnimationFrame(paso);
        } else {
          frameKind = "timeout";
          frameHandle = setTimeout(paso, 0);
        }
      } else if (pendiente.parentNode === body) {
        pendiente.remove();
      }
    };
    paso();
  }

  function renderTree() {
    cancelarRenderPendiente();
    const version = renderVersion;
    const searchInfo = query
      ? buscarEnIndice(indiceBusqueda, query, { privacidad: privacidadActiva })
      : null;

    if (query && searchInfo.count === 0) {
      const vacio = document.createElement("div");
      vacio.className = "editor-empty";
      vacio.textContent = `Sin coincidencias para "${query}".`;
      body.replaceChildren(vacio);
      if (searchCount) searchCount.textContent = "0 coincidencias";
      actualizarMeta();
      return;
    }

    if (query && searchInfo) {
      for (const pathKey of searchInfo.ancestors) collapsedPaths.delete(pathKey);
      const plural = searchInfo.count === 1 ? "coincidencia" : "coincidencias";
      if (searchCount) {
        searchCount.textContent = `${searchInfo.count}${searchInfo.truncated ? "+" : ""} ${plural}`;
      }
    } else if (searchCount) {
      searchCount.textContent = "";
    }

    const lineas = [];
    let truncado = false;

    function addLine(nodes) {
      if (lineas.length >= MAX_RENDER_NODES) {
        truncado = true;
        return false;
      }
      lineas.push(nodes);
      return true;
    }

    function renderNode(value, segments, depth, keyName, isArrayItem, info, maskedParent) {
      if (lineas.length >= MAX_RENDER_NODES) {
        truncado = true;
        return;
      }
      const pathKey = pathKeyOf(segments);
      if (info && segments.length > 0) {
        if (!info.matches.has(pathKey) && !info.ancestors.has(pathKey)) return;
      }

      const sensible = maskedParent || (
        !isArrayItem && keyName !== null && keyName !== undefined && esClaveSensible(keyName)
      );
      const pad = "  ".repeat(depth);
      const esObjeto = value !== null && typeof value === "object";
      const keyPrefixNodes = () => {
        const nodes = [];
        if (isArrayItem) {
          nodes.push(textoSimple(`[${keyName}]: `, "json-punct"));
        } else if (keyName !== null && keyName !== undefined) {
          nodes.push(crearTextoConResaltado(JSON.stringify(String(keyName)), "j-key", query));
          nodes.push(textoSimple(": ", "json-punct"));
        }
        return nodes;
      };

      if (esObjeto) {
        const esArray = Array.isArray(value);
        const entradas = esArray
          ? value.map((item, idx) => [idx, item])
          : Object.entries(value);
        const vacio = entradas.length === 0;
        const limiteProfundidad = depth >= MAX_RENDER_DEPTH;
        const estaColapsado = !vacio && (collapsedPaths.has(pathKey) || limiteProfundidad);

        const nodes = [document.createTextNode(pad)];
        if (vacio) {
          nodes.push(textoSimple(" ", "json-toggle-spacer"));
        } else {
          const toggle = document.createElement("button");
          toggle.type = "button";
          toggle.className = "json-toggle";
          toggle.textContent = estaColapsado ? "▸" : "▾";
          toggle.setAttribute("aria-expanded", String(!estaColapsado));
          toggle.setAttribute("aria-label", estaColapsado ? "Expandir nodo" : "Colapsar nodo");
          if (!limiteProfundidad) {
            toggle.addEventListener("click", () => {
              if (collapsedPaths.has(pathKey)) collapsedPaths.delete(pathKey);
              else collapsedPaths.add(pathKey);
              renderTree();
            });
          } else {
            toggle.disabled = true;
          }
          nodes.push(toggle);
        }
        nodes.push(...keyPrefixNodes());
        nodes.push(textoSimple(esArray ? `[${entradas.length}]` : `{${entradas.length}}`, "json-punct"));
        if (limiteProfundidad) nodes.push(textoSimple(" · límite de profundidad", "json-count"));
        nodes.push(crearBotonRuta(segments));
        if (!addLine(nodes)) return;

        if (!vacio && !estaColapsado) {
          for (const [clave, hijo] of entradas) {
            renderNode(hijo, [...segments, clave], depth + 1, clave, esArray, info, sensible);
            if (truncado || lineas.length >= MAX_RENDER_NODES) break;
          }
          addLine([
            document.createTextNode(pad),
            textoSimple(" ", "json-toggle-spacer"),
            textoSimple(esArray ? "]" : "}", "json-punct"),
          ]);
        }
        return;
      }

      const nodes = [document.createTextNode(pad), textoSimple(" ", "json-toggle-spacer"), ...keyPrefixNodes()];
      const enmascararValor = privacidadActiva && sensible;
      if (enmascararValor) {
        nodes.push(textoSimple(MASK_VALUE, claseValorOriginal(value)));
      } else if (typeof value === "string") {
        const expandido = expandedStrings.has(pathKey) || (query && info && info.matches.has(pathKey));
        const truncadoTexto = value.length > 160 && !expandido;
        const mostrado = truncadoTexto ? value.slice(0, 160) : value;
        const texto = JSON.stringify(mostrado) + (truncadoTexto ? "…" : "");
        nodes.push(crearTextoConResaltado(texto, "j-str", query));
        if (value.length > 160) nodes.push(crearBotonExpandir(pathKey, Boolean(expandido)));
      } else if (typeof value === "number") {
        nodes.push(textoSimple(String(value), "j-num"));
      } else if (typeof value === "boolean") {
        nodes.push(textoSimple(String(value), "j-bool"));
      } else if (value === null) {
        nodes.push(textoSimple("null", "j-null"));
      } else {
        nodes.push(textoSimple(String(value), "json-punct"));
      }
      nodes.push(crearBotonRuta(segments));
      addLine(nodes);
    }

    renderNode(rawData, [], 0, null, false, searchInfo, false);
    if (truncado) {
      lineas.push([textoSimple(
        `Vista limitada a ${MAX_RENDER_NODES} nodos. Usa la búsqueda o colapsa ramas para inspeccionar el resto.`,
        "json-count"
      )]);
    }
    montarLineas(lineas, version);
    actualizarMeta();
  }

  function render() {
    if (rawData === null) {
      renderMinified();
      return;
    }
    if (minificado) renderMinified();
    else renderTree();
  }

  function ejecutarBusquedaDiferida() {
    debounceTimer = null;
    if (!searchInput || minificado) return;
    const nuevaQuery = searchInput.value.trim();
    if (nuevaQuery && collapsedAntesBusqueda === null) {
      collapsedAntesBusqueda = new Set(collapsedPaths);
    }
    if (!nuevaQuery && collapsedAntesBusqueda !== null) {
      collapsedPaths = new Set(collapsedAntesBusqueda);
      collapsedAntesBusqueda = null;
    }
    query = nuevaQuery;
    if (searchClear) searchClear.classList.toggle("hidden", !query);
    renderTree();
  }

  function setData(raw) {
    rawData = raw === undefined ? null : raw;
    minificado = false;
    colapsado = false;
    query = "";
    collapsedPaths = calcularColapsadosIniciales(rawData);
    collapsedAntesBusqueda = null;
    expandedStrings = new Set();
    indiceBusqueda = construirIndice(rawData);
    clearTimeout(timerCopia);
    clearTimeout(debounceTimer);
    debounceTimer = null;
    cancelarRenderPendiente();

    if (searchInput) {
      searchInput.value = "";
      searchInput.disabled = rawData === null;
    }
    if (searchCount) searchCount.textContent = "";
    if (searchClear) searchClear.classList.add("hidden");

    root.classList.remove("collapsed");
    buttonFormat.disabled = false;
    buttonCollapse.disabled = false;
    buttonCopy.disabled = false;
    if (privacyButton) privacyButton.disabled = false;
    buttonFormat.textContent = "Formateado";
    buttonCollapse.textContent = "Colapsar";
    buttonCollapse.setAttribute("aria-expanded", "true");
    buttonCopy.textContent = "Copiar";
    actualizarBotonPrivacidad();
    render();
  }

  function reset() {
    rawData = null;
    minificado = false;
    colapsado = false;
    query = "";
    collapsedPaths = new Set();
    collapsedAntesBusqueda = null;
    expandedStrings = new Set();
    indiceBusqueda = [];
    privacidadActiva = false;
    clearTimeout(timerCopia);
    clearTimeout(debounceTimer);
    debounceTimer = null;
    cancelarRenderPendiente();

    if (searchInput) {
      searchInput.value = "";
      searchInput.disabled = true;
    }
    if (searchCount) searchCount.textContent = "";
    if (searchClear) searchClear.classList.add("hidden");

    root.classList.remove("collapsed");
    buttonFormat.disabled = true;
    buttonCollapse.disabled = true;
    buttonCopy.disabled = true;
    if (privacyButton) privacyButton.disabled = true;
    buttonFormat.textContent = "Formateado";
    buttonCollapse.textContent = "Colapsar";
    buttonCollapse.setAttribute("aria-expanded", "true");
    buttonCopy.textContent = "Copiar";
    actualizarBotonPrivacidad();
    meta.textContent = "Esperando consulta";

    const vacio = document.createElement("div");
    vacio.className = "editor-empty";
    vacio.textContent = '{ "status": "esperando consulta..." }';
    body.replaceChildren(vacio);
  }

  buttonFormat.addEventListener("click", () => {
    minificado = !minificado;
    buttonFormat.textContent = minificado ? "Minificado" : "Formateado";
    if (searchInput) searchInput.disabled = minificado || rawData === null;
    if (minificado) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
      if (searchCount) searchCount.textContent = "";
      if (searchClear) searchClear.classList.add("hidden");
      renderMinified();
    } else {
      if (searchClear) searchClear.classList.toggle("hidden", !query);
      renderTree();
    }
  });

  buttonCollapse.addEventListener("click", () => {
    colapsado = !colapsado;
    root.classList.toggle("collapsed", colapsado);
    buttonCollapse.textContent = colapsado ? "Expandir" : "Colapsar";
    buttonCollapse.setAttribute("aria-expanded", String(!colapsado));
  });

  buttonCopy.addEventListener("click", async () => {
    if (rawData === null) return;
    const texto = textoActivo();
    buttonCopy.disabled = true;
    buttonCopy.textContent = "Copiando...";
    clearTimeout(timerCopia);
    try {
      await copyText(texto);
      buttonCopy.textContent = "Copiado";
    } catch (_) {
      buttonCopy.textContent = "No se pudo copiar";
    } finally {
      buttonCopy.disabled = false;
      timerCopia = setTimeout(() => {
        buttonCopy.textContent = "Copiar";
      }, 1400);
    }
  });

  if (privacyButton) {
    privacyButton.addEventListener("click", () => {
      privacidadActiva = !privacidadActiva;
      actualizarBotonPrivacidad();
      if (minificado) renderMinified();
      else renderTree();
    });
  }

  if (searchInput) {
    searchInput.addEventListener("input", () => {
      if (minificado) return;
      if (searchClear) searchClear.classList.toggle("hidden", !searchInput.value.trim());
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(ejecutarBusquedaDiferida, SEARCH_DEBOUNCE_MS);
    });
  }

  if (searchClear) {
    searchClear.addEventListener("click", () => {
      clearTimeout(debounceTimer);
      debounceTimer = null;
      if (searchInput) {
        searchInput.value = "";
        searchInput.focus();
      }
      query = "";
      if (collapsedAntesBusqueda !== null) {
        collapsedPaths = new Set(collapsedAntesBusqueda);
        collapsedAntesBusqueda = null;
      }
      searchClear.classList.add("hidden");
      if (searchCount) searchCount.textContent = "";
      renderTree();
    });
  }

  actualizarBotonPrivacidad();
  return { setData, reset };
}
