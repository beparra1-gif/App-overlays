
// Bocina de la Mesa: un "buzzer" corto generado en el navegador (no hace
// falta ningún archivo de audio). Si el navegador lo bloquea, no pasa nada.
let audio;
export function sonarBocina(duracion = 0.9, frecuencia = 330) {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const t = audio.currentTime;
    const osc = audio.createOscillator();
    const vol = audio.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = frecuencia;
    vol.gain.setValueAtTime(0.0001, t);
    vol.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
    vol.gain.setValueAtTime(0.3, t + duracion - 0.06);
    vol.gain.exponentialRampToValueAtTime(0.0001, t + duracion);
    osc.connect(vol).connect(audio.destination);
    osc.start(t);
    osc.stop(t + duracion);
  } catch { /* sin audio: la Mesa sigue igual */ }
}

