#define CH 64u

__device__ __forceinline__ i32 lane_of(int4 v, u32 c) {
    return c == 0u ? v.x : c == 1u ? v.y : c == 2u ? v.z : v.w;
}

template <u32 TR>
__device__ __forceinline__ void product(
    const u32* __restrict__ qa,
    const uint4* __restrict__ w,
    i32* __restrict__ out,
    u32 n,
    u32 N,
    u32 NS,
    u32 KW,
    u32 WOFS,
    u32 QW,
    u32 OS,
    u32 SPLIT
) {
    __shared__ u32 xs[1024];
    u32 li = threadIdx.x;
    u32 j4 = blockIdx.x * 256u + li;
    u32 j = j4 * 4u;
    u32 r0 = blockIdx.y * TR;
    u32 nr = umin32(TR, n - r0);
    u32 per = ((KW + SPLIT - 1u) / SPLIT + CH - 1u) / CH * CH;
    u32 k0 = blockIdx.z * per;
    u32 k1 = umin32(KW, k0 + per);
    int4 acc[TR];
#pragma unroll
    for (u32 rr = 0u; rr < TR; rr++) {
        acc[rr] = make_int4(0, 0, 0, 0);
    }
    for (u32 w0 = k0; w0 < k1; w0 += CH) {
        u32 cw = umin32(CH, k1 - w0);
        for (u32 i = li; i < TR * CH; i += 256u) {
            u32 rr = i / CH;
            u32 ww = i % CH;
            if (rr < nr && ww < cw) {
                xs[i] = qa[(r0 + rr) * QW + w0 + ww];
            }
        }
        __syncthreads();
        if (j < N) {
            for (u32 ww = 0u; ww < cw; ww++) {
                uint4 wv = w[WOFS + (w0 + ww) * NS + j4];
#pragma unroll
                for (u32 rr = 0u; rr < TR; rr++) {
                    i32 xv = (i32)xs[rr * CH + ww];
                    acc[rr].x = __dp4a(xv, (i32)wv.x, acc[rr].x);
                    acc[rr].y = __dp4a(xv, (i32)wv.y, acc[rr].y);
                    acc[rr].z = __dp4a(xv, (i32)wv.z, acc[rr].z);
                    acc[rr].w = __dp4a(xv, (i32)wv.w, acc[rr].w);
                }
            }
        }
        __syncthreads();
    }
#pragma unroll
    for (u32 rr = 0u; rr < TR; rr++) {
        if (rr < nr) {
#pragma unroll
            for (u32 c = 0u; c < 4u; c++) {
                if (j + c < N) {
                    u32 o = (r0 + rr) * OS + j + c;
                    if (SPLIT == 1u) {
                        out[o] = lane_of(acc[rr], c);
                    } else {
                        atomicAdd(&out[o], lane_of(acc[rr], c));
                    }
                }
            }
        }
    }
}

#define GEMM(TR)                                                                              \
    extern "C" __global__ void __launch_bounds__(256) gemm_##TR(                              \
        const u32* __restrict__ qa,                                                           \
        const uint4* __restrict__ w,                                                          \
        i32* __restrict__ out,                                                                \
        u32 n,                                                                                \
        u32 N,                                                                                \
        u32 NS,                                                                               \
        u32 KW,                                                                               \
        u32 WOFS,                                                                             \
        u32 QW,                                                                               \
        u32 OS,                                                                               \
        u32 SPLIT                                                                             \
    ) {                                                                                       \
        product<TR>(qa, w, out, n, N, NS, KW, WOFS, QW, OS, SPLIT);                           \
    }

GEMM(1)
GEMM(2)
GEMM(4)
GEMM(8)
