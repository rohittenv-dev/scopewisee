import { describe, it, expect } from 'vitest';
import { analyse } from './analyse';
import { detectDomains } from './domainDetector';
import { resolveRelationshipsAndSubsumption } from './relationshipResolver';
import { detectVagueTermForItem, getSuggestionsForItem } from '../lib/vagueTermTranslator';

import type { Item } from './types';

const find = (text: string, title: string) => analyse(text).find((i) => i.title === title);

function validateEvidenceIntegrity(text: string, item: Item): void {
  if (!item.evidence) return;
  const { start, end, quote, sentence } = item.evidence;
  if (!Number.isInteger(start) || !Number.isInteger(end)) {
    throw new Error(`Invalid non-integer offsets [${start}, ${end}] for item ${item.id}`);
  }
  if (start < 0 || end > text.length || end <= start) {
    throw new Error(`Out-of-bounds offsets [${start}, ${end}] for text length ${text.length}`);
  }
  const actualSlice = text.slice(start, end);
  if (actualSlice !== quote) {
    throw new Error(
      `Evidence mismatch for "${item.id}": slice "${actualSlice}" !== quote "${quote}" at [${start}, ${end}]`
    );
  }
  if (!sentence || !text.includes(sentence)) {
    throw new Error(`Sentence "${sentence}" not found in original input for item ${item.id}`);
  }
  if (!sentence.includes(quote)) {
    throw new Error(`Sentence "${sentence}" does not contain quote "${quote}" for item ${item.id}`);
  }
}

function assertExactEvidenceSlices(text: string) {
  const items = analyse(text);
  for (const item of items) {
    validateEvidenceIntegrity(text, item);
  }
  return items;
}

describe('analyse', () => {
  // Original baseline tests
  it('labels the sample request', () => {
    const text = 'Build a modern website quickly.';
    expect(find(text, 'Website')).toMatchObject({
      label: 'Confirmed',
      evidence: { quote: 'Build a modern website' },
    });
    expect(find(text, 'Visual style')?.label).toBe('Unclear');
    expect(find(text, 'Timeline')?.label).toBe('Unclear');
    const missing = analyse(text)
      .filter((i) => i.label === 'Missing')
      .map((i) => i.title);
    expect(missing).toEqual([
      'Pages and features',
      'Budget',
      'Content owner',
      'Definition of done',
    ]);
  });

  it('treats "no" as an exclusion', () => {
    expect(find('No online payments.', 'Excluded: Online payments')?.category).toBe('Exclusion');
    expect(find('No online payments.', 'Online payments')).toBeUndefined();
  });

  it('marks hedged items Unclear', () => {
    expect(find('Maybe add a blog later.', 'Blog')?.label).toBe('Unclear');
  });

  it('does not assume scope for "not just"', () => {
    expect(find('We do not just want a landing page.', 'Landing page')?.label).toBe('Unclear');
  });

  it('stops negation at a clause boundary', () => {
    expect(find('No login but add a contact form.', 'Contact form')?.category).toBe('Feature');
  });

  it('reads the sample client reply', () => {
    const text = 'Five pages. I will write the text. I need it by 20 January. No online payments.';
    for (const t of ['Page count', 'Content responsibility', 'Deadline', 'Excluded: Online payments']) {
      expect(find(text, t)?.label).toBe('Confirmed');
    }
  });

  it('quotes are exact slices of the input', () => {
    const text = 'Hi, we need a simple website, with a gallery.\nMaybe bookings.';
    assertExactEvidenceSlices(text);
  });

  // Essential test examples
  it('handles essential example 1: website, style, page count, exclusion, content owner', () => {
    const text = 'Build a modern website with five pages. No online payments. I will provide the images.';
    assertExactEvidenceSlices(text);

    expect(find(text, 'Website')?.label).toBe('Confirmed');
    expect(find(text, 'Visual style')?.label).toBe('Unclear');
    expect(find(text, 'Page count')?.label).toBe('Confirmed');
    expect(find(text, 'Excluded: Online payments')?.category).toBe('Exclusion');
    expect(find(text, 'Online payments')).toBeUndefined();
    expect(find(text, 'Content responsibility')?.label).toBe('Confirmed');
  });

  it('handles essential example 2: hedged booking vs confirmed contact form', () => {
    const text = 'Maybe add a booking system later, but we definitely need a contact form.';
    assertExactEvidenceSlices(text);

    const booking = find(text, 'Booking');
    expect(booking?.label).toBe('Unclear');
    expect(booking?.evidence?.quote).toBe('Maybe add a booking system later');

    const contactForm = find(text, 'Contact form');
    expect(contactForm?.label).toBe('Confirmed');
    expect(contactForm?.category).toBe('Feature');
  });

  it('handles essential example 3: excluded login with confirmed gallery and contact form', () => {
    const text = 'No login is needed. Add a gallery and a contact form.';
    assertExactEvidenceSlices(text);

    expect(find(text, 'Excluded: Login')?.category).toBe('Exclusion');
    expect(find(text, 'Login')).toBeUndefined();
    expect(find(text, 'Gallery')?.label).toBe('Confirmed');
    expect(find(text, 'Contact form')?.label).toBe('Confirmed');
  });

  it('handles essential example 4: confirmed website with uncertain payments', () => {
    const text = 'Build a website. We might add payments in the future.';
    assertExactEvidenceSlices(text);

    expect(find(text, 'Website')?.label).toBe('Confirmed');
    const payments = find(text, 'Online payments');
    expect(payments?.label).toBe('Unclear');
    expect(payments?.evidence?.quote).toBe('We might add payments in the future');
  });

  // Detailed requirement coverage
  it('detects positive features accurately', () => {
    const text =
      'We need a landing page with a contact form, blog, gallery, search, booking, and online payments.';
    assertExactEvidenceSlices(text);

    for (const title of [
      'Landing page',
      'Contact form',
      'Blog',
      'Gallery',
      'Search',
      'Booking',
      'Online payments',
    ]) {
      expect(find(text, title)?.label).toBe('Confirmed');
    }
  });

  it('detects negative features across varied sentence structures and preserves negative evidence', () => {
    const cases: { text: string; excludedTitle: string; expectedQuote: string }[] = [
      {
        text: 'No online payments are required.',
        excludedTitle: 'Excluded: Online payments',
        expectedQuote: 'No online payments are required',
      },
      {
        text: 'Payments are not required.',
        excludedTitle: 'Excluded: Online payments',
        expectedQuote: 'Payments are not required',
      },
      {
        text: 'We do not need a login system.',
        excludedTitle: 'Excluded: Login',
        expectedQuote: 'We do not need a login system',
      },
      {
        text: "Login isn't required for this site.",
        excludedTitle: 'Excluded: Login',
        expectedQuote: "Login isn't required for this site",
      },
      {
        text: "We won't need a blog.",
        excludedTitle: 'Excluded: Blog',
        expectedQuote: "We won't need a blog",
      },
      {
        text: 'Build a website without search.',
        excludedTitle: 'Excluded: Search',
        expectedQuote: 'Build a website without search',
      },
    ];

    for (const testCase of cases) {
      assertExactEvidenceSlices(testCase.text);
      const item = find(testCase.text, testCase.excludedTitle);
      expect(item?.category).toBe('Exclusion');
      expect(item?.evidence?.quote).toBe(testCase.expectedQuote);
    }
  });

  it('recognizes all uncertainty and hedging expressions as Unclear', () => {
    const hedges = [
      'Maybe add a blog.',
      'We might add a blog.',
      'Perhaps add a blog.',
      'Possibly include a blog.',
      'Add a blog if possible.',
      'Add a blog later.',
      'Not sure about a blog.',
      'We could include a blog.',
      'We may want a blog.',
    ];

    for (const text of hedges) {
      assertExactEvidenceSlices(text);
      const item = find(text, 'Blog');
      expect(item?.label).toBe('Unclear');
      expect(item?.evidence?.quote.length).toBeGreaterThan('blog'.length);
    }
  });

  it('keeps vague style and timeline terms Unclear', () => {
    const text =
      'Create a modern, simple, clean, professional, attractive, and nice website quickly, ASAP, soon, and urgently.';
    const items = assertExactEvidenceSlices(text);

    const styleItems = items.filter((i) => i.title === 'Visual style');
    expect(styleItems.length).toBeGreaterThanOrEqual(6);
    expect(styleItems.every((i) => i.label === 'Unclear')).toBe(true);

    const timelineItems = items.filter((i) => i.title === 'Timeline');
    expect(timelineItems.length).toBe(4);
    expect(timelineItems.every((i) => i.label === 'Unclear')).toBe(true);
  });

  it('preserves surrounding context for uncertain and multi-style phrases', () => {
    const loginText = 'We might add login later.';
    assertExactEvidenceSlices(loginText);
    expect(find(loginText, 'Login')?.evidence?.quote).toBe('We might add login later');

    const styleText = 'A modern and simple website.';
    const styleItems = assertExactEvidenceSlices(styleText);
    expect(styleItems.filter((i) => i.title === 'Visual style').map((i) => i.evidence?.quote)).toEqual([
      'modern',
      'simple',
    ]);
  });

  it('handles multiple requirements in one sentence and punctuation separators', () => {
    const text = 'Build a web app; add a home page, pricing page, contact form, and search.';
    const items = assertExactEvidenceSlices(text);

    expect(find(text, 'Web app')?.label).toBe('Confirmed');
    expect(items.filter((i) => i.title === 'Named page').map((i) => i.evidence?.quote)).toEqual([
      'home page',
      'pricing page',
    ]);
    expect(find(text, 'Contact form')?.label).toBe('Confirmed');
    expect(find(text, 'Search')?.label).toBe('Confirmed');
  });

  it('stops negation and uncertainty at clause and conjunction boundaries', () => {
    const text1 = 'Do not add payments, but include a contact form.';
    assertExactEvidenceSlices(text1);
    expect(find(text1, 'Excluded: Online payments')?.category).toBe('Exclusion');
    expect(find(text1, 'Contact form')?.label).toBe('Confirmed');

    const text2 = 'Maybe add a blog. We definitely need a gallery.';
    assertExactEvidenceSlices(text2);
    expect(find(text2, 'Blog')?.label).toBe('Unclear');
    expect(find(text2, 'Gallery')?.label).toBe('Confirmed');

    const text3 = 'We need a blog and maybe a gallery.';
    assertExactEvidenceSlices(text3);
    expect(find(text3, 'Blog')?.label).toBe('Confirmed');
    expect(find(text3, 'Gallery')?.label).toBe('Unclear');
  });

  it('generates Missing requirements only when absent and never duplicates them', () => {
    const sparse = 'Need a contact form.';
    const missingSparse = analyse(sparse).filter((i) => i.label === 'Missing');
    expect(missingSparse.map((i) => i.title)).toEqual([
      'Deliverable',
      'Timeline',
      'Budget',
      'Content owner',
      'Definition of done',
    ]);

    const withoutBudget =
      'Build a website with three pages. Launch within 4 weeks. I will write the text. Done when live on domain.';
    const missingWithoutBudget = assertExactEvidenceSlices(withoutBudget);
    expect(missingWithoutBudget.filter((i) => i.label === 'Missing').map((i) => i.title)).toEqual([
      'Budget',
    ]);

    const complete = `${withoutBudget} Budget is $5,000.`;
    const items = assertExactEvidenceSlices(complete);
    expect(items.filter((i) => i.label === 'Missing')).toEqual([]);

    const ids = items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('handles empty and whitespace-only input safely', () => {
    expect(analyse('')).toEqual([]);
    expect(analyse('   \n\t   ')).toEqual([]);
  });

  it('handles multi-line realistic client requests with mixed requirements', () => {
    const email = [
      'Hi team,',
      'We want to build a clean website with 6 pages (home page, services page, and contact page).',
      'Please include a contact form and gallery, however no online payments are needed.',
      'We might add a blog later.',
      "I'll provide the copy and images before March 15.",
      'Definition of done: all pages work on mobile and desktop.',
    ].join('\n');

    const items = assertExactEvidenceSlices(email);

    expect(find(email, 'Website')?.label).toBe('Confirmed');
    expect(find(email, 'Visual style')?.label).toBe('Unclear');
    expect(find(email, 'Page count')?.label).toBe('Confirmed');
    expect(find(email, 'Contact form')?.label).toBe('Confirmed');
    expect(find(email, 'Gallery')?.label).toBe('Confirmed');
    expect(find(email, 'Excluded: Online payments')?.category).toBe('Exclusion');
    expect(find(email, 'Blog')?.label).toBe('Unclear');
    expect(find(email, 'Content responsibility')?.label).toBe('Confirmed');
    expect(find(email, 'Deadline')?.label).toBe('Confirmed');
    expect(find(email, 'Completion criteria')?.label).toBe('Confirmed');
    expect(items.filter((i) => i.label === 'Missing').map((i) => i.title)).toEqual(['Budget']);

    const withBudget = `${email}\nOur budget is ₹40,000.`;
    const fullItems = assertExactEvidenceSlices(withBudget);
    expect(find(withBudget, 'Budget')?.label).toBe('Confirmed');
    expect(fullItems.filter((i) => i.label === 'Missing')).toEqual([]);
  });

  it('detects dates, deadlines, durations, content ownership, and definition of done', () => {
    const deadlineText = 'Need the landing page due on May 1st.';
    assertExactEvidenceSlices(deadlineText);
    expect(find(deadlineText, 'Deadline')?.label).toBe('Confirmed');

    const durationText = 'Deliver the web app within 6 weeks.';
    assertExactEvidenceSlices(durationText);
    expect(find(durationText, 'Duration')?.label).toBe('Confirmed');

    const contentText = 'You will share all copy and photos.';
    assertExactEvidenceSlices(contentText);
    expect(find(contentText, 'Content responsibility')?.label).toBe('Confirmed');

    const dodText = 'Acceptance criteria: contact form emails our team.';
    assertExactEvidenceSlices(dodText);
    expect(find(dodText, 'Completion criteria')?.label).toBe('Confirmed');
  });

  // Phase 1.1: Clause-scoped negation and uncertainty regression tests
  it('scopes negation to its clause when followed by "and add ..." or ", but ..."', () => {
    const text1 = 'No login and add a contact form.';
    assertExactEvidenceSlices(text1);
    expect(find(text1, 'Excluded: Login')?.category).toBe('Exclusion');
    expect(find(text1, 'Login')).toBeUndefined();
    expect(find(text1, 'Contact form')?.label).toBe('Confirmed');
    expect(find(text1, 'Contact form')?.category).toBe('Feature');

    const text2 = 'No online payments, but we need a gallery.';
    assertExactEvidenceSlices(text2);
    expect(find(text2, 'Excluded: Online payments')?.category).toBe('Exclusion');
    expect(find(text2, 'Online payments')).toBeUndefined();
    expect(find(text2, 'Gallery')?.label).toBe('Confirmed');
    expect(find(text2, 'Gallery')?.category).toBe('Feature');

    const text3 = 'No login, but add a contact form.';
    assertExactEvidenceSlices(text3);
    expect(find(text3, 'Excluded: Login')?.category).toBe('Exclusion');
    expect(find(text3, 'Contact form')?.label).toBe('Confirmed');

    const text4 = 'Do not include search, but include booking.';
    assertExactEvidenceSlices(text4);
    expect(find(text4, 'Excluded: Search')?.category).toBe('Exclusion');
    expect(find(text4, 'Booking')?.label).toBe('Confirmed');
  });

  it('excludes multiple items when each clause is negated', () => {
    const text = 'No payments and no login.';
    assertExactEvidenceSlices(text);
    expect(find(text, 'Excluded: Online payments')?.category).toBe('Exclusion');
    expect(find(text, 'Excluded: Login')?.category).toBe('Exclusion');
  });

  it('scopes uncertainty only to the clause or requirement it modifies', () => {
    const text1 = 'We need a blog and definitely a gallery.';
    assertExactEvidenceSlices(text1);
    expect(find(text1, 'Blog')?.label).toBe('Confirmed');
    expect(find(text1, 'Gallery')?.label).toBe('Confirmed');

    const text2 = 'We need a website and maybe a booking system.';
    assertExactEvidenceSlices(text2);
    expect(find(text2, 'Website')?.label).toBe('Confirmed');
    expect(find(text2, 'Booking')?.label).toBe('Unclear');

    const text3 = 'Maybe add a blog, but definitely include a gallery.';
    assertExactEvidenceSlices(text3);
    expect(find(text3, 'Blog')?.label).toBe('Unclear');
    expect(find(text3, 'Gallery')?.label).toBe('Confirmed');

    const text4 = 'Maybe add a blog and definitely include a gallery.';
    assertExactEvidenceSlices(text4);
    expect(find(text4, 'Blog')?.label).toBe('Unclear');
    expect(find(text4, 'Gallery')?.label).toBe('Confirmed');
  });

  it('preserves combined "and" phrases and scopes singular trailing negation', () => {
    const combined1 = 'Build a website for design and development with a gallery and a contact form.';
    assertExactEvidenceSlices(combined1);
    expect(find(combined1, 'Website')?.label).toBe('Confirmed');
    expect(find(combined1, 'Gallery')?.label).toBe('Confirmed');
    expect(find(combined1, 'Contact form')?.label).toBe('Confirmed');

    const combined2 = 'We need a gallery and search is not needed.';
    assertExactEvidenceSlices(combined2);
    expect(find(combined2, 'Gallery')?.label).toBe('Confirmed');
    expect(find(combined2, 'Excluded: Search')?.category).toBe('Exclusion');
  });

  // Engine 2.0 Phase 1: Parser, Budget, Timeline, and Exact Evidence Invariant Tests
  describe('Engine 2.0 Phase 1 — Parser resilience', () => {
    it('handles numbered lists (multiline and inline) without splitting item prefixes', () => {
      const multiline = [
        '1. Build a website.',
        '2. Add a home page and contact form.',
        '3. Budget is $5,000.',
        '4. Launch within 5 weeks.',
      ].join('\n');
      assertExactEvidenceSlices(multiline);
      expect(find(multiline, 'Website')?.label).toBe('Confirmed');
      expect(find(multiline, 'Named page')?.label).toBe('Confirmed');
      expect(find(multiline, 'Contact form')?.label).toBe('Confirmed');
      expect(find(multiline, 'Budget')?.label).toBe('Confirmed');
      expect(find(multiline, 'Duration')?.label).toBe('Confirmed');

      const inline = 'Scope: 1. Build a website 2. Add a blog 3. Budget is USD 2,000.';
      assertExactEvidenceSlices(inline);
      expect(find(inline, 'Website')?.label).toBe('Confirmed');
      expect(find(inline, 'Blog')?.label).toBe('Confirmed');
      expect(find(inline, 'Budget')?.label).toBe('Confirmed');
    });

    it('preserves decimals, comma-separated numbers, and currency expressions across splits', () => {
      const text =
        'Build a 2.0 web app with rating 4.5 display. Budget around 40,000 INR and gallery. Maybe blog.';
      const items = assertExactEvidenceSlices(text);
      const budget = items.find((i) => i.category === 'Budget');
      expect(budget?.label).toBe('Unclear');
      expect(budget?.evidence?.quote).toContain('40,000 INR');
      expect(find(text, 'Web app')?.label).toBe('Confirmed');
      expect(find(text, 'Gallery')?.label).toBe('Confirmed');
      expect(find(text, 'Blog')?.label).toBe('Unclear');
    });

    it('protects URLs, email addresses, abbreviations, and hyphenated words', () => {
      const text =
        'We want an e-commerce website (e.g., home page and search, i.e., core pages). Reference https://acme-shop.example.com/v2.0?page=1 or email client.lead@acme-corp.co.uk.';
      assertExactEvidenceSlices(text);
      const website = find(text, 'Website');
      expect(website?.label).toBe('Confirmed');
      expect(website?.evidence?.quote.toLowerCase()).toContain('e-commerce website');
      expect(find(text, 'Named page')?.label).toBe('Confirmed');
      expect(find(text, 'Search')?.label).toBe('Confirmed');
    });

    it('handles bullets, paragraphs, and multiple requirements in a single sentence', () => {
      const bulleted = [
        'Requirements:',
        '- Build a website with a home page, contact form, gallery, and booking',
        '* Budget is ₹40,000',
        '• Deliver in 30 days',
      ].join('\n');
      assertExactEvidenceSlices(bulleted);
      expect(find(bulleted, 'Website')?.label).toBe('Confirmed');
      expect(find(bulleted, 'Named page')?.label).toBe('Confirmed');
      expect(find(bulleted, 'Contact form')?.label).toBe('Confirmed');
      expect(find(bulleted, 'Gallery')?.label).toBe('Confirmed');
      expect(find(bulleted, 'Booking')?.label).toBe('Confirmed');
      expect(find(bulleted, 'Budget')?.label).toBe('Confirmed');
      expect(find(bulleted, 'Duration')?.label).toBe('Confirmed');
    });

    it('propagates list negation and cross-clause uncertainty without leaking across contrast boundaries', () => {
      const listNeg = 'No login, online payments, or a blog, but add a contact form.';
      assertExactEvidenceSlices(listNeg);
      expect(find(listNeg, 'Excluded: Login')?.category).toBe('Exclusion');
      expect(find(listNeg, 'Excluded: Online payments')?.category).toBe('Exclusion');
      expect(find(listNeg, 'Excluded: Blog')?.category).toBe('Exclusion');
      expect(find(listNeg, 'Contact form')?.label).toBe('Confirmed');

      const orTrailing = 'Login or online payments are not needed.';
      assertExactEvidenceSlices(orTrailing);
      expect(find(orTrailing, 'Excluded: Login')?.category).toBe('Exclusion');
      expect(find(orTrailing, 'Excluded: Online payments')?.category).toBe('Exclusion');

      const trailingBudget = 'Budget is ₹40,000, open to discussion depending on features.';
      assertExactEvidenceSlices(trailingBudget);
      const budget = find(trailingBudget, 'Budget');
      expect(budget?.label).toBe('Unclear');
      expect(budget?.evidence?.quote).toContain('open to discussion');
    });
  });

  describe('Engine 2.0 Phase 1 — Budget intelligence', () => {
    it('classifies firm budgets with identifiable currency as Confirmed', () => {
      const firmCases = [
        { text: 'Build a website. Budget is $5,000.', quote: '$5,000' },
        { text: 'Our budget is ₹40,000.', quote: '₹40,000' },
        { text: 'Approved budget: INR 50,000.', quote: 'INR 50,000' },
        { text: 'Budget is USD 2,000.', quote: 'USD 2,000' },
        { text: 'Budget is 50,000 INR.', quote: '50,000 INR' },
      ];

      for (const testCase of firmCases) {
        const items = assertExactEvidenceSlices(testCase.text);
        const budgets = items.filter((i) => i.category === 'Budget');
        expect(budgets).toHaveLength(1);
        expect(budgets[0].label).toBe('Confirmed');
        expect(budgets[0].evidence?.quote).toBe(testCase.quote);
        expect(items.some((i) => i.category === 'Budget' && i.label === 'Missing')).toBe(false);
      }
    });

    it('classifies amounts without currency as Unclear and never infers currency', () => {
      for (const text of ['Budget is 40,000.', 'My budget is 5000.', 'Budget is 25k.']) {
        const items = assertExactEvidenceSlices(text);
        const budgets = items.filter((i) => i.category === 'Budget');
        expect(budgets).toHaveLength(1);
        expect(budgets[0].label).toBe('Unclear');
        expect(budgets[0].note?.toLowerCase()).toContain('currency');
      }
    });

    it('classifies approximate, negotiable, flexible, range, and suggested budgets as Unclear', () => {
      const unclearCases = [
        'My budget is around ₹40k.',
        'Budget is roughly $5,000.',
        'Estimated budget is USD 3,000.',
        'Budget is negotiable.',
        'Budget is flexible.',
        'Budget is $2,000 - $3,000.',
        'Budget between 30,000 and 50,000 INR.',
        'Please suggest a suitable budget.',
        'Budget is $5,000, open to discussion depending on features.',
      ];

      for (const text of unclearCases) {
        const items = assertExactEvidenceSlices(text);
        const budgets = items.filter((i) => i.category === 'Budget');
        expect(budgets).toHaveLength(1);
        expect(budgets[0].label).toBe('Unclear');
        expect(items.some((i) => i.category === 'Budget' && i.label === 'Missing')).toBe(false);
      }
    });

    it('classifies explicit undecided/unfixed budget and absent budget as Missing without duplicates', () => {
      for (const text of [
        'Build a website. No fixed budget.',
        'Build a website. Budget has not been decided.',
      ]) {
        const items = assertExactEvidenceSlices(text);
        const budgets = items.filter((i) => i.category === 'Budget');
        expect(budgets).toHaveLength(1);
        expect(budgets[0].label).toBe('Missing');
        expect(budgets[0].evidence).toBeDefined();
      }

      const absent = 'Build a website with a contact form.';
      const absentItems = assertExactEvidenceSlices(absent);
      const absentBudgets = absentItems.filter((i) => i.category === 'Budget');
      expect(absentBudgets).toHaveLength(1);
      expect(absentBudgets[0].label).toBe('Missing');
      expect(absentBudgets[0].evidence).toBeUndefined();
    });

    it('never marks negated budget statements Confirmed and never produces both Missing and Unclear Budget', () => {
      for (const text of [
        'Budget is not $5,000.',
        'We cannot spend $5,000.',
        'No fixed budget, maybe around $5,000.',
      ]) {
        const items = assertExactEvidenceSlices(text);
        const budgets = items.filter((i) => i.category === 'Budget');
        expect(budgets.length).toBeGreaterThanOrEqual(1);
        expect(budgets.every((b) => b.label === 'Unclear')).toBe(true);
        expect(budgets.some((b) => b.label === 'Confirmed')).toBe(false);
        expect(budgets.some((b) => b.label === 'Missing')).toBe(false);
      }
    });

    it('does not create false-positive Budget items from non-monetary numbers', () => {
      const text = 'Build a website with 5 pages and rating 4.5 in 30 days.';
      const items = assertExactEvidenceSlices(text);
      const budgets = items.filter((i) => i.category === 'Budget');
      expect(budgets).toHaveLength(1);
      expect(budgets[0].label).toBe('Missing');
    });
  });

  describe('Engine 2.0 Phase 1 — Timeline intelligence', () => {
    it('classifies firm durations and calendar deadlines as Confirmed', () => {
      const firmTimelines: Array<{ text: string; expectedTitle: string }> = [
        { text: 'Launch within 5 weeks.', expectedTitle: 'Duration' },
        { text: 'Deliver in 30 days.', expectedTitle: 'Duration' },
        { text: 'We need it by 15 January.', expectedTitle: 'Deadline' },
        { text: 'Our deadline is March 10.', expectedTitle: 'Deadline' },
        { text: 'Deliver by 2026-03-10.', expectedTitle: 'Deadline' },
      ];

      for (const tc of firmTimelines) {
        const items = assertExactEvidenceSlices(tc.text);
        const match = items.find((i) => i.category === 'Timeline' && i.title === tc.expectedTitle);
        expect(match?.label).toBe('Confirmed');
        expect(items.some((i) => i.category === 'Timeline' && i.label === 'Missing')).toBe(false);
      }
    });

    it('classifies approximate, flexible, ASAP, no-strict-deadline, and negated/conditional timelines as Unclear', () => {
      const unclearTimelines = [
        'Launch in around 5 weeks.',
        'Timeline is approximately 2 months.',
        'Delivery within 3-4 weeks.',
        'The timeline is flexible.',
        'We need this ASAP.',
        'There is no strict deadline.',
        'No rush on launch.',
        'Deadline is not March 10.',
        'We cannot launch within 2 weeks.',
        'Launch by 15 January, if possible.',
        'Deliver within 5 weeks, flexible.',
        'Target delivery by Q2.',
      ];

      for (const text of unclearTimelines) {
        const items = assertExactEvidenceSlices(text);
        const timelineItems = items.filter((i) => i.category === 'Timeline');
        expect(timelineItems.length).toBeGreaterThanOrEqual(1);
        expect(timelineItems.every((t) => t.label === 'Unclear')).toBe(true);
        expect(timelineItems.some((t) => t.label === 'Missing')).toBe(false);
      }
    });

    it('avoids false-positive timeline triggers on modal verb "may"', () => {
      const text = 'Build a website. We may want a blog.';
      const items = assertExactEvidenceSlices(text);
      expect(items.find((i) => i.title === 'Deadline')).toBeUndefined();
      expect(items.find((i) => i.category === 'Timeline')?.label).toBe('Missing');
    });
  });

  describe('Engine 2.0 Phase 1 — Exact evidence offset invariant across complex inputs', () => {
    it('maintains input.slice(start, end) === quote on punctuation, lists, decimals, currency, URLs, and multiline emails', () => {
      const complexEmail = [
        'Hi team,',
        '1. Build an e-commerce website (v2.0, 4.5 rating) with home page, contact form, and gallery.',
        '2. See reference at https://shop.example.com/demo?v=1.2 or email owner@shop.co.uk (e.g., catalog layout).',
        '3. No login, online payments, or a blog.',
        '4. Budget is around ₹40,000, open to discussion depending on features.',
        '5. Deliver within 5 weeks, flexible; deadline is not March 10.',
        '- I will supply the photos and text.',
      ].join('\n');

      const items = assertExactEvidenceSlices(complexEmail);
      expect(items.some((i) => i.title === 'Website' && i.label === 'Confirmed')).toBe(true);
      expect(items.some((i) => i.title === 'Excluded: Login')).toBe(true);
      expect(items.some((i) => i.title === 'Excluded: Online payments')).toBe(true);
      expect(items.some((i) => i.title === 'Excluded: Blog')).toBe(true);
      expect(items.find((i) => i.category === 'Budget')?.label).toBe('Unclear');
      expect(items.find((i) => i.title === 'Duration')?.label).toBe('Unclear');
      expect(items.find((i) => i.title === 'Deadline')?.label).toBe('Unclear');
    });

    it('preserves exact UTF-16 offsets with CRLF line endings, emojis, and repeated terms without silent repair', () => {
      const crlfAndEmoji = [
        '🚀 Launch brief — Phase 1',
        '1. Build a website with a home page and a second home page variant.',
        '2. Budget is ₹40,000, negotiable.',
        '3. Deliver within 5 weeks.',
      ].join('\r\n');

      const items = assertExactEvidenceSlices(crlfAndEmoji);

      const pageItems = items.filter((i) => i.title === 'Named page');
      expect(pageItems).toHaveLength(2);
      expect(pageItems[0].evidence?.start).not.toBe(pageItems[1].evidence?.start);
      for (const pageItem of pageItems) {
        expect(pageItem.evidence?.quote).toBe('home page');
        expect(
          crlfAndEmoji.slice(pageItem.evidence!.start, pageItem.evidence!.end)
        ).toBe(pageItem.evidence?.quote);
      }

      const budget = items.find((i) => i.category === 'Budget')!;
      expect(budget.label).toBe('Unclear');
      expect(crlfAndEmoji.slice(budget.evidence!.start, budget.evidence!.end)).toBe(
        budget.evidence?.quote
      );
      expect(budget.evidence?.quote).toBe('Budget is ₹40,000, negotiable');
    });

    it('fails evidence validation immediately on quote or offset mismatches without modifying items', () => {
      const text = 'Build a website. Budget is $5,000.';
      const items = analyse(text);
      const budgetItem = items.find((i) => i.category === 'Budget')!;
      expect(budgetItem.evidence).toBeDefined();

      // Valid item passes without mutation
      expect(() => validateEvidenceIntegrity(text, budgetItem)).not.toThrow();

      // Quote mismatch fails validation
      const wrongQuoteItem: Item = {
        ...budgetItem,
        evidence: {
          ...budgetItem.evidence!,
          quote: '$5000',
        },
      };
      expect(() => validateEvidenceIntegrity(text, wrongQuoteItem)).toThrow(/Evidence mismatch/i);

      // Start offset mismatch fails validation
      const shiftedStartItem: Item = {
        ...budgetItem,
        evidence: {
          ...budgetItem.evidence!,
          start: budgetItem.evidence!.start + 1,
        },
      };
      expect(() => validateEvidenceIntegrity(text, shiftedStartItem)).toThrow(/Evidence mismatch/i);

      // End offset mismatch fails validation
      const shiftedEndItem: Item = {
        ...budgetItem,
        evidence: {
          ...budgetItem.evidence!,
          end: budgetItem.evidence!.end - 1,
        },
      };
      expect(() => validateEvidenceIntegrity(text, shiftedEndItem)).toThrow(/Evidence mismatch/i);

      // Out-of-bounds offset fails validation
      const outOfBoundsItem: Item = {
        ...budgetItem,
        evidence: {
          ...budgetItem.evidence!,
          end: text.length + 5,
        },
      };
      expect(() => validateEvidenceIntegrity(text, outOfBoundsItem)).toThrow(/Out-of-bounds/i);
    });
  });

  describe('Engine 2.0 Phase 2A — Section context, modality, and contradiction detection', () => {
    it('1. marks items in a multiline Optional section Unclear without classifying the heading', () => {
      const text = [
        'Build a website with a contact form.',
        'Optional:',
        '- Blog',
        '- Gallery',
      ].join('\n');
      const items = assertExactEvidenceSlices(text);

      expect(find(text, 'Website')?.label).toBe('Confirmed');
      expect(find(text, 'Contact form')?.label).toBe('Confirmed');

      const blog = find(text, 'Blog')!;
      const gallery = find(text, 'Gallery')!;
      expect(blog.label).toBe('Unclear');
      expect(blog.modality).toBe('unclear_section');
      expect(blog.note).toContain('Optional');
      expect(gallery.label).toBe('Unclear');
      expect(gallery.modality).toBe('unclear_section');

      expect(items.some((i) => i.evidence?.quote === 'Optional' || i.evidence?.quote === 'Optional:')).toBe(false);
    });

    it('2. marks items in a multiline Nice to have section Unclear', () => {
      const text = [
        'Build a web app with login.',
        'Nice to have:',
        '- Search',
        '- Booking',
      ].join('\n');
      assertExactEvidenceSlices(text);

      expect(find(text, 'Login')?.label).toBe('Confirmed');
      expect(find(text, 'Search')?.label).toBe('Unclear');
      expect(find(text, 'Search')?.modality).toBe('unclear_section');
      expect(find(text, 'Booking')?.label).toBe('Unclear');
      expect(find(text, 'Booking')?.note).toContain('Nice to have');
    });

    it('3. marks items in a multiline Phase 2 section Unclear without false Timeline triggers', () => {
      const text = [
        'Build a landing page.',
        'Phase 2:',
        '- Online payments',
        '- Search within 4 weeks',
      ].join('\n');
      const items = assertExactEvidenceSlices(text);

      expect(find(text, 'Landing page')?.label).toBe('Confirmed');
      const payments = find(text, 'Online payments')!;
      expect(payments.label).toBe('Unclear');
      expect(payments.modality).toBe('unclear_section');
      expect(payments.note).toContain('Phase 2');

      const duration = find(text, 'Duration')!;
      expect(duration.label).toBe('Unclear');
      expect(duration.modality).toBe('unclear_section');

      expect(items.some((i) => i.evidence?.quote.toLowerCase() === 'phase 2:')).toBe(false);
    });

    it('4. marks items in a multiline Out of scope section as Exclusion', () => {
      const text = [
        'Build a website.',
        'Out of scope:',
        '- Login',
        '- Online payments',
      ].join('\n');
      assertExactEvidenceSlices(text);

      const exLogin = find(text, 'Excluded: Login')!;
      const exPayments = find(text, 'Excluded: Online payments')!;
      expect(exLogin.category).toBe('Exclusion');
      expect(exLogin.label).toBe('Confirmed');
      expect(exLogin.modality).toBe('excluded');
      expect(exPayments.category).toBe('Exclusion');
      expect(exPayments.label).toBe('Confirmed');
      expect(exPayments.modality).toBe('excluded');
      expect(find(text, 'Login')).toBeUndefined();
      expect(find(text, 'Online payments')).toBeUndefined();
    });

    it('5. marks items in a multiline Not needed section as Exclusion', () => {
      const text = [
        'Build a website with a contact form.',
        'Not needed:',
        '- Blog',
        '- Gallery',
      ].join('\n');
      assertExactEvidenceSlices(text);

      expect(find(text, 'Contact form')?.label).toBe('Confirmed');
      expect(find(text, 'Excluded: Blog')?.category).toBe('Exclusion');
      expect(find(text, 'Excluded: Blog')?.modality).toBe('excluded');
      expect(find(text, 'Excluded: Gallery')?.category).toBe('Exclusion');
      expect(find(text, 'Excluded: Gallery')?.modality).toBe('excluded');
    });

    it('6. stops inheriting section context at a blank line and ignores non-bullet prose', () => {
      const text = [
        'Optional:',
        '- Blog',
        '',
        '- Contact form',
        'We definitely need online payments.',
      ].join('\n');
      assertExactEvidenceSlices(text);

      expect(find(text, 'Blog')?.label).toBe('Unclear');
      expect(find(text, 'Contact form')?.label).toBe('Confirmed');
      expect(find(text, 'Online payments')?.label).toBe('Confirmed');

      const unrelatedParagraph = [
        'Optional features may be discussed later.',
        '- Search',
        'Core Requirements:',
        '- Gallery',
      ].join('\n');
      assertExactEvidenceSlices(unrelatedParagraph);
      expect(find(unrelatedParagraph, 'Search')?.label).toBe('Confirmed');
      expect(find(unrelatedParagraph, 'Gallery')?.label).toBe('Confirmed');
    });

    it('7. switches section context at a new recognized header and clears on unrelated heading without blank line', () => {
      const text = [
        'Optional:',
        '- Blog',
        'Out of scope:',
        '- Login',
        'Required Features:',
        '- Contact form',
      ].join('\n');
      assertExactEvidenceSlices(text);

      expect(find(text, 'Blog')?.label).toBe('Unclear');
      expect(find(text, 'Blog')?.modality).toBe('unclear_section');

      expect(find(text, 'Excluded: Login')?.category).toBe('Exclusion');
      expect(find(text, 'Excluded: Login')?.modality).toBe('excluded');

      expect(find(text, 'Contact form')?.label).toBe('Confirmed');
      expect(find(text, 'Contact form')?.category).toBe('Feature');
    });

    it('8. detects contradictory feature inclusion and exclusion, preserves both items, and links conflictWithIds', () => {
      const text = 'The website must include online payments. Online payments are not required.';
      const items = assertExactEvidenceSlices(text);

      const positive = items.find((i) => i.category === 'Feature' && i.title === 'Online payments')!;
      const exclusion = items.find((i) => i.category === 'Exclusion' && i.title === 'Excluded: Online payments')!;

      expect(positive).toBeDefined();
      expect(exclusion).toBeDefined();

      expect(positive.label).toBe('Unclear');
      expect(exclusion.label).toBe('Unclear');
      expect(positive.modality).toBe('contradiction');
      expect(exclusion.modality).toBe('contradiction');

      expect(positive.title).toBe('Online payments');
      expect(exclusion.title).toBe('Excluded: Online payments');

      expect(positive.evidence?.quote).toBe('online payments');
      expect(exclusion.evidence?.quote).toBe('Online payments are not required');

      expect(positive.conflictWithIds).toEqual([exclusion.id]);
      expect(exclusion.conflictWithIds).toEqual([positive.id]);
      expect(positive.note?.toLowerCase()).toContain('contradict');
      expect(exclusion.note?.toLowerCase()).toContain('contradict');
    });

    it('9. detects contradictory page and deliverable requirements without false conflicts on distinct pages', () => {
      const pageConflictText = 'Include a home page. Home page is not required. Contact page is excluded.';
      const pageItems = assertExactEvidenceSlices(pageConflictText);

      const posHome = pageItems.find((i) => i.category === 'Pages' && i.title === 'Named page')!;
      const exHome = pageItems.find(
        (i) => i.category === 'Exclusion' && i.title === 'Excluded: Named page' && i.evidence?.quote.includes('Home page')
      )!;
      const exContact = pageItems.find(
        (i) => i.category === 'Exclusion' && i.title === 'Excluded: Named page' && i.evidence?.quote.includes('Contact page')
      )!;

      expect(posHome.label).toBe('Unclear');
      expect(exHome.label).toBe('Unclear');
      expect(posHome.conflictWithIds).toEqual([exHome.id]);
      expect(exHome.conflictWithIds).toEqual([posHome.id]);

      // Contact page was only excluded once, never contradicted
      expect(exContact.label).toBe('Confirmed');
      expect(exContact.conflictWithIds).toBeUndefined();

      const pageCountConflictText = 'Build a 5 page website. Actually make it 8 pages.';
      const pageCountItems = assertExactEvidenceSlices(pageCountConflictText).filter(
        (i) => i.title === 'Page count'
      );
      expect(pageCountItems).toHaveLength(2);
      expect(pageCountItems.every((i) => i.label === 'Unclear' && i.modality === 'contradiction')).toBe(true);
      expect(pageCountItems[0].conflictWithIds).toEqual([pageCountItems[1].id]);
      expect(pageCountItems[1].conflictWithIds).toEqual([pageCountItems[0].id]);

      const deliverableConflictText = ['We need a landing page.', 'Out of scope:', '- Landing page'].join('\n');
      const delItems = assertExactEvidenceSlices(deliverableConflictText);
      const posLanding = delItems.find((i) => i.category === 'Deliverable' && i.title === 'Landing page')!;
      const exLanding = delItems.find((i) => i.category === 'Exclusion' && i.title === 'Excluded: Landing page')!;
      expect(posLanding.label).toBe('Unclear');
      expect(exLanding.label).toBe('Unclear');
      expect(posLanding.conflictWithIds).toEqual([exLanding.id]);
      expect(exLanding.conflictWithIds).toEqual([posLanding.id]);
    });

    it('10. detects conflicting explicit budget values and preserves both quotes', () => {
      const text = 'Our approved budget is $5,000. Wait, later note says budget is $8,000.';
      const items = assertExactEvidenceSlices(text);
      const budgets = items.filter((i) => i.category === 'Budget');

      expect(budgets).toHaveLength(2);
      expect(budgets[0].label).toBe('Unclear');
      expect(budgets[1].label).toBe('Unclear');
      expect(budgets[0].modality).toBe('contradiction');
      expect(budgets[1].modality).toBe('contradiction');
      expect(budgets[0].evidence?.quote).toBe('$5,000');
      expect(budgets[1].evidence?.quote).toBe('$8,000');
      expect(budgets[0].conflictWithIds).toEqual([budgets[1].id]);
      expect(budgets[1].conflictWithIds).toEqual([budgets[0].id]);
      expect(budgets[0].note?.toLowerCase()).toContain('conflicting budget');
    });

    it('11. detects conflicting explicit deadline and duration values', () => {
      const deadlineText = 'We need launch by 15 January. Actually our deadline is 28 February.';
      const deadlineItems = assertExactEvidenceSlices(deadlineText).filter(
        (i) => i.title === 'Deadline'
      );
      expect(deadlineItems).toHaveLength(2);
      expect(deadlineItems.every((i) => i.label === 'Unclear' && i.modality === 'contradiction')).toBe(true);
      expect(deadlineItems[0].conflictWithIds).toEqual([deadlineItems[1].id]);
      expect(deadlineItems[1].conflictWithIds).toEqual([deadlineItems[0].id]);

      const durationText = 'Deliver within 4 weeks. Actually we need completion in 8 weeks.';
      const durationItems = assertExactEvidenceSlices(durationText).filter(
        (i) => i.title === 'Duration'
      );
      expect(durationItems).toHaveLength(2);
      expect(durationItems.every((i) => i.label === 'Unclear' && i.modality === 'contradiction')).toBe(true);
      expect(durationItems[0].conflictWithIds).toEqual([durationItems[1].id]);
      expect(durationItems[1].conflictWithIds).toEqual([durationItems[0].id]);
    });

    it('12. does not produce false conflicts for repeated consistent requirements or constraints', () => {
      const text = [
        'Build a website with a home page and online payments.',
        'To confirm, we need online payments and five pages.',
        'Budget is $5,000 (confirmed $5k).',
        'Deliver within 5 weeks by 15 January; reminder: launch by January 15 in 5 weeks, 5 pages total.',
      ].join('\n');
      const items = assertExactEvidenceSlices(text).filter((i) => i.label !== 'Missing');

      expect(items.some((i) => i.conflictWithIds && i.conflictWithIds.length > 0)).toBe(false);
      expect(items.some((i) => i.modality === 'contradiction')).toBe(false);
      expect(items.every((i) => i.label === 'Confirmed')).toBe(true);
    });

    it('13. handles positive reassertion after negation across contrasted and coordinated clauses', () => {
      const contrasted = 'Do not include a blog, but do include a gallery.';
      assertExactEvidenceSlices(contrasted);
      expect(find(contrasted, 'Excluded: Blog')?.category).toBe('Exclusion');
      expect(find(contrasted, 'Excluded: Blog')?.label).toBe('Confirmed');
      expect(find(contrasted, 'Gallery')?.category).toBe('Feature');
      expect(find(contrasted, 'Gallery')?.label).toBe('Confirmed');

      const coordinated = 'Do not include a blog and do include a gallery.';
      assertExactEvidenceSlices(coordinated);
      expect(find(coordinated, 'Excluded: Blog')?.category).toBe('Exclusion');
      expect(find(coordinated, 'Gallery')?.category).toBe('Feature');
      expect(find(coordinated, 'Gallery')?.label).toBe('Confirmed');

      const insteadCase = 'No search; instead add a contact form.';
      assertExactEvidenceSlices(insteadCase);
      expect(find(insteadCase, 'Excluded: Search')?.category).toBe('Exclusion');
      expect(find(insteadCase, 'Contact form')?.label).toBe('Confirmed');
    });

    it('14. scopes NOT JUST to its target requirement without tainting unrelated items', () => {
      const semicolonCase = 'The site is not just a landing page; it needs a full website.';
      assertExactEvidenceSlices(semicolonCase);
      const landing = find(semicolonCase, 'Landing page')!;
      const website = find(semicolonCase, 'Website')!;
      expect(landing.label).toBe('Unclear');
      expect(landing.modality).toBe('unclear_scope');
      expect(website.label).toBe('Confirmed');
      expect(website.modality).toBe('confirmed');

      const unsplitCase = 'We want a website not just a landing page, plus online payments and contact form.';
      assertExactEvidenceSlices(unsplitCase);
      expect(find(unsplitCase, 'Website')?.label).toBe('Confirmed');
      expect(find(unsplitCase, 'Landing page')?.label).toBe('Unclear');
      expect(find(unsplitCase, 'Online payments')?.label).toBe('Confirmed');
      expect(find(unsplitCase, 'Contact form')?.label).toBe('Confirmed');

      const contractedCase = "We don't just want a blog, we definitely need a gallery.";
      assertExactEvidenceSlices(contractedCase);
      expect(find(contractedCase, 'Blog')?.label).toBe('Unclear');
      expect(find(contractedCase, 'Blog')?.category).toBe('Feature');
      expect(find(contractedCase, 'Gallery')?.label).toBe('Confirmed');
    });

    it('15. preserves exact UTF-16 evidence slices across CRLF, emojis, URLs, multiline sections, and contradictions', () => {
      const complexInput = [
        '🚀 Launch Brief — Phase 1',
        'Build a website (ref: https://example.com/v1.5?tab=home) with online payments.',
        'Budget is $5,000. Delivery within 4 weeks.',
        'Optional:',
        '- 📱 Booking',
        '- Gallery',
        '',
        'Out of scope:',
        '- Online payments',
        '- Login',
        '',
        'The site is not just a landing page; it needs a contact form.',
        'Revised budget is $7,500.',
      ].join('\r\n');

      const items = assertExactEvidenceSlices(complexInput);
      expect(items.find((i) => i.title === 'Website')?.label).toBe('Confirmed');
      expect(items.find((i) => i.title === 'Booking')?.label).toBe('Unclear');
      expect(items.find((i) => i.title === 'Gallery')?.label).toBe('Unclear');
      expect(items.find((i) => i.title === 'Excluded: Login')?.category).toBe('Exclusion');
      expect(items.find((i) => i.title === 'Landing page')?.label).toBe('Unclear');
      expect(items.find((i) => i.title === 'Contact form')?.label).toBe('Confirmed');

      const paymentConflicts = items.filter((i) => i.title.includes('Online payments'));
      expect(paymentConflicts).toHaveLength(2);
      expect(paymentConflicts.every((i) => i.label === 'Unclear' && i.modality === 'contradiction')).toBe(true);

      const budgetConflicts = items.filter((i) => i.category === 'Budget');
      expect(budgetConflicts).toHaveLength(2);
      expect(budgetConflicts.every((i) => i.label === 'Unclear' && i.modality === 'contradiction')).toBe(true);
    });

    it('16. does not flag conflicts between approximate, negotiable, suggested, range, or optional-section budgets and a confirmed budget', () => {
      const approxVsConfirmed = 'Budget is around $4,000. Confirmed budget is $5,000.';
      const approxItems = assertExactEvidenceSlices(approxVsConfirmed).filter(
        (i) => i.category === 'Budget'
      );
      expect(approxItems).toHaveLength(2);
      expect(approxItems[0].label).toBe('Unclear');
      expect(approxItems[0].modality).toBe('unclear_hedged');
      expect(approxItems[0].evidence?.quote).toBe('Budget is around $4,000');
      expect(approxItems[0].note).toBe('Approximate or flexible budget — requires confirmation');
      expect(approxItems[0].conflictWithIds).toBeUndefined();
      expect(approxItems[1].label).toBe('Confirmed');
      expect(approxItems[1].modality).toBe('confirmed');
      expect(approxItems[1].evidence?.quote).toBe('$5,000');
      expect(approxItems[1].conflictWithIds).toBeUndefined();

      const negotiableVsConfirmed = 'Budget is negotiable. Approved budget is $5,000.';
      const negItems = assertExactEvidenceSlices(negotiableVsConfirmed).filter(
        (i) => i.category === 'Budget'
      );
      expect(negItems).toHaveLength(2);
      expect(negItems[0].label).toBe('Unclear');
      expect(negItems[0].modality).toBe('unclear_hedged');
      expect(negItems[0].conflictWithIds).toBeUndefined();
      expect(negItems[1].label).toBe('Confirmed');
      expect(negItems[1].conflictWithIds).toBeUndefined();

      const suggestedRangeAndOptional = [
        'We suggest a budget of $3,500.',
        'Estimated budget is $4,000 - $6,000.',
        'Phase 2:',
        '- Budget is $8,000',
        '',
        'Confirmed budget is $5,000.',
      ].join('\n');
      const mixedBudgets = assertExactEvidenceSlices(suggestedRangeAndOptional).filter(
        (i) => i.category === 'Budget'
      );
      expect(mixedBudgets).toHaveLength(4);
      expect(mixedBudgets.every((i) => !i.conflictWithIds?.length)).toBe(true);
      expect(mixedBudgets.every((i) => i.modality !== 'contradiction')).toBe(true);
      expect(mixedBudgets[0].label).toBe('Unclear');
      expect(mixedBudgets[0].modality).toBe('unclear_hedged');
      expect(mixedBudgets[1].label).toBe('Unclear');
      expect(mixedBudgets[1].modality).toBe('unclear_hedged');
      expect(mixedBudgets[2].label).toBe('Unclear');
      expect(mixedBudgets[2].modality).toBe('unclear_section');
      expect(mixedBudgets[2].note).toContain('Phase 2');
      expect(mixedBudgets[3].label).toBe('Confirmed');
      expect(mixedBudgets[3].evidence?.quote).toBe('$5,000');
    });

    it('17. does not flag conflicts between tentative, hedged, period-only, or optional-section timelines and a confirmed timeline', () => {
      const tentativeVsConfirmedDeadline =
        'Target deadline maybe 15 January. Confirmed deadline is 28 February.';
      const deadlineItems = assertExactEvidenceSlices(tentativeVsConfirmedDeadline).filter(
        (i) => i.category === 'Timeline' && i.title === 'Deadline'
      );
      expect(deadlineItems).toHaveLength(2);
      expect(deadlineItems[0].label).toBe('Unclear');
      expect(deadlineItems[0].modality).toBe('unclear_hedged');
      expect(deadlineItems[0].note).toBe('Tentative or flexible deadline — requires confirmation');
      expect(deadlineItems[0].conflictWithIds).toBeUndefined();
      expect(deadlineItems[1].label).toBe('Confirmed');
      expect(deadlineItems[1].modality).toBe('confirmed');
      expect(deadlineItems[1].evidence?.quote).toBe('deadline is 28 February');
      expect(deadlineItems[1].conflictWithIds).toBeUndefined();

      const periodAndOptionalVsConfirmed = [
        'Launch by Q2.',
        'Optional:',
        '- Deadline is 30 March',
        '',
        'Deliver by 15 February.',
      ].join('\n');
      const mixedDeadlines = assertExactEvidenceSlices(periodAndOptionalVsConfirmed).filter(
        (i) => i.category === 'Timeline' && i.title === 'Deadline'
      );
      expect(mixedDeadlines).toHaveLength(3);
      expect(mixedDeadlines.every((i) => !i.conflictWithIds?.length)).toBe(true);
      expect(mixedDeadlines[0].label).toBe('Unclear');
      expect(mixedDeadlines[1].label).toBe('Unclear');
      expect(mixedDeadlines[1].modality).toBe('unclear_section');
      expect(mixedDeadlines[2].label).toBe('Confirmed');

      const hedgedDurationVsConfirmed =
        'Duration 3-4 weeks. Around 6 weeks ideally. Confirmed delivery within 5 weeks.';
      const durationItems = assertExactEvidenceSlices(hedgedDurationVsConfirmed).filter(
        (i) => i.category === 'Timeline' && i.title === 'Duration'
      );
      expect(durationItems).toHaveLength(3);
      expect(durationItems.every((i) => !i.conflictWithIds?.length)).toBe(true);
      expect(durationItems[0].label).toBe('Unclear');
      expect(durationItems[1].label).toBe('Unclear');
      expect(durationItems[2].label).toBe('Confirmed');
    });

    it('18. treats consistent repeated values and non-matching negated constraints cleanly without false conflicts', () => {
      const consistentText = [
        'Budget is $5,000.',
        'Confirming again: budget is $5,000 and budget is not $8,000.',
        'Launch by 15 January in 5 weeks; deadline is January 15 and duration is 5 weeks.',
        'Not due by 28 February.',
      ].join('\n');
      const items = assertExactEvidenceSlices(consistentText);

      const confirmedBudgets = items.filter((i) => i.category === 'Budget' && i.label === 'Confirmed');
      const negatedBudget = items.find((i) => i.category === 'Budget' && i.modality === 'unclear_negated');
      expect(confirmedBudgets).toHaveLength(2);
      expect(negatedBudget).toBeDefined();
      expect(items.some((i) => (i.conflictWithIds?.length ?? 0) > 0)).toBe(false);
      expect(items.some((i) => i.modality === 'contradiction')).toBe(false);

      // Negated value matching the same firm value STILL flags a legitimate conflict
      const directBudgetNegation = 'Budget is $5,000. Budget is not $5,000.';
      const directConflictItems = assertExactEvidenceSlices(directBudgetNegation).filter(
        (i) => i.category === 'Budget'
      );
      expect(directConflictItems).toHaveLength(2);
      expect(directConflictItems.every((i) => i.modality === 'contradiction')).toBe(true);
      expect(directConflictItems[0].conflictWithIds).toEqual([directConflictItems[1].id]);
    });

    it('19. preserves all conflict explanations without overwriting when one requirement conflicts with multiple opposing statements', () => {
      const multiFeatureConflict = [
        'The website must include online payments.',
        'Online payments are not required.',
        'Out of scope:',
        '- Online payments',
      ].join('\n');
      const items = assertExactEvidenceSlices(multiFeatureConflict);

      const positive = items.find((i) => i.category === 'Feature' && i.title === 'Online payments')!;
      const exclusions = items.filter(
        (i) => i.category === 'Exclusion' && i.title === 'Excluded: Online payments'
      );

      expect(positive).toBeDefined();
      expect(exclusions).toHaveLength(2);
      expect(positive.label).toBe('Unclear');
      expect(positive.modality).toBe('contradiction');
      expect(positive.conflictWithIds).toEqual(exclusions.map((e) => e.id));
      expect(positive.note).toContain('Online payments are not required');
      expect(positive.note).toContain('Online payments');
      expect(positive.note?.split(';').map((s) => s.trim()).filter(Boolean)).toHaveLength(2);

      expect(exclusions[0].conflictWithIds).toEqual([positive.id]);
      expect(exclusions[1].conflictWithIds).toEqual([positive.id]);
    });

    it('20. preserves all conflict explanations and reciprocal links across three-way firm budget conflicts', () => {
      const threeWayBudget =
        'Confirmed budget is $5,000. Another email says budget is $8,000. Final note states budget is $10,000.';
      const budgets = assertExactEvidenceSlices(threeWayBudget).filter(
        (i) => i.category === 'Budget'
      );

      expect(budgets).toHaveLength(3);
      for (let i = 0; i < budgets.length; i++) {
        const expectedOthers = budgets.filter((_, idx) => idx !== i).map((b) => b.id);
        expect(budgets[i].label).toBe('Unclear');
        expect(budgets[i].modality).toBe('contradiction');
        expect(budgets[i].conflictWithIds).toEqual(expectedOthers);
        const noteParts = budgets[i].note?.split(';').map((s) => s.trim()).filter(Boolean) ?? [];
        expect(noteParts).toHaveLength(2);
        for (const other of budgets.filter((_, idx) => idx !== i)) {
          expect(budgets[i].note).toContain(other.evidence?.quote ?? '');
        }
      }
    });

    it('21. requires an identifiable currency on negated budgets before participating in contradiction detection', () => {
      const missingCurrencyNegation = 'Budget is not 5000. Confirmed budget is $5,000.';
      const noConflictBudgets = assertExactEvidenceSlices(missingCurrencyNegation).filter(
        (i) => i.category === 'Budget'
      );

      expect(noConflictBudgets).toHaveLength(2);
      expect(noConflictBudgets[0].label).toBe('Unclear');
      expect(noConflictBudgets[0].modality).toBe('unclear_negated');
      expect(noConflictBudgets[0].evidence?.quote).toBe('Budget is not 5000');
      expect(noConflictBudgets[0].note).toBe('Negated wording, please review');
      expect(noConflictBudgets[0].conflictWithIds).toBeUndefined();

      expect(noConflictBudgets[1].label).toBe('Confirmed');
      expect(noConflictBudgets[1].modality).toBe('confirmed');
      expect(noConflictBudgets[1].evidence?.quote).toBe('$5,000');
      expect(noConflictBudgets[1].conflictWithIds).toBeUndefined();

      const matchingCurrencyNegation = 'Budget is not INR 5000. Confirmed budget is INR 5,000.';
      const conflictBudgets = assertExactEvidenceSlices(matchingCurrencyNegation).filter(
        (i) => i.category === 'Budget'
      );

      expect(conflictBudgets).toHaveLength(2);
      expect(conflictBudgets[0].label).toBe('Unclear');
      expect(conflictBudgets[1].label).toBe('Unclear');
      expect(conflictBudgets[0].modality).toBe('contradiction');
      expect(conflictBudgets[1].modality).toBe('contradiction');
      expect(conflictBudgets[0].conflictWithIds).toEqual([conflictBudgets[1].id]);
      expect(conflictBudgets[1].conflictWithIds).toEqual([conflictBudgets[0].id]);
    });
  });

  describe('Engine 2.0 Phase 2B — Domain detector & domain-specific rules', () => {
    it('1. detects E-commerce and extracts all stated storefront, catalog, cart, checkout, registration, and order requirements', () => {
      const text = [
        'We want an e-commerce website with a homepage showcasing latest products.',
        'Include product pages with images, descriptions and prices, shopping cart and checkout functionality.',
        'Also add customer registration and login, inventory tracking, shipping options, and order confirmation emails.',
        'Budget around 40,000, open to discussion depending on features. Launch within 5 weeks.',
      ].join('\n');

      const detection = detectDomains(text);
      expect(detection.detectedDomainSet.has('ecommerce')).toBe(true);
      expect(detection.detectedDomainSet.has('mobile_app')).toBe(false);
      expect(detection.detectedDomainSet.has('ai_app')).toBe(false);

      const items = assertExactEvidenceSlices(text);
      for (const title of [
        'Website',
        'Homepage',
        'Product catalog',
        'Product pages',
        'Product details',
        'Shopping cart',
        'Checkout',
        'Customer registration',
        'Login',
        'Inventory management',
        'Shipping',
        'Order confirmation emails',
        'Duration',
      ]) {
        const item = items.find((i) => i.title === title);
        expect(item, `Missing expected item "${title}"`).toBeDefined();
        expect(item?.label).toBe('Confirmed');
      }

      const budget = items.find((i) => i.category === 'Budget');
      expect(budget?.label).toBe('Unclear');
    });

    it('2. detects Business / Corporate Website and distinguishes it from SaaS', () => {
      const corpText =
        'Build a corporate website with company information, our services overview, client testimonials, CMS, FAQ section, and a contact form.';
      const corpDetection = detectDomains(corpText);
      expect(corpDetection.detectedDomainSet.has('business_website')).toBe(true);
      expect(corpDetection.detectedDomainSet.has('saas')).toBe(false);

      const corpItems = assertExactEvidenceSlices(corpText);
      for (const title of [
        'Website',
        'Company information',
        'Services overview',
        'Testimonials',
        'CMS',
        'FAQ section',
        'Contact form',
      ]) {
        expect(corpItems.find((i) => i.title === title)?.label).toBe('Confirmed');
      }

      // Ordinary business website with pricing page and login must NOT trigger SaaS
      const ordinarySite =
        'We are a consulting agency and need a company website with a pricing page, login, about page, and contact form.';
      const ordinaryDetection = detectDomains(ordinarySite);
      expect(ordinaryDetection.detectedDomainSet.has('business_website')).toBe(true);
      expect(ordinaryDetection.detectedDomainSet.has('saas')).toBe(false);
    });

    it('3. detects SaaS Application and extracts subscription plans, billing, multi-tenancy, onboarding, and workspaces', () => {
      const saasText =
        'We need a multi-tenant SaaS application with subscription plans, recurring billing, self-serve onboarding, SSO authentication, and user workspaces.';
      const detection = detectDomains(saasText);
      expect(detection.detectedDomainSet.has('saas')).toBe(true);

      const items = assertExactEvidenceSlices(saasText);
      for (const title of [
        'SaaS application',
        'Multi-tenancy',
        'Subscription plans',
        'Billing',
        'User onboarding',
        'Authentication',
        'User workspace',
      ]) {
        const item = items.find((i) => i.title === title);
        expect(item?.label).toBe('Confirmed');
        expect(item?.domain).toBe('saas');
      }
    });

    it('4. detects Admin Dashboard and extracts analytics, charts, user management, permissions, and reports', () => {
      const adminText =
        'Create an admin dashboard with analytics, charts, user management, role-based permissions, audit logs, and exportable reports.';
      const detection = detectDomains(adminText);
      expect(detection.detectedDomainSet.has('admin_dashboard')).toBe(true);

      const items = assertExactEvidenceSlices(adminText);
      for (const title of [
        'Admin dashboard',
        'Analytics',
        'Charts & visualizations',
        'User management',
        'Permissions',
        'Audit logs',
        'Reports',
      ]) {
        expect(items.find((i) => i.title === title)?.label).toBe('Confirmed');
      }
    });

    it('5. detects Mobile Application and distinguishes responsive/mobile-friendly websites from native mobile apps', () => {
      const responsiveWebText =
        'Build a corporate website with mobile-friendly design, responsive layout, and clean mobile browser view.';
      const webDetection = detectDomains(responsiveWebText);
      expect(webDetection.detectedDomainSet.has('mobile_app')).toBe(false);
      expect(webDetection.detectedDomainSet.has('business_website')).toBe(true);
      const webItems = assertExactEvidenceSlices(responsiveWebText);
      expect(webItems.find((i) => i.title === 'Mobile app')).toBeUndefined();
      expect(webItems.find((i) => i.title === 'Responsive design')?.label).toBe('Confirmed');

      const mobileAppText =
        'Build a mobile app for Android and iOS with push notifications, biometric login, camera integration, and offline mode.';
      const mobileDetection = detectDomains(mobileAppText);
      expect(mobileDetection.detectedDomainSet.has('mobile_app')).toBe(true);
      const mobileItems = assertExactEvidenceSlices(mobileAppText);
      for (const title of [
        'Mobile app',
        'Android support',
        'iOS support',
        'Push notifications',
        'Device features',
      ]) {
        const item = mobileItems.find((i) => i.title === title);
        expect(item?.label).toBe('Confirmed');
        expect(item?.domain).toBe('mobile_app');
      }

      // Single "iOS app" does not emit a duplicate iOS support feature on the same span
      const iosOnly = assertExactEvidenceSlices('Build an iOS app with push notifications.');
      expect(iosOnly.filter((i) => i.title === 'Mobile app')).toHaveLength(1);
      expect(iosOnly.find((i) => i.title === 'iOS support')).toBeUndefined();
      expect(iosOnly.find((i) => i.title === 'Push notifications')?.label).toBe('Confirmed');
    });

    it('6. detects Booking / Appointment System and extracts availability, calendar, reservations, scheduling, cancellations, and reminders', () => {
      const bookingText =
        'We need an online booking system with availability calendar, appointment scheduling, table reservations, cancellations, and SMS reminders.';
      const detection = detectDomains(bookingText);
      expect(detection.detectedDomainSet.has('booking')).toBe(true);

      const items = assertExactEvidenceSlices(bookingText);
      expect(items.find((i) => i.title === 'Booking')?.label).toBe('Confirmed');
      expect(items.find((i) => i.title === 'Booking system')).toBeUndefined(); // not duplicated over Booking
      for (const title of [
        'Availability',
        'Reservations',
        'Scheduling',
        'Cancellations',
        'Reminders',
      ]) {
        expect(items.find((i) => i.title === title)?.label).toBe('Confirmed');
      }
      // Separate Google Calendar sync also extracts Calendar without duplicating availability calendar
      const withCalendarSync = assertExactEvidenceSlices(
        'Build an appointment system with Google Calendar sync and reminders.'
      );
      expect(withCalendarSync.find((i) => i.title === 'Booking system')?.label).toBe('Confirmed');
      expect(withCalendarSync.find((i) => i.title === 'Calendar')?.label).toBe('Confirmed');
    });

    it('7. detects CRM / ERP and extracts leads, customers, sales pipeline, employees, finance, and operations', () => {
      const crmText =
        'Build a CRM and ERP system with lead management, sales pipeline, customer records, employee management, finance module, and operations management.';
      const detection = detectDomains(crmText);
      expect(detection.detectedDomainSet.has('crm_erp')).toBe(true);

      const items = assertExactEvidenceSlices(crmText);
      for (const title of [
        'CRM / ERP system',
        'Lead management',
        'Sales pipeline',
        'Customer management',
        'Employee management',
        'Finance & invoicing',
        'Operations management',
      ]) {
        expect(items.find((i) => i.title === title)?.label).toBe('Confirmed');
      }
    });

    it('8. detects Portfolio Website and extracts project showcase, case studies, gallery, skills, resume, and testimonials', () => {
      const portfolioText =
        'Create a designer portfolio website with featured projects, case studies, work gallery, skills section, resume, and testimonials.';
      const detection = detectDomains(portfolioText);
      expect(detection.detectedDomainSet.has('portfolio')).toBe(true);

      const items = assertExactEvidenceSlices(portfolioText);
      expect(items.find((i) => i.title === 'Website')?.label).toBe('Confirmed');
      expect(items.find((i) => i.title === 'Portfolio website')).toBeUndefined(); // not duplicated with Website
      for (const title of [
        'Project showcase',
        'Case studies',
        'Gallery',
        'Skills section',
        'Resume / CV',
        'Testimonials',
      ]) {
        expect(items.find((i) => i.title === title)?.label).toBe('Confirmed');
      }
      expect(items.find((i) => i.title === 'Testimonials')?.domain).toBe('portfolio');
    });

    it('9. detects API / Backend System and extracts REST API, endpoints, authentication, database, webhooks, and integrations', () => {
      const apiText =
        'Build a REST API backend service with documented endpoints, JWT authentication, PostgreSQL database, webhooks, and third-party integrations.';
      const detection = detectDomains(apiText);
      expect(detection.detectedDomainSet.has('api_backend')).toBe(true);

      const items = assertExactEvidenceSlices(apiText);
      for (const title of [
        'API / Backend system',
        'API endpoints',
        'Authentication',
        'Database',
        'Webhooks',
        'Integrations',
      ]) {
        expect(items.find((i) => i.title === title)?.label).toBe('Confirmed');
      }
    });

    it('10. detects AI-powered Application and distinguishes AI features from ordinary automation', () => {
      const ordinaryAutomation =
        'We need a website with automated confirmation emails, scheduled reports, workflow automation, and a rule-based chatbot.';
      const autoDetection = detectDomains(ordinaryAutomation);
      expect(autoDetection.detectedDomainSet.has('ai_app')).toBe(false);
      const autoItems = assertExactEvidenceSlices(ordinaryAutomation);
      expect(autoItems.some((i) => i.domain === 'ai_app')).toBe(false);

      const aiText =
        'Build an AI-powered platform using an LLM, AI chatbot, AI-generated content, document understanding, semantic search, and AI recommendations.';
      const aiDetection = detectDomains(aiText);
      expect(aiDetection.detectedDomainSet.has('ai_app')).toBe(true);

      const aiItems = assertExactEvidenceSlices(aiText);
      for (const title of [
        'AI application',
        'LLM integration',
        'AI chatbot',
        'AI-generated content',
        'Document understanding',
        'Semantic search',
        'AI recommendations',
      ]) {
        const item = aiItems.find((i) => i.title === title);
        expect(item?.label).toBe('Confirmed');
        expect(item?.domain).toBe('ai_app');
      }
      // Generic Search is subsumed by Semantic search on the overlapping phrase
      expect(aiItems.find((i) => i.title === 'Search')).toBeUndefined();
    });

    it('11. supports mixed-domain project requests without forcing a single domain', () => {
      const mixedText = [
        'Build an e-commerce store with shopping cart, checkout, and mobile-friendly design.',
        'Include an admin dashboard to add products, manage orders, and view analytics.',
        'Also add a native iOS and Android mobile app with push notifications and an AI assistant for AI recommendations.',
      ].join('\n');

      const detection = detectDomains(mixedText);
      expect(detection.detectedDomainSet.has('ecommerce')).toBe(true);
      expect(detection.detectedDomainSet.has('admin_dashboard')).toBe(true);
      expect(detection.detectedDomainSet.has('mobile_app')).toBe(true);
      expect(detection.detectedDomainSet.has('ai_app')).toBe(true);

      const items = assertExactEvidenceSlices(mixedText);
      expect(items.find((i) => i.title === 'Shopping cart')?.domain).toBe('ecommerce');
      expect(items.find((i) => i.title === 'Admin dashboard')?.domain).toBe('admin_dashboard');
      expect(items.find((i) => i.title === 'Mobile app')?.domain).toBe('mobile_app');
      expect(items.find((i) => i.title === 'AI chatbot')?.domain).toBe('ai_app');
      expect(items.find((i) => i.title === 'Responsive design')?.label).toBe('Confirmed');
    });

    it('12. avoids forcing domains on ambiguous/generic requests and prevents false positives from generic keywords', () => {
      const ambiguous =
        'We need a modern tool for our business to simplify this project quickly. Live on custom domain within 4 weeks.';
      const ambiguousDetection = detectDomains(ambiguous);
      expect(ambiguousDetection.domains).toEqual([]);
      const ambiguousItems = assertExactEvidenceSlices(ambiguous);
      expect(ambiguousItems.every((i) => i.domain === undefined)).toBe(true);

      const genericIdioms =
        'Build a website with online payments in order to finish this project smoothly and book a call.';
      const genericDetection = detectDomains(genericIdioms);
      expect(genericDetection.domains).toEqual([]);
      const genericItems = assertExactEvidenceSlices(genericIdioms);
      expect(genericItems.find((i) => i.title === 'Order management')).toBeUndefined();
      expect(genericItems.find((i) => i.title === 'Project showcase')).toBeUndefined();
    });

    it('13. never turns domain detection into unstated requirements and preserves negated, excluded, optional, and contradictory domain items', () => {
      const text = [
        'Build an e-commerce store with a shopping cart.',
        'No checkout or push notifications.',
        'Maybe add AI recommendations later.',
        'Optional:',
        '- Webhooks',
        '- Semantic search',
        '',
        'Out of scope:',
        '- Admin dashboard',
        '- Shopping cart',
      ].join('\n');

      const detection = detectDomains(text);
      expect(detection.detectedDomainSet.has('ecommerce')).toBe(true);
      // Negated/excluded/optional-only mentions must not classify the project into excluded domains
      expect(detection.detectedDomainSet.has('admin_dashboard')).toBe(false);
      expect(detection.detectedDomainSet.has('mobile_app')).toBe(false);
      expect(detection.detectedDomainSet.has('api_backend')).toBe(false);

      const items = assertExactEvidenceSlices(text);

      // Unmentioned e-commerce capabilities like Shipping or Inventory must never be hallucinated
      expect(items.find((i) => i.title === 'Shipping')).toBeUndefined();
      expect(items.find((i) => i.title === 'Inventory management')).toBeUndefined();

      // Excluded items
      expect(items.find((i) => i.title === 'Excluded: Checkout')?.category).toBe('Exclusion');
      expect(items.find((i) => i.title === 'Excluded: Push notifications')?.category).toBe('Exclusion');
      expect(items.find((i) => i.title === 'Excluded: Admin dashboard')?.category).toBe('Exclusion');

      // Optional / hedged items remain Unclear
      const aiRecs = items.find((i) => i.title === 'AI recommendations');
      expect(aiRecs?.label).toBe('Unclear');
      expect(aiRecs?.modality).toBe('unclear_hedged');

      const webhooks = items.find((i) => i.title === 'Webhooks');
      expect(webhooks?.label).toBe('Unclear');
      expect(webhooks?.modality).toBe('unclear_section');

      const semSearch = items.find((i) => i.title === 'Semantic search');
      expect(semSearch?.label).toBe('Unclear');
      expect(semSearch?.modality).toBe('unclear_section');

      // Contradiction between positive Shopping cart and Out-of-scope Shopping cart preserves both
      const cartItems = items.filter((i) => i.title.includes('Shopping cart'));
      expect(cartItems).toHaveLength(2);
      expect(cartItems.every((i) => i.label === 'Unclear' && i.modality === 'contradiction')).toBe(true);
      expect(cartItems[0].conflictWithIds).toEqual([cartItems[1].id]);
      expect(cartItems[1].conflictWithIds).toEqual([cartItems[0].id]);
    });

    it('14. preserves exact UTF-16 offsets across emojis, CRLF, URLs, and dense single-sentence domain requirements without duplicates', () => {
      const dense = [
        '🛒 Store Brief (ref: https://shop.example.com/cart?v=1.5)',
        'Build an e-commerce website with homepage, product pages, shopping cart, checkout, customer registration, and order confirmation emails.',
        'Include an admin dashboard to add products and manage orders, plus a REST API with webhooks.',
      ].join('\r\n');

      const items = assertExactEvidenceSlices(dense);
      const titles = items.map((i) => i.title);
      // No duplicate deliverables/features on identical phrases
      expect(titles.filter((t) => t === 'Website')).toHaveLength(1);
      expect(titles.filter((t) => t === 'Homepage')).toHaveLength(1);
      expect(titles.filter((t) => t === 'Shopping cart')).toHaveLength(1);
      expect(titles.filter((t) => t === 'Checkout')).toHaveLength(1);
      expect(titles.filter((t) => t === 'Admin dashboard')).toHaveLength(1);
      expect(titles.filter((t) => t === 'API / Backend system')).toHaveLength(1);
      expect(titles.filter((t) => t === 'Webhooks')).toHaveLength(1);
    });

    it('15. extracts push notifications on a website without classifying it as a mobile app or assigning mobile_app domain metadata', () => {
      const text = 'Build a website with web push notifications and a contact form.';
      const detection = detectDomains(text);
      expect(detection.detectedDomainSet.has('mobile_app')).toBe(false);

      const items = assertExactEvidenceSlices(text);
      const push = items.find((i) => i.title === 'Push notifications');
      expect(push).toBeDefined();
      expect(push?.label).toBe('Confirmed');
      expect(push?.category).toBe('Feature');
      expect(push?.domain).toBeUndefined();
      expect(items.find((i) => i.title === 'Mobile app')).toBeUndefined();
    });

    it('16. does not classify a website as mobile_app or emit Android/iOS app support when Android/iOS appear in unrelated website contexts', () => {
      const browserCompat =
        'Build a corporate website compatible with Android and iOS browsers, including a services overview and contact form.';
      const compatDetection = detectDomains(browserCompat);
      expect(compatDetection.detectedDomainSet.has('mobile_app')).toBe(false);
      expect(compatDetection.detectedDomainSet.has('business_website')).toBe(true);

      const compatItems = assertExactEvidenceSlices(browserCompat);
      expect(compatItems.find((i) => i.title === 'Android support')).toBeUndefined();
      expect(compatItems.find((i) => i.title === 'iOS support')).toBeUndefined();
      expect(compatItems.find((i) => i.title === 'Mobile app')).toBeUndefined();

      const editorialMention =
        'Build a website with a blog covering Android and iOS news and tutorials.';
      const editorialDetection = detectDomains(editorialMention);
      expect(editorialDetection.detectedDomainSet.has('mobile_app')).toBe(false);

      const editorialItems = assertExactEvidenceSlices(editorialMention);
      expect(editorialItems.find((i) => i.title === 'Blog')?.label).toBe('Confirmed');
      expect(editorialItems.find((i) => i.title === 'Android support')).toBeUndefined();
      expect(editorialItems.find((i) => i.title === 'iOS support')).toBeUndefined();
    });

    it('17. extracts generic payment gateway, checkout, and reservations without assigning domain metadata when domain context is absent', () => {
      const genericPaymentAndCheckout =
        'Build a website with a Stripe payment gateway and checkout.';
      const ecomDetection = detectDomains(genericPaymentAndCheckout);
      expect(ecomDetection.detectedDomainSet.has('ecommerce')).toBe(false);

      const payItems = assertExactEvidenceSlices(genericPaymentAndCheckout);
      const gateway = payItems.find((i) => i.title === 'Payment gateway');
      const checkout = payItems.find((i) => i.title === 'Checkout');
      expect(gateway?.label).toBe('Confirmed');
      expect(gateway?.domain).toBeUndefined();
      expect(checkout?.label).toBe('Confirmed');
      expect(checkout?.domain).toBeUndefined();

      const genericReservation = 'Build a website with table reservations and a contact form.';
      const bookingDetection = detectDomains(genericReservation);
      expect(bookingDetection.detectedDomainSet.has('booking')).toBe(false);

      const resItems = assertExactEvidenceSlices(genericReservation);
      const reservations = resItems.find((i) => i.title === 'Reservations');
      expect(reservations?.label).toBe('Confirmed');
      expect(reservations?.domain).toBeUndefined();
    });

    it('18. preserves full domain metadata and extraction for confirmed E-commerce and Mobile Application requests', () => {
      const ecomText =
        'Build an e-commerce store with product catalog, Stripe payment gateway, and checkout.';
      const ecomDetection = detectDomains(ecomText);
      expect(ecomDetection.detectedDomainSet.has('ecommerce')).toBe(true);

      const ecomItems = assertExactEvidenceSlices(ecomText);
      expect(ecomItems.find((i) => i.title === 'Online store')?.domain).toBe('ecommerce');
      expect(ecomItems.find((i) => i.title === 'Product catalog')?.domain).toBe('ecommerce');
      expect(ecomItems.find((i) => i.title === 'Payment gateway')?.domain).toBe('ecommerce');
      expect(ecomItems.find((i) => i.title === 'Checkout')?.domain).toBe('ecommerce');

      const mobileText =
        'Build a native mobile app for Android and iOS with push notifications.';
      const mobileDetection = detectDomains(mobileText);
      expect(mobileDetection.detectedDomainSet.has('mobile_app')).toBe(true);

      const mobileItems = assertExactEvidenceSlices(mobileText);
      expect(mobileItems.find((i) => i.title === 'Mobile app')?.domain).toBe('mobile_app');
      expect(mobileItems.find((i) => i.title === 'Android support')?.domain).toBe('mobile_app');
      expect(mobileItems.find((i) => i.title === 'iOS support')?.domain).toBe('mobile_app');
      expect(mobileItems.find((i) => i.title === 'Push notifications')?.domain).toBe('mobile_app');
    });
  });

  describe('Engine 2.0 Phase 2C — Parent-child linking, Subsumption & Unknown-domain fallback', () => {
    function assertRelationshipAndSubsumptionIntegrity(items: Item[]) {
      const byId = new Map(items.map((i) => [i.id, i]));
      for (const item of items) {
        if (item.parentId) {
          const parent = byId.get(item.parentId);
          expect(parent, `Missing parentId "${item.parentId}" for "${item.id}"`).toBeDefined();
          expect(parent?.childIds).toContain(item.id);
        }
        if (item.childIds) {
          for (const cid of item.childIds) {
            expect(byId.get(cid)?.parentId).toBe(item.id);
          }
        }
        if (item.subsumedById) {
          const specific = byId.get(item.subsumedById);
          expect(specific, `Missing subsumedById "${item.subsumedById}" for "${item.id}"`).toBeDefined();
          expect(specific?.subsumesIds).toContain(item.id);
        }
        if (item.subsumesIds) {
          for (const gid of item.subsumesIds) {
            expect(byId.get(gid)?.subsumedById).toBe(item.id);
          }
        }
        // Check no parent-child cycles
        const seen = new Set<string>();
        let cur: Item | undefined = item;
        while (cur?.parentId) {
          expect(seen.has(cur.parentId), `Cycle detected at "${cur.id}"`).toBe(false);
          seen.add(cur.parentId);
          cur = byId.get(cur.parentId);
        }
      }
    }

    it('1. links Authentication to Login, Registration, and Password reset with reciprocal parentId/childIds', () => {
      const text =
        'We need user authentication with login, registration, and password reset.';
      const items = assertExactEvidenceSlices(text);
      assertRelationshipAndSubsumptionIntegrity(items);

      const auth = items.find((i) => i.title === 'Authentication')!;
      const login = items.find((i) => i.title === 'Login')!;
      const registration = items.find((i) => i.title === 'Registration')!;
      const pwReset = items.find((i) => i.title.toLowerCase() === 'password reset')!;

      expect(auth).toBeDefined();
      expect(login?.parentId).toBe(auth.id);
      expect(registration?.parentId).toBe(auth.id);
      expect(pwReset?.parentId).toBe(auth.id);
      expect(auth.childIds).toEqual(expect.arrayContaining([login.id, registration.id, pwReset.id]));
    });

    it('2. links domain deliverables (E-commerce, Admin dashboard, Booking, CRM/ERP, SaaS, API/Backend) to their child features', () => {
      const ecomText =
        'Build an online store with product catalog, shopping cart, checkout, and order management.';
      const ecomItems = assertExactEvidenceSlices(ecomText);
      assertRelationshipAndSubsumptionIntegrity(ecomItems);
      const store = ecomItems.find((i) => i.title === 'Online store')!;
      for (const childTitle of ['Product catalog', 'Shopping cart', 'Checkout', 'Order management']) {
        const child = ecomItems.find((i) => i.title === childTitle)!;
        expect(child?.parentId).toBe(store.id);
      }

      const adminText =
        'Create an admin dashboard with user management, analytics, and reports.';
      const adminItems = assertExactEvidenceSlices(adminText);
      assertRelationshipAndSubsumptionIntegrity(adminItems);
      const admin = adminItems.find((i) => i.title === 'Admin dashboard')!;
      for (const childTitle of ['User management', 'Analytics', 'Reports']) {
        expect(adminItems.find((i) => i.title === childTitle)?.parentId).toBe(admin.id);
      }

      const bookingText =
        'Build a booking system with availability, appointment scheduling, reservations, and cancellations.';
      const bookingItems = assertExactEvidenceSlices(bookingText);
      assertRelationshipAndSubsumptionIntegrity(bookingItems);
      const booking = bookingItems.find((i) => i.title === 'Booking system' || i.title === 'Booking')!;
      for (const childTitle of ['Availability', 'Scheduling', 'Reservations', 'Cancellations']) {
        expect(bookingItems.find((i) => i.title === childTitle)?.parentId).toBe(booking.id);
      }

      const crmText =
        'Build a CRM / ERP system with lead management, customer management, and sales pipeline.';
      const crmItems = assertExactEvidenceSlices(crmText);
      assertRelationshipAndSubsumptionIntegrity(crmItems);
      const crm = crmItems.find((i) => i.title === 'CRM / ERP system')!;
      for (const childTitle of ['Lead management', 'Customer management', 'Sales pipeline']) {
        expect(crmItems.find((i) => i.title === childTitle)?.parentId).toBe(crm.id);
      }

      const saasText =
        'We need a SaaS application with subscription plans, billing, and user workspaces.';
      const saasItems = assertExactEvidenceSlices(saasText);
      assertRelationshipAndSubsumptionIntegrity(saasItems);
      const saas = saasItems.find((i) => i.title === 'SaaS application')!;
      for (const childTitle of ['Subscription plans', 'Billing', 'User workspace']) {
        expect(saasItems.find((i) => i.title === childTitle)?.parentId).toBe(saas.id);
      }

      const apiText =
        'Build a REST API backend service with documented endpoints, webhooks, and JWT authentication.';
      const apiItems = assertExactEvidenceSlices(apiText);
      assertRelationshipAndSubsumptionIntegrity(apiItems);
      const api = apiItems.find((i) => i.title === 'API / Backend system')!;
      for (const childTitle of ['API endpoints', 'Webhooks', 'Authentication']) {
        expect(apiItems.find((i) => i.title === childTitle)?.parentId).toBe(api.id);
      }
    });

    it('3. links unknown-domain deliverable to same-sentence sub-capabilities without creating synthetic parents when absent', () => {
      const telehealthText =
        'Build a telehealth portal with video consultations, e-prescriptions, and HIPAA compliance.';
      const teleItems = assertExactEvidenceSlices(telehealthText);
      assertRelationshipAndSubsumptionIntegrity(teleItems);

      const portal = teleItems.find((i) => i.title === 'Telehealth portal')!;
      const video = teleItems.find((i) => i.title.toLowerCase() === 'video consultations')!;
      const rx = teleItems.find((i) => i.title.toLowerCase() === 'e-prescriptions')!;
      const hipaa = teleItems.find((i) => i.title === 'HIPAA compliance')!;

      expect(portal?.domain).toBeUndefined();
      expect(video?.parentId).toBe(portal.id);
      expect(rx?.parentId).toBe(portal.id);
      expect(hipaa?.parentId).toBe(portal.id);

      // Missing parent: only login and password reset stated -> no synthetic Authentication item created
      const childrenOnlyText = 'Add login and password reset.';
      const childrenOnlyItems = assertExactEvidenceSlices(childrenOnlyText);
      assertRelationshipAndSubsumptionIntegrity(childrenOnlyItems);
      expect(childrenOnlyItems.find((i) => i.title === 'Authentication')).toBeUndefined();
      expect(childrenOnlyItems.find((i) => i.title === 'Login')?.parentId).toBeUndefined();
      expect(
        childrenOnlyItems.find((i) => i.title.toLowerCase() === 'password reset')?.parentId
      ).toBeUndefined();
    });

    it('4. prevents parent-child linking across unrelated/standalone contexts, exclusions, contradictions, and circular chains', () => {
      const standaloneText =
        'Build a booking system. Unrelated: reminders are for a separate internal calendar tool.';
      const standaloneItems = assertExactEvidenceSlices(standaloneText);
      assertRelationshipAndSubsumptionIntegrity(standaloneItems);
      expect(standaloneItems.find((i) => i.title === 'Reminders')?.parentId).toBeUndefined();

      const excludedChildText =
        'Build an online store with shopping cart.\nOut of scope:\n- Checkout';
      const excludedItems = assertExactEvidenceSlices(excludedChildText);
      assertRelationshipAndSubsumptionIntegrity(excludedItems);
      const store = excludedItems.find((i) => i.title === 'Online store')!;
      const excludedCheckout = excludedItems.find((i) => i.title === 'Excluded: Checkout')!;
      expect(excludedCheckout.parentId).toBeUndefined();
      expect(store.childIds).not.toContain(excludedCheckout.id);

      // Direct cycle guard check on resolveRelationshipsAndSubsumption
      const circularSafe = resolveRelationshipsAndSubsumption([
        {
          id: 'Authentication-0',
          category: 'Feature',
          label: 'Confirmed',
          title: 'Authentication',
          modality: 'confirmed',
          parentId: 'Login-10',
          evidence: {
            quote: 'Authentication',
            start: 0,
            end: 14,
            sentence: 'Authentication and login.',
          },
        },
        {
          id: 'Login-10',
          category: 'Feature',
          label: 'Confirmed',
          title: 'Login',
          modality: 'confirmed',
          evidence: {
            quote: 'login',
            start: 19,
            end: 24,
            sentence: 'Authentication and login.',
          },
        },
      ]);
      assertRelationshipAndSubsumptionIntegrity(circularSafe);
    });

    it('5. marks same-scope generic requirements as subsumed by strictly more specific requirements without deleting any items', () => {
      const searchText =
        'We need product search. Specifically, advanced product search with filters.';
      const searchItems = assertExactEvidenceSlices(searchText);
      assertRelationshipAndSubsumptionIntegrity(searchItems);

      const genericSearch = searchItems.find((i) => i.title === 'Product search')!;
      const advancedSearch = searchItems.find(
        (i) => i.title.toLowerCase() === 'advanced product search with filters'
      )!;
      expect(genericSearch).toBeDefined();
      expect(advancedSearch).toBeDefined();
      expect(genericSearch.subsumedById).toBe(advancedSearch.id);
      expect(advancedSearch.subsumesIds).toContain(genericSearch.id);

      const dashboardText =
        'We need a dashboard. Specifically, build an admin dashboard with analytics and reports.';
      const dashItems = assertExactEvidenceSlices(dashboardText);
      assertRelationshipAndSubsumptionIntegrity(dashItems);

      const genericDash = dashItems.find((i) => i.title === 'Dashboard')!;
      const adminDash = dashItems.find((i) => i.title === 'Admin dashboard')!;
      expect(genericDash).toBeDefined();
      expect(adminDash).toBeDefined();
      expect(genericDash.subsumedById).toBe(adminDash.id);
      expect(adminDash.subsumesIds).toContain(genericDash.id);
      // Analytics and Reports remain parent-child of Admin dashboard, NOT subsumed
      const analytics = dashItems.find((i) => i.title === 'Analytics')!;
      expect(analytics.parentId).toBe(adminDash.id);
      expect(analytics.subsumedById).toBeUndefined();

      const authText =
        'We need authentication. User authentication with login and password reset is required.';
      const authItems = assertExactEvidenceSlices(authText);
      assertRelationshipAndSubsumptionIntegrity(authItems);
      const authMatches = authItems.filter((i) => i.title === 'Authentication');
      expect(authMatches).toHaveLength(2);
      expect(authMatches[0].subsumedById).toBe(authMatches[1].id);
      expect(authMatches[1].subsumesIds).toContain(authMatches[0].id);
    });

    it('6. never subsumes across different actors, platforms, channels, phases, entities, modalities, or contradictions', () => {
      const differentActors =
        'Build a customer dashboard for buyers. Also build an admin dashboard for staff.';
      const actorItems = assertExactEvidenceSlices(differentActors);
      assertRelationshipAndSubsumptionIntegrity(actorItems);
      expect(actorItems.find((i) => i.title === 'Dashboard')?.subsumedById).toBeUndefined();

      const differentEntities = 'We need product search and order search.';
      const entityItems = assertExactEvidenceSlices(differentEntities);
      assertRelationshipAndSubsumptionIntegrity(entityItems);
      for (const item of entityItems) {
        expect(item.subsumedById).toBeUndefined();
      }

      const differentPhases =
        'Phase 1 includes product search. Phase 2 includes advanced product search with filters.';
      const phaseItems = assertExactEvidenceSlices(differentPhases);
      assertRelationshipAndSubsumptionIntegrity(phaseItems);
      expect(phaseItems.find((i) => i.title === 'Product search')?.subsumedById).toBeUndefined();

      const differentChannels =
        'Send email reminders and SMS reminders before appointments.';
      const channelItems = assertExactEvidenceSlices(differentChannels);
      assertRelationshipAndSubsumptionIntegrity(channelItems);
      for (const item of channelItems) {
        expect(item.subsumedById).toBeUndefined();
      }

      const differentModalities =
        'We need a dashboard.\nOptional:\n- Admin dashboard';
      const modItems = assertExactEvidenceSlices(differentModalities);
      assertRelationshipAndSubsumptionIntegrity(modItems);
      expect(modItems.find((i) => i.title === 'Dashboard')?.subsumedById).toBeUndefined();

      const reverseModalities =
        'Optional:\n- Dashboard\n\nWe need an admin dashboard.';
      const revModItems = assertExactEvidenceSlices(reverseModalities);
      assertRelationshipAndSubsumptionIntegrity(revModItems);
      expect(revModItems.find((i) => i.title === 'Dashboard')?.label).toBe('Unclear');
      expect(revModItems.find((i) => i.title === 'Admin dashboard')?.label).toBe('Confirmed');
      expect(revModItems.find((i) => i.title === 'Dashboard')?.subsumedById).toBeUndefined();

      const differentPlatforms =
        'Build an iOS mobile app with push notifications and a web dashboard.';
      const platItems = assertExactEvidenceSlices(differentPlatforms);
      assertRelationshipAndSubsumptionIntegrity(platItems);
      for (const item of platItems) {
        expect(item.subsumedById).toBeUndefined();
      }
    });

    it('7. extracts concrete requirements in unsupported domains (LMS, Telehealth, Logistics) with domain: undefined and preserves modality/evidence', () => {
      const lmsText = [
        'Hi team,',
        'We need an LMS with course catalog, interactive quizzes, student progress tracking, and certificate generation.',
        'Include patient portal page and CSV export.',
        'Maybe add dark mode later.',
        'No HIPAA compliance or route optimization needed.',
        'Could you suggest a good timeline?',
      ].join('\r\n');

      const detection = detectDomains(lmsText);
      expect(detection.domains).toEqual([]);

      const items = assertExactEvidenceSlices(lmsText);
      assertRelationshipAndSubsumptionIntegrity(items);

      for (const expectedConfirmed of [
        'LMS',
        'Interactive quizzes',
        'Student progress tracking',
        'Certificate generation',
        'Patient portal page',
        'CSV export',
      ]) {
        const item = items.find(
          (i) => i.title.toLowerCase() === expectedConfirmed.toLowerCase()
        );
        expect(item, `Expected "${expectedConfirmed}" to be extracted`).toBeDefined();
        expect(item?.label).toBe('Confirmed');
        expect(item?.domain).toBeUndefined();
      }

      const darkMode = items.find((i) => i.title.toLowerCase() === 'dark mode');
      expect(darkMode?.label).toBe('Unclear');
      expect(darkMode?.modality).toBe('unclear_hedged');
      expect(darkMode?.domain).toBeUndefined();

      const excludedHipaa = items.find((i) => i.title === 'Excluded: HIPAA compliance');
      expect(excludedHipaa?.category).toBe('Exclusion');
      expect(excludedHipaa?.label).toBe('Confirmed');

      const excludedRoute = items.find((i) => i.title === 'Excluded: Route optimization');
      expect(excludedRoute?.category).toBe('Exclusion');
      expect(excludedRoute?.label).toBe('Confirmed');

      // Greeting and question never turned into Confirmed requirements
      expect(items.some((i) => /hi team/i.test(i.title))).toBe(false);
      expect(items.some((i) => /suggest/i.test(i.title))).toBe(false);
    });

    it('8. ignores generic prose, advice prompts, and background narrative while preserving UTF-16 offsets across emojis and URLs', () => {
      const noisyText = [
        'Hello! Our company operates across three offices.',
        'What do you think would work best for this project?',
        '🚀 Build a telehealth portal (ref: https://clinic.example.org/portal?v=2) with video consultations and data encryption.',
        'Budget is $12,000 and launch in 6 weeks.',
      ].join('\n');

      const items = assertExactEvidenceSlices(noisyText);
      assertRelationshipAndSubsumptionIntegrity(items);

      expect(items.find((i) => i.title === 'Telehealth portal')?.label).toBe('Confirmed');
      expect(items.find((i) => i.title.toLowerCase() === 'video consultations')?.label).toBe('Confirmed');
      expect(items.find((i) => i.title.toLowerCase() === 'data encryption')?.label).toBe('Confirmed');
      expect(items.find((i) => i.category === 'Budget')?.label).toBe('Confirmed');
      expect(items.find((i) => i.category === 'Timeline')?.label).toBe('Confirmed');
      expect(items.some((i) => /offices|hello|what do you think/i.test(i.title))).toBe(false);

      // Compatibility with vagueTermTranslator
      const vagueInput = 'Build a modern website quickly.';
      const vagueItems = assertExactEvidenceSlices(vagueInput);
      const styleItem = vagueItems.find((i) => i.category === 'Style')!;
      const timelineItem = vagueItems.find((i) => i.category === 'Timeline')!;
      expect(detectVagueTermForItem(styleItem)?.normalizedTerm).toBe('modern');
      expect(detectVagueTermForItem(timelineItem)?.normalizedTerm).toBe('quickly');
      expect(getSuggestionsForItem(styleItem)?.group.options.length).toBeGreaterThan(0);
    });

    it('9. links parent-child requirements across sentences for Admin dashboard (User management) and Mobile app (Android/iOS support)', () => {
      const adminMultiSentence =
        'Create an admin dashboard. It must include user management, analytics, and reports.';
      const adminItems = assertExactEvidenceSlices(adminMultiSentence);
      assertRelationshipAndSubsumptionIntegrity(adminItems);

      const admin = adminItems.find((i) => i.title === 'Admin dashboard')!;
      expect(admin).toBeDefined();
      for (const childTitle of ['User management', 'Analytics', 'Reports']) {
        const child = adminItems.find((i) => i.title === childTitle);
        expect(child?.parentId, `Expected "${childTitle}" to link to Admin dashboard across sentences`).toBe(admin.id);
      }

      const mobileMultiSentence =
        'Build a mobile app. It must include Android support, iOS support, and push notifications.';
      const mobileItems = assertExactEvidenceSlices(mobileMultiSentence);
      assertRelationshipAndSubsumptionIntegrity(mobileItems);

      const mobile = mobileItems.find((i) => i.title === 'Mobile app')!;
      expect(mobile).toBeDefined();
      for (const childTitle of ['Android support', 'iOS support', 'Push notifications']) {
        const child = mobileItems.find((i) => i.title === childTitle);
        expect(child?.parentId, `Expected "${childTitle}" to link to Mobile app across sentences`).toBe(mobile.id);
      }
    });

    it('10. prevents false subsumption in hedged lists, same-title distinct sub-types, same-sentence context conflicts, and subsumption cycles', () => {
      const hedgedList = 'Maybe add search, a blog, and a gallery.';
      const hedgedItems = assertExactEvidenceSlices(hedgedList);
      assertRelationshipAndSubsumptionIntegrity(hedgedItems);
      for (const title of ['Search', 'Blog', 'Gallery']) {
        expect(hedgedItems.find((i) => i.title === title)?.subsumedById).toBeUndefined();
      }

      const hedgedBlogSearch = 'Maybe add a blog, and blog search.';
      const hedgedBlogItems = assertExactEvidenceSlices(hedgedBlogSearch);
      assertRelationshipAndSubsumptionIntegrity(hedgedBlogItems);
      expect(hedgedBlogItems.find((i) => i.title === 'Blog')?.subsumedById).toBeUndefined();

      const distinctNamedPages = 'We need a home page and a services page.';
      const pageItems = assertExactEvidenceSlices(distinctNamedPages);
      assertRelationshipAndSubsumptionIntegrity(pageItems);
      for (const item of pageItems) {
        expect(item.subsumedById).toBeUndefined();
      }

      const distinctGateways = 'We need Stripe and Apple Pay.';
      const gatewayItems = assertExactEvidenceSlices(distinctGateways);
      assertRelationshipAndSubsumptionIntegrity(gatewayItems);
      for (const item of gatewayItems) {
        expect(item.subsumedById).toBeUndefined();
      }

      const sameSentenceActors = 'Build a customer dashboard and an admin dashboard.';
      const sameActorItems = assertExactEvidenceSlices(sameSentenceActors);
      assertRelationshipAndSubsumptionIntegrity(sameActorItems);
      expect(sameActorItems.find((i) => i.title === 'Dashboard')?.subsumedById).toBeUndefined();

      const sameSentencePhases =
        'Phase 1 includes product search, and Phase 2 includes advanced product search with filters.';
      const samePhaseItems = assertExactEvidenceSlices(sameSentencePhases);
      assertRelationshipAndSubsumptionIntegrity(samePhaseItems);
      expect(samePhaseItems.find((i) => i.title === 'Product search')?.subsumedById).toBeUndefined();

      // Pre-existing subsumedById cycle guard
      const subsumptionCycleSafe = resolveRelationshipsAndSubsumption([
        {
          id: 'Dashboard-0',
          category: 'Deliverable',
          label: 'Confirmed',
          title: 'Dashboard',
          modality: 'confirmed',
          subsumedById: 'Admin dashboard-20',
          evidence: {
            quote: 'dashboard',
            start: 0,
            end: 9,
            sentence: 'Dashboard and admin dashboard.',
          },
        },
        {
          id: 'Admin dashboard-20',
          category: 'Deliverable',
          label: 'Confirmed',
          title: 'Admin dashboard',
          modality: 'confirmed',
          subsumedById: 'Dashboard-0',
          evidence: {
            quote: 'admin dashboard',
            start: 14,
            end: 29,
            sentence: 'Dashboard and admin dashboard.',
          },
        },
      ]);
      assertRelationshipAndSubsumptionIntegrity(subsumptionCycleSafe);
    });

    it('11. extracts uncovered deliverables/pages alongside vague style words and filters out prepositional/generic/conversational false positives', () => {
      const styledUnknown =
        'We need a modern telehealth portal with video consultations and a simple patient portal page.';
      const styledItems = assertExactEvidenceSlices(styledUnknown);
      assertRelationshipAndSubsumptionIntegrity(styledItems);

      const portal = styledItems.find((i) => i.title === 'Telehealth portal');
      const patientPage = styledItems.find((i) => i.title.toLowerCase() === 'patient portal page');
      expect(portal?.label).toBe('Confirmed');
      expect(portal?.domain).toBeUndefined();
      expect(patientPage?.label).toBe('Confirmed');
      expect(patientPage?.category).toBe('Pages');
      expect(styledItems.filter((i) => i.category === 'Style').length).toBe(2);

      const noisyFallback = [
        'Show a banner on every page and access everything on one platform.',
        'We need seamless integration.',
        'We want to work with you and discuss this first.',
        '- Looking forward to hearing from you',
      ].join('\n');
      const noisyItems = assertExactEvidenceSlices(noisyFallback);
      assertRelationshipAndSubsumptionIntegrity(noisyItems);
      for (const badPattern of [
        /every page/i,
        /one platform/i,
        /seamless integration/i,
        /work with you/i,
        /discuss this/i,
        /looking forward/i,
      ]) {
        expect(noisyItems.some((i) => badPattern.test(i.title))).toBe(false);
      }

      const validNamedIntegration =
        'Build a telehealth portal with Salesforce integration. We need menu management and table layout editor.';
      const validItems = assertExactEvidenceSlices(validNamedIntegration);
      assertRelationshipAndSubsumptionIntegrity(validItems);
      expect(validItems.find((i) => i.title === 'Telehealth portal')?.domain).toBeUndefined();
      expect(validItems.find((i) => i.title === 'Salesforce integration')?.label).toBe('Confirmed');
      expect(validItems.find((i) => i.title === 'Menu management')?.label).toBe('Confirmed');
      expect(validItems.find((i) => i.title === 'Table layout editor')?.label).toBe('Confirmed');
    });
  });
});






