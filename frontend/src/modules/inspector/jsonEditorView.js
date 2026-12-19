import { copyText } from "../../services/clipboard.js";
import { buildJsonPath } from "./jsonPath.js";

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

export function buscarCoincidencias(raw, consulta) {
  const lower = consulta.toLowerCase();
  const matches = new Set();
  const ancestors = new Set();
  let count = 0;

  function walk(value, segments, keyName, buscarClave) {
    let coincide = false;
    if (buscarClave && keyName !== null && keyName !== undefined) {
      coincide = String(keyName).toLowerCase().includes(lower);
    }
    if (!coincide && (value === null || typeof value !== "object")) {
      const valueStr = value === null ? "null" : String(value);
      coincide = valueStr.toLowerCase().includes(lower);
    }
    if (coincide) {
      matches.add(pathKeyOf(segments));
      count += 1;
      for (let i = 0; i < segments.length - 1; i += 1) {
        ancestors.add(pathKeyOf(segments.slice(0, i + 1)));
      }
    }
    if (value !== null && typeof value === "object") {
      if (Array.isArray(value)) {
        value.forEach((item, idx) => walk(item, [...segments, idx], null, false));
      } else {
        Object.keys(value).forEach((key) => walk(value[key], [...segments, key], key, true));
      }
    }
  }

  walk(raw, [], null, false);
  return { matches, ancestors, count };
}

export function createJsonEditorView({
  root,
  body,
  meta,
  buttonFormat,
  buttonCollapse,
  buttonCopy,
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

  function textoActivo() {
    if (rawData === null) return "";
    return minificado ? JSON.stringify(rawData) : JSON.stringify(rawData, null, 2);
  }

  function actualizarMeta() {
    const texto = textoActivo();
    const lineas = texto ? texto.split("\n").length : 1;
    const plural = lineas === 1 ? "línea" : "líneas";
    meta.textContent = `${lineas} ${plural} · ${formatearBytes(new Blob([texto]).size)}`;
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

  function renderMinified() {
    const texto = textoActivo() || "null";
    const fragmento = document.createDocumentFragment();
    const fila = document.createElement("div");
    fila.className = "json-line";

    const gutter = document.createElement("span");
    gutter.className = "json-gutter";
    gutter.textContent = "1";

    const contenido = document.createElement("span");
    contenido.className = "json-content";
    contenido.innerHTML = resaltarLinea(texto) || " ";

    fila.append(gutter, contenido);
    fragmento.appendChild(fila);
    body.replaceChildren(fragmento);
    actualizarMeta();
  }

  function renderTree() {
    const fragmento = document.createDocumentFragment();
    let lineNumber = 0;
    const searchInfo = query ? buscarCoincidencias(rawData, query) : null;

    if (query && searchInfo.count === 0) {
      const vacio = document.createElement("div");
      vacio.className = "editor-empty";
      vacio.textContent = `Sin coincidencias para "${query}".`;
      fragmento.appendChild(vacio);
      body.replaceChildren(fragmento);
      if (searchCount) searchCount.textContent = "0 coincidencias";
      actualizarMeta();
      return;
    }

    if (query && searchInfo) {
      for (const pathKey of searchInfo.ancestors) collapsedPaths.delete(pathKey);
      const plural = searchInfo.count === 1 ? "coincidencia" : "coincidencias";
      if (searchCount) searchCount.textContent = `${searchInfo.count} ${plural}`;
    } else if (searchCount) {
      searchCount.textContent = "";
    }

    function addLine(nodes) {
      lineNumber += 1;
      const fila = document.createElement("div");
      fila.className = "json-line";

      const gutter = document.createElement("span");
      gutter.className = "json-gutter";
      gutter.textContent = String(lineNumber);

      const contenido = document.createElement("span");
      contenido.className = "json-content";
      nodes.forEach((node) => contenido.appendChild(node));

      fila.append(gutter, contenido);
      fragmento.appendChild(fila);
    }

    function renderNode(value, segments, depth, keyName, isArrayItem, info) {
      const pathKey = pathKeyOf(segments);
      if (info && segments.length > 0) {
        if (!info.matches.has(pathKey) && !info.ancestors.has(pathKey)) return;
      }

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
        const estaColapsado = !vacio && collapsedPaths.has(pathKey);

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
          toggle.addEventListener("click", () => {
            if (collapsedPaths.has(pathKey)) collapsedPaths.delete(pathKey);
            else collapsedPaths.add(pathKey);
            renderTree();
          });
          nodes.push(toggle);
        }
        nodes.push(...keyPrefixNodes());
        nodes.push(textoSimple(esArray ? `[${entradas.length}]` : `{${entradas.length}}`, "json-punct"));
        nodes.push(crearBotonRuta(segments));
        addLine(nodes);

        if (!vacio && !estaColapsado) {
          for (const [clave, hijo] of entradas) {
            renderNode(
              hijo,
              [...segments, clave],
              depth + 1,
              clave,
              esArray,
              info
            );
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
      if (typeof value === "string") {
        const expandido = expandedStrings.has(pathKey) || (query && info && info.matches.has(pathKey));
        const truncado = value.length > 160 && !expandido;
        const mostrado = truncado ? value.slice(0, 160) : value;
        const texto = JSON.stringify(mostrado) + (truncado ? "…" : "");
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

    renderNode(rawData, [], 0, null, false, searchInfo);
    body.replaceChildren(fragmento);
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

  function autoColapsarGrandes(value, segments) {
    if (value === null || typeof value !== "object") return;
    const keys = Array.isArray(value)
      ? value.map((_, idx) => idx)
      : Object.keys(value);
    if (keys.length > 50) collapsedPaths.add(pathKeyOf(segments));
    for (const key of keys) {
      autoColapsarGrandes(value[key], [...segments, key]);
    }
  }

  function setData(raw) {
    rawData = raw === undefined ? null : raw;
    minificado = false;
    colapsado = false;
    query = "";
    collapsedPaths = new Set();
    autoColapsarGrandes(rawData, []);
    collapsedAntesBusqueda = null;
    expandedStrings = new Set();
    clearTimeout(timerCopia);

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
    buttonFormat.textContent = "Formateado";
    buttonCollapse.textContent = "Colapsar";
    buttonCollapse.setAttribute("aria-expanded", "true");
    buttonCopy.textContent = "Copiar";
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
    clearTimeout(timerCopia);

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
    buttonFormat.textContent = "Formateado";
    buttonCollapse.textContent = "Colapsar";
    buttonCollapse.setAttribute("aria-expanded", "true");
    buttonCopy.textContent = "Copiar";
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

  if (searchInput) {
    searchInput.addEventListener("input", () => {
      if (minificado) return;
      query = searchInput.value.trim();
      if (query && collapsedAntesBusqueda === null) {
        collapsedAntesBusqueda = new Set(collapsedPaths);
      }
      if (!query && collapsedAntesBusqueda !== null) {
        collapsedPaths = new Set(collapsedAntesBusqueda);
        collapsedAntesBusqueda = null;
      }
      if (searchClear) searchClear.classList.toggle("hidden", !query);
      renderTree();
    });
  }

  if (searchClear) {
    searchClear.addEventListener("click", () => {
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

  return { setData, reset };
}
