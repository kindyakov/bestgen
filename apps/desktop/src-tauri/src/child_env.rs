use std::process::Command;

pub fn without_narration_keys(command: &mut Command) -> &mut Command {
    let keys: Vec<String> = serde_json::from_str(include_str!("../../../../scripts/narration-env.json"))
        .expect("valid narration key list");
    for key in keys {
        command.env_remove(key);
    }
    command
}
