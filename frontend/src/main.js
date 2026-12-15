import { consultarIdentidad } from "./services/identityApi.js";
import { descargarReportePdf } from "./services/reportApi.js";
import { initSearchForm } from "./modules/search/searchForm.js";
import { renderSummary } from "./modules/inspector/summaryView.js";
import { renderContractTable } from "./modules/inspector/contractTable.js";
import { createJsonEditorView } from "./modules/inspector/jsonEditorView.js";

const resultado = document.getElementById("resultado-left");
const providerBadge = document.getElementById("provider-badge");
const httpBadge = document.getElementById("http-badge");
const endpointPath = document.getElementById("endpoint-path");
const btnCopyNorm = document.getElementById("btn-copy-norm");
const btnDownloadPdf = document.getElementById("btn-download-pdf");
const rightActions = document.getElementById("right-actions");
const summaryBox = document.getElementById("summary-box");
const tablaBody = document.getElementById("tabla-body");

let ultimoNormalizado = "";
let ultimaConsulta = null;

const jsonEditor = createJsonEditorView({
  root: document.getElementById("json-viewer"),
  body: document.getElementById("editor-body"),
  meta: document.getElementById("json-meta"),
  buttonFormat: document.getElementById("btn-format"),
  buttonCollapse: document.getElementById("btn-collapse"),
  buttonCopy: document.getElementById("btn-copy-raw"),
});

btnCopyNorm.addEventListener("click", () => {
  if (!ultimoNormalizado) return;
  navigator.clipboard.writeText(ultimoNormalizado);
  btnCopyNorm.textContent = "Copiado";
  setTimeout(() => (btnCopyNorm.textContent = "Copiar Normalizado"), 1400);
});

btnDownloadPdf.addEventListener("click", async () => {
  if (!ultimaConsulta) return;
  const label = btnDownloadPdf.querySelector("span");
  btnDownloadPdf.disabled = true;
  label.textContent = "Generando...";
  try {
    await descargarReportePdf(ultimaConsulta);
    label.textContent = "Descargado";
    setTimeout(() => {
      label.textContent = "Descargar PDF";
      btnDownloadPdf.disabled = false;
    }, 1400);
  } catch (error) {
    console.error("[LUNA PDF]", error);
    label.textContent = "Error al generar";
    setTimeout(() => {
      label.textContent = "Descargar PDF";
      btnDownloadPdf.disabled = false;
    }, 1600);
  }
});

async function manejarConsulta(tipo, numero) {
  rightActions.classList.add("hidden");
  ultimaConsulta = null;
  btnDownloadPdf.disabled = true;
  try {
    const payload = await consultarIdentidad(tipo, numero);
    const normalized = payload.normalized;
    const fields = normalized && normalized.fields ? normalized.fields : {};

    resultado.classList.remove("hidden");

    const esOk = payload.status >= 200 && payload.status < 300 && normalized !== null;
    httpBadge.textContent = `HTTP ${payload.status}`;
    httpBadge.className = `http-badge ${esOk ? "http-ok" : "http-err"}`;
    providerBadge.textContent = payload.provider || "proveedor";
    endpointPath.textContent = payload.endpoint || "/";

    renderSummary(summaryBox, fields);
    renderContractTable(tablaBody, fields, normalized ? normalized.mappings : {});

    ultimoNormalizado = normalized ? JSON.stringify(normalized, null, 2) : "";
    ultimaConsulta = esOk ? { tipo, numero, normalized } : null;
    btnDownloadPdf.disabled = !esOk;
    rightActions.classList.toggle("hidden", !esOk);
    jsonEditor.setData(payload.raw !== undefined ? payload.raw : payload);
  } catch (error) {
    resultado.classList.remove("hidden");
    httpBadge.textContent = "ERROR";
    httpBadge.className = "http-badge http-err";
    providerBadge.textContent = "local";
    endpointPath.textContent = "/api/v1/identity/consultar";
    renderSummary(summaryBox, {});
    renderContractTable(tablaBody, {}, {});
    ultimoNormalizado = "";
    ultimaConsulta = null;
    btnDownloadPdf.disabled = true;
    rightActions.classList.add("hidden");
    jsonEditor.setData({ error: String(error) });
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
  const authorLabel = document.getElementById("footer-author-label");
  const repoLink = document.getElementById("footer-repo");
  const repoLabel = document.getElementById("footer-repo-label");
  const sep = document.getElementById("footer-sep");

  try {
    const res = await fetch("/api/v1/meta");
    if (!res.ok) return;
    const meta = await res.json();

    let authorVisible = false;
    let repoVisible = false;

    const authorUrl = parseHttpUrl(meta && meta.author ? meta.author.url : "");
    if (authorUrl) {
      const authorName = meta.author.name && String(meta.author.name).trim();
      authorLink.href = authorUrl.href;
      authorLabel.textContent = authorName || authorUrl.pathname.replace(/^\/+/, "");
      authorLink.classList.remove("hidden");
      authorVisible = true;
    }

    const repoUrl = parseHttpUrl(meta && meta.repo ? meta.repo.url : "");
    if (repoUrl) {
      const repoName = meta.repo.name && String(meta.repo.name).trim();
      repoLink.href = repoUrl.href;
      repoLabel.textContent = repoName || repoUrl.pathname.replace(/^\/+/, "");
      repoLink.classList.remove("hidden");
      repoVisible = true;
    }

    sep.classList.toggle("hidden", !(authorVisible && repoVisible));
    footer.classList.toggle("hidden", !(authorVisible || repoVisible));
  } catch (_) {
    // Créditos opcionales: si falla /api/v1/meta, el pie permanece oculto
  }
}

initSearchForm({
  form: document.getElementById("form"),
  input: document.getElementById("numero"),
  counter: document.getElementById("counter"),
  buttons: Array.from(document.querySelectorAll(".segmented button")),
  submitButton: document.getElementById("btn-submit"),
  onSearch: manejarConsulta,
});

cargarCreditos();
