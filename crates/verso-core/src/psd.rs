//! Opens Photoshop files. Photoshop keeps the finished picture after the layers, so the layers
//! themselves are not needed. macOS does it for the Mac app.

use image::{DynamicImage, GrayImage, RgbImage};
use std::fs;
use std::path::Path;

/// The resource that holds the EXIF block.
const EXIF_RESOURCE: u16 = 1058;
const LARGEST_SIDE: u32 = 30_000;

#[derive(Clone, Copy, PartialEq)]
enum Colors {
    Gray,
    Rgb,
    Cmyk,
}

impl Colors {
    fn channels(self) -> usize {
        match self {
            Self::Gray => 1,
            Self::Rgb => 3,
            Self::Cmyk => 4,
        }
    }
}

struct Header {
    channels: usize,
    width: u32,
    height: u32,
    bytes_per_value: usize,
    colors: Colors,
}

/// Reads numbers and blocks one after the other. Every answer is `None` past the end of the file.
struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    fn take(&mut self, length: usize) -> Option<&'a [u8]> {
        let (taken, rest) = self.0.split_at_checked(length)?;
        self.0 = rest;
        Some(taken)
    }

    fn u16(&mut self) -> Option<u16> {
        self.take(2).map(|bytes| u16::from_be_bytes([bytes[0], bytes[1]]))
    }

    fn u32(&mut self) -> Option<u32> {
        self.take(4).map(|bytes| u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
    }

    /// A block that starts with its length.
    fn block(&mut self) -> Option<&'a [u8]> {
        let length = self.u32()?;
        self.take(length as usize)
    }
}

fn header(file: &mut Reader) -> Option<Header> {
    if file.take(4)? != b"8BPS" || file.u16()? != 1 {
        return None;
    }
    file.take(6)?;
    let channels = file.u16()? as usize;
    let (height, width) = (file.u32()?, file.u32()?);
    let bytes_per_value = match file.u16()? {
        8 => 1,
        16 => 2,
        _ => return None,
    };
    let colors = match file.u16()? {
        1 => Colors::Gray,
        3 => Colors::Rgb,
        4 => Colors::Cmyk,
        _ => return None,
    };
    let is_valid = channels >= colors.channels()
        && (1..=LARGEST_SIDE).contains(&width)
        && (1..=LARGEST_SIDE).contains(&height);
    is_valid.then_some(Header { channels, width, height, bytes_per_value, colors })
}

/// Undoes the PackBits compression of one row.
fn unpack(mut packed: &[u8], row: &mut Vec<u8>, length: usize) -> Option<()> {
    let end = row.len() + length;
    while row.len() < end {
        let (&count, rest) = packed.split_first()?;
        match count as i8 {
            -128 => packed = rest,
            count @ 0.. => {
                let (copied, rest) = rest.split_at_checked(count as usize + 1)?;
                row.extend_from_slice(copied);
                packed = rest;
            }
            count => {
                let (&value, rest) = rest.split_first()?;
                row.resize(row.len() + 1 + usize::from(count.unsigned_abs()), value);
                packed = rest;
            }
        }
    }
    row.truncate(end);
    Some(())
}

/// The values of each channel, one channel after the other, in 8 bits.
fn planes(file: &mut Reader, header: &Header) -> Option<Vec<u8>> {
    let row_length = header.width as usize * header.bytes_per_value;
    let rows = header.height as usize * header.colors.channels();
    let bytes = match file.u16()? {
        0 => file.take(rows * row_length)?.to_vec(),
        1 => {
            // The rows of the extra channels, such as transparency, are listed too.
            let all_rows = header.height as usize * header.channels;
            let mut lengths = Reader(file.take(all_rows * 2)?);
            let mut bytes = Vec::new();
            for _ in 0..rows {
                let packed = file.take(lengths.u16()? as usize)?;
                unpack(packed, &mut bytes, row_length)?;
            }
            bytes
        }
        _ => return None,
    };
    // The first byte of a 16-bit value is the one that counts.
    Some(match header.bytes_per_value {
        1 => bytes,
        size => bytes.into_iter().step_by(size).collect(),
    })
}

fn picture(header: &Header, planes: Vec<u8>) -> Option<DynamicImage> {
    let (width, height) = (header.width, header.height);
    let size = width as usize * height as usize;
    let value = |channel: usize, pixel: usize| planes[channel * size + pixel];
    let pixels = 0..size;
    let rgb: Vec<u8> = match header.colors {
        Colors::Gray => return GrayImage::from_raw(width, height, planes).map(DynamicImage::from),
        Colors::Rgb => {
            pixels.flat_map(|pixel| [0, 1, 2].map(|channel| value(channel, pixel))).collect()
        }
        // Photoshop stores inks upside down: 255 is no ink.
        Colors::Cmyk => pixels
            .flat_map(|pixel| {
                let black = u16::from(value(3, pixel));
                [0, 1, 2].map(|channel| (u16::from(value(channel, pixel)) * black / 255) as u8)
            })
            .collect(),
    };
    RgbImage::from_raw(width, height, rgb).map(DynamicImage::from)
}

/// The EXIF block among the resources of the file.
fn exif_block(resources: &[u8]) -> Option<&[u8]> {
    let mut resources = Reader(resources);
    loop {
        resources.take(4)?;
        let id = resources.u16()?;
        // A name and a block both have an even length.
        let name_length = usize::from(resources.0.first().copied()?);
        resources.take((name_length + 2) & !1)?;
        let block = resources.block()?;
        if id == EXIF_RESOURCE {
            return Some(block);
        }
        if block.len() % 2 == 1 {
            resources.take(1)?;
        }
    }
}

fn orientation(resources: &[u8]) -> Option<u32> {
    let block = exif_block(resources)?.to_vec();
    let found = exif::Reader::new().read_raw(block).ok()?;
    found.get_field(exif::Tag::Orientation, exif::In::PRIMARY)?.value.get_uint(0)
}

/// The finished picture and its orientation. `None` for other files, and for Photoshop files
/// that were saved without it.
pub fn open(path: &Path) -> Option<(DynamicImage, u32)> {
    let is_psd = path.extension().is_some_and(|extension| extension.eq_ignore_ascii_case("psd"));
    let bytes = if is_psd { fs::read(path).ok()? } else { return None };
    let mut file = Reader(&bytes);
    let header = header(&mut file)?;
    let _palette = file.block()?;
    let resources = file.block()?;
    let _layers = file.block()?;
    let planes = planes(&mut file, &header)?;
    Some((picture(&header, planes)?, orientation(resources).unwrap_or(1)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::safe_file::temporary_sibling;

    fn saved(bytes: &[u8]) -> Option<(DynamicImage, u32)> {
        let path = temporary_sibling(&std::env::temp_dir().join("a.psd"));
        fs::write(&path, bytes).unwrap();
        let opened = open(&path);
        fs::remove_file(path).unwrap();
        opened
    }

    fn file(channels: u16, depth: u16, colors: u16, picture: &[u8]) -> Vec<u8> {
        let mut bytes = b"8BPS\0\x01\0\0\0\0\0\0".to_vec();
        bytes.extend(channels.to_be_bytes());
        bytes.extend(1u32.to_be_bytes());
        bytes.extend(2u32.to_be_bytes());
        bytes.extend(depth.to_be_bytes());
        bytes.extend(colors.to_be_bytes());
        bytes.extend([0; 12]);
        bytes.extend(picture);
        bytes
    }

    #[test]
    fn a_file_saved_by_macos_shows_its_colors() {
        let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/layers.psd");
        let (picture, orientation) = open(&fixture).unwrap();
        let picture = picture.to_rgb8();
        assert_eq!((picture.dimensions(), orientation), ((12, 8), 1));
        assert_eq!(picture.get_pixel(0, 0).0, [200, 40, 90]);
        assert_eq!(picture.get_pixel(11, 7).0, [20, 180, 90]);
    }

    #[test]
    fn every_kind_of_file_is_opened_and_a_damaged_one_is_refused() {
        let color = |bytes: &[u8], x| saved(bytes).unwrap().0.to_rgb8().get_pixel(x, 0).0;
        assert_eq!(color(&file(1, 8, 1, &[0, 0, 10, 20]), 1), [20, 20, 20]);
        let deep = [0, 0, 10, 99, 20, 99, 30, 99, 40, 99, 50, 99, 60, 99];
        assert_eq!(color(&file(3, 16, 3, &deep), 1), [20, 40, 60]);
        assert_eq!(color(&file(4, 8, 4, &[0, 0, 255, 0, 255, 255, 255, 0, 255, 255]), 0), [255; 3]);

        // Compressed, with a transparency that is ignored.
        let lengths = [0, 1, 0, 2, 0, 3, 0, 2, 0, 2];
        let rows = [255, 7, 1, 8, 9, 255, 10, 255, 0];
        let packed = file(4, 8, 3, &[&lengths[..], &rows].concat());
        assert_eq!(color(&packed, 1), [7, 9, 10]);
        for length in 0..packed.len() - 2 {
            assert!(saved(&packed[..length]).is_none(), "{length}");
        }
    }
}
