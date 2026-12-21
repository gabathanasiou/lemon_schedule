/** Human-readable before/after change rows for one Violet review plan. */
import type { Project } from '../../types';
import { isRedactedRate } from './money';
import { sceneLabel } from '../a11yLabels';
import { formatDuration } from '../timeUtils';
import { formatDateKey } from './dates';
import { dayHeading, displayTime, findDay, snapshotSchedule } from './project';
import { resolveElementReference } from './references';
import type { VioletPlan } from './plans';

export interface VioletReviewChanges {
  title: string;
  changes: { id: string; label: string; before: string; value: string }[];
}

export function reviewChangesFor(plan: VioletPlan, project: Project | null): VioletReviewChanges {
  const request = plan.request;
  const snap = project ? snapshotSchedule(project) : null;
  if (request.kind === 'day.setCall') {
    const day = snap ? findDay(snap, request.date) : undefined;
    return {
      title: day ? dayHeading(day) : formatDateKey(request.date),
      changes: [{
        id: 'call', label: 'Day call',
        before: displayTime(day?.callTime || '08:00'),
        value: displayTime(request.time),
      }],
    };
  }
  if (request.kind === 'crewRole.create') {
    return {
      title: `New crew role · ${request.label}`,
      changes: [
        { id: 'role', label: 'Crew role', before: '—', value: request.label },
        { id: 'department', label: 'Department', before: '—', value: request.department || 'Other' },
      ],
    };
  }
  if (request.kind === 'scene.moveSelected') {
    const sceneById = new Map((project?.scenes || []).map(scene => [scene.id, scene]));
    const targetDay = snap ? findDay(snap, request.date) : undefined;
    return {
      title: `${request.sceneIds.length} selected scene${request.sceneIds.length === 1 ? '' : 's'}`,
      changes: request.sceneIds.map(sceneId => {
        const scene = sceneById.get(sceneId);
        const sourceDay = snap?.days.find(day => day.scenes.some(entry => entry.scene.id === sceneId));
        return {
          id: `scene:${sceneId}`,
          label: scene ? sceneLabel(scene) : sceneId,
          before: sourceDay ? dayHeading(sourceDay) : 'Boneyard',
          value: targetDay ? `${dayHeading(targetDay)} · end` : formatDateKey(request.date),
        };
      }),
    };
  }
  if (request.kind === 'day.addNote') {
    const day = snap ? findDay(snap, request.date) : undefined;
    return {
      title: day ? dayHeading(day) : formatDateKey(request.date),
      changes: [{ id: 'note', label: 'Note', before: '—', value: request.text }],
    };
  }
  if (request.kind === 'day.addBreak') {
    const day = snap ? findDay(snap, request.date) : undefined;
    return {
      title: day ? dayHeading(day) : formatDateKey(request.date),
      changes: [{
        id: 'break', label: 'Break',
        before: '—',
        value: `${(request.label || 'BREAK').toUpperCase()} · ${formatDuration(request.minutes)}`,
      }],
    };
  }
  if (request.kind === 'scene.setDuration') {
    const scene = (project?.scenes || []).find(s =>
      String(s.sceneNumber ?? '').trim().toLowerCase() === request.sceneNumber.trim().toLowerCase());
    const version = project?.versions.find(v => v.id === project.activeVersionId) || project?.versions[0];
    const row = scene ? version?.rows.find(r => r.type === 'SCENE' && r.sceneId === scene.id) : undefined;
    return {
      title: scene ? sceneLabel(scene) : `Scene ${request.sceneNumber}`,
      changes: [{
        id: 'duration', label: 'Duration',
        before: row?.estimatedDuration ? formatDuration(row.estimatedDuration) : 'Missing',
        value: formatDuration(request.minutes),
      }],
    };
  }
  if (request.kind === 'cast.bookingTerms') {
    const member = (project?.castMembers || []).find(item => String(item.id) === String(request.castId));
    return {
      title: `Booking terms · ${member ? `${member.id}. ${member.name || ''}`.trim() : `cast ${request.castId}`}`,
      changes: [
        { id: 'rate', label: 'Rate', before: member && isRedactedRate(member.rate, member.per) ? 'Redacted' : member?.rate || 'Unset', value: request.rate || 'Unset' },
        { id: 'per', label: 'Per', before: member && isRedactedRate(member.rate, member.per) ? 'Redacted' : member?.per || 'Unset', value: request.per || 'Unset' },
      ],
    };
  }
  if (request.kind === 'cast.create') {
    const createdId = plan.action.type === 'ADD_CAST_MEMBER' ? plan.action.payload.id : '';
    return {
      title: `New cast member · ${request.name}`,
      changes: [
        { id: 'name', label: 'Cast name', before: '—', value: request.name },
        { id: 'boardId', label: 'Board ID', before: '—', value: createdId || 'Next free' },
        { id: 'rate', label: 'Rate', before: '—', value: request.rate || 'Unset' },
        { id: 'per', label: 'Per', before: '—', value: request.per || 'Unset' },
      ],
    };
  }
  if (request.kind === 'link.add') {
    const labelFor = (category: string, key: string) => {
      const res = project ? resolveElementReference(project, `${category} ${key}`) : { kind: 'not_found' as const, message: '' };
      return res.kind === 'resolved' ? res.ref.label : key;
    };
    const anchorLabel = labelFor(request.anchorCategory, request.anchorKey);
    const linkedLabel = labelFor(request.linkedCategory, request.linkedKey);
    return {
      title: `Link · ${anchorLabel} → ${linkedLabel}`,
      changes: [{ id: 'link', label: 'Link', before: '—', value: `${anchorLabel} → ${linkedLabel}` }],
    };
  }
  if (request.kind === 'rule.add') {
    const member = (project?.castMembers || []).find(item => String(item.id) === String(request.castId));
    const castLabel = member ? `${member.id}. ${member.name || ''}`.trim() : `cast ${request.castId}`;
    return {
      title: `Availability rule · ${castLabel}`,
      changes: [{
        id: 'rule', label: 'Availability rule', before: '—',
        value: `${castLabel} · ${formatDateKey(request.date)} · Date restriction`,
      }],
    };
  }
  if (request.kind === 'day.setLocation') {
    const day = snap ? findDay(snap, request.date) : undefined;
    const location = (project?.locations || []).find(loc => loc.id === request.locationId);
    return {
      title: day ? dayHeading(day) : formatDateKey(request.date),
      changes: [{
        id: 'location', label: 'Master location',
        before: day?.masterLocation?.name || 'Unset',
        value: location?.name || request.locationId,
      }],
    };
  }
  if (request.kind === 'day.setAnnouncement') {
    const day = snap ? findDay(snap, request.date) : undefined;
    return {
      title: day ? dayHeading(day) : formatDateKey(request.date),
      changes: [{ id: 'announcement', label: 'Day note / announcement', before: day?.meta.note || 'None', value: request.text }],
    };
  }
  if (request.kind === 'crew.assignRole') {
    const person = Object.values(project?.crew || {}).flat().find(item => item.id === request.personId);
    const fromLabel = (project?.crewRoles || []).find(role => role.key === request.fromRole)?.label || request.fromRole;
    const toLabel = (project?.crewRoles || []).find(role => role.key === request.toRole)?.label || request.toRole;
    return {
      title: `Role assignment · ${person?.name || request.personId}`,
      changes: [{ id: 'role', label: 'Role', before: fromLabel, value: toLabel }],
    };
  }
  if (request.kind === 'budget.setGlobal') {
    const global = (project?.budget?.globals || []).find(item => item.id === request.globalId);
    return {
      title: `Budget global · ${global?.symbol || request.symbol}`,
      changes: [{
        id: 'global', label: 'Global value',
        before: String(global?.value ?? 0),
        value: String(request.value),
      }],
    };
  }
  if (request.kind === 'duplicateSchedule') {
    const source = (project?.versions || []).find(version => version.id === request.sourceVersionId);
    const labels = request.sceneIds.map(sceneId => {
      const scene = (project?.scenes || []).find(item => item.id === sceneId);
      return scene ? sceneLabel(scene) : sceneId;
    });
    const targetDay = snap ? findDay(snap, request.targetDate) : undefined;
    const newWarnings = plan.warnings.length;
    return {
      title: `Duplicate schedule · ${request.name}`,
      changes: [
        { id: 'copy', label: '1. Duplicate version', before: source?.name || request.sourceVersionId, value: request.name },
        { id: 'move', label: '2. Move on copy', before: '—', value: labels.join(', ') + ` → ${targetDay ? dayHeading(targetDay) : formatDateKey(request.targetDate)}` },
        { id: 'conflicts', label: '3. Conflicts on copy', before: '—', value: newWarnings ? `${newWarnings} new rule warning${newWarnings === 1 ? '' : 's'}` : 'No new rule warnings' },
        { id: 'publish', label: '4. Atomic publish', before: 'Current active version', value: `${request.name} active · original unchanged · one undo` },
      ],
    };
  }
  if (request.kind === 'scene.move') {
    const scene = (project?.scenes || []).find(s =>
      String(s.sceneNumber ?? '').trim().toLowerCase() === request.sceneNumber.trim().toLowerCase());
    const sourceDay = snap?.days.find(d => d.scenes.some(entry => entry.scene.id === scene?.id));
    const targetDay = snap ? findDay(snap, request.date) : undefined;
    return {
      title: scene ? sceneLabel(scene) : `Scene ${request.sceneNumber}`,
      changes: [{
        id: 'scene', label: 'Schedule',
        before: sourceDay ? dayHeading(sourceDay) : 'Boneyard',
        value: targetDay ? `${dayHeading(targetDay)} · end` : formatDateKey(request.date),
      }],
    };
  }
  return { title: 'Draft change', changes: [] };
}
