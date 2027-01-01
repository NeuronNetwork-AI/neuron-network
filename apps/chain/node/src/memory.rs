use {
    neuron_llm_core::layout::{Model, Rules, MODEL_HEADER},
    neuron_llm_engine::{
        pool::{self, Place, Room},
        Options,
    },
    solana_pubkey::Pubkey,
};

#[cfg(target_os = "linux")]
fn meminfo(field: &str) -> Option<u64> {
    let info = std::fs::read_to_string("/proc/meminfo").ok()?;
    let line = info.lines().find(|l| l.starts_with(field))?;
    let kb: u64 = line.split_whitespace().nth(1)?.parse().ok()?;
    Some(kb * 1024)
}

/// Bytes of memory this machine can give now without swapping. `None` when it can't be told
/// (a Mac, whose cards share the machine's memory anyway), and then a model is let try.
#[cfg(target_os = "linux")]
pub fn free() -> Option<u64> {
    meminfo("MemAvailable:")
}

/// Bytes of memory this machine has in all. `None` when it can't be told. Only a Mac's is sent
/// to a node, as the memory its cards share.
#[cfg(target_os = "linux")]
pub fn total() -> Option<u64> {
    meminfo("MemTotal:")
}

#[cfg(windows)]
#[repr(C)]
struct MemoryStatusEx {
    length: u32,
    memory_load: u32,
    total_phys: u64,
    avail_phys: u64,
    total_page_file: u64,
    avail_page_file: u64,
    total_virtual: u64,
    avail_virtual: u64,
    avail_extended_virtual: u64,
}

#[cfg(windows)]
fn memory_status() -> Option<MemoryStatusEx> {
    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalMemoryStatusEx(status: *mut MemoryStatusEx) -> i32;
    }
    let mut status = MemoryStatusEx {
        length: std::mem::size_of::<MemoryStatusEx>() as u32,
        memory_load: 0,
        total_phys: 0,
        avail_phys: 0,
        total_page_file: 0,
        avail_page_file: 0,
        total_virtual: 0,
        avail_virtual: 0,
        avail_extended_virtual: 0,
    };
    // SAFETY: `status` is the struct the call fills, with its length set as it asks.
    let filled = unsafe { GlobalMemoryStatusEx(&mut status) } != 0;
    filled.then_some(status)
}

#[cfg(windows)]
pub fn free() -> Option<u64> {
    memory_status().map(|status| status.avail_phys)
}

#[cfg(windows)]
pub fn total() -> Option<u64> {
    memory_status().map(|status| status.total_phys)
}

#[cfg(target_vendor = "apple")]
pub fn total() -> Option<u64> {
    let mut bytes: u64 = 0;
    let mut length = std::mem::size_of::<u64>();
    // SAFETY: `hw.memsize` is a 64-bit number, and `bytes` and `length` are a 64-bit number and
    // its size, as the call asks; nothing is written to the system.
    let read = unsafe {
        libc::sysctlbyname(
            c"hw.memsize".as_ptr(),
            (&raw mut bytes).cast(),
            &mut length,
            std::ptr::null_mut(),
            0,
        )
    } == 0;
    (read && bytes > 0).then_some(bytes)
}

#[cfg(not(any(target_os = "linux", windows)))]
pub fn free() -> Option<u64> {
    None
}

#[cfg(not(any(target_os = "linux", windows, target_vendor = "apple")))]
pub fn total() -> Option<u64> {
    None
}

/// The memory of the cards a machine writes on, as it tells its node for the Operators page.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CardsMemory {
    pub bytes: u64,
    pub shared: bool,
}

/// Whether this machine's cards share its memory rather than have their own: a Mac's do.
pub const SHARES_MACHINE_MEMORY: bool = cfg!(target_vendor = "apple");

/// The memory of the cards a machine writes on, given each card's own memory as its driver says
/// (`own`, one for each card) and the machine's: the cards' own added up, or the machine's,
/// marked shared, where the cards share it. `None` without cards, where a card's driver doesn't
/// say, or where the machine's memory can't be told.
pub fn of_cards(
    own: &[Option<u64>],
    machine: Option<u64>,
    shares_machine_memory: bool,
) -> Option<CardsMemory> {
    if own.is_empty() {
        return None;
    }
    if shares_machine_memory {
        return machine.map(|bytes| CardsMemory {
            bytes,
            shared: true,
        });
    }
    let bytes = own.iter().copied().sum::<Option<u64>>()?;
    Some(CardsMemory {
        bytes,
        shared: false,
    })
}

/// What a model needs here, and what this machine has.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Needs {
    pub memory: u64,
    pub free_memory: Option<u64>,
    /// For each copy the lane's cards make, what each of its cards needs and has.
    pub copies: Vec<Vec<Room>>,
}

pub fn needs(
    length: u64,
    header: Option<&[u8]>,
    places: &[Place],
    options: Options,
    free_memory: Option<u64>,
) -> Needs {
    let model = header.filter(|h| h.len() >= MODEL_HEADER).and_then(|h| {
        Model::parse_present_for(
            vec![(0, &h[..MODEL_HEADER])],
            length as usize,
            Rules::Bigger,
        )
        .ok()
    });
    let turned = model.as_ref().map_or(0, |model| {
        let on_place = |place| pool::machine_memory(model, place);
        places.iter().map(on_place).sum()
    });
    let copies = model.map_or_else(Vec::new, |model| {
        places
            .iter()
            .map(|place| pool::room(&model, options, place))
            .filter(|cards| !cards.is_empty())
            .collect()
    });
    Needs {
        memory: length + turned,
        free_memory,
        copies,
    }
}

/// The first bytes of a model's file, which say its shape, when the file is there.
pub fn header_of(file: &std::path::Path) -> Option<Vec<u8>> {
    use std::io::Read;
    let mut header = vec![0; MODEL_HEADER];
    std::fs::File::open(file)
        .and_then(|mut f| f.read_exact(&mut header))
        .ok()?;
    Some(header)
}

pub fn gb(bytes: u64) -> String {
    format!("{:.1} GB", bytes as f64 / 1e9)
}

impl Needs {
    pub fn beside(mut self, promised: &[Needs]) -> Needs {
        let memory = promised.iter().map(|other| other.memory).sum();
        self.free_memory = self.free_memory.map(|free| free.saturating_sub(memory));
        for room in self.copies.iter_mut().flatten() {
            let others = promised
                .iter()
                .flat_map(|other| other.copies.iter().flatten());
            let on_its_card = others.filter(|other| other.card == room.card);
            let taken = on_its_card.map(|other| other.needs).sum();
            room.free = room.free.map(|free| free.saturating_sub(taken));
        }
        self
    }

    /// Why model `model` isn't offered here, if it isn't: too little memory, or no copy whose
    /// cards all have room for it.
    pub fn short(&self, model: &Pubkey) -> Option<String> {
        self.lacks(model)
            .map(|why| format!("{why}; it isn't offered"))
    }

    /// What this machine lacks for model `model`, if anything: free memory, or a copy whose
    /// cards all have room for it.
    pub fn lacks(&self, model: &Pubkey) -> Option<String> {
        if let Some(free) = self.free_memory.filter(|&free| free < self.memory) {
            return Some(format!(
                "model {model} needs {} of free memory to load, and this machine has {} free",
                gb(self.memory),
                gb(free)
            ));
        }
        let fits = |cards: &Vec<Room>| cards.iter().all(Room::fits);
        if self.copies.is_empty() || self.copies.iter().any(fits) {
            return None;
        }
        let first = self.copies.iter().flatten().find_map(Room::short)?;
        Some(format!("model {model} doesn't fit: {first}"))
    }

    /// What `--list-models` says of it: one line for the memory, and one for each card.
    pub fn lines(&self) -> Vec<String> {
        let fits = |yes: bool| if yes { "fits" } else { "doesn't fit" };
        let memory = match self.free_memory {
            Some(free) => format!(
                "memory: needs {}, {} free: {}",
                gb(self.memory),
                gb(free),
                fits(free >= self.memory)
            ),
            None => format!("memory: needs {}", gb(self.memory)),
        };
        let cards = self.copies.iter().flatten().map(|room| {
            let free = room.free.map_or("its free memory unknown".into(), |free| {
                format!("{} free", gb(free))
            });
            format!(
                "card {} ({}): needs {}, {free}: {}",
                room.card,
                room.name,
                gb(room.needs),
                fits(room.fits())
            )
        });
        std::iter::once(memory).chain(cards).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn room(card: usize, needs: u64, free: u64) -> Room {
        Room {
            card,
            name: "A".into(),
            needs,
            free: Some(free),
        }
    }

    #[test]
    fn a_model_bigger_than_the_free_memory_is_left_out_with_both_numbers() {
        let model = Pubkey::new_unique();
        let needs = Needs {
            memory: 4_035_800_000,
            free_memory: Some(2_500_000_000),
            copies: vec![],
        };
        assert_eq!(
            needs.short(&model),
            Some(format!("model {model} needs 4.0 GB of free memory to load, and this machine has 2.5 GB free; it isn't offered"))
        );
        // A chain checker says the same, without the writer's words.
        assert_eq!(
            needs.lacks(&model),
            Some(format!("model {model} needs 4.0 GB of free memory to load, and this machine has 2.5 GB free"))
        );
        assert_eq!(
            needs.lines(),
            ["memory: needs 4.0 GB, 2.5 GB free: doesn't fit"]
        );
        let unknown = Needs {
            free_memory: None,
            ..needs
        };
        assert_eq!(unknown.short(&model), None);
    }

    #[test]
    fn a_model_is_left_out_only_when_no_copy_has_room_on_all_its_cards() {
        let model = Pubkey::new_unique();
        let short = |copies: Vec<Vec<Room>>| {
            Needs {
                memory: 1,
                free_memory: Some(2),
                copies,
            }
            .short(&model)
        };
        let full = room(2, 4_400_000_000, 3_100_000_000);
        assert_eq!(
            short(vec![vec![full.clone()]]),
            Some(format!("model {model} doesn't fit: it needs 4.4 GB free on card 2 (A), and that card has 3.1 GB free; it isn't offered"))
        );
        assert_eq!(short(vec![vec![full.clone()], vec![room(0, 1, 2)]]), None);
        assert_eq!(short(vec![]), None);
        assert_eq!(
            Needs {
                memory: 1,
                free_memory: None,
                copies: vec![vec![full]],
            }
            .lines(),
            [
                "memory: needs 0.0 GB",
                "card 2 (A): needs 4.4 GB, 3.1 GB free: doesn't fit"
            ]
        );
    }

    #[test]
    fn what_is_promised_to_other_models_is_taken_off_the_memory_and_off_the_same_card() {
        let on = |card, memory, needs, free| Needs {
            memory,
            free_memory: Some(100),
            copies: vec![vec![room(card, needs, free)]],
        };

        let left = on(1, 5, 7, 50).beside(&[on(1, 30, 20, 50), on(2, 10, 40, 50)]);

        assert_eq!(
            left,
            Needs {
                free_memory: Some(60),
                ..on(1, 5, 7, 30)
            }
        );
    }

    #[test]
    fn this_machine_says_how_much_memory_it_has_free() {
        if cfg!(any(target_os = "linux", windows)) {
            assert!(free().is_some_and(|free| free > 0));
        }
    }

    #[test]
    fn this_machine_says_how_much_memory_it_has_in_all() {
        if cfg!(any(target_os = "linux", windows, target_vendor = "apple")) {
            assert!(total().is_some_and(|total| total > 0));
        }
        if cfg!(any(target_os = "linux", windows)) {
            assert!(total() >= free());
        }
    }

    #[test]
    fn the_cards_memory_is_their_own_summed_or_the_machines_where_they_share_it() {
        let gb = |n: u64| n << 30;
        let twelve = Some(gb(12));
        assert_eq!(
            of_cards(&[twelve, twelve, twelve], Some(gb(64)), false),
            Some(CardsMemory {
                bytes: gb(36),
                shared: false
            })
        );
        assert_eq!(of_cards(&[twelve, None], Some(gb(64)), false), None);
        assert_eq!(
            of_cards(&[None], Some(gb(24)), true),
            Some(CardsMemory {
                bytes: gb(24),
                shared: true
            })
        );
        assert_eq!(of_cards(&[None], None, true), None);
        assert_eq!(of_cards(&[], Some(gb(24)), true), None);
        assert_eq!(of_cards(&[], Some(gb(24)), false), None);
    }
}
