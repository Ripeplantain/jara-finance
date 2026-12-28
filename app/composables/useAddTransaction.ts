/**
 * Shared state for the add-transaction side sheet, which is mounted once in the
 * default layout and opened from the header and from pages.
 */
export function useAddTransaction() {
  const isOpen = useState('add-transaction-open', () => false)
  return {
    isOpen,
    open: () => { isOpen.value = true },
    close: () => { isOpen.value = false }
  }
}
