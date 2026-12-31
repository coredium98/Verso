//! Reads the dates that cameras printed on the photos: `'95 7 30`, `30 7 '95`, `30.07.95`,
//! `7 30 95`, `1985.08.14`.
//!
//! A camera writes the year first, the day first or the month first. `5 7 94` has two readings:
//! both are kept, and nothing is chosen here.

use crate::rules::timestamp::this_year;
use serde::{Deserialize, Serialize};

/// What stands first, in a date that ends with the year.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DayOrder {
    DayFirst,
    MonthFirst,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PrintedDate {
    /// As it is printed.
    pub raw: String,
    /// `1994-07-05`, for the order that fits. Both are there when both fit.
    day_first: Option<String>,
    month_first: Option<String>,
    year_first: Option<String>,
}

impl PrintedDate {
    /// The date that is meant when there is only one way to read it.
    pub fn certain(&self) -> Option<&str> {
        match (&self.year_first, &self.day_first, &self.month_first) {
            (Some(day), ..) | (None, Some(day), None) | (None, None, Some(day)) => Some(day),
            (None, Some(day), Some(other)) if day == other => Some(day),
            _ => None,
        }
    }

    /// What this date teaches about the camera. `5 5 94` and `'94 5 7` say nothing.
    pub fn order(&self) -> Option<DayOrder> {
        match (&self.day_first, &self.month_first) {
            (Some(_), None) => Some(DayOrder::DayFirst),
            (None, Some(_)) => Some(DayOrder::MonthFirst),
            _ => None,
        }
    }

    /// The date, once the order is known.
    pub fn read_as(&self, order: DayOrder) -> Option<&str> {
        let ordered = match order {
            DayOrder::DayFirst => &self.day_first,
            DayOrder::MonthFirst => &self.month_first,
        };
        self.certain().or(ordered.as_deref())
    }

    /// Every possible date. The day first comes first.
    pub fn readings(&self) -> impl Iterator<Item = &str> {
        [&self.year_first, &self.day_first, &self.month_first].into_iter().flatten().map(String::as_str)
    }
}

/// What the text recognition found in one photo.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoText {
    pub date_iso: Option<String>,
    pub date_raw: Option<String>,
    /// The lines that say something, for the notes written on the back.
    pub story: Option<String>,
}

impl PhotoText {
    pub fn of(lines: &[String]) -> Self {
        let date = find_printed_date(lines);
        let has_words = |line: &&String| line.chars().filter(|c| c.is_alphabetic()).count() >= 4;
        let story: Vec<&str> = lines.iter().filter(has_words).map(String::as_str).collect();
        Self {
            date_iso: date.as_ref().and_then(|date| date.readings().next()).map(str::to_string),
            date_raw: date.map(|date| date.raw),
            story: (!story.is_empty()).then(|| story.join(" ")),
        }
    }
}

/// The first date among the lines read on a photo. A date can be cut in two lines.
pub fn find_printed_date(lines: &[String]) -> Option<PrintedDate> {
    let pairs = lines.windows(2).map(|pair| pair.join(" "));
    lines.iter().map(|line| without_year_comma(line)).chain(pairs).find_map(|line| read_line(&line))
}

/// A number of a line, with the apostrophe that marks a year.
struct Number {
    start: usize,
    end: usize,
    value: i32,
    digits: usize,
    is_marked: bool,
}

impl Number {
    /// 95, '95 or 1995.
    fn year(&self) -> Option<i32> {
        let year = match self.digits {
            4 => self.value,
            // '29 is not 1929: it stays a year to come, which is refused.
            2 if self.value <= (this_year() - 2000).max(29) => 2000 + self.value,
            2 => 1900 + self.value,
            _ => return None,
        };
        (1880..=this_year()).contains(&year).then_some(year)
    }

    fn is_surely_year(&self) -> bool {
        self.is_marked || self.digits == 4
    }
}

fn read_line(line: &str) -> Option<PrintedDate> {
    let line = with_plain_apostrophes(line);
    let numbers = numbers_of(&line);
    numbers.windows(3).find_map(|three| {
        let [first, second, third] = three else { return None };
        let before_year = &line[second.end..third.start];
        // The space before the apostrophe is not always seen: 30 7'95.
        let is_year_beside = third.is_marked && before_year.is_empty();
        let are_together =
            separates(&line[first.end..second.start]) && (is_year_beside || separates(before_year));
        if !are_together || second.is_surely_year() {
            return None;
        }
        read_numbers(first, second, third, line[first.start..third.end].to_string())
    })
}

/// The fast text recognition of the Mac reads the mark before a year as a comma: `5 23,94`. Only a
/// line with nothing else is changed, because a price has a comma too.
fn without_year_comma(line: &str) -> String {
    let is_number = |text: &str| text.len() <= 2 && text.bytes().all(|byte| byte.is_ascii_digit());
    let Some((day, year)) = line.trim().split_once(',') else { return line.to_string() };
    let is_day = day.split(' ').count() == 2 && day.split(' ').all(|part| !part.is_empty() && is_number(part));
    if is_day && year.len() == 2 && is_number(year) { format!("{day} {year}") } else { line.to_string() }
}

/// The text recognition of the Mac reads the small mark before a year in many ways: `30 7Ị95`, or
/// `10 30 ' 02` with a space after it.
fn with_plain_apostrophes(line: &str) -> String {
    let is_apostrophe = |c: char| matches!(c, '\'' | '’' | '‘' | '`' | '´' | '′' | 'ʼ' | 'Ị');
    let mut plain = String::with_capacity(line.len());
    let mut rest = line.chars().peekable();
    while let Some(c) = rest.next() {
        if !is_apostrophe(c) {
            plain.push(c);
            continue;
        }
        let stands_alone = plain.chars().next_back().is_none_or(char::is_whitespace);
        plain.push('\'');
        while stands_alone && rest.next_if(|next| next.is_whitespace()).is_some() {}
    }
    plain
}

fn numbers_of(line: &str) -> Vec<Number> {
    let bytes = line.as_bytes();
    let mut numbers = Vec::new();
    let mut at = 0;
    while at < bytes.len() {
        if !bytes[at].is_ascii_digit() {
            at += 1;
            continue;
        }
        let digits = bytes[at..].iter().take_while(|byte| byte.is_ascii_digit()).count();
        let is_marked = at > 0 && bytes[at - 1] == b'\'';
        numbers.push(Number {
            start: at - usize::from(is_marked),
            end: at + digits,
            // A longer number is no part of a date.
            value: line[at..at + digits].parse().unwrap_or(i32::MAX),
            digits,
            is_marked,
        });
        at += digits;
    }
    numbers
}

/// True for what stands between the numbers of a date.
fn separates(gap: &str) -> bool {
    let is_separator = |c: char| c.is_whitespace() || matches!(c, '.' | '/' | '-');
    gap.contains(is_separator)
        && gap.chars().all(|c| is_separator(c) || matches!(c, '(' | ')' | '[' | ']' | ',' | ':' | ';' | '"' | '!'))
}

fn read_numbers(first: &Number, second: &Number, third: &Number, raw: String) -> Option<PrintedDate> {
    let mut date = PrintedDate { raw, day_first: None, month_first: None, year_first: None };
    let is_short = |number: &Number| number.digits <= 2 && !number.is_marked;
    if is_short(first) && is_short(second) {
        if let Some(year) = third.year() {
            date.day_first = day(year, second.value, first.value);
            date.month_first = day(year, first.value, second.value);
            // Without a mark, 5 7 40 is more likely something else than a date of 1940.
            if !third.is_surely_year() && year < 1955 {
                date.month_first = None;
                date.day_first = date.day_first.filter(|_| first.value > 12);
            }
        }
    }
    let is_year = first.is_surely_year() || first.value >= 50;
    if date.readings().next().is_none() && is_year && is_short(second) && is_short(third) {
        date.year_first = first.year().and_then(|year| day(year, second.value, third.value));
    }
    date.readings().next()?;
    Some(date)
}

/// `1994-07-05`, when the calendar has this day.
fn day(year: i32, month: i32, day: i32) -> Option<String> {
    let is_leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
    let last = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => 28 + i32::from(is_leap),
        _ => return None,
    };
    (1..=last).contains(&day).then(|| format!("{year:04}-{month:02}-{day:02}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(line: &str) -> Vec<String> {
        let date = find_printed_date(&[line.to_string()]);
        date.iter().flat_map(PrintedDate::readings).map(str::to_string).collect()
    }

    #[test]
    fn reads_the_dates_that_cameras_print() {
        for (printed, expected) in [
            ("'95 7 30", "1995-07-30"),
            ("30 7 '95", "1995-07-30"),
            ("30 7 95", "1995-07-30"),
            ("95-07-30", "1995-07-30"),
            ("1985.08.14", "1985-08-14"),
            ("14.08.1985", "1985-08-14"),
            ("5 23 94", "1994-05-23"),
            ("5 23 ’94", "1994-05-23"),
            ("30 7Ị95", "1995-07-30"),
            ("30 7'95", "1995-07-30"),
            ("5 23,94", "1994-05-23"),
            ("05/23/1994", "1994-05-23"),
            ("(30, 7, 95)", "1995-07-30"),
            ("29 02 '96", "1996-02-29"),
            // The apostrophe marks the year, even when that number could be a day.
            ("'14 8 12", "2014-08-12"),
            ("'94 5 7", "1994-05-07"),
        ] {
            assert_eq!(read(printed), [expected], "{printed}");
        }
        let split = ["30".to_string(), "7 95".to_string()];
        assert_eq!(find_printed_date(&split).unwrap().certain(), Some("1995-07-30"));
        let split = ["10 30".to_string(), "' 02".to_string()];
        let date = find_printed_date(&split).unwrap();
        assert_eq!((date.certain(), date.raw.as_str()), (Some("2002-10-30"), "10 30 '02"));
    }

    #[test]
    fn refuses_what_is_not_a_date() {
        for printed in ["29 02 '95", "39 15 95", "12 95", "7:30 95", "5 7 40", "100 5 94", "3 '94 5", "2 café 10,99", "Total 2 10,99", "2 10,995", "5 7,40", ""] {
            assert_eq!(read(printed), Vec::<String>::new(), "{printed}");
        }
        let price = ["2".to_string(), "10,99".to_string()];
        assert_eq!(find_printed_date(&price), None);
        let next = this_year() + 1;
        for to_come in [format!("{next}.08.14"), format!("14.08.{next}"), format!("'{} 8 14", next - 2000)] {
            assert_eq!(read(&to_come), Vec::<String>::new(), "{to_come}");
        }
        assert_eq!(read(&format!("'{} 1 1", next - 2001)), [format!("{}-01-01", next - 1)]);
    }

    #[test]
    fn keeps_both_readings_of_an_unclear_date() {
        let unclear = find_printed_date(&["5 7 94".to_string()]).unwrap();
        assert_eq!((unclear.certain(), unclear.order()), (None, None));
        assert_eq!(unclear.read_as(DayOrder::DayFirst), Some("1994-07-05"));
        assert_eq!(unclear.read_as(DayOrder::MonthFirst), Some("1994-05-07"));

        let order = |line: &str| find_printed_date(&[line.to_string()]).unwrap().order();
        assert_eq!(order("23 5 94"), Some(DayOrder::DayFirst));
        assert_eq!(order("5 23 94"), Some(DayOrder::MonthFirst));
        assert_eq!((order("5 5 94"), order("'94 5 7")), (None, None));
        let same = find_printed_date(&["5 5 94".to_string()]).unwrap();
        assert_eq!(same.certain(), Some("1994-05-05"));
    }

    #[test]
    fn keeps_the_words_apart_from_the_date() {
        let lines = ["30 7 '95", "Au chalet", "avec Rose"].map(str::to_string);
        let text = PhotoText::of(&lines);
        assert_eq!(text.date_iso.as_deref(), Some("1995-07-30"));
        assert_eq!(text.date_raw.as_deref(), Some("30 7 '95"));
        assert_eq!(text.story.as_deref(), Some("Au chalet avec Rose"));
        assert_eq!(PhotoText::of(&[]), PhotoText::default());
    }
}
