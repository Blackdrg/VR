/**
 * Local-only stress-test mock guard.
 * Strictly forbidden whenever K_SERVICE (Cloud Run) is present.
 */
export function isStressMockExternal(): boolean {
  if (process.env.STRESS_MOCK_EXTERNAL !== "1") {
    return false;
  }
  if (process.env.K_SERVICE) {
    throw new Error(
      "STRESS_MOCK_EXTERNAL=1 is strictly forbidden when K_SERVICE is set.",
    );
  }
  return true;
}
