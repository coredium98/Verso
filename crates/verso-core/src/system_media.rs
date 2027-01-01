//! What the system can do with a photo and Rust cannot: open HEIC and camera RAW files, and read the
//! text that a photo shows. On macOS, Swift reads the text.

#[cfg(target_os = "macos")]
pub use mac_media::open_upright;
#[cfg(windows)]
pub use windows_media::{open_upright, text_lines};

#[cfg(not(any(windows, target_os = "macos")))]
pub fn open_upright(_path: &std::path::Path) -> Option<image::DynamicImage> {
    None
}

#[cfg(not(windows))]
pub fn text_lines(_path: &std::path::Path) -> Vec<String> {
    Vec::new()
}

#[cfg(target_os = "macos")]
mod mac_media {
    use image::{DynamicImage, RgbaImage};
    use objc2_core_foundation::{
        kCFBooleanTrue, CFBoolean, CFDictionary, CFNumber, CFRetained, CFString, CFType, CFURL,
        CGPoint, CGRect, CGSize,
    };
    use objc2_core_graphics::{
        kCGColorSpaceSRGB, CGBitmapContextCreate, CGColorSpace, CGContext, CGImage, CGImageAlphaInfo,
    };
    use objc2_image_io::{
        kCGImageSourceCreateThumbnailFromImageAlways, kCGImageSourceCreateThumbnailWithTransform,
        kCGImageSourceThumbnailMaxPixelSize, CGImageSource,
    };
    use std::path::Path;

    /// Larger than any photo: only this kind of picture comes with its orientation applied.
    const LARGEST_SIDE: i64 = 100_000;

    /// Opens a photo with the formats of macOS, with its orientation applied.
    pub fn open_upright(path: &Path) -> Option<DynamicImage> {
        let url = CFURL::from_file_path(path)?;
        let yes: &CFBoolean = unsafe { kCFBooleanTrue }?;
        let largest = CFNumber::new_i64(LARGEST_SIDE);
        let names: [&CFString; 3] = unsafe {
            [
                kCGImageSourceCreateThumbnailFromImageAlways,
                kCGImageSourceCreateThumbnailWithTransform,
                kCGImageSourceThumbnailMaxPixelSize,
            ]
        };
        let values: [&CFType; 3] = [yes, yes, &largest];
        let options: CFRetained<CFDictionary<CFString, CFType>> =
            CFDictionary::from_slices(&names, &values);
        // SAFETY: the options have the types that ImageIO documents.
        let picture = unsafe {
            let source = CGImageSource::with_url(&url, None)?;
            source.thumbnail_at_index(0, Some(options.as_opaque()))?
        };
        draw(&picture)
    }

    fn draw(picture: &CGImage) -> Option<DynamicImage> {
        let (width, height) = (CGImage::width(Some(picture)), CGImage::height(Some(picture)));
        let mut pixels = RgbaImage::new(width.try_into().ok()?, height.try_into().ok()?);
        let colors = CGColorSpace::with_name(Some(unsafe { kCGColorSpaceSRGB }))?;
        // SAFETY: `pixels` has four bytes for each point, and lives longer than the context.
        let context = unsafe {
            CGBitmapContextCreate(
                pixels.as_mut_ptr().cast(),
                width,
                height,
                8,
                width * 4,
                Some(&colors),
                CGImageAlphaInfo::PremultipliedLast.0,
            )?
        };
        let size = CGSize { width: width as f64, height: height as f64 };
        let area = CGRect { origin: CGPoint { x: 0.0, y: 0.0 }, size };
        CGContext::draw_image(Some(&context), area, Some(picture));
        drop(context);
        Some(DynamicImage::ImageRgba8(pixels))
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use crate::ai_engine::compute_dhash64_image;

        #[test]
        fn macos_opens_a_photo_like_the_shared_decoder() {
            let photo = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/camera.jpg");
            let expected = crate::thumbnails::open_upright(&photo).unwrap();
            let opened = open_upright(&photo).unwrap();
            assert_eq!((opened.width(), opened.height()), (expected.width(), expected.height()));
            let looks = [&opened, &expected].map(compute_dhash64_image);
            assert!((looks[0] ^ looks[1]).count_ones() <= 2);
            assert!(open_upright(Path::new("/absent.heic")).is_none());
        }
    }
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
            lines.into_iter().map(|line| Ok(line.Text()?.to_string_lossy().trim().to_string())).collect()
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
