use std::process::Command;

fn help() -> String {
    let out = Command::new(env!("CARGO_BIN_EXE_neuron-node"))
        .arg("--help")
        .output()
        .unwrap();
    assert!(out.status.success(), "{out:?}");
    String::from_utf8(out.stdout).unwrap()
}

fn commands(help: &str) -> Vec<(&str, &str)> {
    help.lines()
        .skip_while(|line| *line != "Commands:")
        .skip(1)
        .take_while(|line| !line.is_empty())
        .map(|line| line.trim().split_once(' ').unwrap_or((line.trim(), "")))
        .collect()
}

#[test]
fn every_command_in_the_help_says_what_it_does() {
    let help = help();
    let commands = commands(&help);

    let silent: Vec<&str> = commands
        .iter()
        .filter(|(_, says)| says.trim().is_empty())
        .map(|(name, _)| *name)
        .collect();

    assert!(
        commands.iter().any(|(name, _)| *name == "link"),
        "no link command in:\n{help}"
    );
    assert_eq!(silent, Vec::<&str>::new(), "{help}");
}
