use std::sync::mpsc;
use tauri::{Runtime, WebviewWindow};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2Environment12, ICoreWebView2_17, COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY,
};
use windows_core::{Interface, PCWSTR};
use windows_sys::Win32::System::Memory::{
    MapViewOfFile, UnmapViewOfFile, FILE_MAP_WRITE, MEMORY_MAPPED_VIEW_ADDRESS,
};

use super::FRAME_BYTES;

// Independent writable mapping: the WebView owns its read-only view; no COM object crosses threads.
pub(super) struct SharedFrame(usize);

impl SharedFrame {
    pub(super) fn ptr(&self) -> *mut u8 {
        self.0 as *mut u8
    }
}

impl Drop for SharedFrame {
    fn drop(&mut self) {
        unsafe {
            UnmapViewOfFile(MEMORY_MAPPED_VIEW_ADDRESS {
                Value: self.ptr().cast(),
            });
        }
    }
}

pub(super) async fn open<R: Runtime>(window: &WebviewWindow<R>, id: u64) -> Option<SharedFrame> {
    let (sender, receiver) = mpsc::sync_channel(1);
    window
        .with_webview(move |platform| {
            let frame = (|| unsafe {
                let environment = platform
                    .environment()
                    .cast::<ICoreWebView2Environment12>()
                    .ok()?;
                let browser = platform
                    .controller()
                    .CoreWebView2()
                    .ok()?
                    .cast::<ICoreWebView2_17>()
                    .ok()?;
                let buffer = environment.CreateSharedBuffer(FRAME_BYTES as u64).ok()?;
                let mut handle = std::mem::zeroed();
                buffer.FileMappingHandle(&mut handle).ok()?;
                let mapped = MapViewOfFile(handle.0, FILE_MAP_WRITE, 0, 0, FRAME_BYTES);
                if mapped.Value.is_null() {
                    return None;
                }
                let mapped = SharedFrame(mapped.Value as usize);
                let metadata: Vec<_> = format!(r#"{{"walunaMpvSession":{id}}}"#)
                    .encode_utf16()
                    .chain([0])
                    .collect();
                browser
                    .PostSharedBufferToScript(
                        &buffer,
                        COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY,
                        PCWSTR(metadata.as_ptr()),
                    )
                    .ok()?;
                let _ = buffer.Close();
                Some(mapped)
            })();
            let _ = sender.send(frame);
        })
        .ok()?;
    tauri::async_runtime::spawn_blocking(move || receiver.recv().ok().flatten())
        .await
        .ok()
        .flatten()
}
