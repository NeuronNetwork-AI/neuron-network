extern "C" __global__ void __launch_bounds__(256) zero(i32* __restrict__ out, u32 n, u32 N, u32 OS) {
    u32 x = blockIdx.x * 256u + threadIdx.x;
    u32 y = blockIdx.y;
    if (x < N && y < n) {
        out[y * OS + x] = 0;
    }
}
