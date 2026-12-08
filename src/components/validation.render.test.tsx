import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ValidationEnginePanel from './validation/ValidationEnginePanel';

const html = renderToStaticMarkup(<ValidationEnginePanel />);
const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('validation standards references', () => {
  it('does not present unverified standards labels as a compliance pass', () => {
    expect(text).toContain('Standards references · unverified');
    expect(text).toContain('No clause-by-clause traceability or compliance assessment has been performed');
    expect(text).toContain('UNVERIFIED');
    expect(text).not.toContain('4/3');
  });
});
