# Un club, una carpeta

Cada carpeta de acá es una versión de la app. La principal, Haxtral (con el club Toda la Lecce adentro), es `tl/`.

Para armar la de otro club:

1. Copiá `tl/` con otro nombre (por ejemplo `avh/`) y cambiá `club.json`.
   `plantel` es opcional: los nombres que decoran el inicio, `["Pepe", "Lucho"]`.
2. Poné al lado, con estos nombres:
   - `escudo.png` (cuadrado, fondo transparente, 512 px o más)
   - `icono.ico` (el del programa, con el tamaño de 256 px adentro)
   - `tema.ogg` (opcional: la canción de la página Club)
3. `instalador` tiene que ser un código nuevo (`[guid]::NewGuid()` en PowerShell). Si repetís el de otro club, un instalador pisa al otro.
4. `repo` es el repositorio público de ESE club: ahí van su `access.json` y sus versiones. Así nadie recibe la app ni la lista de otro.
5. En el `access.json` de ese repo: su propia base de Firebase (`presence`), su `firebaseKey` y su admin.
6. En GitHub › Actions › «Publicar versión», escribí el nombre de la carpeta en «club».
7. Antes de la primera versión, sus canciones: carpeta `musica/` al lado de `club.json` y Actions › «Publicar música». Sin eso, la app anda igual pero sin temas del club.
