import { RenderError, defineEmailTemplate, explain, renderEmail, slot } from '../dist/index.js';

// Render a letter from named parts, then print the per-part trace with `explain`.
//
//   npm run build
//   node examples/basic-render.mjs
//
// The second render breaks the `promo` part on purpose, so the trace names the
// part that failed instead of leaving you to guess.

const weekly = defineEmailTemplate({
  id: 'weekly',
  parts: [
    { id: 'highlights', render: () => '<ul><li>Shipped runnable examples</li></ul>' },
    { id: 'note', render: (ctx) => slot(ctx, 'note') },
  ],
});

const props = {
  title: 'Weekly update',
  preview: 'What shipped this week',
  heading: 'Weekly update',
  bodyText: 'One thing shipped this week.',
  companyName: 'LLazyEmail',
  unsubscribeUrl: 'https://example.com/unsubscribe',
};

const good = renderEmail(weekly, props, { slots: { note: '<p>Thanks for reading.</p>' } });
console.log(explain(good));
console.log(`html starts with: ${good.html.slice(0, 15)}`);
console.log(`note slot used: ${good.html.includes('Thanks for reading.')}`);

const broken = defineEmailTemplate({
  id: 'weekly-broken',
  parts: [
    {
      id: 'promo',
      render: (ctx) => `<p>Use code ${ctx.props.promoCode.toUpperCase()}</p>`,
    },
  ],
});

let bad;
try {
  renderEmail(broken, { ...props, promoCode: undefined });
} catch (error) {
  if (!(error instanceof RenderError)) throw error;
  bad = error;
}
console.log('');
console.log(explain(bad).replace(/\d+(\.\d+)?ms/g, '<ms>'));
