__device__ __forceinline__ void put_byte(u32* cache, u32 at, i32 v) {
    u32 w = at >> 2;
    u32 sh = (at & 3u) * 8u;
    atomicAnd(&cache[w], ~(255u << sh));
    atomicOr(&cache[w], ((u32)v & 255u) << sh);
}

extern "C" __global__ void __launch_bounds__(64) kvw(
    const Row* __restrict__ rows,
    const i32* __restrict__ kv,
    u32* cache,
    u32 n,
    u32 l,
    u32 NKV,
    u32 HS,
    u32 KVD,
    i32 ATTN2
) {
    u32 g = blockIdx.x * 64u + threadIdx.x;
    u32 r = g / NKV;
    if (r >= n) {
        return;
    }
    u32 h = g % NKV;
    Row row = rows[r];
    u32 ms = row.ms;
    u32 pos = row.pos;
    u32 b = row.base + l * row.kv_stride;
    u32 slots = NKV * ms;
    u32 ko = r * 2u * KVD + h * HS;
    u32 vo = ko + KVD;
    i64 ka = 0;
    for (u32 d = 0u; d < HS; d++) {
        ka = imax(ka, iabs((i64)kv[ko + d]));
    }
    i32 ksum = 0;
    for (u32 d = 0u; d < HS; d++) {
        i32 qv = 0;
        if (ka != 0) {
            qv = quant1(kv[ko + d], ka);
        }
        ksum += qv;
        put_byte(cache, b + h * ms * HS + d * ms + pos, qv);
    }
    u32 ks = (b + 2u * slots * HS) / 4u + h * ms + pos;
    cache[ks] = (u32)ksum;
    cache[ks + slots] = (u32)sat32(((i64)sat32(ka) * (i64)ATTN2) >> 16);
    i64 va = 0;
    for (u32 d = 0u; d < HS; d++) {
        va = imax(va, iabs((i64)kv[vo + d]));
    }
    u32 vb = (b + slots * HS + (h * ms + pos) * HS) / 4u;
    for (u32 w = 0u; w < HS / 4u; w++) {
        u32 word = 0u;
        if (va != 0) {
            for (u32 c = 0u; c < 4u; c++) {
                word |= ((u32)quant1(kv[vo + 4u * w + c], va) & 255u) << (8u * c);
            }
        }
        cache[vb + w] = word;
    }
    cache[ks + 2u * slots] = (u32)sat32(va);
}
