import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CurrentTickTime } from '../../../src/components/controls/CurrentTickTime';
import { useBacktestStore } from '../../../src/store/useBacktestStore';

afterEach(() => vi.restoreAllMocks());

it('shows the timezone of the tick time only when there is data', () => {
  vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-600);
  useBacktestStore.setState({ rawData: [], currentIndex: -1 });
  const { unmount } = render(<CurrentTickTime />);
  expect(screen.getByText('No Data')).toBeInTheDocument();
  expect(screen.queryByText('UTC+10')).not.toBeInTheDocument();
  unmount();

  useBacktestStore.setState({ rawData: [{ time: 60, open: 1, high: 1, low: 1, close: 1, volume: 1 }], currentIndex: 0 });
  render(<CurrentTickTime />);
  expect(screen.getByText('UTC+10')).toBeInTheDocument();
});
