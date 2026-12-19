//! Native system voices for read-back in the macOS desktop app.
//!
//! The web view only lists the basic voices: Enhanced, Premium and Siri voices installed in System Settings
//! (Accessibility > Spoken Content) are hidden from it, although the system speech service has them. This bridge
//! lists every installed voice and speaks with the system `say` tool, so those voices work in the app. Text goes to
//! `say` on stdin (never as an argument), the voice must be one the system lists, and nothing is written to disk or
//! sent over the network. Other platforms report no native voices and the web view's own voices are used.
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};

/// Read-back is capped at 6 pieces of at most 1,200 characters in the UI; allow generous headroom, not unbounded input.
const MAX_TEXT_CHARS: usize = 20_000;

/// Parse the output of `say -v ?` into (name, language tag). A line looks like
/// `Nathan (Enhanced)   en_US    # Hello! My name is Nathan.` and names may contain spaces and parentheses.
pub fn parse_voices(listing: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for line in listing.lines() {
        let Some((head, _sample)) = line.split_once('#') else { continue };
        let head = head.trim_end();
        // The language is the last whitespace-separated token before the sample text.
        let Some(split) = head.rfind(char::is_whitespace) else { continue };
        let (name, lang) = (head[..split].trim(), head[split..].trim());
        let valid_lang = lang.len() >= 4 && lang.len() <= 12 && lang.contains('_')
            && lang.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
        let valid_name = !name.is_empty() && name.len() <= 100 && !name.starts_with('-') && !name.chars().any(char::is_control);
        if valid_lang && valid_name { out.push((name.to_string(), lang.replace('_', "-"))); }
    }
    out
}

/// Bounded plain text: no NULs or other control characters except newline, tab and carriage return.
pub fn valid_text(text: &str) -> bool {
    !text.trim().is_empty()
        && text.chars().count() <= MAX_TEXT_CHARS
        && !text.chars().any(|c| c < ' ' && c != '\n' && c != '\t' && c != '\r')
}

#[cfg(not(target_os = "macos"))]
mod imp {
    use super::*;
    const NO: &str = "Native voices are only available on macOS.";
    #[derive(Default)]
    pub struct NativeVoice;
    impl NativeVoice {
        pub fn voices(&self) -> Value { json!({"voices": []}) }
        pub fn speak(&self, _voice: &str, _text: &str) -> Result<Value, String> { Err(NO.into()) }
        pub fn stop(&self) {}
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use super::*;
    use std::io::Write;
    use std::process::{Child, Command, Stdio};
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::Duration;

    const SAY: &str = "/usr/bin/say";

    #[derive(Default)]
    pub struct NativeVoice {
        /// The speech in progress (id, child). Starting another speech or calling stop kills it.
        slot: Mutex<Option<(u64, Child)>>,
        next: AtomicU64,
        /// Bumped by every stop(), so a speech that is still starting up when stop() runs cancels itself.
        cancel: AtomicU64,
        /// Last voice listing. Listing takes about two seconds, so speaking checks this instead of listing again.
        cache: Mutex<Option<Vec<(String, String)>>>,
    }

    fn installed() -> Vec<(String, String)> {
        Command::new(SAY).args(["-v", "?"]).stdin(Stdio::null()).stderr(Stdio::null()).output().ok()
            .map(|out| parse_voices(&String::from_utf8_lossy(&out.stdout))).unwrap_or_default()
    }

    impl NativeVoice {
        /// Every installed voice, including Enhanced and Premium ones. Listed fresh each call so a voice downloaded
        /// while the app is open shows up.
        pub fn voices(&self) -> Value {
            let list = installed();
            if let Ok(mut cache) = self.cache.lock() { *cache = Some(list.clone()); }
            json!({"voices": list.into_iter().map(|(name, lang)| json!({"name": name, "lang": lang})).collect::<Vec<_>>()})
        }

        fn is_installed(&self, voice: &str) -> bool {
            let cached = self.cache.lock().ok().and_then(|cache| cache.clone());
            let list = cached.unwrap_or_else(|| {
                let list = installed();
                if let Ok(mut cache) = self.cache.lock() { *cache = Some(list.clone()); }
                list
            });
            list.iter().any(|(name, _)| name == voice)
        }

        /// Speak `text` with an installed voice and return when it finishes or is stopped.
        pub fn speak(&self, voice: &str, text: &str) -> Result<Value, String> {
            if !valid_text(text) { return Err("Invalid speech text.".into()); }
            self.stop();
            let epoch = self.cancel.load(Ordering::SeqCst);
            if !self.is_installed(voice) { return Err("Unknown voice.".into()); }
            let mut child = Command::new(SAY).arg("-v").arg(voice)
                .stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null())
                .spawn().map_err(|_| "Cannot start the system speech tool.".to_string())?;
            // Text goes in on stdin, so it can never be read as an option. Dropping the pipe ends the input.
            let written = child.stdin.take().map(|mut pipe| pipe.write_all(text.as_bytes())).unwrap_or(Ok(()));
            if written.is_err() { let _ = child.kill(); let _ = child.wait(); return Err("Cannot send text to the speech tool.".into()); }
            let id = self.next.fetch_add(1, Ordering::SeqCst) + 1;
            {
                let mut slot = self.slot.lock().map_err(|_| "Speech state unavailable.".to_string())?;
                // stop() (or a newer speech) ran while this one was starting: do not start talking after it.
                if self.cancel.load(Ordering::SeqCst) != epoch { let _ = child.kill(); let _ = child.wait(); return Ok(json!({"stopped": true, "ok": true})); }
                *slot = Some((id, child));
            }
            loop {
                std::thread::sleep(Duration::from_millis(40));
                let mut slot = self.slot.lock().map_err(|_| "Speech state unavailable.".to_string())?;
                match slot.as_mut() {
                    Some((current, child)) if *current == id => match child.try_wait() {
                        Ok(Some(status)) => { slot.take(); return Ok(json!({"stopped": false, "ok": status.success()})); }
                        Ok(None) => {}
                        Err(_) => { slot.take(); return Err("Speech tool failed.".into()); }
                    },
                    // Stopped, or replaced by a newer speech.
                    _ => return Ok(json!({"stopped": true, "ok": true})),
                }
            }
        }

        pub fn stop(&self) {
            self.cancel.fetch_add(1, Ordering::SeqCst);
            let taken = self.slot.lock().ok().and_then(|mut slot| slot.take());
            if let Some((_, mut child)) = taken { let _ = child.kill(); let _ = child.wait(); }
        }
    }
}

pub use imp::NativeVoice;
pub type Shared = Arc<NativeVoice>;

#[tauri::command]
pub async fn native_voices(state: tauri::State<'_, Shared>) -> Result<Value, String> {
    // Listing runs a system tool; keep the UI thread free.
    let voices = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || voices.voices()).await.map_err(|_| "Voice task failed.".to_string())
}
#[tauri::command]
pub async fn native_speak(voice: String, text: String, state: tauri::State<'_, Shared>) -> Result<Value, String> {
    if voice.is_empty() || voice.len() > 100 || voice.starts_with('-') || voice.chars().any(char::is_control) { return Err("Invalid voice.".into()); }
    let voices = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || voices.speak(&voice, &text)).await.map_err(|_| "Voice task failed.".to_string())?
}
#[tauri::command]
pub async fn native_speak_stop(state: tauri::State<'_, Shared>) -> Result<(), String> {
    let voices = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || voices.stop()).await.map_err(|_| "Voice task failed.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const LISTING: &str = "Albert              en_US    # Hello! My name is Albert.\n\
Bad News            en_US    # Hello! My name is Bad News.\n\
Eddy (English (UK)) en_GB    # Hello! My name is Eddy.\n\
Nathan (Enhanced)   en_US    # Hello! My name is Nathan.\n\
Amélie              fr_CA    # Bonjour, je m’appelle Amélie.\n\
Ava (Premium)       en_US    # Hello! # not part of the name\n\
-bad                en_US    # option-looking name\n\
no hash here\n\
Broken              x        # bad language\n";

    #[test]
    fn parses_names_with_spaces_and_parentheses() {
        let voices = parse_voices(LISTING);
        let names: Vec<_> = voices.iter().map(|v| v.0.as_str()).collect();
        assert_eq!(names, ["Albert", "Bad News", "Eddy (English (UK))", "Nathan (Enhanced)", "Amélie", "Ava (Premium)"]);
        assert_eq!(voices[3], ("Nathan (Enhanced)".to_string(), "en-US".to_string()));
        assert_eq!(voices[2].1, "en-GB");
    }

    #[test]
    fn rejects_option_looking_names_and_bad_lines() {
        assert!(parse_voices("-v evil   en_US   # x\n-o /tmp/x en_US # y\n").is_empty());
        assert!(parse_voices("").is_empty());
        assert!(parse_voices("garbage without a language # sample").is_empty());
    }

    #[test]
    fn speech_text_is_bounded_plain_text() {
        assert!(valid_text("Hello there.\nSecond line\twith a tab\r\n"));
        assert!(!valid_text("   "));
        assert!(!valid_text("a\u{0}b"));
        assert!(!valid_text("a\u{1b}[31mb"));
        assert!(valid_text(&"x".repeat(MAX_TEXT_CHARS)));
        assert!(!valid_text(&"x".repeat(MAX_TEXT_CHARS + 1)));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn lists_installed_voices_and_refuses_unknown_ones_without_speaking() {
        let bridge = NativeVoice::default();
        let voices = bridge.voices();
        let list = voices["voices"].as_array().unwrap();
        assert!(!list.is_empty(), "this Mac reports no voices");
        assert!(list.iter().all(|v| v["name"].as_str().map_or(false, |n| !n.starts_with('-')) && v["lang"].as_str().map_or(false, |l| l.contains('-'))));
        // Validation happens before anything is spawned, so these make no sound.
        assert!(bridge.speak("No Such Voice", "hello").is_err());
        assert!(bridge.speak("-v", "hello").is_err());
        let first = list[0]["name"].as_str().unwrap().to_string();
        assert!(bridge.speak(&first, "   ").is_err());
        assert!(bridge.speak(&first, "bad\u{0}text").is_err());
        bridge.stop();
    }

    /// Manual: speaks one short sentence through the speakers, then checks that stop() ends a long one early.
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore]
    fn live_speak_and_stop() {
        use std::time::{Duration, Instant};
        let bridge = Arc::new(NativeVoice::default());
        let voices = bridge.voices();
        let list = voices["voices"].as_array().unwrap();
        let name = std::env::var("HARKEN_TEST_VOICE").ok()
            .or_else(|| list.iter().filter_map(|v| v["name"].as_str()).find(|n| n.contains("Enhanced") || n.contains("Premium")).map(String::from))
            .unwrap_or_else(|| list[0]["name"].as_str().unwrap().to_string());
        eprintln!("voice: {name}");
        let started = Instant::now();
        let result = bridge.speak(&name, "Native voice check.").unwrap();
        eprintln!("finished in {:?}: {result}", started.elapsed());
        assert_eq!(result["stopped"], false);
        assert_eq!(result["ok"], true);
        let background = bridge.clone();
        let voice = name.clone();
        let long = std::thread::spawn(move || background.speak(&voice, &"This sentence keeps going and going. ".repeat(40)).unwrap());
        std::thread::sleep(Duration::from_millis(800));
        let stopping = Instant::now();
        bridge.stop();
        let result = long.join().unwrap();
        eprintln!("stopped after {:?}: {result}", stopping.elapsed());
        assert_eq!(result["stopped"], true);
        assert!(stopping.elapsed() < Duration::from_secs(2));
    }
}
