import { db, type Exercise, type Program, type ProgramDay } from '../db';
import { demoButton } from '../components/exercise-demo';
import { h } from '../lib/dom';
import { formatTarget, nextDay, programHistory, startOfWeek, startProgramDay } from '../lib/programs';
import { go, safe, toast } from '../lib/ui';
import { getActiveWorkout } from '../lib/workouts';
import { buildEditor } from './program/editor';
import './program.css';

/**
 * Programs tab: #/program → the user's programs; #/program/new → create one;
 * #/program/<id> → its days, each startable as a workout; #/program/<id>/edit → edit or delete it.
 */
export async function programView(root: HTMLElement, [id, action]: string[]): Promise<void> {
  root.classList.add('program', 'stack');
  try {
    if (id === 'new') { root.append(await buildEditor(null)); return; }
    const program = id ? await db.programs.get(id) : undefined;
    if (!program) root.append(...(await buildList()));
    else if (action === 'edit') root.append(await buildEditor(program));
    else root.append(...(await buildDetail(program)));
  } catch (err) {
    console.error(err);
    root.replaceChildren(h('h1', {}, 'Programs'), h('div', { class: 'card empty' }, h('p', {}, 'Could not load programs.')));
  }
}

const start = (program: Program, day: ProgramDay) => safe(async () => {
  const skipped = await startProgramDay(program, day);
  if (skipped) toast('Skipped archived or deleted exercises');
  go('log');
});

const activeBanner = () =>
  h('a', { class: 'banner program-banner', href: '#/log' }, 'Workout in progress — tap to resume it before starting another');

async function buildList(): Promise<Node[]> {
  const [programs, active] = await Promise.all([db.programs.toArray(), getActiveWorkout()]);
  programs.sort((a, b) => a.createdAt - b.createdAt);
  const cards = await Promise.all(programs.map(async (p) => programCard(p, nextDay(p, await programHistory(p.id)), !!active)));
  return [
    h('h1', {}, 'Programs'),
    ...(active && cards.length ? [activeBanner()] : []),
    ...(cards.length ? cards : [h('p', { class: 'empty' }, 'No programs yet. Create one with your own days and exercises, then start a workout from it.')]),
    h('button', {
      type: 'button', class: `${cards.length ? 'btn-secondary' : ''} btn-block btn-lg`, onclick: () => go('program', 'new'),
    }, '+ New program'),
  ];
}

function programCard(program: Program, next: ProgramDay, hasActive: boolean): HTMLElement {
  return h('section', { class: 'card stack' },
    h('a', { class: 'program-card-link spread', href: `#/program/${program.id}` },
      h('div', { class: 'program-card-text' },
        h('h2', {}, program.name),
        h('p', { class: 'muted small' }, program.days.map((d) => d.name).join(' · '))),
      h('span', { class: 'muted', 'aria-hidden': 'true' }, '›')),
    h('button', {
      type: 'button', class: 'btn-go btn-block btn-lg', disabled: hasActive || next.exercises.length === 0, onclick: start(program, next),
    }, `Start ${next.name}`),
  );
}

async function buildDetail(program: Program): Promise<Node[]> {
  const [history, active, exercises] = await Promise.all([programHistory(program.id), getActiveWorkout(), db.exercises.toArray()]);
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const next = nextDay(program, history);
  const weekStart = startOfWeek();
  const doneThisWeek = new Set(history.filter((w) => w.startedAt >= weekStart).map((w) => w.programDay));
  const doneCount = program.days.filter((d) => doneThisWeek.has(d.key)).length;

  return [
    h('a', { class: 'program-back', href: '#/program' }, '← Programs'),
    h('div', { class: 'spread' },
      h('h1', {}, program.name),
      h('button', { type: 'button', class: 'btn-ghost', onclick: () => go('program', program.id, 'edit') }, 'Edit')),
    h('p', { class: 'muted small' }, `This week: ${doneCount} of ${program.days.length} day${program.days.length === 1 ? '' : 's'} done`),
    ...(active ? [activeBanner()] : []),
    ...program.days.map((d) => dayCard(program, d, byId, d === next, doneThisWeek.has(d.key), !!active)),
  ];
}

function dayCard(program: Program, day: ProgramDay, byId: Map<number, Exercise>, isNext: boolean, done: boolean, hasActive: boolean): HTMLElement {
  const count = day.exercises.length;
  return h('details', { class: `card program-day${isNext ? ' next' : ''}`, open: isNext },
    h('summary', { class: 'program-day-summary' },
      h('span', { class: 'program-day-title' }, day.name),
      isNext ? h('span', { class: 'program-badge' }, 'Up next') : null,
      done ? h('span', { class: 'program-badge done' }, 'Done this week') : null,
      h('span', { class: 'muted small program-day-count' }, `${count} exercise${count === 1 ? '' : 's'}`)),
    h('ol', { class: 'list program-ex-list' }, ...day.exercises.map((e) =>
      h('li', { class: 'spread program-ex' },
        h('span', { class: 'program-ex-name' }, byId.get(e.exerciseId)?.name ?? 'Unknown exercise'),
        h('span', { class: 'muted small program-ex-target' }, formatTarget(e)),
        demoButton(byId.get(e.exerciseId))))),
    h('button', {
      type: 'button', class: `${isNext ? 'btn-go' : 'btn-secondary'} btn-block btn-lg`, disabled: hasActive || count === 0, onclick: start(program, day),
    }, `Start ${day.name}`),
  );
}
