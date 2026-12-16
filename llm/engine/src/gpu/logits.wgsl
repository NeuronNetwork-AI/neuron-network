// The classifier's outputs back to Q16 logits, in place. A thread per logit; rows along y.
override V: u32;

@group(0) @binding(0) var<uniform> rd: Round;
@group(0) @binding(1) var<storage, read> mc: array<i32>;
@group(0) @binding(2) var<storage, read> amax: array<i32>;
@group(0) @binding(3) var<storage, read_write> logits: array<i32>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) g: vec3<u32>) {
    let j = g.x;
    let r = g.y;
    if (j >= V || r >= rd.n) {
        return;
    }
    let o = r * V + j;
    logits[o] = rescale(logits[o], mc[j], amax[r]);
}
