import SwiftUI

/// Where the photos were taken, on a drawing of the world. Nothing leaves the Mac.
struct PlacesMap: View {
    let spots: [FolderSummary.Spot]
    let text: AppText
    let open: (FolderPart) -> Void
    @State private var showsWorld = false
    @State private var pointed: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            GeometryReader { geometry in
                let frame = showsWorld ? Self.world : Self.frame(around: spots)
                let scale = geometry.size.width / frame.width
                ZStack(alignment: .topLeading) {
                    Canvas { context, _ in
                        context.scaleBy(x: scale, y: scale)
                        context.translateBy(x: -frame.minX, y: -frame.minY)
                        for land in Self.lands {
                            var outline = Path()
                            outline.addLines(land)
                            outline.closeSubpath()
                            context.fill(outline, with: .style(.quaternary))
                        }
                    }
                    .accessibilityHidden(true)
                    let places = spots.map { spot in
                        let point = Self.point(spot)
                        return (spot, CGPoint(x: (point.x - frame.minX) * scale, y: (point.y - frame.minY) * scale))
                    }
                    ForEach(Self.names(of: places, width: geometry.size.width), id: \.id) { name in
                        Text(name.id).font(.callout).fixedSize().position(name.center).accessibilityHidden(true)
                    }
                    ForEach(places, id: \.0.id) { spot, point in pin(spot).position(point) }
                }
            }
            .aspectRatio(2, contentMode: .fit)
            .background(.quinary)
            .clipShape(.rect(cornerRadius: 6))
            .overlay(alignment: .bottomLeading) {
                if let spot = spots.first(where: { $0.id == pointed }) {
                    Text("\(spot.name) · \(text.photoCount(spot.filePaths.count))")
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(.regularMaterial, in: .capsule)
                        .padding(8)
                }
            }
            Picker(text.map, selection: $showsWorld) {
                Text(text.myPlaces).tag(false)
                Text(text.wholeWorld).tag(true)
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .fixedSize()
        }
        .padding(.vertical, 4)
    }

    /// The names with the most photos, beside their pins, where there is room for them.
    private static func names(
        of places: [(FolderSummary.Spot, CGPoint)], width: Double
    ) -> [(id: String, center: CGPoint)] {
        var taken = places.map { spot, point in
            CGRect(origin: point, size: .zero).insetBy(dx: -side(of: spot) / 2, dy: -side(of: spot) / 2)
        }
        let font = NSFont.preferredFont(forTextStyle: .callout)
        var names: [(id: String, center: CGPoint)] = []
        for (spot, point) in places.sorted(by: { $0.0.filePaths.count > $1.0.filePaths.count }) {
            let size = (spot.name as NSString).size(withAttributes: [.font: font])
            let distance = side(of: spot) / 2 + 4
            let sides = [point.x + distance, point.x - distance - size.width]
            let boxes = sides.map { CGRect(x: $0, y: point.y - size.height / 2, width: size.width, height: size.height) }
            let free = boxes.first { box in
                box.minX >= 0 && box.maxX <= width && !taken.contains { $0.intersects(box) }
            }
            guard let free, !names.contains(where: { $0.id == spot.name }) else { continue }
            taken.append(free)
            names.append((spot.name, CGPoint(x: free.midX, y: free.midY)))
            if names.count == mostNames { break }
        }
        return names
    }

    private static let mostNames = 8

    private static func side(of spot: FolderSummary.Spot) -> Double {
        min(26, 12 + log2(Double(spot.filePaths.count) + 1) * 3)
    }

    private func pin(_ spot: FolderSummary.Spot) -> some View {
        let side = Self.side(of: spot)
        return Button { open(.spot(name: spot.name, paths: spot.filePaths)) } label: {
            Circle().fill(.tint)
                .overlay { Circle().strokeBorder(.background, lineWidth: 2) }
                .frame(width: side, height: side)
                .contentShape(.circle.inset(by: -6))
        }
        .buttonStyle(.plain)
        .onHover { pointed = $0 ? spot.id : pointed == spot.id ? nil : pointed }
        .help(spot.name)
        .accessibilityLabel("\(spot.name), \(text.photoCount(spot.filePaths.count))")
    }

    // MARK: - Drawing: one unit is one degree, from the north-west corner

    private static let world = CGRect(x: 0, y: 0, width: 360, height: 180)

    private static func point(_ spot: FolderSummary.Spot) -> CGPoint {
        CGPoint(x: spot.longitude + 180, y: 90 - spot.latitude)
    }

    /// The part of the world that holds all the places, twice as wide as it is high.
    private static func frame(around spots: [FolderSummary.Spot]) -> CGRect {
        let points = spots.map(point)
        guard let first = points.first else { return world }
        let box = points.reduce(CGRect(origin: first, size: .zero)) { $0.union(CGRect(origin: $1, size: .zero)) }
        let wide = box.insetBy(dx: -max(18, box.width / 4), dy: -max(10, box.height * 0.35))
        let width = min(world.width, max(60, wide.width, wide.height * 2))
        let size = CGSize(width: width, height: width / 2)
        return CGRect(
            x: min(max(0, wide.midX - size.width / 2), world.width - size.width),
            y: min(max(0, wide.midY - size.height / 2), world.height - size.height),
            width: size.width, height: size.height
        )
    }

    private static let lands: [[CGPoint]] = [
        "18 22,55 18,118 20,128 36,112 46,104 58,92 64,84 74,74 74,68 62,56 54,46 42,24 34",
        "130 10,160 8,165 24,142 30,128 22",
        "98 80,124 84,146 98,138 128,116 146,106 144,104 114,94 94",
        "170 24,214 20,222 36,206 48,194 48,182 46,172 44,168 34",
        "164 52,206 54,226 76,218 112,202 126,188 124,182 96,162 78",
        "214 20,298 18,328 32,320 56,296 74,278 86,260 76,246 82,228 66,210 50",
        "294 108,332 108,336 132,316 136,294 126",
    ].map { outline in
        outline.split(separator: ",").map { corner in
            let values = corner.split(separator: " ").compactMap { Double($0) }
            return CGPoint(x: values[0], y: values[1])
        }
    }
}
