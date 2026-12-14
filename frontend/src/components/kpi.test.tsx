import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Kpi } from '../api/types';
import { KpiTable, MonthPicker, Tabs } from './kpi';

const kpis: Kpi[] = [
  { key: 'a', item: 'Avg Time to Fill', target: '< 30 Days', actual: 24, unit: 'days', light: 'green', label: 'Achieved' },
  { key: 'b', item: 'Offer Acceptance Rate', target: '> 80%', actual: 66.7, unit: '%', detail: '2 of 3', light: 'red', label: 'Attention Required' },
  { key: 'c', item: 'Total Requisitions Received', target: '—', actual: 18, light: null, label: '—' },
  { key: 'd', item: 'Employees Confirmed', target: '> 85%', actual: null, unit: '%', light: null, label: '—' },
];

describe('KpiTable', () => {
  it('shows target, actual with units, detail and a status chip', () => {
    render(<KpiTable kpis={kpis} />);
    expect(screen.getByText('Avg Time to Fill')).toBeInTheDocument();
    expect(screen.getByText('Achieved')).toHaveClass('green');
    expect(screen.getByText('Attention Required')).toHaveClass('red');
    expect(screen.getByText('66.7%')).toBeInTheDocument();
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
    expect(screen.getByText('18')).toBeInTheDocument();
  });
  it('shows a dash instead of a number when there is no data', () => {
    render(<KpiTable kpis={[kpis[3]]} />);
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);
  });
});

describe('MonthPicker', () => {
  it('changes month and year independently', async () => {
    const onChange = vi.fn();
    render(<MonthPicker value="2026-05" onChange={onChange} />);
    await userEvent.selectOptions(screen.getByLabelText('Month'), 'Aug');
    expect(onChange).toHaveBeenLastCalledWith('2026-08');
    await userEvent.selectOptions(screen.getByLabelText('Year'), '2025');
    expect(onChange).toHaveBeenLastCalledWith('2025-05');
  });
});

describe('Tabs', () => {
  it('marks the selected tab and reports clicks', async () => {
    const onChange = vi.fn();
    render(<Tabs tabs={[{ id: 'x', label: 'Tracker' }, { id: 'y', label: 'Dashboard' }]} value="x" onChange={onChange} />);
    expect(screen.getByRole('tab', { name: 'Tracker' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(screen.getByRole('tab', { name: 'Dashboard' }));
    expect(onChange).toHaveBeenCalledWith('y');
  });
});
