import MapKit
import SwiftUI

/// Where the photos were taken, on a picture of the map of Apple. Apple receives the region, never a
/// photo. A map that moves would take the scrolling of the page away: that one is in `MapSheet`.
struct PlacesMap: View {
    private struct Request: Equatable {
        let spots: [String]
        let size: CGSize
        let isDark: Bool
        let attempt: Int
    }

    private enum Drawing {
        case waiting
        case ready(MKMapSnapshotter.Snapshot)
        /// Most of the time, there is no connection.
        case failed
    }

    private static let mostNames = 8
    private static let pauseWhileResizing = Duration.milliseconds(200)

    let spots: [FolderSummary.Spot]
    let text: AppText
    let open: (FolderPart) -> Void
    @Environment(\.colorScheme) private var colorScheme
    @State private var drawing = Drawing.waiting
    @State private var attempt = 0

    var body: some View {
        GeometryReader { geometry in
            ZStack(alignment: .topLeading) {
                switch drawing {
                case .waiting: ProgressView().controlSize(.small).frame(maxWidth: .infinity, maxHeight: .infinity)
                case .failed:
                    VStack {
                        Text(text.noMap).foregroundStyle(.secondary)
                        Button(text.tryAgain) {
                            drawing = .waiting
                            attempt += 1
                        }
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                case let .ready(snapshot): page(snapshot, width: geometry.size.width)
                }
            }
            .task(
                id: Request(
                    spots: spots.map(\.id), size: geometry.size, isDark: colorScheme == .dark, attempt: attempt
                )
            ) {
                await draw(geometry.size)
            }
        }
        .aspectRatio(2, contentMode: .fit)
        .background(.quinary)
        .clipShape(.rect(cornerRadius: 6))
    }

    @ViewBuilder
    private func page(_ snapshot: MKMapSnapshotter.Snapshot, width: Double) -> some View {
        Image(nsImage: snapshot.image).accessibilityHidden(true)
        let places = spots.map { spot in
            // On the Mac, the picture counts its height from the bottom.
            let point = snapshot.point(for: spot.coordinate)
            return (spot, CGPoint(x: point.x, y: snapshot.image.size.height - point.y))
        }
        ForEach(Self.names(of: places, width: width), id: \.id) { name in
            Text(name.id)
                .font(.callout)
                .fixedSize()
                .padding(.horizontal, 3)
                .background(.background.opacity(0.75), in: .rect(cornerRadius: 4))
                .position(name.center)
                .accessibilityHidden(true)
        }
        ForEach(places, id: \.0.id) { spot, point in
            MapPin(spot: spot, text: text, open: open).position(point)
        }
    }

    private func draw(_ size: CGSize) async {
        guard size.width > 0, size.height > 0 else { return }
        try? await Task.sleep(for: Self.pauseWhileResizing)
        guard !Task.isCancelled else { return }
        let options = MKMapSnapshotter.Options()
        options.mapRect = .around(spots)
        options.size = size
        options.appearance = NSAppearance(named: colorScheme == .dark ? .darkAqua : .aqua)
        let configuration = MKStandardMapConfiguration()
        // The shops and the restaurants of today say nothing about old photos.
        configuration.pointOfInterestFilter = .excludingAll
        options.preferredConfiguration = configuration
        let snapshot = try? await MKMapSnapshotter(options: options).start()
        guard !Task.isCancelled else { return }
        if let snapshot {
            drawing = .ready(snapshot)
        } else if case .ready = drawing {
            // The connection was lost: the picture that is there is still good.
        } else {
            drawing = .failed
        }
    }

    /// The names with the most photos, beside their pins, where there is room for them.
    private static func names(
        of places: [(FolderSummary.Spot, CGPoint)], width: Double
    ) -> [(id: String, center: CGPoint)] {
        var taken = places.map { spot, point in
            CGRect(origin: point, size: .zero).insetBy(dx: -spot.pinSide / 2, dy: -spot.pinSide / 2)
        }
        let font = NSFont.preferredFont(forTextStyle: .callout)
        var names: [(id: String, center: CGPoint)] = []
        for (spot, point) in places.sorted(by: { $0.0.filePaths.count > $1.0.filePaths.count }) {
            let size = (spot.name as NSString).size(withAttributes: [.font: font])
            let distance = spot.pinSide / 2 + 4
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
}

/// The same places on a map that the person can move and enlarge.
struct MapSheet: View {
    let spots: [FolderSummary.Spot]
    let text: AppText
    let open: (FolderPart) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(spacing: 0) {
            Map(initialPosition: .rect(.around(spots)), interactionModes: [.pan, .zoom]) {
                ForEach(spots) { spot in
                    Annotation(spot.name, coordinate: spot.coordinate) {
                        MapPin(spot: spot, text: text) { part in
                            dismiss()
                            open(part)
                        }
                    }
                }
            }
            .mapStyle(.standard(pointsOfInterest: .excludingAll))
            .mapControls {
                MapZoomStepper()
                MapScaleView()
            }
            .accessibilityLabel(text.map)
            Divider()
            Button(text.done) { dismiss() }
                .keyboardShortcut(.defaultAction)
                .frame(maxWidth: .infinity, alignment: .trailing)
                .padding()
        }
        .frame(width: 860, height: 600)
    }
}

/// Opens the photos of one place.
private struct MapPin: View {
    let spot: FolderSummary.Spot
    let text: AppText
    let open: (FolderPart) -> Void

    var body: some View {
        Button { open(.spot(name: spot.name, paths: spot.filePaths)) } label: {
            Circle().fill(.tint)
                .overlay { Circle().strokeBorder(.white, lineWidth: 2) }
                .shadow(radius: 1)
                .frame(width: spot.pinSide, height: spot.pinSide)
                .contentShape(.circle.inset(by: -6))
        }
        .buttonStyle(.plain)
        .help("\(spot.name) · \(text.photoCount(spot.filePaths.count))")
        .accessibilityLabel("\(spot.name), \(text.photoCount(spot.filePaths.count))")
    }
}

extension FolderSummary.Spot {
    /// A flat map has no poles.
    var coordinate: CLLocationCoordinate2D {
        .init(latitude: min(85, max(-85, latitude)), longitude: min(180, max(-180, longitude)))
    }
    fileprivate var pinSide: Double { min(26, 12 + log2(Double(filePaths.count) + 1) * 3) }
}

extension MKMapRect {
    /// The part of the world that holds all the places, with room for their names.
    static func around(_ spots: [FolderSummary.Spot]) -> MKMapRect {
        let places = spots.map { MKMapRect(origin: MKMapPoint($0.coordinate), size: MKMapSize(width: 0, height: 0)) }
        guard let first = places.first else { return .world }
        let box = places.dropFirst().reduce(first) { $0.union($1) }
        // A single place shows its town and what is around it.
        let least = MKMapRect.world.width / 1200
        return box
            .insetBy(dx: -max(least, box.width / 4), dy: -max(least / 2, box.height / 4))
            .intersection(.world)
    }
}
