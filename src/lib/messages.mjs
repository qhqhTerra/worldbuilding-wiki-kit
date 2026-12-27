/** Access to UI messages (data/messages.yaml merged over the defaults) from pages. */
import db from '../generated/db.json';

export const text = (key) => db.messages[key].text;

/** `tone: hidden` on a heading or notice hides the whole part it belongs to. */
export const isShown = (key) => db.messages[key].tone !== 'hidden';

/** Display name of a body kind ('article' | 'factsheet' | 'none'). */
export const bodyKindLabel = (kind, long = false) => text(`body_kind.${kind}${long ? '_long' : ''}`);
