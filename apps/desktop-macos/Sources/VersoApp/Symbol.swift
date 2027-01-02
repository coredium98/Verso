import AppKit
import SwiftUI

/// Every icon of the app: a symbol of Apple, by its name in SF Symbols.
///
/// This is the only file that gives the name of a symbol to macOS. A test compares the list with
/// the one of macOS, and `npm run hygiene` refuses an icon that comes from anywhere else.
enum Symbol: String, CaseIterable {
    case appBadgeCheckmark = "app.badge.checkmark"
    case arrowRight = "arrow.right"
    case arrowClockwise = "arrow.clockwise"
    case arrowDownCircle = "arrow.down.circle"
    case arrowUturnBackward = "arrow.uturn.backward"
    case calendar
    case checkmarkCircleFill = "checkmark.circle.fill"
    case chevronDown = "chevron.down"
    case chevronLeft = "chevron.left"
    case chevronRight = "chevron.right"
    case cropRotate = "crop.rotate"
    case ellipsis
    case exclamationmarkTriangleFill = "exclamationmark.triangle.fill"
    case externaldriveBadgeXmark = "externaldrive.badge.xmark"
    case externaldrive
    case folder
    case gearshape
    case heart
    case heartFill = "heart.fill"
    case icloudAndArrowDown = "icloud.and.arrow.down"
    case lineHorizontalDecrease = "line.3.horizontal.decrease"
    case listBullet = "list.bullet"
    case lock
    case lockShield = "lock.shield"
    case magnifyingglass
    case mappinAndEllipse = "mappin.and.ellipse"
    case mic
    case pauseFill = "pause.fill"
    case pencil
    case person
    case personCropSquare = "person.crop.square"
    case personCropCircle = "person.crop.circle"
    case personCropCircleBadgePlus = "person.crop.circle.badge.plus"
    case photo
    case photoOnRectangle = "photo.on.rectangle"
    case photoStack = "photo.stack"
    case playFill = "play.fill"
    case plus
    case rectangleStack = "rectangle.stack"
    case rotateLeft = "rotate.left"
    case rotateRight = "rotate.right"
    case sidebarTrailing = "sidebar.trailing"
    case sliderHorizontal = "slider.horizontal.3"
    case sparkles
    case squareAndArrowUpOnSquare = "square.and.arrow.up.on.square"
    case squareSplit = "square.split.2x1"
    case squareGrid = "square.grid.2x2"
    case star
    case starFill = "star.fill"
    case stopFill = "stop.fill"
    case trash
    case wandAndStars = "wand.and.stars"
    case xmark
    case xmarkCircleFill = "xmark.circle.fill"

    /// `label` is what VoiceOver says, when no text next to the icon says it.
    func image(_ label: String? = nil) -> NSImage? {
        NSImage(systemSymbolName: rawValue, accessibilityDescription: label)
    }
}

extension Image {
    init(symbol: Symbol) { self.init(systemName: symbol.rawValue) }
}

extension Button where Label == SwiftUI.Label<Text, Image> {
    init(_ title: String, symbol: Symbol, action: @escaping @MainActor () -> Void) {
        self.init(title, systemImage: symbol.rawValue, action: action)
    }
}

extension Label where Title == Text, Icon == Image {
    init(_ title: String, symbol: Symbol) { self.init(title, systemImage: symbol.rawValue) }
}
