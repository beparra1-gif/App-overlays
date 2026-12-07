// Autoprueba de las métricas: node src/marcadores/valoracion.check.mjs
import assert from 'node:assert/strict';
import { valoracion, tiroReal, valoracionPorMinuto, quintetoIdeal } from './valoracion.js';

// 20 pts (6/10 dobles, 2/4 triples, 2/4 libres), 5 reb, 3 ast, 1 rob, 1 tap, 2 pérdidas.
const j = { pts: 20, fg2m: 6, fg2a: 10, fg3m: 2, fg3a: 4, ftm: 2, fta: 4, reb: 5, ast: 3, stl: 1, blk: 1, to: 2, segundosJugados: 1200 };
assert.equal(valoracion(j), 20 + 5 + 3 + 1 + 1 - 6 - 2 - 2); // 20
assert.equal(Math.round(tiroReal(j) * 10) / 10, Math.round((20 / (2 * (14 + 0.44 * 4))) * 1000) / 10);
assert.equal(valoracionPorMinuto(j), 1);
// Partidos viejos sin intentos (fg2a undefined): los convertidos cuentan como intentos.
assert.equal(valoracion({ pts: 4, fg2m: 2 }), 4);
assert.equal(tiroReal({ pts: 0 }), null);
assert.equal(valoracionPorMinuto({ pts: 2, segundosJugados: 30 }), null);

const partido = {
  equipoLocal: { nombre: 'A', roster: [{ id: 1, pts: 10, fg2m: 5 }, { id: 2, pts: 0 }] },
  equipoVisita: { nombre: 'B', roster: [{ id: 3, pts: 12, fg2m: 6, fg2a: 12 }, { id: 4, pts: 2, fg2m: 1, reb: 9 }] },
};
assert.deepEqual(quintetoIdeal(partido).map((x) => x.id), [4, 1, 3]); // VAL 11, 10, 6; el de 0 no entra
console.log('valoracion.check: ok');
