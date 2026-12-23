use lmfpd::{Analysis, Detector, LoadOptions, Output, parse_numbers};
use serde::{Deserialize, Serialize};

use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};
use uuid::Uuid;

use crate::{Res, err};

static MANIFEST: &[u8] = include_bytes!("../data/unified_bank.json");
static BINARY: &[u8] = include_bytes!("../data/shared_detector.bin");
const FILE: &str = "shared_detector.bin";
const INDEX: &str = "unified_bank.json";
const MAX_BIN: usize = 96 * 1024 * 1024;
const MAX_META: usize = 1024 * 1024;

#[derive(Deserialize, Serialize, Clone, Debug)]
pub struct Model {
    id: String,
    display_name: String,
    family: String,
    family_name: String,
    response_count: u32,
}
#[derive(Deserialize, Serialize, Clone)]
pub struct Version {
    pub id: String,
    pub built_at: String,
    pub count: usize,
    builtin: bool,
}
#[derive(Serialize, Clone)]
pub struct Catalog {
    current: Version,
    models: Vec<Model>,
    versions: Vec<Version>,
    warning: Option<String>,
}
#[derive(Deserialize)]
struct Manifest {
    schema: String,
    detector_schema: String,
    built_at: String,
    models: Vec<Model>,
    files: Files,
}
#[derive(Deserialize)]
struct Files {
    #[serde(rename = "shared_detector.bin")]
    detector: FileInfo,
}
#[derive(Deserialize)]
struct FileInfo {
    sha256: String,
    bytes: usize,
    parts: Vec<String>,
}

fn digest(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
fn hex_id(id: &str) -> bool {
    id.len() == 64 && id.bytes().all(|b| b.is_ascii_hexdigit())
}
fn manifest(bytes: &[u8]) -> Res<Manifest> {
    if bytes.len() > MAX_META {
        return Err("参考库清单超出大小限制".into());
    }
    let m: Manifest = serde_json::from_slice(bytes).map_err(|_| "无效的 Dubias 清单")?;
    let f = &m.files.detector;
    if m.schema != "lmfpd-data-v1" || m.detector_schema != "shared-detector-v2" {
        return Err("新版数据格式与当前检测引擎不兼容，请升级 Pelican Lab".into());
    }
    if !hex_id(&f.sha256)
        || !(1..=MAX_BIN).contains(&f.bytes)
        || !(1..=64).contains(&f.parts.len())
        || !f.parts.iter().all(|s| {
            s.starts_with("shared_detector.bin.")
                && s.ends_with(".zst")
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-' || b == b'_')
        })
        || m.built_at.len() < 10
        || !m.built_at.is_ascii()
        || m.models.is_empty()
        || m.models.len() > 4096
    {
        return Err("参考库清单不完整，已停止更新".into());
    }
    Ok(m)
}
impl Manifest {
    fn version(&self) -> Version {
        Version {
            id: self.files.detector.sha256.clone(),
            built_at: self.built_at.clone(),
            count: self.models.len(),
            builtin: self.files.detector.sha256 == builtin_id(),
        }
    }
}
fn builtin_id() -> &'static str {
    static ID: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    ID.get_or_init(|| digest(BINARY))
}
fn verify(m: &Manifest, bytes: &[u8]) -> Res<()> {
    if bytes.len() > MAX_BIN || digest(bytes) != m.files.detector.sha256 {
        return Err("检测器 SHA-256 校验失败，已保留原版本".into());
    }
    Ok(())
}
struct Loaded {
    info: Version,
    models: Vec<Model>,
    detector: Arc<Detector>,
    warning: Option<String>,
}
pub struct Banks {
    root: PathBuf,
    active: Mutex<Loaded>,
    change: Mutex<()>,
}
fn read_capped(p: &Path, limit: usize) -> Res<Vec<u8>> {
    let f = fs::File::open(p).map_err(err)?;
    if f.metadata().map_err(err)?.len() > limit as u64 {
        return Err("数据文件过大".into());
    }
    let mut b = vec![];
    f.take(limit as u64 + 1).read_to_end(&mut b).map_err(err)?;
    if b.len() > limit {
        return Err("数据文件过大".into());
    }
    Ok(b)
}
fn load(path: &Path, id: &str) -> Res<Loaded> {
    let raw = read_capped(&path.join(INDEX), MAX_META)?;
    let m = manifest(&raw)?;
    if m.files.detector.sha256 != id || (id == builtin_id() && raw != MANIFEST) {
        return Err("参考库版本校验失败".into());
    }
    verify(&m, &read_capped(&path.join(FILE), MAX_BIN)?)?;
    let detector = Detector::load(&LoadOptions {
        sources: vec![path.to_string_lossy().into_owned()],
        ..Default::default()
    })
    .map_err(err)?;
    // Do a real score before switching away from a working library.
    let sample: Vec<Output> =
        serde_json::from_str(include_str!("../../tests/smoke-input.json")).map_err(err)?;
    let a = detector.analyze(&sample, false).map_err(err)?;
    if a.results.len() != m.models.len() || a.results.iter().any(|r| !r.score.is_finite()) {
        return Err("参考库试算失败".into());
    }
    Ok(Loaded {
        info: m.version(),
        models: m.models,
        detector: Arc::new(detector),
        warning: None,
    })
}
fn stage(root: &Path, meta: &[u8], bin: &[u8]) -> Res<Loaded> {
    let m = manifest(meta)?;
    verify(&m, bin)?;
    let id = &m.files.detector.sha256;
    let dest = root.join(id);
    if let Ok(ready) = load(&dest, id) {
        return Ok(ready);
    }
    let temp = root.join(format!(".staging-{}", Uuid::new_v4()));
    fs::create_dir(&temp).map_err(err)?;
    let result = (|| {
        fs::write(temp.join(INDEX), meta).map_err(err)?;
        fs::write(temp.join(FILE), bin).map_err(err)?;
        let ready = load(&temp, id)?;
        if dest.exists() {
            fs::rename(&dest, root.join(format!(".damaged-{}", Uuid::new_v4()))).map_err(err)?;
        }
        fs::rename(&temp, &dest).map_err(err)?;
        Ok(ready)
    })();
    if result.is_err() {
        let _ = fs::remove_file(temp.join(INDEX));
        let _ = fs::remove_file(temp.join(FILE));
        let _ = fs::remove_dir(temp);
    }
    result
}
impl Banks {
    pub fn open(root: PathBuf) -> Res<Self> {
        fs::create_dir_all(&root).map_err(err)?;
        let mut active = stage(&root, MANIFEST, BINARY)?;
        if let Ok(id) = fs::read_to_string(root.join("active.txt"))
            && id != active.info.id
        {
            if let Ok(b) = load_selected(&root, &id) {
                active = b
            } else {
                active.warning = Some("所选版本无法通过校验，已回到内置参考库。".into())
            }
        }
        Ok(Self {
            root,
            active: Mutex::new(active),
            change: Mutex::new(()),
        })
    }
    fn activate(&self, next: Loaded) -> Res<Catalog> {
        let tmp = self.root.join("active.new");
        fs::write(&tmp, &next.info.id).map_err(err)?;
        fs::rename(tmp, self.root.join("active.txt")).map_err(err)?;
        *self.active.lock().map_err(err)? = next;
        self.catalog()
    }
    pub fn switch(&self, id: &str) -> Res<Catalog> {
        let _guard = self.change.lock().map_err(err)?;
        let ready = load_selected(&self.root, id)?;
        self.activate(ready)
    }
    pub fn install(&self, meta: &[u8], bin: &[u8]) -> Res<Catalog> {
        let _guard = self.change.lock().map_err(err)?;
        self.activate(stage(&self.root, meta, bin)?)
    }
    pub fn catalog(&self) -> Res<Catalog> {
        let mut versions = Vec::new();
        for f in fs::read_dir(&self.root).map_err(err)?.flatten() {
            let id = f.file_name().to_string_lossy().into_owned();
            if !hex_id(&id) {
                continue;
            }
            if let Ok(m) = read_capped(&f.path().join(INDEX), MAX_META).and_then(|b| manifest(&b))
                && m.files.detector.sha256 == id
            {
                versions.push(m.version());
            }
        }
        versions.sort_by(|a, b| b.built_at.cmp(&a.built_at));
        let a = self.active.lock().map_err(err)?;
        Ok(Catalog {
            current: a.info.clone(),
            models: a.models.clone(),
            versions,
            warning: a.warning.clone(),
        })
    }
    pub fn analyze(&self, inputs: Vec<Output>, strict: bool) -> Res<Scored> {
        if inputs
            .iter()
            .any(|o| o.text.len() > 512 * 1024 || o.expected_count > 5000)
        {
            return Err("数字回答或目标数量过大".into());
        }
        let (detector, version) = {
            let a = self.active.lock().map_err(err)?;
            (a.detector.clone(), a.info.clone())
        };
        let analysis = detector.analyze(&inputs, strict).map_err(err)?;
        let parsed: Vec<Vec<u32>> = inputs.iter().map(|o| parse_numbers(&o.text)).collect();
        Ok(Scored {
            analysis,
            version,
            parsed,
        })
    }
}
fn load_selected(root: &Path, id: &str) -> Res<Loaded> {
    if !hex_id(id) {
        return Err("版本号无效".into());
    }
    load(&root.join(id), id)
}
#[derive(Serialize)]
pub struct Scored {
    analysis: Analysis,
    version: Version,
    parsed: Vec<Vec<u32>>,
}

async fn download(client: &reqwest::Client, url: &str, limit: usize) -> Res<Vec<u8>> {
    let mut r = client
        .get(url)
        .send()
        .await
        .map_err(|_| "无法连接 Dubias，检查网络或切换更新源")?;
    if !r.status().is_success() {
        return Err(format!("更新源返回 HTTP {}", r.status().as_u16()));
    }
    let mut buf = Vec::new();
    while let Some(chunk) = r.chunk().await.map_err(|_| "下载中断")? {
        if buf.len() + chunk.len() > limit {
            return Err("下载内容超过上限".into());
        }
        buf.extend_from_slice(&chunk);
    }
    Ok(buf)
}
fn client() -> Res<reqwest::Client> {
    reqwest::Client::builder()
        .https_only(true)
        .timeout(Duration::from_secs(90))
        .connect_timeout(Duration::from_secs(12))
        .build()
        .map_err(err)
}
fn source(mirror: bool) -> &'static str {
    lmfpd::DEFAULT_DATA_URLS[usize::from(mirror)]
}
async fn fetch_meta(mirror: bool) -> Res<(Manifest, Vec<u8>)> {
    let raw = download(
        &client()?,
        &format!("{}bundle.json", source(mirror)),
        MAX_META,
    )
    .await?;
    Ok((manifest(&raw)?, raw))
}
#[tauri::command]
pub async fn check_bank(mirror: bool) -> Res<Version> {
    Ok(fetch_meta(mirror).await?.0.version())
}

async fn fetch_package(mirror: bool, expected: &str) -> Res<(Vec<u8>, Vec<u8>)> {
    let (m, meta) = fetch_meta(mirror).await?;
    let file = &m.files.detector;
    if file.sha256 != expected {
        return Err("更新源的版本已改变，请重新检查".into());
    }
    let client = client()?;
    let mut bytes = Vec::new();
    for part in &file.parts {
        let url = format!("{}chunks/{part}", source(mirror));
        bytes.extend(download(&client, &url, file.bytes - bytes.len()).await?);
    }
    let bin = unpack(&m, &bytes)?;
    Ok((meta, bin))
}
fn unpack(m: &Manifest, bytes: &[u8]) -> Res<Vec<u8>> {
    if bytes.len() != m.files.detector.bytes {
        return Err("下载的分片长度不符".into());
    }
    let decoder = ruzstd::decoding::StreamingDecoder::new(bytes).map_err(err)?;
    let mut bin = Vec::new();
    decoder
        .take(MAX_BIN as u64 + 1)
        .read_to_end(&mut bin)
        .map_err(err)?;
    verify(m, &bin)?;
    Ok(bin)
}
#[tauri::command]
pub async fn update_bank(
    mirror: bool,
    expected: String,
    banks: tauri::State<'_, Banks>,
) -> Res<Catalog> {
    let (meta, bin) = fetch_package(mirror, &expected).await?;
    banks.install(&meta, &bin)
}
#[tauri::command]
pub async fn switch_bank(id: String, banks: tauri::State<'_, Banks>) -> Res<Catalog> {
    banks.switch(&id)
}
#[tauri::command]
pub fn catalog(banks: tauri::State<'_, Banks>) -> Res<Catalog> {
    banks.catalog()
}
#[tauri::command]
pub fn challenges(count: usize) -> Res<Vec<lmfpd::Challenge>> {
    lmfpd::generate_challenges(count).map_err(err)
}
#[tauri::command]
pub fn number_count(text: String) -> Res<usize> {
    if text.len() > 512 * 1024 {
        return Err("回答过长".into());
    }
    Ok(parse_numbers(&text).len())
}
#[tauri::command]
pub async fn analyze(
    inputs: Vec<Output>,
    strict: bool,
    banks: tauri::State<'_, Banks>,
) -> Res<Scored> {
    banks.analyze(inputs, strict)
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;
    #[test]
    fn reference_scores_follow_dubias_contract() {
        let temp = crate::test_dir();
        let banks = Banks::open(temp.path().to_owned()).unwrap();
        let cases: Vec<Value> =
            serde_json::from_str(include_str!("../../tests/dubias-cases.json")).unwrap();
        for c in cases {
            let got = banks
                .analyze(
                    serde_json::from_value(c["outputs"].clone()).unwrap(),
                    c["strict"].as_bool().unwrap(),
                )
                .unwrap()
                .analysis;
            assert_eq!(
                serde_json::to_value(got.decision).unwrap(),
                c["decision"],
                "{}",
                c["name"]
            );
            assert_eq!(got.prediction, c["prediction"]);
            if let Some(p) = got.probability {
                assert!((p - c["probability"].as_f64().unwrap()).abs() < 1e-9)
            } else {
                assert!(c["probability"].is_null())
            }
        }
        let models = banks.catalog().unwrap().models;
        assert!(
            models
                .iter()
                .any(|m| m.id == "gpt-6.3-astra" && m.response_count == 108)
        );
        assert!(
            models
                .iter()
                .any(|m| m.id == "deepseek-v4.1-flash-1214" && m.response_count == 36)
        );
    }
    #[test]
    fn corrupted_and_incompatible_data_never_activates() {
        let dir = crate::test_dir();
        let b = Banks::open(dir.path().to_owned()).unwrap();
        assert!(b.install(MANIFEST, b"bad").is_err());
        let mut m: Value = serde_json::from_slice(MANIFEST).unwrap();
        m["schema"] = "v99".into();
        assert!(b.install(&serde_json::to_vec(&m).unwrap(), BINARY).is_err());
        assert!(b.switch("../../path").is_err());
        b.switch(builtin_id()).unwrap();
        b.switch(builtin_id()).unwrap();
        assert_eq!(b.catalog().unwrap().current.id, builtin_id());
        fs::write(dir.path().join(builtin_id()).join(FILE), b"corrupt").unwrap();
        let reopened = Banks::open(dir.path().to_owned()).unwrap();
        assert_eq!(reopened.catalog().unwrap().current.id, builtin_id());
        assert_eq!(
            digest(&fs::read(dir.path().join(builtin_id()).join(FILE)).unwrap()),
            builtin_id()
        );
    }
    #[test]
    #[ignore = "set DUBIAS_PREVIOUS to an extracted official lmfpd-data 0.0.1797503137006 package"]
    fn switch_two_official_versions() {
        let previous = PathBuf::from(std::env::var_os("DUBIAS_PREVIOUS").expect("DUBIAS_PREVIOUS"));
        let meta = fs::read(previous.join("bundle.json")).unwrap();
        let m = manifest(&meta).unwrap();
        let id = &m.files.detector.sha256;
        assert_eq!(
            id,
            "a209ffa4f8b88620c884bbb3ae4494308b2a81d95996672f034413cb759ebf0f"
        );
        let mut bytes = vec![];
        for part in &m.files.detector.parts {
            bytes.extend(fs::read(previous.join("chunks").join(part)).unwrap());
        }
        assert!(unpack(&m, &bytes[..bytes.len() - 1]).is_err());
        let binary = unpack(&m, &bytes).unwrap();
        let dir = crate::test_dir();
        let bank = Banks::open(dir.path().to_owned()).unwrap();
        let cat = bank.install(&meta, &binary).unwrap();
        assert_eq!(&cat.current.id, id);
        assert_eq!(cat.versions.len(), 2);
        drop(bank);
        let bank = Banks::open(dir.path().to_owned()).unwrap();
        assert_eq!(&bank.catalog().unwrap().current.id, id);
        assert_eq!(bank.switch(builtin_id()).unwrap().current.id, builtin_id());
        bank.switch(id).unwrap();
        fs::write(dir.path().join(id).join(FILE), b"bad").unwrap();
        assert!(bank.switch(id).is_err());
        let restored = Banks::open(dir.path().to_owned())
            .unwrap()
            .catalog()
            .unwrap();
        assert_eq!(restored.current.id, builtin_id());
        assert!(restored.warning.is_some());
    }
    #[tokio::test]
    #[ignore = "contacts the official Dubias data service"]
    async fn live_bank() {
        let latest = check_bank(false).await.unwrap();
        let (m, b) = fetch_package(false, &latest.id).await.unwrap();
        let dir = crate::test_dir();
        let banks = Banks::open(dir.path().to_owned()).unwrap();
        assert_eq!(banks.install(&m, &b).unwrap().current.id, latest.id);
        banks.switch(builtin_id()).unwrap();
    }
}
