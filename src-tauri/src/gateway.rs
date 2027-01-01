//! Vercel AI Gateway transport. Only native code can read the saved credential.
use serde_json::{Value, json};
use std::{collections::BTreeMap, sync::Mutex, time::Duration};

const BASE: &str = "https://ai-gateway.vercel.sh/v1";
static CREDENTIAL: Mutex<()> = Mutex::new(());

fn credential() -> Result<keyring::Entry, String> {
    if !cfg!(any(windows, target_os = "macos")) {
        return Err(
            "Secure key storage requires Windows Credential Manager or macOS Keychain.".into(),
        );
    }
    keyring::Entry::new(crate::app_settings::PROFILE, "ai-chat-vercel")
        .map_err(|e| format!("Could not open the credential store: {e}"))
}

fn key() -> Result<Option<String>, String> {
    let _guard = CREDENTIAL.lock().unwrap_or_else(|e| e.into_inner());
    match credential()?.get_password() {
        Ok(key) => Ok(Some(key).filter(|key| !key.trim().is_empty())),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("Could not read the Gateway key: {e}")),
    }
}

pub async fn require_key() -> Result<String, String> {
    crate::blocking(|| {
        key()?.ok_or_else(|| "Save a Vercel AI Gateway API key to start chatting.".into())
    })
    .await
}

#[tauri::command]
pub async fn gateway_status() -> Result<bool, String> {
    crate::blocking(|| Ok(key()?.is_some())).await
}

#[tauri::command]
pub async fn gateway_key_save(key: String) -> Result<(), String> {
    crate::blocking(move || {
        let key = key.trim();
        if key.is_empty() || key.chars().any(char::is_whitespace) {
            return Err("Enter a valid Vercel AI Gateway API key.".into());
        }
        let _guard = CREDENTIAL.lock().unwrap_or_else(|e| e.into_inner());
        credential()?
            .set_password(key)
            .map_err(|e| format!("Could not save the Gateway key: {e}"))
    })
    .await
}

#[tauri::command]
pub async fn gateway_key_clear() -> Result<(), String> {
    crate::blocking(|| {
        let _guard = CREDENTIAL.lock().unwrap_or_else(|e| e.into_inner());
        match credential()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(format!("Could not remove the Gateway key: {e}")),
        }
    })
    .await
}

pub fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())
}

async fn checked(request: reqwest::RequestBuilder) -> Result<reqwest::Response, String> {
    let response = request
        .send()
        .await
        .map_err(|e| format!("Gateway connection failed: {e}"))?;
    let code = response.status();
    if code.is_success() {
        return Ok(response);
    }
    Err(match code.as_u16() {
        401 | 403 => "Gateway access denied. Check your API key and model access.".into(),
        402 => "Check your Vercel AI Gateway credit balance.".into(),
        429 => "Gateway rate limit reached. Try again later.".into(),
        _ => format!("Gateway request failed ({code}). Check the model, tools and message size."),
    })
}

#[tauri::command]
pub async fn gateway_models() -> Result<Vec<Value>, String> {
    let response = checked(
        client()?
            .get(format!("{BASE}/models"))
            .bearer_auth(require_key().await?)
            .timeout(Duration::from_secs(30)),
    )
    .await?;
    let data: Value = response
        .json()
        .await
        .map_err(|_| "Could not read the Gateway model list.")?;
    let mut models = BTreeMap::new();
    for item in data["data"].as_array().into_iter().flatten() {
        let Some(id) = item["id"].as_str().filter(|id| !id.is_empty()) else {
            continue;
        };
        if item["type"].as_str().is_some_and(|kind| kind != "language") || id.contains("embedding")
        {
            continue;
        }
        let price = |field: &str| {
            let value = &item["pricing"][field];
            value
                .as_f64()
                .or_else(|| value.as_str()?.parse().ok())
                .map(|n| n * 1_000_000.)
        };
        models.insert(id, json!({"id":id,"name":item["name"].as_str().unwrap_or(id),
            "inputPerMillion":price("input"), "outputPerMillion":price("output"),
            "tags":item["tags"], "inputModalities":item["architecture"]["input_modalities"],
            "efforts":item["reasoning_options"].as_array().into_iter().flatten().find(|v| v["type"] == "effort").map(|v| &v["values"])}));
    }
    if models.is_empty() {
        return Err("Gateway returned no chat models.".into());
    }
    Ok(models.into_values().collect())
}

#[derive(Default)]
struct Call {
    id: String,
    name: String,
    arguments: String,
}

#[derive(Default)]
pub struct Reply {
    pub text: String,
    calls: BTreeMap<u64, Call>,
    finish: Option<String>,
}

impl Reply {
    fn line(
        &mut self,
        bytes: &[u8],
        emit: &mut impl FnMut(&str) -> Result<(), String>,
    ) -> Result<bool, String> {
        let Some(data) = bytes.strip_prefix(b"data:") else {
            return Ok(false);
        };
        if data.trim_ascii() == b"[DONE]" {
            return Ok(true);
        }
        let event: Value = serde_json::from_slice(data).map_err(|_| "Malformed Gateway stream.")?;
        let choice = &event["choices"][0];
        if !event["error"].is_null() || !choice["error"].is_null() {
            return Err("Gateway interrupted the response. Check the model and retry.".into());
        }
        let delta = &choice["delta"];
        if let Some(chunk) = delta["content"].as_str().filter(|s| !s.is_empty()) {
            self.text.push_str(chunk);
            emit(chunk)?;
        }
        for part in delta["tool_calls"].as_array().into_iter().flatten() {
            let index = part["index"].as_u64().ok_or("Missing tool index.")?;
            if index >= 16 {
                return Err("Too many tool calls.".into());
            }
            let call = self.calls.entry(index).or_default();
            call.id.push_str(part["id"].as_str().unwrap_or_default());
            call.name
                .push_str(part["function"]["name"].as_str().unwrap_or_default());
            call.arguments
                .push_str(part["function"]["arguments"].as_str().unwrap_or_default());
        }
        if let Some(reason) = choice["finish_reason"].as_str() {
            self.finish = Some(reason.to_string());
        }
        Ok(false)
    }

    pub fn tools(&self) -> Result<Vec<Value>, String> {
        match self.finish.as_deref() {
            Some("stop") if self.calls.is_empty() && !self.text.trim().is_empty() => {
                return Ok(vec![]);
            }
            Some("tool_calls") if !self.calls.is_empty() => (),
            Some("length") => {
                return Err("The model reached its output limit. Try a smaller request.".into());
            }
            _ => return Err("The Gateway reply was incomplete.".into()),
        }
        self.calls.values().map(|call| {
            if call.id.is_empty() || call.name.is_empty() { return Err("Incomplete tool call.".into()); }
            Ok(json!({"id":call.id,"type":"function","function":{"name":call.name,"arguments":call.arguments}}))
        }).collect()
    }
}

pub async fn stream(
    client: &reqwest::Client,
    key: &str,
    body: Value,
    mut emit: impl FnMut(&str) -> Result<(), String>,
) -> Result<Reply, String> {
    let mut response = checked(
        client
            .post(format!("{BASE}/chat/completions"))
            .bearer_auth(key)
            .json(&body),
    )
    .await?;
    let mut reply = Reply::default();
    let mut pending = Vec::new();
    let mut size = 0;
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Gateway stream disconnected.")?
    {
        size += chunk.len();
        if size > 16 * 1024 * 1024 {
            return Err("Gateway response too large.".into());
        }
        for piece in chunk.split_inclusive(|&b| b == b'\n') {
            pending.extend_from_slice(piece);
            if piece.ends_with(b"\n") {
                if reply.line(&pending, &mut emit)? {
                    return Ok(reply);
                }
                pending.clear();
            }
        }
    }
    if !pending.is_empty() {
        reply.line(&pending, &mut emit)?;
    }
    Ok(reply)
}

#[test]
fn streamed_tool_calls_only_execute_when_complete() {
    let mut reply = Reply::default();
    let mut text = String::new();
    let mut emit = |part: &str| {
        text.push_str(part);
        Ok(())
    };
    let mut event = |reply: &mut Reply, delta: Value, reason: Value| {
        reply
            .line(
                format!(
                    "data: {}",
                    json!({"choices":[{"delta":delta,"finish_reason":reason}]})
                )
                .as_bytes(),
                &mut emit,
            )
            .unwrap();
    };
    event(&mut reply, json!({"content":"Hello"}), Value::Null);
    event(
        &mut reply,
        json!({"tool_calls":[{"index":0,"id":"a","function":{"name":"read_note","arguments":"{\"path\":"}}]}),
        Value::Null,
    );
    assert!(reply.tools().is_err());
    event(
        &mut reply,
        json!({"tool_calls":[{"index":0,"function":{"arguments":"\"A.md\"}"}}]}),
        json!("tool_calls"),
    );
    assert_eq!(
        reply.tools().unwrap()[0]["function"]["arguments"],
        r#"{"path":"A.md"}"#
    );
    assert_eq!(text, "Hello");
}
