#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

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
#[tauri::command]
async fn send_prompt(thread: String, request_id: String, text: String, confirmed_clear: Option<bool>, confirmed_compact: Option<bool>, attachment_ids: Option<Vec<String>>, state: tauri::State<'_, Backend>) -> Result<Value, String> {
    if confirmed_clear.is_some()
        || (text == "/compact" && confirmed_compact != Some(true)) || (text != "/compact" && confirmed_compact.is_some()) {
        return Err("Exact /clear or /compact requires its own explicit confirmation.".into());
    }
    if thread.len() != 64 || !thread.bytes().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
        || request_id.len() != 36 || !request_id.bytes().enumerate().all(|(i,c)| if [8,13,18,23].contains(&i) { c == b'-' } else { c.is_ascii_hexdigit() && !c.is_ascii_uppercase() })
        || text.trim().is_empty() || text.len() > 32768 || text.trim_start().starts_with('<') || (text.trim_start().starts_with('/') && !["/cost", "/context", "/clear", "/compact"].contains(&text.as_str()) && !valid_rename(&text))
        || text.chars().any(|c| c.is_control() && c != '\n' && c != '\t') {
        return Err("Invalid bounded plain-text submission.".into());
    }
    let state = state.0.lock().await;
    let connection = state.as_ref().ok_or("Connect first. Nothing sent.")?;
    if connection.child.is_none() { return Err("Disconnected. Nothing sent; reconnect explicitly.".into()); }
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
        || payload["provider"].as_str().map_or(true, |p| !["local", "openai", "deepgram"].contains(&p))
        || payload["mime"].as_str().map_or(true, |m| !["audio/webm", "audio/mp4", "audio/ogg"].contains(&m))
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
        .invoke_handler(tauri::generate_handler![app_info, connect, disconnect, get_json, send_prompt, model_select, reconcile_submission, queue_action, dictation_transcribe, upload_attachment])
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
