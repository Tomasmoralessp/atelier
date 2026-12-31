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

/// Open a photo to edit it: Preview on a Mac, the default app elsewhere.
#[tauri::command]
pub fn open_in_editor(path: String) -> Result<(), String> {
  let file = edited_file(&path)?;
  let mut command = if cfg!(target_os = "macos") {
    let mut c = Command::new("open");
    c.args(["-a", "Preview"]);
    c
  } else if cfg!(target_os = "windows") {
    Command::new("explorer")
  } else {
    Command::new("xdg-open")
  };
  command.arg(&file).spawn().map(|_| ()).map_err(|e| e.to_string())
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
    assert!(edited_file(&folder.join("../../../etc/hosts").display().to_string()).is_err());
  }
}
