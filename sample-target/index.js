// Sample target module with deliberate issues:
// 1. Unused variable (unusedVar)
// 2. loose equality (== instead of ===)

export function checkValue(a, b) {
  const unusedVar = 42;
  if (a == b) {
    return true;
  }
  return false;
}
