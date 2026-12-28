import CoreGraphics

/// The colors and the frames of a book.
struct BookTheme {
    let background: CGColor
    let matFill: CGColor
    let matStroke: CGColor
    let matPadding: CGFloat
    let shadowAlpha: CGFloat
    let shadowBlur: CGFloat
    let inkPrimary: CGColor
    let inkSecondary: CGColor
    let inkTertiary: CGColor
    let hairline: CGColor
    let accent: CGColor

    static func named(_ id: String?) -> BookTheme {
        switch id {
        case "warmLinen": warmLinen
        case "museumDark": museumDark
        default: appleWhite
        }
    }

    private static let appleWhite = BookTheme(
        background: rgb(1.0, 1.0, 1.0),
        matFill: rgb(1.0, 1.0, 1.0),
        matStroke: rgb(0.90, 0.90, 0.92),
        matPadding: 5,
        shadowAlpha: 0.11,
        shadowBlur: 14,
        inkPrimary: rgb(0.114, 0.114, 0.122),
        inkSecondary: rgb(0.431, 0.431, 0.451),
        inkTertiary: rgb(0.525, 0.525, 0.545),
        hairline: rgb(0.898, 0.898, 0.918),
        accent: rgb(0.784, 0.114, 0.380)
    )

    private static let warmLinen = BookTheme(
        background: rgb(0.976, 0.965, 0.945),
        matFill: rgb(1.0, 1.0, 1.0),
        matStroke: rgb(0.875, 0.847, 0.808),
        matPadding: 6,
        shadowAlpha: 0.13,
        shadowBlur: 12,
        inkPrimary: rgb(0.145, 0.125, 0.106),
        inkSecondary: rgb(0.420, 0.388, 0.353),
        inkTertiary: rgb(0.545, 0.514, 0.478),
        hairline: rgb(0.875, 0.847, 0.808),
        accent: rgb(0.722, 0.243, 0.298)
    )

    private static let museumDark = BookTheme(
        background: rgb(0.071, 0.071, 0.078),
        matFill: rgb(0.985, 0.985, 0.988),
        matStroke: rgb(0.28, 0.28, 0.31),
        matPadding: 5,
        shadowAlpha: 0.45,
        shadowBlur: 18,
        inkPrimary: rgb(0.961, 0.961, 0.969),
        inkSecondary: rgb(0.631, 0.631, 0.651),
        inkTertiary: rgb(0.450, 0.450, 0.480),
        hairline: rgb(0.21, 0.21, 0.24),
        accent: rgb(0.910, 0.320, 0.520)
    )

    private static func rgb(_ red: CGFloat, _ green: CGFloat, _ blue: CGFloat) -> CGColor {
        CGColor(red: red, green: green, blue: blue, alpha: 1)
    }
}
