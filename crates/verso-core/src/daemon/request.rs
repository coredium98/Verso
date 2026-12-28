//! Reads what the interface sends with a command.

use serde::de::DeserializeOwned;
use serde_json::Value;

/// A field that is missing or has another type counts as empty.
#[derive(Clone, Copy)]
pub(super) struct Request<'a>(pub &'a Value);

impl Request<'_> {
    pub fn text(&self, key: &str) -> String {
        self.0.get(key).and_then(Value::as_str).unwrap_or_default().to_string()
    }

    /// `None` for an empty text too.
    pub fn optional_text(&self, key: &str) -> Option<String> {
        Some(self.text(key)).filter(|text| !text.is_empty())
    }

    pub fn optional_flag(&self, key: &str) -> Option<bool> {
        self.0.get(key).and_then(Value::as_bool)
    }

    pub fn flag(&self, key: &str) -> bool {
        self.optional_flag(key).unwrap_or(false)
    }

    pub fn number(&self, key: &str) -> Option<u64> {
        self.0.get(key).and_then(Value::as_u64)
    }

    pub fn list<T: DeserializeOwned>(&self, key: &str) -> Vec<T> {
        let list = self.0.get(key).cloned();
        list.and_then(|list| serde_json::from_value(list).ok()).unwrap_or_default()
    }
}
