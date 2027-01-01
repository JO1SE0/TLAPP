#!/bin/sh
# Compila el núcleo. Hace falta una vez por cambio: pip install ziglang
cd "$(dirname "$0")" && python3 -m ziglang cc -target wasm32-freestanding -O3 -flto -ffast-math -fno-math-errno -msimd128 -nostdlib -Wl,--no-entry -Wl,--strip-all -Wl,--initial-memory=3145728 -Wl,-z,stack-size=65536 -o core.wasm core.c && node pack.cjs
