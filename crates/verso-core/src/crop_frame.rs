//! The frame that a person moves over a photo to choose what to keep of it.
//!
//! Everything goes from 0 to 1, in the rectangle that the photo fills before it turns.

use crate::crop::{Area, LARGEST_ANGLE};
use serde::{Deserialize, Serialize};

const WHOLE: Area = Area { x: 0.0, y: 0.0, width: 1.0, height: 1.0 };
const SMALLEST_SIDE: f64 = 0.05;
const ROUNDING: f64 = 1e-9;
const NARROWING_STEPS: usize = 24;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FrameRequest {
    /// Width divided by height, of the whole photo.
    pub photo_ratio: f64,
    #[serde(default)]
    pub degrees: f64,
    /// The proportions to keep. Any without them.
    pub ratio: Option<f64>,
    /// What the person wants to keep. The largest frame without it.
    pub chosen: Option<Area>,
    pub drag: Option<Drag>,
}

/// How a person moved a side, a corner or the middle of the frame.
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Drag {
    /// -1 for the left side, 1 for the right one, 0 for neither.
    pub across: i8,
    /// -1 for the top, 1 for the bottom, 0 for neither. Without any side, the whole frame moves.
    pub down: i8,
    /// A share of the photo.
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct CropFrame {
    /// What to send again when the photo turns: the frame then grows back.
    pub chosen: Area,
    /// What the photo allows now.
    pub frame: Area,
}

impl CropFrame {
    pub fn new(request: &FrameRequest) -> Result<Self, String> {
        let FrameRequest { photo_ratio, degrees, ratio, chosen, drag } = request.clone();
        let is_size = |ratio: f64| ratio.is_finite() && ratio > 0.0;
        if !is_size(photo_ratio) || !ratio.is_none_or(is_size) || !degrees.is_finite() {
            return Err("This frame has no size".into());
        }
        let degrees = degrees.clamp(-LARGEST_ANGLE, LARGEST_ANGLE);
        let view = View { ratio: photo_ratio, turn: degrees.to_radians().sin_cos() };
        let chosen = chosen.unwrap_or_else(|| largest(ratio, photo_ratio));
        let frame = view.fit(chosen);
        let Some(drag) = drag else { return Ok(Self { chosen, frame }) };
        let frame = view.drag(frame, drag, ratio);
        Ok(Self { chosen: frame, frame })
    }
}

/// The largest frame with these proportions, in the middle of the photo before it turns.
fn largest(ratio: Option<f64>, photo_ratio: f64) -> Area {
    let Some(ratio) = ratio else { return WHOLE };
    let (width, height) = ((ratio / photo_ratio).min(1.0), (photo_ratio / ratio).min(1.0));
    Area { x: (1.0 - width) / 2.0, y: (1.0 - height) / 2.0, width, height }
}

struct View {
    ratio: f64,
    /// Sine and cosine of the angle.
    turn: (f64, f64),
}

impl View {
    /// Whether the frame only shows the photo, without the empty corners left by turning it.
    fn contains(&self, Area { x, y, width, height }: Area) -> bool {
        let (sine, cosine) = self.turn;
        let is_in_photo = |corner_x: f64, corner_y: f64| {
            let (across, down) = ((corner_x - 0.5) * self.ratio, corner_y - 0.5);
            (across * cosine + down * sine).abs() <= self.ratio / 2.0 + ROUNDING
                && (down * cosine - across * sine).abs() <= 0.5 + ROUNDING
        };
        let is_in_rectangle = |start: f64, length: f64| {
            start >= -ROUNDING && start + length <= 1.0 + ROUNDING
        };
        is_in_rectangle(x, width)
            && is_in_rectangle(y, height)
            && [x, x + width].iter().all(|&x| [y, y + height].iter().all(|&y| is_in_photo(x, y)))
    }

    /// Goes from a frame inside the photo towards another one, as far as the photo allows.
    fn towards(&self, from: Area, to: Area) -> Area {
        if self.contains(to) {
            return to;
        }
        let at = |share: f64| {
            let between = |from: f64, to: f64| from + (to - from) * share;
            Area {
                x: between(from.x, to.x),
                y: between(from.y, to.y),
                width: between(from.width, to.width),
                height: between(from.height, to.height),
            }
        };
        let (mut inside, mut outside) = (0.0, 1.0);
        for _ in 0..NARROWING_STEPS {
            let middle = (inside + outside) / 2.0;
            if self.contains(at(middle)) {
                inside = middle;
            } else {
                outside = middle;
            }
        }
        at(inside)
    }

    /// The chosen frame, smaller only when the photo turned under it.
    fn fit(&self, chosen: Area) -> Area {
        self.towards(Area { x: 0.5, y: 0.5, width: 0.0, height: 0.0 }, chosen)
    }

    fn drag(&self, start: Area, drag: Drag, ratio: Option<f64>) -> Area {
        if (drag.across, drag.down) == (0, 0) {
            // One direction after the other, so that the frame slides along the edge that stops it.
            let across = self.towards(start, Area { x: start.x + drag.x, ..start });
            return self.towards(across, Area { y: start.y + drag.y, ..across });
        }
        let sides = (f64::from(drag.across.signum()), f64::from(drag.down.signum()));
        let width = (start.width + sides.0 * drag.x).max(SMALLEST_SIDE);
        let height = (start.height + sides.1 * drag.y).max(SMALLEST_SIDE);
        let Some(ratio) = ratio else {
            let x = if sides.0 < 0.0 { start.x + start.width - width } else { start.x };
            let y = if sides.1 < 0.0 { start.y + start.height - height } else { start.y };
            let across = self.towards(start, Area { x, width, ..start });
            return self.towards(across, Area { y, height, ..across });
        };
        let shape = ratio / self.ratio;
        let wanted = match (drag.across, drag.down) {
            (_, 0) => width,
            (0, _) => height * shape,
            _ => width.max(height * shape),
        };
        let width = wanted.max(SMALLEST_SIDE).max(SMALLEST_SIDE * shape);
        let height = width / shape;
        // The opposite side or corner stays in place.
        let x = start.x - (width - start.width) * (1.0 - sides.0) / 2.0;
        let y = start.y - (height - start.height) * (1.0 - sides.1) / 2.0;
        self.towards(start, Area { x, y, width, height })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(photo_ratio: f64, degrees: f64) -> FrameRequest {
        FrameRequest { photo_ratio, degrees, ratio: None, chosen: None, drag: None }
    }

    fn framed(request: FrameRequest) -> Area {
        CropFrame::new(&request).unwrap().frame
    }

    fn is_near(a: f64, b: f64) -> bool {
        (a - b).abs() < 1e-5
    }

    fn proportions(frame: Area, photo_ratio: f64) -> f64 {
        frame.width * photo_ratio / frame.height
    }

    #[test]
    fn a_turned_photo_never_shows_its_empty_corners() {
        for degrees in [-45.0, -12.5, -0.1, 0.1, 3.0, 45.0_f64] {
            for ratio in [0.6, 1.0, 1.5, 3.0] {
                let view = View { ratio, turn: degrees.to_radians().sin_cos() };
                assert!(!view.contains(WHOLE));
                let CropFrame { chosen, frame } = CropFrame::new(&request(ratio, degrees)).unwrap();
                assert!(view.contains(frame) && frame.width > 0.2);
                // Only the size changes: the frame keeps its shape and stays in the middle.
                assert!(is_near(proportions(frame, ratio), ratio));
                assert!(is_near(frame.x + frame.width / 2.0, 0.5));
                // Level again, the photo is whole again.
                let level = FrameRequest { chosen: Some(chosen), ..request(ratio, 0.0) };
                assert_eq!(framed(level), WHOLE);
            }
        }
    }

    #[test]
    fn the_opposite_corner_stays_in_place_with_the_chosen_proportions() {
        let square = FrameRequest { ratio: Some(1.0), ..request(1.5, 0.0) };
        let start = framed(square.clone());
        assert!(is_near(proportions(start, 1.5), 1.0));
        let corner = Drag { across: 1, down: 1, x: -0.2, y: -0.4 };
        let smaller = framed(FrameRequest { chosen: Some(start), drag: Some(corner), ..square });
        assert!(is_near(proportions(smaller, 1.5), 1.0) && smaller.width < start.width);
        assert_eq!((smaller.x, smaller.y), (start.x, start.y));

        let left = Drag { across: -1, down: 0, x: 0.3, y: 0.3 };
        let free = framed(FrameRequest { drag: Some(left), ..request(1.5, 0.0) });
        assert!(is_near(free.x, 0.3) && is_near(free.width, 0.7));
        assert_eq!((free.y, free.height), (0.0, 1.0));
        // A handle dragged past the other side stops before.
        let past = Drag { across: 1, down: 1, x: -2.0, y: -2.0 };
        let tiny = framed(FrameRequest { drag: Some(past), ..request(1.5, 0.0) });
        assert_eq!(tiny, Area { x: 0.0, y: 0.0, width: SMALLEST_SIDE, height: SMALLEST_SIDE });
    }

    #[test]
    fn a_frame_slides_along_the_edge_that_stops_it() {
        let chosen = Some(Area { x: 0.4, y: 0.4, width: 0.2, height: 0.2 });
        let drag = Some(Drag { across: 0, down: 0, x: 3.0, y: 0.1 });
        let moved = framed(FrameRequest { chosen, drag, ..request(1.5, 0.0) });
        assert!(is_near(moved.x, 0.8) && is_near(moved.y, 0.5));
        assert!(is_near(moved.width, 0.2) && is_near(moved.height, 0.2));
    }

    #[test]
    fn what_has_no_size_is_refused() {
        assert!(CropFrame::new(&request(0.0, 0.0)).is_err());
        assert!(CropFrame::new(&request(f64::NAN, 0.0)).is_err());
        assert!(CropFrame::new(&request(1.0, f64::NAN)).is_err());
        assert!(CropFrame::new(&FrameRequest { ratio: Some(0.0), ..request(1.0, 0.0) }).is_err());
    }
}
