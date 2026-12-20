use std::{
    env, fs,
    io::{self, BufRead, BufReader},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{ipc, Emitter};

const PROGRAM: &str = include_str!("cycles.py");
const MISSING: &str =
    "未找到 Blender。请安装 Blender 4.5 或 5.x，或设置 CIVITAS_BLENDER 指向程序文件后重启。";

#[cfg(windows)]
fn installed_blender() -> Vec<PathBuf> {
    use winreg::{enums::*, RegKey};
    let mut candidates = Vec::new();
    for hive in [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER] {
        let root = RegKey::predef(hive);
        let Ok(list) = root.open_subkey(r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall")
        else {
            continue;
        };
        for key in list.enum_keys().flatten() {
            let Ok(entry) = list.open_subkey(key) else {
                continue;
            };
            let Ok(name) = entry.get_value::<String, _>("DisplayName") else {
                continue;
            };
            if name != "Blender" && !name.starts_with("Blender ") {
                continue;
            }
            if let Ok(dir) = entry.get_value::<String, _>("InstallLocation") {
                let path = PathBuf::from(dir);
                if path.is_absolute() {
                    candidates.push(path.join("blender.exe"))
                }
            }
        }
    }
    candidates.sort_by(|a, b| b.cmp(a));
    candidates
}

fn executable() -> Option<PathBuf> {
    let mut paths = Vec::new();
    if let Some(path) = env::var_os("CIVITAS_BLENDER") {
        paths.push(PathBuf::from(path))
    }
    #[cfg(windows)]
    paths.extend(installed_blender());
    #[cfg(target_os = "macos")]
    paths.push(PathBuf::from(
        "/Applications/Blender.app/Contents/MacOS/Blender",
    ));
    if let Some(path) = env::var_os("PATH") {
        paths.extend(env::split_paths(&path).map(|p| {
            p.join(if cfg!(windows) {
                "blender.exe"
            } else {
                "blender"
            })
        }));
    }
    paths.into_iter().find(|p| p.is_absolute() && p.is_file())
}

struct WorkDir(PathBuf);
impl WorkDir {
    fn new() -> io::Result<Self> {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let dir = env::temp_dir().join(format!("civitas-cycles-{}-{stamp}", std::process::id()));
        fs::create_dir(&dir)?;
        Ok(Self(dir))
    }
}
impl Drop for WorkDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[derive(Default)]
struct Job {
    child: Option<Child>,
    cancelled: bool,
}

#[derive(Default, Clone)]
pub struct RenderState(Arc<Mutex<Option<Job>>>);
impl RenderState {
    pub fn cancel(&self) {
        if let Ok(mut current) = self.0.lock() {
            if let Some(job) = current.as_mut() {
                job.cancelled = true;
                if let Some(child) = job.child.as_mut() {
                    let _ = child.kill();
                }
            }
        }
    }

    fn render(&self, packet: &[u8], progress: impl Fn(&str)) -> Result<Vec<u8>, String> {
        {
            let mut current = self.0.lock().unwrap();
            if current.is_some() {
                return Err("已有渲染任务正在进行。".into());
            }
            *current = Some(Job::default());
        }
        let result = self.run(packet, progress);
        let job = self.0.lock().unwrap().take().unwrap();
        if job.cancelled {
            return Err("已取消渲染".into());
        }
        result.map_err(|e| e.to_string())
    }

    fn run(&self, packet: &[u8], progress: impl Fn(&str)) -> io::Result<Vec<u8>> {
        progress("START");
        let blender = executable().ok_or_else(|| io::Error::other(MISSING))?;
        let work = WorkDir::new()?;
        fs::write(work.0.join("scene.bin"), packet)?;
        let script = work.0.join("cycles.py");
        fs::write(&script, PROGRAM)?;
        let mut cmd = Command::new(blender);
        cmd.args([
            "--background",
            "--factory-startup",
            "--disable-autoexec",
            "--python-exit-code",
            "1",
            "--python",
        ])
        .arg(script)
        .arg("--")
        .arg(&work.0)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::from(fs::File::create(work.0.join("error.log"))?));
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        let stdout = {
            let mut current = self.0.lock().unwrap();
            let job = current.as_mut().unwrap();
            if job.cancelled {
                return Err(io::Error::other("已取消渲染"));
            }
            let mut child = cmd.spawn()?;
            let stdout = child.stdout.take().unwrap();
            job.child = Some(child);
            stdout
        };
        // Drain output without holding the mutex so cancellation can kill the
        // child even while Cycles is initialising a device or tracing samples.
        for line in BufReader::new(stdout).split(b'\n').map_while(Result::ok) {
            if let Some(event) = String::from_utf8_lossy(&line)
                .trim()
                .strip_prefix("CIVITAS ")
            {
                progress(event)
            }
        }
        let mut child = self
            .0
            .lock()
            .unwrap()
            .as_mut()
            .unwrap()
            .child
            .take()
            .unwrap();
        if !child.wait()?.success() {
            let log = fs::read(work.0.join("error.log")).unwrap_or_default();
            let message = String::from_utf8_lossy(&log);
            let last = message
                .lines()
                .rev()
                .find(|s| !s.trim().is_empty())
                .unwrap_or("请检查 Blender 版本，或尝试 CPU 渲染。");
            return Err(io::Error::other(format!(
                "Cycles 渲染失败 · {}",
                last.chars().take(240).collect::<String>()
            )));
        }
        fs::read(work.0.join("image.png"))
    }
}

#[tauri::command]
pub fn cycles_available() -> Result<(), String> {
    executable().map(|_| ()).ok_or_else(|| MISSING.into())
}

#[tauri::command]
pub fn cycles_cancel(state: tauri::State<'_, RenderState>) {
    state.cancel()
}

#[tauri::command]
pub async fn cycles_render(
    app: tauri::AppHandle,
    state: tauri::State<'_, RenderState>,
    request: ipc::Request<'_>,
) -> Result<ipc::Response, String> {
    let ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("场景数据无效。".into());
    };
    if bytes.len() < 4 || bytes.len() > 384 * 1024 * 1024 {
        return Err("渲染数据无效或超过 384 MB。".into());
    }
    let packet = bytes.clone();
    let renderer = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        renderer
            .render(&packet, |event| {
                let _ = app.emit("cycles-stage", event);
            })
            .map(ipc::Response::new)
    })
    .await
    .map_err(|err| err.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancellation_does_not_replace_an_existing_job() {
        let state = RenderState::default();
        *state.0.lock().unwrap() = Some(Job::default());
        assert!(state.render(&[], |_| {}).is_err());
        state.cancel();
        assert!(state.0.lock().unwrap().as_ref().unwrap().cancelled);
    }

    #[test]
    fn temporary_render_files_are_removed() -> io::Result<()> {
        let dir = WorkDir::new()?;
        let path = dir.0.clone();
        fs::write(path.join("scene.bin"), b"test")?;
        drop(dir);
        assert!(!path.exists());
        Ok(())
    }
}
