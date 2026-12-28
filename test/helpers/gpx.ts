import type { GpxDocument, GpxNode } from "@/gpx";

export function gpxNode(
  localName: string,
  attributes: Record<string, string>,
  children: GpxNode[],
  textContent: string | null = null,
): GpxNode {
  return {
    localName,
    namespaceURI: null,
    children,
    textContent,
    getAttribute: (name) => attributes[name] ?? null,
  };
}

function findDescendants(node: GpxNode, name: string): GpxNode[] {
  return Array.from(node.children).flatMap((child) => [
    ...(child.localName === name ? [child] : []),
    ...findDescendants(child, name),
  ]);
}

export function gpxDocument(root: GpxNode): GpxDocument {
  return {
    documentElement: root,
    querySelector: (selector: string) => findDescendants(root, selector)[0] ?? null,
  };
}
