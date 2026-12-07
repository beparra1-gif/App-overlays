import { useEffect, useRef, useState } from 'react';

// Teclado / deck de la Mesa: cada tecla física (e.code, así el "1" del numérico
// no se confunde con el "1" de arriba de las letras) dispara una acción.
// La configuración es de cada tablet (localStorage).
export const ACCIONES_TECLADO = [
  ['local', 'Equipo activo: Local'],
  ['visita', 'Equipo activo: Visita'],
  ['jugador', 'Elegir jugador por número'],
  ['p1', '+1 punto'],
  ['p2', '+2 puntos'],
  ['p3', '+3 puntos'],
  ['f2', '2P fallado'],
  ['f3', '3P fallado'],
  ['falta', 'Falta personal'],
  ['tecnica', 'Falta técnica'],
  ['antideportiva', 'Falta antideportiva'],
  ['descalificante', 'Falta descalificante'],
  ['banca', 'Falta DT / Banca'],
  ['rebOf', 'Rebote ofensivo'],
  ['rebDef', 'Rebote defensivo'],
  ['asistencia', 'Asistencia'],
  ['robo', 'Robo'],
  ['tapon', 'Tapón'],
  ['perdida', 'Pérdida'],
  ['reloj', 'Iniciar / pausar reloj'],
  ['masSeg', 'Reloj +1 s'],
  ['menosSeg', 'Reloj −1 s'],
  ['pos24', 'Posesión 24'],
  ['pos14', 'Posesión 14'],
  ['timeout', 'Tiempo muerto (equipo activo)'],
  ['deshacer', 'Deshacer'],
];

export const TECLAS_POR_DEFECTO = {
  NumpadDivide: 'local', NumpadMultiply: 'visita', NumpadSubtract: 'deshacer', NumpadAdd: 'jugador',
  Numpad7: 'robo', Numpad8: 'tapon', Numpad9: 'perdida',
  Numpad4: 'falta', Numpad5: 'asistencia', Numpad6: 'rebOf',
  Numpad1: 'p1', Numpad2: 'p2', Numpad3: 'p3', NumpadEnter: 'rebDef',
  Numpad0: 'reloj', NumpadDecimal: 'timeout',
  Space: 'reloj', Digit1: 'p1', Digit2: 'p2', Digit3: 'p3', KeyF: 'falta', KeyT: 'timeout', KeyL: 'local', KeyV: 'visita',
};

const NOMBRES_NUM = { Divide: '/', Multiply: '*', Subtract: '−', Add: '+', Decimal: '.', Enter: 'Enter' };
export function nombreTecla(code) {
  if (code.startsWith('Numpad')) { const r = code.slice(6); return `Num ${NOMBRES_NUM[r] ?? r}`; }
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Key')) return code.slice(3);
  return { Space: 'Espacio', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' }[code] || code;
}

export function leerTeclado() {
  try { return JSON.parse(localStorage.getItem('mesa_teclado')) || TECLAS_POR_DEFECTO; } catch { return TECLAS_POR_DEFECTO; }
}

const digitoDe = (code) => (/^(Numpad|Digit)\d$/.test(code) ? code.slice(-1) : null);

// Escucha el teclado solo cuando `activo()` da true y nunca mientras se escribe
// en un campo. "Elegir jugador": se tipean los dígitos del dorsal y Enter
// (o 1,5 s de pausa) confirma; Esc o la misma tecla otra vez cancela.
export function useTecladoMesa({ activo, mapa, ejecutar, onDorsal }) {
  const ref = useRef();
  ref.current = { activo, mapa, ejecutar, onDorsal };
  useEffect(() => {
    let dorsal = null;
    let reloj;
    const terminar = (confirmar) => {
      clearTimeout(reloj);
      const n = dorsal;
      dorsal = null;
      ref.current.onDorsal(null);
      if (confirmar && n) ref.current.ejecutar('elegirDorsal', n);
    };
    const alPresionar = (e) => {
      const { activo: estaActivo, mapa: m, ejecutar: ej, onDorsal: od } = ref.current;
      if (!estaActivo()) return;
      if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); ej('deshacer'); return; }
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const accion = m[e.code];
      if (dorsal !== null) {
        e.preventDefault();
        const d = digitoDe(e.code);
        if (d && dorsal.length < 3) {
          dorsal += d;
          od(dorsal);
          clearTimeout(reloj);
          reloj = setTimeout(() => terminar(true), 1500);
        } else if (e.code === 'Enter' || e.code === 'NumpadEnter') terminar(true);
        else if (e.code === 'Escape' || e.code === 'Backspace' || accion === 'jugador') terminar(false);
        return;
      }
      if (!accion) return;
      e.preventDefault();
      if (accion === 'jugador') { dorsal = ''; od(''); reloj = setTimeout(() => terminar(false), 4000); return; }
      ej(accion);
    };
    document.addEventListener('keydown', alPresionar);
    return () => { clearTimeout(reloj); document.removeEventListener('keydown', alPresionar); };
  }, []);
}

// Configuración: tocar "Asignar" y presionar la tecla del deck.
export function ConfigTeclado({ mapa, onCambiar }) {
  const [escuchando, setEscuchando] = useState(null);
  useEffect(() => {
    if (!escuchando) return undefined;
    const capturar = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') { setEscuchando(null); return; }
      if (['ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight', 'NumLock'].includes(e.code)) return;
      onCambiar({ ...mapa, [e.code]: escuchando });
      setEscuchando(null);
    };
    window.addEventListener('keydown', capturar, true);
    return () => window.removeEventListener('keydown', capturar, true);
  }, [escuchando, mapa, onCambiar]);

  const quitar = (code) => { const n = { ...mapa }; delete n[code]; onCambiar(n); };
  return (
    <div className="mv-teclado">
      <p className="mv-teclado-ayuda">
        Conectá el teclado numérico (USB o Bluetooth), tocá <b>Asignar</b> y presioná la tecla. Las jugadas van al equipo activo y al jugador marcado (o al equipo si no hay jugador). Ctrl+Z siempre deshace.
      </p>
      <div className="mv-teclado-lista">
        {ACCIONES_TECLADO.map(([id, etiqueta]) => {
          const teclas = Object.keys(mapa).filter((c) => mapa[c] === id);
          return (
            <div key={id} className={`mv-teclado-fila ${escuchando === id ? 'escuchando' : ''}`}>
              <span className="mv-teclado-accion">{etiqueta}</span>
              <span className="mv-teclado-teclas">
                {teclas.map((c) => (
                  <button key={c} type="button" className="mv-teclado-tecla" onClick={() => quitar(c)} title="Quitar esta tecla"><kbd>{nombreTecla(c)}</kbd> ✕</button>
                ))}
              </span>
              <button type="button" className="mv-pill" onClick={() => setEscuchando(escuchando === id ? null : id)}>
                {escuchando === id ? 'Presioná una tecla… (Esc cancela)' : 'Asignar'}
              </button>
            </div>
          );
        })}
      </div>
      <div className="mv-config-botones" style={{ marginTop: 8 }}>
        <button type="button" className="mv-pill" onClick={() => onCambiar(TECLAS_POR_DEFECTO)}>↺ Restaurar teclas por defecto</button>
        <button type="button" className="mv-pill" onClick={() => onCambiar({})}>Quitar todas</button>
      </div>
    </div>
  );
}
