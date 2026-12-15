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

export function createJsonEditorView({
  root,
  body,
  meta,
  buttonFormat,
  buttonCollapse,
  buttonCopy,
}) {
  let rawData = null;
  let minificado = false;
  let colapsado = false;
  let timerCopia = null;

  function textoActivo() {
    if (rawData === null) return "";
    return minificado ? JSON.stringify(rawData) : JSON.stringify(rawData, null, 2);
  }

  function render() {
    const texto = textoActivo();
    const lineas = texto ? texto.split("\n") : ["(sin payload)"];
    const fragmento = document.createDocumentFragment();

    lineas.forEach((linea, i) => {
      const fila = document.createElement("div");
      fila.className = "json-line";

      const gutter = document.createElement("span");
      gutter.className = "json-gutter";
      gutter.textContent = i + 1;

      const contenido = document.createElement("span");
      contenido.className = "json-content";
      contenido.innerHTML = resaltarLinea(linea) || " ";

      fila.append(gutter, contenido);
      fragmento.appendChild(fila);
    });

    body.replaceChildren(fragmento);
    const plural = lineas.length === 1 ? "línea" : "líneas";
    meta.textContent = `${lineas.length} ${plural} · ${formatearBytes(new Blob([texto]).size)}`;
  }

  function setData(raw) {
    rawData = raw;
    minificado = false;
    colapsado = false;
    clearTimeout(timerCopia);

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

  buttonFormat.addEventListener("click", () => {
    minificado = !minificado;
    buttonFormat.textContent = minificado ? "Minificado" : "Formateado";
    render();
  });

  buttonCollapse.addEventListener("click", () => {
    colapsado = !colapsado;
    root.classList.toggle("collapsed", colapsado);
    buttonCollapse.textContent = colapsado ? "Expandir" : "Colapsar";
    buttonCollapse.setAttribute("aria-expanded", String(!colapsado));
  });

  buttonCopy.addEventListener("click", () => {
    if (rawData === null) return;
    navigator.clipboard.writeText(textoActivo());
    buttonCopy.textContent = "Copiado";
    clearTimeout(timerCopia);
    timerCopia = setTimeout(() => (buttonCopy.textContent = "Copiar"), 1400);
  });

  return { setData };
}
