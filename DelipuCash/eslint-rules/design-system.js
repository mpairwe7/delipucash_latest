'use strict';

const REDUCED_MOTION_ID = /^(?:is|prefers|use|should)?_?reduce[d]?_?motion(?:Enabled)?$/i;
const FORBIDDEN_A11Y_METHODS = new Set(['isReduceMotionEnabled', 'isScreenReaderEnabled']);
const FORBIDDEN_A11Y_EVENTS = new Set(['reduceMotionChanged', 'screenReaderChanged']);
const ANIMATED_MODAL_TYPES = new Set(['slide', 'fade']);
const EFFECT_HOOKS = new Set(['useEffect', 'useLayoutEffect']);
const ANIMATION_WRAPPERS = new Set(['withDelay', 'withSequence', 'withTiming', 'withSpring', 'withRepeat']);

function unwrapTs(node) {
  let curr = node;
  while (
    curr &&
    (curr.type === 'ChainExpression' ||
      curr.type === 'TSAsExpression' ||
      curr.type === 'TSSatisfiesExpression' ||
      curr.type === 'TSNonNullExpression' ||
      curr.type === 'TSTypeAssertion' ||
      curr.type === 'ParenthesizedExpression')
  ) {
    curr = curr.expression;
  }
  return curr;
}

function getStaticString(node) {
  const unwrapped = unwrapTs(node);
  if (!unwrapped) return null;
  if (unwrapped.type === 'Literal' && typeof unwrapped.value === 'string') {
    return unwrapped.value;
  }
  if (
    unwrapped.type === 'TemplateLiteral' &&
    unwrapped.expressions.length === 0 &&
    unwrapped.quasis.length === 1
  ) {
    return unwrapped.quasis[0].value.cooked ?? unwrapped.quasis[0].value.raw;
  }
  return null;
}

function getPropertyName(memberNode) {
  if (!memberNode || memberNode.type !== 'MemberExpression') return null;
  if (!memberNode.computed && memberNode.property.type === 'Identifier') {
    return memberNode.property.name;
  }
  return getStaticString(memberNode.property);
}

function getMemberKey(node) {
  const unwrapped = unwrapTs(node);
  if (!unwrapped) return null;
  if (unwrapped.type === 'ThisExpression') return 'this';
  if (unwrapped.type === 'Identifier') return unwrapped.name;
  if (unwrapped.type === 'MemberExpression') {
    const objKey = getMemberKey(unwrapped.object);
    const propName = getPropertyName(unwrapped);
    if (objKey && propName) return `${objKey}.${propName}`;
  }
  return null;
}

function isFunctionNode(node) {
  return (
    node &&
    (node.type === 'ArrowFunctionExpression' ||
      node.type === 'FunctionExpression' ||
      node.type === 'FunctionDeclaration')
  );
}

function walkAst(node, visitor, options) {
  if (!node || typeof node !== 'object') return;
  const stopAtFunctions = options && options.stopAtFunctions === true;
  visitor(node);
  for (const key of Object.keys(node)) {
    if (key === 'parent' || key === 'loc' || key === 'range' || key === 'tokens' || key === 'comments') {
      continue;
    }
    const child = node[key];
    if (Array.isArray(child)) {
      for (const item of child) {
        if (item && typeof item.type === 'string') {
          if (stopAtFunctions && isFunctionNode(item)) continue;
          walkAst(item, visitor, options);
        }
      }
    } else if (child && typeof child.type === 'string') {
      if (stopAtFunctions && isFunctionNode(child)) continue;
      walkAst(child, visitor, options);
    }
  }
}

function isRequireOf(node, pkgName) {
  const unwrapped = unwrapTs(node);
  return (
    unwrapped &&
    unwrapped.type === 'CallExpression' &&
    unwrapped.callee.type === 'Identifier' &&
    unwrapped.callee.name === 'require' &&
    getStaticString(unwrapped.arguments[0]) === pkgName
  );
}

function getPatternKeyName(prop) {
  if (!prop || prop.type !== 'Property') return null;
  if (!prop.computed && prop.key.type === 'Identifier') return prop.key.name;
  return getStaticString(prop.key);
}

function getPatternLocalName(prop) {
  if (!prop || prop.type !== 'Property') return null;
  if (prop.value.type === 'Identifier') return prop.value.name;
  if (prop.value.type === 'AssignmentPattern' && prop.value.left.type === 'Identifier') {
    return prop.value.left.name;
  }
  return null;
}

function evalWhenReducedMotionTrue(expr) {
  const node = unwrapTs(expr);
  if (!node) return null;

  if (node.type === 'Identifier' && REDUCED_MOTION_ID.test(node.name)) {
    return true;
  }

  if (node.type === 'UnaryExpression' && node.operator === '!') {
    const inner = evalWhenReducedMotionTrue(node.argument);
    return inner === null ? null : !inner;
  }

  if (node.type === 'BinaryExpression') {
    const left = unwrapTs(node.left);
    const right = unwrapTs(node.right);
    const isEq = node.operator === '===' || node.operator === '==';
    const isNeq = node.operator === '!==' || node.operator === '!=';
    if (!isEq && !isNeq) return null;

    let boolVal = null;
    if (left && left.type === 'Identifier' && REDUCED_MOTION_ID.test(left.name) && right && right.type === 'Literal' && typeof right.value === 'boolean') {
      boolVal = right.value;
    } else if (right && right.type === 'Identifier' && REDUCED_MOTION_ID.test(right.name) && left && left.type === 'Literal' && typeof left.value === 'boolean') {
      boolVal = left.value;
    }
    if (boolVal === null) return null;
    return isEq ? boolVal : !boolVal;
  }

  if (node.type === 'LogicalExpression') {
    const left = evalWhenReducedMotionTrue(node.left);
    const right = evalWhenReducedMotionTrue(node.right);
    if (node.operator === '&&') {
      if (left === false || right === false) return false;
      if (left === true && right === true) return true;
      return null;
    }
    if (node.operator === '||') {
      if (left === true || right === true) return true;
      if (left === false && right === false) return false;
      return null;
    }
  }

  return null;
}

function blockDefinitelyExits(stmt) {
  if (!stmt) return false;
  if (stmt.type === 'ReturnStatement' || stmt.type === 'ThrowStatement') return true;
  if (stmt.type === 'BlockStatement') {
    return stmt.body.some((s) => s.type === 'ReturnStatement' || s.type === 'ThrowStatement');
  }
  return false;
}

function isEffectCall(node) {
  if (!node || node.type !== 'CallExpression') return false;
  const callee = unwrapTs(node.callee);
  if (callee.type === 'Identifier') {
    return EFFECT_HOOKS.has(callee.name);
  }
  if (callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier') {
    return EFFECT_HOOKS.has(callee.property.name);
  }
  return false;
}

function findEnclosingEffectCallback(ancestors) {
  for (let i = ancestors.length - 1; i >= 1; i -= 1) {
    const fn = ancestors[i];
    if (!isFunctionNode(fn)) continue;
    const parent = ancestors[i - 1];
    if (isEffectCall(parent) && parent.arguments[0] === fn) {
      return fn;
    }
    return null;
  }
  return null;
}

function hasReducedMotionGate(callNode, ancestors, effectCallback) {
  const effectIdx = ancestors.indexOf(effectCallback);
  if (effectIdx === -1) return false;
  const chain = [...ancestors.slice(effectIdx + 1), callNode];

  for (let i = 0; i < chain.length - 1; i += 1) {
    const parent = chain[i];
    const child = chain[i + 1];

    if (parent.type === 'BlockStatement') {
      const stmtIdx = parent.body.indexOf(child);
      if (stmtIdx > 0) {
        for (let j = 0; j < stmtIdx; j += 1) {
          const prev = parent.body[j];
          if (
            prev.type === 'IfStatement' &&
            evalWhenReducedMotionTrue(prev.test) === true &&
            blockDefinitelyExits(prev.consequent)
          ) {
            return true;
          }
        }
      }
    } else if (parent.type === 'IfStatement' || parent.type === 'ConditionalExpression') {
      const ev = evalWhenReducedMotionTrue(parent.test);
      if (ev === false && child === parent.consequent) return true;
      if (ev === true && child === parent.alternate) return true;
    } else if (parent.type === 'LogicalExpression' && child === parent.right) {
      const ev = evalWhenReducedMotionTrue(parent.left);
      if (parent.operator === '&&' && ev === false) return true;
      if (parent.operator === '||' && ev === true) return true;
    }
  }

  return false;
}

function getAssignedSharedValue(callNode, ancestors, wrapperNames) {
  let prev = callNode;
  for (let i = ancestors.length - 1; i >= 0; i -= 1) {
    const anc = ancestors[i];
    if (
      anc.type === 'ChainExpression' ||
      anc.type === 'TSAsExpression' ||
      anc.type === 'TSSatisfiesExpression' ||
      anc.type === 'TSNonNullExpression' ||
      anc.type === 'TSTypeAssertion' ||
      anc.type === 'ParenthesizedExpression'
    ) {
      prev = anc;
      continue;
    }
    if (anc.type === 'ConditionalExpression' && prev !== anc.test) {
      prev = anc;
      continue;
    }
    if (anc.type === 'CallExpression') {
      const callee = unwrapTs(anc.callee);
      const name = callee.type === 'Identifier' ? callee.name : getPropertyName(callee);
      if (name && wrapperNames.has(name)) {
        prev = anc;
        continue;
      }
      return null;
    }
    if (anc.type === 'AssignmentExpression' && anc.operator === '=') {
      const left = unwrapTs(anc.left);
      if (left && left.type === 'MemberExpression' && getPropertyName(left) === 'value') {
        return getMemberKey(left.object);
      }
      return null;
    }
    return null;
  }
  return null;
}

function scanTrailingBlock(stmts) {
  for (const stmt of stmts) {
    if (stmt.type === 'IfStatement' && (blockDefinitelyExits(stmt.consequent) || blockDefinitelyExits(stmt.alternate))) {
      return { terminated: true, cleanups: [] };
    }
    if (stmt.type === 'ThrowStatement') {
      return { terminated: true, cleanups: [] };
    }
    if (stmt.type === 'ReturnStatement') {
      const arg = stmt.argument ? unwrapTs(stmt.argument) : null;
      return {
        terminated: true,
        cleanups: arg && isFunctionNode(arg) ? [arg] : [],
      };
    }
    if (stmt.type === 'TryStatement' && stmt.finalizer && Array.isArray(stmt.finalizer.body)) {
      const res = scanTrailingBlock(stmt.finalizer.body);
      if (res.terminated) return res;
    }
  }
  return { terminated: false, cleanups: [] };
}

function collectTrailingCleanups(callNode, ancestors, effectCallback) {
  const effectIdx = ancestors.indexOf(effectCallback);
  if (effectIdx === -1) return [];
  const chain = [...ancestors.slice(effectIdx + 1), callNode];

  for (let i = chain.length - 2; i >= 0; i -= 1) {
    const parent = chain[i];
    const child = chain[i + 1];
    if (parent.type === 'BlockStatement') {
      const stmtIdx = parent.body.indexOf(child);
      if (stmtIdx !== -1) {
        const res = scanTrailingBlock(parent.body.slice(stmtIdx + 1));
        if (res.terminated) return res.cleanups;
      }
    }
  }

  return [];
}

function exprCancelsTarget(expr, targetKey, cancelNames, nsNames) {
  const node = unwrapTs(expr);
  if (!node) return false;
  if (node.type === 'SequenceExpression') {
    return node.expressions.some((item) => exprCancelsTarget(item, targetKey, cancelNames, nsNames));
  }
  if (node.type !== 'CallExpression') return false;
  const callee = unwrapTs(node.callee);
  const calleeObj = callee.type === 'MemberExpression' ? unwrapTs(callee.object) : null;
  const isCancel =
    (callee.type === 'Identifier' && cancelNames.has(callee.name)) ||
    (calleeObj &&
      calleeObj.type === 'Identifier' &&
      nsNames.has(calleeObj.name) &&
      getPropertyName(callee) === 'cancelAnimation');
  if (!isCancel) return false;
  const firstArg = node.arguments[0];
  return Boolean(firstArg && getMemberKey(firstArg) === targetKey);
}

function stmtsCancelTarget(stmts, targetKey, cancelNames, nsNames) {
  for (const stmt of stmts) {
    if (stmt.type === 'ExpressionStatement' && exprCancelsTarget(stmt.expression, targetKey, cancelNames, nsNames)) {
      return true;
    }
    if (stmt.type === 'BlockStatement' && stmtsCancelTarget(stmt.body, targetKey, cancelNames, nsNames)) {
      return true;
    }
    if (stmt.type === 'TryStatement' && stmt.finalizer && stmtsCancelTarget(stmt.finalizer.body, targetKey, cancelNames, nsNames)) {
      return true;
    }
    if (stmt.type === 'IfStatement' && (blockDefinitelyExits(stmt.consequent) || blockDefinitelyExits(stmt.alternate))) {
      return false;
    }
    if (stmt.type === 'ReturnStatement' || stmt.type === 'ThrowStatement') {
      return false;
    }
  }
  return false;
}

function cleanupCancelsTarget(cleanupFn, targetKey, cancelNames, nsNames) {
  if (!cleanupFn || !targetKey || isFunctionNode(cleanupFn.body)) return false;
  if (cleanupFn.body.type === 'BlockStatement') {
    return stmtsCancelTarget(cleanupFn.body.body, targetKey, cancelNames, nsNames);
  }
  return exprCancelsTarget(cleanupFn.body, targetKey, cancelNames, nsNames);
}

function resolveConstAnimatedValue(identNode, scope) {
  let curr = scope;
  while (curr) {
    const variable = curr.set.get(identNode.name);
    if (variable) {
      if (
        variable.defs.length === 1 &&
        variable.defs[0].type === 'Variable' &&
        variable.defs[0].parent &&
        variable.defs[0].parent.kind === 'const'
      ) {
        const str = getStaticString(variable.defs[0].node.init);
        return str && ANIMATED_MODAL_TYPES.has(str) ? str : null;
      }
      return null;
    }
    curr = curr.upper;
  }
  return null;
}

function containsAnimatedModalValue(node, scope) {
  let found = false;
  walkAst(node, (n) => {
    if (found) return;
    const str = getStaticString(n);
    if (str && ANIMATED_MODAL_TYPES.has(str)) {
      found = true;
      return;
    }
    if (n.type === 'Identifier' && resolveConstAnimatedValue(n, scope)) {
      found = true;
    }
  });
  return found;
}

const noUnguardedWithRepeat = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Require Reanimated withRepeat() calls to be inside an effect, gated by reduced motion, and cancelled on cleanup.',
    },
    schema: [],
    messages: {
      outsideEffect: 'withRepeat() must be called inside useEffect/useLayoutEffect so it can be cancelled on unmount.',
      missingReducedMotion: 'withRepeat() must be gated by a reduced-motion check inside the effect.',
      missingCancelCleanup: 'Effect calling withRepeat() must return a cleanup calling cancelAnimation({{target}}).',
    },
  },
  create(context) {
    const withRepeatNames = new Set();
    const cancelNames = new Set();
    const wrapperNames = new Set(ANIMATION_WRAPPERS);
    const reanimatedNsNames = new Set();
    const pendingDestructures = [];
    const calls = [];

    return {
      ImportDeclaration(node) {
        if (node.source.value !== 'react-native-reanimated') return;
        for (const spec of node.specifiers) {
          if (spec.type === 'ImportSpecifier') {
            const importedName = spec.imported.type === 'Identifier' ? spec.imported.name : spec.imported.value;
            if (importedName === 'withRepeat') withRepeatNames.add(spec.local.name);
            if (importedName === 'cancelAnimation') cancelNames.add(spec.local.name);
            if (ANIMATION_WRAPPERS.has(importedName)) wrapperNames.add(spec.local.name);
          } else if (spec.type === 'ImportNamespaceSpecifier') {
            reanimatedNsNames.add(spec.local.name);
          }
        }
      },
      VariableDeclarator(node) {
        const init = unwrapTs(node.init);
        if (!init) return;
        if (isRequireOf(init, 'react-native-reanimated')) {
          if (node.id.type === 'Identifier') {
            reanimatedNsNames.add(node.id.name);
          } else if (node.id.type === 'ObjectPattern') {
            for (const prop of node.id.properties) {
              const keyName = getPatternKeyName(prop);
              const localName = getPatternLocalName(prop);
              if (!keyName || !localName) continue;
              if (keyName === 'withRepeat') withRepeatNames.add(localName);
              if (keyName === 'cancelAnimation') cancelNames.add(localName);
              if (ANIMATION_WRAPPERS.has(keyName)) wrapperNames.add(localName);
            }
          }
          return;
        }
        if (node.id.type === 'ObjectPattern' && init.type === 'Identifier') {
          pendingDestructures.push({ pattern: node.id, nsName: init.name });
        }
      },
      CallExpression(node) {
        calls.push({ node, ancestors: context.sourceCode.getAncestors(node) });
      },
      'Program:exit'() {
        for (const { pattern, nsName } of pendingDestructures) {
          if (!reanimatedNsNames.has(nsName)) continue;
          for (const prop of pattern.properties) {
            const keyName = getPatternKeyName(prop);
            const localName = getPatternLocalName(prop);
            if (!keyName || !localName) continue;
            if (keyName === 'withRepeat') withRepeatNames.add(localName);
            if (keyName === 'cancelAnimation') cancelNames.add(localName);
            if (ANIMATION_WRAPPERS.has(keyName)) wrapperNames.add(localName);
          }
        }

        for (const { node, ancestors } of calls) {
          const callee = unwrapTs(node.callee);
          const calleeObj = callee.type === 'MemberExpression' ? unwrapTs(callee.object) : null;
          const isWithRepeat =
            (callee.type === 'Identifier' && withRepeatNames.has(callee.name)) ||
            (calleeObj &&
              calleeObj.type === 'Identifier' &&
              reanimatedNsNames.has(calleeObj.name) &&
              getPropertyName(callee) === 'withRepeat');

          if (!isWithRepeat) continue;

          const effectCallback = findEnclosingEffectCallback(ancestors);
          if (!effectCallback) {
            context.report({ node, messageId: 'outsideEffect' });
            continue;
          }

          if (!hasReducedMotionGate(node, ancestors, effectCallback)) {
            context.report({ node, messageId: 'missingReducedMotion' });
          }

          const targetKey = getAssignedSharedValue(node, ancestors, wrapperNames);
          const cleanups = collectTrailingCleanups(node, ancestors, effectCallback);
          const isCancelled = cleanups.some((fn) =>
            cleanupCancelsTarget(fn, targetKey, cancelNames, reanimatedNsNames),
          );
          if (!isCancelled) {
            context.report({
              node,
              messageId: 'missingCancelCleanup',
              data: { target: targetKey || 'sharedValue' },
            });
          }
        }
      },
    };
  },
};

const modalReducedMotionAnimation = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Require Modal animationType="slide" or "fade" to be gated by reduced motion.',
    },
    schema: [],
    messages: {
      hardcoded: 'Modal animationType="{{value}}" must be gated by reduced motion (e.g. reduceMotion ? "none" : "{{value}}").',
      unguarded: 'Dynamic Modal animationType using "slide" or "fade" must reference a reduced-motion condition.',
    },
  },
  create(context) {
    const modalNames = new Set();
    const rnNsNames = new Set();
    const foreignNsNames = new Set();
    let shadowedModal = false;
    const pendingDestructures = [];
    const openings = [];

    function isModalOpening(node) {
      if (node.name.type === 'JSXIdentifier') {
        if (modalNames.has(node.name.name)) return true;
        return node.name.name === 'Modal' && !shadowedModal;
      }
      if (
        node.name.type === 'JSXMemberExpression' &&
        node.name.object.type === 'JSXIdentifier' &&
        node.name.property.type === 'JSXIdentifier' &&
        node.name.property.name === 'Modal'
      ) {
        const objName = node.name.object.name;
        if (rnNsNames.has(objName)) return true;
        return !foreignNsNames.has(objName);
      }
      return false;
    }

    return {
      ImportDeclaration(node) {
        const isRN = node.source.value === 'react-native';
        for (const spec of node.specifiers) {
          if (spec.type === 'ImportSpecifier') {
            const importedName = spec.imported.type === 'Identifier' ? spec.imported.name : spec.imported.value;
            if (isRN && importedName === 'Modal') {
              modalNames.add(spec.local.name);
            } else if (!isRN && spec.local.name === 'Modal') {
              shadowedModal = true;
            }
          } else if (spec.type === 'ImportDefaultSpecifier') {
            if (!isRN && spec.local.name === 'Modal') {
              shadowedModal = true;
            }
          } else if (spec.type === 'ImportNamespaceSpecifier') {
            if (isRN) rnNsNames.add(spec.local.name);
            else foreignNsNames.add(spec.local.name);
          }
        }
      },
      VariableDeclarator(node) {
        const init = unwrapTs(node.init);
        if (!init) return;

        if (isRequireOf(init, 'react-native')) {
          if (node.id.type === 'Identifier') {
            rnNsNames.add(node.id.name);
          } else if (node.id.type === 'ObjectPattern') {
            for (const prop of node.id.properties) {
              const keyName = getPatternKeyName(prop);
              const localName = getPatternLocalName(prop);
              if (keyName === 'Modal' && localName) modalNames.add(localName);
            }
          }
          return;
        }
        if (node.id.type === 'ObjectPattern' && init.type === 'Identifier') {
          pendingDestructures.push({ pattern: node.id, nsName: init.name });
        }
      },
      JSXOpeningElement(node) {
        openings.push({ node, scope: context.sourceCode.getScope(node) });
      },
      'Program:exit'() {
        for (const { pattern, nsName } of pendingDestructures) {
          if (!rnNsNames.has(nsName)) continue;
          for (const prop of pattern.properties) {
            const keyName = getPatternKeyName(prop);
            const localName = getPatternLocalName(prop);
            if (keyName === 'Modal' && localName) modalNames.add(localName);
          }
        }

        for (const { node, scope } of openings) {
          if (!isModalOpening(node)) continue;
          for (const attr of node.attributes) {
            if (attr.type !== 'JSXAttribute' || attr.name.type !== 'JSXIdentifier' || attr.name.name !== 'animationType') {
              continue;
            }
            const value = attr.value;
            if (!value) break;

            const directStr = getStaticString(value);
            if (directStr && ANIMATED_MODAL_TYPES.has(directStr)) {
              context.report({ node: attr, messageId: 'hardcoded', data: { value: directStr } });
              break;
            }

            if (value.type === 'JSXExpressionContainer') {
              const expr = unwrapTs(value.expression);
              const exprStr = getStaticString(expr);
              if (exprStr && ANIMATED_MODAL_TYPES.has(exprStr)) {
                context.report({ node: attr, messageId: 'hardcoded', data: { value: exprStr } });
                break;
              }
              if (expr && expr.type === 'Identifier') {
                const resolved = resolveConstAnimatedValue(expr, scope);
                if (resolved) {
                  context.report({
                    node: attr,
                    messageId: 'hardcoded',
                    data: { value: resolved },
                  });
                }
                break;
              }
              if (expr && expr.type === 'ConditionalExpression') {
                if (!containsAnimatedModalValue(expr, scope)) break;
                const ev = evalWhenReducedMotionTrue(expr.test);
                if (ev === null) {
                  context.report({ node: attr, messageId: 'unguarded' });
                  break;
                }
                const rmBranch = ev ? expr.consequent : expr.alternate;
                if (containsAnimatedModalValue(rmBranch, scope)) {
                  context.report({ node: attr, messageId: 'unguarded' });
                }
                break;
              }
              if (expr && expr.type === 'LogicalExpression') {
                if (!containsAnimatedModalValue(expr, scope)) break;
                const ev = evalWhenReducedMotionTrue(expr.left);
                const safeAnd = expr.operator === '&&' && ev === false;
                const safeOr =
                  expr.operator === '||' &&
                  ev === true &&
                  !containsAnimatedModalValue(expr.left, scope);
                const safeOrFallback =
                  expr.operator === '||' &&
                  ev === false &&
                  !containsAnimatedModalValue(expr.right, scope);
                if (!safeAnd && !safeOr && !safeOrFallback) {
                  context.report({ node: attr, messageId: 'unguarded' });
                }
              }
            }
          }
        }
      },
    };
  },
};

const noRawAccessibilityListener = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow raw AccessibilityInfo motion/screen-reader queries and listeners; use @/utils/accessibility hooks.',
    },
    schema: [],
    messages: {
      forbidden: 'Use useReducedMotion() / useScreenReader() from @/utils/accessibility instead of raw AccessibilityInfo {{name}}.',
    },
  },
  create(context) {
    const a11yNames = new Set();
    const rnNsNames = new Set();
    const a11yAddListenerVars = new Set();
    let shadowedDefault = false;
    const memberNodes = [];
    const destructurePatterns = [];
    const pendingNsDestructures = [];
    const callNodes = [];

    function resolveVariable(identNode, scope) {
      let curr = scope;
      while (curr) {
        const variable = curr.set.get(identNode.name);
        if (variable) return variable;
        curr = curr.upper;
      }
      return null;
    }

    function isA11yInfoNode(node) {
      const unwrapped = unwrapTs(node);
      if (!unwrapped) return false;
      if (unwrapped.type === 'LogicalExpression' && (unwrapped.operator === '??' || unwrapped.operator === '||')) {
        return isA11yInfoNode(unwrapped.left) || isA11yInfoNode(unwrapped.right);
      }
      if (unwrapped.type === 'Identifier') {
        if (a11yNames.has(unwrapped.name)) return true;
        return unwrapped.name === 'AccessibilityInfo' && !shadowedDefault;
      }
      if (unwrapped.type === 'MemberExpression') {
        const obj = unwrapTs(unwrapped.object);
        return (
          obj &&
          obj.type === 'Identifier' &&
          rnNsNames.has(obj.name) &&
          getPropertyName(unwrapped) === 'AccessibilityInfo'
        );
      }
      return false;
    }

    function recordDestructurePattern(pattern, scope) {
      for (const prop of pattern.properties) {
        if (prop.type !== 'Property') continue;
        const keyName = getPatternKeyName(prop);
        if (keyName !== 'addEventListener') continue;
        const targetId =
          prop.value.type === 'Identifier'
            ? prop.value
            : prop.value.type === 'AssignmentPattern' && prop.value.left.type === 'Identifier'
            ? prop.value.left
            : null;
        if (!targetId) continue;
        const variable = resolveVariable(targetId, scope);
        if (variable) a11yAddListenerVars.add(variable);
      }
    }

    return {
      ImportDeclaration(node) {
        const isRN = node.source.value === 'react-native';
        for (const spec of node.specifiers) {
          if (spec.type === 'ImportSpecifier') {
            const importedName = spec.imported.type === 'Identifier' ? spec.imported.name : spec.imported.value;
            if (isRN && importedName === 'AccessibilityInfo') {
              a11yNames.add(spec.local.name);
            } else if (!isRN && spec.local.name === 'AccessibilityInfo') {
              shadowedDefault = true;
            }
          } else if (spec.type === 'ImportDefaultSpecifier') {
            if (!isRN && spec.local.name === 'AccessibilityInfo') {
              shadowedDefault = true;
            }
          } else if (spec.type === 'ImportNamespaceSpecifier' && isRN) {
            rnNsNames.add(spec.local.name);
          }
        }
      },
      VariableDeclarator(node) {
        const init = unwrapTs(node.init);
        if (!init) return;
        if (isRequireOf(init, 'react-native')) {
          if (node.id.type === 'Identifier') {
            rnNsNames.add(node.id.name);
          } else if (node.id.type === 'ObjectPattern') {
            for (const prop of node.id.properties) {
              const keyName = getPatternKeyName(prop);
              const localName = getPatternLocalName(prop);
              if (keyName === 'AccessibilityInfo' && localName) a11yNames.add(localName);
            }
          }
          return;
        }
        if (node.id.type === 'ObjectPattern') {
          const scope = context.sourceCode.getScope(node);
          destructurePatterns.push({ pattern: node.id, source: init, scope });
          if (init.type === 'Identifier') {
            pendingNsDestructures.push({ pattern: node.id, nsName: init.name });
          }
        }
      },
      AssignmentExpression(node) {
        if (node.left.type === 'ObjectPattern') {
          const source = unwrapTs(node.right);
          destructurePatterns.push({
            pattern: node.left,
            source,
            scope: context.sourceCode.getScope(node),
          });
          if (source && source.type === 'Identifier') {
            pendingNsDestructures.push({ pattern: node.left, nsName: source.name });
          }
        }
      },
      MemberExpression(node) {
        memberNodes.push(node);
      },
      CallExpression(node) {
        callNodes.push({ node, scope: context.sourceCode.getScope(node) });
      },
      'Program:exit'() {
        for (const { pattern, nsName } of pendingNsDestructures) {
          if (!rnNsNames.has(nsName)) continue;
          for (const prop of pattern.properties) {
            const keyName = getPatternKeyName(prop);
            const localName = getPatternLocalName(prop);
            if (keyName === 'AccessibilityInfo' && localName) a11yNames.add(localName);
          }
        }

        for (const { pattern, source, scope } of destructurePatterns) {
          if (!isA11yInfoNode(source)) continue;
          recordDestructurePattern(pattern, scope);
          for (const prop of pattern.properties) {
            const keyName = getPatternKeyName(prop);
            if (keyName && FORBIDDEN_A11Y_METHODS.has(keyName)) {
              context.report({ node: prop, messageId: 'forbidden', data: { name: keyName } });
            }
          }
        }

        for (const node of memberNodes) {
          if (!isA11yInfoNode(node.object)) continue;
          const prop = getPropertyName(node);
          if (prop && FORBIDDEN_A11Y_METHODS.has(prop)) {
            context.report({ node, messageId: 'forbidden', data: { name: prop } });
          }
        }

        for (const { node, scope } of callNodes) {
          const callee = unwrapTs(node.callee);
          const directVar = callee.type === 'Identifier' ? resolveVariable(callee, scope) : null;
          const isDirectA11yListener = Boolean(directVar && a11yAddListenerVars.has(directVar));
          const isMemberA11yListener =
            callee.type === 'MemberExpression' &&
            isA11yInfoNode(callee.object) &&
            getPropertyName(callee) === 'addEventListener';

          if (!isDirectA11yListener && !isMemberA11yListener) continue;
          const eventName = getStaticString(node.arguments[0]);
          if (eventName && FORBIDDEN_A11Y_EVENTS.has(eventName)) {
            context.report({
              node,
              messageId: 'forbidden',
              data: { name: `addEventListener('${eventName}')` },
            });
          }
        }
      },
    };
  },
};

module.exports = {
  meta: { name: 'eslint-plugin-delipucash-design-system' },
  rules: {
    'no-unguarded-with-repeat': noUnguardedWithRepeat,
    'modal-reduced-motion-animation': modalReducedMotionAnimation,
    'no-raw-accessibility-listener': noRawAccessibilityListener,
  },
};
