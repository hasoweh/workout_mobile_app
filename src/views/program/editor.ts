import { pickExercise } from '../../components/exercise-picker';
import { db, type Exercise, type Program, type ProgramDay, type ProgramExercise } from '../../db';
import { h } from '../../lib/dom';
import { newId } from '../../lib/programs';
import { confirmDialog, openSheet, safe, toast } from '../../lib/ui';

const MAX_SETS = 20;

/** Unsaved edits by program id ('new' for a new one), so switching tabs mid-edit doesn't lose them. */
const drafts = new Map<string, Program>();

const newDay = (n: number): ProgramDay => ({ key: newId(), name: `Day ${n}`, exercises: [] });
const clean = (s: string) => s.trim().replace(/\s+/g, ' ');
// Replace, so Back doesn't return to the editor.
const leaveTo = (path: string) => location.replace(`#/program${path}`);

/** Create (null) or edit form for a program. Nothing is stored until Save. */
export async function buildEditor(existing: Program | null): Promise<HTMLElement> {
  const draftKey = existing?.id ?? 'new';
  const draft = drafts.get(draftKey) ?? (existing ? structuredClone(existing) : { id: newId(), name: '', days: [newDay(1)], createdAt: Date.now() });
  drafts.set(draftKey, draft);
  const exercises = new Map((await db.exercises.toArray()).map((e) => [e.id, e]));
  // Exercises deleted since the draft was started.
  for (const d of draft.days) d.exercises = d.exercises.filter((e) => exercises.has(e.exerciseId));

  const daysEl = h('div', { class: 'stack' });
  const paint = () => {
    const y = window.scrollY;
    daysEl.replaceChildren(...draft.days.map((d, i) => dayEditor(draft, d, i, exercises, paint)));
    if (daysEl.isConnected) window.scrollTo(0, y);
  };
  paint();

  const nameIn = h('input', {
    type: 'text', id: 'program-name', value: draft.name, maxlength: 30, autocomplete: 'off', placeholder: 'e.g. Push / Pull / Legs',
    oninput: () => { draft.name = nameIn.value; },
  });

  const save = safe(async () => {
    const program: Program = {
      ...draft,
      name: clean(draft.name),
      days: draft.days.map((d) => ({ ...d, name: clean(d.name), exercises: d.exercises.map((e) => ({ ...e, reps: clean(e.reps) })) })),
    };
    const problem = validate(program, exercises);
    if (problem) { toast(problem); return; }
    await db.programs.put(program);
    drafts.delete(draftKey);
    toast('Program saved');
    leaveTo(`/${program.id}`);
  });

  const cancel = safe(async () => {
    const changed = existing ? JSON.stringify(draft) !== JSON.stringify(existing) : !!draft.name.trim() || draft.days.some((d) => d.exercises.length);
    if (changed && !(await confirmDialog('Discard your changes?', { confirmLabel: 'Discard', danger: true }))) return;
    drafts.delete(draftKey);
    leaveTo(existing ? `/${existing.id}` : '');
  });

  const remove = safe(async () => {
    if (!existing) return;
    if (!(await confirmDialog(`Delete "${existing.name}"? Workouts you did with it are kept.`, { confirmLabel: 'Delete', danger: true }))) return;
    await db.programs.delete(existing.id);
    drafts.delete(draftKey);
    toast('Program deleted');
    leaveTo('');
  });

  return h('div', { class: 'stack' },
    h('h1', {}, existing ? 'Edit program' : 'New program'),
    h('div', {}, h('label', { for: 'program-name' }, 'Program name'), nameIn),
    daysEl,
    h('button', {
      type: 'button', class: 'btn-secondary btn-block', onclick: () => { draft.days.push(newDay(draft.days.length + 1)); paint(); },
    }, '+ Add day'),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn-secondary btn-lg', onclick: cancel }, 'Cancel'),
      h('button', { type: 'button', class: 'btn-lg grow', onclick: save }, 'Save program')),
    existing ? h('button', { type: 'button', class: 'btn-danger btn-block', onclick: remove }, 'Delete program') : null,
  );
}

function validate(p: Program, exercises: Map<number, Exercise>): string | null {
  if (!p.name) return 'Enter a program name';
  for (const [i, d] of p.days.entries()) {
    if (!d.name) return `Enter a name for day ${i + 1}`;
    if (d.exercises.length === 0) return `Add an exercise to ${d.name}`;
    const bad = d.exercises.find((e) => !Number.isInteger(e.sets) || e.sets < 1 || e.sets > MAX_SETS);
    if (bad) return `${exercises.get(bad.exerciseId)?.name ?? 'Exercise'}: sets must be 1–${MAX_SETS}`;
  }
  return null;
}

function dayEditor(draft: Program, day: ProgramDay, index: number, exercises: Map<number, Exercise>, paint: () => void): HTMLElement {
  const nameIn = h('input', {
    type: 'text', class: 'program-day-name', value: day.name, maxlength: 25, autocomplete: 'off', 'aria-label': `Name of day ${index + 1}`,
    oninput: () => { day.name = nameIn.value; },
  });
  const add = safe(async () => {
    const ex = await pickExercise({ exclude: day.exercises.map((e) => e.exerciseId) });
    if (!ex) return;
    exercises.set(ex.id, ex);
    // Creating a name that already exists returns that exercise, even if it was excluded.
    if (day.exercises.some((e) => e.exerciseId === ex.id)) { toast('Already in this day'); return; }
    day.exercises.push({ exerciseId: ex.id, sets: ex.type === 'cardio' ? 1 : 3, reps: '' });
    paint();
  });

  return h('section', { class: 'card stack' },
    h('div', { class: 'row' },
      nameIn,
      h('button', {
        type: 'button', class: 'btn-icon', 'aria-label': `${day.name} options`,
        onclick: () => itemMenu(day.name || `Day ${index + 1}`, draft.days, index, 'Remove day', paint, draft.days.length > 1),
      }, '⋯')),
    day.exercises.length
      ? h('ol', { class: 'list' }, ...day.exercises.map((e, i) => exerciseRow(day, e, i, exercises.get(e.exerciseId), paint)))
      : null,
    h('button', { type: 'button', class: 'btn-secondary btn-block', onclick: add }, '+ Add exercise'),
  );
}

function exerciseRow(day: ProgramDay, e: ProgramExercise, index: number, ex: Exercise | undefined, paint: () => void): HTMLElement {
  const name = ex?.name ?? 'Unknown exercise';
  const cardio = ex?.type === 'cardio';
  const setsIn = h('input', {
    type: 'text', inputmode: 'numeric', class: 'program-sets', value: e.sets || '', maxlength: 2, autocomplete: 'off', 'aria-label': `${name}: sets`,
    oninput: () => { e.sets = Number(setsIn.value.trim()) || 0; },
    onfocus: () => setsIn.select(),
  });
  const repsIn = h('input', {
    type: 'text', value: e.reps, maxlength: 20, autocomplete: 'off', 'aria-label': `${name}: ${cardio ? 'target' : 'reps'}`,
    placeholder: cardio ? 'e.g. 20 min' : 'reps, e.g. 8–12',
    oninput: () => { e.reps = repsIn.value; },
  });
  return h('li', {},
    h('div', { class: 'spread' },
      h('span', { class: 'program-ex-name' }, name),
      h('button', {
        type: 'button', class: 'btn-icon', 'aria-label': `${name} options`,
        onclick: () => itemMenu(name, day.exercises, index, 'Remove exercise', paint),
      }, '⋯')),
    h('div', { class: 'row' }, setsIn, h('span', { class: 'muted small' }, 'sets ×'), repsIn),
  );
}

/** Move/remove sheet for an entry of `list`, which is changed in place. */
function itemMenu<T>(title: string, list: T[], index: number, removeLabel: string, paint: () => void, canRemove = true): void {
  const act = (fn: () => void) => () => { close(); fn(); paint(); };
  const move = (dir: -1 | 1) => act(() => { list.splice(index + dir, 0, ...list.splice(index, 1)); });
  const close = openSheet(
    h('div', { class: 'stack' },
      h('button', { type: 'button', class: 'btn-secondary btn-block', disabled: index === 0, onclick: move(-1) }, '↑ Move up'),
      h('button', { type: 'button', class: 'btn-secondary btn-block', disabled: index === list.length - 1, onclick: move(1) }, '↓ Move down'),
      h('button', { type: 'button', class: 'btn-danger btn-block', disabled: !canRemove, onclick: act(() => { list.splice(index, 1); }) }, removeLabel),
    ),
    { title },
  );
}
