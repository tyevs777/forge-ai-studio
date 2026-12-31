use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProvisionRequest {
    pub project_id: String,
    pub image_id: String,
    pub profile: ResourceProfile,
    pub ttl_seconds: u32,
    pub network_policy_id: String,
    pub idempotency_key: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResourceProfile {
    pub vcpu_count: u8,
    pub memory_mib: u32,
    pub disk_mib: u32,
    pub max_processes: u32,
}

impl ResourceProfile {
    pub fn validate(&self) -> Result<(), &'static str> {
        if !(1..=8).contains(&self.vcpu_count) {
            return Err("vcpu_count must be between 1 and 8");
        }
        if !(64..=8192).contains(&self.memory_mib) {
            return Err("memory_mib must be between 64 and 8192");
        }
        if !(64..=65536).contains(&self.disk_mib) {
            return Err("disk_mib must be between 64 and 65536");
        }
        if !(1..=4096).contains(&self.max_processes) {
            return Err("max_processes must be between 1 and 4096");
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SandboxStatus {
    pub sandbox_id: String,
    pub state: String,
    pub host: String,
    pub failure_reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum SandboxAction {
    Stop,
    Restart,
    Snapshot,
    Destroy,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuditEvent {
    pub correlation_id: String,
    pub actor: String,
    pub action: String,
    pub sandbox_id: String,
    pub result: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AuthorizedPrincipal {
    pub workload_id: String,
}

pub fn authorize_internal(principal: &AuthorizedPrincipal) -> Result<(), &'static str> {
    if principal.workload_id.trim().is_empty()
        || principal.workload_id.len() > 128
        || principal.workload_id.contains('/')
    {
        Err("invalid workload identity")
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::{AuthorizedPrincipal, ProvisionRequest, ResourceProfile, authorize_internal};

    fn request() -> ProvisionRequest {
        ProvisionRequest {
            project_id: "project-1".to_string(),
            image_id: "image-1".to_string(),
            profile: ResourceProfile {
                vcpu_count: 1,
                memory_mib: 256,
                disk_mib: 1024,
                max_processes: 128,
            },
            ttl_seconds: 3600,
            network_policy_id: "policy-1".to_string(),
            idempotency_key: "request-1".to_string(),
        }
    }

    #[test]
    fn request_round_trips_as_json() {
        let json = serde_json::to_string(&request()).expect("serialize");
        let decoded: ProvisionRequest = serde_json::from_str(&json).expect("deserialize");
        assert_eq!(decoded, request());
    }

    #[test]
    fn resource_profiles_and_principals_are_authorized() {
        assert!(request().profile.validate().is_ok());
        assert!(
            authorize_internal(&AuthorizedPrincipal {
                workload_id: "forge-host-manager".to_string(),
            })
            .is_ok()
        );
        assert!(
            authorize_internal(&AuthorizedPrincipal {
                workload_id: "../root".to_string(),
            })
            .is_err()
        );
    }
}
