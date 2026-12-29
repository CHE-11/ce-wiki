//! Shared loopback HTTP transport for the question and debug feedback bridges.
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use serde_json::json;

const MAX_CONNECTIONS: usize = 16;
const MAX_BODY: usize = 256 * 1024;

pub(crate) fn accept_loop(
    listener: TcpListener,
    route: impl Fn(&HttpRequest) -> (u16, String) + Send + Sync + 'static,
) {
    let route = Arc::new(route);
    for mut stream in listener.incoming().flatten() {
        // The listener owns one reference. Each live connection owns another.
        if Arc::strong_count(&route) > MAX_CONNECTIONS {
            let _ = write_json(&mut stream, 503, r#"{"error":"busy"}"#);
            continue;
        }
        let route = Arc::clone(&route);
        let _ = std::thread::Builder::new()
            .name("ce-wiki-loopback-conn".into())
            .spawn(move || {
                let _ = serve_client(stream, &*route);
            });
    }
}

fn serve_client(
    mut stream: TcpStream,
    route: &impl Fn(&HttpRequest) -> (u16, String),
) -> std::io::Result<()> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
    let loopback = stream
        .peer_addr()
        .map(|addr| addr.ip().is_loopback())
        .unwrap_or(false);
    if !loopback {
        return write_json(&mut stream, 403, r#"{"error":"forbidden"}"#);
    }
    let request = read_http(&mut stream)?;
    let (status, body) = route(&request);
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
    write_json(&mut stream, status, &body)
}

pub(crate) struct HttpRequest {
    pub method: String,
    pub path: String,
    pub authorization: String,
    pub body: String,
}

fn read_http(stream: &mut TcpStream) -> std::io::Result<HttpRequest> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 1024];
    let header_end = loop {
        if buf.len() > MAX_BODY {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "request too large",
            ));
        }
        let read = match stream.read(&mut chunk) {
            Ok(0) => break None,
            Ok(count) => count,
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        };
        buf.extend_from_slice(&chunk[..read]);
        if let Some(index) = buf.windows(4).position(|window| window == b"\r\n\r\n") {
            break Some(index);
        }
    };
    let Some(header_end) = header_end else {
        return Err(std::io::Error::new(
            std::io::ErrorKind::UnexpectedEof,
            "incomplete request",
        ));
    };
    let header = String::from_utf8_lossy(&buf[..header_end]).to_string();
    let mut lines = header.split("\r\n");
    let request_line = lines.next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let path = parts
        .next()
        .unwrap_or("")
        .split('?')
        .next()
        .unwrap_or("")
        .to_string();
    let mut authorization = String::new();
    let mut length = 0usize;
    for line in lines {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        if name.eq_ignore_ascii_case("authorization") {
            authorization = value.trim().to_string();
        } else if name.eq_ignore_ascii_case("content-length") {
            length = value.trim().parse().unwrap_or(usize::MAX);
        }
    }
    if length > MAX_BODY {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "request too large",
        ));
    }
    let body_start = header_end + 4;
    let mut body = buf[body_start..].to_vec();
    while body.len() < length {
        let read = match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(count) => count,
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        };
        body.extend_from_slice(&chunk[..read]);
        if body.len() > MAX_BODY {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "request too large",
            ));
        }
    }
    body.truncate(length);
    let body = String::from_utf8(body)
        .map_err(|error| std::io::Error::new(std::io::ErrorKind::InvalidData, error))?;
    Ok(HttpRequest {
        method,
        path,
        authorization,
        body,
    })
}

pub(crate) fn bearer_matches(value: &str, token: &str) -> bool {
    let Some((scheme, rest)) = value.split_once(' ') else {
        return false;
    };
    if !scheme.eq_ignore_ascii_case("bearer") {
        return false;
    }
    let presented = rest.trim();
    if presented.len() != token.len() {
        return false;
    }
    let diff = presented
        .bytes()
        .zip(token.bytes())
        .fold(0u8, |diff, (left, right)| diff | (left ^ right));
    diff == 0
}

fn write_json(stream: &mut TcpStream, status: u16, body: &str) -> std::io::Result<()> {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        503 => "Service Unavailable",
        _ => "Error",
    };
    let header = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(header.as_bytes())?;
    stream.write_all(body.as_bytes())?;
    stream.flush()
}

pub(crate) fn write_endpoint(path: &Path, port: u16, token: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let payload = json!({ "port": port, "token": token, "pid": std::process::id() });
    let bytes = serde_json::to_vec_pretty(&payload).map_err(|error| error.to_string())?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, &bytes).map_err(|error| error.to_string())?;
    if std::fs::rename(&tmp, path).is_err() {
        let _ = std::fs::remove_file(path);
        std::fs::rename(&tmp, path).map_err(|error| error.to_string())?;
    }
    Ok(())
}
