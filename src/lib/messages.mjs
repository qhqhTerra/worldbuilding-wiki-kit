/** Access to UI messages (data/messages.yaml merged over the defaults) from pages. */
import db from '../generated/db.json';

export const text = (key) => db.messages[key].text;

/** Text with `{name}` placeholders filled in. */
export const textWith = (key, values) =>
  Object.entries(values).reduce((t, [name, value]) => t.replaceAll(`{${name}}`, () => String(value)), text(key));

/** `tone: hidden` on a heading or notice hides the whole part it belongs to. */
export const isShown = (key) => db.messages[key].tone !== 'hidden';

/** Display name of a body kind ('article' | 'factsheet' | 'none'). */
export const bodyKindLabel = (kind, long = false) => text(`body_kind.${kind}${long ? '_long' : ''}`);
