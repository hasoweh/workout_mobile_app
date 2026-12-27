import { DEMO_PATH, demoFor, type Demo } from '../lib/demos';
import { h } from '../lib/dom';
import { openSheet } from '../lib/ui';
import type { ExercisePlayer } from '../vendor/talktofit';
import './exercise-demo.css';

/** Small "Demo" button for an exercise, or null when there is no demo for it. */
export function demoButton(exercise: { name: string } | undefined): HTMLElement | null {
  const demo = demoFor(exercise);
  if (!exercise || !demo) return null;
  return h('button', {
    type: 'button', class: 'demo-btn', 'aria-label': `Show demo of ${exercise.name}`,
    onclick: () => openDemo(exercise.name, demo),
  }, '▶ Demo');
}

/** Bottom sheet that plays a 3D demo. The 3D code only loads (and only runs) while this is open. */
export function openDemo(title: string, demo: Demo): void {
  let closed = false;
  let player: ExercisePlayer | undefined;
  let playing = true;
  let slow = false;
  let mistake: Demo['mistakes'][number] | null = null;

  const canvas = h('canvas', { role: 'img', 'aria-label': `3D demo of ${demo.name}. Drag to turn.` });
  const status = h('div', { class: 'demo-status', role: 'status' });
  const controls = h('div', { class: 'stack', hidden: true });

  const chip = (label: string, active: boolean, onclick: () => void) =>
    h('button', { type: 'button', class: `chip${active ? ' active' : ''}`, 'aria-pressed': String(active), onclick: () => { onclick(); paint(); } }, label);

  const paint = () => {
    const show = (m: typeof mistake) => () => { mistake = m; player?.compare(m); };
    controls.replaceChildren(
      h('div', { class: 'row' },
        h('button', {
          type: 'button', class: 'btn-secondary grow',
          onclick: () => { playing = !playing; if (playing) player?.play(); else player?.pause(); paint(); },
        }, playing ? 'Pause' : 'Play'),
        h('button', {
          type: 'button', class: 'btn-secondary grow', 'aria-pressed': String(slow),
          onclick: () => { slow = !slow; if (player) player.speed = slow ? 0.5 : 1; paint(); },
        }, slow ? 'Normal speed' : 'Slow motion'),
      ),
      h('div', {},
        h('label', {}, 'Form'),
        h('div', { class: 'chips' },
          chip('Correct', mistake === null, show(null)),
          ...demo.mistakes.map((m) => chip(`✕ ${m.label}`, mistake === m, show(m)))),
      ),
    );
  };

  const load = async () => {
    status.hidden = false;
    status.replaceChildren('Loading demo…');
    try {
      const { ExercisePlayer } = await import('../vendor/talktofit');
      if (closed) return;
      player ??= new ExercisePlayer(canvas, { data: new URL(DEMO_PATH, document.baseURI).href });
      const loaded = await player.load(demo.id, 'male', demo.muscles.map((m) => m.share));
      if (!loaded || closed) return;
      status.hidden = true;
      controls.hidden = false;
      paint();
    } catch (err) {
      if (closed) return;
      console.error(err);
      status.replaceChildren(
        h('p', {}, navigator.onLine ? 'The demo could not be shown.' : 'This demo is not on your phone yet. Connect to the internet to load it.'),
        h('button', { type: 'button', class: 'btn-secondary', onclick: () => void load() }, 'Try again'),
      );
    }
  };

  openSheet(
    h('div', { class: 'stack' },
      h('div', { class: 'demo-view' }, canvas, status),
      controls,
      h('p', { class: 'muted small demo-info' }, `Shown: ${demo.name}. Works ${demo.muscles.map((m) => m.name).join(', ')}. Drag to turn, pinch to zoom.`),
    ),
    {
      title,
      onClose: () => {
        closed = true;
        player?.dispose();
        // Browsers allow only a few 3D canvases at a time: free this one now instead of whenever it is garbage collected.
        if (player) canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      },
    },
  );
  void load();
}
