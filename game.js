'use strict';

/* ============================================================
   ✨ DEVORADOR CÓSMICO ✨  —  game.js
   Un juego estilo Pac-Man con estética espacial, hecho con
   JavaScript puro y HTML5 Canvas (sin librerías).

   ¿Cómo funciona un videojuego en el navegador? Tres piezas:
   1. Un MAPA (una rejilla de casillas) que define paredes y camino.
   2. Un BUCLE (requestAnimationFrame) que ~60 veces por segundo:
      actualiza posiciones y lo dibuja todo en el <canvas>.
   3. La IA de los enemigos, que decide hacia dónde moverse.
   ============================================================ */

// ------------------------------------------------------------
// 1. CONFIGURACIÓN Y MAPA
// ------------------------------------------------------------
const TILE = 24;            // tamaño de cada casilla en píxeles
const COLS = 19;            // columnas del mapa
const ROWS = 21;            // filas del mapa
const TUNEL = 10;           // fila con pasaje teleportador por los bordes

// Leyenda:  # pared · . polvo de estrellas · o supernova (poder)
//           (los espacios no se usan; todo lo que no es # es transitable)
const MAPA = [
  '###################',
  '#........#........#',
  '#o##.###.#.###.##o#',
  '#.................#',
  '#.##.#.#####.#.##.#',
  '#....#...#...#....#',
  '####.###.#.###.####',
  '####.#.......#.####',
  '####.#.#####.#.####',
  '####.#.#####.#.####',
  '...................',
  '####.#.#####.#.####',
  '####.#.#####.#.####',
  '####.#.......#.####',
  '####.###.#.###.####',
  '#....#...#...#....#',
  '#.##.#.#####.#.##.#',
  '#.................#',
  '#o##.###.#.###.##o#',
  '#........#........#',
  '###################',
];

// Direcciones como vectores. NINGUNO sirve para "quieto".
const DER = { dx: 1, dy: 0, nombre: 'derecha' };
const IZQ = { dx: -1, dy: 0, nombre: 'izquierda' };
const ARR = { dx: 0, dy: -1, nombre: 'arriba' };
const ABA = { dx: 0, dy: 1, nombre: 'abajo' };
const NINGUNO = { dx: 0, dy: 0, nombre: 'ninguna' };
const TODOS = [ARR, ABA, IZQ, DER];

const lienzo = document.getElementById('pantalla');
const ctx = lienzo.getContext('2d');

// ¿Hay pared en esa casilla? (con "wrap": salir por un borde te trae por el otro)
function esPared(c, f) {
  if (f < 0 || f >= ROWS) return true;
  c = ((c % COLS) + COLS) % COLS;
  return MAPA[f][c] === '#';
}
function puedeIr(e, d) {
  return !esPared(e.col + d.dx, e.fila + d.dy);
}

// ------------------------------------------------------------
// 2. SONIDO (WebAudio: ondas simples, sin ficheros de audio)
// ------------------------------------------------------------
let contextoAudio = null;
function nota(freq, dur, tipo = 'square', vol = 0.06, gliss = 0) {
  try {
    if (!contextoAudio) contextoAudio = new AudioContext();
    const a = contextoAudio;
    if (a.state === 'suspended') a.resume();
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = tipo;
    o.frequency.setValueAtTime(freq, a.currentTime);
    if (gliss) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + gliss), a.currentTime + dur);
    g.gain.setValueAtTime(vol, a.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
    o.connect(g).connect(a.destination);
    o.start();
    o.stop(a.currentTime + dur);
  } catch (e) { /* si el navegador bloquea el audio, seguimos en silencio */ }
}
let wakaAlterno = false;
const sonido = {
  comer: () => { nota(wakaAlterno ? 300 : 240, 0.06, 'square', 0.04); wakaAlterno = !wakaAlterno; },
  supernova: () => nota(120, 0.35, 'sawtooth', 0.06, 480),
  comerAlien: () => { nota(700, 0.1, 'square', 0.07); nota(1100, 0.15, 'square', 0.06); },
  morir: () => nota(420, 0.9, 'sine', 0.09, -380),
  victoria: () => { [440, 550, 660, 880].forEach((f, i) => setTimeout(() => nota(f, 0.18, 'triangle', 0.07), i * 140)); },
};

// ------------------------------------------------------------
// 3. ESTADO GLOBAL DEL JUEGO
// ------------------------------------------------------------
let puntos, record, vidas, nivel, estado, pausa;
let polvoComido, totalPolvo, tiempoAsustados, combo;
let jugador, aliens, particulas, reloj;
const polvos = []; // rejilla: null = vacío, '.' = polvo, 'o' = supernova

// Los 4 alienígenas, cada uno con su PERSONALIDAD (el giro original):
//  · RAYO     perseguidor: va siempre a por ti por la ruta más corta
//  · SOMBRA   emboscada: apunta 4 casillas POR DELANTE de hacia dónde vas
//  · ÓRBITA   patrullador: recorre una ruta fija… hasta que te acercas
//  · NÉBULA   espectral: lento, pero si estás muy lejos se TELETRANSPLANTA
const CONFIG_ALIENS = [
  { nombre: 'RAYO',   color: '#ff4d6d', tipo: 'perseguidor', inicio: [6, 7],  retraso: 0 },
  { nombre: 'SOMBRA', color: '#c77dff', tipo: 'emboscada',   inicio: [9, 7],  retraso: 2 },
  { nombre: 'ÓRBITA', color: '#4dd2ff', tipo: 'patrullador', inicio: [12, 7], retraso: 4,
    ruta: [[4, 3], [4, 17], [14, 17], [14, 3]] },
  { nombre: 'NÉBULA', color: '#ffb347', tipo: 'espectral',   inicio: [9, 3],  retraso: 1 },
];

// Estrellitas del fondo del canvas (se generan una sola vez)
const estrellas = Array.from({ length: 70 }, () => ({
  x: Math.random() * lienzo.width,
  y: Math.random() * lienzo.height,
  r: Math.random() * 1.3 + 0.3,
  fase: Math.random() * Math.PI * 2,
}));

// ------------------------------------------------------------
// 4. INICIALIZACIÓN  (init crea el nivel; mantener la partida
//    tras morir solo reposiciona, sin re-generar el mapa)
// ------------------------------------------------------------
function init(nuevoNivel) {
  nivel = nuevoNivel ?? 1;
  puntos = puntos ?? 0;
  record = Number(localStorage.getItem('devorador-cosmico-record') || 0);
  vidas = 3;
  combo = 1;
  tiempoAsustados = 0;
  particulas = [];
  reloj = 0;
  estado = 'listo'; // listo → jugando → muriendo → fin | victoria
  pausa = false;

  polvos.length = 0;
  totalPolvo = 0;
  polvoComido = 0;
  for (let f = 0; f < ROWS; f++) {
    polvos[f] = [];
    for (let c = 0; c < COLS; c++) {
      const casilla = MAPA[f][c];
      polvos[f][c] = (casilla === '.' || casilla === 'o') ? casilla : null;
      if (polvos[f][c]) totalPolvo++;
    }
  }

  jugador = { col: 9, fila: 17, dir: NINGUNO, prox: NINGUNO, offset: 0, vel: 8.5, vivo: true };
  aliens = CONFIG_ALIENS.map(cfg => ({
    ...cfg,
    col: cfg.inicio[0], fila: cfg.inicio[1],
    dir: IZQ, offset: 0,
    estado: 'casa', timerCasa: cfg.retraso,   // 'casa' | 'normal' | 'asustado'
    vel: 7.5 + nivel * 0.4,
    cooldownTele: 0,
    puntoRuta: 0, mapaRuta: null,
  }));
  calcularRuta(aliens[2]);
}

function reposicionar() {
  jugador.col = 9; jugador.fila = 17; jugador.dir = NINGUNO; jugador.prox = NINGUNO; jugador.offset = 0;
  aliens.forEach((g, i) => {
    g.col = CONFIG_ALIENS[i].inicio[0]; g.fila = CONFIG_ALIENS[i].inicio[1];
    g.dir = IZQ; g.offset = 0; g.estado = 'normal'; g.timerCasa = i * 1.2;
    if (g.tipo === 'patrullador') { g.puntoRuta = 0; calcularRuta(g); }
  });
  tiempoAsustados = 0;
  combo = 1;
}

// ------------------------------------------------------------
// 5. MOVIMIENTO POR NODOS
//    Cada entidad está en una casilla (nodo) y "avanza" hacia la
//    siguiente con un offset de 0 a 1. Al llegar (offset=1) se
//    toma la siguiente decisión. Así nunca atraviesa paredes.
// ------------------------------------------------------------
function pxDe(e) {
  return {
    x: (e.col + 0.5 + e.dir.dx * e.offset) * TILE,
    y: (e.fila + 0.5 + e.dir.dy * e.offset) * TILE,
  };
}

function moverPorNodos(e, dt, alLlegar) {
  if (e.offset === 0) {
    if (e.dir !== NINGUNO && !puedeIr(e, e.dir)) e.dir = NINGUNO;
  }
  if (e.dir === NINGUNO) return false;
  e.offset += e.vel * dt;
  if (e.offset >= 1) {
    // IMPORTANTE: dejamos offset en 0 EXACTO al llegar al nodo.
    // Si guardáramos el decimal sobrante, la entidad "se saltaría"
    // la toma de decisiones y atravesaría las paredes.
    e.offset = 0;
    e.col = ((e.col + e.dir.dx) % COLS + COLS) % COLS;
    e.fila += e.dir.dy;
    alLlegar?.(e);
    return true; // llegó a un nodo nuevo este frame
  }
  return false;
}

// ------------------------------------------------------------
// 6. LÓGICA DEL JUGADOR
// ------------------------------------------------------------
function actualizarJugador(dt) {
  const p = jugador;
  // En cada nodo: si la dirección pedida (flechas) es posible, giramos.
  if (p.offset === 0 && p.prox !== NINGUNO && puedeIr(p, p.prox)) p.dir = p.prox;

  moverPorNodos(p, dt, () => {
    const comida = polvos[p.fila][p.col];
    if (comida === '.') {
      polvos[p.fila][p.col] = null;
      polvoComido++;
      puntos += 10;
      sonido.comer();
      if (polvoComido === totalPolvo) ganarNivel();
    } else if (comida === 'o') {
      polvos[p.fila][p.col] = null;
      polvoComido++;
      puntos += 50;
      tiempoAsustados = Math.max(3, 8 - nivel * 0.5); // los sustos duran menos cada nivel
      combo = 1;
      aliens.forEach(g => {
        if (g.estado === 'normal') { g.estado = 'asustado'; g.pendienteInvertir = true; }
      });
      chispas(pxDe(p), '#ffe066', 14);
      sonido.supernova();
      if (polvoComido === totalPolvo) ganarNivel();
    }
  });
}

// ------------------------------------------------------------
// 7. IA DE LOS ALIENÍGENAS (aquí están los giros originales)
// ------------------------------------------------------------
function distanciaCasillas(a, b) {
  return Math.hypot(a.col - b.col, a.fila - b.fila);
}

// BFS (búsqueda en anchura): devuelve un mapa de distancias desde
// una casilla hasta TODO el laberinto. Con él, los que "patrullan"
// saben siempre cuál es el camino más real (no solo línea recta).
function mapaDistancias(desdeC, desdeF) {
  const dist = Array.from({ length: ROWS }, () => new Array(COLS).fill(-1));
  const cola = [[desdeC, desdeF]];
  dist[desdeF][desdeC] = 0;
  for (let i = 0; i < cola.length; i++) {
    const [c, f] = cola[i];
    for (const d of TODOS) {
      const nc = ((c + d.dx) % COLS + COLS) % COLS, nf = f + d.dy;
      if (nf >= 0 && nf < ROWS && !esPared(nc, nf) && dist[nf][nc] === -1) {
        dist[nf][nc] = dist[f][c] + 1;
        cola.push([nc, nf]);
      }
    }
  }
  return dist;
}

function calcularRuta(g) {
  const [c, f] = g.ruta[g.puntoRuta];
  g.mapaRuta = mapaDistancias(c, f);
}

function elegirDireccion(g) {
  const opuesto = { dx: -g.dir.dx, dy: -g.dir.dy };
  let opciones = TODOS.filter(d => puedeIr(g, d));
  if (opciones.length === 0) return NINGUNO;

  // Al empezar el modo asustado, los aliens dan media vuelta (como en el clásico)
  if (g.pendienteInvertir) {
    g.pendienteInvertir = false;
    const vuelta = opciones.find(d => d.dx === opuesto.dx && d.dy === opuesto.dy);
    if (vuelta) return vuelta;
  }
  if (g.estado === 'asustado') {
    return opciones[Math.floor(Math.random() * opciones.length)]; // huyen aleatoriamente
  }

  // Los fantasmas clásicos no pueden dar media vuelta en un cruce
  const sinVolver = opciones.filter(d => !(d.dx === opuesto.dx && d.dy === opuesto.dy));
  if (sinVolver.length) opciones = sinVolver;

  if (g.tipo === 'patrullador' && distanciaCasillas(g, jugador) > 6) {
    // ÓRBITA sigue su ruta; si le pillamos de casualidad a mitad, recalcula
    if (!g.mapaRuta) calcularRuta(g);
    let mejor = opciones[0], mejorD = Infinity;
    for (const d of opciones) {
      const nc = ((g.col + d.dx) % COLS + COLS) % COLS, nf = g.fila + d.dy;
      const dd = g.mapaRuta[nf][nc];
      if (dd !== -1 && dd < mejorD) { mejorD = dd; mejor = d; }
    }
    return mejor;
  }

  // Objetivo según personalidad (el resto usa distancia "en línea recta"
  // como atajo, que es como se programa el rastreo clásico)
  let objetivo;
  if (g.tipo === 'perseguidor') objetivo = { col: jugador.col, fila: jugador.fila };
  else if (g.tipo === 'emboscada') objetivo = {
    col: jugador.col + jugador.dir.dx * 4,
    fila: jugador.fila + jugador.dir.dy * 4,
  };
  else objetivo = { col: jugador.col, fila: jugador.fila }; // espectral también te persigue

  let mejor = opciones[0], mejorD = Infinity;
  for (const d of opciones) {
    const dd = Math.hypot(g.col + d.dx - objetivo.col, g.fila + d.dy - objetivo.fila);
    if (dd < mejorD) { mejorD = dd; mejor = d; }
  }
  return mejor;
}

function actualizarAlien(g, dt) {
  if (g.timerCasa > 0) { g.timerCasa -= dt; return; } // aún en su nave de lanzamiento
  if (g.estado === 'casa') g.estado = 'normal';

  // NÉBULA: si estás muy lejos y su cooldown está listo… ¡se teletransplanta!
  if (g.tipo === 'espectral' && g.estado === 'normal') {
    g.cooldownTele -= dt;
    if (g.cooldownTele <= 0 && distanciaCasillas(g, jugador) > 7) {
      const casillas = [];
      for (let f = 0; f < ROWS; f++)
        for (let c = 0; c < COLS; c++)
          if (!esPared(c, f) && Math.hypot(c - jugador.col, f - jugador.fila) >= 5)
            casillas.push([c, f]);
      const [c, f] = casillas[Math.floor(Math.random() * casillas.length)];
      chispas(pxDe(g), g.color, 12);
      g.col = c; g.fila = f; g.offset = 0; g.dir = IZQ;
      g.cooldownTele = 5;
      nota(900, 0.15, 'sine', 0.05, -500);
    }
  }

  const velActual = g.estado === 'asustado' ? g.vel * 0.55
    : g.tipo === 'espectral' ? g.vel * 0.75 : g.vel;
  const guardado = g.vel;
  g.vel = velActual;

  if (g.offset === 0) g.dir = elegirDireccion(g);
  moverPorNodos(g, dt, () => {
    if (g.tipo === 'patrullador' && g.col === g.ruta[g.puntoRuta][0] && g.fila === g.ruta[g.puntoRuta][1]) {
      g.puntoRuta = (g.puntoRuta + 1) % g.ruta.length; // llegó al siguiente punto de su ruta
      calcularRuta(g);
    }
  });
  g.vel = guardado;
}

// ------------------------------------------------------------
// 8. COLISIONES, VIDAS Y FIN DE PARTIDA
// ------------------------------------------------------------
function comprobarColisiones() {
  const p = pxDe(jugador);
  for (const g of aliens) {
    if (g.estado === 'casa' || g.timerCasa > 0) continue;
    const a = pxDe(g);
    if (Math.hypot(p.x - a.x, p.y - a.y) < TILE * 0.65) {
      if (g.estado === 'asustado') {
        puntos += 200 * combo;
        combo *= 2;
        chispas(a, '#7fb4ff', 18);
        sonido.comerAlien();
        g.estado = 'casa';           // vuelve a su nave de lanzamiento
        g.col = g.inicio[0]; g.fila = g.inicio[1];
        g.offset = 0; g.timerCasa = 2.5;
      } else {
        matarJugador();
        return;
      }
    }
  }
}

function matarJugador() {
  estado = 'muriendo';
  reloj = 0;
  chispas(pxDe(jugador), '#5ef7e8', 30);
  sonido.morir();
}

function ganarNivel() {
  estado = 'victoria';
  sonido.victoria();
  if (puntos > record) {
    record = puntos;
    localStorage.setItem('devorador-cosmico-record', String(record));
  }
}

function finPartida() {
  estado = 'fin';
  if (puntos > record) {
    record = puntos;
    localStorage.setItem('devorador-cosmico-record', String(record));
  }
}

// Partículas (pequeñas explosiones de chispas de colores)
function chispas(pos, color, n) {
  for (let i = 0; i < n; i++) {
    const ang = Math.random() * Math.PI * 2;
    particulas.push({
      x: pos.x, y: pos.y,
      vx: Math.cos(ang) * 60 * Math.random(),
      vy: Math.sin(ang) * 60 * Math.random(),
      vida: 0.7, color,
    });
  }
}

// ------------------------------------------------------------
// 9. ENTRADO DEL TECLADO  (¡las flechas del teclado, como pediste!)
// ------------------------------------------------------------
const TECLAS = {
  ArrowUp: ARR, KeyW: ARR,
  ArrowDown: ABA, KeyS: ABA,
  ArrowLeft: IZQ, KeyA: IZQ,
  ArrowRight: DER, KeyD: DER,
};

window.addEventListener('keydown', ev => {
  if (TECLAS[ev.code]) {
    ev.preventDefault(); // que la página no se desplace con las flechas
    if (estado === 'listo') estado = 'jugando';
    jugador.prox = TECLAS[ev.code];
    if (contextoAudio?.state === 'suspended') contextoAudio.resume();
  } else if (ev.code === 'KeyP' && (estado === 'jugando')) {
    pausa = !pausa;
  } else if (ev.code === 'Enter') {
    if (estado === 'victoria') return init(nivel + 1); // subir de nivel conservando puntos
    puntos = 0;
    init(1);
    estado = 'listo';
  }
});

// ------------------------------------------------------------
// 10. BUCLE PRINCIPAL
// ------------------------------------------------------------
let ultimoFrame = performance.now();
function bucle(ahora) {
  const dt = Math.min(0.05, (ahora - ultimoFrame) / 1000); // tiempo en segundos
  ultimoFrame = ahora;
  reloj += dt;

  if (!pausa) {
    if (estado === 'jugando') {
      if (tiempoAsustados > 0) {
        tiempoAsustados -= dt;
        if (tiempoAsustados <= 0) {
          aliens.forEach(g => { if (g.estado === 'asustado') g.estado = 'normal'; });
          combo = 1;
        }
      }
      actualizarJugador(dt);
      aliens.forEach(g => actualizarAlien(g, dt));
      comprobarColisiones();
    } else if (estado === 'muriendo') {
      reloj > 1.4 && (vidas--, estado = vidas > 0 ? (reposicionar(), 'jugando') : (finPartida(), 'fin'));
    }
    particulas.forEach(pt => { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vida -= dt; });
    particulas = particulas.filter(pt => pt.vida > 0);
  }

  dibujar();
  requestAnimationFrame(bucle);
}

// ------------------------------------------------------------
// 11. DIBUJO TODO EN EL CANVAS
// ------------------------------------------------------------
function dibujar() {
  ctx.clearRect(0, 0, lienzo.width, lienzo.height);
  dibujarFondo();
  dibujarLaberinto();
  dibujarComida();
  aliens.forEach(dibujarAlien);
  if (estado !== 'fin' && !(estado === 'muriendo' && reloj > 1.0)) dibujarJugador();
  dibujarParticulas();
  dibujarHUD();
  dibujarMensajes();
}

function dibujarFondo() {
  for (const e of estrellas) {
    ctx.globalAlpha = 0.25 + 0.35 * Math.abs(Math.sin(reloj * 1.5 + e.fase));
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function dibujarLaberinto() {
  ctx.save();
  ctx.shadowColor = '#7b5cff';
  ctx.shadowBlur = 8;
  for (let f = 0; f < ROWS; f++) {
    for (let c = 0; c < COLS; c++) {
      if (MAPA[f][c] !== '#') continue;
      // Dibujamos la pared con "bisel": relleno oscuro + borde de luz,
      // y solo los lados que dan al pasillo para que las uniones queden limpias
      const x = c * TILE, y = f * TILE;
      ctx.fillStyle = '#171043';
      ctx.fillRect(x, y, TILE, TILE);
      ctx.strokeStyle = '#6a4dff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (f === 0 || MAPA[f - 1][c] !== '#') { ctx.moveTo(x, y + 1); ctx.lineTo(x + TILE, y + 1); }
      if (f === ROWS - 1 || MAPA[f + 1][c] !== '#') { ctx.moveTo(x, y + TILE - 1); ctx.lineTo(x + TILE, y + TILE - 1); }
      if (c === 0 || MAPA[f][c - 1] !== '#') { ctx.moveTo(x + 1, y); ctx.lineTo(x + 1, y + TILE); }
      if (c === COLS - 1 || MAPA[f][c + 1] !== '#') { ctx.moveTo(x + TILE - 1, y); ctx.lineTo(x + TILE - 1, y + TILE); }
      ctx.stroke();
    }
  }
  ctx.restore();
}

function dibujarComida() {
  ctx.save();
  for (let f = 0; f < ROWS; f++) {
    for (let c = 0; c < COLS; c++) {
      const casilla = polvos[f][c];
      if (!casilla) continue;
      const x = (c + 0.5) * TILE, y = (f + 0.5) * TILE;
      if (casilla === '.') {
        ctx.shadowColor = '#cfd8ff';
        ctx.shadowBlur = 4;
        ctx.fillStyle = '#cfd8ff';
        ctx.beginPath();
        ctx.arc(x, y, 2.4, 0, Math.PI * 2);
        ctx.fill();
      } else { // supernova: brilla y pulsa
        const r = 6 + Math.sin(reloj * 6) * 1.5;
        ctx.shadowColor = '#ffe066';
        ctx.shadowBlur = 14;
        const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, '#fff8d8');
        grad.addColorStop(1, '#ffb347');
        ctx.fillStyle = grad;
        dibujarEstrella(x, y, 5, r, r * 0.45);
      }
    }
  }
  ctx.restore();
}

function dibujarEstrella(cx, cy, puntas, radioExt, radioInt) {
  ctx.beginPath();
  for (let i = 0; i < puntas * 2; i++) {
    const r = i % 2 === 0 ? radioExt : radioInt;
    const a = (i * Math.PI) / puntas - Math.PI / 2;
    ctx[i === 0 ? 'moveTo' : 'lineTo'](cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
}

function dibujarJugador() {
  const p = pxDe(jugador);
  const moviendose = jugador.dir !== NINGUNO;
  const angulo = { derecha: 0, abajo: Math.PI / 2, izquierda: Math.PI, arriba: -Math.PI / 2, ninguna: 0 }[jugador.dir.nombre];
  const boca = moviendose ? 0.12 + 0.28 * Math.abs(Math.sin(reloj * 10)) : 0.25;

  let esc = 1;
  if (estado === 'muriendo') esc = Math.max(0, 1 - reloj / 1.4); // se encoje al explotar

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(angulo);
  ctx.scale(esc, esc);
  ctx.shadowColor = '#5ef7e8';
  ctx.shadowBlur = 18;
  const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, TILE * 0.45);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(1, '#2ec4b6');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, TILE * 0.45, boca * Math.PI, (2 - boca) * Math.PI);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function dibujarAlien(g) {
  if (g.timerCasa > 0 && Math.floor(reloj * 8) % 2 === 0) return; // parpadea al salir
  const { x, y } = pxDe(g);
  const r = TILE * 0.42;
  const asustado = g.estado === 'asustado';
  const aletea = asustado && tiempoAsustados < 2 && Math.floor(reloj * 8) % 2 === 0;
  const color = asustado ? (aletea ? '#9db8ff' : '#5d7bff') : g.color;

  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 12;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y - r * 0.15, r, Math.PI, 0); // cúpula
  const ondas = 4;
  for (let i = 0; i <= ondas; i++) { // tentáculos ondulantes
    const px = x - r + (2 * r * i) / ondas;
    const py = y + r * 0.85 + Math.sin(reloj * 8 + i * 2) * 2 * (i % 2 ? -1 : 1) * 0.4;
    i === 0 ? ctx.lineTo(px, py) : ctx.quadraticCurveTo(x - r + (2 * r * (i - 0.5)) / ondas, y + r * 0.6, px, py);
  }
  ctx.closePath();
  ctx.fill();

  if (!asustado) {
    // Ojos que miran hacia dónde se mueve
    for (const lado of [-1, 1]) {
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(x + lado * r * 0.4, y - r * 0.2, r * 0.24, r * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1a0b3d';
      ctx.beginPath();
      ctx.arc(x + lado * r * 0.4 + g.dir.dx * 2.5, y - r * 0.2 + g.dir.dy * 2.5, r * 0.12, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Cara asustada: dos puntos y boca de zigzag
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#e8ecff';
    for (const lado of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(x + lado * r * 0.35, y - r * 0.25, r * 0.14, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = '#e8ecff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 6; i++)
      ctx[i ? 'lineTo' : 'moveTo'](x - r * 0.5 + (r * i) / 6, y + r * 0.35 + (i % 2 ? 2.5 : -2.5));
    ctx.stroke();
  }
  ctx.restore();
}

function dibujarParticulas() {
  for (const pt of particulas) {
    ctx.globalAlpha = Math.max(0, pt.vida / 0.7);
    ctx.fillStyle = pt.color;
    ctx.fillRect(pt.x - 1.5, pt.y - 1.5, 3, 3);
  }
  ctx.globalAlpha = 1;
}

function dibujarHUD() {
  ctx.save();
  ctx.fillStyle = '#cfd8ff';
  ctx.font = 'bold 13px monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(`PUNTOS  ${puntos}`, 10, TILE * 0.5);
  ctx.textAlign = 'right';
  ctx.fillText(`RÉCORD  ${Math.max(record, puntos)}`, lienzo.width - 10, TILE * 0.5);
  // Vidas: cometas pequeñitas abajo a la izquierda
  ctx.textAlign = 'left';
  for (let i = 0; i < vidas; i++) {
    const x = 14 + i * 22, y = lienzo.height - TILE * 0.5;
    ctx.shadowColor = '#5ef7e8';
    ctx.shadowBlur = 6;
    ctx.fillStyle = '#5ef7e8';
    ctx.beginPath();
    ctx.arc(x, y, 5, 0.2 * Math.PI, 1.8 * Math.PI);
    ctx.lineTo(x, y);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(94,247,232,.4)';
    ctx.beginPath();
    ctx.moveTo(x - 12, y);
    ctx.lineTo(x - 6, y);
    ctx.stroke();
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = '#8f9bd4';
  ctx.fillText(`NIVEL ${nivel}`, lienzo.width - 10, lienzo.height - TILE * 0.5);
  ctx.restore();
}

function mensaje(txt, sub, color = '#e8ecff') {
  const cy = lienzo.height / 2;
  ctx.fillStyle = 'rgba(5,3,13,0.72)';
  ctx.fillRect(0, cy - 46, lienzo.width, 92);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.font = 'bold 22px monospace';
  ctx.fillText(txt, lienzo.width / 2, cy - 12);
  if (sub) {
    ctx.fillStyle = '#8f9bd4';
    ctx.font = '13px monospace';
    ctx.fillText(sub, lienzo.width / 2, cy + 20);
  }
}

function dibujarMensajes() {
  if (pausa) return mensaje('⏸ PAUSA', 'P para continuar');
  if (estado === 'listo')
    return mensaje('DEVORADOR CÓSMICO', 'Pulsa una flecha ← ↑ ↓ → para empezar', '#5ef7e8');
  if (estado === 'fin')
    return mensaje('GAME OVER', `Puntuación: ${puntos} · Enter para reiniciar`, '#ff4d6d');
  if (estado === 'victoria')
    return mensaje('¡GALAXIA PURIFICADA! ✦', `Enter para el nivel ${nivel + 1}`, '#ffe066');
}

// ------------------------------------------------------------
// ¡Que empiece la partida!
// ------------------------------------------------------------
init(1);
requestAnimationFrame(bucle);
