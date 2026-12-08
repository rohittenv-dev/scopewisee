import type { Category } from './types';

export interface Rule {
  category: Category;
  title: string;
  pattern: RegExp;
}

const NUM = '(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten)';

// Facts that can be Confirmed when stated plainly
// Note: Timeline (Deadline/Duration) and Budget rules are handled by constraints.ts
export const FACT_RULES: Rule[] = [
  {
    category: 'Deliverable',
    title: 'Website',
    pattern: /\b(?:(?:build|create|make|design|need|want)\b[\w\s-]{0,35}?)?\bweb ?site\b/i,
  },
  { category: 'Deliverable', title: 'Landing page', pattern: /\blanding page\b/i },
  { category: 'Deliverable', title: 'Web app', pattern: /\bweb ?app\b/i },
  {
    category: 'Pages',
    title: 'Page count',
    pattern: new RegExp(`\\b${NUM}[\\s-]+pages?\\b`, 'i'),
  },
  {
    category: 'Pages',
    title: 'Named page',
    pattern: /\b(?:home|about|contact|pricing|services) page\b/i,
  },
  { category: 'Feature', title: 'Online payments', pattern: /\b(?:online )?payments?\b/i },
  { category: 'Feature', title: 'Contact form', pattern: /\bcontact form\b/i },
  { category: 'Feature', title: 'Login', pattern: /\b(?:log ?in|sign ?up)\b/i },
  { category: 'Feature', title: 'Blog', pattern: /\bblog\b/i },
  { category: 'Feature', title: 'Gallery', pattern: /\bgallery\b/i },
  { category: 'Feature', title: 'Booking', pattern: /\bbookings?\b/i },
  { category: 'Feature', title: 'Search', pattern: /\bsearch\b/i },
  {
    category: 'Content owner',
    title: 'Content responsibility',
    pattern:
      /\b(?:i|we|you)(?: will|'ll|’ll) (?:write|provide|send|supply|share)(?: (?:the|all|our|my))? (?:text|content|images|photos|copy)\b/i,
  },
  {
    category: 'Definition of done',
    title: 'Completion criteria',
    pattern: /\b(?:(?:done|finished|complete) when|acceptance criteria|definition of done)\b[^.!?\n]*/i,
  },
];

// Vague words are always Unclear — titles/categories are bound to vagueTermTranslator.ts
export const VAGUE_RULES: Rule[] = [
  {
    category: 'Style',
    title: 'Visual style',
    pattern: /\b(?:modern|simple|clean|professional|attractive|nice)\b/i,
  },
  {
    category: 'Timeline',
    title: 'Timeline',
    pattern: /\b(?:quickly|asap|soon|urgently|fast)\b/i,
  },
];

export const NEGATOR_BEFORE =
  /\b(?:no(?!\s+(?:just|only)\b)|not(?!\s+(?:just|only|sure|certain)\b)|without|never|neither|nor|exclude|excluding|omit|omitting|skip|skipping|(?:do\s+not|does\s+not|did\s+not|don['’]t|doesn['’]t|didn['’]t)(?!\s+(?:just|only)\b)|won['’]t|can['’]t|cannot|shouldn['’]t|should\s+not)\b/i;

export const NEGATOR_AFTER =
  /\b(?:(?:are|is)?\s*not (?:needed|required|necessary)|(?:isn['’]t|aren['’]t) (?:needed|required|necessary)|no longer needed|(?:is|are)\s+(?:out of scope|excluded|unnecessary))\b/i;

export const NOT_JUST =
  /\b(?:(?:do|does|did)\s+)?not\s+(?:just|only)\b|\b(?:don['’]t|doesn['’]t|didn['’]t)\s+(?:just|only)\b/i;

export const HEDGE =
  /\b(?:maybe|might|perhaps|possibly|probably|hopefully|if possible|later|not sure|could|may want|in the future|tentative(?:ly)?|optional(?:ly)?|nice to have|ideally|approx\.?|approximately|roughly)\b/i;

// A gap is Missing when none of its categories was found
export const GAPS: { title: string; category: Category; covers: Category[] }[] = [
  { title: 'Deliverable', category: 'Deliverable', covers: ['Deliverable'] },
  { title: 'Pages and features', category: 'Pages', covers: ['Pages', 'Feature'] },
  { title: 'Timeline', category: 'Timeline', covers: ['Timeline'] },
  { title: 'Budget', category: 'Budget', covers: ['Budget'] },
  { title: 'Content owner', category: 'Content owner', covers: ['Content owner'] },
  { title: 'Definition of done', category: 'Definition of done', covers: ['Definition of done'] },
];
