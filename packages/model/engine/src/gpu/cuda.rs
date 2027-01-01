use super::{
    classifier_weights, dims, i32s, layer_weights, p4, pieces, reach, split, weight_bytes_of, Card,
    CardMemory, Dims, Pace, GC, MAX_SEQ, PIECE_SECS, TRS,
};
use cudarc::{
    driver::{
        result, sys, CudaContext, CudaFunction, CudaSlice, CudaStream, DriverError, LaunchConfig,
        PushKernelArg,
    },
    nvrtc::{compile_ptx_with_opts, CompileOptions, Ptx},
};
use neuron_llm_core::layout::{Model, SessionLayout};
use std::{
    ops::Range,
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc, Mutex, MutexGuard, OnceLock, PoisonError,
    },
    time::Instant,
};

const SOURCE: [&str; 10] = [
    include_str!("cuda/prelude.cu"),
    include_str!("cuda/rows.cu"),
    include_str!("cuda/gemm.cu"),
    include_str!("cuda/zero.cu"),
    include_str!("cuda/qkv.cu"),
    include_str!("cuda/kvw.cu"),
    include_str!("cuda/attn.cu"),
    include_str!("cuda/silu.cu"),
    include_str!("cuda/addres.cu"),
    include_str!("cuda/logits.cu"),
];

const LOWEST_ARCH: (i32, i32) = (6, 1);

const MOST_CACHE_BYTES: usize = u32::MAX as usize;

const REACH: reach::Reach = reach::Reach {
    largest_buffer: u64::MAX,
    most_groups: 65535,
};

fn held<T>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
    lock.lock().unwrap_or_else(PoisonError::into_inner)
}

pub(super) fn is_taken() -> bool {
    !ordinals().is_empty()
}

pub(super) fn cards() -> Vec<Card> {
    let driver = driver_version();
    ordinals().iter().map(|&o| card(o, &driver)).collect()
}

fn device_count() -> usize {
    let present = unsafe { sys::is_culib_present() };
    let counted = || result::init().and_then(|()| result::device::get_count());
    match present.then(counted) {
        Some(Ok(n)) => n.max(0) as usize,
        _ => 0,
    }
}

fn ordinals() -> &'static [usize] {
    static FOUND: OnceLock<Vec<usize>> = OnceLock::new();
    FOUND.get_or_init(|| {
        let mut found: Vec<(String, usize)> = (0..device_count()).map(|o| (bus_of(o), o)).collect();
        found.sort();
        found.into_iter().map(|(_, o)| o).collect()
    })
}

fn attribute(ordinal: usize, which: sys::CUdevice_attribute) -> Result<i32, DriverError> {
    let device = result::device::get(ordinal as i32)?;
    unsafe { result::device::get_attribute(device, which) }
}

fn bus_of(ordinal: usize) -> String {
    use sys::CUdevice_attribute_enum::*;
    let place = [
        CU_DEVICE_ATTRIBUTE_PCI_DOMAIN_ID,
        CU_DEVICE_ATTRIBUTE_PCI_BUS_ID,
        CU_DEVICE_ATTRIBUTE_PCI_DEVICE_ID,
    ]
    .map(|which| attribute(ordinal, which));
    match place {
        [Ok(domain), Ok(bus), Ok(device)] => format!("{domain:04x}:{bus:02x}:{device:02x}.0"),
        _ => String::new(),
    }
}

fn arch_of(ordinal: usize) -> Result<(i32, i32), String> {
    use sys::CUdevice_attribute_enum::*;
    let major = attribute(ordinal, CU_DEVICE_ATTRIBUTE_COMPUTE_CAPABILITY_MAJOR);
    let minor = attribute(ordinal, CU_DEVICE_ATTRIBUTE_COMPUTE_CAPABILITY_MINOR);
    major
        .and_then(|major| Ok((major, minor?)))
        .map_err(|e| format!("its compute capability is unknown: {e}"))
}

fn driver_version() -> String {
    let mut version = 0;
    let said = unsafe { sys::cuDriverGetVersion(&mut version) };
    if said != sys::CUresult::CUDA_SUCCESS {
        return "CUDA".into();
    }
    format!("CUDA {}.{}", version / 1000, version % 1000 / 10)
}

fn problem_of(ordinal: usize) -> Option<String> {
    let (major, minor) = match arch_of(ordinal) {
        Ok(arch) => arch,
        Err(why) => return Some(why),
    };
    if (major, minor) < LOWEST_ARCH {
        let (lowest_major, lowest_minor) = LOWEST_ARCH;
        return Some(format!(
            "compute capability {major}.{minor}: the int8 products need {lowest_major}.{lowest_minor} or later"
        ));
    }
    let has_nvrtc = unsafe { cudarc::nvrtc::sys::is_culib_present() };
    (!has_nvrtc).then(|| "no NVRTC library (libnvrtc) to build the kernels with".to_string())
}

fn memory_of(ordinal: usize) -> Option<CardMemory> {
    let (free, total) = context(ordinal).ok()?.mem_get_info().ok()?;
    Some(CardMemory {
        total: total as u64,
        free: Some(free as u64),
    })
}

fn card(ordinal: usize, driver: &str) -> Card {
    let name = result::device::get(ordinal as i32)
        .and_then(result::device::get_name)
        .unwrap_or_else(|_| format!("CUDA device {ordinal}"));
    let integrated = attribute(
        ordinal,
        sys::CUdevice_attribute::CU_DEVICE_ATTRIBUTE_INTEGRATED,
    )
    .is_ok_and(|said| said != 0);
    Card {
        name,
        bus: bus_of(ordinal),
        driver: driver.to_string(),
        discrete: !integrated,
        problem: problem_of(ordinal),
        memory: memory_of(ordinal),
    }
}

fn context(ordinal: usize) -> Result<Arc<CudaContext>, String> {
    static OPEN: Mutex<Vec<(usize, Arc<CudaContext>)>> = Mutex::new(Vec::new());
    let mut open = held(&OPEN);
    if let Some((_, ctx)) = open.iter().find(|(o, _)| *o == ordinal) {
        return Ok(ctx.clone());
    }
    let ctx = CudaContext::new(ordinal).map_err(|e| format!("CUDA device {ordinal}: {e}"))?;
    unsafe { ctx.disable_event_tracking() };
    open.push((ordinal, ctx.clone()));
    Ok(ctx)
}

fn compiled(arch: (i32, i32)) -> Result<String, String> {
    let (major, minor) = arch;
    let opts = CompileOptions {
        options: vec![format!("--gpu-architecture=compute_{major}{minor}")],
        name: Some("engine.cu".into()),
        ..Default::default()
    };
    compile_ptx_with_opts(SOURCE.concat(), opts)
        .map(|ptx| ptx.to_src())
        .map_err(|e| format!("building the CUDA kernels for compute {major}.{minor}: {e}"))
}

fn ptx_for(arch: (i32, i32)) -> Result<String, String> {
    static BUILT: Mutex<Vec<((i32, i32), String)>> = Mutex::new(Vec::new());
    let mut built = held(&BUILT);
    if let Some((_, ptx)) = built.iter().find(|(a, _)| *a == arch) {
        return Ok(ptx.clone());
    }
    let ptx = compiled(arch).or_else(|first| compiled(LOWEST_ARCH).map_err(|_| first))?;
    built.push((arch, ptx.clone()));
    Ok(ptx)
}

struct Kernels {
    rows: CudaFunction,
    gemm: [CudaFunction; 4],
    zero: CudaFunction,
    qkv: CudaFunction,
    kvw: CudaFunction,
    attn: CudaFunction,
    silu: CudaFunction,
    addres: CudaFunction,
    logits: CudaFunction,
}

impl Kernels {
    fn load(ctx: &Arc<CudaContext>, ptx: String) -> Result<Kernels, DriverError> {
        let module = ctx.load_module(Ptx::from_src(ptx))?;
        let f = |name: &str| module.load_function(name);
        Ok(Kernels {
            rows: f("rows")?,
            gemm: [f("gemm_1")?, f("gemm_2")?, f("gemm_4")?, f("gemm_8")?],
            zero: f("zero")?,
            qkv: f("qkv")?,
            kvw: f("kvw")?,
            attn: f("attn")?,
            silu: f("silu")?,
            addres: f("addres")?,
            logits: f("logits")?,
        })
    }
}

struct Product {
    n: usize,
    kw: usize,
    outputs: u32,
    stride: u32,
    words: u32,
    first: u32,
    out_stride: u32,
}

impl Product {
    fn new(n: usize, kw: usize, wofs: usize, os: usize) -> Product {
        Product {
            n,
            kw,
            outputs: n as u32,
            stride: (p4(n) / 4) as u32,
            words: kw as u32,
            first: (wofs / 4) as u32,
            out_stride: os as u32,
        }
    }
}

struct Products {
    qkv: Product,
    wo: Product,
    w13: Product,
    w2: Product,
    cls: Product,
}

struct Shape {
    dim: u32,
    nh: u32,
    nkv: u32,
    hs: u32,
    qd: u32,
    kvd: u32,
    hid: u32,
    vocab: u32,
    eps: u32,
    attn2: i32,
    qkn: u32,
    qw: u32,
    acs: u32,
    m_wo: u32,
    m_w13: u32,
    m_w2: u32,
    n_att: u32,
    n_ffn: u32,
    n_q: u32,
    n_k: u32,
}

impl Shape {
    fn new(model: &Model, d: &Dims) -> Shape {
        let c = model.cfg;
        let u = |v: usize| v as u32;
        Shape {
            dim: u(d.dim),
            nh: u(d.nh),
            nkv: u(d.nkv),
            hs: u(c.head_size()),
            qd: u(c.q_dim()),
            kvd: u(c.kv_dim()),
            hid: u(c.hidden),
            vocab: u(d.vocab),
            eps: d.eps,
            attn2: d.attn2,
            qkn: u32::from(d.qkn),
            qw: u(d.qw),
            acs: u(d.acs),
            m_wo: u(d.m_wo),
            m_w13: u(d.m_w13),
            m_w2: u(d.m_w2),
            n_att: u(d.n_att),
            n_ffn: u(d.n_ffn),
            n_q: u(d.n_q),
            n_k: u(d.n_k),
        }
    }
}

struct Bufs {
    rows: CudaSlice<u32>,
    x: CudaSlice<i32>,
    qa: CudaSlice<u32>,
    amax: CudaSlice<i32>,
    acc: CudaSlice<i32>,
    q: CudaSlice<i32>,
    kv: CudaSlice<i32>,
    att: CudaSlice<i32>,
    rope: CudaSlice<i32>,
}

struct LayerOnCard {
    at: u32,
    weights: CudaSlice<u32>,
    small: CudaSlice<i32>,
}

struct ClsRun {
    picks: usize,
    logits: CudaSlice<i32>,
}

struct RunState {
    cache: CudaSlice<u8>,
    at: Vec<(usize, usize)>,
    ms: Vec<usize>,
    kv_stride: Vec<usize>,
    cls: Option<ClsRun>,
}

struct Work {
    b: Bufs,
    run: Option<RunState>,
}

pub struct Cuda {
    pub name: String,
    stream: Arc<CudaStream>,
    k: Kernels,
    d: Dims,
    s: Shape,
    p: Products,
    max_rows: usize,
    share: Range<usize>,
    layers: Vec<LayerOnCard>,
    cls: Option<(CudaSlice<u32>, CudaSlice<i32>)>,
    weight_bytes: usize,
    work: Mutex<Work>,
    pace: Mutex<(Pace, Pace)>,
    piece_secs: f64,
    pieces_sent: AtomicUsize,
    lost: AtomicBool,
}

fn grid(x: usize, y: usize, z: usize, threads: u32) -> LaunchConfig {
    LaunchConfig {
        grid_dim: (x as u32, y as u32, z as u32),
        block_dim: (threads, 1, 1),
        shared_mem_bytes: 0,
    }
}

macro_rules! launch {
    ($card:expr, $kernel:expr, $config:expr; $($arg:expr),+ $(,)?) => {{
        let mut call = $card.stream.launch_builder($kernel);
        $(call.arg($arg);)+
        let sent = unsafe { call.launch($config) };
        $card.ok(sent.map(|_| ()));
    }};
}

impl Cuda {
    pub fn new(
        model: &Model,
        max_rows: usize,
        card: Option<usize>,
        share: Range<usize>,
    ) -> Result<Cuda, String> {
        let c = model.cfg;
        let d = dims(&c)?;
        let listed = ordinals();
        let index = card.unwrap_or(0);
        let &ordinal = listed
            .get(index)
            .ok_or_else(|| format!("no GPU {index}: this machine has {}", listed.len()))?;
        let found = self::card(ordinal, "");
        if let Some(why) = found.problem {
            return Err(format!("{}: {why}", found.name));
        }
        let name = found.name;
        reach::covers(&c, max_rows, REACH).map_err(|why| format!("{name}: {why}"))?;
        let ctx = context(ordinal)?;
        let ptx = ptx_for(arch_of(ordinal)?)?;
        let k = Kernels::load(&ctx, ptx).map_err(|e| format!("the kernels on {name}: {e}"))?;
        let stream = ctx.new_stream().map_err(|e| format!("{name}: {e}"))?;
        let short = |e: DriverError| {
            format!(
                "{name} can't hold its share of this model ({:.1} GB of weights): {e}",
                weight_bytes_of(model, share.clone()) as f64 / 1e9
            )
        };
        let s = Shape::new(model, &d);
        let (dim, hid, qd, kvd) = (c.dim, c.hidden, c.q_dim(), c.kv_dim());
        let (kw_dim, kw_qd, kw_hid) = (dim.div_ceil(4), qd.div_ceil(4), hid.div_ceil(4));
        let nq = qd + 2 * kvd;
        let p = Products {
            qkv: Product::new(nq, kw_dim, 0, d.acs),
            wo: Product::new(dim, kw_qd, d.w_wo, d.acs),
            w13: Product::new(2 * hid, kw_dim, d.w_w13, d.acs),
            w2: Product::new(dim, kw_hid, d.w_w2, d.acs),
            cls: Product::new(c.vocab, kw_dim, 0, c.vocab),
        };
        let zeros = |n: usize| stream.alloc_zeros::<i32>(n.max(4)).map_err(short);
        let words = |n: usize| stream.alloc_zeros::<u32>(n.max(4)).map_err(short);
        let rope = i32s(model.bytes(model.lay.rope, c.seq_len * (c.head_size() / 2) * 8));
        let b = Bufs {
            rows: words(max_rows * 4)?,
            x: zeros(max_rows * dim)?,
            qa: words(max_rows * d.qw)?,
            amax: zeros(max_rows)?,
            acc: zeros(max_rows * d.acs)?,
            q: zeros(max_rows * qd)?,
            kv: zeros(max_rows * 2 * kvd)?,
            att: zeros(max_rows * qd)?,
            rope: stream.clone_htod(&rope).map_err(short)?,
        };
        let mut weight_bytes = 0;
        let mut layers = Vec::with_capacity(share.len());
        for l in share.clone() {
            let (w, m) = layer_weights(model, l, d.qkn);
            weight_bytes += w.len() * 4 + m.len() * 4;
            layers.push(LayerOnCard {
                at: (l - share.start) as u32,
                weights: stream.clone_htod(&w).map_err(short)?,
                small: stream.clone_htod(&m).map_err(short)?,
            });
        }
        let mut cls = None;
        if share.end == c.n_layers {
            let (cw, cm) = classifier_weights(model)?;
            weight_bytes += cw.len() * 4 + cm.len() * 4;
            cls = Some((
                stream.clone_htod(&cw).map_err(short)?,
                stream.clone_htod(&cm).map_err(short)?,
            ));
        }
        stream.synchronize().map_err(short)?;
        Ok(Cuda {
            name,
            stream,
            k,
            d,
            s,
            p,
            max_rows,
            share,
            layers,
            cls,
            weight_bytes,
            work: Mutex::new(Work { b, run: None }),
            pace: Mutex::default(),
            piece_secs: PIECE_SECS,
            pieces_sent: AtomicUsize::new(0),
            lost: AtomicBool::new(false),
        })
    }

    pub fn weight_bytes(&self) -> usize {
        self.weight_bytes
    }

    pub fn lose(&self) {
        self.lost.store(true, Ordering::Relaxed);
    }

    pub fn limit_pieces(&mut self, secs: f64) {
        self.piece_secs = secs;
    }

    pub fn pieces_sent(&self) -> usize {
        self.pieces_sent.load(Ordering::Relaxed)
    }

    fn ok<T>(&self, said: Result<T, DriverError>) -> T {
        said.unwrap_or_else(|e| panic!("{}: {e}", self.name))
    }

    fn still_here(&self) {
        assert!(
            !self.lost.load(Ordering::Relaxed),
            "{} was taken away",
            self.name
        );
    }

    fn caches(&self, l: &SessionLayout) -> Range<usize> {
        l.kv_block(self.share.start)..l.kv_block(self.share.end)
    }

    pub fn begin(&self, sessions: &[&mut [u8]], lays: &[SessionLayout]) -> Result<(), String> {
        self.begin_empty(lays, sessions.len())?;
        let mut work = held(&self.work);
        let rs = work.run.as_mut().expect("just begun");
        for (s, l) in lays.iter().enumerate() {
            let (off, len) = rs.at[s];
            let mut place = rs.cache.slice_mut(off..off + len);
            self.ok(self
                .stream
                .memcpy_htod(&sessions[s][self.caches(l)], &mut place));
        }
        Ok(())
    }

    pub fn begin_empty(&self, lays: &[SessionLayout], picks: usize) -> Result<(), String> {
        self.still_here();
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
        if off > MOST_CACHE_BYTES {
            return Err(format!(
                "{off} bytes of caches: the card binds at most {MOST_CACHE_BYTES}"
            ));
        }
        let no_room = |_| {
            format!(
                "{off} bytes of caches don't fit on {}: run fewer sessions at once",
                self.name
            )
        };
        let cache = self
            .stream
            .alloc_zeros::<u8>(off.max(16))
            .map_err(no_room)?;
        let cls = match self.cls {
            None => None,
            Some(_) => {
                let picks = picks.min(self.max_rows).max(1);
                let logits = self
                    .stream
                    .alloc_zeros::<i32>(picks * self.d.vocab)
                    .map_err(no_room)?;
                Some(ClsRun { picks, logits })
            }
        };
        held(&self.work).run = Some(RunState {
            cache,
            at,
            ms: lays.iter().map(|l| l.max_seq).collect(),
            kv_stride: lays.iter().map(|l| l.kv_stride).collect(),
            cls,
        });
        Ok(())
    }

    pub fn forget(&self) {
        held(&self.work).run.take();
    }

    pub fn end(&self, sessions: &mut [&mut [u8]], lays: &[SessionLayout]) {
        let Some(rs) = held(&self.work).run.take() else {
            return;
        };
        self.still_here();
        let bytes = self.ok(self.stream.clone_dtoh(&rs.cache));
        for (s, l) in lays.iter().enumerate() {
            let (off, len) = rs.at[s];
            sessions[s][self.caches(l)].copy_from_slice(&bytes[off..off + len]);
        }
    }

    fn read(&self, from: &CudaSlice<i32>, n: usize) -> Vec<i32> {
        let got = self.ok(self.stream.clone_dtoh(&from.slice(0..n)));
        self.wait();
        got
    }

    fn wait(&self) {
        self.ok(self.stream.synchronize());
    }

    pub fn layers(&self, x0: &[i32], rows: &[(usize, usize)]) -> Vec<i32> {
        self.still_here();
        let n = rows.len();
        assert!(n >= 1 && n <= self.max_rows && x0.len() == n * self.d.dim);
        let mut work = held(&self.work);
        let Work { b, run } = &mut *work;
        let rs = run.as_ref().expect("begin() before layers()");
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
        self.ok(self.stream.memcpy_htod(&info, &mut b.rows));
        self.ok(self.stream.memcpy_htod(x0, &mut b.x));
        let total = self.layers.len();
        let mut done = 0;
        loop {
            let most = match held(&self.pace).0.guess(n) {
                Some(secs) => (self.piece_secs / secs) as usize,
                None => 1,
            };
            let take = pieces(total - done, most);
            let t = Instant::now();
            for layer in &self.layers[done..done + take] {
                self.layer(b, rs, n, layer);
            }
            self.pieces_sent.fetch_add(1, Ordering::Relaxed);
            done += take;
            let last = done == total;
            let out = if last {
                self.read(&b.x, n * self.d.dim)
            } else {
                self.wait();
                vec![]
            };
            held(&self.pace)
                .0
                .note(n, t.elapsed().as_secs_f64() / take as f64);
            if last {
                return out;
            }
        }
    }

    fn rows_kernel(
        &self,
        n: usize,
        src: &CudaSlice<i32>,
        small: &CudaSlice<i32>,
        b: &Bufs,
        len: &u32,
        norm: &u32,
        first_norm: &u32,
    ) {
        launch!(self, &self.k.rows, grid(n, 1, 1, 256);
            src, small, &b.qa, &b.amax, len, len, norm, first_norm, &self.s.eps, &self.s.qw);
    }

    fn product(
        &self,
        p: &Product,
        n: usize,
        inputs: &CudaSlice<u32>,
        weights: &CudaSlice<u32>,
        out: &CudaSlice<i32>,
    ) {
        let at = TRS.iter().position(|&t| t >= n).unwrap_or(TRS.len() - 1);
        let tr = TRS[at];
        let slices = split(p.n, p.kw, n.div_ceil(tr));
        let (rows, slices32) = (n as u32, slices as u32);
        if slices > 1 {
            launch!(self, &self.k.zero, grid(p.n.div_ceil(256), n, 1, 256);
                out, &rows, &p.outputs, &p.out_stride);
        }
        launch!(self, &self.k.gemm[at], grid(p.n.div_ceil(GC), n.div_ceil(tr), slices, 256);
            inputs, weights, out, &rows, &p.outputs, &p.stride, &p.words, &p.first,
            &self.s.qw, &p.out_stride, &slices32);
    }

    fn layer(&self, b: &Bufs, rs: &RunState, n: usize, layer: &LayerOnCard) {
        let (s, w, m) = (&self.s, &layer.weights, &layer.small);
        let rows = n as u32;
        let wide = s.dim.div_ceil(256) as usize;
        self.rows_kernel(n, &b.x, m, b, &s.dim, &1, &s.n_att);
        self.product(&self.p.qkv, n, &b.qa, w, &b.acc);
        launch!(self, &self.k.qkv, grid(n, 1, 1, 64);
            &b.acc, m, &b.amax, &b.rope, &b.rows, &b.q, &b.kv, &s.nh, &s.nkv, &s.hs, &s.qd,
            &s.kvd, &s.qkn, &s.eps, &0u32, &s.n_q, &s.n_k, &s.acs);
        launch!(self, &self.k.kvw, grid((n * self.d.nkv).div_ceil(64), 1, 1, 64);
            &b.rows, &b.kv, &rs.cache, &rows, &layer.at, &s.nkv, &s.hs, &s.kvd, &s.attn2);
        launch!(self, &self.k.attn, grid(self.d.nh, n, 1, 128);
            &b.rows, &b.q, &rs.cache, &b.att, &layer.at, &s.nh, &s.nkv, &s.hs, &s.qd);
        self.rows_kernel(n, &b.att, m, b, &s.qd, &0, &0);
        self.product(&self.p.wo, n, &b.qa, w, &b.acc);
        launch!(self, &self.k.addres, grid(wide, n, 1, 256);
            &b.acc, m, &b.amax, &b.x, &rows, &s.dim, &s.m_wo, &s.acs);
        self.rows_kernel(n, &b.x, m, b, &s.dim, &1, &s.n_ffn);
        self.product(&self.p.w13, n, &b.qa, w, &b.acc);
        launch!(self, &self.k.silu, grid(n, 1, 1, 256);
            &b.acc, m, &b.amax, &b.qa, &s.hid, &s.m_w13, &s.acs, &s.qw);
        self.product(&self.p.w2, n, &b.qa, w, &b.acc);
        launch!(self, &self.k.addres, grid(wide, n, 1, 256);
            &b.acc, m, &b.amax, &b.x, &rows, &s.dim, &s.m_w2, &s.acs);
    }

    pub fn logits(&self, x: &[i32], n: usize) -> Vec<i32> {
        self.still_here();
        let d = self.d;
        let (cls_w, cls_m) = self
            .cls
            .as_ref()
            .expect("logits() on the card with the classifier");
        let mut work = held(&self.work);
        let Work { b, run } = &mut *work;
        let rs = run
            .as_ref()
            .and_then(|r| r.cls.as_ref())
            .expect("begin() before logits(), on the card with the classifier");
        let mut out = Vec::with_capacity(n * d.vocab);
        let mut done = 0;
        while done < n {
            let most = match held(&self.pace).1.guess(rs.picks) {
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
            let t = Instant::now();
            self.ok(self.stream.memcpy_htod(chunk, &mut b.x));
            self.rows_kernel(m, &b.x, cls_m, b, &self.s.dim, &1, &self.s.vocab);
            self.product(&self.p.cls, m, &b.qa, cls_w, &rs.logits);
            let picked = m as u32;
            launch!(self, &self.k.logits, grid(d.vocab.div_ceil(256), m, 1, 256);
                cls_m, &b.amax, &rs.logits, &picked, &self.s.vocab);
            self.pieces_sent.fetch_add(1, Ordering::Relaxed);
            let got = self.read(&rs.logits, m * d.vocab);
            held(&self.pace).1.note(m, t.elapsed().as_secs_f64());
            out.extend(got);
        }
        out
    }
}
