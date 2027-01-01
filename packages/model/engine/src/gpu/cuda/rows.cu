__device__ __forceinline__ i32 row_value(
    const i32* __restrict__ src,
    const i32* __restrict__ mw,
    u32 r,
    u32 i,
    i64 den,
    u32 ss,
    u32 norm,
    u32 nw
) {
    i32 v = src[r * ss + i];
    if (norm) {
        return sat32(div0((i64)v * (i64)mw[nw + i], den));
    }
    return v;
}

extern "C" __global__ void __launch_bounds__(256) rows(
    const i32* __restrict__ src,
    const i32* __restrict__ mw,
    u32* __restrict__ qa,
    i32* __restrict__ amax,
    u32 len,
    u32 ss,
    u32 norm,
    u32 nw,
    u32 eps,
    u32 qw
) {
    __shared__ i64 red[256];
    u32 r = blockIdx.x;
    u32 li = threadIdx.x;
    i64 den = 1;
    if (norm) {
        i64 sq = 0;
        for (u32 i = li; i < len; i += 256u) {
            i64 v = (i64)src[r * ss + i];
            sq = sat_add(sq, v * v);
        }
        red[li] = sq;
        __syncthreads();
        for (u32 s = 128u; s > 0u; s >>= 1) {
            if (li < s) {
                red[li] = sat_add(red[li], red[li + s]);
            }
            __syncthreads();
        }
        u64 mean = (u64)red[0] / (u64)len;
        den = (i64)isqrt(sat_addu(mean, umax((u64)eps, 1ULL)));
        __syncthreads();
    }
    i64 am = 0;
    for (u32 i = li; i < len; i += 256u) {
        am = imax(am, iabs((i64)row_value(src, mw, r, i, den, ss, norm, nw)));
    }
    red[li] = am;
    __syncthreads();
    for (u32 s = 128u; s > 0u; s >>= 1) {
        if (li < s) {
            red[li] = imax(red[li], red[li + s]);
        }
        __syncthreads();
    }
    i64 a = red[0];
    u32 words = (len + 3u) / 4u;
    for (u32 w = li; w < words; w += 256u) {
        u32 word = 0u;
        if (a != 0) {
            for (u32 b = 0u; b < 4u; b++) {
                u32 i = 4u * w + b;
                if (i < len) {
                    word |= ((u32)quant1(row_value(src, mw, r, i, den, ss, norm, nw), a) & 255u) << (8u * b);
                }
            }
        }
        qa[r * qw + w] = word;
    }
    if (li == 0u) {
        amax[r] = sat32(a);
    }
}
