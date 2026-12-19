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

export function* iterarEntradas(value) {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      yield [i, value[i]];
    }
    return;
  }
  for (const key in value) {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      yield [key, value[key]];
    }
  }
}

export function contarEntradasLimitado(value, limite = AUTO_COLLAPSE_THRESHOLD) {
  if (Array.isArray(value)) {
    return { count: value.length, exact: true, display: String(value.length) };
  }
  if (value === null || typeof value !== "object") {
    return { count: 0, exact: true, display: "0" };
  }
  let count = 0;
  for (const key in value) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
    count += 1;
    if (count > limite) {
      return { count: limite, exact: false, display: `${limite}+` };
    }
  }
  return { count, exact: true, display: String(count) };
}

export function construirPathKey(parentPathKey, segment) {
  const interior = parentPathKey.slice(1, -1);
  const token = typeof segment === "number" ? String(segment) : JSON.stringify(String(segment));
  return `[${interior ? `${interior},${token}` : token}]`;
}

export function construirIndice(raw) {
  const indice = {
    entries: [],
    truncated: false,
    visited: 0,
    maxEntries: MAX_SEARCH_ENTRIES,
    maxDepthReached: false,
  };

  function agregar(value, parentIndex, segment, maskedParent, esElementoArray) {
    const parent = parentIndex >= 0 ? indice.entries[parentIndex] : null;
    const pathKey = parent ? construirPathKey(parent.pathKey, segment) : "[]";
    const keyName = parent !== null && !esElementoArray && typeof segment === "string" ? segment : null;
    const sensitive = maskedParent || (keyName !== null && esClaveSensible(keyName));
    const isContainer = value !== null && typeof value === "object";
    const entryIndex = indice.entries.length;
    indice.entries.push({
      parentIndex,
      segment,
      pathKey,
      keyLower: keyName !== null ? keyName.toLowerCase() : null,
      value: isContainer ? null : value,
      isContainer,
      sensitive,
    });
    indice.visited = indice.entries.length;
    return entryIndex;
  }

  const raizIndex = agregar(raw, -1, null, false, false);
  const raiz = indice.entries[raizIndex];
  const pila = [];
  if (raiz.isContainer) {
    pila.push({
      iterator: iterarEntradas(raw),
      parentIndex: raizIndex,
      depth: 0,
      maskedParent: raiz.sensitive,
      isArrayParent: Array.isArray(raw),
    });
  }

  while (pila.length) {
    const frame = pila[pila.length - 1];
    const siguiente = frame.iterator.next();
    if (siguiente.done) {
      pila.pop();
      continue;
    }
    if (indice.entries.length >= MAX_SEARCH_ENTRIES) {
      indice.truncated = true;
      break;
    }
    const [clave, valor] = siguiente.value;
    const profundidadHijo = frame.depth + 1;
    const hijoIndex = agregar(valor, frame.parentIndex, clave, frame.maskedParent, frame.isArrayParent);
    const hijo = indice.entries[hijoIndex];
    if (hijo.isContainer) {
      if (profundidadHijo >= MAX_SEARCH_DEPTH) {
        indice.maxDepthReached = true;
        continue;
      }
      pila.push({
        iterator: iterarEntradas(valor),
        parentIndex: hijoIndex,
        depth: profundidadHijo,
        maskedParent: hijo.sensitive,
        isArrayParent: Array.isArray(valor),
      });
    }
  }
  return indice;
}

export function buscarEnIndice(indice, consulta, { privacidad = false } = {}) {
  const q = String(consulta ?? "").trim().toLowerCase();
  const entries = Array.isArray(indice) ? indice : (indice && Array.isArray(indice.entries) ? indice.entries : []);
  const indexTruncated = !Array.isArray(indice) && Boolean(indice && indice.truncated);
  const maxDepthReached = !Array.isArray(indice) && Boolean(indice && indice.maxDepthReached);
  const visited = !Array.isArray(indice) && indice && typeof indice.visited === "number"
    ? indice.visited
    : entries.length;
  const maxEntries = !Array.isArray(indice) && indice && typeof indice.maxEntries === "number"
    ? indice.maxEntries
    : MAX_SEARCH_ENTRIES;

  const matches = new Set();
  const ancestors = new Set();
  let count = 0;
  let matchesTruncated = false;
  const base = {
    matches,
    ancestors,
    count,
    truncated: false,
    matchesTruncated: false,
    indexTruncated,
    maxDepthReached,
    visited,
    maxEntries,
  };
  if (!q) return base;

  for (let i = 0; i < entries.length; i += 1) {
    const entrada = entries[i];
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
      matchesTruncated = true;
      break;
    }
    count += 1;
    matches.add(entrada.pathKey);
    let parentIndex = entrada.parentIndex;
    while (parentIndex >= 0 && parentIndex < entries.length && entries[parentIndex]) {
      ancestors.add(entries[parentIndex].pathKey);
      parentIndex = entries[parentIndex].parentIndex;
    }
  }
  return {
    matches,
    ancestors,
    count,
    truncated: matchesTruncated,
    matchesTruncated,
    indexTruncated,
    maxDepthReached,
    visited,
    maxEntries,
  };
}

export function buscarCoincidencias(raw, consulta, opciones = {}) {
  return buscarEnIndice(construirIndice(raw), consulta, opciones);
}

export function calcularColapsadosIniciales(raw) {
  const colapsados = new Set();
  const pila = [];

  function analizar(value, pathKey, depth) {
    if (value === null || typeof value !== "object") return;
    if (Array.isArray(value)) {
      if (value.length > AUTO_COLLAPSE_THRESHOLD || depth >= MAX_RENDER_DEPTH) {
        colapsados.add(pathKey);
        return;
      }
      if (value.length > 0) pila.push({ iterator: iterarEntradas(value), pathKey, depth });
      return;
    }
    const conteo = contarEntradasLimitado(value, AUTO_COLLAPSE_THRESHOLD);
    if (!conteo.exact || depth >= MAX_RENDER_DEPTH) {
      colapsados.add(pathKey);
      return;
    }
    if (conteo.count > 0) pila.push({ iterator: iterarEntradas(value), pathKey, depth });
  }

  analizar(raw, "[]", 0);
  while (pila.length) {
    const frame = pila[pila.length - 1];
    const siguiente = frame.iterator.next();
    if (siguiente.done) {
      pila.pop();
      continue;
    }
    const [clave, valor] = siguiente.value;
    if (valor !== null && typeof valor === "object") {
      analizar(valor, construirPathKey(frame.pathKey, clave), frame.depth + 1);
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

function formatearNumero(valor) {
  return String(valor).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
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
  indexNotice = null,
}) {
  let rawData = null;
  let minificado = false;
  let colapsado = false;
  let timerCopia = null;
  let query = "";
  let collapsedPaths = new Set();
  let collapsedAntesBusqueda = null;
  let expandedStrings = new Set();
  let indiceBusqueda = null;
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

  function actualizarAvisoIndice(indice) {
    if (!indexNotice) return;
    if (indice && indice.truncated) {
      indexNotice.textContent = `Índice parcial · ${formatearNumero(indice.visited)} nodos analizados`;
      indexNotice.classList.remove("hidden");
    } else if (indice && indice.maxDepthReached) {
      indexNotice.textContent = "Índice limitado por profundidad máxima";
      indexNotice.classList.remove("hidden");
    } else {
      indexNotice.textContent = "";
      indexNotice.classList.add("hidden");
    }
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
      if (searchInfo.indexTruncated) {
        vacio.textContent = "La búsqueda no encontró coincidencias en los nodos indexados (índice parcial).";
        if (searchCount) {
          searchCount.textContent = `0 coincidencias · índice parcial (${formatearNumero(searchInfo.visited)} nodos)`;
        }
      } else {
        vacio.textContent = `Sin coincidencias para "${query}".`;
        if (searchCount) searchCount.textContent = "0 coincidencias";
      }
      body.replaceChildren(vacio);
      actualizarMeta();
      return;
    }

    if (query && searchInfo) {
      for (const pathKey of searchInfo.ancestors) collapsedPaths.delete(pathKey);
      const plural = searchInfo.count === 1 ? "coincidencia" : "coincidencias";
      if (searchCount) {
        const sufijo = searchInfo.indexTruncated ? " · índice parcial" : "";
        searchCount.textContent = `${searchInfo.count}${searchInfo.matchesTruncated ? "+" : ""} ${plural}${sufijo}`;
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
        const conteo = esArray
          ? { count: value.length, exact: true, display: String(value.length) }
          : contarEntradasLimitado(value, AUTO_COLLAPSE_THRESHOLD);
        const vacio = conteo.count === 0;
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
        nodes.push(textoSimple(esArray ? `[${conteo.display}]` : `{${conteo.display}}`, "json-punct"));
        if (limiteProfundidad) nodes.push(textoSimple(" · límite de profundidad", "json-count"));
        nodes.push(crearBotonRuta(segments));
        if (!addLine(nodes)) return;

        if (!vacio && !estaColapsado) {
          for (const [clave, hijo] of iterarEntradas(value)) {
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
    actualizarAvisoIndice(indiceBusqueda);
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
    indiceBusqueda = null;
    privacidadActiva = false;
    actualizarAvisoIndice(null);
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
