use crate::{
    Res, err,
    response::{Decoder, Reply},
    store::Store,
};
use lmfpd::{Api, DetectConfig};
use reqwest::{Client, StatusCode};
use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

#[derive(Default)]
pub struct Jobs(Mutex<HashMap<String, CancellationToken>>);
fn status_error(code: StatusCode) -> String {
    let reason = match code.as_u16() {
        401 | 403 => "认证失败或无访问权限，请核对 API Key 和模型权限",
        404 => "未找到接口或模型，请检查 Base URL 和接口类型",
        408 | 504 => "服务端超时，请稍后重试",
        429 => "额度不足或请求过于频繁",
        400 | 422 => "请求参数被拒绝，请检查接口、模型名、推理强度和输出上限",
        300..=399 => "为保护 API Key，未跟随重定向，请填写最终地址",
        500..=599 => "上游服务异常",
        _ => "请求失败",
    };
    format!("HTTP {} · {reason}", code.as_u16())
}
pub fn client() -> Res<Client> {
    Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(concat!("PelicanLab/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(err)
}
async fn send(
    client: &Client,
    cfg: &DetectConfig,
    prompt: &str,
    limit: Option<u32>,
    timeout: u64,
    mut report: impl FnMut(usize),
) -> Res<Reply> {
    let mut spec = lmfpd::build_request(cfg, prompt).map_err(err)?;
    if let Some(n) = limit {
        if !(1..=131072).contains(&n) {
            return Err("输出上限请填写 1 到 131072 的整数".into());
        }
        match cfg.api {
            Api::Messages => spec.body["max_tokens"] = n.into(),
            Api::Responses => spec.body["max_output_tokens"] = n.into(),
            Api::ChatCompletions => spec.body["max_tokens"] = n.into(),
            Api::Gemini => spec.body["generationConfig"]["maxOutputTokens"] = n.into(),
        }
    }
    let mut req = client.post(spec.url).timeout(Duration::from_secs(timeout));
    for (header, value) in spec.headers {
        req = req.header(header, value);
    }
    let start = Instant::now();
    let mut r = req.json(&spec.body).send().await.map_err(|e| {
        if e.is_timeout() {
            "连接超时"
        } else {
            "连接失败，请检查地址、网络和证书"
        }
    })?;
    if !r.status().is_success() {
        return Err(status_error(r.status()));
    }
    let content = r
        .headers()
        .get("content-type")
        .and_then(|h| h.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    let mut stream = content.contains("event-stream");
    let mut decoder = Decoder::default();
    let mut size = 0;
    let mut raw = Vec::new();
    let mut last_report = Instant::now();
    while let Some(chunk) = r.chunk().await.map_err(|e| {
        if e.is_timeout() {
            "等待回答超时"
        } else {
            "读取回答失败，连接可能已中断"
        }
    })? {
        size += chunk.len();
        if size > 24 * 1024 * 1024 {
            return Err("响应过大，已停止接收".into());
        }
        if !chunk.is_empty() && decoder.reply.first_ms.is_none() {
            decoder.reply.first_ms = Some(start.elapsed().as_millis() as u64);
        }
        if stream {
            decoder.push(cfg.api, &chunk)?;
        } else {
            raw.extend_from_slice(&chunk);
            if raw.starts_with(b"data:") || raw.starts_with(b"event:") {
                stream = true;
                decoder.push(cfg.api, &raw)?;
                raw.clear();
            }
        }
        if decoder.terminal {
            break;
        }
        if last_report.elapsed() >= Duration::from_millis(180) {
            report(size);
            last_report = Instant::now();
        }
    }
    if !stream {
        decoder.json(cfg.api, &raw)?;
    }
    let mut reply = decoder.finish(cfg.api, &cfg.api_key)?;
    reply.elapsed = start.elapsed().as_millis() as u64;
    Ok(reply)
}
#[tauri::command]
pub fn cancel(job: String, jobs: tauri::State<'_, Jobs>) -> Res<()> {
    if let Some(token) = jobs.0.lock().map_err(err)?.get(&job) {
        token.cancel()
    }
    Ok(())
}
#[derive(serde::Deserialize)]
pub struct Query {
    job: String,
    site: String,
    index: usize,
    prompt: String,
    kind: String,
}
#[tauri::command]
pub async fn ask(
    query: Query,
    progress: tauri::ipc::Channel<usize>,
    store: tauri::State<'_, Store>,
    jobs: tauri::State<'_, Jobs>,
    client: tauri::State<'_, Client>,
) -> Res<Reply> {
    let Query {
        job,
        site,
        index,
        prompt,
        kind,
    } = query;
    Uuid::parse_str(&job).map_err(err)?;
    if prompt.trim().is_empty() || prompt.len() > 64 * 1024 {
        return Err("提示词为空或超过 64 KiB".into());
    }
    let (cfg, limit) = store.request(&site, index)?;
    let timeout = match kind.as_str() {
        "ping" => 60,
        "fp" => 180,
        "candy" | "art" => 600,
        _ => return Err("未知测试类型".into()),
    };
    let token = CancellationToken::new();
    {
        let mut running = jobs.0.lock().map_err(err)?;
        if running.len() >= 4 || running.contains_key(&job) {
            return Err("请等待正在执行的请求结束".into());
        }
        running.insert(job.clone(), token.clone());
    }
    let outcome = tokio::select! {
        _=token.cancelled()=>Err("请求已停止".into()),
        r=send(&client,&cfg,&prompt,limit,timeout,|n|{let _=progress.send(n);})=>r,
    };
    jobs.0.lock().map_err(err)?.remove(&job);
    outcome
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::TcpListener,
    };
    fn server(
        body: &'static str,
        status: &'static str,
    ) -> (String, std::thread::JoinHandle<String>) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/v1", l.local_addr().unwrap());
        let thread = std::thread::spawn(move || {
            let (mut s, _) = l.accept().unwrap();
            s.set_read_timeout(Some(Duration::from_secs(4))).unwrap();
            let mut raw = Vec::new();
            loop {
                let mut buf = [0; 2048];
                let n = s.read(&mut buf).unwrap();
                if n == 0 {
                    break;
                }
                raw.extend_from_slice(&buf[..n]);
                let txt = String::from_utf8_lossy(&raw);
                if let Some((h, b)) = txt.split_once("\r\n\r\n") {
                    let len = h
                        .lines()
                        .find_map(|s| {
                            s.to_lowercase()
                                .strip_prefix("content-length: ")?
                                .parse::<usize>()
                                .ok()
                        })
                        .unwrap();
                    if b.len() >= len {
                        break;
                    }
                }
            }
            let ct = if body.starts_with("data:") {
                "text/event-stream"
            } else {
                "application/json"
            };
            write!(s,"HTTP/1.1 {status}\r\nContent-Type: {ct}\r\nLocation: http://127.0.0.1:1/\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",body.len()).unwrap();
            String::from_utf8(raw).unwrap()
        });
        (url, thread)
    }
    #[tokio::test]
    async fn real_local_requests_all_protocols() {
        for (api, path, key, body) in [
            (
                Api::ChatCompletions,
                "/v1/chat/completions",
                "authorization: bearer fakekey",
                "data: {\"choices\":[{\"delta\":{\"content\":\"21\"}}]}\n\ndata: [DONE]\n\n",
            ),
            (
                Api::Responses,
                "/v1/responses",
                "authorization: bearer fakekey",
                r#"{"output_text":"21","usage":{"input_tokens":10}}"#,
            ),
            (
                Api::Gemini,
                "/v1/models/demo:generateContent",
                "x-goog-api-key: fakekey",
                r#"{"candidates":[{"content":{"parts":[{"text":"21"}]}}]}"#,
            ),
            (
                Api::Messages,
                "/v1/messages",
                "x-api-key: fakekey",
                r#"{"content":[{"type":"text","text":"21"}]}"#,
            ),
        ] {
            let (url, server) = server(body, "200 OK");
            let mut cfg = DetectConfig::new(url, "fakekey", "demo");
            cfg.api = api;
            cfg.stream = body.starts_with("data:");
            let reply = send(&client().unwrap(), &cfg, "candy", Some(1337), 5, |_| {})
                .await
                .unwrap();
            let req = server.join().unwrap();
            assert!(req.starts_with(&format!("POST {path} ")));
            assert!(req.to_lowercase().contains(key));
            assert!(req.contains("candy") && req.contains("1337"));
            assert_eq!(reply.text, "21");
        }
    }
    #[tokio::test]
    async fn no_redirect_or_error_echo() {
        let (url, s) = server("fakekey", "307 Temporary Redirect");
        let problem = send(
            &client().unwrap(),
            &DetectConfig::new(url, "fakekey", "demo"),
            "test",
            None,
            4,
            |_| {},
        )
        .await
        .unwrap_err();
        s.join().unwrap();
        assert!(problem.contains("307") && !problem.contains("fakekey"));
    }
}
