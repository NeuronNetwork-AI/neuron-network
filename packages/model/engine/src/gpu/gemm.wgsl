// out[r·OS + j] = Σ_w dot4(qa[r·QW + w], w[WOFS + w·N + j]) for the round's rows: the int8
// product, the weights k-major four to a word. A workgroup takes 1024 outputs (each thread four
// neighbours, read as one group, so neighbouring threads read neighbouring groups), TR rows, and
// one of SPLIT slices of the inputs; the rows' inputs pass through workgroup memory CH words at
// a time, and each input word read there serves four products. With SPLIT > 1 the slices add
// their sums into `out` (zeroed first): whole numbers add up to the same total in any order.
override N: u32;
// The weights' row stride and the product's first weights, in groups of four words: each row
// is padded to whole groups.
override NS: u32;
override KW: u32;
override WOFS: u32;
override QW: u32;
override OS: u32;
override SPLIT: u32;
// Rows per workgroup: a fixed number per pipeline (1 to 16), so the loops over rows have a fixed
// length and the sums stay in registers. Rows past the round's are summed and never written.
override TR: u32;

const CH: u32 = 64u;

@group(0) @binding(0) var<uniform> rd: Round;
@group(0) @binding(1) var<storage, read> qa: array<u32>;
@group(0) @binding(2) var<storage, read> w: array<vec4<u32>>;
@group(0) @binding(3) var<storage, read_write> out: array<atomic<i32>>;

var<workgroup> xs: array<u32, 1024>;

// One call site for the built-in: wgpu's Metal translation names the unpacked argument after the
// value, and four calls on one value in the same block declare that name four times.
fn dot4(a: u32, b: u32) -> i32 {
    return dot4I8Packed(a, b);
}

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_index) li: u32) {
    let j4 = wg.x * 256u + li;
    let j = j4 * 4u;
    let r0 = wg.y * TR;
    let nr = min(TR, rd.n - r0);
    let per = ((KW + SPLIT - 1u) / SPLIT + CH - 1u) / CH * CH;
    let k0 = wg.z * per;
    let k1 = min(KW, k0 + per);
    var acc: array<vec4<i32>, 16>;
    for (var w0 = k0; w0 < k1; w0 += CH) {
        let cw = min(CH, k1 - w0);
        for (var i = li; i < TR * CH; i += 256u) {
            let rr = i / CH;
            let ww = i % CH;
            if (rr < nr && ww < cw) {
                xs[i] = qa[(r0 + rr) * QW + w0 + ww];
            }
        }
        workgroupBarrier();
        if (j < N) {
            for (var ww = 0u; ww < cw; ww++) {
                let wv = w[WOFS + (w0 + ww) * NS + j4];
                for (var rr = 0u; rr < TR; rr++) {
                    let xv = xs[rr * CH + ww];
                    acc[rr] += vec4<i32>(dot4(xv, wv.x), dot4(xv, wv.y), dot4(xv, wv.z), dot4(xv, wv.w));
                }
            }
        }
        workgroupBarrier();
    }
    for (var rr = 0u; rr < nr; rr++) {
        for (var c = 0u; c < 4u; c++) {
            if (j + c < N) {
                let o = (r0 + rr) * OS + j + c;
                if (SPLIT == 1u) {
                    atomicStore(&out[o], acc[rr][c]);
                } else {
                    atomicAdd(&out[o], acc[rr][c]);
                }
            }
        }
    }
}
