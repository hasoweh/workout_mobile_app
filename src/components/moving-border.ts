import { h } from '../lib/dom';
import './moving-border.css';

/** Class that gives a <button> the moving border; picks the green fill for .btn-go. */
export const MOVING_BORDER_BUTTON = 'mb-btn';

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
 * For buttons, add the class MOVING_BORDER_BUTTON to the <button> instead (no wrapper, no glow).
 */
export function movingBorder(content: Node, opts: MovingBorderOptions = {}): HTMLElement {
  const vars = [
    opts.color ? `--mb-color: ${opts.color}` : '',
    opts.duration ? `--mb-duration: ${opts.duration}s` : '',
  ].filter(Boolean).join('; ');
  return h('div', { class: 'moving-border', style: vars || null },
    h('div', { class: `moving-border-inner ${opts.class ?? ''}`.trim() }, content));
}
