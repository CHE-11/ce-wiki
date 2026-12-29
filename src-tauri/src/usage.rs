#[cfg(windows)]
fn marker_name(pid: u32, role: &str) -> Vec<u16> {
    format!("Local\\ce-wiki-mcp-{pid}-{role}\0").encode_utf16().collect()
}

// Lifetime follows the server. No command line inspection or extra worker.
#[cfg(windows)]
pub(crate) fn mark_mcp(role: &str) -> Option<std::os::windows::io::OwnedHandle> {
    use std::os::windows::io::{FromRawHandle, OwnedHandle};
    let name = marker_name(std::process::id(), role);
    // SAFETY: name is NUL terminated and the returned handle has one owner.
    unsafe {
        let handle = windows_sys::Win32::System::Threading::CreateEventW(
            std::ptr::null(), 0, 0, name.as_ptr(),
        );
        (!handle.is_null()).then(|| OwnedHandle::from_raw_handle(handle))
    }
}

