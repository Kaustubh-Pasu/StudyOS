import { createContext, useContext } from 'react';

const FocusContext = createContext({ active: null, start: () => {} });

export const useFocus = () => useContext(FocusContext);

export function FocusProvider({ children }) {
  return children;
}
