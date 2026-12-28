//! The other programs of Windows that open photos. The Mac app asks macOS from Swift instead.

use serde::Serialize;
use std::path::PathBuf;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoApp {
    /// How the system names the program.
    pub id: String,
    /// The name that a person knows.
    pub name: String,
}

/// The programs that open all of these photos.
pub fn apps_for(photos: &[PathBuf]) -> Vec<PhotoApp> {
    system::apps_for(photos)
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
    use std::collections::BTreeSet;
    use std::path::{Path, PathBuf};
    use std::thread;
    use windows::core::{Error, Result, HSTRING, PWSTR};
    use windows::Win32::Foundation::{E_FAIL, ERROR_CANCELLED};
    use windows::Win32::System::Com::{
        CoInitializeEx, CoTaskMemFree, CoUninitialize, IDataObject, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::Common::ITEMIDLIST;
    use windows::Win32::UI::Shell::{
        BHID_DataObject, IAssocHandler, ILCreateFromPathW, ILFree, SHAssocEnumHandlers,
        SHCreateShellItemArrayFromIDLists, SHOpenWithDialog, ASSOC_FILTER_RECOMMENDED, OAIF_EXEC,
        OPENASINFO,
    };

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

    fn handlers(extension: &str) -> Result<Vec<(PhotoApp, IAssocHandler)>> {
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
                    handlers.push((PhotoApp { id, name }, handler));
                }
            }
        }
    }

    pub fn apps_for(photos: &[PathBuf]) -> Vec<PhotoApp> {
        let extensions: BTreeSet<String> = photos.iter().map(|photo| extension(photo)).collect();
        let find = || {
            let mut common: Option<Vec<PhotoApp>> = None;
            for extension in &extensions {
                let apps: Vec<PhotoApp> =
                    handlers(extension)?.into_iter().map(|(app, _)| app).collect();
                common = Some(match common {
                    None => apps,
                    Some(known) => known.into_iter().filter(|app| apps.contains(app)).collect(),
                });
            }
            Ok(common.unwrap_or_default())
        };
        in_shell_thread(find).unwrap_or_default()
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
            let handler = handlers.into_iter().find(|(found, _)| found.id == app);
            let (_, handler) = handler.ok_or_else(|| Error::from_hresult(E_FAIL))?;
            // SAFETY: both objects belong to this thread.
            unsafe { handler.Invoke(&data_object(photos)?) }
        };
        in_shell_thread(run).map_err(|error| error.message())
    }

    pub fn choose(photo: &Path) -> std::result::Result<(), String> {
        let run = || {
            let path = native(photo);
            let question = OPENASINFO {
                pcszFile: windows::core::PCWSTR(path.as_ptr()),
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
            assert_eq!(apps_for(&[photo.clone(), photo.clone()]), apps);
            assert!(open(&[photo.clone()], "absent.exe").is_err());
            in_shell_thread(|| data_object(&[photo.clone(), photo.clone()]).map(drop)).unwrap();
        }
    }
}
