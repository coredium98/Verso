//! The subfolders of a watched folder as the tree that a sidebar shows.

use super::snapshot::DiscoveredSubfolder;
use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderNode {
    pub name: String,
    pub relative_path: String,
    /// A folder that only holds other folders counts their photos.
    pub media_file_count: usize,
    pub children: Vec<FolderNode>,
}

/// `subfolders` are already in the order of the screen. A folder above them can miss from the list.
pub fn folder_tree(subfolders: &[DiscoveredSubfolder]) -> Vec<FolderNode> {
    let mut roots = Vec::new();
    for subfolder in subfolders {
        place(&mut roots, &subfolder.relative_path, 0, subfolder.media_file_count);
    }
    roots.iter_mut().for_each(add_up);
    roots
}

/// `start` is where the name of this level starts in `path`.
fn place(nodes: &mut Vec<FolderNode>, path: &str, start: usize, count: usize) {
    let end = path[start..].find('/').map(|length| start + length);
    let relative = &path[..end.unwrap_or(path.len())];
    let position = nodes.iter().position(|node| node.relative_path == relative).unwrap_or_else(|| {
        nodes.push(FolderNode {
            name: relative[start..].to_string(),
            relative_path: relative.to_string(),
            media_file_count: 0,
            children: Vec::new(),
        });
        nodes.len() - 1
    });
    match end {
        Some(end) => place(&mut nodes[position].children, path, end + 1, count),
        None => nodes[position].media_file_count = count,
    }
}

fn add_up(node: &mut FolderNode) {
    node.children.iter_mut().for_each(add_up);
    if node.media_file_count == 0 {
        node.media_file_count = node.children.iter().map(|child| child.media_file_count).sum();
    }
}
