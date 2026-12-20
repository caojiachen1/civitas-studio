use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::time::Duration;
use std::{
    fs,
    io::{self, Write},
    path::Path,
    sync::atomic::{AtomicU64, Ordering},
};

mod cycles;
mod mcp;

// Keep the original file intact if writing or flushing the replacement fails.
fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    static SERIAL: AtomicU64 = AtomicU64::new(0);
    let mut temporary = path.to_owned();
    let mut file = loop {
        let serial = SERIAL.fetch_add(1, Ordering::Relaxed);
        temporary.set_file_name(format!(".civitas-{}-{serial}.tmp", std::process::id()));
        if temporary == path {
            continue;
        }
        match fs::File::create_new(&temporary) {
            Err(err) if err.kind() == io::ErrorKind::AlreadyExists => continue,
            other => break other?,
        }
    };
    let result = file.write_all(bytes).and_then(|_| file.sync_all());
    drop(file);
    let result = result.and_then(|_| fs::rename(&temporary, path));
    if result.is_err() {
        let _ = fs::remove_file(temporary);
    }
    result
}

#[tauri::command]
fn save_file(path: String, base64_data: String) -> Result<(), String> {
    let bytes = STANDARD.decode(base64_data).map_err(|e| e.to_string())?;
    write_atomic(Path::new(&path), &bytes).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_file_base64(path: String) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    Ok(STANDARD.encode(bytes))
}

#[derive(Deserialize, Serialize)]
struct AiMessage {
    role: String,
    content: serde_json::Value,
}

#[tauri::command]
async fn ai_chat(
    base_url: String,
    api_key: String,
    model: String,
    messages: Vec<AiMessage>,
    temperature: f32,
) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|error| format!("创建网络客户端失败：{error}"))?;
    let body = serde_json::json!({
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": 1800,
    });
    let mut request = client
        .post(&base_url)
        .header("Content-Type", "application/json")
        .json(&body);
    if !api_key.trim().is_empty() {
        request = request.bearer_auth(api_key.trim());
    }
    let response = request
        .send()
        .await
        .map_err(|error| format!("无法连接模型接口：{error}"))?;
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|error| format!("读取模型响应失败：{error}"))?;
    if !status.is_success() {
        let snippet: String = text.chars().take(600).collect();
        return Err(format!("接口返回 {}：{}", status.as_u16(), snippet));
    }
    let json: serde_json::Value =
        serde_json::from_str(&text).map_err(|error| format!("接口响应不是有效 JSON：{error}"))?;
    json.get("choices")
        .and_then(|choices| choices.get(0))
        .and_then(|choice| choice.get("message"))
        .and_then(|message| message.get("content"))
        .map(|content| {
            content
                .as_str()
                .map(|text| text.to_string())
                .unwrap_or_else(|| content.to_string())
        })
        .ok_or_else(|| "模型响应中缺少 choices[0].message.content。".to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(std::sync::Arc::new(mcp::McpManager::default()))
        .manage(cycles::RenderState::default())
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                use tauri::Manager;
                window.state::<cycles::RenderState>().cancel();
            }
        })
        .invoke_handler(tauri::generate_handler![
            cycles::cycles_available,
            cycles::cycles_render,
            cycles::cycles_cancel,
            save_file,
            read_file_base64,
            ai_chat,
            mcp::mcp_status,
            mcp::mcp_start,
            mcp::mcp_stop,
            mcp::mcp_respond
        ])
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_save_replaces_complete_content_and_cleans_up_on_error() -> io::Result<()> {
        let folder = std::env::temp_dir().join(format!("civitas-save-test-{}", std::process::id()));
        fs::create_dir(&folder)?;
        let path = folder.join("项目.civitas");
        write_atomic(&path, b"previous version")?;
        write_atomic(&path, b"next")?;
        assert_eq!(fs::read(&path)?, b"next");
        let dir = folder.join("directory");
        fs::create_dir(&dir)?;
        assert!(write_atomic(&dir, b"content").is_err());
        assert_eq!(fs::read_dir(&folder)?.count(), 2);
        fs::remove_file(path)?;
        fs::remove_dir(dir)?;
        fs::remove_dir(folder)
    }
}
