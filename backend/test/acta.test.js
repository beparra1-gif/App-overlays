import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarActa, ubicacionValida } from '../socket/estadoPartido.js';

const png = 'data:image/png;base64,iVBORw0KGgo=';

test('el acta exige nombre y firma del árbitro', () => {
  assert.throws(() => validarActa({ firmas: {} }), /árbitro/);
  assert.throws(() => validarActa({ firmas: { arbitro: { nombre: 'Ana' } } }), /árbitro/);
  const ok = validarActa({ firmas: { arbitro: { nombre: ' Ana ', firma: png }, capitanLocal: { nombre: 'Leo' }, intruso: { nombre: 'x' } }, observaciones: 'Sin incidentes' });
  assert.deepEqual(Object.keys(ok.firmas), ['arbitro', 'capitanLocal']);
  assert.equal(ok.firmas.arbitro.nombre, 'Ana');
  assert.equal(ok.firmas.capitanLocal.firma, null);
});

test('firmas que no son PNG o son enormes se descartan', () => {
  const r = validarActa({ firmas: { arbitro: { nombre: 'Ana', firma: png }, planillero: { nombre: 'P', firma: 'javascript:alert(1)' } } });
  assert.equal(r.firmas.planillero.firma, null);
  assert.throws(() => validarActa({ firmas: { arbitro: { nombre: 'Ana', firma: png + 'A'.repeat(200000) } } }), /árbitro/);
});

test('ubicación del tiro: solo valores entre 0 y 1', () => {
  assert.deepEqual(ubicacionValida({ x: 0.12345, y: '0.5' }), { x: 0.123, y: 0.5 });
  assert.equal(ubicacionValida({ x: 1.2, y: 0.5 }), null);
  assert.equal(ubicacionValida(null), null);
  assert.equal(ubicacionValida({ x: 'a', y: 0 }), null);
});
