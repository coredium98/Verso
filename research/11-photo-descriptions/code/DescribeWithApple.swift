import Foundation
import FoundationModels
import ImageIO
struct Row: Codable { var photo: String; var seconds: Double; var text: String; var end: String; var facts: String? }
struct Cases: Decodable { var rules, ask, factRules: String; var facts: [[String]] }
let cases = try JSONDecoder().decode(Cases.self, from: Data(contentsOf: URL(fileURLWithPath: "cases.json")))
func ask(_ photo: String, _ rules: String, _ text: String, _ facts: String?) async -> Row {
    let start = Date(); var answer = "", end = "stop"
    do {
        answer = try await LanguageModelSession(instructions: rules).respond(options: GenerationOptions(samplingMode: .greedy)) {
            text
            Attachment(imageURL: URL(fileURLWithPath: "photos/\(photo).jpg"))
        }.content
    } catch { end = "error"; answer = "\(error)" }
    return Row(photo: photo, seconds: Date().timeIntervalSince(start), text: answer, end: end, facts: facts)
}
var plain: [Row] = [], facts: [Row] = []
for i in 1...24 { plain.append(await ask(String(format: "%02d", i), cases.rules, cases.ask, nil)) }
for f in cases.facts { facts.append(await ask(f[0], cases.factRules, "\(cases.ask) \(f[1])", f[1])) }
try JSONEncoder().encode(["plain": plain, "facts": facts]).write(to: URL(fileURLWithPath: "out/apple.json"))
print("apple median", plain.map(\.seconds).sorted()[12], "errors", (plain + facts).filter { $0.end == "error" }.count)
