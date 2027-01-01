use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Machine {
    IntelTdx,
    AmdSevSnp,
}

impl Machine {
    fn name(self) -> &'static str {
        match self {
            Machine::IntelTdx => "Intel TDX",
            Machine::AmdSevSnp => "AMD SEV-SNP",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Sealed {
    pub machine: Option<Machine>,
    pub card_sealed: bool,
}

pub fn machine_in(devices: &Path) -> Option<Machine> {
    let has = |name: &str| devices.join(name).exists();
    if has("tdx_guest") || has("tdx-guest") {
        return Some(Machine::IntelTdx);
    }
    has("sev-guest").then_some(Machine::AmdSevSnp)
}

pub fn card_mode_on(said: &str) -> bool {
    said.lines().any(|line| {
        let Some((name, value)) = line.split_once(':') else {
            return false;
        };
        let name = name.trim().to_ascii_lowercase();
        let is_mode = name == "cc status" || name == "cc state";
        is_mode && value.trim().eq_ignore_ascii_case("on")
    })
}

fn card_said() -> Option<String> {
    let said = std::process::Command::new("nvidia-smi")
        .args(["conf-compute", "-f"])
        .output()
        .ok()?;
    said.status
        .success()
        .then(|| String::from_utf8_lossy(&said.stdout).into_owned())
}

impl Sealed {
    pub fn here() -> Sealed {
        let machine = if cfg!(target_os = "linux") {
            machine_in(Path::new("/dev"))
        } else {
            None
        };
        let card_sealed = machine.is_some() && card_said().is_some_and(|said| card_mode_on(&said));
        Sealed {
            machine,
            card_sealed,
        }
    }

    pub fn is_sealed(&self) -> bool {
        self.machine.is_some() && self.card_sealed
    }

    pub fn line(&self) -> String {
        match self.machine {
            None => "sealed: no. Private questions take a sealed data-center machine: Intel TDX or AMD SEV-SNP, with an NVIDIA card in confidential mode".into(),
            Some(machine) if !self.card_sealed => format!(
                "sealed: an {} machine, but no NVIDIA card in confidential mode, so it can't take private questions",
                machine.name()
            ),
            Some(machine) => format!(
                "sealed: an {} machine with an NVIDIA card in confidential mode, as the machine says. It can take private questions once Solana has checked its signed report",
                machine.name()
            ),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sealed_machine_is_told_by_its_guest_device() {
        let devices =
            std::env::temp_dir().join(format!("neuron-sealed-test-{}", std::process::id()));
        std::fs::create_dir_all(&devices).unwrap();
        assert_eq!(machine_in(&devices), None);
        std::fs::write(devices.join("sev-guest"), "").unwrap();
        assert_eq!(machine_in(&devices), Some(Machine::AmdSevSnp));
        std::fs::write(devices.join("tdx_guest"), "").unwrap();
        assert_eq!(machine_in(&devices), Some(Machine::IntelTdx));
        std::fs::remove_file(devices.join("sev-guest")).unwrap();
        std::fs::remove_file(devices.join("tdx_guest")).unwrap();
        std::fs::remove_dir(&devices).unwrap();
    }

    #[test]
    fn the_card_counts_only_in_confidential_mode() {
        assert!(card_mode_on("CC status: ON\n"));
        assert!(card_mode_on("GPU 0\n  CC State : on\n"));
        assert!(!card_mode_on("CC status: OFF\n"));
        assert!(!card_mode_on("No devices were found\n"));
    }

    #[test]
    fn only_a_sealed_machine_with_a_sealed_card_takes_private_questions() {
        let open = Sealed {
            machine: None,
            card_sealed: false,
        };
        let card_open = Sealed {
            machine: Some(Machine::IntelTdx),
            card_sealed: false,
        };
        let sealed = Sealed {
            machine: Some(Machine::AmdSevSnp),
            card_sealed: true,
        };
        assert!(!open.is_sealed() && !card_open.is_sealed() && sealed.is_sealed());
        assert!(open.line().starts_with("sealed: no."));
        assert!(card_open
            .line()
            .contains("an Intel TDX machine, but no NVIDIA card"));
        assert!(sealed
            .line()
            .contains("an AMD SEV-SNP machine with an NVIDIA card"));
    }
}
