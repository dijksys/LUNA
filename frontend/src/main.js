import { consultarIdentidad } from "./services/identityApi.js";
import { descargarReportePdf } from "./services/reportApi.js";
import { probarProveedor, interpretarDiagnostico } from "./services/diagnosticsApi.js";
import { copyText } from "./services/clipboard.js";
import { initSearchForm } from "./modules/search/searchForm.js";
import { renderSummary } from "./modules/inspector/summaryView.js";
import { renderContractTable } from "./modules/inspector/contractTable.js";
import { createJsonEditorView } from "./modules/inspector/jsonEditorView.js";
import { SEMANTIC_VALIDOS, evaluarVigencia } from "./modules/inspector/resultState.js";

const resultado = document.getElementById("resultado-left");
const providerBadge = document.getElementById("provider-badge");
const httpBadge = document.getElementById("http-badge");
const semanticBadge = document.getElementById("semantic-badge");
const endpointPath = document.getElementById("endpoint-path");
const providerLatency = document.getElementById("provider-latency");
const lunaLatency = document.getElementById("luna-latency");
const requestedAt = document.getElementById("requested-at");
const staleNotice = document.getElementById("stale-notice");
const btnCopyNorm = document.getElementById("btn-copy-norm");
const btnDownloadPdf = document.getElementById("btn-download-pdf");
const rightActions = document.getElementById("right-actions");
const summaryBox = document.getElementById("summary-box");
const tablaBody = document.getElementById("tabla-body");
const btnCheckProvider = document.getElementById("btn-check-provider");
const diagnosticStatus = document.getElementById("provider-diagnostic-status");

let ultimoNormalizado = "";
let ultimaConsulta = null;
let consultaActual = null;
let consultaActualId = 0;
let solicitudSeq = 0;
let consultaMostrada = null;
let resultadoObsoleto = false;

const jsonEditor = createJsonEditorView({
  root: document.getElementById("json-viewer"),
  body: document.getElementById("editor-body"),
  meta: document.getElementById("json-meta"),
  buttonFormat: document.getElementById("btn-format"),
  buttonCollapse: document.getElementById("btn-collapse"),
  buttonCopy: document.getElementById("btn-copy-raw"),
  privacyButton: document.getElementById("btn-privacy-raw"),
  searchInput: document.getElementById("json-search"),
  searchCount: document.getElementById("json-search-count"),
  searchClear: document.getElementById("json-search-clear"),
  indexNotice: document.getElementById("json-index-notice"),
});

function formatoMs(valor) {
  if (typeof valor !== "number" || !Number.isFinite(valor)) return "—";
  return `${valor.toFixed(2)} ms`;
}

function formatearFechaLocal(iso) {
  if (!iso) return null;
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return null;
  try {
    return new Intl.DateTimeFormat("es-PE", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(fecha).replace(",", "");
  } catch (_) {
    return fecha.toLocaleString();
  }
}

function limpiarMetadatos() {
  providerBadge.textContent = "proveedor";
  httpBadge.textContent = "HTTP —";
  httpBadge.className = "http-badge http-neutral";
  semanticBadge.textContent = "—";
  semanticBadge.className = "semantic-badge semantic-neutral";
  endpointPath.textContent = "—";
  providerLatency.textContent = "Proveedor —";
  lunaLatency.textContent = "LUNA —";
  requestedAt.textContent = "—";
  requestedAt.removeAttribute("datetime");
}

function renderQueryMetadata(payload) {
  if (!payload || typeof payload !== "object") {
    limpiarMetadatos();
    return;
  }
  providerBadge.textContent = payload.provider || "proveedor";
  const status = payload.status;
  httpBadge.textContent = typeof status === "number" ? `HTTP ${status}` : "HTTP —";
  httpBadge.className = `http-badge ${typeof status === "number" && status >= 200 && status < 300 ? "http-ok" : "http-err"}`;
  const semantic = typeof payload.semantic_status === "string" ? payload.semantic_status : "unknown";
  semanticBadge.textContent = semantic === "unknown" ? "—" : semantic.replace(/_/g, " ").toUpperCase();
  semanticBadge.className = `semantic-badge ${SEMANTIC_VALIDOS.has(semantic) ? `semantic-${semantic}` : "semantic-neutral"}`;
  endpointPath.textContent = payload.endpoint || "—";
  providerLatency.textContent = `Proveedor ${formatoMs(payload.timings && payload.timings.provider_ms)}`;
  lunaLatency.textContent = `LUNA ${formatoMs(payload.timings && payload.timings.luna_ms)}`;
  const fecha = formatearFechaLocal(payload.requested_at);
  if (fecha) {
    requestedAt.dateTime = payload.requested_at;
    requestedAt.textContent = fecha;
  } else {
    requestedAt.removeAttribute("datetime");
    requestedAt.textContent = "—";
  }
}

function renderNotice(label, title, detail, tone = "error") {
  summaryBox.replaceChildren();
  summaryBox.classList.remove("hidden", "summary-partial", "summary-error");
  summaryBox.classList.add(tone === "partial" ? "summary-partial" : "summary-error");

  const wrapper = document.createElement("div");
  const labelEl = document.createElement("div");
  labelEl.className = "summary-label";
  labelEl.textContent = label;
  const titleEl = document.createElement("div");
  titleEl.className = "summary-title";
  titleEl.textContent = title;
  wrapper.append(labelEl, titleEl);
  if (detail) {
    const detailEl = document.createElement("div");
    detailEl.className = "summary-sub";
    detailEl.textContent = detail;
    wrapper.appendChild(detailEl);
  }
  summaryBox.appendChild(wrapper);
}

function ocultarAcciones() {
  rightActions.classList.add("hidden");
  ultimaConsulta = null;
  btnDownloadPdf.disabled = true;
  btnCopyNorm.disabled = true;
  staleNotice.classList.add("hidden");
}

function actualizarEstadoObsoleto(obsoleto) {
  resultadoObsoleto = Boolean(obsoleto) && Boolean(consultaMostrada);
  if (resultadoObsoleto) {
    staleNotice.classList.remove("hidden");
    btnDownloadPdf.disabled = true;
    btnCopyNorm.disabled = true;
    return;
  }
  staleNotice.classList.add("hidden");
  if (consultaMostrada) {
    btnDownloadPdf.disabled = !consultaMostrada.puedePdf;
    btnCopyNorm.disabled = !consultaMostrada.tieneNormalizado;
  }
}

function manejarCambioDocumento({ tipo, numero, valid }) {
  if (consultaActual) {
    consultaActual.abort();
    consultaActual = null;
    consultaActualId = 0;
  }
  if (!consultaMostrada) {
    resultado.classList.add("hidden");
    ocultarAcciones();
    return;
  }
  const vigente = evaluarVigencia(consultaMostrada, { tipo, numero, valid });
  actualizarEstadoObsoleto(!vigente);
}

btnCopyNorm.addEventListener("click", async () => {
  if (!ultimoNormalizado || resultadoObsoleto || !consultaMostrada) return;
  btnCopyNorm.disabled = true;
  btnCopyNorm.textContent = "Copiando...";
  try {
    await copyText(ultimoNormalizado);
    btnCopyNorm.textContent = "Copiado";
  } catch (_) {
    btnCopyNorm.textContent = "No se pudo copiar";
  } finally {
    btnCopyNorm.disabled = false;
    setTimeout(() => (btnCopyNorm.textContent = "Copiar Normalizado"), 1600);
  }
});

btnDownloadPdf.addEventListener("click", async () => {
  if (!ultimaConsulta || resultadoObsoleto || !consultaMostrada) return;
  const label = btnDownloadPdf.querySelector("span");
  btnDownloadPdf.disabled = true;
  label.textContent = "Generando...";
  try {
    await descargarReportePdf(ultimaConsulta);
    label.textContent = "Descargado";
    setTimeout(() => {
      label.textContent = "Descargar PDF";
      btnDownloadPdf.disabled = !consultaMostrada || !consultaMostrada.puedePdf || resultadoObsoleto;
    }, 1400);
  } catch (error) {
    console.error("[LUNA PDF]", error);
    label.textContent = "Error al generar";
    setTimeout(() => {
      label.textContent = "Descargar PDF";
      btnDownloadPdf.disabled = !consultaMostrada || !consultaMostrada.puedePdf || resultadoObsoleto;
    }, 1600);
  }
});

btnCheckProvider.addEventListener("click", async () => {
  const textoOriginal = btnCheckProvider.textContent;
  btnCheckProvider.disabled = true;
  btnCheckProvider.textContent = "Comprobando...";
  diagnosticStatus.className = "diagnostic-status is-muted";
  diagnosticStatus.textContent = "Comprobando proveedor...";
  try {
    const data = await probarProveedor();
    const info = interpretarDiagnostico(data);
    diagnosticStatus.className = `diagnostic-status ${info.clase}`;
    diagnosticStatus.textContent = info.texto;
  } catch (error) {
    console.error("[LUNA DIAGNÓSTICO]", error);
    diagnosticStatus.className = "diagnostic-status is-error";
    diagnosticStatus.textContent = "Error de conexión";
  } finally {
    btnCheckProvider.disabled = false;
    btnCheckProvider.textContent = textoOriginal;
  }
});

function mostrarDatosInvalidos(payload) {
  consultaMostrada = null;
  resultadoObsoleto = false;
  const semantic = payload.semantic_status || "invalid_request";
  const label = semantic.replace(/_/g, " ").toUpperCase();
  const message = payload.error && payload.error.message
    ? payload.error.message
    : "No se pudo procesar la consulta.";
  renderNotice(label, message, "", semantic === "rate_limited" || semantic === "provider_busy" ? "partial" : "error");
  renderContractTable(tablaBody, {}, {});
  ocultarAcciones();
  ultimoNormalizado = "";
  const raw = payload.raw !== undefined && payload.raw !== null
    ? payload.raw
    : (payload.error || { status: payload.status, semantic_status: semantic });
  jsonEditor.setData(raw);
}

async function manejarConsulta(tipo, numero) {
  if (consultaActual) consultaActual.abort();
  const controller = new AbortController();
  const requestId = ++solicitudSeq;
  consultaActual = controller;
  consultaActualId = requestId;

  consultaMostrada = null;
  resultadoObsoleto = false;
  resultado.classList.add("hidden");
  ocultarAcciones();
  ultimoNormalizado = "";
  limpiarMetadatos();
  renderSummary(summaryBox, {});
  renderContractTable(tablaBody, {}, {});
  jsonEditor.reset();

  try {
    const payload = await consultarIdentidad(tipo, numero, { signal: controller.signal });
    if (consultaActual !== controller || consultaActualId !== requestId) return;

    resultado.classList.remove("hidden");
    renderQueryMetadata(payload);
    const semantic = typeof payload.semantic_status === "string" ? payload.semantic_status : "provider_error";
    const normalized = payload.normalized;
    const fields = normalized && normalized.fields ? normalized.fields : {};

    if (semantic === "success" || semantic === "partial") {
      renderSummary(summaryBox, fields, payload.normalization || null);
      if (semantic === "partial") {
        summaryBox.classList.remove("summary-error");
        summaryBox.classList.add("summary-partial");
        if (summaryBox.classList.contains("hidden")) {
          const faltantes = payload.normalization && Array.isArray(payload.normalization.missing_fields)
            ? payload.normalization.missing_fields.join(", ")
            : "";
          renderNotice(
            "Resultado parcial",
            "Se recuperaron datos incompletos del proveedor",
            faltantes ? `Faltan: ${faltantes}` : "",
            "partial"
          );
        }
      }
      renderContractTable(tablaBody, fields, normalized ? normalized.mappings : {});
      ultimoNormalizado = normalized ? JSON.stringify(normalized, null, 2) : "";
      const mapped = payload.normalization && typeof payload.normalization.mapped_fields === "number"
        ? payload.normalization.mapped_fields
        : (normalized ? Object.keys(normalized.mappings || {}).filter((k) => normalized.mappings[k] !== "computed").length : 0);
      const pdfDisponible = Boolean(normalized && (semantic === "success" || mapped > 0));
      const tipoEfectivo = normalized && normalized.tipo ? normalized.tipo : tipo;
      ultimaConsulta = normalized ? { tipo: tipoEfectivo, numero, normalized, semantic_status: semantic } : null;
      consultaMostrada = {
        tipo: tipoEfectivo,
        numero,
        semantic_status: semantic,
        requestId,
        puedePdf: pdfDisponible,
        tieneNormalizado: Boolean(ultimoNormalizado),
      };
      btnDownloadPdf.disabled = !pdfDisponible;
      btnCopyNorm.disabled = !ultimoNormalizado;
      rightActions.classList.toggle("hidden", !ultimoNormalizado);
      staleNotice.classList.add("hidden");
      jsonEditor.setData(payload.raw !== undefined && payload.raw !== null ? payload.raw : {});
    } else if (semantic === "mapping_error") {
      consultaMostrada = null;
      resultadoObsoleto = false;
      renderNotice(
        "Error de mapeo",
        payload.error && payload.error.message ? payload.error.message : "No se reconocieron campos del proveedor.",
        "Revisa los alias MAP_* y PROVIDER_DATA_ROOT en .env.",
        "error"
      );
      renderContractTable(tablaBody, {}, {});
      ocultarAcciones();
      jsonEditor.setData(payload.raw !== undefined && payload.raw !== null ? payload.raw : {});
    } else {
      mostrarDatosInvalidos({ ...payload, semantic_status: semantic });
    }
  } catch (error) {
    if (error && (error.kind === "abort" || error.name === "AbortError")) return;
    if (consultaActual === controller) consultaActual = null;
    if (consultaActualId === requestId) consultaActualId = 0;

    consultaMostrada = null;
    resultadoObsoleto = false;
    resultado.classList.remove("hidden");
    providerBadge.textContent = "local";
    httpBadge.textContent = "ERROR";
    httpBadge.className = "http-badge http-err";
    semanticBadge.textContent = "ERROR";
    semanticBadge.className = "semantic-badge semantic-provider_error";
    endpointPath.textContent = "/api/v1/identity/consultar";
    providerLatency.textContent = "Proveedor —";
    lunaLatency.textContent = "LUNA —";
    requestedAt.removeAttribute("datetime");
    requestedAt.textContent = "—";

    renderSummary(summaryBox, {});
    renderNotice(
      "Error de conexión",
      error && error.message ? error.message : "No se pudo conectar con el servidor local de LUNA.",
      "",
      "error"
    );
    renderContractTable(tablaBody, {}, {});
    ocultarAcciones();
    ultimoNormalizado = "";
    jsonEditor.setData({
      error: {
        code: error && error.code ? error.code : "network_error",
        message: error && error.message ? error.message : "No se pudo conectar con el servidor local de LUNA.",
      },
    });
  } finally {
    if (consultaActual === controller) {
      consultaActual = null;
      if (consultaActualId === requestId) consultaActualId = 0;
    }
  }
}

function parseHttpUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed;
  } catch (_) {
    // URL inválida
  }
  return null;
}

async function cargarCreditos() {
  const footer = document.getElementById("app-footer");
  const authorLink = document.getElementById("footer-author");
  const repoLink = document.getElementById("footer-repo");
  footer.classList.remove("hidden");

  try {
    const res = await fetch("/api/v1/meta");
    if (!res.ok) return;
    const meta = await res.json();

    const authorUrl = parseHttpUrl(meta && meta.author ? meta.author.url : "");
    if (authorUrl) {
      const authorName = meta.author.name && String(meta.author.name).trim();
      authorLink.href = authorUrl.href;
      if (authorName) {
        authorLink.title = `GitHub · ${authorName}`;
        authorLink.setAttribute("aria-label", `GitHub · ${authorName}`);
      }
      authorLink.classList.remove("hidden");
    }

    const repoUrl = parseHttpUrl(meta && meta.repo ? meta.repo.url : "");
    if (repoUrl) {
      const repoName = meta.repo.name && String(meta.repo.name).trim();
      repoLink.href = repoUrl.href;
      if (repoName) {
        repoLink.title = `Repositorio · ${repoName}`;
        repoLink.setAttribute("aria-label", `Repositorio · ${repoName}`);
      }
      repoLink.classList.remove("hidden");
    }

    footer.classList.remove("hidden");
  } catch (_) {
    // Créditos opcionales: si falla /api/v1/meta, el enlace a /documentacion sigue visible
  }
}

initSearchForm({
  form: document.getElementById("form"),
  input: document.getElementById("numero"),
  counter: document.getElementById("counter"),
  modeSelect: document.getElementById("document-type"),
  submitButton: document.getElementById("btn-submit"),
  onSearch: manejarConsulta,
  onDocumentChange: manejarCambioDocumento,
  errorElement: document.getElementById("numero-error"),
});

limpiarMetadatos();
cargarCreditos();
