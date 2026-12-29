import { cleanup } from '@testing-library/react';
import { afterEach as cleanupAfter } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { Tabs, type TabId } from './Tabs';

cleanupAfter(cleanup);

function Harness() {
  const [tab, setTab] = useState<TabId>('preview');
  return <Tabs active={tab} onChange={setTab} pictureCount={2} />;
}
const tab = (name: RegExp) => screen.getByRole('tab', { name });

describe('Tabs', () => {
  it('has one tab stop and moves with arrows, Home and End', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(tab(/preview/i)).toHaveAttribute('tabindex', '0');
    expect(tab(/markdown/i)).toHaveAttribute('tabindex', '-1');
    await user.tab();
    await user.keyboard('{ArrowRight}');
    expect(tab(/markdown/i)).toHaveFocus();
    expect(tab(/markdown/i)).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{End}');
    expect(tab(/pictures \(2\)/i)).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(tab(/preview/i)).toHaveFocus();
    await user.keyboard('{ArrowLeft}{Home}');
    expect(tab(/preview/i)).toHaveFocus();
  });
});
