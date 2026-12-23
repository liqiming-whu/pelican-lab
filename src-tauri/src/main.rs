#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use tauri::Manager;
mod api;
mod bank;
mod response;
mod store;
type Res<T> = Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[derive(serde::Serialize, Clone)]
struct Storage {
    directory: String,
    portable: bool,
    fallback: bool,
    overlay_compat: bool,
}
#[tauri::command]
fn storage_info(state: tauri::State<'_, Storage>) -> Storage {
    state.inner().clone()
}

fn writable(dir: &std::path::Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let probe = dir.join(format!(".write-{}", uuid::Uuid::new_v4()));
    std::fs::File::create_new(&probe)?;
    std::fs::remove_file(probe)
}
fn data_folder(
    standard: &std::path::Path,
    parent: &std::path::Path,
    portable: bool,
) -> Res<(std::path::PathBuf, bool)> {
    let local = parent.join("PelicanLab-data");
    if portable {
        writable(&local).map_err(|e| format!("便携数据目录无法写入 · {e}"))?;
        return Ok((local, false));
    }
    match writable(standard) {
        Ok(()) => Ok((standard.to_owned(), false)),
        Err(e)
            if e.kind() == std::io::ErrorKind::PermissionDenied
                && matches!(standard.join("pelican.sqlite3").try_exists(), Ok(false)) =>
        {
            // Never move existing user data. If the Windows account cannot create its first
            // profile, use a writable portable profile and expose its location in Settings.
            writable(&local).map_err(|e| format!("用户目录和便携目录均不可写 · {e}"))?;
            Ok((local, true))
        }
        Err(e) => Err(format!("用户数据目录无法写入 · {e}")),
    }
}
fn setup(app: &mut tauri::App, overlay_compat: bool) -> Res<()> {
    let exe = std::env::current_exe().map_err(err)?;
    let parent = exe.parent().ok_or("无法确定程序目录")?;
    let portable = std::env::args_os().any(|a| a == "--portable")
        || parent.join("PelicanLab.portable").is_file()
        || exe.file_stem().is_some_and(|s| {
            s.to_string_lossy()
                .to_ascii_lowercase()
                .ends_with("-portable")
        });
    let (home, fallback) = data_folder(
        &app.path().app_local_data_dir().map_err(err)?,
        parent,
        portable,
    )?;
    let banks =
        bank::Banks::open(home.join("dubias")).map_err(|e| format!("载入指纹库失败 · {e}"))?;
    app.manage(api::Jobs::default());
    app.manage(api::client()?);
    app.manage(banks);
    app.manage(store::Store::open(&home).map_err(|e| format!("打开本地数据库失败 · {e}"))?);
    app.manage(Storage {
        directory: home.to_string_lossy().into_owned(),
        portable: portable || fallback,
        overlay_compat,
        fallback,
    });
    let mut config = app.config().app.windows[0].clone();
    if let Some(monitor) = app.primary_monitor().map_err(err)? {
        let area = monitor
            .work_area()
            .size
            .to_logical::<f64>(monitor.scale_factor());
        config.width = config.width.min((area.width - 32.).max(800.));
        config.height = config.height.min((area.height - 60.).max(520.));
        config.min_width = config.min_width.map(|n| n.min(config.width));
        config.min_height = config.min_height.map(|n| n.min(config.height));
    }
    let window = tauri::WebviewWindowBuilder::from_config(app.handle(), &config).map_err(err)?;
    #[cfg(windows)]
    let window = window.data_directory(home.join("WebView"));
    window
        .build()
        .map_err(|e| format!("无法创建桌面窗口 · {e}"))?;
    Ok(())
}

// GamePP's overlay crashed this WebView2 host during GetMessageW. Only enable
// the compatibility policy on affected installations. Surface application errors
// through the application's own setup dialog, not a modal DLL-loader error.
#[cfg(windows)]
fn configure_window_process() -> bool {
    use windows_sys::Win32::System::{
        Diagnostics::Debug::{GetErrorMode, SEM_FAILCRITICALERRORS, SetErrorMode},
        Threading::{ProcessSignaturePolicy, SetProcessMitigationPolicy},
    };
    let Some(local) = std::env::var_os("LOCALAPPDATA") else {
        return false;
    };
    if !std::path::Path::new(&local).join("GamePPSDK").is_dir() {
        return false;
    }
    let microsoft_signed_only = 1u32;
    // Only a signature policy left the loader waiting for a Bad Image dialog (0xc0000428).
    // SAFETY: preserve existing error-mode bits. The signature policy is a
    // single DWORD borrowed only for this synchronous call. No system changes.
    let ok = unsafe {
        SetErrorMode(GetErrorMode() | SEM_FAILCRITICALERRORS);
        SetProcessMitigationPolicy(
            ProcessSignaturePolicy,
            std::ptr::from_ref(&microsoft_signed_only).cast(),
            std::mem::size_of_val(&microsoft_signed_only),
        )
    };
    ok != 0
}
fn main() {
    #[cfg(windows)]
    let overlay_compat = configure_window_process();
    #[cfg(not(windows))]
    let overlay_compat = false;
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .setup(move |app| {
            if let Err(problem) = setup(app, overlay_compat) {
                eprintln!("启动失败 · {problem}");
                rfd::MessageDialog::new().set_level(rfd::MessageLevel::Error)
                    .set_title("Pelican Lab · 启动失败").set_description(format!("{problem}\n请检查目录写入权限和 WebView2 运行时。也可把便携版放在可写目录运行。")).show();
                app.handle().exit(1);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            storage_info,
            bank::catalog,
            bank::analyze,
            bank::number_count,
            bank::challenges,
            bank::update_bank,
            bank::check_bank,
            bank::switch_bank,
            store::sites,
            store::save_site,
            store::delete_site,
            store::history,
            store::detail,
            store::save_record,
            store::review_candy,
            store::delete_record,
            store::save_text,
            api::ask,
            api::cancel
        ])
        .run(tauri::generate_context!())
        .expect("Pelican Lab 启动失败");
}

#[cfg(test)]
fn test_dir() -> tempfile::TempDir {
    tempfile::Builder::new()
        .prefix("pelican-check-")
        .tempdir_in(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("target"))
        .unwrap()
}
