import { describe, it, expect } from 'vitest';
import { settleWeighTasks, weighInCoversTask } from './weigh-task';

const t = (d: number) => ({ title: `Weigh fish (Day ${d})` });
const days = (r: { completed: { title: string }[]; superseded: { title: string }[] }) => ({
  completed: r.completed.map(x => Number(/Day (\d+)/.exec(x.title)![1])),
  superseded: r.superseded.map(x => Number(/Day (\d+)/.exec(x.title)![1])),
});

describe('settleWeighTasks', () => {
  it('completes the task on the day and closes an older overdue one', () => expect(days(settleWeighTasks([t(7), t(14)], 14))).toEqual({ completed: [14], superseded: [7] }));
  it('a check between two weekly tasks settles the one already due, never both', () => expect(days(settleWeighTasks([t(7), t(14)], 10))).toEqual({ completed: [7], superseded: [] }));
  it('an early check completes only the nearest upcoming task', () => {
    expect(days(settleWeighTasks([t(14), t(21)], 12))).toEqual({ completed: [14], superseded: [] });
    expect(days(settleWeighTasks([t(14), t(21)], 8))).toEqual({ completed: [], superseded: [] });
  });
  it('a late check (Pond 009: due day 98, weighed day 107) closes the overdue task and leaves the next one', () => {
    expect(days(settleWeighTasks([t(98), t(112)], 107))).toEqual({ completed: [], superseded: [98] });
  });
  it('splits recent tasks from long-overdue ones', () => {
    expect(days(settleWeighTasks([t(70), t(84), t(100), t(120)], 102))).toEqual({ completed: [100], superseded: [70, 84] });
  });
  it('a task more than the window ahead is never touched', () => expect(days(settleWeighTasks([t(30)], 20))).toEqual({ completed: [], superseded: [] }));
  it('ignores titles with no day', () => expect(settleWeighTasks([{ title: 'Weigh fish' }], 7)).toEqual({ completed: [], superseded: [] }));
});

describe('weighInCoversTask', () => {
  it('a weigh-in after the due day covers it, however late', () => expect(weighInCoversTask([107], 98)).toBe(true));
  it('one up to 4 days early covers it, earlier does not', () => {
    expect(weighInCoversTask([94], 98)).toBe(true);
    expect(weighInCoversTask([93], 98)).toBe(false);
  });
  it('no weigh-ins cover nothing', () => expect(weighInCoversTask([], 98)).toBe(false));
});
