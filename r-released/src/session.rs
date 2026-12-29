use crate::model;
use std::{
    fs, io,
    path::Path,
    ptr::{null, null_mut},
    slice,
};
use windows_sys::Win32::{
    Foundation::LocalFree,
    Security::Cryptography::{
        CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
    },
};

pub fn save(path: &Path, token: &str) -> io::Result<()> {
    let encrypted = protect(token.as_bytes(), true)?;
    model::write_json(path, &encrypted)
}

pub fn load(path: &Path) -> io::Result<String> {
    let encrypted: Vec<u8> = model::read_json(path)?;
    String::from_utf8(protect(&encrypted, false)?).map_err(io::Error::other)
}

pub fn clear(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        result => result,
    }
}

fn protect(bytes: &[u8], encrypt: bool) -> io::Result<Vec<u8>> {
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len().try_into().map_err(io::Error::other)?,
        pbData: bytes.as_ptr().cast_mut(),
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    unsafe {
        let success = if encrypt {
            CryptProtectData(
                &input,
                null(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &input,
                null_mut(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if success == 0 {
            return Err(io::Error::last_os_error());
        }
        if output.pbData.is_null() {
            return Err(io::Error::other("Windows returned no account session data"));
        }
        let protected = slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        LocalFree(output.pbData.cast());
        Ok(protected)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_replaces_and_clears_a_windows_protected_session() {
        let directory =
            std::env::temp_dir().join(format!("r-released-session-test-{}", std::process::id()));
        fs::create_dir(&directory).unwrap();
        let path = directory.join("account-session.json");
        let token = "synthetic-session-token";
        save(&path, token).unwrap();
        assert!(!fs::read_to_string(&path).unwrap().contains(token));
        assert_eq!(load(&path).unwrap(), token);
        save(&path, "replacement-session-token").unwrap();
        assert_eq!(load(&path).unwrap(), "replacement-session-token");
        clear(&path).unwrap();
        clear(&path).unwrap();
        assert!(!path.exists());
        fs::remove_dir(directory).unwrap();
    }
}
