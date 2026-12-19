import {
  defineEmailTemplate,
  diffRenders,
  explain,
  formatDiff,
  renderEmail,
} from '../dist/index.js';

// Compare two renders of the same letter and show which part changed.
//
//   npm run build
//   node examples/diff-explain.mjs

const digest = defineEmailTemplate({
  id: 'digest',
  parts: [
    { id: 'news', render: (ctx) => `<p>${ctx.props.news}</p>` },
    { id: 'signoff', render: () => '<p>See you next week.</p>' },
  ],
});

const base = {
  title: 'Digest',
  heading: 'Digest',
  unsubscribeUrl: 'https://example.com/unsubscribe',
};

const before = renderEmail(digest, { ...base, news: 'We shipped the inspector.' });
const after = renderEmail(digest, {
  ...base,
  news: 'We shipped the inspector and runnable examples.',
});

console.log(explain(before).replace(/\d+(\.\d+)?ms/g, '<ms>'));
console.log('');
console.log(formatDiff(diffRenders(before, after)));
console.log('');
const again = renderEmail(digest, { ...base, news: 'We shipped the inspector.' });
console.log(formatDiff(diffRenders(before, again)));
