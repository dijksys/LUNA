import test from "node:test";
import assert from "node:assert/strict";

import { resolverTipo, validarDocumento } from "../../frontend/src/modules/search/searchForm.js";
import { buildJsonPath } from "../../frontend/src/modules/inspector/jsonPath.js";
import { buscarCoincidencias } from "../../frontend/src/modules/inspector/jsonEditorView.js";
import { copyText } from "../../frontend/src/services/clipboard.js";

test("validación DNI, RUC y modo automático", () => {
  assert.equal(validarDocumento("dni", "61298912").valid, true);
  assert.equal(validarDocumento("dni", "123").message, "El DNI debe contener exactamente 8 dígitos.");
  assert.equal(validarDocumento("ruc", "20123456789").valid, true);
  assert.equal(validarDocumento("ruc", "123").message, "El RUC debe contener exactamente 11 dígitos.");
  assert.equal(validarDocumento("auto", "61298912").tipo, "dni");
  assert.equal(validarDocumento("auto", "20123456789").tipo, "ruc");
  assert.equal(validarDocumento("auto", "12345").valid, false);
  assert.equal(validarDocumento("auto", "12345").message, "Introduce un DNI de 8 dígitos o un RUC de 11 dígitos.");
  assert.equal(resolverTipo("auto", "12345"), null);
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
