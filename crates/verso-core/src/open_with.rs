//! The other programs of Windows that open photos. The Mac app asks macOS from Swift instead.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoApp {
    /// How the system names the program.
    pub id: String,
    /// The name that a person knows.
    pub name: String,
    /// The system opens all of these photos with it.
    pub is_default: bool,
    /// It is made to work on photos, rather than only to show them.
    #[serde(default)]
    pub is_for_photos: bool,
    /// A small PNG picture, as a data URL.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
}

/// The programs that open all of these photos: the default one, then the others by name.
pub fn apps_for(photos: &[PathBuf]) -> Vec<PhotoApp> {
    system::apps_for(photos)
}

/// The programs of this computer that open photos. Those that open scans too are made for photos: a
/// browser, for instance, does not.
pub fn installed() -> Vec<PhotoApp> {
    let for_format = |name: &str| system::apps_for(&[PathBuf::from(name)]);
    let (mut apps, scans) = (for_format("photo.jpg"), for_format("scan.tif"));
    for app in &mut apps {
        app.is_for_photos = scans.iter().any(|other| other.id == app.id);
    }
    let others: Vec<PhotoApp> = scans
        .into_iter()
        .filter(|scan| apps.iter().all(|app| app.id != scan.id))
        .map(|app| PhotoApp { is_default: false, ..app })
        .collect();
    apps.extend(others);
    apps
}

/// Opens the photos with one of these programs. Without one, the person chooses it for the first
/// photo in the window of the system.
pub fn open(photos: &[PathBuf], app: Option<&str>) -> Result<(), String> {
    match (photos.first(), app) {
        (None, _) => Ok(()),
        (Some(_), Some(app)) => system::open(photos, app),
        (Some(first), None) => system::choose(first),
    }
}

#[cfg(not(windows))]
mod system {
    use super::PhotoApp;
    use std::path::{Path, PathBuf};

    pub fn apps_for(_photos: &[PathBuf]) -> Vec<PhotoApp> {
        Vec::new()
    }

    pub fn open(_photos: &[PathBuf], _app: &str) -> Result<(), String> {
        Err("Only the Windows app opens other programs from here".into())
    }

    pub fn choose(_photo: &Path) -> Result<(), String> {
        open(&[], "")
    }
}

#[cfg(windows)]
mod system {
    use super::PhotoApp;
    use crate::naming::name_key;
    use base64::{engine::general_purpose::STANDARD, Engine};
    use image::{DynamicImage, ImageFormat, RgbaImage};
    use std::collections::BTreeSet;
    use std::io::Cursor;
    use std::path::{Path, PathBuf};
    use std::thread;
    use windows::core::{Error, Result, HSTRING, PCWSTR, PWSTR};
    use windows::Win32::Foundation::{E_FAIL, ERROR_CANCELLED};
    use windows::Win32::Graphics::Imaging::{
        CLSID_WICImagingFactory, GUID_WICPixelFormat32bppRGBA, IWICImagingFactory,
        WICConvertBitmapSource,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, IDataObject,
        CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Controls::{IImageList, ILD_TRANSPARENT};
    use windows::Win32::UI::Shell::Common::ITEMIDLIST;
    use windows::Win32::UI::Shell::{
        AssocQueryStringW, BHID_DataObject, IAssocHandler, ILCreateFromPathW, ILFree,
        SHAssocEnumHandlers, SHCreateShellItemArrayFromIDLists, SHGetImageList,
        SHLoadIndirectString, SHOpenWithDialog, Shell_GetCachedImageIndexW, ASSOCF_NONE,
        ASSOCSTR_FRIENDLYAPPNAME, ASSOC_FILTER_RECOMMENDED, OAIF_EXEC, OPENASINFO, SHIL_LARGE,
    };
    use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, HICON};

    /// How the system names a program, the name that a person knows, and what starts it.
    type Program = (String, String, IAssocHandler);

    /// The programs of Windows must be asked from a thread of their own kind.
    fn in_shell_thread<T: Send>(work: impl FnOnce() -> Result<T> + Send) -> Result<T> {
        thread::scope(|scope| {
            let asked = scope.spawn(|| {
                // SAFETY: every successful start is followed by one end, on the same thread.
                unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()? };
                let result = work();
                unsafe { CoUninitialize() };
                result
            });
            asked.join().unwrap_or_else(|_| Err(Error::from_hresult(E_FAIL)))
        })
    }

    /// Windows Shell refuses paths written with slashes.
    fn native(path: &Path) -> HSTRING {
        HSTRING::from(path.to_string_lossy().replace('/', "\\"))
    }

    fn extension(photo: &Path) -> String {
        let extension = photo.extension().unwrap_or_default().to_string_lossy();
        format!(".{}", extension.to_lowercase())
    }

    /// Reads a text that Windows made, then gives its memory back.
    fn taken(text: Result<PWSTR>) -> Result<String> {
        let text = text?;
        // SAFETY: Windows gives a complete text that belongs to the caller.
        unsafe {
            let read = text.to_string();
            CoTaskMemFree(Some(text.0 as *const _));
            read.map_err(|_| Error::from_hresult(E_FAIL))
        }
    }

    fn handlers(extension: &str) -> Result<Vec<Program>> {
        // SAFETY: the text lives until the call ends, and each object is only used on this thread.
        unsafe {
            let found = SHAssocEnumHandlers(&HSTRING::from(extension), ASSOC_FILTER_RECOMMENDED)?;
            let mut handlers = Vec::new();
            loop {
                let mut next = [None];
                let mut count = 0;
                let is_read = found.Next(&mut next, Some(&mut count)).is_ok();
                let Some(handler) = next[0].take().filter(|_| is_read && count == 1) else {
                    return Ok(handlers);
                };
                if let (Ok(id), Ok(name)) = (taken(handler.GetName()), taken(handler.GetUIName())) {
                    handlers.push((id, name, handler));
                }
            }
        }
    }

    pub fn apps_for(photos: &[PathBuf]) -> Vec<PhotoApp> {
        let extensions: BTreeSet<String> = photos.iter().map(|photo| extension(photo)).collect();
        let find = || {
            let mut common: Option<Vec<Program>> = None;
            for extension in &extensions {
                let apps = handlers(extension)?;
                common = Some(match common {
                    None => apps,
                    Some(mut known) => {
                        known.retain(|(id, ..)| apps.iter().any(|(other, ..)| other == id));
                        known
                    }
                });
            }
            // Photos of two formats can have two usual programs. Then none is the default of both.
            let mut defaults = extensions.iter().map(|extension| default_name(extension));
            let first = defaults.next().flatten();
            let default = first.filter(|name| defaults.all(|other| other.as_ref() == Some(name)));

            let mut apps: Vec<PhotoApp> = common
                .unwrap_or_default()
                .into_iter()
                .map(|(id, name, handler)| {
                    let is_default = default.as_ref() == Some(&name);
                    PhotoApp { icon: icon(&handler), id, name, is_default, is_for_photos: false }
                })
                .collect();
            apps.sort_by_cached_key(|app| (!app.is_default, name_key(&app.name)));
            Ok(apps)
        };
        in_shell_thread(find).unwrap_or_default()
    }

    fn text_of(buffer: &[u16]) -> Option<String> {
        let text = buffer.split(|unit| *unit == 0).next()?;
        String::from_utf16(text).ok().filter(|text| !text.is_empty())
    }

    /// The program that opens this format after a double click.
    fn default_name(extension: &str) -> Option<String> {
        let mut buffer = [0; 512];
        let mut length = buffer.len() as u32;
        let (extension, name) = (HSTRING::from(extension), PWSTR(buffer.as_mut_ptr()));
        // SAFETY: Windows writes at most `length` units in the buffer.
        let read = unsafe {
            AssocQueryStringW(
                ASSOCF_NONE,
                ASSOCSTR_FRIENDLYAPPNAME,
                &extension,
                PCWSTR::null(),
                Some(name),
                &mut length,
            )
        };
        read.is_ok().then(|| text_of(&buffer)).flatten()
    }

    /// The icon of a program, twice as large as it is shown, for sharp displays.
    fn icon(handler: &IAssocHandler) -> Option<String> {
        let (mut path, mut index) = (PWSTR::null(), 0);
        // SAFETY: both places live until the call returns.
        let found = unsafe { handler.GetIconLocation(&mut path, &mut index) };
        let path = taken(found.map(|()| path)).ok()?;
        let picture = if path.starts_with('@') {
            packaged_picture(&path)?
        } else {
            shell_picture(&path, index).ok()?
        };
        let mut png = Cursor::new(Vec::new());
        picture.write_to(&mut png, ImageFormat::Png).ok()?;
        Some(format!("data:image/png;base64,{}", STANDARD.encode(png.into_inner())))
    }

    /// An app of the Microsoft Store names a picture among its resources instead of a file.
    fn packaged_picture(resource: &str) -> Option<DynamicImage> {
        let mut buffer = [0; 1024];
        // SAFETY: Windows writes at most the length of the buffer.
        unsafe { SHLoadIndirectString(&HSTRING::from(resource), &mut buffer, None).ok()? };
        Some(image::open(text_of(&buffer)?).ok()?.thumbnail(32, 32))
    }

    /// Reads the icon from the cache that Explorer uses.
    pub(super) fn shell_picture(path: &str, index: i32) -> Result<DynamicImage> {
        let failed = || Error::from_hresult(E_FAIL);
        // SAFETY: every object belongs to this thread, and the icon is given back once.
        unsafe {
            let position = Shell_GetCachedImageIndexW(&HSTRING::from(path), index, 0);
            if position < 0 {
                return Err(failed());
            }
            let icons: IImageList = SHGetImageList(SHIL_LARGE as i32)?;
            let icon = icons.GetIcon(position, ILD_TRANSPARENT.0)?;
            let pixels = pixels_of(icon);
            let _ = DestroyIcon(icon);
            let (width, height, pixels) = pixels?;
            let picture = RgbaImage::from_raw(width, height, pixels).ok_or_else(failed)?;
            Ok(DynamicImage::ImageRgba8(picture))
        }
    }

    /// # Safety
    /// The icon must stay valid until the call returns.
    unsafe fn pixels_of(icon: HICON) -> Result<(u32, u32, Vec<u8>)> {
        let factory: IWICImagingFactory =
            CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)?;
        let bitmap = factory.CreateBitmapFromHICON(icon)?;
        let bitmap = WICConvertBitmapSource(&GUID_WICPixelFormat32bppRGBA, &bitmap)?;
        let (mut width, mut height) = (0, 0);
        bitmap.GetSize(&mut width, &mut height)?;
        let mut pixels = vec![0; (width * height * 4) as usize];
        bitmap.CopyPixels(std::ptr::null(), width * 4, &mut pixels)?;
        Ok((width, height, pixels))
    }

    /// The photos, in the form that programs receive them from Explorer.
    fn data_object(photos: &[PathBuf]) -> Result<IDataObject> {
        // SAFETY: each item is given back once, after the last use of the list.
        unsafe {
            let items: Vec<*mut ITEMIDLIST> =
                photos.iter().map(|photo| ILCreateFromPathW(&native(photo))).collect();
            let found: Vec<*const ITEMIDLIST> = items
                .iter()
                .filter(|item| !item.is_null())
                .map(|item| item.cast_const())
                .collect();
            let object = SHCreateShellItemArrayFromIDLists(&found)
                .and_then(|array| array.BindToHandler(None, &BHID_DataObject));
            found.into_iter().for_each(|item| ILFree(Some(item)));
            object
        }
    }

    pub fn open(photos: &[PathBuf], app: &str) -> std::result::Result<(), String> {
        let run = || {
            let handlers = handlers(&extension(&photos[0]))?;
            let handler = handlers.into_iter().find(|(id, ..)| id == app);
            let (_, _, handler) = handler.ok_or_else(|| Error::from_hresult(E_FAIL))?;
            // SAFETY: both objects belong to this thread.
            unsafe { handler.Invoke(&data_object(photos)?) }
        };
        in_shell_thread(run).map_err(|error| error.message())
    }

    pub fn choose(photo: &Path) -> std::result::Result<(), String> {
        let run = || {
            let path = native(photo);
            let question = OPENASINFO {
                pcszFile: PCWSTR(path.as_ptr()),
                oaifInFlags: OAIF_EXEC,
                ..Default::default()
            };
            // SAFETY: the path lives until the window closes.
            unsafe { SHOpenWithDialog(None, &question) }
        };
        match in_shell_thread(run) {
            Err(error) if error.code() != ERROR_CANCELLED.to_hresult() => Err(error.message()),
            _ => Ok(()),
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn windows_names_the_programs_that_open_photos() {
            let photo = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/camera.jpg");
            let apps = apps_for(&[photo.clone()]);
            assert!(apps.iter().all(|app| !app.id.is_empty() && !app.name.is_empty()), "{apps:?}");
            // At most one program is the default, and it comes first.
            assert!(apps.iter().all(|app| app.icon.is_some()), "{apps:?}");
            assert!(apps.iter().skip(1).all(|app| !app.is_default), "{apps:?}");
            assert_eq!(apps_for(&[photo.clone(), photo.clone()]), apps);
            assert!(open(&[photo.clone()], "absent.exe").is_err());
            in_shell_thread(|| data_object(&[photo.clone(), photo.clone()]).map(drop)).unwrap();

            let installed = crate::open_with::installed();
            assert!(apps.iter().all(|app| installed.iter().any(|other| other.id == app.id)));
            assert!(installed.iter().filter(|app| app.is_default).count() <= 1, "{installed:?}");
        }

        #[test]
        fn a_program_is_shown_with_its_icon() {
            let explorer = format!(r"{}\explorer.exe", std::env::var("windir").unwrap());
            let picture = in_shell_thread(|| shell_picture(&explorer, 0)).unwrap().to_rgba8();
            assert!(picture.width() >= 16 && picture.width() == picture.height());
            let has = |visible: bool| picture.pixels().any(|pixel| (pixel.0[3] > 0) == visible);
            assert!(has(true) && has(false), "a drawing on a transparent background");
        }
    }
}
