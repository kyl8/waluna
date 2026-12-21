use serde::Deserialize;
use tauri::{
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, Runtime,
};

#[cfg(windows)]
use tauri::{
    webview::PageLoadEvent, window::Color, PhysicalPosition, WebviewUrl, WebviewWindowBuilder,
    WindowEvent,
};

const LABEL: &str = "tray-panel";
#[cfg(windows)]
const WIDTH: f64 = 232.0;
#[cfg(windows)]
const HEIGHT: f64 = 304.0;

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum TrayAction {
    Dismiss,
    Open,
    Catalog,
    Library,
    Calendar,
    Downloads,
    Settings,
    Quit,
}

pub(crate) fn setup(app: &mut tauri::App) -> anyhow::Result<()> {
    let icon = app
        .default_window_icon()
        .cloned()
        .ok_or_else(|| anyhow::anyhow!("default window icon unavailable"))?;

    let tray = TrayIconBuilder::with_id("waluna-tray")
        .tooltip("Waluna")
        .icon(icon)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            let TrayIconEvent::Click {
                button,
                button_state: MouseButtonState::Up,
                position: _position,
                ..
            } = event
            else {
                return;
            };
            let app = tray.app_handle();
            match button {
                MouseButton::Left => {
                    dismiss(app);
                    perform(app, TrayAction::Open);
                }
                #[cfg(windows)]
                MouseButton::Right => {
                    if let Err(error) = toggle_popup(app, _position) {
                        tracing::warn!(%error, "Could not open the tray panel");
                    }
                }
                _ => {}
            }
        });

    #[cfg(not(windows))]
    let tray = {
        use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
        let entries = [
            ("open", "Abrir Waluna", TrayAction::Open),
            ("catalog", "Explorar", TrayAction::Catalog),
            ("library", "Biblioteca", TrayAction::Library),
            ("calendar", "Calendário", TrayAction::Calendar),
            ("downloads", "Downloads", TrayAction::Downloads),
            ("settings", "Configurações", TrayAction::Settings),
            ("quit", "Sair do Waluna", TrayAction::Quit),
        ];
        let menu = Menu::new(app)?;
        for (id, label, _) in entries {
            if matches!(id, "settings" | "quit") {
                menu.append(&PredefinedMenuItem::separator(app)?)?;
            }
            menu.append(&MenuItem::with_id(app, id, label, true, None::<&str>)?)?;
        }
        tray.menu(&menu).on_menu_event(move |app, event| {
            if let Some((_, _, action)) =
                entries.iter().find(|(id, _, _)| *id == event.id().as_ref())
            {
                perform(app, *action);
            }
        })
    };

    tray.build(app)?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn waluna_tray_action(
    window: tauri::WebviewWindow,
    action: TrayAction,
) -> Result<(), String> {
    if window.label() != LABEL {
        return Err("Ação reservada ao menu da bandeja".into());
    }
    let app = window.app_handle().clone();
    app.clone()
        .run_on_main_thread(move || {
            dismiss(&app);
            perform(&app, action);
        })
        .map_err(|error| error.to_string())
}

fn dismiss<R: Runtime>(app: &AppHandle<R>) {
    if let Some(popup) = app.get_webview_window(LABEL) {
        let _ = popup.destroy();
    }
}

fn perform<R: Runtime>(app: &AppHandle<R>, action: TrayAction) {
    let route = match action {
        TrayAction::Dismiss => return,
        TrayAction::Open => None,
        TrayAction::Catalog => Some("/catalog"),
        TrayAction::Library => Some("/library"),
        TrayAction::Calendar => Some("/calendar"),
        TrayAction::Downloads => Some("/torrents"),
        TrayAction::Settings => Some("/settings"),
        TrayAction::Quit => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                waluna_back::api::handlers::torrent::shutdown().await;
                app.exit(0);
            });
            return;
        }
    };
    if app.get_webview_window("main").is_some() {
        if let Some(route) = route {
            super::show_main_route(app, route);
        } else {
            super::show_main_window(app);
        }
    } else if let Some(window) = app.get_webview_window("setup") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[cfg(windows)]
fn toggle_popup<R: Runtime>(
    app: &AppHandle<R>,
    cursor: PhysicalPosition<f64>,
) -> anyhow::Result<()> {
    if let Some(window) = app.get_webview_window(LABEL) {
        window.destroy()?;
        return Ok(());
    }

    let monitor = app
        .monitor_from_point(cursor.x, cursor.y)?
        .or(app.primary_monitor()?)
        .ok_or_else(|| anyhow::anyhow!("monitor not found"))?;
    let work = monitor.work_area();
    let origin = popup_origin(
        cursor,
        (
            work.position.x,
            work.position.y,
            work.size.width,
            work.size.height,
        ),
        monitor.scale_factor(),
    );

    let popup = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("tray.html".into()))
        .title("Atalhos do Waluna")
        .inner_size(WIDTH, HEIGHT)
        .decorations(false)
        .resizable(false)
        .shadow(false)
        .transparent(true)
        .background_color(Color(0, 0, 0, 0))
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .focused(false)
        .on_navigation(|url| {
            url.path() == "/tray.html"
                && matches!(
                    url.host_str(),
                    Some("localhost" | "127.0.0.1" | "tauri.localhost")
                )
        })
        .on_page_load(move |window, payload| {
            if payload.event() == PageLoadEvent::Finished {
                if let Err(error) = window.set_position(origin).and_then(|_| window.show()) {
                    tracing::warn!(%error, "Could not display the tray panel");
                    let _ = window.destroy();
                    return;
                }
                let _ = window.set_focus();
            }
        });
    let popup = super::apply_windows_webview_args(popup).build()?;
    let window = popup.clone();
    popup.on_window_event(move |event| {
        if matches!(event, WindowEvent::Focused(false)) && window.is_visible().unwrap_or(false) {
            let _ = window.destroy();
        }
    });
    Ok(())
}

#[cfg(windows)]
fn popup_origin(
    cursor: PhysicalPosition<f64>,
    (left, top, width, height): (i32, i32, u32, u32),
    scale: f64,
) -> PhysicalPosition<i32> {
    let left = f64::from(left);
    let top = f64::from(top);
    let right = left + f64::from(width);
    let bottom = top + f64::from(height);
    let w = WIDTH * scale;
    let h = HEIGHT * scale;
    let gap = 4.0 * scale;
    let y = if cursor.y - h - gap >= top {
        cursor.y - h - gap
    } else {
        cursor.y + gap
    };
    PhysicalPosition::new(
        (cursor.x - w + gap)
            .clamp(left, (right - w).max(left))
            .round() as i32,
        y.clamp(top, (bottom - h).max(top)).round() as i32,
    )
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn tray_popup_stays_inside_work_area_and_uses_monitor_dpi() {
        let work = (0, 0, 1920, 1040);
        assert_eq!(
            popup_origin(PhysicalPosition::new(1890.0, 1058.0), work, 1.0),
            PhysicalPosition::new(1662, 736)
        );
        assert_eq!(
            popup_origin(
                PhysicalPosition::new(-1870.0, 0.0),
                (-1920, 40, 1920, 1040),
                1.5,
            ),
            PhysicalPosition::new(-1920, 40)
        );
        assert_eq!(
            popup_origin(PhysicalPosition::new(50.0, 80.0), (0, 0, 200, 250), 2.0),
            PhysicalPosition::new(0, 0)
        );
    }
}
