use crate::{Res, err};
use lmfpd::{Api, DetectConfig};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::HashMap, path::Path, sync::Mutex};
use uuid::Uuid;

#[derive(Clone, Serialize, Deserialize)]
pub struct Target {
    pub model: String,
    pub effort: String,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Site {
    pub id: String,
    pub name: String,
    pub base_url: String,
    pub api: Api,
    pub stream: bool,
    pub limit: Option<u32>,
    pub models: Vec<Target>,
    pub remember: bool,
    #[serde(default, skip_deserializing)]
    ready: bool,
}
#[derive(Serialize, Deserialize)]
pub struct Record {
    id: String,
    at: i64,
    kind: String,
    origin: String,
    station: String,
    model: String,
    effort: String,
    summary: String,
    elapsed: u64,
    attempts: usize,
    failed: usize,
    #[serde(default)]
    hits: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    candy: Option<Value>,
    #[serde(default)]
    confidence: Option<f64>,
    #[serde(default)]
    version: Option<String>,
}
struct Db {
    conn: Connection,
    keys: HashMap<String, String>,
}
pub struct Store(Mutex<Db>);

// Keep credentials bound to an exact destination, including across portable profiles.
fn key_id(site: &Site) -> String {
    use sha2::{Digest, Sha256};
    let scope = format!("{:?}:{}", site.api, site.base_url);
    let digest: String = Sha256::digest(scope.as_bytes())
        .iter()
        .take(16)
        .map(|b| format!("{b:02x}"))
        .collect();
    format!("{}-{digest}", site.id)
}
fn credential(id: &str) -> Res<keyring::Entry> {
    keyring::Entry::new("io.venuslee.pelicanlab", id).map_err(|_| "无法打开系统凭据库".into())
}
fn forget(id: &str) -> Res<()> {
    match credential(id)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err("系统凭据无法删除，请在凭据管理器检查 Pelican Lab 条目".into()),
    }
}
fn validate_site(s: &mut Site) -> Res<()> {
    s.base_url = s.base_url.trim().trim_end_matches('/').to_owned();
    let url = url::Url::parse(&s.base_url).map_err(|_| "请填写完整的 Base URL")?;
    let local = match url.host() {
        Some(url::Host::Ipv4(ip)) => ip.is_loopback(),
        Some(url::Host::Ipv6(ip)) => ip.is_loopback(),
        Some(url::Host::Domain(name)) => name.eq_ignore_ascii_case("localhost"),
        _ => false,
    };
    if url.scheme() != "https" && !(url.scheme() == "http" && local) {
        return Err("远程地址请使用 HTTPS。本机 localhost 和回环地址可用 HTTP。".into());
    }
    if url.host().is_none()
        || url.password().is_some()
        || !url.username().is_empty()
        || url.fragment().is_some()
        || url.query().is_some()
    {
        return Err("地址中不能包含密钥、查询参数、账号或片段".into());
    }
    s.name = s.name.trim().to_owned();
    if s.name.is_empty() || s.name.len() > 140 || !(1..=128).contains(&s.models.len()) {
        return Err("请填写连接名称和至少一个模型".into());
    }
    if s.limit.is_some_and(|limit| !(1..=131072).contains(&limit)) {
        return Err("输出上限请填写 1 到 131072 的整数".into());
    }
    for target in &mut s.models {
        target.model = target.model.trim().to_owned();
        if target.model.is_empty()
            || target.model.len() > 300
            || target.effort.len() > 18
            || target.model.chars().any(char::is_control)
        {
            return Err("模型名称或推理强度无效".into());
        }
        let mut cfg = DetectConfig::new(&s.base_url, "validation", &target.model);
        cfg.api = s.api;
        cfg.effort = target.effort.clone();
        lmfpd::build_request(&cfg, "test").map_err(err)?;
    }
    Ok(())
}
impl Db {
    fn find(&self, id: &str) -> Res<Site> {
        let raw: String = self
            .conn
            .query_row("SELECT config FROM sites WHERE id=?", [id], |r| r.get(0))
            .optional()
            .map_err(err)?
            .ok_or("连接不存在，请重新选择")?;
        serde_json::from_str(&raw).map_err(err)
    }
    fn key(&self, site: &Site) -> Res<String> {
        if site.remember {
            credential(&key_id(site))?
                .get_password()
                .map_err(|_| "无法读取系统凭据，请重新输入 API Key".into())
        } else {
            self.keys
                .get(&key_id(site))
                .cloned()
                .ok_or_else(|| "本次会话还未输入 API Key，请到连接管理填写".into())
        }
    }
    fn save(&mut self, mut site: Site, key: Option<String>) -> Res<Site> {
        validate_site(&mut site)?;
        let old = if site.id.is_empty() {
            site.id = Uuid::new_v4().to_string();
            None
        } else {
            Some(self.find(&site.id)?)
        };
        let key = key.unwrap_or_default().trim().to_string();
        if key.len() > 2400 || key.chars().any(char::is_control) {
            return Err("API Key 格式无效".into());
        }
        if key.is_empty()
            && old
                .as_ref()
                .is_some_and(|o| o.base_url != site.base_url || o.api != site.api)
        {
            return Err("切换地址或接口时须重新输入 API Key，原密钥不会转发".into());
        }
        let password = if key.is_empty() {
            self.key(old.as_ref().ok_or("请先填写 API Key")?)?
        } else {
            key
        };
        if password.len() >= 6
            && (site.name.contains(&password)
                || site.base_url.contains(&password)
                || site.models.iter().any(|m| m.model.contains(&password)))
        {
            return Err("请勿将 API Key 填入连接名称、地址或模型名".into());
        }
        let tx = self.conn.transaction().map_err(err)?;
        let raw = serde_json::to_string(&site).map_err(err)?;
        tx.execute("INSERT INTO sites(id,config) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET config=excluded.config",params![site.id,raw]).map_err(err)?;
        if site.remember {
            credential(&key_id(&site))?
                .set_password(&password)
                .map_err(|_| "无法保存系统凭据，可取消记住密钥后重试")?;
        }
        if let Some(previous) = &old
            && previous.remember
            && (!site.remember || key_id(previous) != key_id(&site))
            && let Err(e) = forget(&key_id(previous))
        {
            if site.remember {
                let _ = forget(&key_id(&site));
            }
            return Err(e);
        }
        tx.commit().map_err(err)?;
        if let Some(previous) = &old {
            self.keys.remove(&key_id(previous));
        }
        if !site.remember {
            self.keys.insert(key_id(&site), password);
        }
        site.ready = true;
        Ok(site)
    }
}
impl Store {
    pub fn open(dir: &Path) -> Res<Self> {
        let conn = Connection::open(dir.join("pelican.sqlite3")).map_err(err)?;
        conn.execute_batch("PRAGMA journal_mode=WAL;
            PRAGMA secure_delete=ON;
            CREATE TABLE IF NOT EXISTS sites(id TEXT PRIMARY KEY,config TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS history(id TEXT PRIMARY KEY,at INTEGER NOT NULL,meta TEXT NOT NULL,detail TEXT NOT NULL);
            CREATE INDEX IF NOT EXISTS history_time ON history(at DESC);").map_err(err)?;
        Ok(Store(Mutex::new(Db {
            conn,
            keys: HashMap::new(),
        })))
    }
    pub fn request(&self, id: &str, index: usize) -> Res<(DetectConfig, Option<u32>)> {
        let db = self.0.lock().map_err(err)?;
        let mut site = db.find(id)?;
        validate_site(&mut site)?;
        let target = site.models.get(index).ok_or("请重新选择模型")?;
        let mut c = DetectConfig::new(&site.base_url, db.key(&site)?, &target.model);
        c.stream = site.stream;
        c.api = site.api;
        c.effort = target.effort.clone();
        Ok((c, site.limit))
    }
    fn save_record(&self, meta: Record, detail: Value) -> Res<()> {
        Uuid::parse_str(&meta.id).map_err(err)?;
        if !matches!(meta.kind.as_str(), "fp" | "candy" | "art") {
            return Err("无效的记录类型".into());
        }
        let raw = serde_json::to_string(&meta).map_err(err)?;
        let detail = serde_json::to_string(&detail).map_err(err)?;
        if raw.len() > 16384 || detail.len() > 24 * 1024 * 1024 {
            return Err("单条记录过大，未写入历史".into());
        }
        self.0
            .lock()
            .map_err(err)?
            .conn
            .execute(
                "INSERT INTO history(id,at,meta,detail) VALUES(?,?,?,?)",
                params![meta.id, meta.at, raw, detail],
            )
            .map_err(err)?;
        Ok(())
    }
    fn review_candy(&self, id: &str, index: usize, axis: &str, verdict: Option<&str>) -> Res<()> {
        if !matches!(axis, "answer" | "plan" | "proof")
            || !matches!(verdict, None | Some("pass" | "fail" | "review"))
        {
            return Err("无效的复核项".into());
        }
        // Only annotate a scored sample. Never replace the original result or the response.
        let path = format!("$.candy[{index}]");
        let changed = self
            .0
            .lock()
            .map_err(err)?
            .conn
            .execute(
                "UPDATE history SET meta=json_set(meta,?1,?2)
                 WHERE id=?3 AND json_extract(meta,'$.kind')='candy'
                 AND json_type(meta,?4)='object'",
                params![format!("{path}.manual.{axis}"), verdict, id, path],
            )
            .map_err(err)?;
        if changed != 1 {
            return Err("找不到可复核的糖果回答".into());
        }
        Ok(())
    }
    fn history(&self) -> Res<Vec<Record>> {
        let db = self.0.lock().map_err(err)?;
        let mut stmt = db
            .conn
            .prepare("SELECT meta FROM history ORDER BY at DESC,rowid DESC")
            .map_err(err)?;
        stmt.query_map([], |r| r.get::<_, String>(0))
            .map_err(err)?
            .map(|r| serde_json::from_str(&r.map_err(err)?).map_err(err))
            .collect()
    }
    fn detail(&self, id: &str) -> Res<Value> {
        let raw: String = self
            .0
            .lock()
            .map_err(err)?
            .conn
            .query_row("SELECT detail FROM history WHERE id=?", [id], |row| {
                row.get(0)
            })
            .map_err(err)?;
        serde_json::from_str(&raw).map_err(err)
    }
}
#[tauri::command]
pub fn sites(store: tauri::State<'_, Store>) -> Res<Vec<Site>> {
    let db = store.0.lock().map_err(err)?;
    let mut stmt = db
        .conn
        .prepare("SELECT config FROM sites ORDER BY rowid")
        .map_err(err)?;
    let mut out = Vec::new();
    for r in stmt.query_map([], |r| r.get::<_, String>(0)).map_err(err)? {
        let mut s: Site = serde_json::from_str(&r.map_err(err)?).map_err(err)?;
        s.ready = s.remember || db.keys.contains_key(&key_id(&s));
        out.push(s)
    }
    Ok(out)
}
#[tauri::command]
pub async fn save_site(
    site: Site,
    key: Option<String>,
    store: tauri::State<'_, Store>,
) -> Res<Site> {
    store.0.lock().map_err(err)?.save(site, key)
}
#[tauri::command]
pub async fn delete_site(id: String, store: tauri::State<'_, Store>) -> Res<()> {
    let mut db = store.0.lock().map_err(err)?;
    let site = db.find(&id)?;
    if site.remember {
        forget(&key_id(&site))?;
    }
    db.conn
        .execute("DELETE FROM sites WHERE id=?", [&id])
        .map_err(err)?;
    db.keys.remove(&key_id(&site));
    Ok(())
}
#[tauri::command]
pub async fn save_record(meta: Record, detail: Value, store: tauri::State<'_, Store>) -> Res<()> {
    store.save_record(meta, detail)
}
#[tauri::command]
pub async fn review_candy(
    id: String,
    index: usize,
    axis: String,
    verdict: Option<String>,
    store: tauri::State<'_, Store>,
) -> Res<()> {
    store.review_candy(&id, index, &axis, verdict.as_deref())
}
#[tauri::command]
pub async fn history(store: tauri::State<'_, Store>) -> Res<Vec<Record>> {
    store.history()
}
#[tauri::command]
pub async fn detail(id: String, store: tauri::State<'_, Store>) -> Res<Value> {
    store.detail(&id)
}
#[tauri::command]
pub async fn delete_record(id: String, store: tauri::State<'_, Store>) -> Res<()> {
    store
        .0
        .lock()
        .map_err(err)?
        .conn
        .execute("DELETE FROM history WHERE id=?", [id])
        .map_err(err)?;
    Ok(())
}
#[tauri::command]
pub async fn save_text(name: String, text: String) -> Res<bool> {
    let extension = name.rsplit('.').next().ok_or("缺少扩展名")?.to_string();
    if !matches!(extension.as_str(), "svg" | "md" | "json" | "csv" | "txt")
        || name.contains(['\\', '/', ':'])
        || text.len() > 64 * 1024 * 1024
    {
        return Err("文件名或大小不支持".into());
    }
    let file = rfd::AsyncFileDialog::new()
        .set_file_name(name)
        .add_filter(extension.to_uppercase(), &[&extension])
        .save_file()
        .await;
    if let Some(f) = file {
        if f.path()
            .extension()
            .and_then(|p| p.to_str())
            .is_none_or(|x| !extension.eq_ignore_ascii_case(x))
        {
            return Err(format!("请使用 .{extension} 扩展名"));
        }
        f.write(text.as_bytes()).await.map_err(err)?;
        Ok(true)
    } else {
        Ok(false)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    pub fn fixture() -> Site {
        Site {
            id: String::new(),
            name: "集成测试".into(),
            base_url: "https://example.org/v1".into(),
            api: Api::Responses,
            stream: true,
            limit: None,
            models: vec![Target {
                model: "testing".into(),
                effort: String::new(),
            }],
            remember: false,
            ready: false,
        }
    }
    #[test]
    fn session_secret_not_serialized_or_reused_across_endpoints() {
        let temp = crate::test_dir();
        let db = Store::open(temp.path()).unwrap();
        let token = "test-session-credential";
        let mut saved =
            db.0.lock()
                .unwrap()
                .save(fixture(), Some(token.into()))
                .unwrap();
        assert_eq!(db.request(&saved.id, 0).unwrap().0.api_key, token);
        assert!(!serde_json::to_string(&saved).unwrap().contains(token));
        saved.base_url = "https://another.example".into();
        assert!(db.0.lock().unwrap().save(saved.clone(), None).is_err());
        drop(db);
        let db = Store::open(temp.path()).unwrap();
        assert!(db.request(&saved.id, 0).is_err());
        let raw = std::fs::read(temp.path().join("pelican.sqlite3")).unwrap();
        assert!(!String::from_utf8_lossy(&raw).contains(token));
    }
    #[test]
    fn policy_rejects_plain_http_and_query_keys() {
        for (url, valid) in [
            ("http://127.0.0.1:9123/v1", true),
            ("http://localhost:9090", true),
            ("https://example.test/api", true),
            ("http://example.test", false),
            ("https://example.test/?key=hidden", false),
            ("https://user:secret@example.test", false),
        ] {
            let mut s = fixture();
            s.base_url = url.into();
            assert_eq!(validate_site(&mut s).is_ok(), valid);
        }
    }
    #[test]
    fn site_key_is_bound_to_exact_route() {
        let mut s = fixture();
        s.id = Uuid::new_v4().to_string();
        let k = key_id(&s);
        s.api = Api::ChatCompletions;
        assert_ne!(key_id(&s), k);
        s.api = Api::Responses;
        s.base_url.push_str("/other");
        assert_ne!(key_id(&s), k);
    }
    #[test]
    #[ignore = "creates and removes one synthetic credential in the Windows test account"]
    fn synthetic_keyring_roundtrip() {
        let id = format!("pelican-test-{}", Uuid::new_v4());
        let entry = credential(&id).unwrap();
        entry.set_password("not-a-real-api-key").unwrap();
        let actual = entry.get_password();
        forget(&id).unwrap();
        assert_eq!(actual.unwrap(), "not-a-real-api-key");
        assert!(matches!(entry.get_password(), Err(keyring::Error::NoEntry)));
    }
    #[test]
    fn candy_review_roundtrip() {
        let t = crate::test_dir();
        let db = Store::open(t.path()).unwrap();
        let id = Uuid::new_v4().to_string();
        let old = Uuid::new_v4().to_string();
        let mut r = json!({"id":old,"at":1,"kind":"candy","origin":"manual","station":"test",
            "model":"test","effort":"","summary":"命中 21","elapsed":0,"attempts":2,"failed":1,"hits":1});
        let detail = json!({"samples":[{"text":"21"},{"error":"HTTP 429"}]});
        db.save_record(serde_json::from_value(r.clone()).unwrap(), detail.clone())
            .unwrap();
        r["id"] = json!(id);
        r["candy"] = json!([{"hit":true,"answer":"pass","plan":"review","proof":"review"},null]);
        db.save_record(serde_json::from_value(r).unwrap(), detail.clone())
            .unwrap();
        assert!(db.review_candy(&old, 0, "proof", Some("pass")).is_err());
        assert!(db.review_candy(&id, 1, "proof", Some("pass")).is_err());
        assert!(db.review_candy(&id, 0, "hit", Some("fail")).is_err());
        db.review_candy(&id, 0, "proof", Some("fail")).unwrap();
        drop(db);
        let db = Store::open(t.path()).unwrap();
        let rows = db.history().unwrap();
        assert!(rows[1].candy.is_none());
        assert_eq!(rows[0].hits, Some(1));
        let score = &rows[0].candy.as_ref().unwrap()[0];
        assert_eq!(score["manual"]["proof"], "fail");
        assert_eq!(score["proof"], "review");
        assert_eq!(db.detail(&id).unwrap(), detail);
        db.review_candy(&id, 0, "proof", None).unwrap();
        assert!(db.history().unwrap()[0].candy.as_ref().unwrap()[0]["manual"]["proof"].is_null());
    }
    #[test]
    fn history_roundtrip() {
        let t = crate::test_dir();
        let db = Store::open(t.path()).unwrap();
        let id = Uuid::new_v4().to_string();
        let r = json!({"id":id,"at":1,"kind":"art","origin":"manual","station":"作品","model":"模型","effort":"","summary":"动画","elapsed":0,"attempts":1,"failed":0});
        let detail = json!({"svg":"<svg>鹈鹕</svg>"});
        db.save_record(serde_json::from_value(r.clone()).unwrap(), detail.clone())
            .unwrap();
        assert!(
            db.save_record(serde_json::from_value(r).unwrap(), json!({}))
                .is_err()
        );
        drop(db);
        let db = Store::open(t.path()).unwrap();
        assert_eq!(db.history().unwrap()[0].id, id);
        assert_eq!(db.detail(&id).unwrap(), detail);
    }
}
