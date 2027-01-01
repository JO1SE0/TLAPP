# Gimnasio del bot

Entrena las redes de `bot-star.js`: juega contra sí mismo, contra sus versiones viejas, contra bots de manual,
contra uno que piensa jugadas y contra la red copiada de personas. Trabaja en `/tmp/gym`.

1. Copiar esta carpeta a `/tmp/gym` y correr `node dump.js` (vuelca la cancha y las redes).
2. `sh build.sh` y `./gym2 salida.bin MINUTOS 0.001 desde.bin 6e-4 .006 rival1.bin rival2.bin`
3. `node ../star.cjs salida.bin otra.bin` arma `bot-star.js` (un estilo por archivo).

Lo que mide: «ancla» son goles contra `rival1.bin`. El resultado que vale es el del motor de salas de verdad.
