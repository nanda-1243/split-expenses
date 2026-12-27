/**
 * Emoji are how categories and groups are stored (and what people pick for their own). On screen,
 * the ones the app itself uses are drawn as line icons that match the look; any other emoji is shown
 * as it is. No React Native import, so tests can check it.
 */
import type { IconName } from './icons.generated';

const MAP: Record<string, IconName> = {
  '🏠': 'house', '👥': 'users-three', '📊': 'chart-bar', '🧾': 'receipt', '🔍': 'magnifying-glass', '🔎': 'magnifying-glass',
  '⚙': 'gear', '🔁': 'repeat', '💰': 'coins', '🏷': 'tag', '🤝': 'handshake', '💬': 'chat-circle', '🧮': 'calculator',
  '👤': 'user', '🗑': 'trash', '🧳': 'suitcase-rolling', '🎉': 'confetti', '🔒': 'lock', '💑': 'heart', '↩': 'arrow-u-up-left',
  '💸': 'hand-coins', '📦': 'package', '🎁': 'gift', '📅': 'calendar-blank', '☁': 'cloud-check', '📱': 'device-mobile',
  '📴': 'wifi-slash', '💌': 'envelope-open', '📒': 'notebook', '👋': 'hand-waving', '🎯': 'target', '✨': 'sparkle',
  '🤷': 'question', '📄': 'file-text', '📭': 'tray', '⏸': 'pause', '🪄': 'magic-wand', '📤': 'export', '🔔': 'bell',
  '📩': 'envelope-simple', '✉': 'envelope-simple', '➕': 'plus', '＋': 'plus', '✏': 'pencil-simple', '📥': 'tray', '⚖': 'scales',
  '📷': 'camera', '🖼': 'image', '⚠': 'warning', '🍽': 'fork-knife', '🛒': 'shopping-cart', '🚕': 'taxi', '✈': 'airplane-tilt',
  '💡': 'lightbulb', '🛍': 'shopping-bag', '🎬': 'film-slate', '💊': 'first-aid-kit', '🍻': 'beer-stein', '💼': 'briefcase',
  '🧑‍💻': 'laptop', '📈': 'chart-line-up', '✕': 'x',
};

/** Emoji can carry an invisible "show as emoji" mark (U+FE0F): ignore it. */
const bare = (s: string) => s.replace(/\uFE0F/g, '').trim();

export function iconFor(emoji: string | null | undefined): IconName | null {
  return emoji ? (MAP[bare(emoji)] ?? null) : null;
}

/** "🍽️ Food & Dining" -> its icon and "Food & Dining". Null when it doesn't start with a known emoji. */
export function splitLeadingIcon(label: string): { icon: IconName; rest: string } | null {
  const i = label.indexOf(' ');
  const icon = iconFor(i < 0 ? label : label.slice(0, i));
  return icon ? { icon, rest: i < 0 ? '' : label.slice(i + 1).trim() } : null;
}
