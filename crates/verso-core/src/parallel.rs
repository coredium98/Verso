//! Shares work that waits for the disk or opens pictures between a few threads.

use std::thread;

/// Applies `work` to every item, in the same order. The items of a thread that stopped on an
/// unexpected error get an empty result.
pub fn map<T: Sync, R: Default + Send>(
    items: &[T],
    threads: usize,
    work: impl Fn(&T) -> R + Sync,
) -> Vec<R> {
    let work = &work;
    thread::scope(|scope| {
        let parts = items.chunks(items.len().div_ceil(threads.max(1)).max(1));
        let started: Vec<_> = parts
            .map(|part| (part.len(), scope.spawn(move || part.iter().map(work).collect::<Vec<R>>())))
            .collect();
        let finished = started.into_iter().map(|(count, part)| {
            part.join().unwrap_or_else(|_| (0..count).map(|_| R::default()).collect())
        });
        finished.flatten().collect()
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn keeps_the_order_even_when_a_part_fails() {
        let items: Vec<u32> = (0..10).collect();
        assert_eq!(super::map(&items, 3, |item| item * 2), [0, 2, 4, 6, 8, 10, 12, 14, 16, 18]);
        assert!(super::map(&[] as &[u32], 3, |item| item * 2).is_empty());
        let failing = super::map(&items, 5, |item| if *item == 2 { panic!("expected") } else { *item });
        assert_eq!(failing, [0, 1, 0, 0, 4, 5, 6, 7, 8, 9]);
    }
}
