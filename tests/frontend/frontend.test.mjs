import test from "node:test";
import assert from "node:assert/strict";

import {
  resolverTipo,
  validarDocumento,
  initSearchForm,
} from "../../frontend/src/modules/search/searchForm.js";
import { buildJsonPath } from "../../frontend/src/modules/inspector/jsonPath.js";
import {
  buscarCoincidencias,
  buscarEnIndice,
  construirIndice,
  construirPathKey,
  contarEntradasLimitado,
  iterarEntradas,
  calcularColapsadosIniciales,
  esClaveSensible,
  enmascararDatos,
  serializarJson,
  MAX_SEARCH_MATCHES,
  MAX_SEARCH_ENTRIES,
  MAX_SEARCH_DEPTH,
  SEARCH_DEBOUNCE_MS,
} from "../../frontend/src/modules/inspector/jsonEditorView.js";
import { SEMANTIC_VALIDOS, evaluarVigencia } from "../../frontend/src/modules/inspector/resultState.js";
import { probarProveedor, interpretarDiagnostico } from "../../frontend/src/services/diagnosticsApi.js";
import { copyText } from "../../frontend/src/services/clipboard.js";

function crearClassList() {
  const clases = new Set();
  return {
    add: (...items) => items.forEach((c) => clases.add(c)),
    remove: (...items) => items.forEach((c) => clases.delete(c)),
    toggle: (clase, forzar) => {
      if (forzar === undefined) {
        if (clases.has(clase)) {
          clases.delete(clase);
          return false;
        }
        clases.add(clase);
        return true;
      }
      if (forzar) clases.add(clase);
      else clases.delete(clase);
      return Boolean(forzar);
    },
    contains: (clase) => clases.has(clase),
    values: () => Array.from(clases),
  };
}

function crearElemento({ value = "", dataset = {} } = {}) {
  const listeners = {};
  const attrs = {};
  const el = {
    value,
    dataset,
    textContent: "",
    disabled: false,
    maxLength: null,
    selectionStart: null,
    selectionEnd: null,
    classList: crearClassList(),
    _listeners: listeners,
    _attrs: attrs,
    addEventListener(tipo, fn) {
      (listeners[tipo] ||= []).push(fn);
    },
    setAttribute(clave, valor) {
      attrs[clave] = String(valor);
    },
    getAttribute(clave) {
      return attrs[clave] ?? null;
    },
    focus() {
      el.focused = true;
    },
    setSelectionRange(inicio, fin) {
      el.selectionStart = inicio;
      el.selectionEnd = fin;
    },
  };
  return el;
}

async function disparar(el, tipo, evento = {}) {
  const evt = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...evento };
  for (const fn of el._listeners[tipo] || []) {
    await fn(evt);
  }
  return evt;
}

function montarFormulario(onSearch) {
  const form = crearElemento();
  const input = crearElemento();
  const counter = crearElemento();
  const modeSelect = crearElemento({ value: "auto" });
  const submitButton = crearElemento();
  submitButton.disabled = true;
  const errorElement = crearElemento();
  errorElement.classList.add("is-empty");
  const llamadas = [];
  const buscar = onSearch || (async (tipo, numero) => {
    llamadas.push({ tipo, numero });
  });
  initSearchForm({
    form,
    input,
    counter,
    modeSelect,
    submitButton,
    onSearch: buscar,
    errorElement,
  });
  return { form, input, counter, modeSelect, submitButton, errorElement, llamadas };
}

async function cambiarModo(ui, modo) {
  ui.modeSelect.value = modo;
  await disparar(ui.modeSelect, "change");
}

test("validación: estados vacío, incompleto, válido e inválido", () => {
  const vacio = validarDocumento("auto", "");
  assert.equal(vacio.valid, false);
  assert.equal(vacio.state, "empty");
  assert.equal(vacio.message, "Introduce tu DNI (8 dígitos) o RUC (11 dígitos).");

  for (let len = 1; len <= 7; len += 1) {
    const numero = "1".repeat(len);
    const dni = validarDocumento("dni", numero);
    assert.equal(dni.valid, false);
    assert.equal(dni.state, "incomplete");
    assert.equal(dni.remaining, 8 - len);
    assert.match(dni.message, new RegExp(`Te (?:falta|faltan) ${8 - len} dígitos? para completar el DNI\\.`));

    const auto = validarDocumento("auto", numero);
    assert.equal(auto.valid, false);
    assert.equal(auto.state, "incomplete");
    assert.equal(auto.message, `DNI: ${len}/8 · RUC: ${len}/11`);
  }

  const dniValido = validarDocumento("dni", "61298912");
  assert.equal(dniValido.valid, true);
  assert.equal(dniValido.state, "valid");
  assert.equal(dniValido.tipo, "dni");
  assert.equal(dniValido.message, "DNI válido · 8/8");
  assert.equal(dniValido.remaining, 0);

  const dniLargo = validarDocumento("dni", "612989121");
  assert.equal(dniLargo.valid, false);
  assert.equal(dniLargo.state, "invalid");
  assert.equal(dniLargo.message, "El DNI debe contener exactamente 8 dígitos. Te sobra 1 dígito.");
  assert.equal(validarDocumento("dni", "20123456789").message, "El DNI debe contener exactamente 8 dígitos. Te sobran 3 dígitos.");

  for (let len = 1; len <= 10; len += 1) {
    const numero = "2".repeat(len);
    const ruc = validarDocumento("ruc", numero);
    assert.equal(ruc.valid, false);
    assert.equal(ruc.state, "incomplete");
    assert.equal(ruc.remaining, 11 - len);
    assert.match(ruc.message, new RegExp(`Te (?:falta|faltan) ${11 - len} dígitos? para completar el RUC\\.`));
  }

  const rucValido = validarDocumento("ruc", "20123456789");
  assert.equal(rucValido.valid, true);
  assert.equal(rucValido.state, "valid");
  assert.equal(rucValido.tipo, "ruc");
  assert.equal(rucValido.message, "RUC válido · 11/11");

  const rucLargo = validarDocumento("ruc", "201234567890");
  assert.equal(rucLargo.valid, false);
  assert.equal(rucLargo.state, "invalid");
  assert.equal(rucLargo.message, "El RUC debe contener exactamente 11 dígitos. Te sobra 1 dígito.");
});

test("validación: modo automático, espacios y caracteres no numéricos", () => {
  const autoDni = validarDocumento("auto", "61298912");
  assert.equal(autoDni.valid, true);
  assert.equal(autoDni.tipo, "dni");
  assert.equal(autoDni.message, "DNI válido · 8/8");

  const auto9 = validarDocumento("auto", "123456789");
  assert.equal(auto9.valid, false);
  assert.equal(auto9.state, "incomplete");
  assert.equal(auto9.remaining, 2);
  assert.equal(auto9.message, "Te faltan 2 dígitos para completar un RUC.");

  const auto10 = validarDocumento("auto", "1234567890");
  assert.equal(auto10.state, "incomplete");
  assert.equal(auto10.remaining, 1);
  assert.equal(auto10.message, "Te faltan 1 dígito para completar un RUC.");

  const autoRuc = validarDocumento("auto", "20123456789");
  assert.equal(autoRuc.valid, true);
  assert.equal(autoRuc.tipo, "ruc");
  assert.equal(autoRuc.message, "RUC válido · 11/11");

  const autoLargo = validarDocumento("auto", "123456789012");
  assert.equal(autoLargo.valid, false);
  assert.equal(autoLargo.state, "invalid");
  assert.equal(autoLargo.message, "El documento no puede superar los 11 dígitos.");

  const conEspacios = validarDocumento("auto", " 61298912 ");
  assert.equal(conEspacios.valid, true);
  const conLetras = validarDocumento("dni", "6129a912");
  assert.equal(conLetras.valid, false);
  assert.equal(conLetras.state, "invalid");
  const autoLetras = validarDocumento("auto", "abc");
  assert.equal(autoLetras.valid, false);
  assert.equal(autoLetras.state, "invalid");
  assert.equal(resolverTipo("auto", "12345"), null);
});

test("comportamiento: inicialización Auto, máximo 11, contador y mensajes", async () => {
  const ui = montarFormulario();
  assert.equal(ui.modeSelect.value, "auto");
  assert.equal(ui.input.maxLength, 11);
  assert.equal(ui.input.getAttribute("maxlength"), "11");
  assert.equal(ui.counter.textContent, "0/8");
  assert.equal(ui.submitButton.disabled, true);
  assert.equal(ui.input.getAttribute("aria-invalid"), "false");
  assert.equal(ui.errorElement.classList.contains("is-empty"), true);
  assert.equal(ui.errorElement.textContent, "Introduce tu DNI (8 dígitos) o RUC (11 dígitos).");
  assert.equal(ui.input.classList.values().length, 0);

  ui.input.value = "12345";
  await disparar(ui.input, "input");
  assert.equal(ui.counter.textContent, "5/8");
  assert.equal(ui.errorElement.textContent, "DNI: 5/8 · RUC: 5/11");
  assert.equal(ui.input.classList.contains("input-state-incomplete"), true);
  assert.equal(ui.errorElement.classList.contains("is-incomplete"), true);
  assert.equal(ui.submitButton.disabled, true);
  assert.equal(ui.input.getAttribute("aria-invalid"), "false");

  ui.input.value = "61298912";
  await disparar(ui.input, "input");
  assert.equal(ui.counter.textContent, "8/8");
  assert.equal(ui.errorElement.textContent, "DNI válido · 8/8");
  assert.equal(ui.input.classList.contains("input-state-valid"), true);
  assert.equal(ui.input.classList.contains("input-state-incomplete"), false);
  assert.equal(ui.errorElement.classList.contains("is-valid"), true);
  assert.equal(ui.errorElement.classList.contains("is-incomplete"), false);
  assert.equal(ui.submitButton.disabled, false);
  assert.equal(ui.input.getAttribute("aria-invalid"), "false");
  assert.equal(ui.modeSelect.value, "auto");

  ui.input.value = "612989121";
  await disparar(ui.input, "input");
  assert.equal(ui.counter.textContent, "9/11");
  assert.equal(ui.errorElement.textContent, "Te faltan 2 dígitos para completar un RUC.");
  assert.equal(ui.errorElement.classList.contains("is-incomplete"), true);
  assert.equal(ui.input.classList.contains("input-state-valid"), false);
  assert.equal(ui.input.classList.contains("input-state-incomplete"), true);
  assert.equal(ui.submitButton.disabled, true);

  ui.input.value = "20123456789";
  await disparar(ui.input, "input");
  assert.equal(ui.counter.textContent, "11/11");
  assert.equal(ui.errorElement.textContent, "RUC válido · 11/11");
  assert.equal(ui.submitButton.disabled, false);
  assert.equal(ui.modeSelect.value, "auto");
});

test("comportamiento: límites dinámicos según el selector", async () => {
  const ui = montarFormulario();

  await cambiarModo(ui, "dni");
  assert.equal(ui.input.maxLength, 8);
  assert.equal(ui.input.getAttribute("maxlength"), "8");

  await cambiarModo(ui, "ruc");
  assert.equal(ui.input.maxLength, 11);
  assert.equal(ui.input.getAttribute("maxlength"), "11");

  await cambiarModo(ui, "dni");
  ui.input.value = "1234567";
  await disparar(ui.input, "input");
  assert.equal(ui.counter.textContent, "7/8");
  assert.equal(ui.errorElement.textContent, "Te falta 1 dígito para completar el DNI.");
  assert.equal(ui.submitButton.disabled, true);

  ui.input.value = "61298912";
  await disparar(ui.input, "input");
  assert.equal(ui.counter.textContent, "8/8");
  assert.equal(ui.submitButton.disabled, false);

  await cambiarModo(ui, "ruc");
  ui.input.value = "2012345678";
  await disparar(ui.input, "input");
  assert.equal(ui.counter.textContent, "10/11");
  assert.equal(ui.errorElement.textContent, "Te falta 1 dígito para completar el RUC.");
  assert.equal(ui.submitButton.disabled, true);

  ui.input.value = "20123456789";
  await disparar(ui.input, "input");
  assert.equal(ui.counter.textContent, "11/11");
  assert.equal(ui.submitButton.disabled, false);

  await cambiarModo(ui, "auto");
  assert.equal(ui.input.maxLength, 11);
  assert.equal(ui.input.getAttribute("maxlength"), "11");
});

test("comportamiento: cambiar a DNI conserva un RUC existente y lo marca inválido", async () => {
  const ui = montarFormulario();
  ui.input.value = "20123456789";
  await disparar(ui.input, "input");
  assert.equal(ui.errorElement.textContent, "RUC válido · 11/11");
  assert.equal(ui.submitButton.disabled, false);

  await cambiarModo(ui, "dni");
  assert.equal(ui.input.value, "20123456789");
  assert.equal(ui.input.maxLength, 8);
  assert.equal(ui.input.getAttribute("maxlength"), "8");
  assert.equal(ui.counter.textContent, "11/8");
  assert.equal(ui.input.classList.contains("input-state-invalid"), true);
  assert.equal(ui.errorElement.classList.contains("is-error"), true);
  assert.equal(ui.errorElement.textContent, "El DNI debe contener exactamente 8 dígitos. Te sobran 3 dígitos.");
  assert.equal(ui.input.getAttribute("aria-invalid"), "true");
  assert.equal(ui.submitButton.disabled, true);

  ui.input.value = "2012345";
  await disparar(ui.input, "input");
  assert.equal(ui.input.value, "2012345");
  assert.equal(ui.counter.textContent, "7/8");
  assert.equal(ui.errorElement.textContent, "Te falta 1 dígito para completar el DNI.");
  assert.equal(ui.submitButton.disabled, true);

  ui.input.value = "20123456";
  await disparar(ui.input, "input");
  assert.equal(ui.input.value, "20123456");
  assert.equal(ui.counter.textContent, "8/8");
  assert.equal(ui.errorElement.textContent, "DNI válido · 8/8");
  assert.equal(ui.submitButton.disabled, false);
});

test("comportamiento: selector permanece en Auto al reconocer DNI o RUC", async () => {
  const ui = montarFormulario();
  ui.input.value = "61298912";
  await disparar(ui.input, "input");
  assert.equal(ui.errorElement.textContent, "DNI válido · 8/8");
  assert.equal(ui.modeSelect.value, "auto");

  ui.input.value = "20123456789";
  await disparar(ui.input, "input");
  assert.equal(ui.errorElement.textContent, "RUC válido · 11/11");
  assert.equal(ui.modeSelect.value, "auto");
});

test("comportamiento: pegado respeta el límite del tipo seleccionado", async () => {
  const ui = montarFormulario();
  await cambiarModo(ui, "dni");
  ui.input.value = "20123456789";
  await disparar(ui.input, "input");
  assert.equal(ui.input.value, "20123456");
  assert.equal(ui.counter.textContent, "8/8");
  assert.equal(ui.submitButton.disabled, false);

  const uiRuc = montarFormulario();
  await cambiarModo(uiRuc, "ruc");
  uiRuc.input.value = "201234567890";
  await disparar(uiRuc.input, "input");
  assert.equal(uiRuc.input.value, "20123456789");
  assert.equal(uiRuc.counter.textContent, "11/11");

  const uiAuto = montarFormulario();
  uiAuto.input.value = "201234567890123";
  await disparar(uiAuto.input, "input");
  assert.equal(uiAuto.input.value, "20123456789");
  assert.equal(uiAuto.input.maxLength, 11);
});

test("comportamiento: normalización de entrada y conservación del cursor", async () => {
  const ui = montarFormulario();
  ui.input.value = "61-29a8912";
  ui.input.selectionStart = 10;
  await disparar(ui.input, "input");
  assert.equal(ui.input.value, "61298912");
  assert.equal(ui.errorElement.textContent, "DNI válido · 8/8");

  ui.input.value = "12a34";
  ui.input.selectionStart = 3;
  await disparar(ui.input, "input");
  assert.equal(ui.input.value, "1234");
  assert.equal(ui.input.selectionStart, 2);

  ui.input.value = "999999999999999";
  await disparar(ui.input, "input");
  assert.equal(ui.input.value, "99999999999");
  assert.equal(ui.input.value.length, 11);
});

test("comportamiento: modo vacío no muestra error al cambiar de tipo", async () => {
  const ui = montarFormulario();
  await cambiarModo(ui, "dni");
  assert.equal(ui.errorElement.textContent, "Introduce tu DNI (8 dígitos) o RUC (11 dígitos).");
  assert.equal(ui.errorElement.classList.contains("is-empty"), true);
  assert.equal(ui.errorElement.classList.contains("is-error"), false);
  assert.equal(ui.input.getAttribute("aria-invalid"), "false");
  assert.equal(ui.submitButton.disabled, true);
  await cambiarModo(ui, "ruc");
  assert.equal(ui.errorElement.textContent, "Introduce tu DNI (8 dígitos) o RUC (11 dígitos).");
  assert.equal(ui.input.getAttribute("aria-invalid"), "false");
});

test("comportamiento: submit inválido se bloquea y válido muestra estado de carga", async () => {
  const ui = montarFormulario();
  ui.input.value = "123";
  await disparar(ui.input, "input");
  const evtInvalido = await disparar(ui.form, "submit");
  assert.equal(evtInvalido.defaultPrevented, true);
  assert.equal(ui.llamadas.length, 0);
  assert.equal(ui.submitButton.textContent, "");

  let resolver;
  const ui2 = montarFormulario(async (tipo, numero) => {
    ui2.llamadas.push({ tipo, numero });
    await new Promise((resolve) => { resolver = resolve; });
  });
  ui2.input.value = "61298912";
  await disparar(ui2.input, "input");
  const envio = disparar(ui2.form, "submit");
  await Promise.resolve();
  assert.equal(ui2.submitButton.disabled, true);
  assert.equal(ui2.submitButton.textContent, "Consultando...");
  assert.equal(ui2.llamadas.length, 1);
  assert.deepEqual(ui2.llamadas[0], { tipo: "dni", numero: "61298912" });
  resolver();
  await envio;
  assert.equal(ui2.submitButton.textContent, "Consultar");
  assert.equal(ui2.submitButton.disabled, false);
  assert.equal(ui2.input.value, "61298912");
});

test("comportamiento: la consulta envía el tipo correcto según el modo", async () => {
  const uiDni = montarFormulario();
  await cambiarModo(uiDni, "dni");
  uiDni.input.value = "61298912";
  await disparar(uiDni.input, "input");
  await disparar(uiDni.form, "submit");
  assert.deepEqual(uiDni.llamadas[0], { tipo: "dni", numero: "61298912" });

  const uiRuc = montarFormulario();
  await cambiarModo(uiRuc, "ruc");
  uiRuc.input.value = "20123456789";
  await disparar(uiRuc.input, "input");
  await disparar(uiRuc.form, "submit");
  assert.deepEqual(uiRuc.llamadas[0], { tipo: "ruc", numero: "20123456789" });

  const uiAuto = montarFormulario();
  uiAuto.input.value = "20123456789";
  await disparar(uiAuto.input, "input");
  await disparar(uiAuto.form, "submit");
  assert.deepEqual(uiAuto.llamadas[0], { tipo: "ruc", numero: "20123456789" });
});

test("comportamiento: limpieza de clases y estados al volver a vacío", async () => {
  const ui = montarFormulario();
  ui.input.value = "61298912";
  await disparar(ui.input, "input");
  assert.equal(ui.input.classList.contains("input-state-valid"), true);
  ui.input.value = "123456789";
  await disparar(ui.input, "input");
  assert.equal(ui.input.classList.contains("input-state-valid"), false);
  assert.equal(ui.input.classList.contains("input-state-incomplete"), true);
  assert.equal(ui.errorElement.classList.contains("is-valid"), false);
  assert.equal(ui.errorElement.classList.contains("is-incomplete"), true);
  ui.input.value = "";
  await disparar(ui.input, "input");
  assert.equal(ui.input.classList.values().length, 0);
  assert.equal(ui.input.getAttribute("aria-invalid"), "false");
  assert.equal(ui.errorElement.classList.contains("is-empty"), true);
  assert.equal(ui.errorElement.classList.contains("is-incomplete"), false);
  assert.equal(ui.submitButton.disabled, true);
});

test("rutas JSON con notación de puntos y corchetes", () => {
  assert.equal(buildJsonPath([]), "$");
  assert.equal(buildJsonPath(["data", "persona", "nombres"]), "$.data.persona.nombres");
  assert.equal(buildJsonPath(["telefonos", 0]), "$.telefonos[0]");
  assert.equal(buildJsonPath(["clave-especial", "otra"]), '$["clave-especial"].otra');
});

test("búsqueda JSON insensible a mayúsculas en claves y valores anidados", () => {
  const raw = {
    data: {
      persona: {
        nombres: "JUAN PEREZ",
        apellidoPaterno: "PEREZ",
      },
    },
    telefonos: ["999111222", "988777666"],
  };
  const porClave = buscarCoincidencias(raw, "persona");
  assert.equal(porClave.count, 1);
  assert.ok(porClave.matches.has(JSON.stringify(["data", "persona"])));
  assert.ok(porClave.ancestors.has(JSON.stringify(["data"])));

  const porValor = buscarCoincidencias(raw, "perez");
  assert.equal(porValor.count, 2);
  assert.ok(porValor.matches.has(JSON.stringify(["data", "persona", "nombres"])));
  assert.ok(porValor.matches.has(JSON.stringify(["data", "persona", "apellidoPaterno"])));

  const sinResultados = buscarCoincidencias(raw, "inexistente");
  assert.equal(sinResultados.count, 0);
});

test("correcciones: singular/plural y correspondencia de clases CSS", async () => {
  assert.equal(
    validarDocumento("dni", "1234567").message,
    "Te falta 1 dígito para completar el DNI."
  );
  assert.equal(
    validarDocumento("dni", "123456").message,
    "Te faltan 2 dígitos para completar el DNI."
  );
  const ui = montarFormulario();
  await cambiarModo(ui, "dni");
  ui.input.value = "61298912";
  await disparar(ui.input, "input");
  assert.equal(ui.input.classList.contains("input-state-valid"), true);
  assert.equal(ui.errorElement.classList.contains("is-valid"), true);
  assert.equal(ui.errorElement.classList.contains("is-error"), false);

  ui.input.value = "612989121";
  ui.input.maxLength = 8;
  await disparar(ui.input, "input");
  assert.equal(ui.input.value, "61298912");
  await cambiarModo(ui, "ruc");
  ui.input.value = "20123456789";
  await disparar(ui.input, "input");
  assert.equal(ui.input.classList.contains("input-state-valid"), true);
  assert.equal(ui.errorElement.classList.contains("is-valid"), true);

  ui.input.value = "";
  await disparar(ui.input, "input");
  assert.equal(ui.input.classList.contains("input-state-valid"), false);
  assert.equal(ui.errorElement.classList.contains("is-valid"), false);
  assert.equal(ui.errorElement.classList.contains("is-empty"), true);
});

test("comportamiento: onDocumentChange informa cambios de documento y modo", async () => {
  const cambios = [];
  const form = crearElemento();
  const input = crearElemento();
  const counter = crearElemento();
  const modeSelect = crearElemento({ value: "auto" });
  const submitButton = crearElemento();
  const errorElement = crearElemento();
  initSearchForm({
    form,
    input,
    counter,
    modeSelect,
    submitButton,
    onSearch: async () => {},
    onDocumentChange: (cambio) => cambios.push(cambio),
    errorElement,
  });
  assert.equal(cambios.length, 0);
  input.value = "61298912";
  await disparar(input, "input");
  assert.equal(cambios.length, 1);
  assert.deepEqual(cambios[0], {
    modo: "auto",
    tipo: "dni",
    numero: "61298912",
    valid: true,
    state: "valid",
  });
  modeSelect.value = "ruc";
  await disparar(modeSelect, "change");
  assert.equal(cambios.length, 2);
  assert.equal(cambios[1].modo, "ruc");
  assert.equal(cambios[1].valid, false);
});

test("resultados obsoletos: vigencia y estado provider_busy", () => {
  const mostrada = { tipo: "dni", numero: "61298912", semantic_status: "success", requestId: 1 };
  assert.equal(evaluarVigencia(mostrada, { tipo: "dni", numero: "61298912", valid: true }), true);
  assert.equal(evaluarVigencia(mostrada, { tipo: "dni", numero: "61298913", valid: true }), false);
  assert.equal(evaluarVigencia(mostrada, { tipo: "dni", numero: "61298912", valid: false }), false);
  assert.equal(evaluarVigencia(mostrada, { tipo: "ruc", numero: "61298912", valid: true }), false);
  assert.equal(evaluarVigencia(null, { tipo: "dni", numero: "61298912", valid: true }), false);
  assert.equal(SEMANTIC_VALIDOS.has("provider_busy"), true);
});

test("privacidad JSON: claves sensibles, enmascarado y copiado", () => {
  const raw = {
    data: {
      persona: {
        dni: "61298912",
        numeroDocumento: "61298912",
        document_number: "61298912",
        nombres: "JUAN PEREZ",
        apellido_paterno: "PEREZ",
        nombreCompleto: "JUAN PEREZ",
        correoElectronico: "juan@example.com",
        telefonos: ["999111222", "988777666"],
        direccion: { calle: "Av. Peru 123", ciudad: "Lima" },
        codigoInterno: "TEC-001",
      },
    },
    success: true,
  };
  for (const key of ["dni", "ruc", "numeroDocumento", "document_number", "nombres", "apellido_paterno", "nombreCompleto", "correo_electronico", "telefono", "direccion", "fechaNacimiento"]) {
    assert.equal(esClaveSensible(key), true, key);
  }
  assert.equal(esClaveSensible("success"), false);
  assert.equal(esClaveSensible("codigoInterno"), false);
  assert.equal(esClaveSensible("status"), false);

  const copia = enmascararDatos(raw);
  assert.notEqual(copia, raw);
  assert.equal(raw.data.persona.dni, "61298912");
  assert.equal(copia.data.persona.dni, "••••••");
  assert.equal(copia.data.persona.numeroDocumento, "••••••");
  assert.equal(copia.data.persona.document_number, "••••••");
  assert.equal(copia.data.persona.nombres, "••••••");
  assert.equal(copia.data.persona.telefonos[0], "••••••");
  assert.equal(copia.data.persona.direccion.calle, "••••••");
  assert.equal(copia.data.persona.codigoInterno, "TEC-001");
  assert.equal(copia.success, true);
  assert.deepEqual(raw.data.persona.telefonos, ["999111222", "988777666"]);

  const normal = serializarJson(raw, { minificado: true, privacidad: false });
  const privado = serializarJson(raw, { minificado: true, privacidad: true });
  assert.match(normal, /61298912/);
  assert.doesNotMatch(privado, /61298912/);
  assert.match(privado, /••••••/);
});

test("privacidad JSON: búsqueda compatible sin filtrar valores ocultos", () => {
  const raw = { persona: { dni: "61298912", nombres: "JUAN PEREZ" }, codigo: "ABC-123" };
  const indice = construirIndice(raw);
  const oculto = buscarEnIndice(indice, "61298912", { privacidad: true });
  assert.equal(oculto.count, 0);
  const clave = buscarEnIndice(indice, "dni", { privacidad: true });
  assert.equal(clave.count, 1);
  assert.ok(clave.matches.has(JSON.stringify(["persona", "dni"])));
  assert.ok(clave.ancestors.has(JSON.stringify(["persona"])));
  const publico = buscarEnIndice(indice, "61298912", { privacidad: false });
  assert.equal(publico.count, 1);
  const normal = buscarEnIndice(indice, "ABC-123", { privacidad: true });
  assert.equal(normal.count, 1);
});

test("rendimiento JSON: índice iterativo y límites en estructuras grandes", () => {
  const grande = { items: Array.from({ length: 10000 }, (_, i) => ({ id: i, valor: `v-${i}` })) };
  const inicio = Date.now();
  const indice = construirIndice(grande);
  assert.equal(indice.truncated, false);
  assert.ok(indice.entries.length > 0);
  assert.ok(indice.entries.length <= MAX_SEARCH_ENTRIES);
  assert.equal(indice.visited, indice.entries.length);
  assert.equal(indice.maxEntries, MAX_SEARCH_ENTRIES);
  assert.equal(indice.maxDepthReached, false);
  assert.ok(indice.entries.every((entrada) => !("segments" in entrada)));
  assert.ok(indice.entries.every((entrada) => typeof entrada.parentIndex === "number"));
  const pocos = buscarEnIndice(indice, "v-9999");
  assert.ok(pocos.count >= 1);
  assert.equal(pocos.indexTruncated, false);
  const muchos = buscarEnIndice(construirIndice(Array.from({ length: 500 }, () => "coincide")), "coincide");
  assert.equal(muchos.count, MAX_SEARCH_MATCHES);
  assert.equal(muchos.truncated, true);
  assert.equal(muchos.matchesTruncated, true);
  assert.equal(muchos.indexTruncated, false);

  const colapsados = calcularColapsadosIniciales(grande);
  assert.equal(colapsados.has(JSON.stringify(["items"])), true);
  assert.equal(colapsados.has(JSON.stringify([])), false);
  let profundo = { valor: 1 };
  for (let i = 0; i < 50; i += 1) profundo = { hijo: profundo };
  const indiceProfundo = construirIndice(profundo);
  assert.ok(indiceProfundo.entries.length > 0);
  assert.equal(buscarEnIndice(indiceProfundo, "valor").count, 1);
  const transcurrido = Date.now() - inicio;
  assert.ok(transcurrido < 5000);
  assert.ok(SEARCH_DEBOUNCE_MS >= 150 && SEARCH_DEBOUNCE_MS <= 200);
});

test("rendimiento JSON: array enorme, truncado y primeras coincidencias", () => {
  const enorme = Array.from({ length: 100000 }, (_, i) => `elemento-${i}`);
  const indice = construirIndice(enorme);
  assert.equal(indice.truncated, true);
  assert.equal(indice.entries.length, MAX_SEARCH_ENTRIES);
  assert.equal(indice.visited, MAX_SEARCH_ENTRIES);
  assert.equal(indice.maxEntries, MAX_SEARCH_ENTRIES);
  const primera = buscarEnIndice(indice, "elemento-5");
  assert.ok(primera.count >= 1);
  assert.equal(primera.indexTruncated, true);
  const sinResultado = buscarEnIndice(indice, "no-existe-en-ningun-nodo");
  assert.equal(sinResultado.count, 0);
  assert.equal(sinResultado.indexTruncated, true);
  assert.equal(sinResultado.matchesTruncated, false);
});

test("rendimiento JSON: objetos extensos, conteo limitado y propiedades propias", () => {
  const extenso = {};
  for (let i = 0; i < 10000; i += 1) extenso[`k${i}`] = i;
  const conteo = contarEntradasLimitado(extenso, 50);
  assert.equal(conteo.count, 50);
  assert.equal(conteo.exact, false);
  assert.equal(conteo.display, "50+");
  const colapsados = calcularColapsadosIniciales(extenso);
  assert.equal(colapsados.has("[]"), true);

  const pequeño = { a: 1, b: 2 };
  assert.deepEqual(contarEntradasLimitado(pequeño, 50), { count: 2, exact: true, display: "2" });
  const conProto = Object.create({ heredada: "no" });
  conProto.propia = "si";
  assert.deepEqual([...iterarEntradas(conProto)], [["propia", "si"]]);
  assert.deepEqual([...iterarEntradas(["x", "y"])], [[0, "x"], [1, "y"]]);
});

test("rendimiento JSON: profundidad, rutas y reconstrucción con buildJsonPath", () => {
  let profundo = { hoja: "fin" };
  for (let i = 0; i < MAX_SEARCH_DEPTH + 20; i += 1) profundo = { nivel: profundo };
  const indice = construirIndice(profundo);
  assert.equal(indice.maxDepthReached, true);
  assert.ok(indice.entries.length > 0);
  let nodoProfundo = profundo;
  for (let i = 0; i < MAX_SEARCH_DEPTH - 2; i += 1) nodoProfundo = nodoProfundo.nivel;
  assert.ok(buscarEnIndice(indice, "nivel").count >= 1);

  const sample = {
    data: { persona: { nombres: "JUAN" } },
    telefonos: ["999111222"],
    objeto: { "clave con espacios": 1 },
  };
  const indexSample = construirIndice(sample);
  const paths = indexSample.entries.map((e) => e.pathKey);
  assert.ok(paths.includes(JSON.stringify(["data", "persona", "nombres"])));
  assert.ok(paths.includes(JSON.stringify(["telefonos", 0])));
  assert.ok(paths.includes(JSON.stringify(["objeto", "clave con espacios"])));
  assert.equal(
    construirPathKey(construirPathKey("[]", "objeto"), "clave con espacios"),
    JSON.stringify(["objeto", "clave con espacios"])
  );

  const objetivo = indexSample.entries.find((e) => e.pathKey === JSON.stringify(["objeto", "clave con espacios"]));
  const segmentos = [];
  let actual = objetivo;
  while (actual && actual.parentIndex >= 0) {
    segmentos.unshift(actual.segment);
    actual = indexSample.entries[actual.parentIndex];
  }
  assert.deepEqual(segmentos, ["objeto", "clave con espacios"]);
  assert.equal(buildJsonPath(segmentos), '$.objeto["clave con espacios"]');
  assert.deepEqual(buildJsonPath(["data", "persona", "nombres"]), "$.data.persona.nombres");
  assert.deepEqual(buildJsonPath(["telefonos", 0]), "$.telefonos[0]");
});

test("privacidad JSON: índice, búsqueda, rutas y copiado sin filtrar originales", () => {
  const raw = {
    persona: { dni: "61298912", nombres: "JUAN PEREZ" },
    telefonos: ["999111222", "988777666"],
    publico: "ABC-123",
  };
  const indice = construirIndice(raw);
  assert.equal(indice.entries.find((e) => e.pathKey === JSON.stringify(["persona", "dni"])).sensitive, true);
  assert.equal(indice.entries.find((e) => e.pathKey === JSON.stringify(["telefonos", 0])).sensitive, true);
  assert.equal(buscarEnIndice(indice, "61298912", { privacidad: true }).count, 0);
  assert.equal(buscarEnIndice(indice, "999111222", { privacidad: true }).count, 0);
  assert.equal(buscarEnIndice(indice, "ABC-123", { privacidad: true }).count, 1);
  const copia = enmascararDatos(raw);
  assert.doesNotMatch(JSON.stringify(copia), /61298912|999111222|JUAN PEREZ/);
  assert.match(JSON.stringify(copia), /ABC-123/);
  assert.match(JSON.stringify(raw), /61298912/);
  assert.match(serializarJson(raw, { privacidad: true }), /••••••/);
  assert.equal(buildJsonPath(["persona", "dni"]), "$.persona.dni");
});

test("diagnóstico proveedor: servicio y estados", async () => {
  assert.deepEqual(interpretarDiagnostico({ status: "not_configured" }), {
    clase: "is-muted",
    texto: "Sin configurar",
  });
  const okUnknown = interpretarDiagnostico({ status: "ok", latency_ms: 83.24, authentication: "unknown" });
  assert.equal(okUnknown.texto, "Conectado · 83.24 ms · Autenticación no verificada");
  assert.equal(okUnknown.clase, "is-ok");

  const okAccepted = interpretarDiagnostico({ status: "ok", latency_ms: 83.24, authentication: "accepted" });
  assert.equal(okAccepted.texto, "Conectado · 83.24 ms · Credenciales verificadas");
  assert.equal(okAccepted.clase, "is-ok");

  const rechazada = interpretarDiagnostico({ status: "authentication_rejected" });
  assert.equal(rechazada.texto, "Autenticación rechazada");
  assert.equal(rechazada.clase, "is-error");

  const rechazoConStatusOk = interpretarDiagnostico({ status: "ok", authentication: "rejected" });
  assert.equal(rechazoConStatusOk.texto, "Autenticación rechazada");
  assert.equal(rechazoConStatusOk.clase, "is-error");

  const timeout = interpretarDiagnostico({ status: "timeout" });
  assert.equal(timeout.texto, "Timeout");
  assert.equal(timeout.clase, "is-error");

  const noDisponible = interpretarDiagnostico({ status: "not_found" });
  assert.equal(noDisponible.texto, "Ruta de salud no disponible");
  assert.equal(noDisponible.clase, "is-warn");

  const conexion = interpretarDiagnostico({ status: "connection_error" });
  assert.equal(conexion.texto, "Error de conexión");
  assert.equal(conexion.clase, "is-error");

  const proveedor = interpretarDiagnostico({ status: "provider_error" });
  assert.equal(proveedor.texto, "Error del proveedor");
  assert.equal(proveedor.clase, "is-error");

  let llamada = null;
  globalThis.fetch = async (url, options) => {
    llamada = { url, options };
    return {
      ok: true,
      json: async () => ({ status: "ok", connection: "reachable", authentication: "accepted" }),
    };
  };
  const data = await probarProveedor();
  assert.equal(llamada.url, "/api/v1/diagnostics/provider");
  assert.equal(llamada.options.method, "POST");
  assert.equal(data.status, "ok");
});

test("portapapeles: éxito y fallo controlado", async () => {
  let capturado = null;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      clipboard: {
        writeText: async (text) => {
          capturado = text;
        },
      },
    },
  });
  await copyText("texto de prueba");
  assert.equal(capturado, "texto de prueba");

  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      clipboard: {
        writeText: async () => {
          throw new Error("permiso denegado");
        },
      },
    },
  });
  await assert.rejects(() => copyText("fallo"), /portapapeles/i);
});
