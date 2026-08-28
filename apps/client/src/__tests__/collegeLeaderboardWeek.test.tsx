/**
 * College leaderboard week-tab tests.
 *
 * "Previous Week" moved the highlight and then refetched the current week: the
 * effect asked for `getWeekString()` with no offset whatever the tab said. These
 * tests pin that each tab requests its own week, that the tabs stay reachable from
 * every state of the panel, and that a week switch cannot leave the other week's
 * rank card on screen.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

const { mockApiGet } = vi.hoisted(() => ({ mockApiGet: vi.fn() }));

vi.mock('../services/api', () => ({ apiGet: mockApiGet }));

import { CollegeLeaderboard } from '../components/room/CollegeLeaderboard';

/**
 * The `YYYY-WW` key the component should ask for, `offset` weeks from now.
 * Duplicated from the component on purpose: the assertion has to be able to
 * disagree with it.
 */
function weekKey(offset: number): string {
  const now = new Date();
  now.setUTCDate(now.getUTCDate() + offset * 7);
  const year = now.getUTCFullYear();
  const startOfYear = new Date(Date.UTC(year, 0, 1));
  const diff = now.getTime() - startOfYear.getTime();
  const week = Math.ceil((diff / 86400000 + startOfYear.getUTCDay() + 1) / 7);
  return `${year}-${String(week).padStart(2, '0')}`;
}

const THIS_WEEK = weekKey(0);
const LAST_WEEK = weekKey(-1);

function entry(overrides: Record<string, unknown> = {}) {
  return {
    rank: 1,
    user_id: 'u1',
    username: 'ada',
    display_name: 'Ada',
    avatar_url: null,
    score: 40,
    breakdown: { room_create: 1, contribution_approved: 1, execution_run: 1, room_join: 1 },
    ...overrides,
  };
}

/** The `week` query parameter of a request URL. */
function weekOf(url: string): string {
  return new URLSearchParams(url.slice(url.indexOf('?') + 1)).get('week') ?? '';
}

/** Whether a URL is the personal-rank endpoint rather than the table. */
function isMine(url: string): boolean {
  return url.includes('/leaderboard/me');
}

/** The weeks the table endpoint was asked for, in order. */
function weeksRequested(): string[] {
  return mockApiGet.mock.calls
    .map(([url]) => String(url))
    .filter((url) => !isMine(url))
    .map(weekOf);
}

/** Answer both endpoints from a per-week fixture. */
function serve(byWeek: Record<string, { entries: unknown[]; mine: unknown }>) {
  mockApiGet.mockImplementation(async (url: string) => {
    const fixture = byWeek[weekOf(url)] ?? { entries: [], mine: null };
    return isMine(url) ? fixture.mine : fixture.entries;
  });
}

function mount() {
  render(<CollegeLeaderboard collegeId="college-1" />);
}

/** The tab buttons, by their accessible label. */
function tab(name: 'This Week' | 'Previous Week') {
  return screen.getByRole('button', { name });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('CollegeLeaderboard — which week each tab asks for', () => {
  it('asks for the current week on mount', async () => {
    serve({ [THIS_WEEK]: { entries: [entry()], mine: null } });

    mount();

    await waitFor(() => expect(screen.getByText('Ada')).toBeInTheDocument());
    expect(weeksRequested()).toEqual([THIS_WEEK]);
  });

  it('asks for the week before when Previous Week is picked', async () => {
    serve({
      [THIS_WEEK]: { entries: [entry({ display_name: 'Ada' })], mine: null },
      [LAST_WEEK]: { entries: [entry({ user_id: 'u2', display_name: 'Grace' })], mine: null },
    });

    mount();
    await waitFor(() => expect(screen.getByText('Ada')).toBeInTheDocument());

    fireEvent.click(tab('Previous Week'));

    // The bug: this second request also carried the current week.
    await waitFor(() => expect(screen.getByText('Grace')).toBeInTheDocument());
    expect(weeksRequested()).toEqual([THIS_WEEK, LAST_WEEK]);
    expect(LAST_WEEK).not.toBe(THIS_WEEK);
  });

  it('goes back to the current week when This Week is picked again', async () => {
    serve({
      [THIS_WEEK]: { entries: [entry({ display_name: 'Ada' })], mine: null },
      [LAST_WEEK]: { entries: [entry({ user_id: 'u2', display_name: 'Grace' })], mine: null },
    });

    mount();
    await waitFor(() => expect(screen.getByText('Ada')).toBeInTheDocument());
    fireEvent.click(tab('Previous Week'));
    await waitFor(() => expect(screen.getByText('Grace')).toBeInTheDocument());

    fireEvent.click(tab('This Week'));

    await waitFor(() => expect(screen.getByText('Ada')).toBeInTheDocument());
    expect(weeksRequested()).toEqual([THIS_WEEK, LAST_WEEK, THIS_WEEK]);
  });

  it('retries the week on screen, not the current one', async () => {
    mockApiGet.mockImplementation(async (url: string) => {
      if (weekOf(url) === LAST_WEEK) throw new Error('502');
      return isMine(url) ? null : [entry()];
    });

    mount();
    await waitFor(() => expect(screen.getByText('Ada')).toBeInTheDocument());
    fireEvent.click(tab('Previous Week'));
    await waitFor(() => expect(screen.getByText('Failed to load leaderboard')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(weeksRequested()).toEqual([THIS_WEEK, LAST_WEEK, LAST_WEEK]));
  });
});

describe('CollegeLeaderboard — the tabs stay usable', () => {
  it('shows both tabs while a week is still loading', async () => {
    mockApiGet.mockImplementation(() => new Promise(() => {}));

    mount();

    expect(tab('This Week')).toHaveAttribute('aria-pressed', 'true');
    expect(tab('Previous Week')).toHaveAttribute('aria-pressed', 'false');
  });

  it('keeps the highlight on the tab that is actually being shown', async () => {
    serve({});

    mount();
    await waitFor(() => expect(screen.getByText('No activity this week')).toBeInTheDocument());
    fireEvent.click(tab('Previous Week'));

    await waitFor(() => expect(tab('Previous Week')).toHaveAttribute('aria-pressed', 'true'));
    expect(tab('This Week')).toHaveAttribute('aria-pressed', 'false');
  });

  it('offers a way out of a week with no activity', async () => {
    serve({ [THIS_WEEK]: { entries: [entry()], mine: null } });

    mount();
    await waitFor(() => expect(screen.getByText('Ada')).toBeInTheDocument());
    fireEvent.click(tab('Previous Week'));

    // The empty state used to render no tabs at all, so this was a dead end.
    await waitFor(() => expect(screen.getByText('No activity last week')).toBeInTheDocument());
    fireEvent.click(tab('This Week'));

    await waitFor(() => expect(screen.getByText('Ada')).toBeInTheDocument());
  });

  it('names the week the empty state is talking about', async () => {
    serve({});

    mount();
    await waitFor(() => expect(screen.getByText('No activity this week')).toBeInTheDocument());
    fireEvent.click(tab('Previous Week'));

    await waitFor(() => expect(screen.getByText('No activity last week')).toBeInTheDocument());
  });

  it('shows both tabs when a week fails to load', async () => {
    mockApiGet.mockRejectedValue(new Error('502'));

    mount();

    await waitFor(() => expect(screen.getByText('Failed to load leaderboard')).toBeInTheDocument());
    expect(tab('This Week')).toBeInTheDocument();
    expect(tab('Previous Week')).toBeInTheDocument();
  });
});

describe('CollegeLeaderboard — no week wears another week rank', () => {
  it('drops the rank card when the new week has no rank', async () => {
    serve({
      [THIS_WEEK]: { entries: [entry()], mine: entry({ rank: 3, score: 99 }) },
      [LAST_WEEK]: { entries: [entry({ user_id: 'u2', display_name: 'Grace' })], mine: null },
    });

    mount();
    await waitFor(() => expect(screen.getByText('Your rank')).toBeInTheDocument());

    fireEvent.click(tab('Previous Week'));

    // Assigning only when a rank came back left this card above the new table,
    // crediting the previous week points to the week on screen.
    await waitFor(() => expect(screen.getByText('Grace')).toBeInTheDocument());
    expect(screen.queryByText('Your rank')).not.toBeInTheDocument();
  });

  it('ignores a slower request for a week the user has left', async () => {
    const pending: Record<string, (value: unknown) => void> = {};
    mockApiGet.mockImplementation(
      (url: string) =>
        new Promise((resolve) => {
          const week = weekOf(url);
          const value = isMine(url)
            ? null
            : [entry({ user_id: week, display_name: week === THIS_WEEK ? 'Ada' : 'Grace' })];
          pending[`${week}:${isMine(url) ? 'me' : 'list'}`] = () => resolve(value);
        }),
    );

    mount();
    fireEvent.click(tab('Previous Week'));

    // Last week answers first, then the current week finally lands.
    pending[`${LAST_WEEK}:list`]();
    pending[`${LAST_WEEK}:me`]();
    await waitFor(() => expect(screen.getByText('Grace')).toBeInTheDocument());

    pending[`${THIS_WEEK}:list`]();
    pending[`${THIS_WEEK}:me`]();

    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText('Grace')).toBeInTheDocument();
    expect(screen.queryByText('Ada')).not.toBeInTheDocument();
  });
});
