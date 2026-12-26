import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { usePendingBracketGuard } from '../../src/hooks/usePendingBracketGuard';
import type { ExecutionAccountState } from '../../src/services/execution';
import { useExecutionStore } from '../../src/store/useExecutionStore';

afterEach(() => useExecutionStore.setState({ accountState: null }));

const isLeavingBlocked = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

it('blocks leaving only while a TP/SL waits for its entry', () => {
  renderHook(() => usePendingBracketGuard());
  expect(isLeavingBlocked()).toBe(false);
  act(() => useExecutionStore.setState({ accountState: { orders: [{ bracketPending: true }] } as ExecutionAccountState }));
  expect(isLeavingBlocked()).toBe(true);
  act(() => useExecutionStore.setState({ accountState: null }));
  expect(isLeavingBlocked()).toBe(false);
});
