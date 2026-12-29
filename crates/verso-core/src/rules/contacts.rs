//! The names that the person brought from another service.

use super::{Problem, RuleBook};
use serde::Serialize;
use std::path::Path;

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContactList {
    pub count: usize,
    /// How many the last file added. Absent when no file was read.
    pub added_count: Option<usize>,
}

impl RuleBook {
    pub fn contact_list(&self) -> ContactList {
        ContactList { count: self.contacts.count(), added_count: None }
    }

    pub fn import_contacts(&self, file: &Path) -> Result<ContactList, String> {
        let added = self.contacts.import(file).map_err(|problem| self.in_language(&problem))?;
        Ok(ContactList { added_count: Some(added), ..self.contact_list() })
    }

    pub(super) fn clear_contacts(&self) -> Result<ContactList, String> {
        self.contacts.clear().map_err(|problem| self.in_language(&problem))?;
        Ok(self.contact_list())
    }

    pub fn search_contacts(&self, text: &str) -> Vec<String> {
        self.contacts.search(text)
    }

    pub(super) fn in_language(&self, problem: &Problem) -> String {
        self.read(|state| problem.message(&state.ui_language))
    }
}
