use axum::{
    extract::{rejection::JsonRejection, Path, Request, State},
    http::{header::CONTENT_TYPE, HeaderMap, HeaderValue, StatusCode},
    middleware::{from_fn_with_state, Next},
    response::{
        sse::{Event, KeepAlive, Sse},
        IntoResponse, Response,
    },
    routing::{get, post},
    Json, Router,
};
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, VecDeque},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, State as TauriState};
use tokio::sync::oneshot;
use tokio_stream::{wrappers::IntervalStream, StreamExt};

#[derive(Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpStatus {
    pub running: bool,
    pub port: u16,
    pub token_required: bool,
    pub log: Vec<CallLog>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CallLog {
    pub timestamp: u64,
    pub tool: String,
    pub ok: bool,
    pub duration_ms: u64,
    pub error: Option<String>,
}

pub struct McpManager {
    pending: tokio::sync::Mutex<HashMap<String, oneshot::Sender<Result<Value, String>>>>,
    server: tokio::sync::Mutex<Option<Shutdown>>,
    info: Mutex<McpStatus>,
    log: Mutex<VecDeque<CallLog>>,
    counter: AtomicU64,
}

impl Default for McpManager {
    fn default() -> Self {
        Self {
            pending: tokio::sync::Mutex::new(HashMap::new()),
            server: tokio::sync::Mutex::new(None),
            info: Mutex::new(McpStatus::default()),
            log: Mutex::new(VecDeque::new()),
            counter: AtomicU64::new(0),
        }
    }
}

impl McpManager {
    fn status(&self) -> McpStatus {
        let mut info = self.info.lock().unwrap().clone();
        info.log = self.log.lock().unwrap().iter().cloned().collect();
        info
    }

    fn push_log(&self, entry: CallLog) {
        let mut log = self.log.lock().unwrap();
        log.push_front(entry);
        while log.len() > 80 {
            log.pop_back();
        }
    }
}

#[derive(Clone)]
struct ServerState {
    app: AppHandle,
    manager: Arc<McpManager>,
    token: String,
    port: u16,
}

#[tauri::command]
pub fn mcp_status(manager: TauriState<'_, Arc<McpManager>>) -> McpStatus {
    manager.status()
}

type Shutdown = oneshot::Sender<oneshot::Sender<()>>;

// Wait for the listener to drop before reusing its port or publishing new status.
async fn stop_server(shutdown: Option<Shutdown>) {
    if let Some(shutdown) = shutdown {
        let (tx, rx) = oneshot::channel();
        if shutdown.send(tx).is_ok() {
            let _ = rx.await;
        }
    }
}

#[tauri::command]
pub async fn mcp_stop(manager: TauriState<'_, Arc<McpManager>>) -> Result<McpStatus, String> {
    let mut server = manager.server.lock().await;
    stop_server(server.take()).await;
    Ok(manager.status())
}

#[tauri::command]
pub async fn mcp_start(
    app: AppHandle,
    manager: TauriState<'_, Arc<McpManager>>,
    port: u16,
    token: String,
) -> Result<McpStatus, String> {
    let mut server = manager.server.lock().await;
    stop_server(server.take()).await;
    let base_port = if port == 0 { 8971 } else { port };
    let mut listener = None;
    let mut chosen_port = base_port;
    for offset in 0..24u16 {
        let candidate = base_port.saturating_add(offset);
        if let Ok(bound) = tokio::net::TcpListener::bind(("127.0.0.1", candidate)).await {
            listener = Some(bound);
            chosen_port = candidate;
            break;
        }
    }
    let listener = listener.ok_or_else(|| "无法绑定 127.0.0.1 上的 MCP 端口。".to_string())?;
    let manager_arc = manager.inner().clone();
    {
        let mut info = manager_arc.info.lock().unwrap();
        info.running = true;
        info.port = chosen_port;
        info.token_required = !token.trim().is_empty();
    }
    let state = Arc::new(ServerState {
        app,
        manager: manager_arc.clone(),
        token: token.trim().to_string(),
        port: chosen_port,
    });
    let router = Router::new()
        .route(
            "/mcp",
            post(handle_mcp).get(handle_sse).delete(handle_delete),
        )
        .route("/api", get(handle_discovery))
        .route("/api/tools/{tool}", post(handle_rest_tool))
        .layer(from_fn_with_state(state.clone(), guard_local_request))
        .layer(axum::middleware::map_response(json_charset))
        .with_state(state);
    let (shutdown_tx, shutdown_rx) = oneshot::channel::<oneshot::Sender<()>>();
    *server = Some(shutdown_tx);
    let task_manager = manager_arc.clone();
    tauri::async_runtime::spawn(async move {
        let stopped = tokio::select! {
            result = axum::serve(listener, router) => {
                if let Err(error) = result {
                    eprintln!("mcp server error: {error}");
                }
                None
            }
            ack = shutdown_rx => ack.ok()
        };
        task_manager.info.lock().unwrap().running = false;
        if let Some(ack) = stopped {
            let _ = ack.send(());
        }
    });
    Ok(manager_arc.status())
}

#[tauri::command]
pub async fn mcp_respond(
    manager: TauriState<'_, Arc<McpManager>>,
    id: String,
    ok: bool,
    result: Option<Value>,
    error: Option<String>,
) -> Result<(), String> {
    let sender = manager.pending.lock().await.remove(&id);
    if let Some(sender) = sender {
        let payload = if ok {
            Ok(result.unwrap_or(Value::Null))
        } else {
            Err(error.unwrap_or_else(|| "工具执行失败".to_string()))
        };
        let _ = sender.send(payload);
    }
    Ok(())
}

async fn guard_local_request(
    State(state): State<Arc<ServerState>>,
    request: Request,
    next: Next,
) -> Response {
    let headers = request.headers();
    let host = headers
        .get("host")
        .and_then(|v| v.to_str().ok())
        .or_else(|| request.uri().authority().map(|v| v.as_str()))
        .unwrap_or_default();
    if host != format!("127.0.0.1:{}", state.port) && host != format!("localhost:{}", state.port) {
        return StatusCode::FORBIDDEN.into_response();
    }
    if let Some(origin) = headers.get("origin") {
        if origin.as_bytes() != format!("http://{host}").as_bytes() {
            return StatusCode::FORBIDDEN.into_response();
        }
    }
    if !is_authorized(headers, &state.token) {
        return unauthorized();
    }
    next.run(request).await
}

// Windows PowerShell 5.1 assumes a legacy encoding without an explicit charset.
async fn json_charset(mut response: Response) -> Response {
    if let Some(content_type) = response.headers_mut().get_mut(CONTENT_TYPE) {
        if content_type == "application/json" {
            *content_type = HeaderValue::from_static("application/json; charset=utf-8");
        }
    }
    response
}

fn is_authorized(headers: &HeaderMap, token: &str) -> bool {
    if token.is_empty() {
        return true;
    }
    if let Some(value) = headers.get("authorization").and_then(|v| v.to_str().ok()) {
        if let Some(rest) = value.strip_prefix("Bearer ") {
            if rest.trim() == token {
                return true;
            }
        }
    }
    if let Some(value) = headers.get("x-mcp-token").and_then(|v| v.to_str().ok()) {
        if value.trim() == token {
            return true;
        }
    }
    false
}

fn unauthorized() -> Response {
    (
        StatusCode::UNAUTHORIZED,
        Json(json!({ "error": "invalid or missing MCP token" })),
    )
        .into_response()
}

async fn dispatch(
    state: &ServerState,
    method: &str,
    tool: Option<String>,
    args: Value,
) -> Result<Value, String> {
    let seq = state.manager.counter.fetch_add(1, Ordering::Relaxed);
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let id = format!("{now:x}-{seq:x}");
    let (tx, rx) = oneshot::channel();
    state.manager.pending.lock().await.insert(id.clone(), tx);
    let seconds = if tool.as_deref() == Some("get_screenshot") && args["renderer"] == "cycles" {
        1800
    } else {
        120
    };
    let payload = json!({
        "id": id,
        "method": method,
        "tool": tool,
        "args": args,
    });
    if let Err(error) = state.app.emit("mcp:request", payload) {
        state.manager.pending.lock().await.remove(&id);
        return Err(format!("无法把请求发送到编辑器：{error}"));
    }
    match tokio::time::timeout(Duration::from_secs(seconds), rx).await {
        Ok(Ok(result)) => result,
        Ok(Err(_)) => Err("MCP 请求通道已关闭。".to_string()),
        Err(_) => {
            state.manager.pending.lock().await.remove(&id);
            Err(format!("工具执行超时（{seconds} 秒）。"))
        }
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn rpc_result(id: Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

fn rpc_error(id: Value, code: i64, message: &str) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": { "code": code, "message": message }
    })
}

async fn call_tool(state: &ServerState, name: &str, args: Value) -> Result<Value, String> {
    let started = Instant::now();
    let result = dispatch(state, "tools/call", Some(name.to_string()), args).await;
    let duration_ms = started.elapsed().as_millis() as u64;
    let ok = match &result {
        Ok(value) => value.get("ok").and_then(|v| v.as_bool()).unwrap_or(true),
        Err(_) => false,
    };
    state.manager.push_log(CallLog {
        timestamp: now_ms(),
        tool: name.to_string(),
        ok,
        duration_ms,
        error: match &result {
            Err(message) => Some(message.clone()),
            Ok(value) if !ok => value["error"].as_str().map(str::to_owned),
            _ => None,
        },
    });
    result
}

fn tool_content(value: &Value) -> (Vec<Value>, Value) {
    let mut structured = value.clone();
    let mut content: Vec<Value> = Vec::new();
    let images = value
        .pointer("/data/images")
        .and_then(|entry| entry.as_array())
        .or_else(|| value.get("images").and_then(|entry| entry.as_array()));
    if let Some(images) = images {
        for image in images {
            let Some(data) = image.get("data").and_then(|entry| entry.as_str()) else {
                continue;
            };
            let mime = image
                .get("mime")
                .and_then(|entry| entry.as_str())
                .unwrap_or("image/jpeg");
            content.push(json!({ "type": "image", "data": data, "mimeType": mime }));
        }
    }
    let image_path = if structured.pointer("/data/images").is_some() {
        "/data/images"
    } else {
        "/images"
    };
    if let Some(images) = structured
        .pointer_mut(image_path)
        .and_then(|entry| entry.as_array_mut())
    {
        for image in images {
            if let Some(object) = image.as_object_mut() {
                if let Some(data) = object.remove("data") {
                    if let Some(text) = data.as_str() {
                        let bytes = text.trim_end_matches('=').len() * 6 / 8;
                        object.insert("bytes".to_string(), json!(bytes));
                    }
                }
            }
        }
    }
    let text = serde_json::to_string_pretty(&structured).unwrap_or_else(|_| "{}".to_string());
    content.push(json!({ "type": "text", "text": text }));
    (content, structured)
}

async fn handle_mcp(
    State(state): State<Arc<ServerState>>,
    payload: Result<Json<Value>, JsonRejection>,
) -> Response {
    let payload = match payload {
        Ok(Json(value)) => value,
        Err(error) => {
            return (
                error.status(),
                Json(rpc_error(
                    Value::Null,
                    -32700,
                    "Expected UTF-8 application/json",
                )),
            )
                .into_response()
        }
    };
    if payload["jsonrpc"] != "2.0" || !payload["method"].is_string() {
        return (
            StatusCode::BAD_REQUEST,
            Json(rpc_error(Value::Null, -32600, "Invalid JSON-RPC request")),
        )
            .into_response();
    }
    let id = payload.get("id").cloned();
    let method = payload.get("method").and_then(|v| v.as_str()).unwrap_or("");
    if method.starts_with("notifications/") {
        return StatusCode::ACCEPTED.into_response();
    }
    let Some(id) = id else {
        return StatusCode::ACCEPTED.into_response();
    };
    let response = match method {
        "initialize" => {
            let requested = payload
                .get("params")
                .and_then(|p| p.get("protocolVersion"))
                .and_then(|v| v.as_str())
                .unwrap_or("2025-06-18");
            rpc_result(
                id,
                json!({
                    "protocolVersion": requested,
                    "capabilities": { "tools": {} },
                    "serverInfo": {
                        "name": "civitas-studio",
                        "title": "Civitas Studio",
                        "version": env!("CARGO_PKG_VERSION")
                    }
                }),
            )
        }
        "ping" => rpc_result(id, json!({})),
        "tools/list" => match dispatch(&state, "tools/list", None, json!({})).await {
            Ok(result) => rpc_result(id, result),
            Err(error) => rpc_error(id, -32603, &error),
        },
        "tools/call" => {
            let params = payload.get("params").cloned().unwrap_or_else(|| json!({}));
            let name = params
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            if name.is_empty() {
                rpc_error(id, -32602, "tools/call requires params.name")
            } else {
                let args = params
                    .get("arguments")
                    .cloned()
                    .unwrap_or_else(|| json!({}));
                if !args.is_object() {
                    return Json(rpc_error(
                        id,
                        -32602,
                        "params.arguments must be a JSON object",
                    ))
                    .into_response();
                }
                match call_tool(&state, &name, args).await {
                    Ok(value) => {
                        let is_error = value
                            .get("ok")
                            .and_then(|v| v.as_bool())
                            .map(|ok| !ok)
                            .unwrap_or(false);
                        let (content, structured) = tool_content(&value);
                        rpc_result(
                            id,
                            json!({
                                "content": content,
                                "structuredContent": structured,
                                "isError": is_error
                            }),
                        )
                    }
                    Err(error) => rpc_error(id, -32000, &error),
                }
            }
        }
        _ => rpc_error(id, -32601, &format!("unknown method: {method}")),
    };
    Json(response).into_response()
}

async fn handle_sse() -> Response {
    let stream = IntervalStream::new(tokio::time::interval(Duration::from_secs(20)))
        .map(|_| Ok::<Event, std::convert::Infallible>(Event::default().comment("keepalive")));
    Sse::new(stream)
        .keep_alive(KeepAlive::default())
        .into_response()
}

async fn handle_delete() -> StatusCode {
    StatusCode::OK
}

async fn handle_discovery(State(state): State<Arc<ServerState>>) -> Response {
    Json(json!({
        "name": "civitas-studio",
        "version": env!("CARGO_PKG_VERSION"),
        "description": "Civitas Studio 3D city and building editor",
        "transport": "mcp-http",
        "mcp": "/mcp",
        "rest": "/api/tools/{tool}",
        "auth": if state.token.is_empty() { "none" } else { "bearer" }
    }))
    .into_response()
}

async fn handle_rest_tool(
    State(state): State<Arc<ServerState>>,
    Path(tool): Path<String>,
    payload: Result<Json<Value>, JsonRejection>,
) -> Response {
    let args = match payload {
        Ok(Json(value)) if value.is_object() => value,
        Ok(_) => return (
            StatusCode::BAD_REQUEST,
            Json(json!({"ok": false, "error": "Expected a JSON object. Use {} for no arguments."})),
        ).into_response(),
        Err(error) => return (
            error.status(),
            Json(json!({"ok": false, "error": format!("Send a UTF-8 application/json body. {}", error.body_text())})),
        ).into_response(),
    };
    match call_tool(&state, &tool, args).await {
        Ok(value) => Json(value).into_response(),
        Err(error) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": error })),
        )
            .into_response(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn image_blocks_keep_exact_sizes_and_omit_base64_from_metadata() {
        let images = ["YQ==", "YWI=", "YWJj"].map(|data| json!({"data":data, "mime":"image/png"}));
        let (content, structured) = tool_content(&json!({"data":{"images":images}}));
        for (index, image) in images.iter().enumerate() {
            assert_eq!(content[index]["data"], image["data"]);
            assert_eq!(content[index]["mimeType"], "image/png");
            let meta = &structured["data"]["images"][index];
            assert_eq!(meta["bytes"], index + 1);
            assert!(meta.get("data").is_none());
        }
        assert_eq!(
            serde_json::from_str::<Value>(content[3]["text"].as_str().unwrap()).unwrap(),
            structured
        );
    }
}
