use crate::wide;
use std::{
    ffi::c_void,
    io::{self, Write},
    ptr::{null, null_mut},
};
use windows_sys::Win32::Networking::WinHttp::*;

struct Handle(*mut c_void);
impl Handle {
    fn new(raw: *mut c_void) -> io::Result<Self> {
        if raw.is_null() {
            Err(io::Error::last_os_error())
        } else {
            Ok(Self(raw))
        }
    }
}
impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            WinHttpCloseHandle(self.0);
        }
    }
}

pub fn transfer(
    url: &str,
    body: Option<&[u8]>,
    token: Option<&str>,
    mut out: impl Write,
    limit: u64,
) -> io::Result<()> {
    let (tls, rest) = if let Some(rest) = url.strip_prefix("https://") {
        (true, rest)
    } else if let Some(rest) = url.strip_prefix("http://").filter(|_| token.is_none()) {
        (false, rest)
    } else {
        return Err(io::Error::other("Invalid HTTP URL"));
    };
    let (host, path) = rest.split_once('/').unwrap_or((rest, ""));
    if host.is_empty()
        || !host
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b".-".contains(&byte))
    {
        return Err(io::Error::other("Invalid HTTP host"));
    }
    if token.is_some() && host != "juicewrldapi.com" {
        return Err(io::Error::other("Invalid account server"));
    }
    let mut headers = "Accept: */*\r\n".to_owned();
    if let Some(token) = token {
        if !token
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
        {
            return Err(io::Error::other("Invalid account token"));
        }
        headers.push_str(&format!("Authorization: Token {token}\r\n"));
    }
    if body.is_some() {
        headers.push_str("Content-Type: application/json\r\n");
    }
    // The account's list of signed-in devices names each one by this.
    let user_agent = wide(concat!("UnreleasedLite/", env!("CARGO_PKG_VERSION")));
    let host = wide(host);
    let path = wide(&format!("/{path}"));
    let method = wide(if body.is_some() { "POST" } else { "GET" });
    let headers = wide(&headers);
    let body = body.unwrap_or_default();
    unsafe {
        let session = Handle::new(WinHttpOpen(
            user_agent.as_ptr(),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            null(),
            null(),
            0,
        ))?;
        check(WinHttpSetTimeouts(session.0, 5000, 5000, 15000, 15000))?;
        let conn = Handle::new(WinHttpConnect(
            session.0,
            host.as_ptr(),
            if tls { 443 } else { 80 },
            0,
        ))?;
        let req = Handle::new(WinHttpOpenRequest(
            conn.0,
            method.as_ptr(),
            path.as_ptr(),
            null(),
            null(),
            null(),
            if tls { WINHTTP_FLAG_SECURE } else { 0 },
        ))?;
        let mut policy = if token.is_some() {
            WINHTTP_OPTION_REDIRECT_POLICY_NEVER
        } else {
            WINHTTP_OPTION_REDIRECT_POLICY_DISALLOW_HTTPS_TO_HTTP
        };
        check(WinHttpSetOption(
            req.0,
            WINHTTP_OPTION_REDIRECT_POLICY,
            (&mut policy as *mut u32).cast(),
            4,
        ))?;
        check(WinHttpSendRequest(
            req.0,
            headers.as_ptr(),
            u32::MAX,
            body.as_ptr() as *mut c_void,
            body.len() as u32,
            body.len() as u32,
            0,
        ))?;
        check(WinHttpReceiveResponse(req.0, null_mut()))?;
        let mut status = 0u32;
        let mut size = 4;
        check(WinHttpQueryHeaders(
            req.0,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            null(),
            (&mut status as *mut u32).cast(),
            &mut size,
            null_mut(),
        ))?;
        if !(200..300).contains(&status) {
            if status == 401 && token.is_some() {
                return Err(io::Error::new(
                    io::ErrorKind::PermissionDenied,
                    "Your session has ended. Sign in again",
                ));
            }
            return Err(io::Error::other(match status {
                429 | 503 => "The server is busy. Try again in a minute".to_owned(),
                _ => format!("HTTP {status}"),
            }));
        }
        let mut buffer = [0u8; 32768];
        let mut total = 0;
        loop {
            let mut n = 0;
            check(WinHttpReadData(
                req.0,
                buffer.as_mut_ptr().cast(),
                buffer.len() as u32,
                &mut n,
            ))?;
            if n == 0 {
                return Ok(());
            }
            total += u64::from(n);
            if total > limit {
                return Err(io::Error::other("Response exceeds the size limit"));
            }
            out.write_all(&buffer[..n as usize])?;
        }
    }
}

fn check(ok: i32) -> io::Result<()> {
    if ok == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

pub fn json<T: serde::de::DeserializeOwned>(
    url: &str,
    body: Option<&[u8]>,
    token: Option<&str>,
) -> io::Result<T> {
    let mut bytes = Vec::new();
    transfer(url, body, token, &mut bytes, 48 * 1024 * 1024)?;
    Ok(serde_json::from_slice(&bytes)?)
}
