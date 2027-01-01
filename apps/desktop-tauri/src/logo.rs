//! The logo in the colour that the person chose, while Verso is open. The program and its shortcuts
//! keep the rose one.

use tauri::image::Image;
use tauri::{include_image, AppHandle, Manager, WebviewWindow};
use verso_core::rules::AccentColor;

/// The size of the logo near the clock, and of the window on a screen that is not magnified.
const SMALL: u32 = 32;

/// Each picture is made by `scripts/generate-icon.swift`.
macro_rules! colored {
    ($size:expr, $small:literal, $big:literal) => {
        if $size <= SMALL {
            include_image!($small)
        } else {
            include_image!($big)
        }
    };
}

/// The logo in this colour, or nothing for the rose of Verso.
fn in_color(color: AccentColor, size: u32) -> Option<Image<'static>> {
    Some(match color {
        AccentColor::System | AccentColor::Pink => return None,
        AccentColor::Blue => {
            colored!(size, "icons/accent/blue-32.png", "icons/accent/blue-64.png")
        }
        AccentColor::Purple => {
            colored!(size, "icons/accent/purple-32.png", "icons/accent/purple-64.png")
        }
        AccentColor::Red => colored!(size, "icons/accent/red-32.png", "icons/accent/red-64.png"),
        AccentColor::Orange => {
            colored!(size, "icons/accent/orange-32.png", "icons/accent/orange-64.png")
        }
        AccentColor::Yellow => {
            colored!(size, "icons/accent/yellow-32.png", "icons/accent/yellow-64.png")
        }
        AccentColor::Green => {
            colored!(size, "icons/accent/green-32.png", "icons/accent/green-64.png")
        }
        AccentColor::Graphite => {
            colored!(size, "icons/accent/graphite-32.png", "icons/accent/graphite-64.png")
        }
    })
}

fn or_rose(app: &AppHandle, color: AccentColor, size: u32) -> Option<Image<'_>> {
    in_color(color, size).or_else(|| app.default_window_icon().cloned())
}

/// The logo near the clock.
pub fn for_tray(app: &AppHandle, color: AccentColor) -> Option<Image<'_>> {
    or_rose(app, color, SMALL)
}

/// Windows shows this logo in the title bar, in the taskbar and in Alt+Tab.
pub fn show_on(window: &WebviewWindow, color: AccentColor) -> tauri::Result<()> {
    let size = if window.scale_factor()? > 1.0 { SMALL * 2 } else { SMALL };
    match or_rose(window.app_handle(), color, size) {
        Some(logo) => window.set_icon(logo),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_color_has_its_own_logo() {
        for size in [SMALL, SMALL * 2] {
            let mut seen: Vec<Vec<u8>> = Vec::new();
            for color in [
                AccentColor::Blue,
                AccentColor::Purple,
                AccentColor::Red,
                AccentColor::Orange,
                AccentColor::Yellow,
                AccentColor::Green,
                AccentColor::Graphite,
            ] {
                let logo = in_color(color, size).expect("a logo in this color");
                assert_eq!((logo.width(), logo.height()), (size, size), "{color:?}");
                assert!(!seen.iter().any(|other| other == logo.rgba()), "{color:?}");
                seen.push(logo.rgba().to_vec());
            }
        }
        assert!(in_color(AccentColor::System, SMALL).is_none());
        assert!(in_color(AccentColor::Pink, SMALL).is_none());
    }
}
