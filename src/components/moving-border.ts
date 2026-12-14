import { h } from '../lib/dom';
import './moving-border.css';

export interface MovingBorderOptions {
  /** Colour of the travelling light. Defaults to --mb-color in CSS (amber). */
  color?: string;
  /** Seconds per lap. */
  duration?: number;
  /** Extra classes for the inner panel, which holds `content` and sets the background. */
  class?: string;
}

/**
 * Vanilla take on Aceternity UI's "Moving Border": a bright spot that keeps circling a card's border,
 * with a soft glow under it. Pure CSS (an animated conic gradient); static when the user prefers reduced motion.
 */
export function movingBorder(content: Node, opts: MovingBorderOptions = {}): HTMLElement {
  const vars = [
    opts.color ? `--mb-color: ${opts.color}` : '',
    opts.duration ? `--mb-duration: ${opts.duration}s` : '',
  ].filter(Boolean).join('; ');
  return h('div', { class: 'moving-border', style: vars || null },
    h('div', { class: `moving-border-inner ${opts.class ?? ''}`.trim() }, content));
}
