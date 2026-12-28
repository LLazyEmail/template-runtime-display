import {
  defineEmailTemplate,
  defineTemplate,
  renderEmail,
  renderTemplate,
  xhtmlDocument,
} from '../src/index';
import { qualityReport } from '../src/quality/report';
import type { EmailRenderResult } from '../src/templates/email/email';
import type { RenderResult } from '../src/runtime/types';

export interface CorpusResult extends RenderResult {
  quality?: EmailRenderResult['quality'];
}

export interface CorpusLetter {
  id: string;
  /** What this letter stands in for. Not a copy of another repo. */
  standsFor: string;
  render: () => CorpusResult;
  expectOk: boolean;
  expectParts: string[];
  /** Substring the finished HTML must contain. */
  expectHtml?: string;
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

/** Postmark shape: xhtmlDocument, preheader, table shell. See postmark-transactional-template-simple. */
const postmark = defineTemplate({
  id: 'corpus-postmark',
  parts: [
    {
      id: 'body',
      render: () =>
        '<table role="presentation"><tr><td class="content">Your password was reset.</td></tr></table>',
    },
  ],
  compose: (parts) =>
    xhtmlDocument({
      headHtml: '<head><title>Password reset</title></head>',
      preheaderHtml:
        '<span class="preheader">Your password was reset. This link expires in an hour.</span>',
      mainHtml: parts.body ?? '',
    }),
});

/**
 * Lit shape: the runtime only accepts strings. A consumer (see _playing_with_lit)
 * must turn a TemplateResult into a string and strip Lit markers before a part.
 */
const lit = defineTemplate({
  id: 'corpus-lit',
  parts: [
    {
      id: 'body',
      render: () => '<p>Hello from a Lit adapter. The markers are already gone.</p>',
    },
  ],
  compose: (parts) =>
    xhtmlDocument({
      headHtml: '<head><title>Lit letter</title></head>',
      mainHtml: parts.body ?? '',
    }),
});

function withQuality(result: RenderResult): CorpusResult {
  return { ...result, quality: qualityReport(result) };
}

export const letters: readonly CorpusLetter[] = [
  {
    id: 'weekly',
    standsFor: 'a marketing letter (hn / default shape: promo, list, CTA, unsubscribe)',
    expectOk: true,
    expectParts: ['head', 'main', 'promo', 'list', 'footer'],
    expectHtml: '<!DOCTYPE html>',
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
    expectHtml: '<!DOCTYPE html>',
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
    id: 'postmark',
    standsFor: 'Postmark transactional (xhtmlDocument, preheader, table body)',
    expectOk: true,
    expectParts: ['body'],
    expectHtml: 'XHTML',
    render: () => withQuality(renderTemplate(postmark, {})),
  },
  {
    id: 'lit',
    standsFor: 'Lit SSR after the local adapter has turned the TemplateResult into a string',
    expectOk: true,
    expectParts: ['body'],
    expectHtml: 'Hello from a Lit adapter',
    render: () => withQuality(renderTemplate(lit, {})),
  },
  {
    id: 'broken',
    standsFor: 'a letter with one bad part, so collect mode is proven before release',
    expectOk: false,
    expectParts: ['head', 'main', 'ok', 'bad', 'later', 'footer'],
    expectHtml: '<!DOCTYPE html>',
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
