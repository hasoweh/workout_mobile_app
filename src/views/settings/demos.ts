import { db } from '../../db';
import { canStoreDemos, demoFor, downloadFiles, missingFiles, pruneDemos, removeDemos, totalBytes } from '../../lib/demos';
import { h } from '../../lib/dom';
import { confirmDialog, safe, toast } from '../../lib/ui';

const mb = (bytes: number) => `${Math.max(0.1, bytes / 1e6).toFixed(1)} MB`;

/** "Exercise demos" settings card. Call `update` to fill it, and again after the exercise list changed. It never rejects. */
export function demosSection(): { card: HTMLElement; update: () => Promise<void> } {
  const card = h('section', { class: 'card stack' });
  let downloading = false;

  // A problem with the browser's file storage must not take the rest of Settings (backups!) down with it.
  const update = async () => {
    if (downloading) return;
    try {
      await render();
    } catch (err) {
      console.error(err);
      card.replaceChildren(h('h2', { class: 'settings-h2' }, 'Exercise demos'), h('p', { class: 'muted' }, 'Downloaded demos could not be checked.'));
    }
  };

  const render = async () => {
    const exercises = await db.exercises.filter((e) => !e.archived).toArray();
    const without = exercises.filter((e) => !demoFor(e)).map((e) => e.name).sort((a, b) => a.localeCompare(b));
    const count = exercises.length - without.length;

    const children: Array<Node | null> = [
      h('h2', { class: 'settings-h2' }, 'Exercise demos'),
      h('p', { class: 'muted small' }, 'A demo is saved on this phone the first time you open it. Download them all to have them at the gym without signal.'),
    ];
    if (canStoreDemos()) {
      await pruneDemos(exercises);
      const missing = await missingFiles(exercises);
      const all = totalBytes(exercises.length ? new Set(exercises.flatMap((e) => demoFor(e)?.files ?? [])) : []);
      const left = totalBytes(missing);
      const button: HTMLButtonElement = h('button', { class: 'btn-secondary btn-block', onclick: safe(() => download(missing, left, button)) },
        left < all ? `Download the rest (${mb(left)})` : `Download all demos (${mb(left)})`);
      children.push(
        count === 0 ? null
          : missing.length ? button
          : h('p', { class: 'settings-ok demo-info' }, `✓ All ${count} demos are on this phone (${mb(all)})`),
        left < all ? h('button', { class: 'btn-ghost', onclick: safe(remove) }, 'Remove downloaded demos') : null,
      );
    }
    if (without.length) {
      children.push(h('details', {},
        h('summary', { class: 'muted small' }, `${without.length} exercise${without.length === 1 ? ' has' : 's have'} no demo`),
        h('p', { class: 'small' }, without.join(', '))));
    }
    card.replaceChildren(...children.filter((c) => c !== null));
  };

  const download = async (files: string[], total: number, button: HTMLButtonElement) => {
    downloading = true;
    button.disabled = true;
    button.textContent = 'Downloading… 0%';
    try {
      await downloadFiles(files, (done) => { button.textContent = `Downloading… ${Math.floor((100 * done) / total)}%`; });
      toast('Demos downloaded');
    } catch (err) {
      console.error(err);
      toast('Download stopped. Check your connection and free space, then try again.', 4000);
    } finally {
      downloading = false;
    }
    await update();
  };

  const remove = async () => {
    if (!(await confirmDialog('Remove the downloaded demos from this phone? Your workouts are not affected.', { confirmLabel: 'Remove' }))) return;
    await removeDemos();
    await update();
  };

  return { card, update };
}
