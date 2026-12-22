//! The engine's int8 products. The model stores a matrix one input at a time (`k × n`: row `t`
//! holds the `n` weights input `t` feeds). The engine turns each one around once, when it starts,
//! so that row `j` holds the `k` weights output `j` reads. An output is then one dot product over
//! bytes that lie next to each other, which the compiler turns into the processor's dot-product
//! instructions, and the outputs are shared out among the cores.
//!
//! The sums are the ones `neuron_llm_core::matmul::Reference` makes, bit for bit. Every term is
//! an int8 times an int8, so at most 2^14 in size, and a row has fewer than 2^17 terms (see
//! `MAX_K`). No sum can pass what an int32 holds, and whole numbers that can't overflow add up to
//! the same total in any order: one row or a batch of them, one core or many.

use neuron_llm_core::{fixed::rd_i32, layout::MatView, matmul::MatMul};
use rayon::prelude::*;

/// The longest row a product may have: 131,071 terms of at most 2^14 stay below 2^31.
pub const MAX_K: usize = (1 << 17) - 1;

/// A matrix turned for the engine, and each output's multiplier (`MatView::m`).
pub struct Mat {
    /// `n` rows of `k` weights: row `j` is column `j` of the model's matrix.
    pub w: Vec<i8>,
    pub m: Vec<i32>,
    pub k: usize,
    pub n: usize,
}

impl Mat {
    /// The model's matrices `views`, all reading the same `k` inputs, as one matrix whose
    /// outputs are theirs in order (q, k and v together, say, so one pass reads them all).
    pub fn from_views(views: &[MatView]) -> Mat {
        let k = views[0].k;
        assert!(
            k >= 1 && k <= MAX_K && views.iter().all(|v| v.k == k),
            "every matrix reads the same inputs"
        );
        let n: usize = views.iter().map(|v| v.n).sum();
        let mut w = vec![0i8; n * k];
        let mut m = Vec::with_capacity(n);
        let mut j0 = 0;
        for v in views {
            transpose(v.w, k, v.n, &mut w[j0 * k..(j0 + v.n) * k]);
            m.extend((0..v.n).map(|j| rd_i32(v.m, j)));
            j0 += v.n;
        }
        Mat { w, m, k, n }
    }

    /// Bytes this matrix holds.
    pub fn bytes(&self) -> usize {
        self.w.len() + self.m.len() * 4
    }
}

/// `dst (n × k)` = `src (k × n)` turned, in square tiles, on every core.
fn transpose(src: &[i8], k: usize, n: usize, dst: &mut [i8]) {
    const T: usize = 64;
    assert!(src.len() >= k * n && dst.len() == k * n);
    dst.par_chunks_mut(T * k).enumerate().for_each(|(b, out)| {
        let (j0, rows) = (b * T, out.len() / k);
        for t0 in (0..k).step_by(T) {
            let tn = T.min(k - t0);
            for jj in 0..rows {
                let row = &mut out[jj * k + t0..jj * k + t0 + tn];
                for (tt, d) in row.iter_mut().enumerate() {
                    *d = src[(t0 + tt) * n + j0 + jj];
                }
            }
        }
    });
}

/// A pointer the threads of one product share. Each thread writes only its own outputs.
#[derive(Clone, Copy)]
struct Out(*mut i32);
unsafe impl Send for Out {}
unsafe impl Sync for Out {}

/// Outputs one thread computes at a time.
const COLS: usize = 64;
/// Below this many multiply-adds a product runs on the calling thread: sharing it out would
/// cost more than it saves.
const SERIAL: usize = 1 << 20;

/// `out[r·n + j] = Σ_t x[r·k + t] · mat.w[j·k + t]` for the first `rows` rows of `x`: the model's
/// int8 product for a batch of inputs, `out` in rows of `n`.
pub fn gemm(x: &[i8], rows: usize, mat: &Mat, out: &mut [i32]) {
    let (k, n) = (mat.k, mat.n);
    assert!(x.len() >= rows * k && out.len() >= rows * n && mat.w.len() == n * k);
    let x = &x[..rows * k];
    let o = Out(out.as_mut_ptr());
    let task = move |c: usize| {
        let o = o;
        let (j0, j1) = (c * COLS, ((c + 1) * COLS).min(n));
        let mut j = j0;
        while j + 4 <= j1 {
            let w = [
                &mat.w[j * k..(j + 1) * k],
                &mat.w[(j + 1) * k..(j + 2) * k],
                &mat.w[(j + 2) * k..(j + 3) * k],
                &mat.w[(j + 3) * k..(j + 4) * k],
            ];
            for r in 0..rows {
                let s = dot4(&x[r * k..(r + 1) * k], w);
                // SAFETY: r < rows and j + 3 < n, inside `out` (checked above); no other task
                // writes columns j0..j1.
                unsafe {
                    let p = o.0.add(r * n + j);
                    *p = s[0];
                    *p.add(1) = s[1];
                    *p.add(2) = s[2];
                    *p.add(3) = s[3];
                }
            }
            j += 4;
        }
        for j in j..j1 {
            let w = &mat.w[j * k..(j + 1) * k];
            for r in 0..rows {
                let s = dot(&x[r * k..(r + 1) * k], w);
                // SAFETY: as above.
                unsafe { *o.0.add(r * n + j) = s };
            }
        }
    };
    let tasks = n.div_ceil(COLS);
    if rows * n * k < SERIAL {
        (0..tasks).for_each(task);
    } else {
        (0..tasks).into_par_iter().for_each(task);
    }
}

#[inline(always)]
fn dot(a: &[i8], b: &[i8]) -> i32 {
    let b = &b[..a.len()];
    let mut s = 0i32;
    for i in 0..a.len() {
        s = s.wrapping_add(a[i] as i32 * b[i] as i32);
    }
    s
}

/// Four outputs for one input row: the row is read once for all four.
#[inline(always)]
fn dot4(a: &[i8], w: [&[i8]; 4]) -> [i32; 4] {
    let n = a.len();
    let (w0, w1, w2, w3) = (&w[0][..n], &w[1][..n], &w[2][..n], &w[3][..n]);
    let (mut s0, mut s1, mut s2, mut s3) = (0i32, 0i32, 0i32, 0i32);
    for i in 0..n {
        let x = a[i] as i32;
        s0 = s0.wrapping_add(x * w0[i] as i32);
        s1 = s1.wrapping_add(x * w1[i] as i32);
        s2 = s2.wrapping_add(x * w2[i] as i32);
        s3 = s3.wrapping_add(x * w3[i] as i32);
    }
    [s0, s1, s2, s3]
}

/// The kernel `attend_head` runs with here. Attention multiplies a query by the cached keys,
/// which the session stores turned (a row per dimension of the head, a column per position):
/// this computes only the positions attended, one row of keys at a time, so the inner loop runs
/// over neighbouring bytes. Same sums as `Reference`, for the reason above.
pub struct Host;

impl MatMul for Host {
    fn matmul(
        &mut self,
        a: &[i8],
        b: &[i8],
        m: usize,
        k: usize,
        n: usize,
        out: &mut [i32],
        col_sums: Option<&[u8]>,
    ) {
        neuron_llm_core::matmul::Reference.matmul(a, b, m, k, n, out, col_sums)
    }

    fn matmul_cols(
        &mut self,
        a: &[i8],
        b: &[i8],
        k: usize,
        stride: usize,
        cols: usize,
        out: &mut [i32],
        _: Option<&[u8]>,
    ) {
        assert!(
            k >= 1
                && a.len() >= k
                && cols <= stride
                && b.len() >= (k - 1) * stride + cols
                && out.len() >= cols
        );
        let out = &mut out[..cols];
        out.fill(0);
        for (t, &av) in a[..k].iter().enumerate() {
            let av = av as i32;
            for (o, &bv) in out.iter_mut().zip(&b[t * stride..t * stride + cols]) {
                *o = o.wrapping_add(av * bv as i32);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use neuron_llm_core::matmul::Reference;

    fn rnd(seed: &mut u64, len: usize) -> Vec<i8> {
        (0..len)
            .map(|_| {
                *seed = seed
                    .wrapping_mul(6364136223846793005)
                    .wrapping_add(1442695040888963407);
                (*seed >> 56) as i8
            })
            .collect()
    }

    /// The model's layout: `k × n` weights, `n` multipliers and `n` column sums, as bytes.
    fn view_bytes(seed: &mut u64, k: usize, n: usize) -> (Vec<i8>, Vec<u8>, Vec<u8>) {
        let w = rnd(seed, k * n);
        let m: Vec<u8> = (0..n as i32)
            .flat_map(|j| (j * 7919 - 3).to_le_bytes())
            .collect();
        let s = vec![0u8; n * 4];
        (w, m, s)
    }

    #[test]
    fn products_match_the_reference_loop() {
        let mut seed = 5;
        // Rows of 1 (a reply being written) and many (a question read in one pass); widths that
        // aren't multiples of 4 or of a thread's share; one product big enough to be shared out.
        for &(rows, k, n) in &[
            (1, 64, 64),
            (3, 17, 13),
            (1, 1, 1),
            (7, 100, 9),
            (70, 64, 130),
            (1, 4096, 1030),
            (5, 2560, 300),
            (2, 9728, 64),
        ] {
            let mut x = rnd(&mut seed, rows * k);
            let (mut w, m, s) = view_bytes(&mut seed, k, n);
            // The extremes: −128 · −128 at the start of a row.
            x[0] = -128;
            w[0] = -128;
            let view = MatView {
                w: &w,
                m: &m,
                s: &s,
                k,
                n,
            };
            let mat = Mat::from_views(&[view]);
            let mut want = vec![0i32; rows * n];
            Reference.matmul(&x, &w, rows, k, n, &mut want, None);
            let mut got = vec![0i32; rows * n];
            gemm(&x, rows, &mat, &mut got);
            assert_eq!(got, want, "{rows} × {k} × {n}");
            assert!((0..n).all(|j| mat.m[j] == j as i32 * 7919 - 3));
        }
    }

    #[test]
    fn matrices_side_by_side_give_each_its_own_outputs() {
        let mut seed = 9;
        let (k, rows) = (48, 4);
        let parts: Vec<_> = [16usize, 5, 27]
            .iter()
            .map(|&n| (n, view_bytes(&mut seed, k, n)))
            .collect();
        let views: Vec<MatView> = parts
            .iter()
            .map(|(n, (w, m, s))| MatView { w, m, s, k, n: *n })
            .collect();
        let mat = Mat::from_views(&views);
        let x = rnd(&mut seed, rows * k);
        let mut got = vec![0i32; rows * mat.n];
        gemm(&x, rows, &mat, &mut got);
        let mut j0 = 0;
        for (n, (w, _, _)) in &parts {
            let mut want = vec![0i32; rows * n];
            Reference.matmul(&x, w, rows, k, *n, &mut want, None);
            for r in 0..rows {
                assert_eq!(
                    &got[r * mat.n + j0..r * mat.n + j0 + n],
                    &want[r * n..(r + 1) * n]
                );
            }
            j0 += n;
        }
    }

    #[test]
    fn product_at_the_longest_row_is_exact() {
        // Every term at its largest: 131,071 × 2^14 is the biggest sum an int32 must hold.
        let k = MAX_K;
        for v in [-128i8, 127] {
            let x = vec![v; k];
            let w = vec![-128i8; k * 4];
            let m = vec![0u8; 16];
            let mat = Mat::from_views(&[MatView {
                w: &w,
                m: &m,
                s: &m,
                k,
                n: 4,
            }]);
            let mut got = vec![0i32; 4];
            gemm(&x, 1, &mat, &mut got);
            let want = v as i64 * -128 * k as i64;
            assert!(want.abs() < 1 << 31);
            assert!(got.iter().all(|&g| g as i64 == want), "{v}: {got:?}");
        }
    }

    #[test]
    fn attention_columns_match_the_reference_loop() {
        let mut seed = 21;
        for &(k, stride, cols) in &[
            (8, 256, 1),
            (8, 256, 200),
            (64, 2048, 1),
            (64, 2048, 2047),
            (128, 4096, 4096),
            (128, 40, 33),
        ] {
            let a = rnd(&mut seed, k);
            let b = rnd(&mut seed, k * stride);
            let mut want = vec![0; stride];
            Reference.matmul_cols(&a, &b, k, stride, cols, &mut want, None);
            let mut got = vec![0; stride];
            Host.matmul_cols(&a, &b, k, stride, cols, &mut got, None);
            assert_eq!(
                got[..cols],
                want[..cols],
                "k={k} stride={stride} cols={cols}"
            );
        }
    }
}
