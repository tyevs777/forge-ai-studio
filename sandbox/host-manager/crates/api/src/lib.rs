use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};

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
pub struct PreviewProxyConfig {
    pub expected_token: String,
    pub target_host: String,
    pub target_port: u16,
}

impl PreviewProxyConfig {
    pub fn authorize_request(&self, authorization: Option<&str>) -> Result<(), &'static str> {
        let Some(authorization) = authorization else {
            return Err("missing authorization");
        };
        let Some(token) = authorization.strip_prefix("Bearer ") else {
            return Err("invalid authorization scheme");
        };
        if token.is_empty() || token != self.expected_token {
            return Err("invalid preview token");
        }
        Ok(())
    }

    pub fn target(&self) -> Result<(String, u16), &'static str> {
        let host = self.target_host.trim();
        if host != "172.16.0.2" {
            return Err("preview target is not an isolated guest address");
        }
        if !(1..=65535).contains(&self.target_port) {
            return Err("invalid preview target port");
        }
        Ok((host.to_string(), self.target_port))
    }

    pub fn connect(&self, authorization: Option<&str>) -> std::io::Result<std::net::TcpStream> {
        self.authorize_request(authorization)
            .map_err(|reason| std::io::Error::new(std::io::ErrorKind::PermissionDenied, reason))?;
        let (host, port) = self
            .target()
            .map_err(|reason| std::io::Error::new(std::io::ErrorKind::InvalidInput, reason))?;
        std::net::TcpStream::connect((host.as_str(), port))
    }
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
        return Err("invalid workload identity");
    }
    Ok(())
}

#[derive(Debug, Clone)]
pub struct ApiState {
    sandboxes: Arc<Mutex<HashMap<String, SandboxStatus>>>,
}

impl ApiState {
    pub fn new() -> Self {
        Self {
            sandboxes: Arc::new(Mutex::new(HashMap::new())),
        }
    }
}

impl Default for ApiState {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Debug)]
pub struct ApiResponse {
    pub status: u16,
    pub reason: &'static str,
    pub body: String,
}

impl ApiResponse {
    fn json(status: u16, reason: &'static str, body: impl Serialize) -> Self {
        Self {
            status,
            reason,
            body: serde_json::to_string(&body).expect("serializable response"),
        }
    }

    fn text(status: u16, reason: &'static str, body: impl Into<String>) -> Self {
        Self {
            status,
            reason,
            body: body.into(),
        }
    }
}

pub fn handle_request(
    method: &str,
    target: &str,
    headers: &HashMap<String, String>,
    body: &str,
    state: &ApiState,
) -> ApiResponse {
    let principal = headers
        .get("x-workload-identity")
        .map(|workload_id| AuthorizedPrincipal {
            workload_id: workload_id.clone(),
        });

    if principal
        .as_ref()
        .is_none_or(|principal| authorize_internal(principal).is_err())
    {
        return ApiResponse::text(401, "Unauthorized", "unauthorized");
    }

    if method == "POST" && target == "/internal/v1/sandboxes" {
        let request: ProvisionRequest = match serde_json::from_str(body) {
            Ok(request) => request,
            Err(_) => {
                return ApiResponse::text(400, "Bad Request", "invalid provision request");
            }
        };
        if request.profile.validate().is_err()
            || request.project_id.is_empty()
            || request.image_id.is_empty()
            || request.network_policy_id.is_empty()
            || request.idempotency_key.is_empty()
            || request.idempotency_key.chars().any(|character| {
                !character.is_ascii_alphanumeric() && character != '-' && character != '_'
            })
        {
            return ApiResponse::text(400, "Bad Request", "invalid provision request");
        }

        let sandbox_id = format!("sandbox-{}", request.idempotency_key);
        let status = SandboxStatus {
            sandbox_id: sandbox_id.clone(),
            state: "REQUESTED".to_string(),
            host: "unassigned".to_string(),
            failure_reason: None,
        };
        state
            .sandboxes
            .lock()
            .expect("sandbox state")
            .insert(sandbox_id, status.clone());
        return ApiResponse::json(202, "Accepted", status);
    }

    let prefix = "/internal/v1/sandboxes/";
    if method == "GET" && target.starts_with(prefix) {
        let sandbox_id = target.trim_start_matches(prefix);
        return match state
            .sandboxes
            .lock()
            .expect("sandbox state")
            .get(sandbox_id)
        {
            Some(status) => ApiResponse::json(200, "OK", status),
            None => ApiResponse::text(404, "Not Found", "sandbox not found"),
        };
    }

    ApiResponse::text(404, "Not Found", "not found")
}

pub fn serve(listener: TcpListener, state: ApiState) -> std::io::Result<()> {
    for stream in listener.incoming() {
        let mut stream = stream?;
        let state = state.clone();
        std::thread::spawn(move || {
            let _ = handle_stream(&mut stream, &state);
        });
    }
    Ok(())
}

fn handle_stream(stream: &mut TcpStream, state: &ApiState) -> std::io::Result<()> {
    let mut request = Vec::new();
    let mut buffer = [0_u8; 8192];
    let header_end = loop {
        let count = stream.read(&mut buffer)?;
        if count == 0 {
            return Ok(());
        }
        request.extend_from_slice(&buffer[..count]);
        if let Some(position) = request.windows(4).position(|window| window == b"\r\n\r\n") {
            break position + 4;
        }
    };

    let request_text = String::from_utf8_lossy(&request);
    let head = &request_text[..header_end];
    let mut content_length = 0_usize;
    for line in head.lines().skip(1) {
        if let Some((name, value)) = line.split_once(':') {
            if name.eq_ignore_ascii_case("content-length") {
                content_length = value.trim().parse().unwrap_or_default();
            }
        }
    }

    while request.len() < header_end + content_length {
        let count = stream.read(&mut buffer)?;
        if count == 0 {
            break;
        }
        request.extend_from_slice(&buffer[..count]);
    }

    let request_text = String::from_utf8_lossy(&request);
    let (head, body) = request_text
        .split_once("\r\n\r\n")
        .unwrap_or((request_text.as_ref(), ""));
    let mut lines = head.lines();
    let Some(request_line) = lines.next() else {
        return Ok(());
    };
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or_default();
    let target = parts.next().unwrap_or_default();
    let mut headers = HashMap::new();
    for line in lines {
        if let Some((name, value)) = line.split_once(':') {
            headers.insert(name.trim().to_ascii_lowercase(), value.trim().to_string());
        }
    }
    let response = handle_request(method, target, &headers, body, state);
    let response_text = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        response.status,
        response.reason,
        response.body.len(),
        response.body
    );
    stream.write_all(response_text.as_bytes())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        ApiState, AuthorizedPrincipal, PreviewProxyConfig, ProvisionRequest, ResourceProfile,
        authorize_internal, handle_request,
    };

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

    #[test]
    fn provision_request_requires_workload_identity_and_returns_status() {
        let state = ApiState::new();
        let mut headers = std::collections::HashMap::new();
        headers.insert(
            "x-workload-identity".to_string(),
            "forge-host-manager".to_string(),
        );
        let response = handle_request(
            "POST",
            "/internal/v1/sandboxes",
            &headers,
            &serde_json::to_string(&request()).expect("serialize"),
            &state,
        );
        assert_eq!(response.status, 202);
        assert!(response.body.contains("sandbox-request-1"));
    }

    #[test]
    fn preview_proxy_requires_a_matching_short_lived_token() {
        let config = PreviewProxyConfig {
            expected_token: "preview-secret".to_string(),
            target_host: "172.16.0.2".to_string(),
            target_port: 8080,
        };
        assert!(config.authorize_request(None).is_err());
        assert!(
            config
                .authorize_request(Some("Basic preview-secret"))
                .is_err()
        );
        assert!(
            config
                .authorize_request(Some("Bearer preview-secret"))
                .is_ok()
        );
        assert_eq!(
            config.target().expect("target"),
            ("172.16.0.2".to_string(), 8080)
        );

        let mut public_target = config.clone();
        public_target.target_host = "93.184.216.34".to_string();
        assert!(public_target.target().is_err());
    }
}
