use std::fmt;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug)]
pub enum StorageError {
    InvalidVmId(String),
    SourceMissing(PathBuf),
    CreateDirectory(PathBuf),
    CreateOverlay {
        source: PathBuf,
        destination: PathBuf,
        reason: String,
    },
    RemoveOverlay(PathBuf),
}

impl fmt::Display for StorageError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidVmId(value) => write!(formatter, "invalid VM ID: {value}"),
            Self::SourceMissing(path) => {
                write!(formatter, "source rootfs is missing: {}", path.display())
            }
            Self::CreateDirectory(path) => {
                write!(formatter, "could not create directory: {}", path.display())
            }
            Self::CreateOverlay {
                source,
                destination,
                reason,
            } => write!(
                formatter,
                "could not create overlay from {} at {}: {reason}",
                source.display(),
                destination.display()
            ),
            Self::RemoveOverlay(path) => {
                write!(formatter, "could not remove overlay: {}", path.display())
            }
        }
    }
}

impl std::error::Error for StorageError {}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PreparedOverlay {
    pub vm_id: String,
    pub overlay_rootfs: PathBuf,
}

pub trait StorageManager {
    fn prepare_overlay(
        &self,
        vm_id: &str,
        base_rootfs: &Path,
    ) -> Result<PreparedOverlay, StorageError>;

    fn destroy_overlay(&self, vm_id: &str) -> Result<(), StorageError>;
}

#[derive(Debug, Clone)]
pub struct LocalStorageManager {
    overlay_base: PathBuf,
}

impl LocalStorageManager {
    pub fn new(overlay_base: impl Into<PathBuf>) -> Self {
        Self {
            overlay_base: overlay_base.into(),
        }
    }
}

impl StorageManager for LocalStorageManager {
    fn prepare_overlay(
        &self,
        vm_id: &str,
        base_rootfs: &Path,
    ) -> Result<PreparedOverlay, StorageError> {
        validate_vm_id(vm_id)?;
        if !base_rootfs.is_file() {
            return Err(StorageError::SourceMissing(base_rootfs.to_path_buf()));
        }

        let overlay_dir = self.overlay_base.join(vm_id);
        if overlay_dir.exists() {
            return Err(StorageError::CreateOverlay {
                source: base_rootfs.to_path_buf(),
                destination: overlay_dir,
                reason: "overlay already exists".to_string(),
            });
        }

        fs::create_dir_all(&overlay_dir)
            .map_err(|_| StorageError::CreateDirectory(overlay_dir.clone()))?;

        let overlay_rootfs = overlay_dir.join("rootfs.ext4");
        let output = Command::new("cp")
            .args(["--reflink=auto", "--sparse=always", "--"])
            .arg(base_rootfs)
            .arg(&overlay_rootfs)
            .output();

        match output {
            Ok(result) if result.status.success() => Ok(PreparedOverlay {
                vm_id: vm_id.to_string(),
                overlay_rootfs,
            }),
            Ok(result) => {
                let reason = String::from_utf8_lossy(&result.stderr).trim().to_string();
                let _ = fs::remove_dir_all(&overlay_dir);
                Err(StorageError::CreateOverlay {
                    source: base_rootfs.to_path_buf(),
                    destination: overlay_rootfs,
                    reason,
                })
            }
            Err(error) => {
                let _ = fs::remove_dir_all(&overlay_dir);
                Err(StorageError::CreateOverlay {
                    source: base_rootfs.to_path_buf(),
                    destination: overlay_rootfs,
                    reason: error.to_string(),
                })
            }
        }
    }

    fn destroy_overlay(&self, vm_id: &str) -> Result<(), StorageError> {
        validate_vm_id(vm_id)?;
        let overlay_dir = self.overlay_base.join(vm_id);
        if !overlay_dir.exists() {
            return Ok(());
        }

        fs::remove_dir_all(&overlay_dir).map_err(|_| StorageError::RemoveOverlay(overlay_dir))
    }
}

fn validate_vm_id(vm_id: &str) -> Result<(), StorageError> {
    let valid = !vm_id.is_empty()
        && vm_id.len() <= 64
        && vm_id
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || character == '-');

    if valid {
        Ok(())
    } else {
        Err(StorageError::InvalidVmId(vm_id.to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::{LocalStorageManager, StorageManager};
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        let path =
            std::env::temp_dir().join(format!("forge-{name}-{}-{nonce}", std::process::id()));
        fs::create_dir_all(&path).expect("create temp dir");
        path
    }

    #[test]
    fn prepares_and_removes_overlay() {
        let root = temp_dir("storage");
        let base = root.join("base.ext4");
        fs::write(&base, b"base-rootfs").expect("write base");
        let manager = LocalStorageManager::new(root.join("overlays"));

        let prepared = manager
            .prepare_overlay("sandbox-1", &base)
            .expect("prepare overlay");
        assert_eq!(
            fs::read(prepared.overlay_rootfs).expect("read"),
            b"base-rootfs"
        );

        manager.destroy_overlay("sandbox-1").expect("destroy");
        assert!(!root.join("overlays").join("sandbox-1").exists());
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn rejects_invalid_vm_ids_and_missing_sources() {
        let root = temp_dir("storage-invalid");
        let manager = LocalStorageManager::new(root.join("overlays"));

        assert!(
            manager
                .prepare_overlay("../escape", &root.join("missing"))
                .is_err()
        );
        assert!(
            manager
                .prepare_overlay("sandbox-1", &root.join("missing"))
                .is_err()
        );
        fs::remove_dir_all(root).expect("cleanup");
    }
}
