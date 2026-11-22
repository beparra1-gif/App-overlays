// Nómina en la Mesa: elegir/quitar y reiniciar NUNCA borran el plantel de un
// equipo guardado. Usa la base de DATABASE_URL (crea y borra su propio usuario);
// si no hay base disponible, se salta.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pool from '../db.js';
import { elegirEquipoDeLado, reiniciarPartido } from '../socket/estadoPartido.js';

const hayBase = await pool.query('SELECT 1').then(() => true, () => false);

test('nómina: elegir, quitar y reiniciar no tocan los equipos guardados', { skip: !hayBase && 'sin base de datos' }, async (t) => {
  const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
  const [usuario] = await q('INSERT INTO usuarios (email, password_hash) VALUES ($1, $2) RETURNING id', [`test-${crypto.randomUUID()}@example.test`, 'x']);
  t.after(async () => {
    await q('DELETE FROM partidos WHERE user_id = $1', [usuario.id]);
    await q('DELETE FROM jugadores WHERE equipo_id IN (SELECT id FROM equipos WHERE user_id = $1)', [usuario.id]);
    await q('DELETE FROM equipos WHERE user_id = $1', [usuario.id]);
    await q('DELETE FROM usuarios WHERE id = $1', [usuario.id]);
    await pool.end();
  });
  const equipo = async (nombre, jugadores, borrador = false) => {
    const [e] = await q('INSERT INTO equipos (user_id, nombre, color, borrador) VALUES ($1, $2, $3, $4) RETURNING id', [usuario.id, nombre, '#000000', borrador]);
    for (let i = 1; i <= jugadores; i += 1) await q('INSERT INTO jugadores (equipo_id, dorsal, nombre) VALUES ($1, $2, $3)', [e.id, String(i), `J${i}`]);
    return e.id;
  };
  const plantel = async (id) => (await q('SELECT COUNT(*)::int AS n FROM jugadores WHERE equipo_id = $1 AND temporal = false', [id]))[0].n;
  const partidoNuevo = async (local, visita) => (await q(
    `INSERT INTO partidos (user_id, public_token, equipo_local_id, equipo_visita_id, quinteto_local_ids, quinteto_visita_ids, minutos_periodo, minutos_prorroga, reloj_segundos, estado)
     VALUES ($1, $2, $3, $4, '{}', '{}', 10, 5, 600, 'en_curso') RETURNING *`,
    [usuario.id, crypto.randomUUID(), local, visita]
  ))[0];

  const cultura = await equipo('Cultura', 7);
  const halcones = await equipo('Halcones', 6);
  let partido = await partidoNuevo(await equipo('Local', 0, true), await equipo('Visita', 0, true));

  partido = await elegirEquipoDeLado(partido, { equipo: 'local', equipoId: cultura });
  assert.equal(partido.equipo_local_id, cultura);
  await assert.rejects(elegirEquipoDeLado(partido, { equipo: 'visita', equipoId: cultura }), /otro lado/);
  partido = await elegirEquipoDeLado(partido, { equipo: 'visita', equipoId: halcones });

  partido = await elegirEquipoDeLado(partido, { equipo: 'local', equipoId: null });
  assert.notEqual(partido.equipo_local_id, cultura);
  assert.equal(await plantel(partido.equipo_local_id), 0);

  partido = await elegirEquipoDeLado(partido, { equipo: 'local', equipoId: cultura });
  partido = await reiniciarPartido(partido);
  assert.notEqual(partido.equipo_local_id, cultura);
  assert.notEqual(partido.equipo_visita_id, halcones);
  assert.equal(await plantel(cultura), 7);
  assert.equal(await plantel(halcones), 6);

  // El equipo vacío de un partido no se comparte con otro partido.
  const otro = await partidoNuevo(cultura, halcones);
  const otroVacio = await elegirEquipoDeLado(otro, { equipo: 'local', equipoId: null });
  assert.notEqual(otroVacio.equipo_local_id, partido.equipo_local_id);
});
