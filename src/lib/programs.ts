import { db, type Program, type ProgramDay, type ProgramExercise, type Workout } from '../db';
import { getActiveWorkout, startWorkout } from './workouts';

/** Unique id for programs and days. (crypto.randomUUID needs HTTPS, which the LAN dev server lacks.) */
export const newId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** "3 × 8–12", or "3 sets" without a rep target. */
export const formatTarget = (e: ProgramExercise): string =>
  e.reps ? `${e.sets} × ${e.reps}` : `${e.sets} set${e.sets === 1 ? '' : 's'}`;

/** Finished workouts of this program, newest first. */
export async function programHistory(programId: string): Promise<Workout[]> {
  return db.workouts.orderBy('startedAt').reverse()
    .filter((w) => w.programId === programId && w.endedAt !== undefined).toArray();
}

/** The day after the most recently finished one, wrapping around; the first day if none yet. */
export function nextDay(program: Program, history: Workout[]): ProgramDay {
  const lastKey = history[0]?.programDay;
  const i = program.days.findIndex((d) => d.key === lastKey);
  return program.days[(i + 1) % program.days.length];
}

/** Monday 00:00 local time of the current week. */
export function startOfWeek(now = new Date()): number {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

/**
 * Starts a workout pre-filled with a program day's exercises (unless one is already in progress).
 * Returns how many archived or deleted exercises were left out.
 */
export async function startProgramDay(program: Program, day: ProgramDay): Promise<number> {
  if (await getActiveWorkout()) return 0;
  const ids = day.exercises.map((e) => e.exerciseId);
  const found = await db.exercises.bulkGet(ids);
  const usable = ids.filter((_, i) => found[i] && !found[i].archived);
  await startWorkout(usable, `${program.name} · ${day.name}`, { programId: program.id, programDay: day.key });
  return ids.length - usable.length;
}

/** Targets for a program workout, keyed by exercise id. Empty for non-program workouts. */
export async function workoutTargets(w: Workout): Promise<Map<number, ProgramExercise>> {
  const program = w.programId ? await db.programs.get(w.programId) : undefined;
  const day = program?.days.find((d) => d.key === w.programDay);
  return new Map((day?.exercises ?? []).map((e) => [e.exerciseId, e]));
}
