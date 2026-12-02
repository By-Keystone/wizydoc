import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { test } from "node:test";

// Las reglas de dependencia de AGENTS.md («Estructura») las revisa esta prueba
// y no la memoria de quien revisa el PR: un import que las rompe compila y
// funciona, y sólo se nota cuando dos subdominios ya no se pueden cambiar por
// separado.

const SRC = path.join(__dirname, "../src");
const SUBDOMAINS = path.join(SRC, "subdomains");

const IMPORT = /(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g;

const sourceFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(entryPath);
    return entry.name.endsWith(".ts") ? [entryPath] : [];
  });

const relativeImports = (file: string): string[] =>
  [...readFileSync(file, "utf8").matchAll(IMPORT)].map(([, specifier]) =>
    path.resolve(path.dirname(file), specifier),
  );

const subdomainOf = (file: string): string | undefined => {
  const relative = path.relative(SUBDOMAINS, file);
  return relative.startsWith("..") ? undefined : relative.split(path.sep)[0];
};

const show = (file: string) => path.relative(path.join(SRC, ".."), file);

test("un subdominio no importa a otro subdominio", () => {
  const violations = sourceFiles(SUBDOMAINS).flatMap((file) =>
    relativeImports(file)
      .filter((target) => {
        const targetSubdomain = subdomainOf(target);
        return (
          targetSubdomain !== undefined && targetSubdomain !== subdomainOf(file)
        );
      })
      .map((target) => `${show(file)} importa ${show(target)}`),
  );

  assert.deepEqual(
    violations,
    [],
    "Un subdominio sólo importa su propio código y lo que está en la raíz de src/. " +
      "Si necesitas un ítem que escribe otro subdominio, declara tu propio esquema " +
      "de lectura en un puerto y agrega una prueba de contrato (AGENTS.md, «Estructura»).",
  );
});

test("la raíz de src/ no importa ningún subdominio", () => {
  const rootFiles = sourceFiles(SRC).filter(
    (file) => subdomainOf(file) === undefined,
  );
  const violations = rootFiles.flatMap((file) =>
    relativeImports(file)
      .filter((target) => subdomainOf(target) !== undefined)
      .map((target) => `${show(file)} importa ${show(target)}`),
  );

  assert.deepEqual(
    violations,
    [],
    "Lo que está en la raíz de src/ lo usan todos los subdominios, así que no " +
      "puede depender de ninguno. Si hace falta algo de un subdominio, el " +
      "subdominio se lo pasa como parámetro (AGENTS.md, «Estructura»).",
  );
});
