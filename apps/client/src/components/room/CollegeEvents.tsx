import React, { useState, useEffect, useCallback } from 'react';
import { apiGet, apiPost, apiDelete } from '../../services/api.js';

// ─── Types ─────────────────────────────────────────────────────

type EventType = 'workshop' | 'challenge' | 'hackathon';

interface CollegeEvent {
  id: string;
  college_id: string;
  title: string;
  description: string;
  event_type: EventType;
  starts_at: string;
  ends_at: string;
  capacity: number | null;
  room_nanoid: string | null;
  created_by: string;
  created_at: string;
}

interface CreateEventRequest {
  title: string;
  description?: string;
  event_type: EventType;
  starts_at: string;
  ends_at: string;
  capacity?: number;
  room_nanoid?: string;
}

interface EventRegistrationWithUser {
  id: string;
  user_id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  registered_at: string;
}

interface EventDetailResponse {
  event: CollegeEvent;
  registrations: EventRegistrationWithUser[];
  isRegistered: boolean;
}

// ─── Props ─────────────────────────────────────────────────────

interface CollegeEventsProps {
  collegeId: string;
  isAdmin?: boolean;
  currentUserId?: string;
}

// ─── Helpers ──────────────────────────────────────────────────

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatTime(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

function countdown(date: Date): string {
  const now = new Date();
  const diff = date.getTime() - now.getTime();
  if (diff <= 0) return 'Started';
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  if (days > 0) return `${days}d ${hours}h`;
  const mins = Math.floor((diff % 3600000) / 60000);
  return `${hours}h ${mins}m`;
}

const EVENT_TYPE_LABELS: Record<EventType, string> = {
  workshop: 'Workshop',
  challenge: 'Challenge',
  hackathon: 'Hackathon',
};

const EVENT_TYPE_COLORS: Record<EventType, string> = {
  workshop: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
  challenge: 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300',
  hackathon: 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300',
};

const EVENT_TYPE_ICONS: Record<EventType, string> = {
  workshop: '📚',
  challenge: '⚔️',
  hackathon: '🚀',
};

// ─── EventCard ─────────────────────────────────────────────────

function EventCard({
  event,
  isRegistered,
  registrationsCount,
  onRegister,
  onCancel,
  onDelete,
  onView,
  isAdmin,
}: {
  event: CollegeEvent;
  isRegistered: boolean;
  registrationsCount: number;
  onRegister: () => void;
  onCancel: () => void;
  onDelete: () => void;
  onView: () => void;
  isAdmin: boolean;
}) {
  const startDate = new Date(event.starts_at);
  const endDate = new Date(event.ends_at);
  const now = new Date();
  const isPast = endDate < now;
  const capacityFull = event.capacity !== null && registrationsCount >= event.capacity;

  return (
    <div
      className={`p-4 bg-surface-50 dark:bg-surface-900 rounded-lg border transition-all ${
        isPast
          ? 'border-surface-200 dark:border-surface-700 opacity-60'
          : 'border-surface-200 dark:border-surface-700 hover:border-accent-300 dark:hover:border-accent-700 cursor-pointer'
      }`}
      onClick={onView}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-lg">{EVENT_TYPE_ICONS[event.event_type]}</span>
            <span className={`px-2 py-0.5 text-xs font-semibold rounded-full ${EVENT_TYPE_COLORS[event.event_type]}`}>
              {EVENT_TYPE_LABELS[event.event_type]}
            </span>
            {isPast && (
              <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-surface-200 dark:bg-surface-700 text-surface-500 dark:text-surface-400">
                Past
              </span>
            )}
          </div>
          <h3 className="text-base font-semibold text-surface-900 dark:text-surface-100 truncate">{event.title}</h3>
          {event.description && (
            <p className="mt-1 text-sm text-surface-500 dark:text-surface-400 line-clamp-2">{event.description}</p>
          )}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-surface-500 dark:text-surface-400">
            <span>📅 {formatDate(event.starts_at)}</span>
            <span>🕐 {formatTime(event.starts_at)} – {formatTime(event.ends_at)}</span>
            {!isPast && <span className="text-accent-600 dark:text-accent-400 font-medium">⏳ {countdown(startDate)} until start</span>}
          </div>
          {event.room_nanoid && (
            <a
              href={`/room/${event.room_nanoid}`}
              className="mt-2 inline-flex items-center text-xs text-accent-600 dark:text-accent-400 hover:underline"
              onClick={(e) => e.stopPropagation()}
            >
              🔗 Linked room →
            </a>
          )}
        </div>
        <div className="flex flex-col items-end gap-2 flex-shrink-0">
          {event.capacity !== null && (
            <div className="text-xs text-surface-500 dark:text-surface-400 text-right w-24">
              <div className="flex items-center justify-end gap-1">
                <span>{registrationsCount}</span>
                <span>/</span>
                <span>{event.capacity}</span>
              </div>
              <div className="mt-1 h-1.5 bg-surface-200 dark:bg-surface-700 rounded-full overflow-hidden">
                <div
                  className="h-full bg-accent-500 transition-all"
                  style={{ width: `${Math.min(100, (registrationsCount / (event.capacity || 1)) * 100)}%` }}
                />
              </div>
            </div>
          )}
          {!isPast && isRegistered && (
            <button
              onClick={(e) => { e.stopPropagation(); onCancel(); }}
              className="px-3 py-1.5 text-xs font-medium text-error bg-error/10 rounded-lg hover:bg-error/20 transition-colors"
            >
              Cancel
            </button>
          )}
          {!isPast && !isRegistered && event.capacity === null && (
            <button
              onClick={(e) => { e.stopPropagation(); onRegister(); }}
              className="px-3 py-1.5 text-xs font-medium bg-accent-600 text-white rounded-lg hover:bg-accent-700 transition-colors"
            >
              Register
            </button>
          )}
          {!isPast && !isRegistered && event.capacity !== null && !capacityFull && (
            <button
              onClick={(e) => { e.stopPropagation(); onRegister(); }}
              className="px-3 py-1.5 text-xs font-medium bg-accent-600 text-white rounded-lg hover:bg-accent-700 transition-colors"
            >
              Register
            </button>
          )}
          {!isPast && !isRegistered && event.capacity !== null && capacityFull && (
            <button className="px-3 py-1.5 text-xs font-medium bg-surface-200 dark:bg-surface-700 text-surface-500 dark:text-surface-400 rounded-lg cursor-not-allowed">
              Full
            </button>
          )}
          {isAdmin && (
            <button
              onClick={(e) => { e.stopPropagation(); onDelete(); }}
              className="px-3 py-1.5 text-xs font-medium text-error bg-error/10 rounded-lg hover:bg-error/20 transition-colors"
            >
              Delete
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── CreateEventForm ───────────────────────────────────────────

function CreateEventForm({
  collegeId,
  onCreated,
  onCancel,
}: {
  collegeId: string;
  onCreated: () => void;
  onCancel: () => void;
}) {
  const [formData, setFormData] = useState<CreateEventRequest>({
    title: '',
    description: '',
    event_type: 'workshop',
    starts_at: '',
    ends_at: '',
    capacity: undefined,
    room_nanoid: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      await apiPost(`/colleges/${collegeId}/events`, formData);
      onCreated();
    } catch (err: any) {
      setError(err.message || 'Failed to create event');
    } finally {
      setSubmitting(false);
    }
  };

  const today = new Date();
  today.setMinutes(today.getMinutes() - today.getTimezoneOffset());
  const minDate = today.toISOString().slice(0, 16);

  return (
    <div className="p-4 bg-surface-50 dark:bg-surface-900 rounded-lg border border-surface-200 dark:border-surface-700 animate-slide-down">
      <h3 className="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-4">Create New Event</h3>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1">Title *</label>
          <input
            type="text"
            required
            value={formData.title}
            onChange={(e) => setFormData({ ...formData, title: e.target.value })}
            className="w-full px-3 py-2 bg-white dark:bg-surface-800 border border-surface-300 dark:border-surface-600 rounded-lg text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1">Description</label>
          <textarea
            value={formData.description}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            rows={3}
            className="w-full px-3 py-2 bg-white dark:bg-surface-800 border border-surface-300 dark:border-surface-600 rounded-lg text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent"
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1">Type *</label>
            <select
              value={formData.event_type}
              onChange={(e) => setFormData({ ...formData, event_type: e.target.value as EventType })}
              className="w-full px-3 py-2 bg-white dark:bg-surface-800 border border-surface-300 dark:border-surface-600 rounded-lg text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent"
            >
              <option value="workshop">Workshop</option>
              <option value="challenge">Challenge</option>
              <option value="hackathon">Hackathon</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1">Starts *</label>
            <input
              type="datetime-local"
              required
              min={minDate}
              value={formData.starts_at}
              onChange={(e) => setFormData({ ...formData, starts_at: e.target.value })}
              className="w-full px-3 py-2 bg-white dark:bg-surface-800 border border-surface-300 dark:border-surface-600 rounded-lg text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1">Ends *</label>
            <input
              type="datetime-local"
              required
              min={minDate}
              value={formData.ends_at}
              onChange={(e) => setFormData({ ...formData, ends_at: e.target.value })}
              className="w-full px-3 py-2 bg-white dark:bg-surface-800 border border-surface-300 dark:border-surface-600 rounded-lg text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1">Capacity (optional)</label>
            <input
              type="number"
              min="1"
              value={formData.capacity ?? ''}
              onChange={(e) => setFormData({ ...formData, capacity: e.target.value ? parseInt(e.target.value) : undefined })}
              className="w-full px-3 py-2 bg-white dark:bg-surface-800 border border-surface-300 dark:border-surface-600 rounded-lg text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1">Room NanoID (optional)</label>
            <input
              type="text"
              placeholder="e.g., abc123"
              value={formData.room_nanoid}
              onChange={(e) => setFormData({ ...formData, room_nanoid: e.target.value })}
              className="w-full px-3 py-2 bg-white dark:bg-surface-800 border border-surface-300 dark:border-surface-600 rounded-lg text-surface-900 dark:text-surface-100 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent"
            />
          </div>
        </div>
        {error && <p className="text-sm text-error">{error}</p>}
        <div className="flex gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium bg-surface-200 dark:bg-surface-700 text-surface-700 dark:text-surface-300 rounded-lg hover:bg-surface-300 dark:hover:bg-surface-600 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-2 text-sm font-medium bg-accent-600 text-white rounded-lg hover:bg-accent-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {submitting ? 'Creating...' : 'Create Event'}
          </button>
        </div>
      </form>
    </div>
  );
}

// ─── EventDetailView ──────────────────────────────────────────

function EventDetailView({
  event,
  registrations,
  onClose,
}: {
  event: CollegeEvent;
  registrations: EventRegistrationWithUser[];
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 animate-fade-in">
      <div className="w-full max-w-2xl bg-surface-900 dark:bg-surface-950 rounded-xl border border-surface-700 overflow-hidden animate-scale-in">
        <div className="p-4 border-b border-surface-700 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xl">{EVENT_TYPE_ICONS[event.event_type]}</span>
            <h3 className="text-lg font-semibold text-surface-100">{event.title}</h3>
            <span className={`px-2 py-0.5 text-xs font-semibold rounded-full ${EVENT_TYPE_COLORS[event.event_type]}`}>
              {EVENT_TYPE_LABELS[event.event_type]}
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-surface-400 hover:text-surface-100 transition-colors"
          >
            ✕
          </button>
        </div>
        <div className="p-4 overflow-y-auto max-h-[70vh]">
          <div className="space-y-3 text-sm">
            <div className="flex items-center gap-2 text-surface-400">
              <span>📅</span>
              <span>{formatDate(event.starts_at)} – {formatDate(event.ends_at)}</span>
            </div>
            <div className="flex items-center gap-2 text-surface-400">
              <span>🕐</span>
              <span>{formatTime(event.starts_at)} – {formatTime(event.ends_at)}</span>
            </div>
            {event.capacity && (
              <div className="flex items-center gap-2 text-surface-400">
                <span>👥</span>
                <span>Capacity: {registrations.length} / {event.capacity}</span>
              </div>
            )}
            {event.room_nanoid && (
              <a
                href={`/room/${event.room_nanoid}`}
                className="flex items-center gap-2 text-accent-400 hover:underline text-sm"
              >
                <span>🔗</span>
                <span>Linked room: {event.room_nanoid}</span>
              </a>
            )}
            {event.description && (
              <div className="pt-2 border-t border-surface-700">
                <p className="text-surface-300">{event.description}</p>
              </div>
            )}
          </div>

          {registrations.length > 0 && (
            <div className="mt-6">
              <h4 className="text-sm font-semibold text-surface-300 mb-3">Registrations ({registrations.length})</h4>
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {registrations.map((reg) => (
                  <div key={reg.id} className="flex items-center gap-3 p-2 bg-surface-800/50 rounded-lg">
                    {reg.avatar_url ? (
                      <img src={reg.avatar_url} alt="" className="w-8 h-8 rounded-full" />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-surface-700 flex items-center justify-center">
                        <span className="text-xs font-medium text-surface-400">
                          {reg.display_name?.[0] || reg.username?.[0] || '?'}
                        </span>
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-surface-100 truncate">{reg.display_name || reg.username || 'Anonymous'}</p>
                      <p className="text-xs text-surface-500">@{reg.username || 'unknown'}</p>
                    </div>
                    <span className="text-xs text-surface-500 whitespace-nowrap">{formatDate(reg.registered_at)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Main CollegeEvents Component ──────────────────────────────

export function CollegeEvents({ collegeId, isAdmin = false, currentUserId: _currentUserId }: CollegeEventsProps) {
  const [events, setEvents] = useState<CollegeEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<CollegeEvent | null>(null);
  const [registrations, setRegistrations] = useState<Map<string, EventRegistrationWithUser[]>>(new Map());
  const [userRegistrations, setUserRegistrations] = useState<Set<string>>(new Set());

  const fetchEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        upcoming: (tab === 'upcoming').toString(),
        limit: '50',
      });
      const data = await apiGet<CollegeEvent[]>(`/colleges/${collegeId}/events?${params}`);
      setEvents(data);

      // Fetch registrations for each event
      const regMap = new Map<string, EventRegistrationWithUser[]>();
      const userRegSet = new Set<string>();

      for (const event of data) {
        try {
          const detail = await apiGet<EventDetailResponse>(`/colleges/${collegeId}/events/${event.id}`);
          regMap.set(event.id, detail.registrations);
          if (detail.isRegistered) userRegSet.add(event.id);
        } catch {
          // Ignore individual event detail failures
        }
      }

      setRegistrations(regMap);
      setUserRegistrations(userRegSet);
    } catch (err: any) {
      setError(err.message || 'Failed to load events');
    } finally {
      setLoading(false);
    }
  }, [collegeId, tab]);

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  const handleRegister = async (eventId: string) => {
    try {
      await apiPost(`/colleges/${collegeId}/events/${eventId}/register`, {});
      fetchEvents();
    } catch (err: any) {
      alert(err.message || 'Failed to register');
    }
  };

  const handleCancel = async (eventId: string) => {
    try {
      await apiDelete(`/colleges/${collegeId}/events/${eventId}/register`);
      fetchEvents();
    } catch (err: any) {
      alert(err.message || 'Failed to cancel registration');
    }
  };

  const handleDelete = async (eventId: string) => {
    if (!confirm('Are you sure you want to delete this event?')) return;
    try {
      await apiDelete(`/colleges/${collegeId}/events/${eventId}`);
      fetchEvents();
    } catch (err: any) {
      alert(err.message || 'Failed to delete event');
    }
  };

  const handleView = (event: CollegeEvent) => {
    setSelectedEvent(event);
  };

  // ─── Loading State ──────────────────────────────────────────
  if (loading) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-semibold text-surface-900 dark:text-surface-100">Events</h2>
          {isAdmin && (
            <button className="px-3 py-1 text-sm font-medium bg-accent-600 text-white rounded-lg hover:bg-accent-700 transition-colors">
              + Create Event
            </button>
          )}
        </div>
        {[...Array(3)].map((_, i) => (
          <div key={i} className="animate-pulse">
            <div className="p-4 bg-surface-100 dark:bg-surface-800 rounded-lg">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-6 h-6 bg-surface-200 dark:bg-surface-700 rounded" />
                <div className="w-20 h-5 skeleton" />
              </div>
              <div className="h-4 w-3/4 skeleton mb-2" />
              <div className="h-3 w-1/2 skeleton" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  // ─── Error State ────────────────────────────────────────────
  if (error) {
    return (
      <div className="text-center py-8">
        <p className="text-error mb-4">{error}</p>
        <button
          className="px-4 py-2 bg-accent-600 text-white rounded-lg hover:bg-accent-700 transition-colors"
          onClick={fetchEvents}
        >
          Retry
        </button>
      </div>
    );
  }

  // ─── Empty State ────────────────────────────────────────────
  if (events.length === 0 && !showCreateForm) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold text-surface-900 dark:text-surface-100">Events</h2>
          <div className="flex gap-2">
            {isAdmin && (
              <button
                onClick={() => setShowCreateForm(true)}
                className="px-3 py-1 text-sm font-medium bg-accent-600 text-white rounded-lg hover:bg-accent-700 transition-colors"
              >
                + Create Event
              </button>
            )}
            <div className="flex rounded-lg overflow-hidden border border-surface-200 dark:border-surface-700">
              <button
                className={`px-3 py-1 text-sm transition-colors ${
                  tab === 'upcoming'
                    ? 'bg-accent-600 text-white'
                    : 'bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-300'
                }`}
                onClick={() => setTab('upcoming')}
              >
                Upcoming
              </button>
              <button
                className={`px-3 py-1 text-sm transition-colors ${
                  tab === 'past'
                    ? 'bg-accent-600 text-white'
                    : 'bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-300'
                }`}
                onClick={() => setTab('past')}
              >
                Past
              </button>
            </div>
          </div>
        </div>
        <div className="text-center py-12 text-surface-400">
          <div className="text-4xl mb-2">📅</div>
          <p className="text-lg font-medium text-surface-300 dark:text-surface-400">
            {tab === 'upcoming' ? 'No upcoming events' : 'No past events'}
          </p>
          {isAdmin && tab === 'upcoming' && (
            <p className="text-sm mt-1">Create your first event to get started!</p>
          )}
        </div>
      </div>
    );
  }

  // ─── Events List ────────────────────────────────────────────
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold text-surface-900 dark:text-surface-100">Events</h2>
        <div className="flex gap-2">
          {isAdmin && (
            <button
              onClick={() => setShowCreateForm(true)}
              className="px-3 py-1 text-sm font-medium bg-accent-600 text-white rounded-lg hover:bg-accent-700 transition-colors"
            >
              + Create Event
            </button>
          )}
          <div className="flex rounded-lg overflow-hidden border border-surface-200 dark:border-surface-700">
            <button
              className={`px-3 py-1 text-sm transition-colors ${
                tab === 'upcoming'
                  ? 'bg-accent-600 text-white'
                  : 'bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-300'
              }`}
              onClick={() => setTab('upcoming')}
            >
              Upcoming
            </button>
            <button
              className={`px-3 py-1 text-sm transition-colors ${
                tab === 'past'
                  ? 'bg-accent-600 text-white'
                  : 'bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-300'
              }`}
              onClick={() => setTab('past')}
            >
              Past
            </button>
          </div>
        </div>
      </div>

      {showCreateForm && (
        <CreateEventForm
          collegeId={collegeId}
          onCreated={() => {
            setShowCreateForm(false);
            fetchEvents();
          }}
          onCancel={() => setShowCreateForm(false)}
        />
      )}

      <div className="space-y-3">
        {events.map((event) => (
          <EventCard
            key={event.id}
            event={event}
            isRegistered={userRegistrations.has(event.id)}
            registrationsCount={registrations.get(event.id)?.length ?? 0}
            onRegister={() => handleRegister(event.id)}
            onCancel={() => handleCancel(event.id)}
            onDelete={() => handleDelete(event.id)}
            onView={() => handleView(event)}
            isAdmin={isAdmin}
          />
        ))}
      </div>

      {selectedEvent && (
        <EventDetailView
          event={selectedEvent}
          registrations={registrations.get(selectedEvent.id) ?? []}
          onClose={() => setSelectedEvent(null)}
        />
      )}
    </div>
  );
}