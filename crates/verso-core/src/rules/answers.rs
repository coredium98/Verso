//! What a person says of a suggestion: no, never again, or "these photos are one event". The analysis
//! keeps the answers, and each of them can be undone like a change.

use super::albums::follow;
use super::history::Changed;
use super::{ActionLabel, RuleBook};
use crate::photo_index::{split_dismissal, EventAnswer, EventAnswerChange};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

/// The suggestions that left the screen or came back, and the answers about events.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct AnswersChange {
    refused: Vec<String>,
    restored: Vec<String>,
    events: Vec<EventAnswerChange>,
}

impl AnswersChange {
    fn is_empty(&self) -> bool {
        self == &Self::default()
    }

    /// The suggestions come back for the photos where they are now.
    pub(super) fn follow(&mut self, moves: &[(PathBuf, PathBuf)]) {
        let keys = self.refused.iter_mut().chain(&mut self.restored);
        let keys: Vec<(&mut String, [String; 3])> = keys
            .map(|key| {
                let (scope, path, detail) = split_dismissal(key);
                let parts = [scope, path, detail].map(str::to_string);
                (key, parts)
            })
            .collect();
        let events = self.events.iter_mut().map(|event| &mut event.path);
        let (mut keys, events): (Vec<_>, Vec<_>) = (keys, events.collect());
        let known = keys.iter().map(|(_, parts)| &parts[1]).chain(events.iter().map(|path| &**path));
        let mut paths: Vec<PathBuf> = known.map(PathBuf::from).collect();
        follow(&mut paths, moves);
        let mut paths = paths.into_iter().map(|path| path.to_string_lossy().to_string());
        for ((key, [scope, _, detail]), path) in keys.iter_mut().zip(&mut paths) {
            **key = format!("{scope}{path}{detail}");
        }
        for (event, path) in events.into_iter().zip(paths) {
            *event = path;
        }
    }
}

impl RuleBook {
    /// Remembers suggestions that must not come back. `completes_last` is for an answer that is part
    /// of the action just before: one undo then takes both back. Returns how many were given.
    pub fn refuse(&self, keys: &[String], completes_last: bool) -> Result<usize, String> {
        let refused = self.library.index.dismiss(keys)?;
        self.remember_answer(AnswersChange { refused, ..Default::default() }, completes_last);
        Ok(keys.len())
    }

    /// Keeps what a person said of these photos: they are one event, or they are not.
    pub fn answer_event(&self, paths: &[String], is_same: bool, completes_last: bool) -> Result<(), String> {
        let events = self.library.index.answer_event(paths, is_same)?;
        self.remember_answer(AnswersChange { events, ..Default::default() }, completes_last);
        Ok(())
    }

    /// Everything that was refused can be proposed again. What was confirmed stays.
    pub fn restore_suggestions(&self) -> Result<(), String> {
        let index = &self.library.index;
        let restored: Vec<String> = index.dismissed()?.into_iter().collect();
        let answers = index.event_answers()?.into_iter();
        let refused = answers.filter(|(_, answer)| !matches!(answer, EventAnswer::Confirmed(_)));
        let events = refused.map(|(path, answer)| EventAnswerChange { path, before: Some(answer), after: None });
        let change = AnswersChange { restored, events: events.collect(), ..Default::default() };
        self.replay_answers(&change, false)?;
        self.remember_answer(change, false);
        Ok(())
    }

    fn remember_answer(&self, change: AnswersChange, completes_last: bool) {
        if !change.is_empty() {
            self.update(|state| state.remember_change(ActionLabel::Answer, Changed::Answers(change), completes_last));
        }
    }

    pub(super) fn replay_answers(&self, change: &AnswersChange, is_undo: bool) -> Result<(), String> {
        let (added, removed) =
            if is_undo { (&change.restored, &change.refused) } else { (&change.refused, &change.restored) };
        let answer = |event: &EventAnswerChange| {
            (event.path.clone(), if is_undo { event.before } else { event.after })
        };
        let events: Vec<_> = change.events.iter().map(answer).collect();
        self.library.index.change_answers(added, removed, &events)
    }
}
