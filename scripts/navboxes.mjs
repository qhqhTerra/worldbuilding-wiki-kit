/** data/navboxes.yaml: boxes of links shown at the bottom of every page they link to. */
export function parseNavboxes(raw, warnings) {
  const boxes = [];
  (Array.isArray(raw?.navboxes) ? raw.navboxes : []).forEach((box, idx) => {
    const groups = (Array.isArray(box?.groups) ? box.groups : [])
      .filter((g) => g?.links)
      .map((g) => ({ label: String(g.label || ''), links: String(g.links) }));
    if (!box?.title || groups.length === 0) {
      warnings.push(`[WARN] data/navboxes.yaml navboxes[${idx}] needs "title" and "groups" with "links"; it was skipped.`);
      return;
    }
    boxes.push({ title: String(box.title), groups });
  });
  return boxes;
}
