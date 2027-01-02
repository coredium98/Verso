import SwiftUI
import VersoMetadata
import VersoSystem

/// One tab of the settings window.
struct SettingsPaneView: View {
    let pane: SettingsPane
    @Bindable var model: SettingsModel
    let checkForUpdates: () -> Void

    private var text: AppText { model.text }

    var body: some View {
        Form {
            switch pane {
            case .general: GeneralSettings(model: model)
            case .photos: AnalysisSettings(model: model)
            case .apps:
                PhotoAppSettings(apps: model.photoApps, text: text)
                PermissionSettings(model: model)
            case .protection: ProtectionSettings(model: model)
            case .updates: updates
            }
        }
        .formStyle(.grouped)
        .frame(width: 520)
        .fixedSize(horizontal: false, vertical: true)
        .alert(text.settingFailed, isPresented: hasProblem) {
            Button("OK") {}
        } message: {
            Text(model.problem ?? "")
        }
    }

    private var hasProblem: Binding<Bool> {
        Binding { model.problem != nil } set: { if !$0 { model.problem = nil } }
    }

    @ViewBuilder private var updates: some View {
        Section {
            LabeledContent(text.version, value: appVersion)
            Toggle(text.checksForUpdates, isOn: Binding {
                model.state.preferences.checksForUpdates
            } set: {
                model.change("setPreferences", ["checksForUpdates": $0])
            })
        } footer: {
            HStack {
                Spacer()
                Button(text.checkNow, action: checkForUpdates)
            }
        }
    }

    private var appVersion: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "–"
    }
}

private struct GeneralSettings: View {
    let model: SettingsModel

    private var text: AppText { model.text }
    private var preferences: WatchedFolders.Preferences { model.state.preferences }

    var body: some View {
        Section {
            AccentColorPicker(chosen: preferences.accentColor, text: text) {
                model.change("setPreferences", ["accentColor": $0])
            }
            Picker(text.textSize, selection: Binding {
                preferences.textScale
            } set: {
                model.change("setPreferences", ["textScale": $0])
            }) {
                Text(text.textSizeNormal).inMenu().tag(WatchedFolders.TextScale.normal)
                Text(text.textSizeLarge).inMenu().tag(WatchedFolders.TextScale.large)
            }
            LabeledContent(text.language) {
                HStack {
                    Text(text.languageName)
                    Button(text.changeLanguage) { NSWorkspace.shared.open(MacLanguage.settingsPage) }
                }
            }
        } footer: {
            Text(text.macSettingsNote).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
        Section {
            Toggle(text.showInMenuBar, isOn: Binding {
                model.state.showMenuBarExtra
            } set: {
                model.change("setShowMenuBarExtra", ["visible": $0])
            })
            Toggle(text.launchAtLogin, isOn: Binding {
                model.state.launchAtLoginEnabled
            } set: {
                model.setLaunchAtLogin($0)
            })
        }
    }
}

private struct AnalysisSettings: View {
    let model: SettingsModel
    @State private var isAsking = false

    private var text: AppText { model.text }

    var body: some View {
        Section {
            row(text.analyzedPhotos, model.statistics?.indexedPhotoCount.formatted())
            row(text.foundFaces, model.statistics?.indexedFaceCount.formatted())
            LabeledContent(text.dismissedSuggestions) {
                HStack {
                    Text(model.statistics?.dismissedSuggestionCount.formatted() ?? "–").monospacedDigit()
                    if let count = model.statistics?.dismissedSuggestionCount, count > 0 {
                        Button(text.restoreSuggestions) { Task { await model.restoreSuggestions() } }
                            .controlSize(.small)
                            .disabled(model.isWorking)
                    }
                }
            }
            row(text.analysisSize, model.statistics?.databaseSizeBytes.formatted(.byteCount(style: .file).locale(text.locale)))
        } footer: {
            VStack(alignment: .leading, spacing: 10) {
                Text(text.analysisNote)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                HStack {
                    Spacer()
                    Button(text.clearAnalysis) { isAsking = true }
                        .buttonStyle(.link)
                        .disabled(model.isWorking)
                }
            }
        }
        .confirmationDialog(text.clearAnalysisQuestion, isPresented: $isAsking) {
            Button(text.clearAnalysisConfirm, role: .destructive) {
                Task { await model.clearAnalysis() }
            }
        } message: {
            Text(text.clearAnalysisNote)
        }
        DescriberSettings(describer: model.describer, text: text)
        ContactSettings(model: model)
    }

    private func row(_ title: String, _ value: String?) -> some View {
        LabeledContent(title) { Text(value ?? "–").monospacedDigit() }
    }
}

/// Which app edits the photos, and which ones are in the menus.
private struct PhotoAppSettings: View {
    let apps: PhotoAppList
    let text: AppText

    var body: some View {
        Section {
            Picker(selection: Binding { apps.editor?.id } set: { id in Task { await apps.edit(with: id) } }) {
                ForEach(apps.apps) { app in
                    Label { Text(app.name) } icon: { icon(app) }.tag(String?.some(app.id))
                }
                Divider()
                Text(text.noPhotoEditor).tag(String?.none)
            } label: {
                Text(text.photoEditor)
                Text(text.photoEditorNote)
            }
            DisclosureGroup(text.appsOfMenu(apps.apps.filter(\.isShown).count, of: apps.apps.count)) {
                ForEach(apps.apps) { app in
                    Toggle(isOn: Binding { app.isShown } set: { isShown in Task { await apps.show(app.id, isShown) } }) {
                        Label { Text(app.name) } icon: { icon(app) }
                    }
                }
            }
            HStack {
                Spacer()
                Button(text.addApp) {
                    Task {
                        let chosen = await PhotoApps.choose(text.chooseAppToAdd, prompt: text.addChosenApp)
                        if let chosen { await apps.add(chosen) }
                    }
                }
            }
        }
    }

    private func icon(_ app: PhotoAppList.Entry) -> some View {
        Image(nsImage: PhotoApps.icon(of: app.id)).accessibilityHidden(true)
    }
}

private struct PermissionSettings: View {
    let model: SettingsModel

    private var text: AppText { model.text }

    var body: some View {
        Section {
            ForEach(Permission.allCases, id: \.self) { permission in
                LabeledContent {
                    answer(for: permission)
                } label: {
                    Text(text.permissionName(permission))
                    Text(text.permissionPurpose(permission))
                }
            }
        } header: {
            Text(text.permissions)
        } footer: {
            Text(text.permissionsNote)
                .foregroundStyle(.secondary)
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    @ViewBuilder private func answer(for permission: Permission) -> some View {
        let refused = permission.parts.first { model.access[$0] == .refused }
        switch model.status(of: permission) {
        case .notAsked where !model.waitingAccess.isDisjoint(with: permission.parts):
            HStack {
                ProgressView().controlSize(.small)
                Text(text.accessWaiting)
            }
        case .notAsked:
            Button(text.requestAccess) { Task { await model.askEverything(for: permission) } }
        case .allowed:
            Label {
                Text(text.accessAllowed)
            } icon: {
                Image(symbol: .checkmarkCircleFill).foregroundStyle(.green)
            }
        case .refused:
            HStack {
                Text(text.accessRefused)
                Button(text.openSystemSettings) { refused.map(PrivacyAlert.openSettings) }
            }
        }
    }
}

private struct ProtectionSettings: View {
    let model: SettingsModel

    private var text: AppText { model.text }

    var body: some View {
        Section {
            Toggle(isOn: Binding {
                model.state.masterFilesLocked
            } set: {
                model.change("setMasterFilesLocked", ["locked": $0])
            }) {
                Text(text.protectOriginals)
                Text(text.protectOriginalsNote)
            }
        }
        BackupSettings(model: model)
        Section {
            LabeledContent {
                Button(text.exportInventory) { Task { await model.exportInventory() } }
                    .disabled(model.isWorking)
            } label: {
                Text(text.inventory)
                Text(model.exportedPhotoCount.map(text.inventoryExported) ?? text.inventoryNote)
            }
        }
    }
}
