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
        return Err("Enter the companion bearer token (printable ASCII, no spaces).".into());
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
    if path == "/api/threads" || path == "/api/dictation/providers" {
        return Ok(());
    }
    if let Some(query) = path.strip_prefix("/api/messages?").or_else(|| path.strip_prefix("/api/submission?")).or_else(|| path.strip_prefix("/api/queue?")) {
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
        .bearer_auth(&connection.token)
        .send()
        .await
        .map_err(|_| "Companion unavailable.")?;
    if !response.status().is_success() {
        return Err(if response.status().as_u16() == 401 {
            "Companion rejected the token."
        } else {
            "Companion request failed."
        }
        .into());
    }
    response
        .json()
        .await
        .map_err(|_| "Invalid companion response.".into())
}
async fn ready(connection: &mut Connection) -> Result<(), String> {
    match tokio::time::timeout(Duration::from_secs(15), wait_ready(connection)).await {
        Ok(result) => result,
        Err(_) => {
            connection.stop();
            Err("SSH/companion health check timed out.".into())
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
            Ok(value) if value["status"] == "ok" && value["mode"] == "read-only" => return Ok(()),
            Err(error) if error == "Companion rejected the token." => {
                connection.stop();
                return Err(error);
            }
            _ => {}
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    connection.stop();
    Err("Companion health check failed. Check the token and ensure the companion is already listening on remote 127.0.0.1:4317.".into())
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
        .ok_or("Connect to an existing companion first.")?;
    if connection.child.is_none() {
        if Instant::now() < connection.retry_after {
            return Err("Disconnected. Waiting to retry.".into());
        }
        if let Err(error) = ready(connection).await {
            connection.retry_after = Instant::now() + Duration::from_secs(10);
            if error == "Companion rejected the token." || error.starts_with("SSH exited.") {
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
            if error == "Companion rejected the token." || error.starts_with("SSH exited.") {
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
async fn send_prompt(thread: String, request_id: String, text: String, confirmed_clear: Option<bool>, confirmed_compact: Option<bool>, state: tauri::State<'_, Backend>) -> Result<Value, String> {
    if (text == "/clear" && confirmed_clear != Some(true)) || (text != "/clear" && confirmed_clear.is_some())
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
    if confirmed_clear == Some(true) { payload["confirmed_clear"] = serde_json::json!(true); }
    if confirmed_compact == Some(true) { payload["confirmed_compact"] = serde_json::json!(true); }
    let response = client.post(format!("http://127.0.0.1:{}/api/send", connection.port))
        .bearer_auth(&connection.token)
        .json(&payload)
        .send().await.map_err(|_| "Delivery unknown. Inspect submission status; do not resend.")?;
    if !response.status().is_success() { return Err("Submission not confirmed. Inspect status; do not resend.".into()); }
    response.json().await.map_err(|_| "Delivery unknown. Inspect status; do not resend.".into())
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
    if object.len() != 2 + extras.len() || object.keys().any(|k| k != "action" && k != "thread" && !extras.contains(&k.as_str())) { return Err("Invalid queue fields".into()); }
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
    let response = client.post(format!("http://127.0.0.1:{}/api/queue", connection.port)).bearer_auth(&connection.token).json(&payload).send().await.map_err(|_| "Queue action unknown; inspect status, never retry blindly")?;
    if !response.status().is_success() { return Err("Queue action unconfirmed; inspect status".into()); }
    response.json().await.map_err(|_| "Queue response unknown; inspect status".into())
}
#[tauri::command]
async fn dictation_transcribe(payload: Value, state: tauri::State<'_, Backend>) -> Result<Value, String> {
    // Bound IPC before serialization; the companion validates encoding, decoded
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
        .bearer_auth(&token).header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(body).send().await.map_err(|_| "Transcription not confirmed; no automatic retry.")?;
    if !response.status().is_success() { return Err("Transcription failed; check companion provider configuration. No automatic retry.".into()); }
    response.json().await.map_err(|_| "Invalid transcription response; no automatic retry.".into())
}
fn main() {
    tauri::Builder::default()
        .manage(Backend::default())
        .invoke_handler(tauri::generate_handler![connect, disconnect, get_json, send_prompt, queue_action, dictation_transcribe])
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
