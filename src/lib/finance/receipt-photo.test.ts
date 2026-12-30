import { describe, it, expect } from 'vitest';
import { isValidReceiptUrl, canAttachReceipt, canRemoveReceipt } from './receipt-photo';

describe('receipt photo link', () => {
  const ok = 'https://res.cloudinary.com/gusto/image/upload/v1/gusto/abc.jpg';
  it('accepts a Cloudinary https link', () => { expect(isValidReceiptUrl(ok, 'gusto')).toBe(true); expect(isValidReceiptUrl(ok)).toBe(true); });
  it('rejects another cloud, host or scheme', () => {
    expect(isValidReceiptUrl(ok, 'other')).toBe(false);
    expect(isValidReceiptUrl('https://evil.example.com/gusto/a.jpg', 'gusto')).toBe(false);
    expect(isValidReceiptUrl('http://res.cloudinary.com/gusto/a.jpg', 'gusto')).toBe(false);
    expect(isValidReceiptUrl('javascript:alert(1)')).toBe(false);
    expect(isValidReceiptUrl('https://res.cloudinary.com.evil.com/gusto/a.jpg', 'gusto')).toBe(false);
  });
  it('rejects empty, junk and very long values', () => {
    expect(isValidReceiptUrl('')).toBe(false);
    expect(isValidReceiptUrl(null)).toBe(false);
    expect(isValidReceiptUrl('not a url')).toBe(false);
    expect(isValidReceiptUrl(ok + 'a'.repeat(600))).toBe(false);
  });
});

describe('who may attach or remove', () => {
  const e = { status: 'PENDING', recordedById: 'u1' };
  it('author or manager can attach', () => {
    expect(canAttachReceipt(e, { id: 'u1', role: 'FARM_HAND' }).ok).toBe(true);
    expect(canAttachReceipt(e, { id: 'u9', role: 'MANAGER' }).ok).toBe(true);
    expect(canAttachReceipt({ ...e, status: 'APPROVED' }, { id: 'u1', role: 'FARM_HAND' }).ok).toBe(true);
  });
  it('another farm hand cannot, and rejected is final', () => {
    expect(canAttachReceipt(e, { id: 'u2', role: 'FARM_HAND' }).ok).toBe(false);
    expect(canAttachReceipt({ ...e, status: 'REJECTED' }, { id: 'u9', role: 'OWNER' }).ok).toBe(false);
  });
  it('only managers remove', () => {
    expect(canRemoveReceipt({ id: 'u1', role: 'FARM_HAND' }).ok).toBe(false);
    expect(canRemoveReceipt({ id: 'u1', role: 'MANAGER' }).ok).toBe(true);
  });
});
