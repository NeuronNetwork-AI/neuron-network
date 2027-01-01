extern "C" __global__ void __launch_bounds__(256) logits(
    const i32* __restrict__ mc,
    const i32* __restrict__ amax,
    i32* __restrict__ out,
    u32 n,
    u32 V
) {
    u32 j = blockIdx.x * 256u + threadIdx.x;
    u32 r = blockIdx.y;
    if (j >= V || r >= n) {
        return;
    }
    u32 o = r * V + j;
    out[o] = rescale(out[o], mc[j], amax[r]);
}
