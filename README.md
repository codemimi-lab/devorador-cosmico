# ✨ Devorador Cósmico

Un juego estilo **Pac-Man** con estética espacial, hecho con **HTML5 Canvas +
JavaScript puro** (sin librerías). Un cometa glotón devora polvo de estrellas
mientras esquiva a cuatro alienígenas que piensan cada uno a su manera.

## Cómo jugar

- **Flechas ← ↑ ↓ →** (o WASD): mover el cometa
- **P**: pausa · **Enter**: reiniciar / pasar de nivel
- **Sobrevive** a los aliens; si tocas una **supernova** (⭐ dorada), se
  asustan y puedes comértelos (¡el combo duplica puntos!)

### Los 4 alienígenas (los giros originales)

| Alien | Color | Personalidad |
|---|---|---|
| **RAYO** | rojo | Te persigue por la ruta más corta, sin descanso |
| **SOMBRA** | violeta | Te **embosca**: apunta 4 casillas por delante de tu dirección |
| **ÓRBITA** | cian | **Patrulla** una ruta fija alrededor del mapa… pero si te acercas, cambia a modo persecución (usa BFS: sabe el camino real, no solo la línea recta) |
| **NÉBULA** | naranja | Lento, pero si te alejas mucho **se teletransplanta** a tu zona |

## Cómo funciona (aprendizaje)

- `MAPA`: rejilla de texto donde `#` = muro, `.` = polvo, `o` = supernova.
- **Movimiento por nodos**: las entidades van de casilla en casilla
  (`offset` 0→1). Al llegar al nodo deciden hacia dónde ir; así es
  imposible atravesar muros.
- **Bucle de juego**: `requestAnimationFrame` llama a `bucle()` ~60 veces por
  segundo con `dt` (tiempo transcurrido) para que la velocidad no dependa
  de los FPS.
- **IA**: cada alien puntúa las direcciones posibles según su objetivo
  (jugador, emboscada, ruta o random si está asustado). `mapaDistancias()`
  implementa **BFS** (breadth-first search), el mismo algoritmo que usan
  los GPS y redes para rutas mínimas.
- El fila 10 es un **túnel**: salir por un borde te hace aparecer por el otro.
- **Audio**: ondas generadas con WebAudio, sin ficheros.
- El récord se guarda en `localStorage` (persiste aunque cierres el navegador).

## Cómo ejecutarlo

Doble clic en `index.html` (funciona sin servidor), o en Firefox:
`Ctrl+O` → abre el archivo.
