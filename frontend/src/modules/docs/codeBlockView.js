function escaparHtml(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

function resaltarEnv(linea) {
  if (/^\s*#/.test(linea)) {
    return `<span class="tok-comment">${escaparHtml(linea)}</span>`;
  }
  const match = linea.match(/^(\s*)([A-Za-z_][A-Za-z0-9_]*)(=)(.*)$/);
  if (!match) return escaparHtml(linea);
  const indent = escaparHtml(match[1]);
  const key = escaparHtml(match[2]);
  const value = escaparHtml(match[4]).replace(
    /\{numero\}/g,
    '<span class="tok-placeholder">{numero}</span>'
  );
  return `${indent}<span class="tok-key">${key}</span><span class="tok-eq">=</span><span class="tok-val">${value}</span>`;
}

function resaltarJson(linea) {
  const regex = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+\-]?\d+)?/g;
  let resultado = "";
  let ultimo = 0;
  let match;

  while ((match = regex.exec(linea)) !== null) {
    resultado += escaparHtml(linea.slice(ultimo, match.index));
    if (match[1] !== undefined) {
      if (match[2] !== undefined) {
        resultado += `<span class="tok-key">${escaparHtml(match[1])}</span>${escaparHtml(match[2])}`;
      } else {
        resultado += `<span class="tok-str">${escaparHtml(match[1])}</span>`;
      }
    } else if (match[3] !== undefined) {
      resultado += `<span class="tok-bool">${escaparHtml(match[3])}</span>`;
    } else if (match[0] === "null") {
      resultado += `<span class="tok-null">null</span>`;
    } else {
      resultado += `<span class="tok-num">${escaparHtml(match[0])}</span>`;
    }
    ultimo = regex.lastIndex;
  }
  resultado += escaparHtml(linea.slice(ultimo));
  return resultado;
}

function resaltarText(linea) {
  return escaparHtml(linea);
}

export function createCodeBlockView(preElement) {
  const raw = preElement.textContent.replace(/\r\n/g, "\n").replace(/^\n/, "").replace(/\n$/, "");
  const lang = (preElement.dataset.lang || "env").toLowerCase();
  const esTexto = lang === "text" || lang === "plaintext";
  const filename = preElement.dataset.file || (lang === "json" ? "response.json" : ".env");
  const lineas = raw.split("\n");
  const resaltador = lang === "json" ? resaltarJson : esTexto ? resaltarText : resaltarEnv;

  const container = document.createElement("div");
  container.className = esTexto ? "mac-code mac-code-text" : "mac-code";

  const titlebar = document.createElement("div");
  titlebar.className = "mac-code-titlebar";

  const titleLeft = document.createElement("div");
  titleLeft.className = "mac-code-title-left";

  const controlsWin = document.createElement("div");
  controlsWin.className = "window-controls";
  controlsWin.setAttribute("aria-hidden", "true");
  controlsWin.innerHTML = '<span class="wc-red"></span><span class="wc-yellow"></span><span class="wc-green"></span>';

  const tab = document.createElement("span");
  tab.className = "mac-code-tab";
  tab.textContent = filename;

  const meta = document.createElement("span");
  meta.className = "mac-code-meta";
  meta.textContent = `${lineas.length} ${lineas.length === 1 ? "línea" : "líneas"}`;

  titleLeft.append(controlsWin, tab, meta);

  const controls = document.createElement("div");
  controls.className = "mac-code-controls";

  let btnCollapse = null;
  if (lineas.length > 14) {
    btnCollapse = document.createElement("button");
    btnCollapse.type = "button";
    btnCollapse.className = "doc-code-btn";
    btnCollapse.textContent = "Colapsar";
    btnCollapse.addEventListener("click", () => {
      const colapsado = container.classList.toggle("collapsed");
      btnCollapse.textContent = colapsado ? "Expandir" : "Colapsar";
    });
    controls.appendChild(btnCollapse);
  }

  const btnCopy = document.createElement("button");
  btnCopy.type = "button";
  btnCopy.className = "doc-code-btn";
  btnCopy.textContent = "Copiar";
  let timerCopia = null;
  btnCopy.addEventListener("click", () => {
    navigator.clipboard.writeText(raw);
    btnCopy.textContent = "Copiado";
    btnCopy.classList.add("copied");
    clearTimeout(timerCopia);
    timerCopia = setTimeout(() => {
      btnCopy.textContent = "Copiar";
      btnCopy.classList.remove("copied");
    }, 1400);
  });
  controls.appendChild(btnCopy);

  titlebar.append(titleLeft, controls);

  const body = document.createElement("div");
  body.className = "mac-code-body";

  const fragmento = document.createDocumentFragment();
  lineas.forEach((linea, i) => {
    const fila = document.createElement("div");
    fila.className = "code-line";

    const gutter = document.createElement("span");
    gutter.className = "code-gutter";
    gutter.textContent = i + 1;

    const content = document.createElement("span");
    content.className = "code-content";
    content.innerHTML = resaltador(linea) || " ";

    fila.append(gutter, content);
    fragmento.appendChild(fila);
  });
  body.appendChild(fragmento);

  container.append(titlebar, body);
  preElement.replaceWith(container);
  return container;
}

export function initCodeBlocks(root = document) {
  root.querySelectorAll("pre[data-lang]").forEach((pre) => createCodeBlockView(pre));
}
