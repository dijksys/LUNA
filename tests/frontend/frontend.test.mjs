import test from "node:test";
import assert from "node:assert/strict";

import {
  resolverTipo,
  validarDocumento,
  initSearchForm,
} from "../../frontend/src/modules/search/searchForm.js";
import { buildJsonPath } from "../../frontend/src/modules/inspector/jsonPath.js";
import { buscarCoincidencias } from "../../frontend/src/modules/inspector/jsonEditorView.js";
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
    assert.match(dni.message, new RegExp(`Te faltan ${8 - len} dígitos? para completar el DNI\\.`));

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
    assert.match(ruc.message, new RegExp(`Te faltan ${11 - len} dígitos? para completar el RUC\\.`));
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
