import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface FavoriteSymbolsState {
  /** Saved as "provider.SYMBOL", such as "binance.BTCUSDT". */
  favorites: string[];
  toggleFavorite: (key: string) => void;
}

export function getFavoriteKey(sourceId: string, symbol: string): string {
  return `${sourceId}.${symbol}`;
}

export const useFavoriteSymbolsStore = create<FavoriteSymbolsState>()(
  persist(
    (set) => ({
      favorites: [],
      toggleFavorite: (key) => set(({ favorites }) => ({
        favorites: favorites.includes(key) ? favorites.filter(item => item !== key) : [...favorites, key],
      })),
    }),
    { name: 'favorite-symbols-storage' },
  ),
);
