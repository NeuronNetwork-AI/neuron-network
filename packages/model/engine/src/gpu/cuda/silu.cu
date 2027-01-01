__device__ __forceinline__ i32 hval(
    const i32* __restrict__ acc,
    const i32* __restrict__ mw,
    u32 r,
    u32 i,
    i32 a,
    u32 HID,
    u32 MO,
    u32 AS
) {
    i32 g = rescale(acc[r * AS + i], mw[MO + i], a);
    i32 u = rescale(acc[r * AS + HID + i], mw[MO + HID + i], a);
    return sat32(((i64)silu_q16(g) * (i64)u) >> 16);
}

extern "C" __global__ void __launch_bounds__(256) silu(
    const i32* __restrict__ acc,
    const i32* __restrict__ mw,
    i32* __restrict__ amax,
    u32* __restrict__ qa,
    u32 HID,
    u32 MO,
    u32 AS,
    u32 QW
) {
    __shared__ i64 red[256];
    u32 r = blockIdx.x;
    u32 li = threadIdx.x;
    i32 a = amax[r];
    u32 words = (HID + 3u) / 4u;
    i64 am = 0;
    for (u32 w = li; w < words; w += 256u) {
        for (u32 c = 0u; c < 4u; c++) {
            u32 i = 4u * w + c;
            if (i < HID) {
                am = imax(am, iabs((i64)hval(acc, mw, r, i, a, HID, MO, AS)));
            }
        }
    }
    red[li] = am;
    __syncthreads();
    for (u32 s = 128u; s > 0u; s >>= 1) {
        if (li < s) {
            red[li] = imax(red[li], red[li + s]);
        }
        __syncthreads();
    }
    i64 top = red[0];
    for (u32 w = li; w < words; w += 256u) {
        u32 word = 0u;
        if (top != 0) {
            for (u32 c = 0u; c < 4u; c++) {
                u32 i = 4u * w + c;
                if (i < HID) {
                    word |= ((u32)quant1(hval(acc, mw, r, i, a, HID, MO, AS), top) & 255u) << (8u * c);
                }
            }
        }
        qa[r * QW + w] = word;
    }
    __syncthreads();
    if (li == 0u) {
        amax[r] = sat32(top);
    }
}
