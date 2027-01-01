import AppKit
import SwiftUI

/// The panel on the right: the chosen photos, or the names of the folder.
struct WindowPanel: View {
    let model: WindowModel
    let photos: InspectorView
    let organize: OrganizeModel
    let organizeActions: OrganizeActions

    var body: some View {
        if model.screen == .organize {
            OrganizePanel(organize: organize, text: model.text, actions: organizeActions)
        } else {
            photos
        }
    }
}

extension NSPasteboard {
    func replace(with text: String) {
        clearContents()
        setString(text, forType: .string)
    }
}
