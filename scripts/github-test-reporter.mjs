// Shows each failing engine test as a note on the pull request. Used by GitHub only;
// see .github/workflows/check.yml.
import { relative } from 'node:path';

const encode = (text) => String(text).replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A');
const property = (text) => encode(text).replace(/:/g, '%3A').replace(/,/g, '%2C');

export default async function* report(events) {
  for await (const { type, data } of events) {
    if (type !== 'test:fail' || data.details?.error?.failureType === 'subtestsFailed') continue;
    const cause = data.details?.error?.cause ?? data.details?.error;
    const file = data.file ? relative(process.cwd(), data.file).replaceAll('\\', '/') : '';
    const text = cause?.stack ?? cause?.message ?? cause ?? 'failed';
    yield `::error file=${property(file)},line=${data.line ?? 1},title=${property(data.name)}::${encode(String(text).slice(0, 1500))}\n`;
  }
}
