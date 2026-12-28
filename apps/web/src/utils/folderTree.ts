import type { DiscoveredSubfolderDTO } from "../types/domain";
import { splitPathSegments } from "./platform";

export interface SubfolderTreeNode {
  name: string;
  relativePath: string;
  mediaFileCount: number;
  children: SubfolderTreeNode[];
}

function rollupNodeMediaCounts(nodes: SubfolderTreeNode[]): number {
  let sum = 0;
  for (const node of nodes) {
    const childrenSum = rollupNodeMediaCounts(node.children);
    if (node.mediaFileCount === 0 && childrenSum > 0) {
      node.mediaFileCount = childrenSum;
    }
    sum += node.mediaFileCount;
  }
  return sum;
}

/** Turns the flat list of subfolders into the tree that every sidebar shows. */
export function buildSubfolderTree(subfolders: DiscoveredSubfolderDTO[]): SubfolderTreeNode[] {
  const byPath = new Map<string, SubfolderTreeNode>();
  const roots: SubfolderTreeNode[] = [];

  const order = new Intl.Collator(undefined, { numeric: true });
  const sorted = [...subfolders].sort((a, b) => order.compare(a.relativePath, b.relativePath));

  for (const sub of sorted) {
    const parts = splitPathSegments(sub.relativePath);
    let currentPath = "";
    let parentList = roots;

    parts.forEach((segment, idx) => {
      currentPath = currentPath ? `${currentPath}/${segment}` : segment;
      const isLeaf = idx === parts.length - 1;
      let node = byPath.get(currentPath);
      if (!node) {
        node = {
          name: segment,
          relativePath: currentPath,
          mediaFileCount: isLeaf ? sub.mediaFileCount : 0,
          children: [],
        };
        byPath.set(currentPath, node);
        parentList.push(node);
      } else if (isLeaf) {
        node.mediaFileCount = sub.mediaFileCount;
      }
      parentList = node.children;
    });
  }

  rollupNodeMediaCounts(roots);
  return roots;
}
