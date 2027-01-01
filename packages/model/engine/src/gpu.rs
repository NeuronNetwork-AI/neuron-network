//! The model lane's engine on a GPU: milestone 2 of the model lane (docs/model-lane.md).
//!
//! Every step of a layer runs on the card, a round's layers in as few submissions as keep each
//! well under the time Windows allows a card's work (`PIECE_SECS`): the
//! norms, the rounding to int8, the products, q/k-norm and RoPE, writing keys and values into
//! the session caches, attention, SiLU and the residual adds. The processor only embeds the
//! round's tokens before and samples after. The kernels (`gpu/*.wgsl`) are `neuron-llm-core`'s
//! integer maths line for line, with 64-bit integers (wgpu's `SHADER_INT64`); every sum is of
//! whole numbers that can't overflow, so the order a card adds them in can't change a result,
//! and the check in `check.rs` holds the bytes to the Step path's.
//!
//! The session caches go to the card when a run starts and come back when it ends, in the
//! session buffer's own layout, so the bytes compared are the same ones the Step path writes.

use crate::pool::Room;
use neuron_llm_core::{
    fixed::{rd_i32, LOG2E_Q16},
    layout::{Config, MatView, Model, SessionLayout},
};
use rayon::prelude::*;
use std::{
    ops::Range,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Mutex,
    },
};
use wgpu::util::DeviceExt;

const PRELUDE: &str = include_str!("gpu/prelude.wgsl");

#[cfg(feature = "cuda")]
mod cuda;
mod path;
mod reach;
pub use path::Gpu;

/// A graphics card on this machine. Its index in [`cards`] is what [`crate::Engine::new_card`]
/// takes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Card {
    pub name: String,
    /// Where it sits on the machine's bus, when the driver says. It tells two cards of the same
    /// model apart.
    pub bus: String,
    pub driver: String,
    /// A card of its own, rather than graphics built into the processor.
    pub discrete: bool,
    /// Why the engine can't use it, if it can't.
    pub problem: Option<String>,
    /// Its own memory, when its driver says.
    pub memory: Option<CardMemory>,
}

/// A card's own memory, in bytes: all of it, and what is free for this program now when the
/// driver says (Vulkan's memory budget).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CardMemory {
    pub total: u64,
    pub free: Option<u64>,
}

/// The memory a card's driver reports: the largest heap of the card's own, and what is left of
/// this program's budget on it.
#[cfg(not(target_vendor = "apple"))]
fn memory_of(adapter: &wgpu::Adapter) -> Option<CardMemory> {
    use ash::vk;
    // SAFETY: the driver's handles are only read here, while `adapter` holds them.
    let hal = unsafe { adapter.as_hal::<wgpu::hal::api::Vulkan>() }?;
    let shared = hal.shared_instance();
    let (instance, device) = (shared.raw_instance(), hal.raw_physical_device());
    // SAFETY: `device` is a physical device of `instance`.
    let heaps = unsafe { instance.get_physical_device_memory_properties(device) };
    let own = (0..heaps.memory_heap_count as usize)
        .filter(|&i| {
            heaps.memory_heaps[i]
                .flags
                .contains(vk::MemoryHeapFlags::DEVICE_LOCAL)
        })
        .max_by_key(|&i| heaps.memory_heaps[i].size)?;
    let total = heaps.memory_heaps[own].size;
    // SAFETY: as above.
    let extensions = unsafe { instance.enumerate_device_extension_properties(device) };
    let has_budget = shared.instance_api_version() >= vk::API_VERSION_1_1
        && extensions.is_ok_and(|all| {
            all.iter()
                .any(|e| e.extension_name_as_c_str() == Ok(ash::ext::memory_budget::NAME))
        });
    let free = has_budget.then(|| {
        let mut budget = vk::PhysicalDeviceMemoryBudgetPropertiesEXT::default();
        let mut props = vk::PhysicalDeviceMemoryProperties2::default().push_next(&mut budget);
        // SAFETY: as above; the instance is Vulkan 1.1 or later.
        unsafe { instance.get_physical_device_memory_properties2(device, &mut props) };
        budget.heap_budget[own].saturating_sub(budget.heap_usage[own])
    });
    Some(CardMemory { total, free })
}

/// On a Mac the card shares the machine's memory, which the machine's own check covers.
#[cfg(target_vendor = "apple")]
fn memory_of(_: &wgpu::Adapter) -> Option<CardMemory> {
    None
}

impl std::fmt::Display for Card {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        write!(f, "{}", self.name)?;
        if !self.bus.is_empty() {
            write!(f, " at {}", self.bus)?;
        }
        if !self.driver.is_empty() {
            write!(f, " ({})", self.driver)?;
        }
        Ok(())
    }
}

/// The order the cards are listed in, and which are left out: cards of their own first, then by
/// where they sit on the bus, so the same machine lists them the same way each time. A card two
/// drivers offer (an AMD card can have two Vulkan drivers installed) is listed once, with a
/// driver the engine can use if there is one.
fn listed(cards: &[Card]) -> Vec<usize> {
    let mut order: Vec<usize> = (0..cards.len()).collect();
    order.sort_by_key(|&i| {
        (
            !cards[i].discrete,
            cards[i].bus.clone(),
            cards[i].problem.is_some(),
        )
    });
    let mut seen = std::collections::HashSet::new();
    order.retain(|&i| cards[i].bus.is_empty() || seen.insert(cards[i].bus.clone()));
    order
}

/// Which cards "all of them" means: every usable card of its own, or if there is none, every
/// usable one. Graphics built into a rig's processor would only slow the others down.
pub fn usable(cards: &[Card]) -> Vec<usize> {
    let ok = |discrete: bool| {
        (0..cards.len())
            .filter(|&i| cards[i].problem.is_none() && cards[i].discrete == discrete)
            .collect::<Vec<_>>()
    };
    let own = ok(true);
    if own.is_empty() {
        ok(false)
    } else {
        own
    }
}

fn counts_as_a_card(kind: wgpu::DeviceType) -> bool {
    kind != wgpu::DeviceType::Cpu || cfg!(feature = "pretend-card")
}

fn adapters() -> Vec<(wgpu::Adapter, Card)> {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
    let found: Vec<(wgpu::Adapter, Card)> = pollster::block_on(
        instance.enumerate_adapters(wgpu::Backends::METAL | wgpu::Backends::VULKAN),
    )
    .into_iter()
    .map(|a| (a.get_info(), a))
    .filter(|(info, _)| counts_as_a_card(info.device_type))
    .map(|(info, a)| {
        let problem = (!a.features().contains(wgpu::Features::SHADER_INT64))
            .then(|| "no 64-bit integers in shaders".to_string());
        let driver = format!("{} {}", info.driver, info.driver_info)
            .trim()
            .to_string();
        let memory = memory_of(&a);
        (
            a,
            Card {
                name: info.name,
                bus: info.device_pci_bus_id,
                driver,
                discrete: info.device_type == wgpu::DeviceType::DiscreteGpu,
                problem,
                memory,
            },
        )
    })
    .collect();
    let order = listed(&found.iter().map(|(_, c)| c.clone()).collect::<Vec<_>>());
    let mut found: Vec<Option<_>> = found.into_iter().map(Some).collect();
    order
        .into_iter()
        .map(|i| found[i].take().expect("each card is listed once"))
        .collect()
}

/// The graphics cards on this machine, each once, in an order that stays the same.
pub fn cards() -> Vec<Card> {
    #[cfg(feature = "cuda")]
    if cuda::is_taken() {
        return cuda::cards();
    }
    adapters().into_iter().map(|(_, c)| c).collect()
}

/// A row of a product's packed weights: its outputs, padded to whole groups of four words, which
/// the kernel reads one group at a time.
fn p4(n: usize) -> usize {
    n.next_multiple_of(4)
}

const TRS: [usize; 4] = [1, 2, 4, 8];
/// Outputs a product's workgroup takes at once: 256 threads, four each.
const GC: usize = 1024;
/// Words of inputs a product's workgroup holds at once (`CH` in gemm.wgsl).
const CH: usize = 64;
/// Workgroups a product should have at least, so that a card's cores all have work: below
/// this, the inputs are split into slices that add up.
const MIN_GROUPS: usize = 256;

/// How many slices a product of `n` outputs over `kw` words of inputs is split into, for
/// `tiles` tiles of rows.
fn split(n: usize, kw: usize, tiles: usize) -> usize {
    MIN_GROUPS
        .div_ceil(n.div_ceil(GC) * tiles)
        .clamp(1, (kw / CH).max(1))
}

/// One build of a product's kernel: its row tile and how many slices.
struct Variant {
    tr: usize,
    split: usize,
    pipe: wgpu::ComputePipeline,
}

/// A product's kernel in each row tile, and the kernel that zeroes its outputs first when the
/// slices add up.
struct Gemm {
    n: usize,
    kw: usize,
    v: Vec<Variant>,
    zero: wgpu::ComputePipeline,
}

impl Gemm {
    /// The build for a round of `rows`: the smallest tile that holds them, and as many slices
    /// as it takes to fill the card.
    fn pick(&self, rows: usize) -> &Variant {
        let tr = TRS
            .iter()
            .copied()
            .find(|&t| t >= rows)
            .unwrap_or(TRS[TRS.len() - 1]);
        let want = split(self.n, self.kw, rows.div_ceil(tr));
        self.v
            .iter()
            .filter(|v| v.tr == tr)
            .min_by_key(|v| v.split.abs_diff(want))
            .expect("a build for every tile")
    }

    /// Records the product for `rows` rows: zero the outputs if the slices add up, then the
    /// kernel. `go` sets a pipeline and a bind group and dispatches.
    fn run(
        &self,
        rows: usize,
        go: &mut dyn FnMut(&wgpu::ComputePipeline, &wgpu::BindGroup, [u32; 3]),
        zero: &wgpu::BindGroup,
        g: &wgpu::BindGroup,
    ) {
        let v = self.pick(rows);
        if v.split > 1 {
            go(
                &self.zero,
                zero,
                [self.n.div_ceil(256) as u32, rows as u32, 1],
            );
        }
        go(
            &v.pipe,
            g,
            [
                self.n.div_ceil(GC) as u32,
                rows.div_ceil(v.tr) as u32,
                v.split as u32,
            ],
        );
    }
}
/// The longest session the attention kernel's workgroup memory holds.
pub const MAX_SEQ: usize = 2048;
/// The widest head it holds.
pub const MAX_HEAD: usize = 128;

/// The model's shape, and where each piece sits in a layer's buffers.
#[derive(Clone, Copy)]
struct Dims {
    dim: usize,
    nh: usize,
    nkv: usize,
    vocab: usize,
    eps: u32,
    attn2: i32,
    qkn: bool,
    /// qa's row stride and acc's, in words.
    qw: usize,
    acs: usize,
    // Word offsets of the products in a layer's weight buffer.
    w_wo: usize,
    w_w13: usize,
    w_w2: usize,
    // Offsets in a layer's small buffer (i32): the products' multipliers, then the norms.
    m_wo: usize,
    m_w13: usize,
    m_w2: usize,
    n_att: usize,
    n_ffn: usize,
    n_q: usize,
    n_k: usize,
}

struct Pipes {
    norm_att: wgpu::ComputePipeline,
    norm_ffn: wgpu::ComputePipeline,
    norm_final: wgpu::ComputePipeline,
    quant_att: wgpu::ComputePipeline,
    gemm_qkv: Gemm,
    gemm_wo: Gemm,
    gemm_w13: Gemm,
    gemm_w2: Gemm,
    gemm_cls: Gemm,
    qkv: wgpu::ComputePipeline,
    kvw: wgpu::ComputePipeline,
    attn: wgpu::ComputePipeline,
    silu: wgpu::ComputePipeline,
    add_wo: wgpu::ComputePipeline,
    add_w2: wgpu::ComputePipeline,
    logits: wgpu::ComputePipeline,
}

struct Layouts {
    rows: wgpu::BindGroupLayout,
    gemm: wgpu::BindGroupLayout,
    qkv: wgpu::BindGroupLayout,
    kvw: wgpu::BindGroupLayout,
    attn: wgpu::BindGroupLayout,
    silu: wgpu::BindGroupLayout,
    add: wgpu::BindGroupLayout,
    logits: wgpu::BindGroupLayout,
    zero: wgpu::BindGroupLayout,
}

struct Bufs {
    rd: wgpu::Buffer,
    rows: wgpu::Buffer,
    x: wgpu::Buffer,
    qa: wgpu::Buffer,
    amax: wgpu::Buffer,
    acc: wgpu::Buffer,
    q: wgpu::Buffer,
    kv: wgpu::Buffer,
    att: wgpu::Buffer,
    rope: wgpu::Buffer,
    x_read: wgpu::Buffer,
    /// (rd, acc): what the zero kernels clear.
    zero_acc: wgpu::BindGroup,
}

/// One layer on the card: its weights, its multipliers and norms, its index, and the bind
/// groups that don't depend on the run's caches.
struct LayerGpu {
    lu: wgpu::Buffer,
    norm_att: wgpu::BindGroup,
    gemm_qkv: wgpu::BindGroup,
    qkv: wgpu::BindGroup,
    quant_att: wgpu::BindGroup,
    gemm_wo: wgpu::BindGroup,
    add_wo: wgpu::BindGroup,
    norm_ffn: wgpu::BindGroup,
    gemm_w13: wgpu::BindGroup,
    silu: wgpu::BindGroup,
    gemm_w2: wgpu::BindGroup,
    add_w2: wgpu::BindGroup,
}

/// The classifier's part of a run.
struct ClsRun {
    picks: usize,
    logits: wgpu::Buffer,
    logits_read: wgpu::Buffer,
    norm_final: wgpu::BindGroup,
    gemm_cls: wgpu::BindGroup,
    zero_logits: wgpu::BindGroup,
    rescale: wgpu::BindGroup,
}

/// A run's caches on the card: each session's cache, for the layers the card holds, at its own
/// offset in one buffer.
struct RunState {
    cache: wgpu::Buffer,
    /// Per session: where its cache starts on the card (bytes), and its length.
    at: Vec<(usize, usize)>,
    ms: Vec<usize>,
    kv_stride: Vec<usize>,
    kvw: Vec<wgpu::BindGroup>,
    attn: Vec<wgpu::BindGroup>,
    cls: Option<ClsRun>,
}

pub struct Wgpu {
    device: wgpu::Device,
    queue: wgpu::Queue,
    /// The adapter's name, for reports.
    pub name: String,
    d: Dims,
    max_rows: usize,
    p: Pipes,
    lay: Layouts,
    b: Bufs,
    /// The model's layers this card holds: all of them, or its share of a model split over
    /// several cards.
    share: Range<usize>,
    layers: Vec<LayerGpu>,
    /// The classifier's weights and multipliers, on the card that holds the last layer.
    cls: Option<(wgpu::Buffer, wgpu::Buffer)>,
    weight_bytes: usize,
    run: Mutex<Option<RunState>>,
    /// What this card's pieces of work took lately: (layers, classifier).
    pace: Mutex<(Pace, Pace)>,
    piece_secs: f64,
    pieces_sent: AtomicUsize,
}

const PIECE_SECS: f64 = 0.1;

/// What pieces of a card's work took lately, to size the next: for each power of two of rows,
/// the last piece's rows and its seconds for one unit of work (a layer, or the whole piece).
#[derive(Default)]
struct Pace(Vec<(usize, f64)>);

impl Pace {
    fn note(&mut self, rows: usize, secs: f64) {
        let at = rows.ilog2() as usize;
        if self.0.len() <= at {
            self.0.resize(at + 1, (0, 0.0));
        }
        self.0[at] = (rows, secs);
    }

    /// The seconds a unit of work on `rows` rows should take, from the nearest piece measured,
    /// in proportion to rows: the products and attention take time in proportion to them once
    /// a piece is long enough to matter. None before any piece is measured.
    fn guess(&self, rows: usize) -> Option<f64> {
        let at = rows.ilog2() as usize;
        let (m, secs) = self
            .0
            .iter()
            .enumerate()
            .filter(|(_, p)| p.0 > 0)
            .min_by_key(|&(i, _)| (i.abs_diff(at), i))?
            .1;
        Some(secs * rows as f64 / *m as f64)
    }
}

/// `total` units of work in as few pieces of at most `most` as it takes, of even size.
fn pieces(total: usize, most: usize) -> usize {
    total.div_ceil(total.div_ceil(most.clamp(1, total)))
}

#[derive(Clone, Copy)]
enum Kind {
    Uniform,
    Read,
    Write,
}

fn bgl(device: &wgpu::Device, kinds: &[Kind]) -> wgpu::BindGroupLayout {
    let entries: Vec<_> = kinds
        .iter()
        .enumerate()
        .map(|(i, k)| wgpu::BindGroupLayoutEntry {
            binding: i as u32,
            visibility: wgpu::ShaderStages::COMPUTE,
            ty: match k {
                Kind::Uniform => wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                Kind::Read => wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Storage { read_only: true },
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                Kind::Write => wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Storage { read_only: false },
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
            },
            count: None,
        })
        .collect();
    device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: None,
        entries: &entries,
    })
}

fn group(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    bufs: &[&wgpu::Buffer],
) -> wgpu::BindGroup {
    let entries: Vec<_> = bufs
        .iter()
        .enumerate()
        .map(|(i, b)| wgpu::BindGroupEntry {
            binding: i as u32,
            resource: b.as_entire_binding(),
        })
        .collect();
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: None,
        layout,
        entries: &entries,
    })
}

fn words(v: &[i32]) -> &[u8] {
    // SAFETY: i32 has no padding, and any bytes are valid u8.
    unsafe { std::slice::from_raw_parts(v.as_ptr() as *const u8, v.len() * 4) }
}

fn words_u(v: &[u32]) -> &[u8] {
    // SAFETY: as above.
    unsafe { std::slice::from_raw_parts(v.as_ptr() as *const u8, v.len() * 4) }
}

/// The views' weights k-major, four inputs to a word: word `w` of output `j` (the views' outputs
/// side by side) at `w·n + j`, so neighbouring outputs' words lie side by side.
fn pack(views: &[MatView], out: &mut Vec<u32>) {
    let k = views[0].k;
    let n: usize = views.iter().map(|v| v.n).sum();
    let kw = k.div_ceil(4);
    let start = out.len();
    out.resize(start + kw * p4(n), 0);
    out[start..]
        .par_chunks_mut(p4(n))
        .enumerate()
        .for_each(|(w, row)| {
            let mut j0 = 0;
            for v in views {
                for j in 0..v.n {
                    let mut word = 0u32;
                    for b in 0..4 {
                        let t = 4 * w + b;
                        if t < k {
                            word |= (v.w[t * v.n + j] as u8 as u32) << (8 * b);
                        }
                    }
                    row[j0 + j] = word;
                }
                j0 += v.n;
            }
        });
}

fn multipliers(views: &[MatView], out: &mut Vec<i32>) {
    for v in views {
        out.extend((0..v.n).map(|j| rd_i32(v.m, j)));
    }
}

fn i32s(b: &[u8]) -> Vec<i32> {
    (0..b.len() / 4).map(|i| rd_i32(b, i)).collect()
}

/// Bytes of weights a card holds for the layers in `share` of `model`, with the classifier's if
/// it holds the last: what [`Gpu::weight_bytes`] says once they are on it.
pub fn weight_bytes_of(model: &Model, share: Range<usize>) -> u64 {
    let c = model.cfg;
    let (dim, hid, hs) = (c.dim, c.hidden, c.head_size());
    let (kw_dim, kw_qd, kw_hid) = (dim.div_ceil(4), c.q_dim().div_ceil(4), hid.div_ceil(4));
    let nq = c.q_dim() + 2 * c.kv_dim();
    let words = kw_dim * p4(nq) + kw_qd * p4(dim) + kw_dim * p4(2 * hid) + kw_hid * p4(dim);
    let multipliers = nq + dim + 2 * hid + dim + 2 * dim + 2 * hs;
    let layer = (words + multipliers) * 4;
    let classifier = if share.end == c.n_layers {
        (kw_dim * p4(c.vocab) + c.vocab + dim) * 4
    } else {
        0
    };
    (share.len() * layer + classifier) as u64
}

/// Bytes a card needs for its share of `model`: the weights, the buffers a round of `max_rows`
/// positions works in, and one session at the model's whole context with the logits of
/// `max_rows` picks. More sessions at once take more, and a run that can't have it says so.
pub fn card_bytes(model: &Model, max_rows: usize, share: Range<usize>) -> u64 {
    let c = model.cfg;
    let (dim, hid, hs, qd, kvd) = (c.dim, c.hidden, c.head_size(), c.q_dim(), c.kv_dim());
    let nq = qd + 2 * kvd;
    let qw = dim.div_ceil(4).max(qd.div_ceil(4)).max(hid.div_ceil(4));
    let acs = nq.max(2 * hid).max(dim);
    let per_row = 16 + 2 * dim * 4 + qw * 4 + 4 + 2 * qd * 4 + 2 * kvd * 4 + acs * 4;
    let rope = c.seq_len * (hs / 2) * 8;
    let session = SessionLayout::new(&c, c.seq_len).map_or(0, |l| {
        { l.kv_block(share.start)..l.kv_block(share.end) }.len()
    });
    let logits = if share.end == c.n_layers {
        2 * max_rows * c.vocab * 4
    } else {
        0
    };
    weight_bytes_of(model, share) + (max_rows * per_row + rope + session + logits) as u64
}

/// What each card of `cards` needs for its share of `model` (see [`card_bytes`]), as one
/// copy split over them in order, and what each has free now.
pub fn room(model: &Model, max_rows: usize, cards: &[usize]) -> Vec<Room> {
    let c = model.cfg;
    let extra = (c.dim * c.vocab).div_ceil(model.lay.layer_stride.max(1));
    let listed = self::cards();
    let room_on = |(&card, share): (&usize, Range<usize>)| {
        let found = listed.get(card)?;
        Some(Room {
            card,
            name: found.name.clone(),
            needs: card_bytes(model, max_rows, share),
            free: found.memory.and_then(|m| m.free),
        })
    };
    let shares = shares(c.n_layers, extra, cards.len());
    cards.iter().zip(shares).filter_map(room_on).collect()
}

/// Whether each card of `cards` has room for its share of `model`: the reason if one hasn't.
pub fn room_for(model: &Model, max_rows: usize, cards: &[usize]) -> Result<(), String> {
    match room(model, max_rows, cards).iter().find_map(Room::short) {
        Some(short) => Err(short),
        None => Ok(()),
    }
}

/// How `n_layers` layers are split over `k` cards, in order: as even as they go, counting the
/// classifier on the last card as `extra` layers.
pub fn shares(n_layers: usize, extra: usize, k: usize) -> Vec<Range<usize>> {
    let k = k.clamp(1, n_layers);
    let mut start = 0;
    (0..k)
        .map(|i| {
            let left = n_layers - start;
            // At least one layer here, and at least one for each card after this.
            let take = if i + 1 == k {
                left
            } else {
                (left + extra).div_ceil(k - i).clamp(1, left - (k - 1 - i))
            };
            start += take;
            start - take..start
        })
        .collect()
}

fn dims(c: &Config) -> Result<Dims, String> {
    let (dim, hs, hid) = (c.dim, c.head_size(), c.hidden);
    let (qd, kvd) = (c.q_dim(), c.kv_dim());
    let (kw_dim, kw_qd, kw_hid) = (dim.div_ceil(4), qd.div_ceil(4), hid.div_ceil(4));
    let nq = qd + 2 * kvd;
    Ok(Dims {
        dim,
        nh: c.n_heads,
        nkv: c.n_kv_heads,
        vocab: c.vocab,
        eps: u32::try_from(c.eps()).map_err(|_| "epsilon over 32 bits".to_string())?,
        attn2: i32::try_from((c.attn_mult as i64 * LOG2E_Q16) >> 16)
            .map_err(|_| "attention scale over 32 bits".to_string())?,
        qkn: c.qk_norm(),
        qw: kw_dim.max(kw_qd).max(kw_hid),
        acs: nq.max(2 * hid).max(dim),
        w_wo: kw_dim * p4(nq),
        w_w13: kw_dim * p4(nq) + kw_qd * p4(dim),
        w_w2: kw_dim * p4(nq) + kw_qd * p4(dim) + kw_dim * p4(2 * hid),
        m_wo: nq,
        m_w13: nq + dim,
        m_w2: nq + dim + 2 * hid,
        n_att: nq + dim + 2 * hid + dim,
        n_ffn: nq + dim + 2 * hid + dim + dim,
        n_q: nq + dim + 2 * hid + dim + 2 * dim,
        n_k: nq + dim + 2 * hid + dim + 2 * dim + hs,
    })
}

fn layer_weights(model: &Model, l: usize, qkn: bool) -> (Vec<u32>, Vec<i32>) {
    let (lay, dim, hs) = (&model.lay, model.cfg.dim, model.cfg.head_size());
    let ll = lay.layer;
    let base = lay.layer_base(l);
    let mat = |m| model.mat(base, m);
    let products: [&[MatView]; 4] = [
        &[mat(ll.wq), mat(ll.wk), mat(ll.wv)],
        &[mat(ll.wo)],
        &[mat(ll.w1), mat(ll.w3)],
        &[mat(ll.w2)],
    ];
    let mut w = Vec::new();
    let mut m = Vec::new();
    for views in products {
        pack(views, &mut w);
        multipliers(views, &mut m);
    }
    m.extend(i32s(model.bytes(base + ll.rms_att, dim * 4)));
    m.extend(i32s(model.bytes(base + ll.rms_ffn, dim * 4)));
    if qkn {
        m.extend(i32s(model.bytes(base + ll.q_norm, hs * 4)));
        m.extend(i32s(model.bytes(base + ll.k_norm, hs * 4)));
    } else {
        m.extend(std::iter::repeat_n(0, 2 * hs));
    }
    (w, m)
}

fn classifier_weights(model: &Model) -> Result<(Vec<u32>, Vec<i32>), String> {
    let lay = &model.lay;
    let blocks: Vec<_> = (0..lay.n_emb)
        .map(|b| model.mat(0, lay.cls_block(b)))
        .collect();
    let mut cw = Vec::new();
    pack(&blocks, &mut cw);
    let mut cm = Vec::new();
    multipliers(&blocks, &mut cm);
    if cm.len() != model.cfg.vocab {
        return Err("the classifier's blocks don't cover the vocabulary".into());
    }
    cm.extend(i32s(model.bytes(lay.rms_final, model.cfg.dim * 4)));
    Ok((cw, cm))
}

impl Wgpu {
    /// The card, the kernels for this model's shape, and the weights of the layers in `share`
    /// uploaded, with the classifier's if it holds the last one. `card` is an index in
    /// [`cards`]; `None` takes the one the system prefers.
    pub fn new(
        model: &Model,
        max_rows: usize,
        card: Option<usize>,
        share: Range<usize>,
    ) -> Result<Wgpu, String> {
        let c = model.cfg;
        let lay = &model.lay;
        let (dim, hs, nh, nkv, hid, vocab) = (
            c.dim,
            c.head_size(),
            c.n_heads,
            c.n_kv_heads,
            c.hidden,
            c.vocab,
        );
        let (qd, kvd) = (c.q_dim(), c.kv_dim());
        let d = dims(&c)?;
        let adapter = match card {
            None => {
                let instance =
                    wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
                pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
                    power_preference: wgpu::PowerPreference::HighPerformance,
                    ..Default::default()
                }))
                .map_err(|e| format!("no GPU: {e}"))?
            }
            Some(i) => {
                let mut all = adapters();
                if i >= all.len() {
                    return Err(format!("no GPU {i}: this machine has {}", all.len()));
                }
                all.swap_remove(i).0
            }
        };
        if !adapter.features().contains(wgpu::Features::SHADER_INT64) {
            return Err(format!(
                "{} has no 64-bit integers in shaders",
                adapter.get_info().name
            ));
        }
        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
            required_features: wgpu::Features::SHADER_INT64,
            required_limits: adapter.limits(),
            ..Default::default()
        }))
        .map_err(|e| format!("GPU device: {e}"))?;
        let name = adapter.get_info().name;
        let limits = device.limits();
        reach::covers(
            &c,
            max_rows,
            reach::Reach {
                largest_buffer: limits
                    .max_buffer_size
                    .min(limits.max_storage_buffer_binding_size),
                most_groups: limits.max_compute_workgroups_per_dimension as u64,
            },
        )
        .map_err(|why| format!("{name}: {why}"))?;

        let (kw_dim, kw_qd, kw_hid) = (dim.div_ceil(4), qd.div_ceil(4), hid.div_ceil(4));
        let nq = qd + 2 * kvd;

        let lay_ = Layouts {
            rows: bgl(
                &device,
                &[
                    Kind::Uniform,
                    Kind::Read,
                    Kind::Read,
                    Kind::Write,
                    Kind::Write,
                ],
            ),
            gemm: bgl(
                &device,
                &[Kind::Uniform, Kind::Read, Kind::Read, Kind::Write],
            ),
            qkv: bgl(
                &device,
                &[
                    Kind::Uniform,
                    Kind::Read,
                    Kind::Read,
                    Kind::Read,
                    Kind::Read,
                    Kind::Read,
                    Kind::Write,
                    Kind::Write,
                ],
            ),
            kvw: bgl(
                &device,
                &[
                    Kind::Uniform,
                    Kind::Uniform,
                    Kind::Read,
                    Kind::Read,
                    Kind::Write,
                ],
            ),
            attn: bgl(
                &device,
                &[
                    Kind::Uniform,
                    Kind::Uniform,
                    Kind::Read,
                    Kind::Read,
                    Kind::Read,
                    Kind::Write,
                ],
            ),
            silu: bgl(
                &device,
                &[
                    Kind::Uniform,
                    Kind::Read,
                    Kind::Read,
                    Kind::Write,
                    Kind::Write,
                ],
            ),
            add: bgl(
                &device,
                &[
                    Kind::Uniform,
                    Kind::Read,
                    Kind::Read,
                    Kind::Read,
                    Kind::Write,
                ],
            ),
            logits: bgl(
                &device,
                &[Kind::Uniform, Kind::Read, Kind::Read, Kind::Write],
            ),
            zero: bgl(&device, &[Kind::Uniform, Kind::Write]),
        };
        let module = |name: &str, src: &str| -> Result<wgpu::ShaderModule, String> {
            let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
            let m = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some(name),
                source: wgpu::ShaderSource::Wgsl(format!("{PRELUDE}\n{src}").into()),
            });
            if pollster::block_on(scope.pop()).is_some() {
                let msgs: Vec<String> = pollster::block_on(m.get_compilation_info())
                    .messages
                    .iter()
                    .map(|c| c.message.clone())
                    .collect();
                return Err(format!("the kernel {name}: {}", msgs.join("; ")));
            }
            Ok(m)
        };
        let m_rows = module("rows", include_str!("gpu/rows.wgsl"))?;
        let m_gemm = module("gemm", include_str!("gpu/gemm.wgsl"))?;
        let m_qkv = module("qkv", include_str!("gpu/qkv.wgsl"))?;
        let m_kvw = module("kvw", include_str!("gpu/kvw.wgsl"))?;
        let m_attn = module("attn", include_str!("gpu/attn.wgsl"))?;
        let m_silu = module("silu", include_str!("gpu/silu.wgsl"))?;
        let m_add = module("addres", include_str!("gpu/addres.wgsl"))?;
        let m_logits = module("logits", include_str!("gpu/logits.wgsl"))?;
        let m_zero = module("zero", include_str!("gpu/zero.wgsl"))?;
        let pipe = |m: &wgpu::ShaderModule, l: &wgpu::BindGroupLayout, k: &[(&str, f64)]| {
            let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: None,
                bind_group_layouts: &[Some(l)],
                immediate_size: 0,
            });
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: None,
                layout: Some(&pl),
                module: m,
                entry_point: Some("main"),
                compilation_options: wgpu::PipelineCompilationOptions {
                    constants: k,
                    zero_initialize_workgroup_memory: false,
                },
                cache: None,
            })
        };
        let f = |v: usize| v as f64;
        let norm = |len: usize, nw: usize, norm: bool| {
            pipe(
                &m_rows,
                &lay_.rows,
                &[
                    ("LEN", f(len)),
                    ("SS", f(len)),
                    ("NORM", if norm { 1.0 } else { 0.0 }),
                    ("NW", f(nw)),
                    ("EPS", d.eps as f64),
                    ("QW", f(d.qw)),
                ],
            )
        };
        let gemm = |n: usize, kw: usize, wofs: usize, os: usize| {
            // Each tile with the slices one tile of rows wants; the largest tile also unsplit,
            // for rounds with enough rows to fill the card on their own.
            let mut builds: Vec<(usize, usize)> =
                TRS.iter().map(|&tr| (tr, split(n, kw, 1))).collect();
            builds.push((TRS[TRS.len() - 1], 1));
            builds.dedup();
            let v = builds
                .into_iter()
                .map(|(tr, sp)| Variant {
                    tr,
                    split: sp,
                    pipe: pipe(
                        &m_gemm,
                        &lay_.gemm,
                        &[
                            ("N", f(n)),
                            ("NS", f(p4(n) / 4)),
                            ("KW", f(kw)),
                            ("WOFS", f(wofs / 4)),
                            ("QW", f(d.qw)),
                            ("OS", f(os)),
                            ("SPLIT", f(sp)),
                            ("TR", f(tr)),
                        ],
                    ),
                })
                .collect();
            Gemm {
                n,
                kw,
                v,
                zero: pipe(&m_zero, &lay_.zero, &[("N", f(n)), ("OS", f(os))]),
            }
        };
        let add = |mo: usize| {
            pipe(
                &m_add,
                &lay_.add,
                &[("DIM", f(dim)), ("MO", f(mo)), ("AS", f(d.acs))],
            )
        };
        let p = Pipes {
            norm_att: norm(dim, d.n_att, true),
            norm_ffn: norm(dim, d.n_ffn, true),
            norm_final: norm(dim, vocab, true),
            quant_att: norm(qd, 0, false),
            gemm_qkv: gemm(nq, kw_dim, 0, d.acs),
            gemm_wo: gemm(dim, kw_qd, d.w_wo, d.acs),
            gemm_w13: gemm(2 * hid, kw_dim, d.w_w13, d.acs),
            gemm_w2: gemm(dim, kw_hid, d.w_w2, d.acs),
            gemm_cls: gemm(vocab, kw_dim, 0, vocab),
            qkv: pipe(
                &m_qkv,
                &lay_.qkv,
                &[
                    ("NH", f(nh)),
                    ("NKV", f(nkv)),
                    ("HS", f(hs)),
                    ("QD", f(qd)),
                    ("KVD", f(kvd)),
                    ("QKN", if d.qkn { 1.0 } else { 0.0 }),
                    ("EPS", d.eps as f64),
                    ("MO", 0.0),
                    ("QN", f(d.n_q)),
                    ("KN", f(d.n_k)),
                    ("AS", f(d.acs)),
                ],
            ),
            kvw: pipe(
                &m_kvw,
                &lay_.kvw,
                &[
                    ("NKV", f(nkv)),
                    ("HS", f(hs)),
                    ("KVD", f(kvd)),
                    ("ATTN2", d.attn2 as f64),
                ],
            ),
            attn: pipe(
                &m_attn,
                &lay_.attn,
                &[("NH", f(nh)), ("NKV", f(nkv)), ("HS", f(hs)), ("QD", f(qd))],
            ),
            silu: pipe(
                &m_silu,
                &lay_.silu,
                &[
                    ("HID", f(hid)),
                    ("MO", f(d.m_w13)),
                    ("AS", f(d.acs)),
                    ("QW", f(d.qw)),
                ],
            ),
            add_wo: add(d.m_wo),
            add_w2: add(d.m_w2),
            logits: pipe(&m_logits, &lay_.logits, &[("V", f(vocab))]),
        };

        // A card with too little memory says so here, instead of failing the first run.
        let memory = device.push_error_scope(wgpu::ErrorFilter::OutOfMemory);
        let storage = |bytes: usize, extra: wgpu::BufferUsages| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: None,
                size: bytes.max(16) as u64,
                usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST | extra,
                mapped_at_creation: false,
            })
        };
        let rope = i32s(model.bytes(lay.rope, c.seq_len * (hs / 2) * 8));
        let rd = device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: 16,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let acc = storage(max_rows * d.acs * 4, wgpu::BufferUsages::empty());
        let zero_acc = group(&device, &lay_.zero, &[&rd, &acc]);
        let b = Bufs {
            rows: storage(max_rows * 16, wgpu::BufferUsages::empty()),
            x: storage(max_rows * dim * 4, wgpu::BufferUsages::COPY_SRC),
            qa: storage(max_rows * d.qw * 4, wgpu::BufferUsages::empty()),
            amax: storage(max_rows * 4, wgpu::BufferUsages::empty()),
            q: storage(max_rows * qd * 4, wgpu::BufferUsages::empty()),
            kv: storage(max_rows * 2 * kvd * 4, wgpu::BufferUsages::empty()),
            att: storage(max_rows * qd * 4, wgpu::BufferUsages::empty()),
            rope: device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: None,
                contents: words(&rope),
                usage: wgpu::BufferUsages::STORAGE,
            }),
            x_read: device.create_buffer(&wgpu::BufferDescriptor {
                label: None,
                size: (max_rows * dim * 4) as u64,
                usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            }),
            rd,
            acc,
            zero_acc,
        };

        let mut weight_bytes = 0;
        let mut layers = Vec::with_capacity(share.len());
        for l in share.clone() {
            let (w, m) = layer_weights(model, l, d.qkn);
            debug_assert_eq!(w.len(), d.w_w2 + kw_hid * p4(dim));
            weight_bytes += w.len() * 4 + m.len() * 4;
            let wb = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: None,
                contents: words_u(&w),
                usage: wgpu::BufferUsages::STORAGE,
            });
            let mb = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: None,
                contents: words(&m),
                usage: wgpu::BufferUsages::STORAGE,
            });
            let lu = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: None,
                contents: words_u(&[(l - share.start) as u32, 0, 0, 0]),
                usage: wgpu::BufferUsages::UNIFORM,
            });
            // Each upload goes through a copy that's freed only once the queue has run it: let
            // it run after every layer, or a model's weights sit in memory twice until the end.
            queue.submit([]);
            device
                .poll(wgpu::PollType::wait_indefinitely())
                .map_err(|e| format!("uploading the weights: {e}"))?;
            layers.push(LayerGpu {
                norm_att: group(&device, &lay_.rows, &[&b.rd, &b.x, &mb, &b.qa, &b.amax]),
                gemm_qkv: group(&device, &lay_.gemm, &[&b.rd, &b.qa, &wb, &b.acc]),
                qkv: group(
                    &device,
                    &lay_.qkv,
                    &[&b.rd, &b.acc, &mb, &b.amax, &b.rope, &b.rows, &b.q, &b.kv],
                ),
                quant_att: group(&device, &lay_.rows, &[&b.rd, &b.att, &mb, &b.qa, &b.amax]),
                gemm_wo: group(&device, &lay_.gemm, &[&b.rd, &b.qa, &wb, &b.acc]),
                add_wo: group(&device, &lay_.add, &[&b.rd, &b.acc, &mb, &b.amax, &b.x]),
                norm_ffn: group(&device, &lay_.rows, &[&b.rd, &b.x, &mb, &b.qa, &b.amax]),
                gemm_w13: group(&device, &lay_.gemm, &[&b.rd, &b.qa, &wb, &b.acc]),
                silu: group(&device, &lay_.silu, &[&b.rd, &b.acc, &mb, &b.amax, &b.qa]),
                gemm_w2: group(&device, &lay_.gemm, &[&b.rd, &b.qa, &wb, &b.acc]),
                add_w2: group(&device, &lay_.add, &[&b.rd, &b.acc, &mb, &b.amax, &b.x]),
                lu,
            });
        }
        let mut cls = None;
        if share.end == c.n_layers {
            let (cw, cm) = classifier_weights(model)?;
            weight_bytes += cw.len() * 4 + cm.len() * 4;
            let cls_w = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: None,
                contents: words_u(&cw),
                usage: wgpu::BufferUsages::STORAGE,
            });
            let cls_m = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: None,
                contents: words(&cm),
                usage: wgpu::BufferUsages::STORAGE,
            });
            cls = Some((cls_w, cls_m));
        }
        if let Some(e) = pollster::block_on(memory.pop()) {
            return Err(format!(
                "{name} can't hold its share of this model ({:.1} GB of weights): {e}",
                weight_bytes as f64 / 1e9
            ));
        }
        Ok(Wgpu {
            device,
            queue,
            name,
            d,
            max_rows,
            p,
            lay: lay_,
            b,
            share,
            layers,
            cls,
            weight_bytes,
            run: Mutex::new(None),
            pace: Mutex::default(),
            piece_secs: PIECE_SECS,
            pieces_sent: AtomicUsize::new(0),
        })
    }

    /// Bytes of weights on the card.
    pub fn weight_bytes(&self) -> usize {
        self.weight_bytes
    }

    /// Takes the card away, as a card that fails does: every call after this panics. For the
    /// tests of what a pool does then.
    pub fn lose(&self) {
        self.device.destroy();
    }

    pub fn limit_pieces(&mut self, secs: f64) {
        self.piece_secs = secs;
    }

    pub fn pieces_sent(&self) -> usize {
        self.pieces_sent.load(Ordering::Relaxed)
    }

    fn send(&self, work: wgpu::CommandEncoder) {
        self.queue.submit([work.finish()]);
        self.pieces_sent.fetch_add(1, Ordering::Relaxed);
    }

    /// Where the caches of this card's layers are in a session of layout `l`.
    fn caches(&self, l: &SessionLayout) -> Range<usize> {
        l.kv_block(self.share.start)..l.kv_block(self.share.end)
    }

    /// The run's session caches to the card.
    pub fn begin(&self, sessions: &[&mut [u8]], lays: &[SessionLayout]) -> Result<(), String> {
        self.begin_empty(lays, sessions.len())?;
        let run = self.run.lock().unwrap();
        let rs = run.as_ref().expect("just begun");
        for (s, l) in lays.iter().enumerate() {
            self.queue
                .write_buffer(&rs.cache, rs.at[s].0 as u64, &sessions[s][self.caches(l)]);
        }
        Ok(())
    }

    /// Room on the card for caches of these layouts with nothing in them, and for the logits of
    /// `picks` rows at a time.
    pub fn begin_empty(&self, lays: &[SessionLayout], picks: usize) -> Result<(), String> {
        let mut at = Vec::with_capacity(lays.len());
        let mut off = 0usize;
        for l in lays {
            if l.max_seq > MAX_SEQ {
                return Err(format!(
                    "a session of {} positions: the GPU engine takes up to {MAX_SEQ}",
                    l.max_seq
                ));
            }
            let len = self.caches(l).len();
            at.push((off, len));
            off += len.next_multiple_of(256);
        }
        let limit = self.device.limits().max_storage_buffer_binding_size as usize;
        if off > limit {
            return Err(format!(
                "{off} bytes of caches: the card binds at most {limit}"
            ));
        }
        let memory = self.device.push_error_scope(wgpu::ErrorFilter::OutOfMemory);
        let cache = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: off.max(16) as u64,
            usage: wgpu::BufferUsages::STORAGE
                | wgpu::BufferUsages::COPY_DST
                | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        if pollster::block_on(memory.pop()).is_some() {
            return Err(format!(
                "{off} bytes of caches don't fit on {}: run fewer sessions at once",
                self.name
            ));
        }
        let b = &self.b;
        let kvw = self
            .layers
            .iter()
            .map(|lg| {
                group(
                    &self.device,
                    &self.lay.kvw,
                    &[&b.rd, &lg.lu, &b.rows, &b.kv, &cache],
                )
            })
            .collect();
        let attn = self
            .layers
            .iter()
            .map(|lg| {
                group(
                    &self.device,
                    &self.lay.attn,
                    &[&b.rd, &lg.lu, &b.rows, &b.q, &cache, &b.att],
                )
            })
            .collect();
        let cls = self.cls.as_ref().map(|(cls_w, cls_m)| {
            let picks = picks.min(self.max_rows).max(1);
            let lbytes = (picks * self.d.vocab * 4) as u64;
            let logits = self.device.create_buffer(&wgpu::BufferDescriptor {
                label: None,
                size: lbytes,
                usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
                mapped_at_creation: false,
            });
            let logits_read = self.device.create_buffer(&wgpu::BufferDescriptor {
                label: None,
                size: lbytes,
                usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            let norm_final = group(
                &self.device,
                &self.lay.rows,
                &[&b.rd, &b.x, cls_m, &b.qa, &b.amax],
            );
            let gemm_cls = group(
                &self.device,
                &self.lay.gemm,
                &[&b.rd, &b.qa, cls_w, &logits],
            );
            let rescale = group(
                &self.device,
                &self.lay.logits,
                &[&b.rd, cls_m, &b.amax, &logits],
            );
            let zero_logits = group(&self.device, &self.lay.zero, &[&b.rd, &logits]);
            ClsRun {
                picks,
                logits,
                logits_read,
                norm_final,
                gemm_cls,
                zero_logits,
                rescale,
            }
        });
        *self.run.lock().unwrap() = Some(RunState {
            cache,
            at,
            ms: lays.iter().map(|l| l.max_seq).collect(),
            kv_stride: lays.iter().map(|l| l.kv_stride).collect(),
            kvw,
            attn,
            cls,
        });
        Ok(())
    }

    /// Ends a run whose caches nobody needs.
    pub fn forget(&self) {
        self.run.lock().unwrap().take();
    }

    /// The run's caches back into the sessions.
    pub fn end(&self, sessions: &mut [&mut [u8]], lays: &[SessionLayout]) {
        let Some(rs) = self.run.lock().unwrap().take() else {
            return;
        };
        let size = rs.cache.size();
        let read = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut enc = self.device.create_command_encoder(&Default::default());
        enc.copy_buffer_to_buffer(&rs.cache, 0, &read, 0, size);
        self.queue.submit([enc.finish()]);
        self.map(&read, size as usize, |bytes| {
            for (s, l) in lays.iter().enumerate() {
                let (off, len) = rs.at[s];
                sessions[s][self.caches(l)].copy_from_slice(&bytes[off..off + len]);
            }
        });
    }

    fn map(&self, buf: &wgpu::Buffer, bytes: usize, f: impl FnOnce(&[u8])) {
        let slice = buf.slice(..bytes as u64);
        slice.map_async(wgpu::MapMode::Read, |r| r.expect("mapping a GPU buffer"));
        self.wait();
        f(&slice.get_mapped_range().expect("a mapped buffer"));
        buf.unmap();
    }

    fn read_i32(&self, buf: &wgpu::Buffer, n: usize) -> Vec<i32> {
        let mut out = vec![0i32; n];
        self.map(buf, n * 4, |bytes| {
            for (o, c) in out.iter_mut().zip(bytes.chunks_exact(4)) {
                *o = i32::from_le_bytes(c.try_into().unwrap());
            }
        });
        out
    }

    /// This card's layers for the round's rows: `x0` their embeddings, or what the card before
    /// it returned (`dim` each), `rows` their
    /// (session, position). Writes each row's keys and values into its session's cache on the
    /// card. Returns the residuals after the last of them.
    pub fn layers(&self, x0: &[i32], rows: &[(usize, usize)]) -> Vec<i32> {
        let d = self.d;
        let n = rows.len();
        assert!(n >= 1 && n <= self.max_rows && x0.len() == n * d.dim);
        let guard = self.run.lock().unwrap();
        let rs = guard.as_ref().expect("begin() before layers()");
        let info: Vec<u32> = rows
            .iter()
            .flat_map(|&(s, pos)| {
                [
                    rs.at[s].0 as u32,
                    pos as u32,
                    rs.ms[s] as u32,
                    rs.kv_stride[s] as u32,
                ]
            })
            .collect();
        self.queue
            .write_buffer(&self.b.rd, 0, words_u(&[n as u32, 0, 0, 0]));
        self.queue.write_buffer(&self.b.rows, 0, words_u(&info));
        self.queue.write_buffer(&self.b.x, 0, words(x0));
        // The layers go to the card in pieces short enough for any card, each waited on before
        // the next is sized; a round that fits in one piece is one submission.
        let total = self.layers.len();
        let mut done = 0;
        loop {
            let most = match self.pace.lock().unwrap().0.guess(n) {
                Some(secs) => (self.piece_secs / secs) as usize,
                None => 1,
            };
            let take = pieces(total - done, most);
            let t = std::time::Instant::now();
            let mut enc = self.record_layers(rs, n, done..done + take);
            done += take;
            let last = done == total;
            if last {
                let bytes = (n * d.dim * 4) as u64;
                enc.copy_buffer_to_buffer(&self.b.x, 0, &self.b.x_read, 0, bytes);
            }
            self.send(enc);
            let out = if last {
                self.read_i32(&self.b.x_read, n * d.dim)
            } else {
                self.wait();
                vec![]
            };
            let secs = t.elapsed().as_secs_f64();
            self.pace.lock().unwrap().0.note(n, secs / take as f64);
            if last {
                return out;
            }
        }
    }

    fn wait(&self) {
        self.device
            .poll(wgpu::PollType::wait_indefinitely())
            .expect("waiting for the GPU");
    }

    /// Records layers `ls` for a round of `n` rows.
    fn record_layers(&self, rs: &RunState, n: usize, ls: Range<usize>) -> wgpu::CommandEncoder {
        let d = self.d;
        let gx = |cols: usize| cols.div_ceil(256) as u32;
        let n32 = n as u32;
        let mut enc = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = enc.begin_compute_pass(&Default::default());
            let mut go = |p: &wgpu::ComputePipeline, g: &wgpu::BindGroup, [x, y, z]: [u32; 3]| {
                pass.set_pipeline(p);
                pass.set_bind_group(0, g, &[]);
                pass.dispatch_workgroups(x, y, z);
            };
            let p = &self.p;
            let zero = &self.b.zero_acc;
            for l in ls {
                let lg = &self.layers[l];
                go(&p.norm_att, &lg.norm_att, [n32, 1, 1]);
                p.gemm_qkv.run(n, &mut go, zero, &lg.gemm_qkv);
                go(&p.qkv, &lg.qkv, [n32, 1, 1]);
                go(&p.kvw, &rs.kvw[l], [(n * d.nkv).div_ceil(64) as u32, 1, 1]);
                go(&p.attn, &rs.attn[l], [d.nh as u32, n32, 1]);
                go(&p.quant_att, &lg.quant_att, [n32, 1, 1]);
                p.gemm_wo.run(n, &mut go, zero, &lg.gemm_wo);
                go(&p.add_wo, &lg.add_wo, [gx(d.dim), n32, 1]);
                go(&p.norm_ffn, &lg.norm_ffn, [n32, 1, 1]);
                p.gemm_w13.run(n, &mut go, zero, &lg.gemm_w13);
                go(&p.silu, &lg.silu, [n32, 1, 1]);
                p.gemm_w2.run(n, &mut go, zero, &lg.gemm_w2);
                go(&p.add_w2, &lg.add_w2, [gx(d.dim), n32, 1]);
            }
        }
        enc
    }

    /// The final norm and the classifier for `x` (`n` residuals of `dim`): the logits, back in
    /// Q16, `vocab` per row.
    pub fn logits(&self, x: &[i32], n: usize) -> Vec<i32> {
        let d = self.d;
        let guard = self.run.lock().unwrap();
        let rs = guard
            .as_ref()
            .and_then(|r| r.cls.as_ref())
            .expect("begin() before logits(), on the card with the classifier");
        let mut out = Vec::with_capacity(n * d.vocab);
        let mut done = 0;
        while done < n {
            // As many rows as fit in a piece, by what the nearest piece took, in whole tiles
            // of rows.
            let most = match self.pace.lock().unwrap().1.guess(rs.picks) {
                Some(secs) => (self.piece_secs / secs * rs.picks as f64) as usize,
                None => 1,
            };
            let tile = TRS[TRS.len() - 1];
            let most = if most > tile {
                most - most % tile
            } else {
                most
            };
            let m = pieces(n - done, most.min(rs.picks));
            let chunk = &x[done * d.dim..(done + m) * d.dim];
            done += m;
            let t = std::time::Instant::now();
            self.queue
                .write_buffer(&self.b.rd, 0, words_u(&[m as u32, 0, 0, 0]));
            self.queue.write_buffer(&self.b.x, 0, words(chunk));
            let mut enc = self.device.create_command_encoder(&Default::default());
            {
                let mut pass = enc.begin_compute_pass(&Default::default());
                let mut go =
                    |p: &wgpu::ComputePipeline, g: &wgpu::BindGroup, [x, y, z]: [u32; 3]| {
                        pass.set_pipeline(p);
                        pass.set_bind_group(0, g, &[]);
                        pass.dispatch_workgroups(x, y, z);
                    };
                go(&self.p.norm_final, &rs.norm_final, [m as u32, 1, 1]);
                self.p
                    .gemm_cls
                    .run(m, &mut go, &rs.zero_logits, &rs.gemm_cls);
                go(
                    &self.p.logits,
                    &rs.rescale,
                    [d.vocab.div_ceil(256) as u32, m as u32, 1],
                );
            }
            enc.copy_buffer_to_buffer(&rs.logits, 0, &rs.logits_read, 0, (m * d.vocab * 4) as u64);
            self.send(enc);
            let got = self.read_i32(&rs.logits_read, m * d.vocab);
            let secs = t.elapsed().as_secs_f64();
            self.pace.lock().unwrap().1.note(m, secs);
            out.extend(got);
        }
        out
    }
}

#[cfg(test)]
mod piece_limits;

#[cfg(test)]
mod tests {
    use super::*;

    fn card(name: &str, bus: &str, discrete: bool, ok: bool) -> Card {
        Card {
            name: name.into(),
            bus: bus.into(),
            driver: String::new(),
            discrete,
            problem: (!ok).then(|| "no".into()),
            memory: None,
        }
    }

    /// A rig as its drivers report it: built-in graphics first, one card offered by two drivers.
    #[test]
    fn cards_are_listed_once_in_a_steady_order() {
        let found = [
            card("built in", "0000:00:02.0", false, true),
            card("B", "0000:0b:00.0", true, false),
            card("C", "0000:0c:00.0", true, true),
            card("B", "0000:0b:00.0", true, true),
            card("A", "0000:0a:00.0", true, true),
        ];
        let order = listed(&found);
        assert_eq!(order, [4, 3, 2, 0]);
        let cards: Vec<Card> = order.iter().map(|&i| found[i].clone()).collect();
        assert_eq!(
            usable(&cards),
            [0, 1, 2],
            "every card of its own, and not the built-in one"
        );
        assert_eq!(
            usable(&cards[3..]),
            [0],
            "the built-in one when there is nothing else"
        );
        assert_eq!(usable(&[card("old", "", true, false)]), [0usize; 0]);
        // Without a bus address there is no telling two alike apart: both stay.
        assert_eq!(
            listed(&[card("A", "", true, true), card("A", "", true, true)]),
            [0, 1]
        );
    }

    #[test]
    fn work_goes_in_even_pieces_no_bigger_than_asked() {
        assert_eq!(pieces(36, 100), 36, "all of it when it fits");
        assert_eq!(
            pieces(36, 10),
            9,
            "four pieces of nine, not three of ten and six"
        );
        assert_eq!(pieces(36, 0), 1, "at least one unit a piece");
        assert_eq!(pieces(5, 2), 2);
        assert_eq!(pieces(1, 1), 1);
    }

    #[test]
    fn a_piece_is_sized_by_the_nearest_one_measured() {
        let mut pace = Pace::default();
        assert_eq!(pace.guess(16), None, "nothing measured yet");
        pace.note(16, 0.004);
        pace.note(256, 0.080);
        let near = |rows, want: f64| (pace.guess(rows).unwrap() - want).abs() < 1e-12;
        assert!(near(16, 0.004));
        assert!(near(20, 0.005), "in proportion to rows");
        assert!(near(200, 0.0625), "from the round of 256, the nearer");
        assert!(near(1, 0.004 / 16.0));
        pace.note(17, 0.006);
        assert!(
            (pace.guess(16).unwrap() - 0.006 * 16.0 / 17.0).abs() < 1e-12,
            "the latest of its size"
        );
    }

    #[test]
    fn every_layer_is_on_one_card() {
        for (n, extra, k) in [
            (5, 0, 1),
            (5, 1, 2),
            (5, 0, 5),
            (32, 4, 3),
            (64, 5, 2),
            (36, 4, 7),
            (4, 40, 3),
        ] {
            let s = shares(n, extra, k);
            assert_eq!((s.len(), s[0].start, s[k - 1].end), (k, 0, n));
            assert!(
                s.iter().all(|r| !r.is_empty()) && s.windows(2).all(|w| w[0].end == w[1].start),
                "{s:?}"
            );
        }
        // Qwen3-32B's shape over two cards: the last holds fewer layers, beside the classifier.
        assert_eq!(shares(64, 2, 2), [0..33, 33..64]);
    }
}
