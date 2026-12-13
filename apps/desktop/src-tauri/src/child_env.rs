use std::{collections::BTreeMap, env, process::Command};

fn narration_keys() -> Vec<String> {
    serde_json::from_str(include_str!(
        "../../../../packages/child-env/src/narration-env.json"
    ))
    .expect("valid narration key list")
}

pub fn without_narration_keys(command: &mut Command) -> &mut Command {
    for key in narration_keys() {
        command.env_remove(key);
    }
    command
}

pub fn take_narration_credentials() -> Vec<u8> {
    let mut credentials = BTreeMap::new();
    for key in narration_keys() {
        let value = env::var(&key);
        // This module is Windows-only, where removing an environment variable
        // is safe. Run before starting Tauri or WebView2 so children cannot inherit it.
        unsafe { env::remove_var(&key) };
        if let Ok(value) = value {
            credentials.insert(key, value);
        }
    }
    serde_json::to_vec(&credentials).expect("serializable narration credentials")
}
