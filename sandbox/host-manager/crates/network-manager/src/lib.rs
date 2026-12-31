use std::fmt;
use std::path::PathBuf;
use std::process::Command;

#[derive(Debug)]
pub enum NetworkError {
    InvalidVmId(String),
    CommandFailed {
        operation: &'static str,
        reason: String,
    },
}

impl fmt::Display for NetworkError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidVmId(value) => write!(formatter, "invalid VM ID: {value}"),
            Self::CommandFailed { operation, reason } => {
                write!(formatter, "{operation} failed: {reason}")
            }
        }
    }
}

impl std::error::Error for NetworkError {}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NetworkResources {
    pub namespace_path: PathBuf,
    pub tap_name: String,
    pub guest_ip: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NetworkPolicy {
    pub guest_cidr: String,
    pub management_cidrs: Vec<String>,
    pub allow_dns: bool,
}

impl NetworkPolicy {
    pub fn nftables_ruleset(&self) -> String {
        let management = self
            .management_cidrs
            .iter()
            .map(|cidr| format!("ip saddr {cidr}"))
            .collect::<Vec<_>>()
            .join(" or ");
        let dns = if self.allow_dns {
            "udp dport 53 accept\n\t\tudp dport 53 ct state new accept"
        } else {
            "udp dport 53 drop"
        };

        format!(
            "table inet forge_sandbox {{\n\
             \tchain forward {{\n\
             \t\ttype filter hook forward priority 0; policy drop;\n\
             \t\tct state established,related accept\n\
             \t\tip saddr {guest} ct state invalid drop\n\
             \t\tip saddr {guest} {dns}\n\
             \t\t{management} drop\n\
             \t\tip saddr {guest} ip daddr {guest} drop\n\
             \t\tip saddr {guest} drop\n\
             \t}}\n\
             }}\n",
            guest = self.guest_cidr,
            dns = dns,
            management = if management.is_empty() {
                "ip saddr 0.0.0.0/0".to_string()
            } else {
                management
            },
        )
    }
}

pub trait NetworkManager {
    fn prepare(&self, vm_id: &str) -> Result<NetworkResources, NetworkError>;
    fn destroy(&self, vm_id: &str) -> Result<(), NetworkError>;
}

#[derive(Debug, Clone)]
pub struct CommandNetworkManager {
    netns_base: PathBuf,
}

impl CommandNetworkManager {
    pub fn new(netns_base: impl Into<PathBuf>) -> Self {
        Self {
            netns_base: netns_base.into(),
        }
    }
}

impl NetworkManager for CommandNetworkManager {
    fn prepare(&self, vm_id: &str) -> Result<NetworkResources, NetworkError> {
        validate_vm_id(vm_id)?;
        let namespace_path = self.netns_base.join(vm_id);
        let tap_name = tap_name(vm_id);

        run("create network namespace", &["ip", "netns", "add", vm_id])?;
        run(
            "create TAP device",
            &["ip", "tuntap", "add", "dev", &tap_name, "mode", "tap"],
        )?;
        run(
            "move TAP into namespace",
            &["ip", "link", "set", &tap_name, "netns", vm_id],
        )?;
        run(
            "assign host-side TAP address",
            &[
                "ip",
                "netns",
                "exec",
                vm_id,
                "ip",
                "addr",
                "add",
                "172.16.0.1/30",
                "dev",
                &tap_name,
            ],
        )?;
        run(
            "bring TAP up",
            &[
                "ip", "netns", "exec", vm_id, "ip", "link", "set", &tap_name, "up",
            ],
        )?;

        Ok(NetworkResources {
            namespace_path,
            tap_name,
            guest_ip: "172.16.0.2".to_string(),
        })
    }

    fn destroy(&self, vm_id: &str) -> Result<(), NetworkError> {
        validate_vm_id(vm_id)?;
        run("destroy network namespace", &["ip", "netns", "del", vm_id])
    }
}

fn run(operation: &'static str, args: &[&str]) -> Result<(), NetworkError> {
    let output = Command::new(args[0])
        .args(&args[1..])
        .output()
        .map_err(|error| NetworkError::CommandFailed {
            operation,
            reason: error.to_string(),
        })?;

    if output.status.success() {
        Ok(())
    } else {
        Err(NetworkError::CommandFailed {
            operation,
            reason: String::from_utf8_lossy(&output.stderr).trim().to_string(),
        })
    }
}

fn validate_vm_id(vm_id: &str) -> Result<(), NetworkError> {
    let valid = !vm_id.is_empty()
        && vm_id.len() <= 64
        && vm_id
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || character == '-');

    if valid {
        Ok(())
    } else {
        Err(NetworkError::InvalidVmId(vm_id.to_string()))
    }
}

fn tap_name(vm_id: &str) -> String {
    let mut hash = 0x811c9dc5_u32;
    for byte in vm_id.bytes() {
        hash ^= u32::from(byte);
        hash = hash.wrapping_mul(0x01000193);
    }

    format!("tap-{hash:08x}")
}

#[cfg(test)]
mod tests {
    use super::{NetworkPolicy, tap_name, validate_vm_id};

    #[test]
    fn tap_names_fit_linux_interface_limits() {
        let name = tap_name("sandbox-with-a-long-identifier");
        assert!(name.starts_with("tap-"));
        assert!(name.len() <= 15);
    }

    #[test]
    fn rejects_unsafe_vm_ids() {
        assert!(validate_vm_id("../escape").is_err());
        assert!(validate_vm_id("sandbox_1").is_err());
        assert!(validate_vm_id("sandbox-1").is_ok());
    }

    #[test]
    fn nftables_policy_is_default_deny_and_blocks_management_ranges() {
        let ruleset = NetworkPolicy {
            guest_cidr: "172.16.0.0/30".to_string(),
            management_cidrs: vec!["10.0.0.0/8".to_string()],
            allow_dns: true,
        }
        .nftables_ruleset();

        assert!(ruleset.contains("policy drop"));
        assert!(ruleset.contains("10.0.0.0/8"));
        assert!(ruleset.contains("172.16.0.0/30"));
        assert!(ruleset.contains("udp dport 53 accept"));
        assert!(ruleset.contains("ip saddr 172.16.0.0/30 drop"));
    }
}
