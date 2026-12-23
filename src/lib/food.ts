import { db, type Food, type FoodEntry, type FoodSession } from '../db';

/** Calories for `amount` g/ml of `food`, rounded to 0.1. */
export function caloriesFor(food: Pick<Food, 'kcal' | 'per'>, amount: number): number {
  return Math.round((food.kcal * amount / food.per) * 10) / 10;
}

/** Protein grams for `amount` g/ml of `food`, rounded to 0.1; undefined when the food has no protein value. */
export function proteinFor(food: Pick<Food, 'protein' | 'per'>, amount: number): number | undefined {
  return food.protein === undefined ? undefined : Math.round((food.protein * amount / food.per) * 10) / 10;
}

/** The open counter, if any. */
export async function getOpenSession(): Promise<FoodSession | undefined> {
  return db.foodSessions.orderBy('startedAt').reverse().filter((s) => s.endedAt === undefined).first();
}

export async function sessionEntries(sessionId: number): Promise<FoodEntry[]> {
  const entries = await db.foodEntries.where('sessionId').equals(sessionId).toArray();
  return entries.sort((a, b) => b.createdAt - a.createdAt);
}

export const totalKcal = (entries: FoodEntry[]) => entries.reduce((sum, e) => sum + e.kcal, 0);

/** Protein over the entries that have a protein value. */
export const totalProtein = (entries: FoodEntry[]) => entries.reduce((sum, e) => sum + (e.protein ?? 0), 0);

/** Logs `amount` of `food` to the open counter. */
export async function logFood(food: Food, amount: number): Promise<void> {
  await addEntry({
    foodId: food.id, name: food.name, amount, unit: food.unit, kcal: caloriesFor(food, amount), protein: proteinFor(food, amount),
  });
}

/** Logs something typed in directly to the open counter, without adding it to the foods. */
export async function logOneOff(name: string, kcal: number, protein?: number): Promise<void> {
  await addEntry({ name, kcal, protein });
}

/** Adds an entry to the open counter, opening one if needed. */
async function addEntry({ protein, ...fields }: Omit<FoodEntry, 'id' | 'sessionId' | 'createdAt'>): Promise<void> {
  await db.transaction('rw', db.foodSessions, db.foodEntries, async () => {
    const now = Date.now();
    const session = await getOpenSession();
    const sessionId = session?.id ?? await db.foodSessions.add({ startedAt: now } as FoodSession);
    const entry = { ...fields, sessionId, createdAt: now } as FoodEntry;
    if (protein !== undefined) entry.protein = protein;
    await db.foodEntries.add(entry);
  });
}

/** Closes the open counter; the next logged food starts a fresh one. Empty counters are discarded. */
export async function closeSession(): Promise<void> {
  await db.transaction('rw', db.foodSessions, db.foodEntries, async () => {
    const session = await getOpenSession();
    if (!session) return;
    if ((await db.foodEntries.where('sessionId').equals(session.id).count()) === 0) await db.foodSessions.delete(session.id);
    else await db.foodSessions.update(session.id, { endedAt: Date.now() });
  });
}

/** Closed counters with their totals, newest first. */
export async function pastSessions(limit: number): Promise<Array<{ session: FoodSession; kcal: number; protein: number; count: number }>> {
  const sessions = await db.foodSessions.orderBy('startedAt').reverse().filter((s) => s.endedAt !== undefined).limit(limit).toArray();
  return Promise.all(sessions.map(async (session) => {
    const entries = await db.foodEntries.where('sessionId').equals(session.id).toArray();
    return { session, kcal: totalKcal(entries), protein: totalProtein(entries), count: entries.length };
  }));
}
