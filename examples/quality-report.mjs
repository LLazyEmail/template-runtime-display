import { contrastRatio, darkModeContrast, lintEmail, qualityReport } from '../dist/quality.js';
import { defineEmailTemplate, renderEmail } from '../dist/index.js';

// Check a rendered letter for size, plain text, lint findings and contrast.
//
//   npm run build
//   node examples/quality-report.mjs

const letter = defineEmailTemplate({
  id: 'quality-demo',
  parts: [
    {
      id: 'promo',
      render: () =>
        '<p style="color: #999999; background-color: #ffffff">Low contrast promo</p>' +
        '<img src="https://example.com/banner.png">',
    },
  ],
});

const result = renderEmail(letter, {
  title: 'Quality demo',
  heading: 'Quality demo',
  bodyText: 'A short letter with one <a href="https://example.com">link</a>.',
  unsubscribeUrl: 'https://example.com/unsubscribe',
});

const report = qualityReport(result);
console.log(`size: ${report.size.bytes} bytes, clip risk: ${report.size.clipRisk}`);
console.log('plain text:');
console.log(report.text);

console.log('lint findings:');
for (const finding of lintEmail(result)) {
  const where = finding.partId ? ` [${finding.partId}]` : '';
  console.log(`  ${finding.severity} ${finding.rule}${where}: ${finding.message}`);
}

console.log(`contrast #999999 on #ffffff: ${contrastRatio('#999999', '#ffffff').toFixed(2)}:1`);
console.log(`contrast #000000 on #ffffff: ${contrastRatio('#000000', '#ffffff').toFixed(2)}:1`);
console.log(`dark-mode contrast findings: ${darkModeContrast(result).length}`);
