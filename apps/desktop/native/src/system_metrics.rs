use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemMetricsSnapshot {
    pub ram_percent: Option<u8>,
    pub cpu_percent: Option<u8>,
    pub cpu_ghz: Option<f32>,
    pub temperature_c: Option<i32>,
}

#[tauri::command]
pub fn waluna_system_metrics() -> SystemMetricsSnapshot {
    collect_metrics()
}

#[cfg(target_os = "windows")]
fn collect_metrics() -> SystemMetricsSnapshot {
    SystemMetricsSnapshot {
        ram_percent: read_ram_percent(),
        cpu_percent: read_cpu_percent(),
        cpu_ghz: read_cpu_ghz(),
        temperature_c: read_temperature_c(),
    }
}

#[cfg(not(target_os = "windows"))]
fn collect_metrics() -> SystemMetricsSnapshot {
    SystemMetricsSnapshot {
        ram_percent: None,
        cpu_percent: None,
        cpu_ghz: None,
        temperature_c: None,
    }
}

#[cfg(target_os = "windows")]
fn read_ram_percent() -> Option<u8> {
    use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};

    let mut status: MEMORYSTATUSEX = unsafe { std::mem::zeroed() };
    status.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
    let ok = unsafe { GlobalMemoryStatusEx(&mut status) };
    if ok == 0 {
        return None;
    }
    Some(status.dwMemoryLoad.min(100) as u8)
}

#[cfg(target_os = "windows")]
fn read_cpu_percent() -> Option<u8> {
    use std::sync::{Mutex, OnceLock};
    use windows_sys::Win32::Foundation::FILETIME;
    use windows_sys::Win32::System::Threading::GetSystemTimes;

    static PREV_CPU: OnceLock<Mutex<Option<(u64, u64, u64)>>> = OnceLock::new();

    fn ft_to_u64(ft: FILETIME) -> u64 {
        ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64)
    }

    let mut idle = FILETIME {
        dwLowDateTime: 0,
        dwHighDateTime: 0,
    };
    let mut kernel = FILETIME {
        dwLowDateTime: 0,
        dwHighDateTime: 0,
    };
    let mut user = FILETIME {
        dwLowDateTime: 0,
        dwHighDateTime: 0,
    };

    let ok = unsafe { GetSystemTimes(&mut idle, &mut kernel, &mut user) };
    if ok == 0 {
        return None;
    }

    let cur = (ft_to_u64(idle), ft_to_u64(kernel), ft_to_u64(user));
    let mutex = PREV_CPU.get_or_init(|| Mutex::new(None));
    let mut guard = mutex.lock().ok()?;
    let prev = *guard;
    *guard = Some(cur);

    let (prev_idle, prev_kernel, prev_user) = prev?;
    let idle_delta = cur.0.saturating_sub(prev_idle);
    let kernel_delta = cur.1.saturating_sub(prev_kernel);
    let user_delta = cur.2.saturating_sub(prev_user);
    let total = kernel_delta.saturating_add(user_delta);
    if total == 0 {
        return Some(0);
    }
    let busy = total.saturating_sub(idle_delta);
    let pct = ((busy as f64 / total as f64) * 100.0).round().clamp(0.0, 100.0);
    Some(pct as u8)
}

#[cfg(target_os = "windows")]
fn read_cpu_ghz() -> Option<f32> {
    use windows_sys::Win32::System::SystemInformation::{GetSystemInfo, SYSTEM_INFO};

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct ProcessorPowerInformation {
        number: u32,
        max_mhz: u32,
        current_mhz: u32,
        mhz_limit: u32,
        max_idle_state: u32,
        current_idle_state: u32,
    }

    #[link(name = "powrprof")]
    extern "system" {
        fn CallNtPowerInformation(
            information_level: i32,
            input_buffer: *const std::ffi::c_void,
            input_buffer_length: u32,
            output_buffer: *mut std::ffi::c_void,
            output_buffer_length: u32,
        ) -> i32;
    }

    const PROCESSOR_INFORMATION_LEVEL: i32 = 11;

    let mut sys_info: SYSTEM_INFO = unsafe { std::mem::zeroed() };
    unsafe { GetSystemInfo(&mut sys_info) };
    let count = (sys_info.dwNumberOfProcessors as usize).clamp(1, 256);
    let mut entries = vec![ProcessorPowerInformation::default(); count];
    let byte_len = (entries.len() * std::mem::size_of::<ProcessorPowerInformation>()) as u32;

    let status = unsafe {
        CallNtPowerInformation(
            PROCESSOR_INFORMATION_LEVEL,
            std::ptr::null(),
            0,
            entries.as_mut_ptr().cast(),
            byte_len,
        )
    };
    if status != 0 {
        return None;
    }

    let (sum, n) = entries
        .iter()
        .filter(|e| e.current_mhz > 0)
        .fold((0u64, 0u64), |(acc, c), e| (acc + e.current_mhz as u64, c + 1));

    let mhz = if n > 0 {
        (sum as f64) / (n as f64)
    } else {
        entries.iter().map(|e| e.max_mhz).max()? as f64
    };
    if mhz <= 0.0 {
        return None;
    }
    Some(((mhz / 1000.0) * 10.0).round() as f32 / 10.0)
}

#[cfg(target_os = "windows")]
fn read_temperature_c() -> Option<i32> {
    let pdh = read_pdh_thermal_c();
    if let Some(c) = pdh.filter(|&c| c >= 22) {
        return Some(c);
    }
    read_nvml_temp_c().or(pdh)
}

#[cfg(target_os = "windows")]
fn read_pdh_thermal_c() -> Option<i32> {
    use std::sync::{Mutex, OnceLock};

    type PdhHandle = *mut std::ffi::c_void;
    const PDH_SUCCESS: u32 = 0;
    const PDH_FMT_DOUBLE: u32 = 0x0000_0200;
    const PDH_MORE_DATA: u32 = 0x8000_07D2;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct PdhFmtCounterValue {
        c_status: u32,
        double_value: f64,
    }

    #[repr(C)]
    struct PdhFmtCounterValueItemW {
        sz_name: *mut u16,
        fmt_value: PdhFmtCounterValue,
    }

    #[link(name = "pdh")]
    extern "system" {
        fn PdhOpenQueryW(
            data_source: *const u16,
            user_data: usize,
            query: *mut PdhHandle,
        ) -> u32;
        fn PdhAddEnglishCounterW(
            query: PdhHandle,
            full_counter_path: *const u16,
            user_data: usize,
            counter: *mut PdhHandle,
        ) -> u32;
        fn PdhCollectQueryData(query: PdhHandle) -> u32;
        fn PdhGetFormattedCounterArrayW(
            counter: PdhHandle,
            format: u32,
            buffer_size: *mut u32,
            item_count: *mut u32,
            item_buffer: *mut PdhFmtCounterValueItemW,
        ) -> u32;
        fn PdhCloseQuery(query: PdhHandle) -> u32;
    }

    struct ThermalQuery {
        query: PdhHandle,
        counter: PdhHandle,
        high_precision: bool,
    }

    // Safety: PDH handles are only accessed while holding the global Mutex.
    unsafe impl Send for ThermalQuery {}

    impl Drop for ThermalQuery {
        fn drop(&mut self) {
            if !self.query.is_null() {
                unsafe {
                    PdhCloseQuery(self.query);
                }
            }
        }
    }

    static THERMAL_QUERY: OnceLock<Mutex<Option<ThermalQuery>>> = OnceLock::new();

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    let mutex = THERMAL_QUERY.get_or_init(|| {
        let mut query: PdhHandle = std::ptr::null_mut();
        if unsafe { PdhOpenQueryW(std::ptr::null(), 0, &mut query) } != PDH_SUCCESS {
            return Mutex::new(None);
        }
        let mut counter: PdhHandle = std::ptr::null_mut();
        let hp_path = to_wide(r"\Thermal Zone Information(*)\High Precision Temperature");
        let (ok, high_precision) = if unsafe {
            PdhAddEnglishCounterW(query, hp_path.as_ptr(), 0, &mut counter)
        } == PDH_SUCCESS
        {
            (true, true)
        } else {
            let std_path = to_wide(r"\Thermal Zone Information(*)\Temperature");
            (
                unsafe { PdhAddEnglishCounterW(query, std_path.as_ptr(), 0, &mut counter) }
                    == PDH_SUCCESS,
                false,
            )
        };
        if !ok {
            unsafe {
                PdhCloseQuery(query);
            }
            return Mutex::new(None);
        }
        Mutex::new(Some(ThermalQuery {
            query,
            counter,
            high_precision,
        }))
    });

    let guard = mutex.lock().ok()?;
    let state = guard.as_ref()?;
    if unsafe { PdhCollectQueryData(state.query) } != PDH_SUCCESS {
        return None;
    }

    let mut buffer_size: u32 = 0;
    let mut item_count: u32 = 0;
    let first = unsafe {
        PdhGetFormattedCounterArrayW(
            state.counter,
            PDH_FMT_DOUBLE,
            &mut buffer_size,
            &mut item_count,
            std::ptr::null_mut(),
        )
    };
    if first != PDH_MORE_DATA || buffer_size == 0 || item_count == 0 {
        return None;
    }

    let word_count = (buffer_size as usize).div_ceil(std::mem::size_of::<u64>());
    let mut buf = vec![0u64; word_count];
    let second = unsafe {
        PdhGetFormattedCounterArrayW(
            state.counter,
            PDH_FMT_DOUBLE,
            &mut buffer_size,
            &mut item_count,
            buf.as_mut_ptr().cast(),
        )
    };
    if second != PDH_SUCCESS {
        return None;
    }

    let item_bytes = (item_count as usize).checked_mul(std::mem::size_of::<PdhFmtCounterValueItemW>())?;
    if item_bytes > buf.len() * std::mem::size_of::<u64>() {
        return None;
    }

    let items = unsafe {
        std::slice::from_raw_parts(
            buf.as_ptr().cast::<PdhFmtCounterValueItemW>(),
            item_count as usize,
        )
    };

    let mut best: Option<f64> = None;
    for item in items {
        if item.fmt_value.c_status != PDH_SUCCESS {
            continue;
        }
        let raw = item.fmt_value.double_value;
        let celsius = if state.high_precision {
            (raw / 10.0) - 273.15
        } else {
            raw - 273.15
        };
        // Ignore uncalibrated/dummy ACPI zones (like 290K = 16.85C constant placeholders)
        // when a hotter active sensor exists, while still keeping valid room/idle readings.
        if (15.0..=115.0).contains(&celsius) {
            best = Some(best.map_or(celsius, |cur| cur.max(celsius)));
        }
    }

    best.map(|c| c.round() as i32)
}

#[cfg(target_os = "windows")]
fn read_nvml_temp_c() -> Option<i32> {
    use std::sync::OnceLock;

    type NvmlInit = unsafe extern "C" fn() -> i32;
    type NvmlGetHandle = unsafe extern "C" fn(u32, *mut *mut std::ffi::c_void) -> i32;
    type NvmlGetTemp = unsafe extern "C" fn(*mut std::ffi::c_void, u32, *mut u32) -> i32;

    struct NvmlApi {
        _lib: libloading::Library,
        handle: *mut std::ffi::c_void,
        get_temp: NvmlGetTemp,
    }

    unsafe impl Send for NvmlApi {}
    unsafe impl Sync for NvmlApi {}

    static NVML: OnceLock<Option<NvmlApi>> = OnceLock::new();
    let api = NVML
        .get_or_init(|| unsafe {
            let lib = libloading::Library::new("nvml.dll").ok()?;
            let init: libloading::Symbol<NvmlInit> = lib.get(b"nvmlInit_v2\0").ok()?;
            if init() != 0 {
                return None;
            }
            let get_handle: libloading::Symbol<NvmlGetHandle> =
                lib.get(b"nvmlDeviceGetHandleByIndex_v2\0").ok()?;
            let get_temp: NvmlGetTemp = *lib.get::<NvmlGetTemp>(b"nvmlDeviceGetTemperature\0").ok()?;
            let mut handle: *mut std::ffi::c_void = std::ptr::null_mut();
            if get_handle(0, &mut handle) != 0 || handle.is_null() {
                return None;
            }
            Some(NvmlApi {
                _lib: lib,
                handle,
                get_temp,
            })
        })
        .as_ref()?;

    let mut temp: u32 = 0;
    let rc = unsafe { (api.get_temp)(api.handle, 0, &mut temp) };
    if rc == 0 && (10..=120).contains(&temp) {
        Some(temp as i32)
    } else {
        None
    }
}
