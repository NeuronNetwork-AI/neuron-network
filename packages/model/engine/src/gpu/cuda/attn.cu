#define ATTN_THREADS 128u

extern "C" __global__ void __launch_bounds__(128) attn(
    const Row* __restrict__ rows,
    const i32* __restrict__ q,
    const u32* __restrict__ cache,
    i32* __restrict__ att,
    u32 l,
    u32 NH,
    u32 NKV,
    u32 HS,
    u32 QD
) {
    __shared__ i32 qs[128];
    __shared__ i64 red[128];
    __shared__ i32 sc[2048];
    __shared__ i64 wt[2048];
    u32 h = blockIdx.x;
    u32 r = blockIdx.y;
    u32 li = threadIdx.x;
    Row row = rows[r];
    u32 ms = row.ms;
    u32 t_len = row.pos + 1u;
    u32 b = row.base + l * row.kv_stride;
    u32 slots = NKV * ms;
    u32 kvh = h / (NH / NKV);
    u32 qo = r * QD + h * HS;

    i64 am = 0;
    for (u32 d = li; d < HS; d += ATTN_THREADS) {
        am = imax(am, iabs((i64)q[qo + d]));
    }
    red[li] = am;
    __syncthreads();
    for (u32 s = 64u; s > 0u; s >>= 1) {
        if (li < s) {
            red[li] = imax(red[li], red[li + s]);
        }
        __syncthreads();
    }
    i64 aqa = red[0];
    for (u32 d = li; d < HS; d += ATTN_THREADS) {
        i32 v = 0;
        if (aqa != 0) {
            v = quant1(q[qo + d], aqa);
        }
        qs[d] = v;
    }
    i64 aq = (i64)sat32(aqa);
    __syncthreads();

    u32 kt0 = b + kvh * ms * HS;
    u32 kam0 = (b + 2u * slots * HS) / 4u + slots + kvh * ms;
    bool al = (ms & 3u) == 0u;
    u32 groups = (t_len + 3u) / 4u;
    i64 mx = I32_MIN;
    for (u32 g = li; g < groups; g += ATTN_THREADS) {
        u32 t0 = g * 4u;
        i32 dot[4] = {0, 0, 0, 0};
        for (u32 d = 0u; d < HS; d++) {
            u32 a = kt0 + d * ms + t0;
            u32 kw = cache[a >> 2];
            if (!al) {
                u32 sh = (a & 3u) * 8u;
                if (sh != 0u) {
                    kw = (kw >> sh) | (cache[(a >> 2) + 1u] << (32u - sh));
                }
            }
            i32 qd = qs[d];
#pragma unroll
            for (u32 c = 0u; c < 4u; c++) {
                dot[c] += qd * sbyte(kw, c);
            }
        }
#pragma unroll
        for (u32 c = 0u; c < 4u; c++) {
            u32 t = t0 + c;
            if (t < t_len) {
                i32 s = sat32(((((i64)dot[c] * aq) >> 16) * (i64)(i32)cache[kam0 + t]) >> 16);
                sc[t] = s;
                mx = imax(mx, (i64)s);
            }
        }
    }
    red[li] = mx;
    __syncthreads();
    for (u32 s = 64u; s > 0u; s >>= 1) {
        if (li < s) {
            red[li] = imax(red[li], red[li + s]);
        }
        __syncthreads();
    }
    i64 m = red[0];
    __syncthreads();

    u32 va0 = (b + 2u * slots * HS) / 4u + 2u * slots + kvh * ms;
    i64 tot = 0;
    for (u32 t = li; t < t_len; t += ATTN_THREADS) {
        i64 e = exp2_neg_q16(m - (i64)sc[t]);
        tot += e;
        wt[t] = (e * (i64)(i32)cache[va0 + t]) >> 16;
    }
    red[li] = tot;
    __syncthreads();
    for (u32 s = 64u; s > 0u; s >>= 1) {
        if (li < s) {
            red[li] = red[li] + red[li + s];
        }
        __syncthreads();
    }
    i64 total = red[0];

    u32 nw = HS / 4u;
    u32 sl = ATTN_THREADS / nw;
    u32 dw = li % nw;
    u32 s0 = li / nw;
    u32 vw0 = (b + slots * HS + kvh * ms * HS) / 4u;
    i64 acc[4] = {0, 0, 0, 0};
    if (s0 < sl) {
        for (u32 t = s0; t < t_len; t += sl) {
            u32 v = cache[vw0 + t * nw + dw];
            i64 wv = wt[t];
#pragma unroll
            for (u32 c = 0u; c < 4u; c++) {
                acc[c] += wv * (i64)sbyte(v, c);
            }
        }
    }
    __syncthreads();
#pragma unroll
    for (u32 c = 0u; c < 4u; c++) {
        wt[li * 4u + c] = acc[c];
    }
    __syncthreads();
    for (u32 d = li; d < HS; d += ATTN_THREADS) {
        i64 sum = 0;
        for (u32 s = 0u; s < sl; s++) {
            sum += wt[(s * nw + d / 4u) * 4u + d % 4u];
        }
        att[qo + d] = sat32(mul_div_q16(sum, 127ULL * (u64)total));
    }
}
