// Each provider returns different envelopes for JSON and SSE. Keep answer text
// separate from reasoning and reject incomplete streams instead of grading them.
use crate::Res;
use lmfpd::Api;
use serde::Serialize;
use serde_json::Value;

#[derive(Serialize, Default, Debug)]
pub struct Reply {
    pub text: String,
    pub model: Option<String>,
    pub elapsed: u64,
    pub first_ms: Option<u64>,
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
}
#[derive(Default)]
pub struct Decoder {
    line: Vec<u8>,
    event: String,
    pub reply: Reply,
    done: bool,
    pub terminal: bool,
}
fn text(v: &Value) -> &str {
    v.as_str().unwrap_or_default()
}
fn parts(v: &Value) -> impl Iterator<Item = &Value> {
    v.as_array().into_iter().flatten()
}
fn answer(content: &Value) -> String {
    if let Some(s) = content.as_str() {
        return s.into();
    }
    parts(content)
        .filter(|p| matches!(text(&p["type"]), "text" | "output_text" | "") && p["thought"] != true)
        .map(|p| text(&p["text"]))
        .collect()
}
fn output(v: &Value) -> String {
    if let Some(s) = v["output_text"].as_str() {
        return s.into();
    }
    parts(&v["output"])
        .filter(|m| text(&m["type"]) == "message")
        .map(|m| answer(&m["content"]))
        .collect()
}
fn finish_reason(reason: &str) -> Res<()> {
    match reason {
        "length" | "max_tokens" | "max_output_tokens" | "MAX_TOKENS" => {
            Err("达到输出上限，回答已截断。可在连接管理中调高输出上限。".into())
        }
        "content_filter" | "SAFETY" | "BLOCKLIST" | "PROHIBITED_CONTENT" | "refusal" => {
            Err("上游未返回可用回答，内容可能被过滤".into())
        }
        _ => Ok(()),
    }
}
fn tokens(usage: &Value, keys: &[&str]) -> Option<u64> {
    keys.iter().find_map(|k| usage[k].as_u64())
}
impl Decoder {
    fn metadata(&mut self, v: &Value) {
        if let Some(m) = v["model"].as_str().or(v["modelVersion"].as_str()) {
            self.reply.model = Some(m.chars().take(220).collect());
        }
        let u = if v["usage"].is_object() {
            &v["usage"]
        } else {
            &v["usageMetadata"]
        };
        self.reply.input_tokens = tokens(u, &["input_tokens", "prompt_tokens", "promptTokenCount"])
            .or(self.reply.input_tokens);
        self.reply.output_tokens = tokens(
            u,
            &["output_tokens", "completion_tokens", "candidatesTokenCount"],
        )
        .or(self.reply.output_tokens);
    }
    fn consume(&mut self, api: Api, v: &Value, stream: bool) -> Res<()> {
        if !v["error"].is_null()
            || matches!(text(&v["type"]), "error" | "response.failed")
            || v["status"] == "failed"
        {
            return Err("服务端返回错误，请检查接口、模型与请求参数".into());
        }
        if v["type"] == "response.incomplete"
            || v["status"] == "incomplete"
            || v["response"]["status"] == "incomplete"
        {
            return Err("上游报告生成未完成，请检查输出长度限制".into());
        }
        self.metadata(v);
        match api {
            Api::Responses => {
                let r = if v["response"].is_object() {
                    &v["response"]
                } else {
                    v
                };
                self.metadata(r);
                match text(&v["type"]) {
                    "response.output_text.delta" => self.reply.text.push_str(text(&v["delta"])),
                    "response.output_text.done" if self.reply.text.is_empty() => {
                        self.reply.text.push_str(text(&v["text"]))
                    }
                    "response.completed" => {
                        self.done = true;
                        let complete = output(r);
                        if !complete.is_empty() {
                            self.reply.text = complete;
                        }
                    }
                    _ if !stream => self.reply.text = output(r),
                    _ => {}
                }
            }
            Api::ChatCompletions => {
                let c = &v["choices"][0];
                let reason = text(&c["finish_reason"]);
                finish_reason(reason)?;
                if !reason.is_empty() {
                    self.done = true;
                }
                let msg = if c["delta"].is_object() {
                    &c["delta"]
                } else {
                    &c["message"]
                };
                self.reply.text.push_str(&answer(&msg["content"]));
            }
            Api::Messages => {
                finish_reason(text(&v["stop_reason"]))?;
                finish_reason(text(&v["delta"]["stop_reason"]))?;
                match text(&v["type"]) {
                    "message_start" => self.metadata(&v["message"]),
                    "content_block_start" if v["content_block"]["type"] == "text" => {
                        self.reply.text.push_str(text(&v["content_block"]["text"]))
                    }
                    "content_block_delta" if v["delta"]["type"] == "text_delta" => {
                        self.reply.text.push_str(text(&v["delta"]["text"]))
                    }
                    "message_stop" => self.done = true,
                    _ if !stream => self.reply.text = answer(&v["content"]),
                    _ => {}
                }
            }
            Api::Gemini => {
                let c = &v["candidates"][0];
                let reason = text(&c["finishReason"]);
                finish_reason(reason)?;
                if !reason.is_empty() {
                    self.done = true;
                }
                self.reply.text.push_str(&answer(&c["content"]["parts"]));
            }
        }
        if self.reply.text.len() > 4 * 1024 * 1024 {
            return Err("单次回答超过 4 MiB".into());
        }
        Ok(())
    }
    pub fn json(&mut self, api: Api, body: &[u8]) -> Res<()> {
        let v: Value = serde_json::from_slice(body)
            .map_err(|_| "上游未返回有效 JSON，请检查接口地址和流式选项")?;
        self.consume(api, &v, false)?;
        self.done = true;
        Ok(())
    }
    fn dispatch(&mut self, api: Api) -> Res<()> {
        let s = std::mem::take(&mut self.event);
        let s = s.trim();
        if s.is_empty() {
            return Ok(());
        }
        if s == "[DONE]" {
            self.done = true;
            self.terminal = true;
            return Ok(());
        }
        let frame: Value = serde_json::from_str(s).map_err(|_| "流式响应格式错误或已截断")?;
        self.consume(api, &frame, true)?;
        self.terminal |= self.done && !matches!(api, Api::ChatCompletions);
        Ok(())
    }
    fn newline(&mut self, api: Api) -> Res<()> {
        let line = std::str::from_utf8(&self.line)
            .map_err(|_| "流式回答不是 UTF-8 编码")?
            .trim_end_matches('\r')
            .trim_start_matches('\u{feff}');
        if line.is_empty() {
            self.dispatch(api)?;
        } else if let Some(s) = line.strip_prefix("data:") {
            if !self.event.is_empty() {
                self.event.push('\n');
            }
            self.event.push_str(s.trim_start());
        }
        self.line.clear();
        Ok(())
    }
    pub fn push(&mut self, api: Api, buf: &[u8]) -> Res<()> {
        for bytes in buf.split_inclusive(|b| *b == b'\n') {
            if let Some(line) = bytes.strip_suffix(b"\n") {
                self.line.extend_from_slice(line);
                self.newline(api)?;
            } else {
                self.line.extend_from_slice(bytes)
            }
        }
        Ok(())
    }
    pub fn finish(mut self, api: Api, secret: &str) -> Res<Reply> {
        if !self.line.is_empty() {
            self.newline(api)?;
        }
        self.dispatch(api)?;
        if !self.done {
            return Err("连接提前结束，未收到完整的结束事件".into());
        }
        if self.reply.text.trim().is_empty() {
            return Err("模型没有返回正文，请检查接口类型、推理强度与输出上限".into());
        }
        if !secret.is_empty() {
            self.reply.text = self.reply.text.replace(secret, "[已隐藏]");
            self.reply.model = self.reply.model.map(|x| x.replace(secret, "[已隐藏]"));
        }
        Ok(self.reply)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fragmented_utf8_streams() {
        let examples = [
            (
                Api::Responses,
                r#"{"type":"response.output_text.delta","delta":"鹈鹕"}
{"type":"response.completed","response":{"model":"m1","usage":{"output_tokens":2}}}"#,
            ),
            (
                Api::Messages,
                r#"{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"skip"}}
{"type":"content_block_delta","delta":{"type":"text_delta","text":"鹈鹕"}}
{"type":"message_stop"}"#,
            ),
            (
                Api::ChatCompletions,
                r#"{"choices":[{"delta":{"content":"鹈鹕"}}]}
[DONE]"#,
            ),
            (
                Api::Gemini,
                r#"{"candidates":[{"content":{"parts":[{"thought":true,"text":"skip"},{"text":"鹈鹕"}]},"finishReason":"STOP"}]}"#,
            ),
        ];
        for (api, data) in examples {
            let mut decoder = Decoder::default();
            for frame in data.lines() {
                for b in format!(":ping\r\ndata: {frame}\r\n\r\n")
                    .as_bytes()
                    .chunks(1)
                {
                    decoder.push(api, b).unwrap();
                }
            }
            assert_eq!(decoder.finish(api, "fake").unwrap().text, "鹈鹕");
        }
    }
    #[test]
    fn json_formats() {
        for (api, data) in [
            (
                Api::Responses,
                r#"{"output":[{"type":"message","content":[{"type":"output_text","text":"answer"}]}]}"#,
            ),
            (
                Api::ChatCompletions,
                r#"{"choices":[{"message":{"content":"answer"}}]}"#,
            ),
            (
                Api::Messages,
                r#"{"content":[{"type":"thinking","thinking":"skip"},{"type":"text","text":"answer"}]}"#,
            ),
            (
                Api::Gemini,
                r#"{"candidates":[{"content":{"parts":[{"text":"answer"}]}}]}"#,
            ),
        ] {
            let mut d = Decoder::default();
            d.json(api, data.as_bytes()).unwrap();
            assert_eq!(d.finish(api, "fake").unwrap().text, "answer");
        }
    }
    #[test]
    fn rejects_incomplete_and_redacts() {
        let mut d = Decoder::default();
        d.push(
            Api::Responses,
            b"data: {\"type\":\"response.output_text.delta\",\"delta\":\"text\"}\n\n",
        )
        .unwrap();
        assert!(d.finish(Api::Responses, "test").is_err());
        let mut d = Decoder::default();
        assert!(
            d.json(
                Api::ChatCompletions,
                br#"{"choices":[{"finish_reason":"length"}]}"#
            )
            .is_err()
        );
        let mut d = Decoder::default();
        d.json(
            Api::Responses,
            br#"{"model":"token","output_text":"word token"}"#,
        )
        .unwrap();
        let r = d.finish(Api::Responses, "token").unwrap();
        assert!(!serde_json::to_string(&r).unwrap().contains("token\""));
    }
}
