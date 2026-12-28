import { defineEmailTemplate, renderEmail } from '../src/index';
import type { EmailRenderResult } from '../src/templates/email/email';

export interface CorpusLetter {
  id: string;
  /** What this letter stands in for. Not a copy of another repo. */
  standsFor: string;
  render: () => EmailRenderResult;
  expectOk: boolean;
  expectParts: string[];
}

const weekly = defineEmailTemplate({
  id: 'corpus-weekly',
  parts: [
    {
      id: 'promo',
      render: () =>
        '<img src="https://example.com/banner.jpg" alt="Banner" width="600" height="200">' +
        '<p>Three things that shipped this week.</p>',
    },
    {
      id: 'list',
      render: () => '<ul><li>Shipped the inspector</li><li>Fixed the footer</li></ul>',
    },
  ],
});

const receipt = defineEmailTemplate({
  id: 'corpus-receipt',
  parts: [
    {
      id: 'order',
      render: () =>
        '<table><tr><td>Order</td><td>1042</td></tr><tr><td>Total</td><td>$18.00</td></tr></table>',
    },
  ],
});

const broken = defineEmailTemplate({
  id: 'corpus-broken',
  parts: [
    { id: 'ok', render: () => '<p>This part is fine.</p>' },
    {
      id: 'bad',
      render: () => {
        throw new Error('promo data missing');
      },
    },
    { id: 'later', render: () => '<p>Should still run in collect mode.</p>' },
  ],
});

export const letters: readonly CorpusLetter[] = [
  {
    id: 'weekly',
    standsFor: 'a marketing letter (hn / default shape: promo, list, CTA, unsubscribe)',
    expectOk: true,
    expectParts: ['head', 'main', 'promo', 'list', 'footer'],
    render: () =>
      renderEmail(
        weekly,
        {
          title: 'Weekly update',
          preview: 'Three things that shipped this week, including the inspector.',
          heading: 'Weekly update',
          bodyText: 'Hello from the corpus.',
          ctaLabel: 'Read',
          ctaUrl: 'https://example.com/update',
          companyName: 'LLazyEmail',
          unsubscribeUrl: 'https://example.com/unsubscribe',
        },
        { check: true },
      ),
  },
  {
    id: 'receipt',
    standsFor: 'a transactional receipt (nomoretogo shape: order table, no marketing copy)',
    expectOk: true,
    expectParts: ['head', 'main', 'order', 'footer'],
    render: () =>
      renderEmail(
        receipt,
        {
          title: 'Your receipt',
          preview: 'Order 1042 is confirmed. Total $18.00. Keep this for your records.',
          heading: 'Receipt',
          bodyText: 'Thanks for the order.',
          companyName: 'LLazyEmail',
          unsubscribeUrl: 'https://example.com/unsubscribe',
        },
        { check: true },
      ),
  },
  {
    id: 'broken',
    standsFor: 'a letter with one bad part, so collect mode is proven before release',
    expectOk: false,
    expectParts: ['head', 'main', 'ok', 'bad', 'later', 'footer'],
    render: () =>
      renderEmail(
        broken,
        {
          title: 'Broken on purpose',
          heading: 'Broken',
          companyName: 'LLazyEmail',
          unsubscribeUrl: 'https://example.com/unsubscribe',
        },
        { onError: 'collect', check: true },
      ),
  },
];
