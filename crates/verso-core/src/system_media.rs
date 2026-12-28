//! What Windows can do with a photo and Rust cannot: open HEIC and camera RAW files, and read the
//! text that a photo shows. The Mac app asks macOS from Swift instead.

#[cfg(windows)]
pub use windows_media::{open_upright, text_lines};

#[cfg(not(windows))]
pub fn open_upright(_path: &std::path::Path) -> Option<image::DynamicImage> {
    None
}

#[cfg(not(windows))]
pub fn text_lines(_path: &std::path::Path) -> Vec<String> {
    Vec::new()
}

#[cfg(windows)]
mod windows_media {
    use image::{DynamicImage, RgbaImage};
    use std::path::Path;
    use windows::core::{Result, HSTRING};
    use windows::Graphics::Imaging::{
        BitmapAlphaMode, BitmapDecoder, BitmapInterpolationMode, BitmapPixelFormat,
        BitmapTransform, ColorManagementMode, ExifOrientationMode,
    };
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::{FileAccessMode, StorageFile};

    fn decoder(path: &Path) -> Result<BitmapDecoder> {
        // Windows Runtime refuses paths written with slashes.
        let path = HSTRING::from(path.to_string_lossy().replace('/', "\\"));
        let file = StorageFile::GetFileFromPathAsync(&path)?.join()?;
        let stream = file.OpenAsync(FileAccessMode::Read)?.join()?;
        BitmapDecoder::CreateAsync(&stream)?.join()
    }

    /// Opens a photo with the formats installed in Windows, with its orientation applied.
    pub fn open_upright(path: &Path) -> Option<DynamicImage> {
        let read = || -> Result<(u32, u32, Vec<u8>)> {
            let decoder = decoder(path)?;
            let pixels = decoder.GetPixelDataTransformedAsync(
                BitmapPixelFormat::Rgba8,
                BitmapAlphaMode::Straight,
                &BitmapTransform::new()?,
                ExifOrientationMode::RespectExifOrientation,
                ColorManagementMode::ColorManageToSRgb,
            )?;
            let bytes = pixels.join()?.DetachPixelData()?.to_vec();
            Ok((decoder.OrientedPixelWidth()?, decoder.OrientedPixelHeight()?, bytes))
        };
        let (width, height, bytes) = read().ok()?;
        RgbaImage::from_raw(width, height, bytes).map(DynamicImage::ImageRgba8)
    }

    /// The lines of text of a photo, in the languages of the person. Empty when Windows has no
    /// text recognition for them.
    pub fn text_lines(path: &Path) -> Vec<String> {
        let read = || -> Result<Vec<String>> {
            let engine = OcrEngine::TryCreateFromUserProfileLanguages()?;
            let decoder = decoder(path)?;
            let transform = BitmapTransform::new()?;
            let (width, height) = (decoder.PixelWidth()?, decoder.PixelHeight()?);
            let (longest, limit) = (width.max(height), OcrEngine::MaxImageDimension()?);
            if longest > limit {
                let scaled = |side: u32| (u64::from(side) * u64::from(limit) / u64::from(longest)).max(1);
                transform.SetScaledWidth(scaled(width) as u32)?;
                transform.SetScaledHeight(scaled(height) as u32)?;
                transform.SetInterpolationMode(BitmapInterpolationMode::Fant)?;
            }
            let bitmap = decoder.GetSoftwareBitmapTransformedAsync(
                BitmapPixelFormat::Bgra8,
                BitmapAlphaMode::Premultiplied,
                &transform,
                ExifOrientationMode::RespectExifOrientation,
                ColorManagementMode::DoNotColorManage,
            )?;
            let lines = engine.RecognizeAsync(&bitmap.join()?)?.join()?.Lines()?;
            lines.into_iter().map(|line| Ok(line.Text()?.to_string().trim().to_string())).collect()
        };
        let mut lines = read().unwrap_or_default();
        lines.retain(|line| !line.is_empty());
        lines
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn windows_opens_a_photo_like_the_shared_decoder() {
            let photo = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/camera.jpg");
            let expected = crate::thumbnails::open_upright(&photo).unwrap();
            let opened = open_upright(&photo).unwrap();
            assert_eq!((opened.width(), opened.height()), (expected.width(), expected.height()));
            assert!(open_upright(Path::new("C:/absent.heic")).is_none());
            text_lines(&photo);
        }
    }
}
