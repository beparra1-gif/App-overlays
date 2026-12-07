// Autoprueba de la Cancha 2D: node src/pages/cancha2d.check.mjs
import assert from 'node:assert/strict';
import { esZonaTriple, svgMapaTiros } from './cancha2d.js';

assert.equal(esZonaTriple(0.5, 0.2), false); // bajo el aro
assert.equal(esZonaTriple(0.5, 0.65), true); // al frente, pasando los 6,75 m
assert.equal(esZonaTriple(0.03, 0.1), true); // esquina izquierda
assert.equal(esZonaTriple(0.1, 0.1), false); // dentro de la esquina
assert.ok(svgMapaTiros([{ x: 0.5, y: 0.5, convertido: true, equipo: 'local' }]).includes('<circle cx="750" cy="700"'));
assert.ok(!svgMapaTiros([], { colorLocal: '"><script>' }).includes('<script>')); // color inválido no entra al SVG
console.log('cancha2d.check: ok');
