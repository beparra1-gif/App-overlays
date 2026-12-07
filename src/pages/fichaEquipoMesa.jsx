import { useEffect, useState } from 'react';
import { api } from '../api/client';
import SelectorLogo from '../components/SelectorLogo';
import { sugerirLogoUrl } from '../components/EquipoFicha';

// Mesa → nómina de un lado: nombre, color y logo del equipo se eligen acá (y solo acá).
// Una nómina rápida (borrador) no se guarda nunca sola: "Guardar en base de equipos" es
// lo único que la pasa a "Equipos". Lo mismo para los "solo este partido" de un equipo guardado.
export default function FichaEquipoMesa({ equipo, partidoId, roster, onGuardado }) {
  const [nombre, setNombre] = useState(equipo.nombre);
  const [color, setColor] = useState(equipo.color || '#0a84ff');
  const [logoUrl, setLogoUrl] = useState(equipo.logo_url || '');
  const [categoria, setCategoria] = useState(equipo.categoria || '');
  const [rama, setRama] = useState(equipo.rama || '');
  const [logos, setLogos] = useState([]);
  // Si el usuario elige un logo a mano, ya no se reemplaza por el sugerido según el nombre.
  const [logoTocado, setLogoTocado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState('');
  const [error, setError] = useState('');

  useEffect(() => { api.listarLogos().then((d) => setLogos(d.logos)).catch(() => {}); }, []);
  // Otro equipo elegido para este lado: el formulario se rearma con sus datos.
  useEffect(() => {
    setNombre(equipo.nombre);
    setColor(equipo.color || '#0a84ff');
    setLogoUrl(equipo.logo_url || '');
    setCategoria(equipo.categoria || '');
    setRama(equipo.rama || '');
    setLogoTocado(false);
    setMensaje('');
    setError('');
  }, [equipo.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Equipo sin logo y hay uno subido con su nombre: se asocia solo (queda en el equipo y en pantalla).
  useEffect(() => {
    if (equipo.logo_url || !logos.length || ['Local', 'Visita'].includes(equipo.nombre)) return;
    const url = sugerirLogoUrl(equipo.nombre, logos);
    if (!url) return;
    setLogoUrl(url);
    api.actualizarEquipo(equipo.id, { logo_url: url }).then(() => setMensaje('Logo asociado automáticamente ✓')).catch(() => {});
  }, [equipo.id, logos.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const cambiarNombre = (v) => {
    setNombre(v);
    const url = logoTocado ? '' : sugerirLogoUrl(v, logos);
    if (url) setLogoUrl(url);
  };

  const cambios = nombre.trim() !== equipo.nombre || color !== (equipo.color || '#0a84ff') || (logoUrl || '') !== (equipo.logo_url || '');
  const temporales = roster.filter((j) => j.temporal).length;
  const puedeGuardar = equipo.borrador || temporales > 0;

  const correr = async (fn, ok) => {
    setError('');
    setMensaje('');
    setOcupado(true);
    try {
      await fn();
      setMensaje(ok);
    } catch (err) {
      setError(err.message);
    } finally {
      setOcupado(false);
    }
  };

  const aplicar = (e) => {
    e.preventDefault();
    if (!nombre.trim()) return setError('El nombre no puede quedar vacío');
    if (!equipo.borrador && !window.confirm(`"${equipo.nombre}" es un equipo guardado: el nombre, color y logo también cambian en "Equipos". ¿Seguir?`)) return;
    correr(() => api.actualizarEquipo(equipo.id, { nombre: nombre.trim(), color, logo_url: logoUrl || '' }), 'Cambios aplicados ✓');
  };

  const guardarEnBase = () => {
    if (roster.length === 0) return setError('La nómina está vacía: cargá al menos un jugador antes de guardarla');
    if (!nombre.trim() || ['Local', 'Visita'].includes(nombre.trim())) return setError('Ponele un nombre de verdad al equipo antes de guardarlo');
    correr(async () => {
      if (cambios) await api.actualizarEquipo(equipo.id, { nombre: nombre.trim(), color, logo_url: logoUrl || '' });
      await api.guardarNomina(equipo.id, { partido_id: partidoId, nombre: nombre.trim(), categoria, rama: rama || null });
      onGuardado?.();
    }, `Guardada en Equipos ✓ (${roster.length} jugador${roster.length === 1 ? '' : 'es'})`);
  };

  return (
    <div className="tarjeta mv-ficha-equipo">
      <form className="fila-form" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }} onSubmit={aplicar}>
        <label style={{ flex: '1 1 180px' }}>
          Nombre
          <input value={nombre} maxLength={60} onChange={(e) => cambiarNombre(e.target.value)} />
        </label>
        <label style={{ width: 70 }}>
          Color
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ width: '100%', height: 36, padding: 2 }} />
        </label>
        <div style={{ flex: '1 1 220px' }}>
          <span style={{ fontSize: 13 }}>Logo</span>
          <SelectorLogo categoria="normal" logos={logos} value={logoUrl} onChange={(v) => { setLogoUrl(v); setLogoTocado(true); }} onLogoSubido={(l) => setLogos((prev) => [l, ...prev])} />
        </div>
        <button type="submit" className="btn-secundario" disabled={ocupado || !cambios}>Aplicar</button>
      </form>
      {puedeGuardar && (
        <div className="fila-form mv-guardar-nomina" style={{ flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 8 }}>
          <span className="texto-tenue" style={{ fontSize: 12, width: '100%' }}>
            {equipo.borrador
              ? 'Nómina rápida: se usa solo en este partido y NO queda en "Equipos" salvo que la guardes.'
              : `${temporales} jugador${temporales === 1 ? '' : 'es'} "solo este partido": guardalos para sumarlos al plantel de "${equipo.nombre}".`}
          </span>
          {equipo.borrador && (
            <>
              <input placeholder="Categoría (ej. Sub-15)" value={categoria} maxLength={40} onChange={(e) => setCategoria(e.target.value)} style={{ maxWidth: 170 }} />
              <select value={rama} onChange={(e) => setRama(e.target.value)} style={{ maxWidth: 150 }}>
                <option value="">Rama (opcional)</option>
                <option value="femenino">Femenino</option>
                <option value="masculino">Masculino</option>
              </select>
            </>
          )}
          <button type="button" className="btn-primario" disabled={ocupado || roster.length === 0} onClick={guardarEnBase}>
            💾 Guardar en base de equipos
          </button>
        </div>
      )}
      {error && <p className="mensaje-error" style={{ margin: '6px 0 0' }}>{error}</p>}
      {mensaje && <p className="mensaje-exito" style={{ margin: '6px 0 0' }}>{mensaje}</p>}
    </div>
  );
}
