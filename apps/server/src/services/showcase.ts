/**
 * Showcase Service — Published recordings as tutorials with annotations.
 *
 * Handles showcase CRUD, publishing, and annotations.
 */
import { supabase } from './supabase.js';
import { logger } from '../lib/logger.js';
import type {
  Showcase,
  ShowcaseAnnotation,
  ShowcaseWithAnnotations,
  CreateShowcaseRequest,
  UpdateShowcaseRequest,
  CreateAnnotationRequest,
} from '@kodepad/shared';

const SLUG_LENGTH = 8;

// ─── Helpers ────────────────────────────────────────────────────────

/**
 * Generate an 8-char nanoid-style slug.
 */
function generateSlug(): string {
  // Use crypto.randomUUID for entropy, take first 8 hex chars
  return crypto.randomUUID().replace(/-/g, '').slice(0, SLUG_LENGTH);
}

/**
 * Ensure slug is unique (retry on collision).
 */
async function generateUniqueSlug(): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const slug = generateSlug();
    const { data: existing } = await supabase
      .from('showcases')
      .select('id')
      .eq('slug', slug)
      .maybeSingle();
    if (!existing) return slug;
  }
  throw new Error('Failed to generate unique slug after retries');
}

// ─── Showcase CRUD ──────────────────────────────────────────────────

/**
 * Create a new showcase from a room recording.
 * Only room owner can call this.
 */
export async function createShowcase(
  roomId: string,
  userId: string,
  data: CreateShowcaseRequest,
): Promise<{ success: boolean; message: string; showcase?: Showcase }> {
  const { title, description } = data;

  if (!title || title.trim().length === 0) {
    return { success: false, message: 'Title is required' };
  }

  // Check room exists and has recording segments
  const { data: room, error: roomErr } = await supabase
    .from('rooms')
    .select('id, owner_id, title, nanoid')
    .eq('id', roomId)
    .single();

  if (roomErr || !room) {
    return { success: false, message: 'Room not found' };
  }

  if (room.owner_id !== userId) {
    return { success: false, message: 'Only room owner can create showcase' };
  }

  // Check recording exists
  const { data: hasRecording } = await supabase
    .from('recording_segments')
    .select('id')
    .eq('room_id', roomId)
    .limit(1)
    .maybeSingle();

  if (!hasRecording) {
    return { success: false, message: 'Room has no recording to showcase' };
  }

  // Check if showcase already exists for this room
  const { data: existing } = await supabase
    .from('showcases')
    .select('id')
    .eq('room_id', roomId)
    .maybeSingle();

  if (existing) {
    return { success: false, message: 'Showcase already exists for this room' };
  }

  const slug = await generateUniqueSlug();

  const { data: showcase, error } = await supabase
    .from('showcases')
    .insert({
      room_id: roomId,
      slug,
      title: title.trim(),
      description: description?.trim() ?? '',
      created_by: userId,
    })
    .select()
    .single();

  if (error || !showcase) {
    logger.error('Failed to create showcase', { error: error?.message, roomId, userId });
    return { success: false, message: 'Failed to create showcase' };
  }

  return { success: true, message: 'Showcase created', showcase };
}

/**
 * Publish or unpublish a showcase.
 */
export async function publishShowcase(
  showcaseId: string,
  publish: boolean,
): Promise<{ success: boolean; message: string }> {
  const { error } = await supabase
    .from('showcases')
    .update({
      is_published: publish,
      published_at: publish ? new Date().toISOString() : null,
    })
    .eq('id', showcaseId);

  if (error) {
    logger.error('Failed to publish showcase', { error: error.message, showcaseId });
    return { success: false, message: 'Failed to update showcase' };
  }

  return { success: true, message: publish ? 'Showcase published' : 'Showcase unpublished' };
}

/**
 * Get a showcase by slug with annotations.
 * If not published, only creator can access.
 */
export async function getShowcaseBySlug(
  slug: string,
  viewerId?: string,
): Promise<ShowcaseWithAnnotations | null> {
  const { data: showcase, error } = await supabase
    .from('showcases')
    .select('*, showcase_annotations(*)')
    .eq('slug', slug)
    .maybeSingle();

  if (error || !showcase) return null;

  // Check access
  if (!showcase.is_published) {
    if (!viewerId || showcase.created_by !== viewerId) {
      return null; // Not found for unauthorized viewers
    }
  }

  // Fetch room info
  const { data: room } = await supabase
    .from('rooms')
    .select('title, nanoid')
    .eq('id', showcase.room_id)
    .single();

  return {
    ...showcase,
    annotations: (showcase as any).showcase_annotations ?? [],
    room_title: room?.title,
    room_nanoid: room?.nanoid,
  };
}

/**
 * List showcases created by a user.
 */
export async function getUserShowcases(
  userId: string,
): Promise<Showcase[]> {
  const { data, error } = await supabase
    .from('showcases')
    .select('*')
    .eq('created_by', userId)
    .order('created_at', { ascending: false });

  if (error) {
    logger.error('Failed to get user showcases', { error: error.message, userId });
    return [];
  }

  return data ?? [];
}

/**
 * Update showcase metadata (title, description).
 */
export async function updateShowcase(
  showcaseId: string,
  userId: string,
  data: UpdateShowcaseRequest,
): Promise<{ success: boolean; message: string }> {
  // Verify ownership
  const { data: showcase } = await supabase
    .from('showcases')
    .select('id, created_by')
    .eq('id', showcaseId)
    .maybeSingle();

  if (!showcase || showcase.created_by !== userId) {
    return { success: false, message: 'Not authorized' };
  }

  const updates: Record<string, unknown> = {};
  if (data.title !== undefined) updates.title = data.title.trim();
  if (data.description !== undefined) updates.description = data.description.trim();
  if (data.is_published !== undefined) updates.is_published = data.is_published;
  if (data.is_published === true) updates.published_at = new Date().toISOString();
  if (data.is_published === false) updates.published_at = null;

  if (Object.keys(updates).length === 0) {
    return { success: false, message: 'No fields to update' };
  }

  const { error } = await supabase
    .from('showcases')
    .update(updates)
    .eq('id', showcaseId);

  if (error) {
    logger.error('Failed to update showcase', { error: error.message, showcaseId });
    return { success: false, message: 'Failed to update showcase' };
  }

  return { success: true, message: 'Showcase updated' };
}

// ─── Annotations ────────────────────────────────────────────────────

/**
 * Add an annotation to a showcase.
 */
export async function addAnnotation(
  showcaseId: string,
  userId: string,
  data: CreateAnnotationRequest,
): Promise<{ success: boolean; message: string; annotation?: ShowcaseAnnotation }> {
  // Verify ownership
  const { data: showcase } = await supabase
    .from('showcases')
    .select('id, created_by')
    .eq('id', showcaseId)
    .maybeSingle();

  if (!showcase || showcase.created_by !== userId) {
    return { success: false, message: 'Not authorized' };
  }

  const { segment_index, timestamp_offset_ms, label, markdown } = data;

  if (!label || label.trim().length === 0) {
    return { success: false, message: 'Label is required' };
  }

  const { data: annotation, error } = await supabase
    .from('showcase_annotations')
    .insert({
      showcase_id: showcaseId,
      segment_index,
      timestamp_offset_ms,
      label: label.trim(),
      markdown: markdown?.trim() ?? '',
    })
    .select()
    .single();

  if (error || !annotation) {
    logger.error('Failed to add annotation', { error: error?.message, showcaseId });
    return { success: false, message: 'Failed to add annotation' };
  }

  return { success: true, message: 'Annotation added', annotation };
}

/**
 * Delete an annotation.
 */
export async function deleteAnnotation(
  annotationId: string,
  userId: string,
): Promise<{ success: boolean; message: string }> {
  const { data: annotation } = await supabase
    .from('showcase_annotations')
    .select('id, showcase_id, showcase:showcases!inner(created_by)')
    .eq('id', annotationId)
    .maybeSingle();

  if (!annotation) {
    return { success: false, message: 'Annotation not found' };
  }

  const showcaseArr = annotation.showcase as unknown as Array<{ created_by: string }> | null;
  const showcase = Array.isArray(showcaseArr) ? showcaseArr[0] : undefined;
  if (showcase?.created_by !== userId) {
    return { success: false, message: 'Not authorized' };
  }

  const { error } = await supabase
    .from('showcase_annotations')
    .delete()
    .eq('id', annotationId);

  if (error) {
    logger.error('Failed to delete annotation', { error: error.message, annotationId });
    return { success: false, message: 'Failed to delete annotation' };
  }

  return { success: true, message: 'Annotation deleted' };
}