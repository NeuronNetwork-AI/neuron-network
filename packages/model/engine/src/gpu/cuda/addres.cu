extern "C" __global__ void __launch_bounds__(256) addres(
    const i32* __restrict__ acc,
    const i32* __restrict__ mw,
    const i32* __restrict__ amax,
    i32* __restrict__ x,
    u32 n,
    u32 DIM,
    u32 MO,
    u32 AS
) {
    u32 i = blockIdx.x * 256u + threadIdx.x;
    u32 r = blockIdx.y;
    if (i >= DIM || r >= n) {
        return;
    }
    u32 o = r * DIM + i;
    x[o] = sat32((i64)x[o] + (i64)rescale(acc[r * AS + i], mw[MO + i], amax[r]));
}
