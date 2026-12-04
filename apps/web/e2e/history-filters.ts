import { expect, type Page } from '@playwright/test';

export async function openHistoryFilters(page: Page): Promise<void> {
  await page.getByRole('form', { name: 'Filter sessions' }).waitFor({ state: 'visible' });
  const toggle = page.getByRole('button', { name: /Filter sessions/ });
  if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') === 'false') {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  }
}
