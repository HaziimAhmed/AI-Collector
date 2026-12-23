// The project brief: its fields and its file format (docs/foundation/formats.md).
// This file only tidies and checks. It does not draw anything on the page.
// Nothing here has a default value: every project starts empty.

// In the order the page shows them. "area" is a large box.
export const FIELDS = [
  { id: 'offer', required: true, area: true },
  { id: 'productPlace' },
  { id: 'price', required: true },
  { id: 'buyerPlaces', required: true, area: true },
  { id: 'goal', required: true, area: true },
  { id: 'response', required: true },
  { id: 'languages', required: true },
  { id: 'budget' },
  { id: 'buyerKnowledge', area: true },
  { id: 'competitors', area: true },
  { id: 'limits', area: true },
  { id: 'businessName' },
];

export const MAX_LINE = 200; // letters in a small box
export const MAX_AREA = 2000; // letters in a large box

const TYPE = 'ai-collector-brief';
const VERSION = 1;

// Keeps only known fields, as text, without extra spaces or empty lines.
export function cleanBrief(raw) {
  const brief = {};
  for (const { id, area } of FIELDS) {
    const text = typeof raw?.[id] === 'string' ? raw[id] : '';
    brief[id] = text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .join(area ? '\n' : ' ')
      .slice(0, area ? MAX_AREA : MAX_LINE);
  }
  // Searching with the business name is allowed only if the box is ticked.
  brief.nameInSearch = raw?.nameInSearch === true || raw?.nameInSearch === 'on';
  return brief;
}

// The required fields that are still empty.
export function missingFields(brief) {
  return FIELDS.filter(({ id, required }) => required && !brief[id]).map(({ id }) => id);
}

export function isEmpty(brief) {
  return FIELDS.every(({ id }) => !brief[id]);
}

export function toFile(brief) {
  return JSON.stringify({ type: TYPE, version: VERSION, brief: cleanBrief(brief) }, null, 2);
}

// Returns the brief in a saved file, or null if it is not one.
export function fromFile(text) {
  try {
    const data = JSON.parse(text);
    if (data?.type !== TYPE || data.version !== VERSION || !data.brief) return null;
    return cleanBrief(data.brief);
  } catch {
    return null;
  }
}
