use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::process::Command;

/// The file, only if Atelier put it in its own temporary folder.
fn edited_file(path: &str) -> Result<PathBuf, String> {
  let folder = std::env::temp_dir().join("atelier-edit").canonicalize().map_err(|e| e.to_string())?;
  let file = Path::new(path).canonicalize().map_err(|e| e.to_string())?;
  if !file.starts_with(&folder) || !file.is_file() {
    return Err("Not a file Atelier is editing".into());
  }
  Ok(file)
}

/// The id of a file in Atelier: the start of the SHA-256 of its content.
#[tauri::command]
pub fn edited_file_id(path: String) -> Result<String, String> {
  let bytes = std::fs::read(edited_file(&path)?).map_err(|e| e.to_string())?;
  Ok(Sha256::digest(bytes).iter().take(8).map(|b| format!("{b:02x}")).collect())
}

/// The app chosen in Settings: an .app on a Mac, a program elsewhere.
fn editor_app(app: &str) -> Result<PathBuf, String> {
  let found = Path::new(app).canonicalize().ok().filter(|p| {
    if cfg!(target_os = "macos") {
      p.is_dir() && p.extension().is_some_and(|e| e == "app")
    } else {
      p.is_file()
    }
  });
  found.ok_or_else(|| "That app is not there any more. Choose another one.".into())
}

/// Open a photo to edit it, in the app chosen in Settings. Without one: Preview on a Mac, the
/// default app elsewhere.
#[tauri::command(async)]
pub fn open_in_editor(path: String, app: Option<String>) -> Result<(), String> {
  let file = edited_file(&path)?;
  let app = app.map(|a| editor_app(&a)).transpose()?;
  let app = app.or_else(|| cfg!(target_os = "macos").then(|| "Preview".into()));
  launch(&file, app)
}

/// Open a file Atelier cannot show, in the app chosen for it or else the computer's default one.
#[tauri::command(async)]
pub fn open_file(path: String, app: Option<String>) -> Result<(), String> {
  let file = edited_file(&path)?;
  let app = app.map(|a| editor_app(&a)).transpose()?;
  launch(&file, app)
}

fn launch(file: &Path, app: Option<PathBuf>) -> Result<(), String> {
  if cfg!(target_os = "macos") {
    let mut open = Command::new("open");
    if let Some(app) = app {
      open.arg("-a").arg(app);
    }
    let done = open.arg(file).status().map_err(|e| e.to_string())?;
    return if done.success() { Ok(()) } else { Err("No app opened it. Choose another one.".into()) };
  }
  let mut command = if let Some(app) = app {
    Command::new(app)
  } else if cfg!(target_os = "windows") {
    Command::new("explorer")
  } else {
    Command::new("xdg-open")
  };
  command.arg(file).spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn only_its_own_files() {
    let folder = std::env::temp_dir().join("atelier-edit");
    std::fs::create_dir_all(&folder).unwrap();
    let file = folder.join("test-abc.txt");
    std::fs::write(&file, "abc").unwrap();
    assert_eq!(edited_file_id(file.display().to_string()).unwrap(), "ba7816bf8f01cfea");
    std::fs::remove_file(&file).unwrap();
    assert!(edited_file("/etc/hosts").is_err());
    assert!(editor_app("/no/such.app").is_err());
    assert!(editor_app("/etc").is_err());
    assert!(edited_file(&folder.join("../../../etc/hosts").display().to_string()).is_err());
  }
}
