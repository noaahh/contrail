// The words of a pass alert, all of them, in one place. Placeholder copy from the web app's words.
import { nextSentence, nextTitle } from '../core/words.js';

// pass: server/alerts.js passOf(). Returns { title, body }.
export function passWords(pass, now = Date.now()) {
  const row = { ...pass, t: Math.max(0, (pass.bestAt - now) / 1000) };
  return { title: nextTitle(row), body: nextSentence(row) };
}
