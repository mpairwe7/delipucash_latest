/**
 * Server-side validation for survey conditional logic.
 *
 * ESM port of the pure validation half of the client's
 * DelipuCash/utils/conditionalLogic.ts (the client is TypeScript and can't be
 * imported by the .mjs server). The rule SHAPE matches the evaluator already
 * embedded in submitSurveyResponse:
 *   { logicType: 'all'|'any', rules: [{ sourceQuestionId, operator, value? }] }
 *
 * Catches: references to nonexistent questions, self-references, forward
 * references (branching may only look backward), circular dependencies, and
 * malformed rule objects. Returns an array of { questionIndex, ruleIndex,
 * message } — empty means valid.
 */

const VALID_OPERATORS = new Set([
  'equals',
  'not_equals',
  'contains',
  'greater_than',
  'less_than',
  'is_empty',
  'is_not_empty',
]);

const VALID_LOGIC_TYPES = new Set(['all', 'any']);
const MAX_RULES_PER_QUESTION = 50;

export function validateConditionalLogic(questions) {
  if (!Array.isArray(questions)) {
    return [{ questionIndex: -1, ruleIndex: -1, message: 'Questions must be an array' }];
  }

  const errors = [];
  const questionIds = new Set();
  const questionOrder = new Map();
  questions.forEach((q, i) => {
    const id = q?.id;
    if (typeof id !== 'string' || !id) {
      errors.push({ questionIndex: i, ruleIndex: -1, message: 'Question must have a non-empty string id' });
      return;
    }
    if (questionIds.has(id)) {
      errors.push({ questionIndex: i, ruleIndex: -1, message: `Duplicate question id: ${id}` });
      return;
    }
    questionIds.add(id);
    questionOrder.set(id, i);
  });

  questions.forEach((question, questionIndex) => {
    const logic = question?.conditionalLogic;
    if (logic == null) return;

    if (typeof logic !== 'object' || Array.isArray(logic) || !Array.isArray(logic.rules)) {
      errors.push({ questionIndex, ruleIndex: -1, message: 'conditionalLogic must be { logicType, rules[] }' });
      return;
    }
    if (logic.rules.length === 0) return;

    if (logic.rules.length > MAX_RULES_PER_QUESTION) {
      errors.push({
        questionIndex,
        ruleIndex: -1,
        message: `conditionalLogic cannot exceed ${MAX_RULES_PER_QUESTION} rules per question`,
      });
      return;
    }

    if (logic.logicType !== undefined && !VALID_LOGIC_TYPES.has(logic.logicType)) {
      errors.push({ questionIndex, ruleIndex: -1, message: `logicType must be 'all' or 'any'` });
    }

    logic.rules.forEach((rule, ruleIndex) => {
      if (!rule || typeof rule !== 'object' || typeof rule.sourceQuestionId !== 'string') {
        errors.push({ questionIndex, ruleIndex, message: 'Rule must have a sourceQuestionId' });
        return;
      }
      if (!VALID_OPERATORS.has(rule.operator)) {
        errors.push({ questionIndex, ruleIndex, message: `Unknown operator: ${String(rule.operator)}` });
        return;
      }
      if (!questionIds.has(rule.sourceQuestionId)) {
        errors.push({ questionIndex, ruleIndex, message: 'Rule references a question that does not exist' });
        return;
      }
      if (rule.sourceQuestionId === question.id) {
        errors.push({ questionIndex, ruleIndex, message: 'Question cannot reference itself in conditional logic' });
        return;
      }
      const sourceOrder = questionOrder.get(rule.sourceQuestionId) ?? -1;
      if (sourceOrder >= questionIndex) {
        errors.push({
          questionIndex,
          ruleIndex,
          message: 'Conditional logic can only reference questions that appear before this one',
        });
      }
    });
  });

  // Cycle check (structurally impossible once backward-only holds, kept as a
  // safety net — mirrors the client validator).
  const visited = new Set();
  const visiting = new Set();
  const byId = new Map(questions.map((q) => [q.id, q]));

  function hasCycle(qId, questionIndex) {
    if (visiting.has(qId)) return true;
    if (visited.has(qId)) return false;
    visiting.add(qId);
    const q = byId.get(qId);
    const rules = q?.conditionalLogic?.rules;
    if (Array.isArray(rules)) {
      for (const rule of rules) {
        if (rule && typeof rule.sourceQuestionId === 'string' && byId.has(rule.sourceQuestionId)) {
          if (hasCycle(rule.sourceQuestionId, questionIndex)) {
            errors.push({ questionIndex, ruleIndex: 0, message: 'Circular dependency detected in conditional logic' });
            visiting.delete(qId);
            return true;
          }
        }
      }
    }
    visiting.delete(qId);
    visited.add(qId);
    return false;
  }

  questions.forEach((q, i) => {
    if (Array.isArray(q.conditionalLogic?.rules) && q.conditionalLogic.rules.length > 0) {
      hasCycle(q.id, i);
    }
  });

  return errors;
}

/**
 * Rewrite every rule's sourceQuestionId through an id map (builder clientId →
 * created DB UUID). Returns a NEW logic object; null/undefined pass through.
 * Throws on an unresolvable reference — callers validate first, so this firing
 * means a bug, and the surrounding transaction must roll back.
 */
export function remapConditionalLogicIds(logic, idMap) {
  if (logic == null) return logic;
  if (typeof logic !== 'object' || Array.isArray(logic) || !Array.isArray(logic.rules)) return logic;
  const remapped = {
    logicType: VALID_LOGIC_TYPES.has(logic.logicType) ? logic.logicType : 'all',
    rules: logic.rules.map((rule) => {
      if (!rule || typeof rule !== 'object') {
        throw new Error('Invalid conditional-logic rule');
      }
      const mapped = idMap.get(rule.sourceQuestionId);
      if (!mapped) {
        throw new Error(`Unresolvable conditional-logic reference: ${String(rule.sourceQuestionId)}`);
      }
      const nextRule = {
        sourceQuestionId: mapped,
        operator: rule.operator,
      };
      if (Object.hasOwn(rule, 'value') && rule.value !== undefined) {
        nextRule.value = rule.value;
      }
      return nextRule;
    }),
  };
  return remapped;
}
