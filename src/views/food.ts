import { scanBarcode } from '../components/barcode-scanner';
import { db, FOOD_CATEGORIES, type Food, type FoodCategory, type FoodUnit } from '../db';
import { h } from '../lib/dom';
import { caloriesFor, closeSession, getOpenSession, logFood, logOneOff, pastSessions, proteinFor, sessionEntries, totalKcal, totalProtein } from '../lib/food';
import { fmtNum, formatDate, formatTime } from '../lib/format';
import { fetchProduct } from '../lib/openfoodfacts';
import { getSettings, setSetting, type Settings } from '../lib/settings';
import { confirmDialog, openSheet, safe, toast } from '../lib/ui';
import './food.css';

const CATEGORY_LABELS: Record<FoodCategory, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snacks: 'Snacks' };

type SectionKey = FoodCategory | 'unsorted';
/** Expanded food sections. Kept outside the view so they stay open across re-renders and tab switches. */
const openSections = new Set<SectionKey>(['unsorted']);

/** Food tab: a running calorie total for the open counter, built from a lookup of foods. */
export async function foodView(root: HTMLElement): Promise<void> {
  root.append(await build(() => rerender(root)));
}

/** Re-renders in place, keeping the scroll position. */
async function rerender(root: HTMLElement): Promise<void> {
  const scrollY = window.scrollY;
  root.replaceChildren(await build(() => rerender(root)));
  window.scrollTo(0, scrollY);
}

const kcalText = (n: number) => `${Math.round(n).toLocaleString()} kcal`;
const proteinText = (n: number) => `${fmtNum(n, 1)} g protein`;

async function build(rerender: () => Promise<void>): Promise<HTMLElement> {
  const [foods, session, past, settings] = await Promise.all([db.foods.orderBy('name').toArray(), getOpenSession(), pastSessions(7), getSettings()]);
  const { kcalGoal, proteinGoal } = settings;
  const entries = session ? await sessionEntries(session.id) : [];
  const total = totalKcal(entries);
  const protein = totalProtein(entries);
  const noProtein = entries.filter((e) => e.protein === undefined).length;

  const newCounter = safe(async () => {
    if (entries.length > 0) {
      const ok = await confirmDialog(`Start a new counter? The current total (${kcalText(total)}, ${proteinText(protein)}) is kept under Previous counters.`, {
        confirmLabel: 'Start new counter',
      });
      if (!ok) return;
    }
    await closeSession();
    toast('New counter started');
    await rerender();
  });

  const removeEntry = (id: number) => safe(async () => {
    await db.foodEntries.delete(id);
    await rerender();
  });

  const totalCard = h('section', { class: 'card food-total' },
    h('div', { class: 'spread' },
      h('div', { class: 'food-total-label' }, 'Total'),
      h('button', { class: 'btn-ghost food-goals-btn', onclick: () => openGoalsSheet(settings, rerender) },
        kcalGoal === null && proteinGoal === null ? 'Set goals' : 'Edit goals'),
    ),
    h('div', { class: 'food-total-values' },
      totalStat('Calories', Math.round(total), kcalGoal, 'kcal'),
      totalStat('Protein', protein, proteinGoal, 'g protein', 'food-total-protein'),
    ),
    noProtein
      ? h('div', { class: 'muted small' }, `${noProtein} item${noProtein === 1 ? ' has' : 's have'} no protein value and ${noProtein === 1 ? 'is' : 'are'} not in the protein total.`)
      : null,
    h('div', { class: 'muted small' },
      session && entries.length
        ? `Since ${formatDate(session.startedAt)}, ${formatTime(session.startedAt)} · ${entries.length} item${entries.length === 1 ? '' : 's'}`
        : 'Nothing logged yet'),
    h('button', { class: 'btn-secondary btn-block', onclick: newCounter, disabled: entries.length === 0 }, 'Start new counter'),
  );

  const unsorted = foods.filter((f) => f.category === undefined);
  const foodSections = h('div', {},
    ...FOOD_CATEGORIES.map((c) => foodSection(c, CATEGORY_LABELS[c], foods.filter((f) => f.category === c), rerender)),
    unsorted.length ? foodSection('unsorted', 'Unsorted', unsorted, rerender) : null,
  );
  const newChips = h('div', { class: 'chips' },
    h('button', { class: 'chip food-chip-new', onclick: safe(() => scanFood(rerender)) }, 'Scan barcode'),
    h('button', { class: 'chip food-chip-new', onclick: () => openFoodEditor(null, rerender) }, '+ New food'),
    h('button', { class: 'chip food-chip-new', onclick: () => openOneOffSheet(rerender) }, '+ One-off'),
  );

  const eaten = entries.length
    ? h('ul', { class: 'list' }, ...entries.map((e) =>
        h('li', { class: 'food-entry' },
          h('div', { class: 'grow' },
            h('div', {}, e.name),
            h('div', { class: 'muted small' }, `${e.amount === undefined ? 'One-off' : `${fmtNum(e.amount)} ${e.unit}`} · ${formatTime(e.createdAt)}`),
          ),
          h('div', { class: 'food-entry-kcal' },
            h('strong', {}, kcalText(e.kcal)),
            h('div', { class: 'muted small' }, e.protein === undefined ? '— protein' : proteinText(e.protein)),
          ),
          h('button', { class: 'btn-icon', 'aria-label': `Remove ${e.name}`, onclick: removeEntry(e.id) }, '✕'),
        )))
    : h('p', { class: 'muted' }, 'Tap a food above to add what you ate.');

  return h('div', { class: 'food stack' },
    h('h1', {}, 'Food'),
    totalCard,
    h('section', { class: 'card stack' },
      h('h2', { class: 'food-h2' }, 'Add food'),
      foodSections,
      newChips,
      h('p', { class: 'muted small' }, 'Tap a food, enter how much you ate, and it is added to the total. Scan a barcode to look a product up on Open Food Facts and save it here. Edit a food or move it to another section from its sheet. Use One-off for something you don\'t want to keep in this list.'),
    ),
    h('section', { class: 'card stack' }, h('h2', { class: 'food-h2' }, 'Eaten'), eaten),
    past.length
      ? h('section', { class: 'card stack' },
          h('h2', { class: 'food-h2' }, 'Previous counters'),
          h('ul', { class: 'list' }, ...past.map(({ session: s, kcal, protein: p, count }) =>
            h('li', { class: 'spread' },
              h('div', {},
                h('div', {}, formatDate(s.startedAt)),
                h('div', { class: 'muted small' }, `${count} item${count === 1 ? '' : 's'}`),
              ),
              h('div', { class: 'food-entry-kcal' },
                h('strong', {}, kcalText(kcal)),
                h('div', { class: 'muted small' }, proteinText(p)),
              ),
            ))),
        )
      : null,
  );
}

/** An expandable section of the food list. */
function foodSection(key: SectionKey, label: string, foods: Food[], rerender: () => Promise<void>): HTMLElement {
  const details = h('details', {
    class: 'food-section', open: openSections.has(key),
    ontoggle: () => { if (details.open) openSections.add(key); else openSections.delete(key); },
  },
    h('summary', {}, h('span', { class: 'grow' }, label), h('span', { class: 'muted small' }, foods.length)),
    foods.length
      ? h('div', { class: 'chips' }, ...foods.map((f) => h('button', { class: 'chip', onclick: () => openAmountSheet(f, rerender) }, f.name)))
      : h('p', { class: 'muted small' }, 'No foods here yet. To move one here, tap it, then Edit food.'),
  );
  return details;
}

/** A running total; with a goal it reads "1,250 / 2,200 kcal" and has a thin progress bar under it. */
function totalStat(label: string, value: number, goal: number | null, unit: string, cls = ''): HTMLElement {
  const text = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 1 });
  const number = h('div', { class: `food-total-value ${cls}` },
    text(value), h('span', { class: 'food-total-unit' }, goal === null ? ` ${unit}` : ` / ${text(goal)} ${unit}`));
  if (goal === null) return number;
  const pct = Math.min(100, (value / goal) * 100);
  return h('div', { class: 'food-goal' },
    number,
    h('div', {
      class: 'food-goal-bar', role: 'progressbar', 'aria-label': `${label} goal`,
      'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(pct), 'aria-valuetext': `${text(value)} of ${text(goal)} ${unit}`,
    }, h('div', { style: `width: ${pct}%` })),
  );
}

/** Sets the daily calorie and protein goals; an empty field means no goal. */
function openGoalsSheet({ kcalGoal, proteinGoal }: Settings, rerender: () => Promise<void>): void {
  const field = (id: string, value: number | null) => h('input', {
    type: 'number', inputmode: 'decimal', min: 0, step: 'any', value: value === null ? '' : String(value), placeholder: 'No goal', id,
    onkeydown: (e: Event) => { if ((e as KeyboardEvent).key === 'Enter') save(); },
  });
  const kcal = field('goal-kcal', kcalGoal);
  const protein = field('goal-protein', proteinGoal);
  const error = h('p', { class: 'food-error', hidden: true }, 'Goals must be above 0. Leave a field empty for no goal.');

  /** null when empty, undefined when invalid. */
  const parse = (input: HTMLInputElement): number | null | undefined => {
    // A number input reports unparseable text as '', so check validity too.
    if (input.validity.badInput) return undefined;
    if (input.value.trim() === '') return null;
    const n = Number(input.value);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  };
  const save = safe(async () => {
    const k = parse(kcal);
    const p = parse(protein);
    if (k === undefined || p === undefined) { error.hidden = false; return; }
    await db.transaction('rw', db.settings, async () => {
      await setSetting('kcalGoal', k);
      await setSetting('proteinGoal', p);
    });
    close();
    toast('Goals saved');
    await rerender();
  });

  const close = openSheet(
    h('div', { class: 'stack' },
      h('div', { class: 'row' },
        h('div', { class: 'grow' }, h('label', { for: 'goal-kcal' }, 'Calories (kcal)'), kcal),
        h('div', { class: 'grow' }, h('label', { for: 'goal-protein' }, 'Protein (g)'), protein),
      ),
      error,
      h('button', { class: 'btn-block btn-lg', onclick: save }, 'Save'),
    ),
    { title: 'Daily goals' },
  );
  kcal.focus();
}

/** "350 kcal · 7 g protein per 100 g" */
const perText = (food: Food) =>
  `${fmtNum(food.kcal)} kcal${food.protein === undefined ? '' : ` · ${fmtNum(food.protein)} g protein`} per ${fmtNum(food.per)} ${food.unit}`;

/** Asks how much of `food` was eaten, previews the calories and protein and logs it. */
function openAmountSheet(food: Food, rerender: () => Promise<void>): void {
  const amount = h('input', {
    type: 'number', inputmode: 'decimal', min: 0, step: 'any', value: String(food.per), id: 'food-amount',
    oninput: () => update(),
  });
  const preview = h('div', { class: 'food-preview' });
  const addBtn: HTMLButtonElement = h('button', { class: 'btn-block btn-lg' }, 'Add');

  const parsed = () => {
    const n = Number(amount.value.replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const update = () => {
    const n = parsed();
    const p = n === null ? undefined : proteinFor(food, n);
    preview.textContent = n === null ? '—' : kcalText(caloriesFor(food, n)) + (p === undefined ? '' : ` · ${fmtNum(p, 1)} g`);
    addBtn.disabled = n === null;
  };

  const add = safe(async () => {
    const n = parsed();
    if (n === null) return;
    addBtn.disabled = true;
    await logFood(food, n);
    close();
    const p = proteinFor(food, n);
    toast(`Added ${food.name}: ${kcalText(caloriesFor(food, n))}${p === undefined ? '' : `, ${fmtNum(p, 1)} g protein`}`);
    await rerender();
  });
  addBtn.addEventListener('click', add);
  amount.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });

  const quick = h('div', { class: 'chips' }, ...[50, 100, 150, 200, 250].map((g) =>
    h('button', { class: 'chip', onclick: () => { amount.value = String(g); update(); } }, `${g}`)));

  const close = openSheet(
    h('div', { class: 'stack' },
      h('p', { class: 'muted' }, perText(food)),
      h('div', {}, h('label', { for: 'food-amount' }, `Amount (${food.unit})`), amount),
      quick,
      preview,
      addBtn,
      h('button', { class: 'btn-ghost btn-block', onclick: () => { close(); openFoodEditor(food, rerender); } }, 'Edit food'),
    ),
    { title: food.name },
  );
  update();
  amount.focus();
  amount.select();
}

/** The number in `input`, or null when it is empty or not a number. */
function num(input: HTMLInputElement): number | null {
  const n = Number(input.value.replace(',', '.'));
  return input.value.trim() !== '' && Number.isFinite(n) ? n : null;
}

/** Logs something typed in directly (e.g. a takeaway sandwich) without saving it as a food. */
function openOneOffSheet(rerender: () => Promise<void>): void {
  const onkeydown = (e: Event) => { if ((e as KeyboardEvent).key === 'Enter') add(); };
  const name = h('input', { type: 'text', maxlength: 60, autocomplete: 'off', placeholder: 'e.g. Subway sandwich', id: 'oneoff-name', onkeydown });
  const kcal = h('input', { type: 'number', inputmode: 'decimal', min: 0, step: 'any', id: 'oneoff-kcal', onkeydown });
  const protein = h('input', { type: 'number', inputmode: 'decimal', min: 0, step: 'any', placeholder: 'Optional', id: 'oneoff-protein', onkeydown });
  const error = h('p', { class: 'food-error', hidden: true });
  const showError = (msg: string) => { error.textContent = msg; error.hidden = false; };
  const addBtn: HTMLButtonElement = h('button', { class: 'btn-block btn-lg' }, 'Add');

  const add = safe(async () => {
    if (addBtn.disabled) return;
    const trimmed = name.value.trim().replace(/\s+/g, ' ');
    const k = num(kcal);
    const p = num(protein);
    if (!trimmed) return showError('Enter a name.');
    if (k === null || k < 0) return showError('Enter the calories.');
    // A number input reports unparseable text as '', so check validity too.
    if (protein.validity.badInput || (p !== null && p < 0)) return showError('Protein must be a number, or leave it empty.');
    addBtn.disabled = true;
    try {
      await logOneOff(trimmed, k, p ?? undefined);
    } catch (err) {
      addBtn.disabled = false;
      throw err;
    }
    close();
    toast(`Added ${trimmed}: ${kcalText(k)}${p === null ? '' : `, ${proteinText(p)}`}`);
    await rerender();
  });
  addBtn.addEventListener('click', add);

  const close = openSheet(
    h('div', { class: 'stack' },
      h('div', {}, h('label', { for: 'oneoff-name' }, 'What did you eat?'), name),
      h('div', { class: 'row food-per-row' },
        h('div', { class: 'grow' }, h('label', { for: 'oneoff-kcal' }, 'Calories (kcal)'), kcal),
        h('div', { class: 'grow' }, h('label', { for: 'oneoff-protein' }, 'Protein (g)'), protein),
      ),
      h('p', { class: 'muted small' }, 'Enter the totals for everything you ate. This is not saved to your foods.'),
      error,
      addBtn,
    ),
    { title: 'One-off food' },
  );
  name.focus();
}

/** Scans a barcode: a food saved with it before goes straight to the amount, otherwise it is looked up and offered as a new food. */
async function scanFood(rerender: () => Promise<void>): Promise<void> {
  const barcode = await scanBarcode();
  if (!barcode) return;
  const known = await db.foods.filter((f) => f.barcode === barcode).first();
  if (known) openAmountSheet(known, rerender);
  else lookUpFood(barcode, rerender);
}

/** Looks `barcode` up on Open Food Facts and opens the editor with the result. */
function lookUpFood(barcode: string, rerender: () => Promise<void>): void {
  const abort = new AbortController();
  const body = h('div', { class: 'stack' }, h('p', { class: 'muted', role: 'status' }, `Looking up ${barcode} on Open Food Facts…`));
  const close = openSheet(body, { title: 'Scan barcode', onClose: () => abort.abort() });
  const edit = (draft: Omit<FoodDraft, 'barcode'>) => {
    close();
    openFoodEditor(null, rerender, { ...draft, barcode });
  };

  fetchProduct(barcode, abort.signal).then((product) => {
    if (abort.signal.aborted) return;
    if (!product) return edit({ note: `${barcode} is not in Open Food Facts. Enter the values from the label and it is remembered for the next scan.` });
    const missing = [product.name ? '' : 'name', product.kcal === undefined ? 'calories' : '', product.protein === undefined ? 'protein' : ''].filter(Boolean);
    edit({
      ...product,
      note: missing.length
        ? `From Open Food Facts, which has no ${missing.join(' or ')} for this product. Add what's missing from the label.`
        : 'From Open Food Facts. Check the values against the label.',
    });
  }).catch((err: unknown) => {
    if (abort.signal.aborted) return;
    console.error(err);
    body.replaceChildren(
      h('p', { role: 'alert' }, navigator.onLine
        ? 'Could not reach Open Food Facts. Try again, or enter the food yourself.'
        : 'You are offline, so this product can\'t be looked up. Try again later, or enter the food yourself.'),
      h('button', { class: 'btn-block btn-lg', onclick: () => { close(); lookUpFood(barcode, rerender); } }, 'Try again'),
      h('button', { class: 'btn-secondary btn-block', onclick: () => edit({ note: `Barcode ${barcode} is saved with this food.` }) }, 'Enter it myself'),
    );
  });
}

/** Starting values for a new food that was scanned. */
interface FoodDraft extends Partial<Pick<Food, 'name' | 'kcal' | 'protein' | 'unit'>> {
  barcode: string;
  /** Shown above the fields. */
  note: string;
}

/** Add/edit sheet for a food in the lookup; `food` null adds a new one. After adding a scanned `draft` it asks for the amount eaten. */
function openFoodEditor(food: Food | null, rerender: () => Promise<void>, draft?: FoodDraft): void {
  const initial = food ?? draft;
  let unit: FoodUnit = initial?.unit ?? 'g';
  let category = food?.category;
  const name = h('input', { type: 'text', value: (initial?.name ?? '').slice(0, 60), maxlength: 60, autocomplete: 'off', id: 'food-name' });
  const kcal = h('input', { type: 'number', inputmode: 'decimal', min: 0, step: 'any', value: initial?.kcal === undefined ? '' : String(initial.kcal), id: 'food-kcal' });
  const protein = h('input', {
    type: 'number', inputmode: 'decimal', min: 0, step: 'any', value: initial?.protein === undefined ? '' : String(initial.protein),
    placeholder: 'Optional', id: 'food-protein',
  });
  const per = h('input', { type: 'number', inputmode: 'decimal', min: 0, step: 'any', value: String(food?.per ?? 100), id: 'food-per' });
  const error = h('p', { class: 'food-error', hidden: true });
  const showError = (msg: string) => { error.textContent = msg; error.hidden = false; };

  const unitRow = h('div', { class: 'chips' });
  const drawUnits = () => unitRow.replaceChildren(...(['g', 'ml'] as const).map((u) =>
    h('button', { class: `chip${u === unit ? ' active' : ''}`, 'aria-pressed': String(u === unit), onclick: () => { unit = u; drawUnits(); } }, u)));
  drawUnits();

  const categoryRow = h('div', { class: 'chips', role: 'group', 'aria-label': 'Section' });
  const drawCategories = () => categoryRow.replaceChildren(...[...FOOD_CATEGORIES, undefined].map((c) =>
    h('button', { class: `chip${c === category ? ' active' : ''}`, 'aria-pressed': String(c === category), onclick: () => { category = c; drawCategories(); } },
      c ? CATEGORY_LABELS[c] : 'Unsorted')));
  drawCategories();

  const save = async () => {
    const trimmed = name.value.trim().replace(/\s+/g, ' ');
    const k = num(kcal);
    const p = num(per);
    const pr = num(protein);
    if (!trimmed) return showError('Enter a name.');
    if (k === null || k < 0) return showError('Enter the calories.');
    if (protein.value.trim() !== '' && (pr === null || pr < 0)) return showError('Protein must be a number, or leave it empty.');
    if (p === null || p <= 0) return showError('Enter the amount the calories are for, e.g. 100.');
    const clash = (await db.foods.toArray()).find((f) => f.id !== food?.id && f.name.toLowerCase() === trimmed.toLowerCase());
    if (clash) return showError(`"${clash.name}" already exists.`);
    let addedId: number | undefined;
    try {
      // Clearing the protein or section removes the value (Dexie deletes a key updated to undefined).
      if (food) await db.foods.update(food.id, { name: trimmed, kcal: k, protein: pr ?? undefined, per: p, unit, category });
      else addedId = await db.foods.add({ name: trimmed, kcal: k, ...(pr === null ? {} : { protein: pr }), per: p, unit, ...(category ? { category } : {}), ...(draft ? { barcode: draft.barcode } : {}), createdAt: Date.now() } as Food);
    } catch (err) {
      return showError(`Could not save: ${err instanceof Error ? err.message : String(err)}`);
    }
    close();
    toast(food ? 'Food saved' : 'Food added');
    await rerender();
    const added = draft && addedId !== undefined ? await db.foods.get(addedId) : undefined;
    if (added) openAmountSheet(added, rerender);
  };

  const remove = safe(async () => {
    if (!food) return;
    if (!(await confirmDialog(`Delete "${food.name}" from your foods? Already logged entries keep their calories and protein.`, { confirmLabel: 'Delete', danger: true }))) return;
    await db.foods.delete(food.id);
    close();
    toast('Food deleted');
    await rerender();
  });

  const close = openSheet(
    h('div', { class: 'stack' },
      draft ? h('p', { class: 'muted small' }, draft.note) : null,
      h('div', {}, h('label', { for: 'food-name' }, 'Name'), name),
      h('div', { class: 'row food-per-row' },
        h('div', { class: 'grow' }, h('label', { for: 'food-kcal' }, 'Calories (kcal)'), kcal),
        h('div', { class: 'grow' }, h('label', { for: 'food-protein' }, 'Protein (g)'), protein),
      ),
      h('div', { class: 'row food-per-row' },
        h('div', { class: 'grow' }, h('label', { for: 'food-per' }, 'Per amount'), per),
        h('div', {}, h('label', {}, 'Unit'), unitRow),
      ),
      h('p', { class: 'muted small' }, 'Calories and protein are for this amount, e.g. per 100 g. Protein is optional.'),
      h('div', {}, h('label', {}, 'Section'), categoryRow),
      error,
      h('button', { class: 'btn-block btn-lg', onclick: () => void save() }, food ? 'Save' : 'Add food'),
      food ? h('button', { class: 'btn-danger btn-block', onclick: remove }, 'Delete food') : null,
    ),
    { title: food ? 'Edit food' : 'New food' },
  );
  if (!initial?.name) name.focus();
}
