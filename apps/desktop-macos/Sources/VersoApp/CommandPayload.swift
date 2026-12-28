import Foundation

/// What the interface sends with a command. A value that is missing or of another type is an error,
/// so a mistake is never read as an empty text or as `false`.
struct CommandPayload {
    struct Invalid: LocalizedError {
        let key: String
        var errorDescription: String? { "Invalid or missing value: \(key)" }
    }

    let values: [String: Any]

    func required<Value>(_ key: String) throws -> Value {
        guard let value: Value = try optional(key) else { throw Invalid(key: key) }
        return value
    }

    /// `nil` when the interface sent nothing or `null`.
    func optional<Value>(_ key: String) throws -> Value? {
        guard let sent = values[key], !(sent is NSNull) else { return nil }
        guard let value = sent as? Value else { throw Invalid(key: key) }
        return value
    }

    func decode<Value: Decodable>(_ type: Value.Type) throws -> Value {
        try JSONDecoder().decode(type, from: JSONSerialization.data(withJSONObject: values))
    }

    func json() throws -> String {
        String(decoding: try JSONSerialization.data(withJSONObject: values), as: UTF8.self)
    }
}
