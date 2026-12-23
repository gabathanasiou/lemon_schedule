/** Execution dispatcher for Violet's typed read queries (RM-517–519).
 * Every executor is read-only: no dispatch, no project mutation. */
import type { VioletReadQuery } from './types';
import type { VioletQueryContext } from './context';
import type { ScopedField, VioletSubject } from './fieldCatalog';
import { fieldsForSubject } from './fieldCatalog';
import { canonicalSubjectKey, fieldSubjectKey, subjectCategory } from './aggregate';
import {
  clarifyResult, fromRefError, type ReadExecuteOptions, type ReadExecutionResult,
} from './executeShared';
import { executeBudgetSummary, executeCategorySummary, executeDay, executeDayElements } from './executeDays';
import {
  departmentResult, executeBudgetAccountRecord, executeBudgetGlobalRecord, executeBudgetLineRecord,
  executeCast, executeCrewRecord, executeElement, executeElementDayOrdinal, executeFieldRecord, executeLocationRecord,
  resolveSceneForRecord, roleResult, sceneAttrResult, sceneRecordResult,
} from './executeRecords';
import {
  executeAggregate, executeCompareDays, executeCompareEntities, executeCount, executeGroupCount,
  executeMost, executeOrdinal, executeTurnaround,
} from './executeAggregates';

function executeSceneRead(ctx: VioletQueryContext, query: Extract<VioletReadQuery, { kind: 'sceneRecord' }>): ReadExecutionResult {
  const resolved = resolveSceneForRecord(ctx, query.number);
  if ('error' in resolved) return resolved.error;
  const scene = resolved.scene;
  return query.attr
    ? sceneAttrResult(ctx, scene.id, query.attr)
    : sceneRecordResult(ctx, scene.id, scene.id);
}

export function executeReadQuery(
  ctx: VioletQueryContext,
  query: VioletReadQuery,
  options: ReadExecuteOptions = {},
): ReadExecutionResult {
  switch (query.kind) {
    case 'daySummary':
    case 'dayAttr':
      return executeDay(ctx, query, options);
    case 'dayElements':
      return executeDayElements(ctx, query, options);
    case 'categorySummary':
      return executeCategorySummary(ctx, query);
    case 'turnaround':
      return executeTurnaround(ctx, query, options);
    case 'sceneRecord':
      return executeSceneRead(ctx, query);
    case 'castRecord':
      return executeCast(ctx, query, options);
    case 'elementRecord':
      return executeElement(ctx, query);
    case 'roleLookup':
      return roleResult(ctx, query.role, query.dateRef, options);
    case 'departmentRoster':
      return departmentResult(ctx, query.department, query.dateRef, options);
    case 'budgetSummary':
      return executeBudgetSummary(ctx);
    case 'count':
      return executeCount(ctx, query, options);
    case 'aggregate':
      return executeAggregate(ctx, query, options);
    case 'ordinal':
      return executeOrdinal(ctx, query, options);
    case 'elementDayOrdinal':
      return executeElementDayOrdinal(ctx, query);
    case 'most':
      return executeMost(ctx, query);
    case 'groupCount':
      return executeGroupCount(ctx, query);
    case 'compareDays':
      return executeCompareDays(ctx, query, options);
    case 'compareEntities':
      return executeCompareEntities(ctx, query);
    case 'crewRecord':
      return executeCrewRecord(ctx, query.token);
    case 'locationRecord':
      return executeLocationRecord(ctx, query.token);
    case 'budgetLineRecord':
      return executeBudgetLineRecord(ctx, query.token);
    case 'budgetAccountRecord':
      return executeBudgetAccountRecord(ctx, query.token);
    case 'budgetGlobalRecord':
      return executeBudgetGlobalRecord(ctx, query.symbol);
    case 'fieldRecord':
      return executeFieldRecord(ctx, query.scopedId);
    case 'clarify':
      return { reply: clarifyResult(query.message, 'dateRef', []).reply };
    case 'recovery':
      return { reply: clarifyResult(query.message, 'dateRef', []).reply };
  }
}

export function executeReadQueryMeta(ctx: VioletQueryContext, query: VioletReadQuery): { fields: ScopedField[] } {
  const subject = query.kind === 'categorySummary'
    ? 'elements'
    : query.kind === 'daySummary' || query.kind === 'dayAttr' || query.kind === 'dayElements'
    ? 'days'
    : query.kind === 'castRecord' ? 'cast'
      : query.kind === 'sceneRecord' || query.kind === 'ordinal' ? 'scenes'
        : query.kind === 'aggregate' || query.kind === 'most' || query.kind === 'count'
          ? (() => {
              const fieldSubject = fieldSubjectKey(ctx, query.subject);
              if (fieldSubject) return fieldSubject;
              const key = canonicalSubjectKey(ctx, query.subject);
              if (key) {
                const cat = subjectCategory(ctx.project, key);
                return cat === 'cast' ? 'cast' : 'elements';
              }
              return 'production';
            })()
          : 'production';
  return { fields: fieldsForSubject(ctx, subject as VioletSubject) };
}

export { fromRefError };
export type { ReadExecuteOptions, ReadExecutionResult, ReadClarification, ReadClarificationField } from './executeShared';
export type { ScopedField } from './fieldCatalog';
