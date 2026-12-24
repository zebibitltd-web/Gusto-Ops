import { describe, it, expect } from 'vitest';
import { pickWeighTask } from './weigh-task';

const t = (d: number) => ({ title: `Weigh fish (Day ${d})` });
describe('pickWeighTask', () => {
  it('picks the task on the day', () => expect(pickWeighTask([t(7), t(14)], 14)).toEqual(t(14)));
  it('picks only the nearest when two are within the window', () => expect(pickWeighTask([t(7), t(14)], 10)).toEqual(t(7)));
  it('a tie goes to the earlier task', () => expect(pickWeighTask([t(7), t(13)], 10)).toEqual(t(7)));
  it('ignores tasks more than 4 days away', () => expect(pickWeighTask([t(7)], 20)).toBeNull());
  it('ignores titles with no day', () => expect(pickWeighTask([{ title: 'Weigh fish' }], 7)).toBeNull());
});
