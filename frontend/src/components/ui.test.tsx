import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmDialog, Pagination } from './ui';

describe('Pagination', () => {
  it('shows the range and disables edges', async () => {
    const onPage = vi.fn();
    render(<Pagination page={1} totalPages={3} total={45} limit={20} onPage={onPage} />);
    expect(screen.getByText('1–20 of 45')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onPage).toHaveBeenCalledWith(2);
  });
  it('handles an empty list', () => {
    render(<Pagination page={1} totalPages={1} total={0} limit={20} onPage={() => {}} />);
    expect(screen.getByText('0–0 of 0')).toBeInTheDocument();
  });
});

describe('ConfirmDialog', () => {
  it('is an accessible dialog that confirms, cancels and closes on Escape', async () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(<ConfirmDialog title="Delete employee" message="Are you sure?" confirmLabel="Delete" danger onConfirm={onConfirm} onClose={onClose} />);
    expect(screen.getByRole('dialog', { name: 'Delete employee' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
  it('shows errors and disables actions while busy', () => {
    render(<ConfirmDialog title="T" message="m" busy error="Nope" onConfirm={() => {}} onClose={() => {}} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Nope');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });
});
