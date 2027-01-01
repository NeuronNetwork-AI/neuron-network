__device__ __forceinline__ i64 head_rms(i64 ss, u32 HS, u32 EPS) {
    return (i64)isqrt(sat_addu((u64)ss / (u64)HS, umax((u64)EPS, 1ULL)));
}

__device__ __forceinline__ void turn(i32* __restrict__ v, const i32* __restrict__ rope, u32 pos, u32 HS) {
    u32 half = HS / 2u;
    for (u32 d = 0u; d < HS; d += 2u) {
        u32 at = (pos * half + d / 2u) * 2u;
        i64 cs = (i64)rope[at];
        i64 sn = (i64)rope[at + 1u];
        i64 v0 = (i64)v[d];
        i64 v1 = (i64)v[d + 1u];
        v[d] = sat32((v0 * cs - v1 * sn) >> 30);
        v[d + 1u] = sat32((v0 * sn + v1 * cs) >> 30);
    }
}

extern "C" __global__ void __launch_bounds__(64) qkv(
    const i32* __restrict__ acc,
    const i32* __restrict__ mw,
    const i32* __restrict__ amax,
    const i32* __restrict__ rope,
    const Row* __restrict__ rows,
    i32* __restrict__ q,
    i32* __restrict__ kv,
    u32 NH,
    u32 NKV,
    u32 HS,
    u32 QD,
    u32 KVD,
    u32 QKN,
    u32 EPS,
    u32 MO,
    u32 QN,
    u32 KN,
    u32 AS
) {
    u32 r = blockIdx.x;
    i32 a = amax[r];
    u32 pos = rows[r].pos;
    for (u32 head = threadIdx.x; head < NH + NKV; head += 64u) {
        if (head < NH) {
            u32 o = r * QD + head * HS;
            i64 ss = 0;
            for (u32 d = 0u; d < HS; d++) {
                i32 v = rescale(acc[r * AS + head * HS + d], mw[MO + head * HS + d], a);
                q[o + d] = v;
                ss = sat_add(ss, (i64)v * (i64)v);
            }
            if (QKN) {
                i64 den = head_rms(ss, HS, EPS);
                for (u32 d = 0u; d < HS; d++) {
                    q[o + d] = sat32(div0((i64)q[o + d] * (i64)mw[QN + d], den));
                }
            }
            turn(q + o, rope, pos, HS);
        } else {
            u32 h = head - NH;
            u32 ko = r * 2u * KVD + h * HS;
            u32 vo = ko + KVD;
            i64 ss = 0;
            for (u32 d = 0u; d < HS; d++) {
                u32 jk = QD + h * HS + d;
                u32 jv = QD + KVD + h * HS + d;
                i32 v = rescale(acc[r * AS + jk], mw[MO + jk], a);
                kv[ko + d] = v;
                ss = sat_add(ss, (i64)v * (i64)v);
                kv[vo + d] = rescale(acc[r * AS + jv], mw[MO + jv], a);
            }
            if (QKN) {
                i64 den = head_rms(ss, HS, EPS);
                for (u32 d = 0u; d < HS; d++) {
                    kv[ko + d] = sat32(div0((i64)kv[ko + d] * (i64)mw[KN + d], den));
                }
            }
            turn(kv + ko, rope, pos, HS);
        }
    }
}
