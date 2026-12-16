// After the q, k and v product, for one row (a workgroup): each q head and each kv head on a
// thread of its own, back to Q16 (rescale), normed per head when QKN (Qwen's q_norm and
// k_norm), then turned by the position (RoPE): the engine's code after its qkv gemm.
override NH: u32;
override NKV: u32;
override HS: u32;
override QD: u32;
override KVD: u32;
override QKN: bool;
override EPS: u32;
override MO: u32;
override QN: u32;
override KN: u32;
override AS: u32;

@group(0) @binding(0) var<uniform> rd: Round;
@group(0) @binding(1) var<storage, read> acc: array<i32>;
@group(0) @binding(2) var<storage, read> mw: array<i32>;
@group(0) @binding(3) var<storage, read> amax: array<i32>;
@group(0) @binding(4) var<storage, read> rope: array<i32>;
@group(0) @binding(5) var<storage, read> rows: array<Row>;
@group(0) @binding(6) var<storage, read_write> q: array<i32>;
@group(0) @binding(7) var<storage, read_write> kv: array<i32>;

fn head_rms(ss: i64) -> i64 {
    return i64(isqrt(sat_addu(u64(ss) / u64(HS), max(u64(EPS), 1lu))));
}

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_index) li: u32) {
    let r = wg.x;
    let a = amax[r];
    let pos = rows[r].pos;
    let half = HS / 2u;
    if (li < NH) {
        let o = r * QD + li * HS;
        var ss = 0li;
        for (var d = 0u; d < HS; d++) {
            let v = rescale(acc[r * AS + li * HS + d], mw[MO + li * HS + d], a);
            q[o + d] = v;
            ss = sat_add(ss, i64(v) * i64(v));
        }
        if (QKN) {
            let den = head_rms(ss);
            for (var d = 0u; d < HS; d++) {
                q[o + d] = sat32(div0(i64(q[o + d]) * i64(mw[QN + d]), den));
            }
        }
        for (var d = 0u; d < HS; d += 2u) {
            let at = (pos * half + d / 2u) * 2u;
            let cs = i64(rope[at]);
            let sn = i64(rope[at + 1u]);
            let q0 = i64(q[o + d]);
            let q1 = i64(q[o + d + 1u]);
            q[o + d] = sat32((q0 * cs - q1 * sn) >> 30u);
            q[o + d + 1u] = sat32((q0 * sn + q1 * cs) >> 30u);
        }
    } else if (li < NH + NKV) {
        let h = li - NH;
        let ko = r * 2u * KVD + h * HS;
        let vo = ko + KVD;
        var ss = 0li;
        for (var d = 0u; d < HS; d++) {
            let jk = QD + h * HS + d;
            let jv = QD + KVD + h * HS + d;
            let v = rescale(acc[r * AS + jk], mw[MO + jk], a);
            kv[ko + d] = v;
            ss = sat_add(ss, i64(v) * i64(v));
            kv[vo + d] = rescale(acc[r * AS + jv], mw[MO + jv], a);
        }
        if (QKN) {
            let den = head_rms(ss);
            for (var d = 0u; d < HS; d++) {
                kv[ko + d] = sat32(div0(i64(kv[ko + d]) * i64(mw[KN + d]), den));
            }
        }
        for (var d = 0u; d < HS; d += 2u) {
            let at = (pos * half + d / 2u) * 2u;
            let cs = i64(rope[at]);
            let sn = i64(rope[at + 1u]);
            let k0 = i64(kv[ko + d]);
            let k1 = i64(kv[ko + d + 1u]);
            kv[ko + d] = sat32((k0 * cs - k1 * sn) >> 30u);
            kv[ko + d + 1u] = sat32((k0 * sn + k1 * cs) >> 30u);
        }
    }
}
