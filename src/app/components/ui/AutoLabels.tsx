'use client';
import { useEffect } from 'react';

const CONTROL = 'input:not([type=hidden]), select, textarea';
let counter = 0;

/** Tie a bare <label> to the form control that follows it (inside the same wrapper), so screen readers and taps on the label work. */
export function linkLabels(root: ParentNode = document) {
  root.querySelectorAll<HTMLLabelElement>('label:not([for])').forEach((label) => {
    if (label.querySelector(CONTROL)) return; // already wraps its control
    let el: Element | null = label.nextElementSibling;
    let control: HTMLElement | null = null;
    while (el && !control) {
      control = el.matches(CONTROL) ? (el as HTMLElement) : el.querySelector<HTMLElement>(CONTROL);
      el = el.nextElementSibling;
    }
    if (!control || control.closest('label') ) return;
    if (!control.id) control.id = `f-${++counter}-${Math.random().toString(36).slice(2, 7)}`;
    label.htmlFor = control.id;
  });
}

/**
 * The app has hundreds of "label then input" pairs without htmlFor. Rather than touching each form, this links them as the page
 * renders and as it changes (dialogs, expanding panels).
 */
export function AutoLabels() {
  useEffect(() => {
    linkLabels();
    let raf = 0;
    const obs = new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => linkLabels()); });
    obs.observe(document.body, { childList: true, subtree: true });
    return () => { obs.disconnect(); cancelAnimationFrame(raf); };
  }, []);
  return null;
}
