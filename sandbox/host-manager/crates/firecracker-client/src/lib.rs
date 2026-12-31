use std::io::{Read, Write};
use std::os::unix::net::UnixStream;
use std::path::Path;
use std::time::Duration;

#[derive(Debug)]
pub struct ApiError {
    message: String,
}

impl ApiError {
    fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
        }
    }
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(&self.message)
    }
}

impl std::error::Error for ApiError {}

pub struct FirecrackerClient {
    socket_path: std::path::PathBuf,
    timeout: Duration,
}

impl FirecrackerClient {
    pub fn new(socket_path: impl AsRef<Path>, timeout: Duration) -> Self {
        Self {
            socket_path: socket_path.as_ref().to_path_buf(),
            timeout,
        }
    }

    pub fn get(&self, path: &str) -> Result<String, ApiError> {
        self.request("GET", path, None)
    }

    pub fn put(&self, path: &str, body: &str) -> Result<String, ApiError> {
        self.request("PUT", path, Some(body))
    }

    fn request(&self, method: &str, path: &str, body: Option<&str>) -> Result<String, ApiError> {
        let mut stream = UnixStream::connect(&self.socket_path)
            .map_err(|error| ApiError::new(format!("connect failed: {error}")))?;
        stream
            .set_read_timeout(Some(self.timeout))
            .map_err(|error| ApiError::new(format!("set timeout failed: {error}")))?;

        let body = body.unwrap_or("");
        let request = format!(
            "{method} {path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
            body.len()
        );
        stream
            .write_all(request.as_bytes())
            .map_err(|error| ApiError::new(format!("write failed: {error}")))?;

        let mut response = String::new();
        stream
            .read_to_string(&mut response)
            .map_err(|error| ApiError::new(format!("read failed: {error}")))?;

        let status = response
            .lines()
            .next()
            .ok_or_else(|| ApiError::new("empty response"))?;
        if !status.contains(" 200 ") && !status.contains(" 204 ") {
            return Err(ApiError::new(format!("Firecracker API error: {status}")));
        }

        Ok(response
            .split_once("\r\n\r\n")
            .map(|(_, body)| body.to_string())
            .unwrap_or_default())
    }
}
