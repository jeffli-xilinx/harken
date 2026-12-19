#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod native_stt;
mod native_voice;

use serde_json::Value;
use std::{
    net::TcpListener,
    process::{Child, Command, Stdio},
    time::{Duration, Instant},
};
use tauri::Manager;
use tokio::sync::Mutex;

struct Connection {
    target: String,
    token: String,
    child: Option<Child>,
    port: u16,
    retry_after: Instant,
}
impl Connection {
    fn stop(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}
impl Drop for Connection {
    fn drop(&mut self) {
        self.stop();
    }
}
#[derive(Default)]
struct Backend(Mutex<Option<Connection>>);

fn validate(target: &str, token: &str) -> Result<(), String> {
    // Only an SSH alias/hostname or user@hostname. No options, spaces or shell syntax.
    let parts: Vec<_> = target.split('@').collect();
    if target.len() > 253
        || parts.len() > 2
        || parts.iter().any(|part| {
            part.is_empty()
                || !part.as_bytes()[0].is_ascii_alphanumeric()
                || !part
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
        })
    {
        return Err("Use an SSH alias, hostname, or user@hostname (no options).".into());
    }
    if token.is_empty() || token.len() > 1024 || !token.bytes().all(|c| c.is_ascii_graphic()) {
        return Err("Enter the Harken server bearer token (printable ASCII, no spaces).".into());
    }
    Ok(())
}

fn start(connection: &mut Connection) -> Result<(), String> {
    connection.stop();
    // SSH cannot inherit a bound socket. ExitOnForwardFailure closes the small
    // release/bind race rather than silently connecting through an occupied port.
    let socket = TcpListener::bind("127.0.0.1:0").map_err(|_| "Cannot reserve a local port.")?;
    connection.port = socket
        .local_addr()
        .map_err(|_| "Cannot read local port.")?
        .port();
    drop(socket);
    #[cfg(windows)]
    let executable = {
        // Do not search the current directory or PATH for ssh.exe.
        let root = std::env::var_os("SystemRoot").ok_or("SystemRoot is unavailable.")?;
        std::path::PathBuf::from(root).join("System32/OpenSSH/ssh.exe")
    };
    #[cfg(not(windows))]
    let executable = std::path::PathBuf::from("/usr/bin/ssh");
    let mut command = Command::new(executable);
    command.args([
        "-N",
        "-T",
        "-a",
        "-x",
        "-o",
        "BatchMode=yes",
        "-o",
        "StrictHostKeyChecking=yes",
        "-o",
        "ExitOnForwardFailure=yes",
        "-o",
        "ConnectTimeout=8",
        "-o",
        "ConnectionAttempts=1",
        "-o",
        "ServerAliveInterval=10",
        "-o",
        "ServerAliveCountMax=2",
        "-o",
        "ControlMaster=no",
        "-o",
        "ControlPath=none",
        "-o",
        "PermitLocalCommand=no",
        "-o",
        "RemoteCommand=none",
        "-o",
        "ForwardAgent=no",
    ]);
    // Ignore SSH config to exclude configured commands and additional forwards.
    // Default known_hosts and default keys/ssh-agent are still used.
    command.args(["-F", "none", "-L"]);
    command.arg(format!("127.0.0.1:{}:127.0.0.1:4317", connection.port));
    command
        .arg(&connection.target)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    connection.child = Some(
        command
            .spawn()
            .map_err(|_| "Cannot start OpenSSH. Install Windows OpenSSH Client.")?,
    );
    Ok(())
}

fn route(path: &str) -> Result<(), String> {
    if path == "/api/health" || path == "/api/threads" || path == "/api/dictation/providers" {
        return Ok(());
    }
    if let Some(query) = path.strip_prefix("/api/messages?").or_else(|| path.strip_prefix("/api/submission?")).or_else(|| path.strip_prefix("/api/queue?")).or_else(|| path.strip_prefix("/api/reconciliation?")).or_else(|| path.strip_prefix("/api/models?")) {
        let fields: Vec<_> = url::form_urlencoded::parse(query.as_bytes()).collect();
        if fields.len() == 1
            && fields[0].0 == "thread"
            && !fields[0].1.is_empty()
            && fields[0].1.len() <= 512
            && !fields[0].1.chars().any(char::is_control)
        {
            return Ok(());
        }
    }
    Err("Unsupported read-only route.".into())
}
async fn request(connection: &Connection, path: &str) -> Result<Value, String> {
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|_| "Cannot create HTTP client.")?;
    let response = client
        .get(format!("http://127.0.0.1:{}{}", connection.port, path))
        .header(reqwest::header::HOST, "127.0.0.1:4317").bearer_auth(&connection.token)
        .send()
        .await
        .map_err(|_| "Harken server unavailable.")?;
    if !response.status().is_success() {
        return Err(match response.status().as_u16() {
            401 => "Harken server rejected the token.".into(),
            403 => "Harken server refused the HTTP Host/origin (403). Use an updated desktop client; verify the server is on remote port 4317.".into(),
            code => format!("Harken server returned HTTP {} while requesting {}.", code, path),
        });
    }
    response
        .json()
        .await
        .map_err(|_| "Invalid Harken server response.".into())
}
fn validated_external_url(value: &str) -> Result<String, String> {
    if value.len() > 8192 || value.chars().any(char::is_control) {
        return Err("Invalid external link.".into());
    }
    let parsed = url::Url::parse(value).map_err(|_| "Invalid external link.")?;
    if !["http", "https"].contains(&parsed.scheme()) || parsed.host_str().is_none()
        || !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Only HTTP/HTTPS links without embedded credentials can be opened.".into());
    }
    Ok(parsed.to_string())
}
#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    let target = validated_external_url(&url)?;
    open::that_detached(target).map_err(|_| "Cannot open the default browser.".into())
}
const PROTOCOL_VERSION: u64 = 1;
#[tauri::command]
fn app_info() -> Value {
    serde_json::json!({"version": env!("CARGO_PKG_VERSION"), "protocol_version": PROTOCOL_VERSION})
}
fn validate_health(value: &Value) -> Result<(), String> {
    let version = value["server_version"].as_str().unwrap_or("unknown (legacy server)");
    let protocol = value["protocol_version"].as_u64();
    let compatible = semver::Version::parse(version).ok().zip(semver::Version::parse(env!("CARGO_PKG_VERSION")).ok())
        .map(|(server, desktop)| server.major == desktop.major && server.minor == desktop.minor)
        .unwrap_or(false);
    if !compatible || protocol != Some(PROTOCOL_VERSION) {
        return Err(format!("Harken PREVIEW version mismatch: Desktop {} / protocol {}; server {} / protocol {}. Install matching major.minor client/server previews with protocol 1.", env!("CARGO_PKG_VERSION"), PROTOCOL_VERSION, version, protocol.map(|p| p.to_string()).unwrap_or_else(|| "unknown (legacy server)".into())));
    }
    Ok(())
}
async fn ready(connection: &mut Connection) -> Result<(), String> {
    match tokio::time::timeout(Duration::from_secs(15), wait_ready(connection)).await {
        Ok(result) => result,
        Err(_) => {
            connection.stop();
            Err("SSH/Harken server health check timed out.".into())
        }
    }
}
async fn wait_ready(connection: &mut Connection) -> Result<(), String> {
    start(connection)?;
    for _ in 0..24 {
        if connection
            .child
            .as_mut()
            .ok_or("SSH stopped.")?
            .try_wait()
            .map_err(|_| "Cannot check SSH.")?
            .is_some()
        {
            connection.stop();
            return Err("SSH exited. Verify hostname, key authentication and existing known_hosts using Windows OpenSSH first.".into());
        }
        match request(connection, "/api/health").await {
            Ok(value) if value["status"] == "ok" && value["mode"] == "read-only" => {
                if let Err(error) = validate_health(&value) {
                    connection.stop();
                    return Err(error);
                }
                return Ok(());
            }
            Err(error) if error == "Harken server rejected the token." => {
                connection.stop();
                return Err(error);
            }
            Err(error) if error.starts_with("Harken server refused") || error.starts_with("Harken server returned HTTP") => {
                connection.stop();
                return Err(error);
            }
            _ => {}
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    connection.stop();
    Err("Harken server health check failed. Check the token and ensure the Harken server is already listening on remote 127.0.0.1:4317.".into())
}
#[tauri::command]
async fn connect(
    target: String,
    token: String,
    state: tauri::State<'_, Backend>,
) -> Result<(), String> {
    validate(&target, &token)?;
    let mut state = state.0.lock().await;
    *state = None;
    let mut connection = Connection {
        target,
        token,
        child: None,
        port: 0,
        retry_after: Instant::now(),
    };
    ready(&mut connection).await?;
    *state = Some(connection);
    Ok(())
}
#[tauri::command]
async fn disconnect(state: tauri::State<'_, Backend>) -> Result<(), String> {
    *state.0.lock().await = None;
    Ok(())
}
#[tauri::command]
async fn get_json(path: String, state: tauri::State<'_, Backend>) -> Result<Value, String> {
    route(&path)?;
    let mut state = state.0.lock().await;
    let connection = state
        .as_mut()
        .ok_or("Connect to an existing Harken server first.")?;
    if connection.child.is_none() {
        if Instant::now() < connection.retry_after {
            return Err("Disconnected. Waiting to retry.".into());
        }
        if let Err(error) = ready(connection).await {
            connection.retry_after = Instant::now() + Duration::from_secs(10);
            if error == "Harken server rejected the token." || error.starts_with("SSH exited.") {
                *state = None;
            }
            return Err(error);
        }
    }
    match request(connection, &path).await {
        Ok(value) => Ok(value),
        Err(error) => {
            connection.stop();
            connection.retry_after = Instant::now() + Duration::from_secs(10);
            if error == "Harken server rejected the token." || error.starts_with("SSH exited.") {
                *state = None;
            }
            Err(error)
        }
    }
}
fn valid_rename(text: &str) -> bool {
    text.strip_prefix("/rename ").map(|name| !name.is_empty() && name == name.trim() && name.len() <= 120 && !name.chars().any(char::is_control)).unwrap_or(false)
}
fn valid_personal_skill_name(name: &str) -> bool {
    let Some(command) = name.strip_prefix('/') else { return false; };
    if name.len() > 81 || !command.split(':').all(|segment| {
        !segment.is_empty() && segment.as_bytes()[0].is_ascii_alphanumeric()
            && segment.bytes().all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
    }) {
        return false;
    }
    // Built-in tokens never become personal skills, even with different case.
    // Namespaced commands are distinct exact names (for example /plugin:review).
    ![
        "clear", "compact", "cost", "context", "rename", "model", "exit", "quit", "help",
        "status", "config", "settings", "permissions", "permission", "allowed-tools",
        "add-dir", "agents", "mcp", "plugin", "plugins", "hooks", "init", "login", "logout",
        "ide", "terminal-setup", "vim", "sandbox", "resume", "fork", "rewind", "reset",
        "restore", "teleport", "remote-control", "remote-env", "export", "feedback", "bug",
        "doctor", "release-notes", "theme", "output-style", "memory", "plan", "fast", "voice",
        "tasks", "todos", "usage", "upgrade", "install-github-app", "install-slack-app",
        "keybindings", "keybindings-help", "desktop", "mobile",
    ].iter().any(|builtin| command.eq_ignore_ascii_case(builtin))
}
fn personal_skill_command(text: &str) -> Option<&str> {
    if text != text.trim() || text.chars().any(|c| c.is_control() || c == '\u{2028}' || c == '\u{2029}') {
        return None;
    }
    let command = match text.split_once(' ') {
        Some((command, arguments)) if !arguments.is_empty() && !arguments.starts_with(char::is_whitespace) => command,
        Some(_) => return None,
        None => text,
    };
    if valid_personal_skill_name(command) { Some(command) } else { None }
}
fn allowed_personal_skill(text: &str, policy: &Value) -> bool {
    let Some(command) = personal_skill_command(text) else { return false; };
    let Some(entries) = policy.get("allowed_skills").and_then(Value::as_array) else { return false; };
    // Validate the whole policy, not just the matching entry. Missing, oversized,
    // mixed-type, reserved or malformed policy entries all fail closed.
    entries.len() <= 64
        && entries.iter().all(|entry| entry.as_str().map(valid_personal_skill_name).unwrap_or(false))
        && entries.iter().any(|entry| entry.as_str() == Some(command))
}
#[tauri::command]
async fn send_prompt(thread: String, request_id: String, text: String, confirmed_clear: Option<bool>, confirmed_compact: Option<bool>, attachment_ids: Option<Vec<String>>, state: tauri::State<'_, Backend>) -> Result<Value, String> {
    if confirmed_clear.is_some()
        || (text == "/compact" && confirmed_compact != Some(true)) || (text != "/compact" && confirmed_compact.is_some()) {
        return Err("Exact /clear or /compact requires its own explicit confirmation.".into());
    }
    let custom_command = text.trim_start().starts_with('/')
        && !["/cost", "/context", "/clear", "/compact"].contains(&text.as_str())
        && !valid_rename(&text);
    if thread.len() != 64 || !thread.bytes().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
        || request_id.len() != 36 || !request_id.bytes().enumerate().all(|(i,c)| if [8,13,18,23].contains(&i) { c == b'-' } else { c.is_ascii_hexdigit() && !c.is_ascii_uppercase() })
        || text.trim().is_empty() || text.len() > 32768 || text.trim_start().starts_with('<') || (custom_command && personal_skill_command(&text).is_none())
        || text.chars().any(|c| c.is_control() && c != '\n' && c != '\t') {
        return Err("Invalid bounded plain-text submission.".into());
    }
    let state = state.0.lock().await;
    let connection = state.as_ref().ok_or("Connect first. Nothing sent.")?;
    if connection.child.is_none() { return Err("Disconnected. Nothing sent; reconnect explicitly.".into()); }
    if custom_command {
        // Fetch current authenticated server policy under the same connection
        // lock. Never trust an IPC/UI allowlist, cache a grant or replay a POST.
        let policy = request(connection, "/api/threads").await?;
        if !allowed_personal_skill(&text, &policy) {
            return Err("Personal skill is not allowed by current server policy. Nothing sent.".into());
        }
    }
    // Fixed endpoint, one attempt, never restart/reconnect-and-send.
    let client = reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(20)).build().map_err(|_| "Cannot create HTTP client.")?;
    let mut payload = serde_json::json!({"thread":thread,"request_id":request_id,"text":text});
    if let Some(ids) = attachment_ids {
        if ids.len() != 1 || ids[0].len() != 36 || text.trim_start().starts_with('/') { return Err("Invalid screenshot references".into()); }
        payload["attachment_ids"] = serde_json::json!(ids);
    }
    if confirmed_clear == Some(true) { payload["confirmed_clear"] = serde_json::json!(true); }
    if confirmed_compact == Some(true) { payload["confirmed_compact"] = serde_json::json!(true); }
    let response = client.post(format!("http://127.0.0.1:{}/api/send", connection.port))
        .header(reqwest::header::HOST, "127.0.0.1:4317").bearer_auth(&connection.token)
        .json(&payload)
        .send().await.map_err(|_| "Delivery unknown. Inspect submission status; do not resend.")?;
    if !response.status().is_success() { return Err("Submission not confirmed. Inspect status; do not resend.".into()); }
    response.json().await.map_err(|_| "Delivery unknown. Inspect status; do not resend.".into())
}
fn valid_interrupt_identifiers(thread: &str, request_id: &str) -> bool {
    thread.len() == 64
        && thread.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
        && request_id.len() == 36
        && request_id.bytes().enumerate().all(|(i, c)| {
            if [8, 13, 18, 23].contains(&i) {
                c == b'-'
            } else {
                c.is_ascii_digit() || (b'a'..=b'f').contains(&c)
            }
        })
}
#[tauri::command]
async fn interrupt_agent(thread: String, request_id: String, state: tauri::State<'_, Backend>) -> Result<Value, String> {
    if !valid_interrupt_identifiers(&thread, &request_id) {
        return Err("Invalid stop request identifiers. Nothing attempted.".into());
    }
    let mut state = state.0.lock().await;
    let connection = state.as_mut().ok_or("Connect first. Stop was not requested.")?;
    let child = connection.child.as_mut().ok_or("Disconnected. Stop was not requested; reconnect explicitly.")?;
    if child.try_wait().map_err(|_| "Cannot check SSH. Stop was not requested; reconnect explicitly.")?.is_some() {
        return Err("Disconnected. Stop was not requested; reconnect explicitly.".into());
    }
    // Keep the connection lock through this single fixed POST. Never reconnect,
    // retry or turn the server's requested/unknown/rejected state into 'stopped'.
    let client = reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(20)).build().map_err(|_| "Cannot create HTTP client. Stop was not requested.")?;
    let response = client.post(format!("http://127.0.0.1:{}/api/interrupt", connection.port))
        .header(reqwest::header::HOST, "127.0.0.1:4317").bearer_auth(&connection.token)
        .json(&serde_json::json!({"thread":thread,"request_id":request_id}))
        .send().await.map_err(|_| "Stop request outcome unknown. Inspect thread status; do not retry automatically.")?;
    if !response.status().is_success() {
        return Err("Stop request unconfirmed. Inspect thread status; do not retry automatically.".into());
    }
    response.json().await.map_err(|_| "Stop response unavailable. Inspect thread status; do not retry automatically.".into())
}
#[tauri::command]
async fn model_select(thread: String, request_id: String, model: String, state: tauri::State<'_, Backend>) -> Result<Value, String> {
    if thread.len() != 64 || !thread.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
        || request_id.len() != 36 || !request_id.bytes().enumerate().all(|(i,c)| if [8,13,18,23].contains(&i) { c == b'-' } else { c.is_ascii_digit() || (b'a'..=b'f').contains(&c) })
        || model.is_empty() || model.len() > 200 || !model.as_bytes()[0].is_ascii_alphanumeric()
        || !model.bytes().all(|c| c.is_ascii_alphanumeric() || b"._:/[]-".contains(&c)) {
        return Err("Invalid model selection".into());
    }
    let state = state.0.lock().await;
    let connection = state.as_ref().ok_or("Connect first")?;
    if connection.child.is_none() { return Err("Disconnected; nothing sent".into()); }
    let client = reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(20)).build().map_err(|_| "Cannot create HTTP client")?;
    let response = client.post(format!("http://127.0.0.1:{}/api/model", connection.port)).header(reqwest::header::HOST, "127.0.0.1:4317").bearer_auth(&connection.token)
        .json(&serde_json::json!({"thread":thread,"request_id":request_id,"model":model})).send().await
        .map_err(|_| "Model selection delivery unknown; inspect status, never retry automatically")?;
    if !response.status().is_success() { return Err("Model selection unconfirmed; inspect status".into()); }
    response.json().await.map_err(|_| "Model selection response unavailable; inspect status".into())
}
#[tauri::command]
async fn reconcile_submission(payload: Value, state: tauri::State<'_, Backend>) -> Result<Value, String> {
    let object = payload.as_object().ok_or("Invalid reconciliation")?;
    let received = match payload["decision"].as_str() { Some("received") => true, Some("close-unresolved") => false, _ => return Err("Invalid decision".into()) };
    let mut fields = vec!["thread", "request_id", "evidence_token", "decision", "reason"];
    if received { fields.push("candidate_uuid"); }
    if object.len() != fields.len() || object.keys().any(|k| !fields.contains(&k.as_str())) { return Err("Invalid fields".into()); }
    for (key, length) in [("thread",64), ("evidence_token",64), ("request_id",36)] {
        let value = payload[key].as_str().ok_or("Invalid identity")?;
        if value.len() != length || !value.bytes().enumerate().all(|(i,c)| if length == 36 && [8,13,18,23].contains(&i) { c == b'-' } else { c.is_ascii_digit() || (b'a'..=b'f').contains(&c) }) { return Err("Invalid identity".into()); }
    }
    if received {
        let value = payload["candidate_uuid"].as_str().ok_or("Invalid candidate")?;
        if value.len() != 36 || !value.bytes().enumerate().all(|(i,c)| if [8,13,18,23].contains(&i) { c == b'-' } else { c.is_ascii_digit() || (b'a'..=b'f').contains(&c) }) { return Err("Invalid candidate".into()); }
    }
    let reason = payload["reason"].as_str().ok_or("Reason required")?;
    if reason.trim().is_empty() || reason.len() > 2000 || reason.chars().any(char::is_control) { return Err("Bounded reason required".into()); }
    let state = state.0.lock().await;
    let connection = state.as_ref().ok_or("Connect first")?;
    if connection.child.is_none() { return Err("Disconnected".into()); }
    let client = reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(20)).build().map_err(|_| "Cannot create HTTP client")?;
    let response = client.post(format!("http://127.0.0.1:{}/api/reconcile", connection.port)).header(reqwest::header::HOST, "127.0.0.1:4317").bearer_auth(&connection.token).json(&payload).send().await.map_err(|_| "Resolution uncertain; inspect status, never retry automatically")?;
    if !response.status().is_success() { return Err("Evidence stale or resolution rejected; review again".into()); }
    response.json().await.map_err(|_| "Resolution response unavailable; inspect status".into())
}
#[tauri::command]
async fn queue_action(payload: Value, state: tauri::State<'_, Backend>) -> Result<Value, String> {
    let object = payload.as_object().ok_or("Invalid queue object")?;
    let action = payload["action"].as_str().ok_or("Invalid queue action")?;
    let extras: &[&str] = match action {
        "enqueue" | "edit" => &["item_id", "text"],
        "remove" => &["item_id"],
        "configure" => &["background"],
        "resume" | "pause" | "sendnext" | "tick" => &[],
        _ => return Err("Unsupported queue action".into()),
    };
    let has_image = action == "enqueue" && object.contains_key("attachment_ids");
    if has_image && payload["attachment_ids"].as_array().map_or(true, |ids| ids.len() != 1 || ids[0].as_str().map_or(true, |s| s.len() != 36)) { return Err("Invalid screenshot references".into()); }
    if object.len() != 2 + extras.len() + usize::from(has_image) || object.keys().any(|k| k != "action" && k != "thread" && !(has_image && k == "attachment_ids") && !extras.contains(&k.as_str())) { return Err("Invalid queue fields".into()); }
    if action == "configure" && !payload["background"].is_boolean() { return Err("Background must be a boolean".into()); }
    let thread = payload["thread"].as_str().ok_or("Invalid thread")?;
    if thread.len() != 64 || !thread.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c)) { return Err("Invalid thread".into()); }
    if extras.contains(&"item_id") {
        let id = payload["item_id"].as_str().ok_or("Invalid item ID")?;
        if id.len() != 36 || !id.bytes().enumerate().all(|(i,c)| if [8,13,18,23].contains(&i) { c == b'-' } else { c.is_ascii_digit() || (b'a'..=b'f').contains(&c) }) { return Err("Invalid item ID".into()); }
    }
    if extras.contains(&"text") {
        let text = payload["text"].as_str().ok_or("Invalid text")?;
        if text.trim().is_empty() || text.len() > 32768 || text.trim_start().starts_with('/') || text.trim_start().starts_with('<') || text.chars().any(|c| c.is_control() && c != '\n' && c != '\t') { return Err("Queue accepts bounded ordinary text only".into()); }
    }
    let state = state.0.lock().await;
    let connection = state.as_ref().ok_or("Connect first")?;
    if connection.child.is_none() { return Err("Disconnected; nothing attempted".into()); }
    let client = reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(20)).build().map_err(|_| "Cannot create HTTP client")?;
    let response = client.post(format!("http://127.0.0.1:{}/api/queue", connection.port)).header(reqwest::header::HOST, "127.0.0.1:4317").bearer_auth(&connection.token).json(&payload).send().await.map_err(|_| "Queue action unknown; inspect status, never retry blindly")?;
    if !response.status().is_success() { return Err("Queue action unconfirmed; inspect status".into()); }
    response.json().await.map_err(|_| "Queue response unknown; inspect status".into())
}
#[tauri::command]
async fn dictation_transcribe(payload: Value, state: tauri::State<'_, Backend>) -> Result<Value, String> {
    // Bound IPC before serialization; the Harken server validates encoding, decoded
    // audio size, provider/MIME allowlists and vocabulary again before processing.
    let object = payload.as_object().ok_or("Invalid dictation object")?;
    let fields = ["provider", "audio_base64", "mime", "vocabulary", "context"];
    if object.len() != fields.len() || object.keys().any(|k| !fields.contains(&k.as_str())) {
        return Err("Invalid dictation fields".into());
    }
    let audio = payload["audio_base64"].as_str().ok_or("Invalid audio encoding")?;
    let vocabulary = payload["vocabulary"].as_str().ok_or("Invalid vocabulary")?;
    if audio.is_empty() || audio.len() > ((10 * 1024 * 1024 + 2) / 3) * 4
        || payload["provider"].as_str().map_or(true, |p| !["local", "openai", "deepgram", "gateway"].contains(&p))
        || payload["mime"].as_str().map_or(true, |m| !["audio/webm", "audio/mp4", "audio/ogg", "audio/wav"].contains(&m))
        || !payload["context"].is_boolean() || vocabulary.len() > 1000
        || vocabulary.split_whitespace().count() > 80
        || vocabulary.chars().any(|c| c < ' ' && c != '\n') {
        return Err("Invalid bounded dictation request".into());
    }
    let body = serde_json::to_vec(&payload).map_err(|_| "Invalid dictation JSON")?;
    if body.len() > 14 * 1024 * 1024 { return Err("Dictation body exceeds 14 MiB".into()); }
    let state = state.0.lock().await;
    let connection = state.as_ref().ok_or("Connect first. Nothing transcribed.")?;
    if connection.child.is_none() { return Err("Disconnected. Reconnect explicitly.".into()); }
    let port = connection.port;
    let token = connection.token.clone();
    drop(state); // Keep polling and explicit disconnect responsive during transcription.
    // One fixed authenticated POST, no redirects, proxy, reconnect or retry.
    let client = reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(110)).build().map_err(|_| "Cannot create HTTP client")?;
    let response = client.post(format!("http://127.0.0.1:{}/api/dictation", port))
        .header(reqwest::header::HOST, "127.0.0.1:4317").bearer_auth(&token).header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(body).send().await.map_err(|_| "Transcription not confirmed; no automatic retry.")?;
    if !response.status().is_success() { return Err("Transcription failed; check Harken server provider configuration. No automatic retry.".into()); }
    response.json().await.map_err(|_| "Invalid transcription response; no automatic retry.".into())
}
#[tauri::command]
async fn speech_synthesize(payload: Value, state: tauri::State<'_, Backend>) -> Result<Value, String> {
    // Read-back through the server's voice gateway provider: bounded text in, WAV out. One fixed
    // authenticated POST, no redirects, proxy, reconnect or retry; the server validates again.
    let object = payload.as_object().ok_or("Invalid speech object")?;
    if object.keys().any(|k| !["provider", "text", "voice"].contains(&k.as_str())) || !object.contains_key("provider") || !object.contains_key("text") { return Err("Invalid speech fields".into()); }
    // The optional voice is a plain name; the server only accepts ones the host owner allowed.
    if let Some(voice) = object.get("voice") {
        if !voice.as_str().map_or(false, |v| !v.is_empty() && v.len() <= 100 && v.chars().all(|c| c.is_ascii_alphanumeric() || "._:/[]-".contains(c))) { return Err("Invalid voice".into()); }
    }
    let text = payload["text"].as_str().ok_or("Invalid speech text")?;
    if payload["provider"].as_str() != Some("gateway") || text.trim().is_empty() || text.chars().count() > 1500
        || text.chars().any(|c| c < ' ' && c != '\n' && c != '\t') {
        return Err("Invalid bounded speech request".into());
    }
    let body = serde_json::to_vec(&payload).map_err(|_| "Invalid speech JSON")?;
    let state = state.0.lock().await;
    let connection = state.as_ref().ok_or("Connect first. Nothing spoken.")?;
    if connection.child.is_none() { return Err("Disconnected. Reconnect explicitly.".into()); }
    let port = connection.port;
    let token = connection.token.clone();
    drop(state);
    let client = reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(75)).build().map_err(|_| "Cannot create HTTP client")?;
    let response = client.post(format!("http://127.0.0.1:{}/api/speech", port))
        .header(reqwest::header::HOST, "127.0.0.1:4317").bearer_auth(&token).header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(body).send().await.map_err(|_| "Read-back not confirmed; no automatic retry.")?;
    if !response.status().is_success() { return Err("Read-back failed; check the Harken server gateway configuration. No automatic retry.".into()); }
    response.json().await.map_err(|_| "Invalid read-back response; no automatic retry.".into())
}
#[tauri::command]
async fn upload_attachment(payload: Value, state: tauri::State<'_, Backend>) -> Result<Value, String> {
    let object = payload.as_object().ok_or("Invalid screenshot")?;
    let fields = ["thread", "upload_id", "mime", "data_base64"];
    if object.len() != fields.len() || object.keys().any(|k| !fields.contains(&k.as_str()))
        || payload["thread"].as_str().map_or(true, |s| s.len() != 64 || !s.bytes().all(|c| c.is_ascii_hexdigit()))
        || payload["upload_id"].as_str().map_or(true, |s| s.len() != 36)
        || payload["mime"].as_str().map_or(true, |s| !["image/png", "image/jpeg"].contains(&s))
        || payload["data_base64"].as_str().map_or(true, |s| s.is_empty() || s.len() > 6990508) {
        return Err("Use one PNG/JPEG screenshot up to 5 MiB".into());
    }
    let state = state.0.lock().await;
    let connection = state.as_ref().ok_or("Connect first")?;
    if connection.child.is_none() { return Err("Disconnected; nothing uploaded".into()); }
    let client = reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(30)).build().map_err(|_| "Cannot create HTTP client")?;
    let response = client.post(format!("http://127.0.0.1:{}/api/attachments", connection.port)).header(reqwest::header::HOST, "127.0.0.1:4317").bearer_auth(&connection.token).json(&payload).send().await.map_err(|_| "Upload unconfirmed; prompt not sent")?;
    if !response.status().is_success() { return Err("Screenshot rejected; prompt not sent".into()); }
    response.json().await.map_err(|_| "Upload response unavailable; prompt not sent".into())
}
fn main() {
    tauri::Builder::default()
        .manage(Backend::default())
        .manage(native_stt::Shared::default())
        .manage(native_voice::Shared::default())
        .invoke_handler(tauri::generate_handler![open_external, app_info, connect, disconnect, get_json, send_prompt, interrupt_agent, model_select, reconcile_submission, queue_action, dictation_transcribe, speech_synthesize, upload_attachment, native_stt::native_stt_status, native_stt::native_stt_prepare, native_stt::native_stt_start, native_stt::native_stt_stop, native_stt::native_stt_transcribe, native_stt::native_stt_wav, native_stt::native_stt_level, native_stt::native_stt_devices, native_stt::native_stt_set_device, native_stt::native_stt_keep_warm,
            native_stt::native_stt_discard, native_voice::native_voices, native_voice::native_speak, native_voice::native_speak_stop])
        .build(tauri::generate_context!())
        .expect("Cannot initialize Harken")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                // The connection's Drop implementation reaps only our SSH child.
                tauri::async_runtime::block_on(async {
                    *app.state::<Backend>().0.lock().await = None;
                });
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn interrupt_identifiers_accept_exact_lowercase_hex_and_uuid() {
        let thread = "0123456789abcdef".repeat(4);
        for request_id in ["01234567-89ab-cdef-0123-456789abcdef", "00000000-0000-0000-0000-000000000000", "ffffffff-ffff-ffff-ffff-ffffffffffff"] {
            assert!(valid_interrupt_identifiers(&thread, request_id));
        }
    }
    #[test]
    fn interrupt_identifiers_reject_invalid_threads() {
        let thread = "0123456789abcdef".repeat(4);
        let request_id = "01234567-89ab-cdef-0123-456789abcdef";
        for invalid in [String::new(), "a".repeat(63), "a".repeat(65), thread.to_ascii_uppercase(), format!("{}\n", &thread[..63]), format!(" {}", &thread[..63]), format!("{}g", &thread[..63]), format!("{}\u{00e9}", &thread[..62])] {
            assert!(!valid_interrupt_identifiers(&invalid, request_id), "{:?}", invalid);
        }
    }
    #[test]
    fn interrupt_identifiers_reject_noncanonical_uuids() {
        let thread = "a".repeat(64);
        let request_id = "01234567-89ab-cdef-0123-456789abcdef";
        for invalid in [String::new(), request_id[..35].into(), format!("{}0", request_id), request_id.to_ascii_uppercase(), request_id.replace('-', ""), format!("{{{}}}", request_id), format!("{}\n", &request_id[..35]), format!("{}\u{00e9}", &request_id[..34])] {
            assert!(!valid_interrupt_identifiers(&thread, &invalid), "{:?}", invalid);
        }
        for index in 0..request_id.len() {
            let mut invalid = request_id.to_owned();
            invalid.replace_range(index..index + 1, if [8, 13, 18, 23].contains(&index) { "0" } else { "-" });
            assert!(!valid_interrupt_identifiers(&thread, &invalid), "{:?}", invalid);
            invalid.replace_range(index..index + 1, "g");
            assert!(!valid_interrupt_identifiers(&thread, &invalid), "{:?}", invalid);
        }
    }
    #[test]
    fn personal_skill_policy_requires_exact_command_names() {
        let policy = serde_json::json!({"allowed_skills":["/pr", "/plugin:review", "/team-1:review_code", "/0"]});
        for text in ["/pr", "/pr raise", "/plugin:review", "/plugin:review check this", "/team-1:review_code", "/0", "/pr ordinary \u{00e9}\u{4e2d} text", "/pr two  internal spaces"] {
            assert!(allowed_personal_skill(text, &policy), "{:?}", text);
        }
        for text in ["/PR", "/pr-extra", "/pr:review", "/plugin", "/plugin:reviewer", "/team-1", "/pr/raise", "ordinary text"] {
            assert!(!allowed_personal_skill(text, &policy), "{:?}", text);
        }
        assert!(!allowed_personal_skill("/pr", &serde_json::json!({"allowed_skills":["/pr-extra", "/pr:review"]})));
        assert!(!allowed_personal_skill("/pr", &serde_json::json!({"allowed_skills":[]})));
    }
    #[test]
    fn personal_skill_policy_rejects_malformed_values() {
        for policy in [
            serde_json::json!(null), serde_json::json!([]), serde_json::json!({}),
            serde_json::json!({"allowed_skills":null}), serde_json::json!({"allowed_skills":true}),
            serde_json::json!({"allowed_skills":"/pr"}), serde_json::json!({"allowed_skills":{"/pr":true}}),
        ] {
            assert!(!allowed_personal_skill("/pr", &policy), "{:?}", policy);
        }
        for invalid in [serde_json::json!(null), serde_json::json!(true), serde_json::json!(1), serde_json::json!([]), serde_json::json!({})] {
            assert!(!allowed_personal_skill("/pr", &serde_json::json!({"allowed_skills":["/pr", invalid]})));
        }
        for name in ["", "/", "pr", "//pr", "/:pr", "/pr:", "/pr::review", "/_pr", "/-pr", "/pr:_review", "/pr:-review", "/pr.name", "/pr/name", "/pr name", " /pr", "/pr ", "/pr\n", "/pr\t", "/pr\u{007f}", "/pr\u{0085}", "/pr\u{2028}", "/pr\u{2029}", "/\u{00e9}"] {
            assert!(!valid_personal_skill_name(name), "{:?}", name);
            assert!(!allowed_personal_skill("/pr", &serde_json::json!({"allowed_skills":["/pr", name]})), "{:?}", name);
        }
    }
    #[test]
    fn personal_skill_policy_is_bounded() {
        let longest = format!("/{}", "a".repeat(80));
        let too_long = format!("{}a", longest);
        assert!(valid_personal_skill_name(&longest));
        assert!(allowed_personal_skill(&longest, &serde_json::json!({"allowed_skills":[longest.clone()]})));
        assert!(!valid_personal_skill_name(&too_long));
        assert!(!allowed_personal_skill("/pr", &serde_json::json!({"allowed_skills":["/pr", too_long]})));
        let mut entries: Vec<String> = (0..63).map(|i| format!("/skill{}", i)).collect();
        entries.push("/pr".into());
        assert!(allowed_personal_skill("/pr", &serde_json::json!({"allowed_skills":entries.clone()})));
        entries.push("/extra".into());
        assert!(!allowed_personal_skill("/pr", &serde_json::json!({"allowed_skills":entries})));
    }
    #[test]
    fn personal_skill_invocations_are_strict_single_lines() {
        let policy = serde_json::json!({"allowed_skills":["/pr"]});
        for text in [" /pr", "/pr ", "\t/pr", "/pr\n", "/pr  raise", "/pr \u{00a0}raise", "/pr\u{00a0}raise", "/pr raise ", "/pr\n/clear", "/pr raise\rnext", "/pr\targ", "/pr arg\u{2028}next", "/pr arg\u{2029}next"] {
            assert!(!allowed_personal_skill(text, &policy), "{:?}", text);
        }
        for code in (0..=31).chain(127..=159) {
            let text = format!("/pr arg{}next", char::from_u32(code).unwrap());
            assert!(!allowed_personal_skill(&text, &policy), "{:?}", text);
        }
    }
    #[test]
    fn personal_skill_policy_cannot_authorize_builtins() {
        for name in [
            "clear", "compact", "cost", "context", "rename", "model", "exit", "quit", "help",
            "status", "config", "settings", "permissions", "permission", "allowed-tools",
            "add-dir", "agents", "mcp", "plugin", "plugins", "hooks", "init", "login", "logout",
            "ide", "terminal-setup", "vim", "sandbox", "resume", "fork", "rewind", "reset",
            "restore", "teleport", "remote-control", "remote-env", "export", "feedback", "bug",
            "doctor", "release-notes", "theme", "output-style", "memory", "plan", "fast", "voice",
            "tasks", "todos", "usage", "upgrade", "install-github-app", "install-slack-app",
            "keybindings", "keybindings-help", "desktop", "mobile",
        ] {
            for token in [format!("/{}", name), format!("/{}", name.to_ascii_uppercase())] {
                let policy = serde_json::json!({"allowed_skills":["/pr", token.clone()]});
                assert!(!valid_personal_skill_name(&token), "{}", token);
                assert!(!allowed_personal_skill(&token, &policy), "{}", token);
                assert!(!allowed_personal_skill("/pr", &policy), "{}", token);
            }
        }
        let policy = serde_json::json!({"allowed_skills":["/pr"]});
        for text in ["/clear yes", " /clear", "/clear\n", "/compact now", "/compact ", "/rename", "/rename ", "/rename\tname", "/model other"] {
            assert!(!allowed_personal_skill(text, &policy), "{:?}", text);
        }
        assert!(valid_rename("/rename New thread"));
        assert!(!valid_rename("/rename "));
        assert!(!valid_rename("/rename New\nthread"));
    }
    #[test]
    fn external_links_are_http_only() {
        for value in ["https://example.com/file.pptx", "http://host.example:8080/report"] {
            assert!(validated_external_url(value).is_ok());
        }
        for value in ["javascript:alert(1)", "file:///secret", "data:text/html,x", "https://user:pass@example.com", "https://example.com/\nrun", "--option"] {
            assert!(validated_external_url(value).is_err());
        }
    }
    #[test]
    fn preview_versions_require_same_major_minor_and_protocol() {
        for version in ["0.2.0", "0.2.1", "0.2.99", "0.2.2-rc.1+build.4"] {
            assert!(validate_health(&serde_json::json!({"server_version":version, "protocol_version":1})).is_ok(), "{}", version);
        }
        for version in ["0.3.0", "1.2.1", "0.1.9", "0.2", "0.2.01", "v0.2.1", "0.2.1junk", "0.2.1\n", "0.2.1-01", "0.2.1+", "0.2.18446744073709551616", ""] {
            assert!(validate_health(&serde_json::json!({"server_version":version, "protocol_version":1})).is_err(), "{}", version);
        }
        for protocol in [serde_json::json!(null), serde_json::json!("1"), serde_json::json!(true), serde_json::json!(2)] {
            assert!(validate_health(&serde_json::json!({"server_version":"0.2.0", "protocol_version":protocol})).is_err());
        }
        assert!(validate_health(&serde_json::json!({"server_version":env!("CARGO_PKG_VERSION"), "protocol_version":1})).is_ok());
        for value in [serde_json::json!({}), serde_json::json!({"server_version":"0.1.0", "protocol_version":1}), serde_json::json!({"server_version":env!("CARGO_PKG_VERSION"), "protocol_version":2})] {
            let error = validate_health(&value).unwrap_err();
            assert!(error.contains(env!("CARGO_PKG_VERSION")));
            assert!(error.contains("Install matching"));
        }
        assert!(route("/api/health").is_ok());
        assert_eq!(app_info()["version"], env!("CARGO_PKG_VERSION"));
    }
    #[test]
    fn targets_are_not_options() {
        for target in [
            "-oProxyCommand=bad",
            "a b",
            "u@-host",
            "a;cmd",
            "a\nb",
            "a@@b",
            "",
        ] {
            assert!(validate(target, "token").is_err());
        }
        assert!(validate("user@host.example", "abc_123").is_ok());
    }
    #[test]
    fn only_read_routes() {
        assert!(route("/api/threads").is_ok());
        assert!(route("/api/messages?thread=abc%2Fdef").is_ok());
        for path in [
            "http://evil/api/threads",
            "/api/send",
            "/api/messages?thread=a&other=b",
            "/api/threads/../send",
        ] {
            assert!(route(path).is_err());
        }
    }
}
