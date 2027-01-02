import '../localStorageStub';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { SymbolPicker } from '../../src/components/TradingChart/SymbolPicker';
import { useFavoriteSymbolsStore } from '../../src/store/useFavoriteSymbolsStore';
import { useMarketDataStore } from '../../src/store/useMarketDataStore';

const setSymbol = vi.fn(async () => undefined);

beforeEach(() => {
  setSymbol.mockClear();
  useFavoriteSymbolsStore.setState({ favorites: [] });
  useMarketDataStore.setState({
    sourceId: 'binance',
    symbols: [
      { symbol: 'BTCUSDT', displayName: 'Bitcoin' },
      { symbol: 'WSOLUSDT' },
      { symbol: 'SOLUSDT', displayName: 'Solana' },
      { symbol: 'ESU6.CME', displayName: 'ESU6' },
    ],
    setSymbol,
  });
});

const trigger = () => screen.getByRole('button', { expanded: false });
const rows = () => screen.queryAllByRole('listitem').map(item => item.textContent);
const search = () => screen.getByLabelText('Search symbols');

it('shows the name of the symbol and focuses the search when opened', () => {
  render(<SymbolPicker symbol="BTCUSDT" />);
  expect(trigger()).toHaveTextContent('BTCUSDTBitcoin');
  fireEvent.click(trigger());
  expect(search()).toHaveFocus();
  // A name that only repeats the symbol is not shown.
  expect(rows()).toEqual(['BTCUSDTBitcoin', 'WSOLUSDT', 'SOLUSDTSolana', 'ESU6.CME']);
});

it('finds symbols by name or ticker and picks one with the keyboard', () => {
  render(<SymbolPicker symbol="BTCUSDT" />);
  fireEvent.click(trigger());
  fireEvent.change(search(), { target: { value: 'solana' } });
  expect(rows()).toEqual(['SOLUSDTSolana']);
  fireEvent.change(search(), { target: { value: 'sol' } });
  expect(rows()).toEqual(['SOLUSDTSolana', 'WSOLUSDT']);
  fireEvent.keyDown(search(), { key: 'ArrowDown' });
  fireEvent.keyDown(search(), { key: 'Enter' });
  expect(setSymbol).toHaveBeenCalledWith('WSOLUSDT');
  expect(screen.queryByLabelText('Search symbols')).toBeNull();

  fireEvent.click(trigger());
  fireEvent.change(search(), { target: { value: 'nothing' } });
  expect(screen.getByRole('status')).toHaveTextContent('No symbols found');
  fireEvent.keyDown(search(), { key: 'Escape' });
  expect(trigger()).toHaveFocus();
});

it('saves favorites per provider and lists them first the next time it opens', () => {
  render(<SymbolPicker symbol="BTCUSDT" />);
  fireEvent.click(trigger());
  fireEvent.click(screen.getByRole('button', { name: 'Favorite SOLUSDT' }));
  expect(setSymbol).not.toHaveBeenCalled();
  expect(JSON.parse(localStorage.getItem('favorite-symbols-storage')!).state.favorites).toEqual(['binance.SOLUSDT']);
  expect(rows()[0]).toBe('BTCUSDTBitcoin');

  fireEvent.keyDown(search(), { key: 'Escape' });
  fireEvent.click(trigger());
  expect(rows()[0]).toBe('SOLUSDTSolana');
  const star = screen.getByRole('button', { name: 'Favorite SOLUSDT' });
  expect(star).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(star);
  expect(useFavoriteSymbolsStore.getState().favorites).toEqual([]);
});

it('does not apply the favorites of another provider', () => {
  useFavoriteSymbolsStore.setState({ favorites: ['rithmic.SOLUSDT'] });
  render(<SymbolPicker symbol="BTCUSDT" />);
  fireEvent.click(trigger());
  expect(rows()[0]).toBe('BTCUSDTBitcoin');
});
