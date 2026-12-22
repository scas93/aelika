#!/usr/bin/env node
// Lanzador de la suite de caracterización (`npm run test:char`).
//
// Corre las suites en TANDAS, cada una en su propio proceso de Jest, en serie (una sola base compartida). Jest acumula
// memoria suite tras suite en un mismo proceso (en las auditorías llegó a ~4.5 GB y la máquina entró en swap: pruebas
// 5 veces más lentas y tiempos de espera falsos); con tandas de ~25 suites cada proceso arranca limpio.
//
//   npm run test:char                      → todas las suites, en tandas, con un total único
//   npm run test:char -- b2b-folio gimnasio → solo las suites cuyo nombre coincida (un solo proceso, sin tandas)
//   TANDA_SUITES=40 npm run test:char       → tamaño de tanda distinto (default 25)
//
// Salida distinta de cero si falla cualquier tanda, si una tanda no corre todas sus suites o si no se corrió alguna.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const raiz = path.resolve(__dirname, '../..');
const config = path.join(__dirname, 'jest.config.js');
const jestBin = require.resolve('jest/bin/jest', { paths: [raiz] });
const TAMANO = Math.max(1, Number(process.env.TANDA_SUITES) || 25);
const extra = process.argv.slice(2);

function correrJest(args, salidaJson) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [jestBin, '--config', config, '--json', `--outputFile=${salidaJson}`, ...args], {
    cwd: raiz,
    stdio: 'inherit',
    env: { ...process.env, NODE_OPTIONS: process.env.NODE_OPTIONS || '--max-old-space-size=6144' },
  });
  let json = null;
  try {
    json = JSON.parse(fs.readFileSync(salidaJson, 'utf8'));
  } catch {
    /* sin reporte: la tanda murió antes de terminar */
  }
  return { codigo: r.status ?? 1, segundos: (Date.now() - t0) / 1000, json };
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'char-'));

// Con argumentos: un solo proceso, filtrando por nombre (uso de desarrollo).
if (extra.length > 0) {
  const r = correrJest(extra, path.join(tmp, 'una.json'));
  process.exit(r.codigo);
}

const archivos = fs
  .readdirSync(__dirname)
  .filter((f) => f.endsWith('.char-spec.ts'))
  .sort()
  .map((f) => path.join(__dirname, f));

const nTandas = Math.ceil(archivos.length / TAMANO);
const tandas = Array.from({ length: nTandas }, (_, i) => archivos.filter((_a, j) => j % nTandas === i));

const resumen = [];
const inicio = Date.now();
for (let i = 0; i < tandas.length; i++) {
  console.log(`\n=== Tanda ${i + 1}/${tandas.length}: ${tandas[i].length} suites ===`);
  const r = correrJest(['--runTestsByPath', ...tandas[i]], path.join(tmp, `tanda-${i + 1}.json`));
  resumen.push({ n: i + 1, esperadas: tandas[i].length, ...r });
}

let fallo = false;
let suites = 0;
let pruebas = 0;
let pasan = 0;
let fallan = 0;
let suitesRojas = 0;
console.log('\n=== Resumen de la suite de caracterización ===');
for (const t of resumen) {
  const j = t.json;
  const corridas = j ? j.numTotalTestSuites : 0;
  const mal = t.codigo !== 0 || !j || corridas !== t.esperadas;
  if (mal) fallo = true;
  suites += corridas;
  if (j) {
    pruebas += j.numTotalTests;
    pasan += j.numPassedTests;
    fallan += j.numFailedTests;
    suitesRojas += j.numFailedTestSuites;
  }
  console.log(
    `Tanda ${t.n}: ${corridas}/${t.esperadas} suites, ${j ? j.numPassedTests : '?'}/${j ? j.numTotalTests : '?'} pruebas, ` +
      `${t.segundos.toFixed(0)} s${mal ? '  <-- FALLÓ' : ''}`,
  );
  if (j) {
    for (const r of j.testResults.filter((x) => x.status !== 'passed')) {
      console.log(`   roja: ${path.basename(r.name)} (${r.assertionResults.filter((a) => a.status === 'failed').length} prueba(s))`);
    }
  }
}
if (suites !== archivos.length) fallo = true;
console.log(
  `TOTAL: ${suites}/${archivos.length} suites (${suitesRojas} en rojo), ${pasan}/${pruebas} pruebas pasan, ${fallan} fallan, ` +
    `${((Date.now() - inicio) / 1000).toFixed(0)} s`,
);
console.log(fallo ? 'RESULTADO: FALLÓ' : 'RESULTADO: OK');
process.exit(fallo ? 1 : 0);
