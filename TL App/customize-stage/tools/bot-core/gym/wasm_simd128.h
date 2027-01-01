#include <immintrin.h>
typedef __m128 v128_t;
#define wasm_f32x4_splat _mm_set1_ps
#define wasm_f32x4_mul _mm_mul_ps
#define wasm_f32x4_add _mm_add_ps
#define wasm_f32x4_div _mm_div_ps
#define wasm_f32x4_min _mm_min_ps
#define wasm_f32x4_max _mm_max_ps
#define wasm_v128_load _mm_loadu_ps
#define wasm_v128_store _mm_storeu_ps
