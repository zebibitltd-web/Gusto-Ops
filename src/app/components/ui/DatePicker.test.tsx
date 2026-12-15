import { describe, it, expect } from 'vitest';
import { renderToString } from 'react-dom/server';
import { createElement } from 'react';
import { DatePicker, MonthPicker, DateTimePicker } from './DatePicker';

const noop = () => {};
describe('picker components (server render, closed state)', () => {
  it('DatePicker shows the formatted date, or the placeholder when empty', () => {
    expect(renderToString(createElement(DatePicker, { value: '2026-12-09', onChange: noop }))).toContain('9 Dec 2026');
    expect(renderToString(createElement(DatePicker, { value: '', onChange: noop, placeholder: 'Pick one' }))).toContain('Pick one');
  });
  it('required adds an invisible native field so form validation still blocks empty submits', () => {
    const html = renderToString(createElement(DatePicker, { value: '', onChange: noop, required: true }));
    expect(html).toMatch(/<input[^>]*required/);
  });
  it('MonthPicker shows the month name', () => {
    expect(renderToString(createElement(MonthPicker, { value: '2026-12', onChange: noop }))).toContain('December 2026');
  });
  it('DateTimePicker shows both the date and the time', () => {
    const html = renderToString(createElement(DateTimePicker, { value: '2026-12-15T08:30', onChange: noop }));
    expect(html).toContain('15 Dec 2026');
    expect(html).toContain('08:30');
  });
});
