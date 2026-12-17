/**
 * Action/entity schema introspection for the lemon MCP helper.
 *
 * DERIVED, never hand-maintained: parses the canonical `Action` union in
 * `src/store/reducer.ts` (plus the `ACTION_TYPES` runtime mirror) and the core
 * entity interfaces in `src/types.ts` with the TypeScript parser (parse-only —
 * no type-checking, no program, no DOM). A new action or field shows up here
 * automatically.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '..', '..');

/** Core entity interfaces surfaced to agents (matched against `src/types.ts`). */
export const ENTITY_NAMES = [
  'Scene',
  'ScheduleRow',
  'ScheduleVersion',
  'CalendarVersion',
  'CastMember',
  'ProjectElement',
  'CustomCategoryDef',
  'CrewRole',
  'CrewPerson',
  'ProjectLocation',
  'DayTypeDef',
  'NonShootDate',
  'RibbonDesign',
  'ColorRule',
  'ProductionInfo',
  'ScriptDocument',
  'ReportDesign',
  'ReportBlock',
  'ReportTextStyle',
  'ReportTableColumn',
  'ReportColumn',
  'ReportCustomRow',
  'ReportCellMerge',
  'ReportCellStyle',
  'ReportPageSetup',
  'ReportTableRow',
  // Overtime (roadmap 334 phase 3)
  'OvertimeTier',
  'OvertimePolicy',
  'OvertimePersonSettings',
  'OvertimeOverride',
  'DayOvertime',
  // RM-361 Daily Production Report / pay / historical reporting
  'DailyReport',
  'DailyReportSource',
  'DailyReportBaseline',
  'DailyReportBaselineCrew',
  'DailyReportBaselineElement',
  'DailyReportBaselineBreak',
  'DailyReportBaselineScene',
  'DailyReportBaselineResource',
  'DailyReportResourceActual',
  'DailyReportRemovedResource',
  'DailyReportRemovedCast',
  'DailyReportActuals',
  'DailyReportActualFields',
  'DailyReportMealActual',
  'DailyReportBreakDetails',
  'DailyReportExtraBreak',
  'PayProfile',
  'PayRate',
  'PayAssignment',
  'PaySettings',
  'CapturedPay',
  'ReportedScope',
  'ReportedDay',
  'ReportedResource',
  'ReportedBreak',
  'ReportedDepartment',
  'ReportedException',
  'ReportSummary',
];

/** Entities outside `src/types.ts` (RM-361 pure modules own their shapes). */
const EXTRA_ENTITY_FILES = [
  'src/lib/payTypes.ts',
  'src/lib/reportedDays.ts',
  'src/lib/reportSummary.ts',
];

const CACHE_TTL_MS = 2000;

export function parseSource(text, fileName = 'source.ts') {
  return ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function literalText(node) {
  if (!node) return null;
  if (ts.isLiteralTypeNode(node) && ts.isStringLiteral(node.literal)) return node.literal.text;
  return null;
}

/** `export type Action = { type: 'X'; payload: P } | …` → [{ type, payloadType }] */
export function parseActionUnion(sourceFile) {
  const actions = [];
  sourceFile.forEachChild((node) => {
    if (!ts.isTypeAliasDeclaration(node) || node.name.text !== 'Action') return;
    if (!ts.isUnionTypeNode(node.type)) return;
    for (const member of node.type.types) {
      if (!ts.isTypeLiteralNode(member)) continue;
      let type = null;
      let payloadType = null;
      for (const prop of member.members) {
        if (!ts.isPropertySignature(prop) || !prop.name) continue;
        const name = prop.name.getText(sourceFile);
        if (name === 'type') type = literalText(prop.type);
        else if (name === 'payload') payloadType = prop.type ? prop.type.getText(sourceFile) : 'unknown';
      }
      if (type) actions.push({ type, payloadType });
    }
  });
  return actions;
}

/** `export const ACTION_TYPES = new Set([...])` → string[] (runtime mirror). */
export function parseActionTypesMirror(sourceFile) {
  let types = null;
  sourceFile.forEachChild((node) => {
    if (!ts.isVariableStatement(node)) return;
    for (const decl of node.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name) || decl.name.text !== 'ACTION_TYPES') continue;
      if (!decl.initializer || !ts.isNewExpression(decl.initializer)) continue;
      const arg = decl.initializer.arguments?.[0];
      if (!arg || !ts.isArrayLiteralExpression(arg)) continue;
      types = arg.elements.filter(ts.isStringLiteral).map((el) => el.text);
    }
  });
  return types;
}

/** Parse one interface (or `type X = { … }`) into a shallow field list. */
export function parseEntity(sourceFile, name) {
  let result = null;
  sourceFile.forEachChild((node) => {
    let members = null;
    if (ts.isInterfaceDeclaration(node) && node.name.text === name) members = node.members;
    else if (ts.isTypeAliasDeclaration(node) && node.name.text === name && ts.isTypeLiteralNode(node.type)) {
      members = node.type.members;
    }
    if (!members) return;
    const fields = [];
    for (const member of members) {
      if (!ts.isPropertySignature(member) || !member.name) continue;
      fields.push({
        name: member.name.getText(sourceFile).replace(/^['"]|['"]$/g, ''),
        optional: !!member.questionToken,
        type: member.type ? member.type.getText(sourceFile) : 'unknown',
      });
    }
    result = { name, fields };
  });
  return result;
}

function compareUnionAndMirror(unionTypes, mirror) {
  const mirrorSet = new Set(mirror || []);
  const unionSet = new Set(unionTypes);
  return {
    unionCount: unionTypes.length,
    mirrorCount: mirror ? mirror.length : 0,
    missingInMirror: unionTypes.filter((t) => !mirrorSet.has(t)),
    extraInMirror: (mirror || []).filter((t) => !unionSet.has(t)),
  };
}

/** TS/JS builtins that are intentionally opaque (never expanded locally). */
const BUILTIN_TYPE_NAMES = new Set([
  'Array', 'ReadonlyArray', 'Record', 'Partial', 'Required', 'Readonly', 'Pick', 'Omit',
  'Exclude', 'Extract', 'NonNullable', 'Promise', 'Map', 'ReadonlyMap', 'Set', 'ReadonlySet',
  'WeakMap', 'WeakSet', 'Date', 'RegExp', 'Error', 'File', 'Blob', 'FormData', 'URL',
  'Uint8Array', 'ArrayBuffer', 'Iterator', 'Iterable', 'AsyncIterable', 'Generator',
  'AsyncGenerator', 'Function', 'Object', 'String', 'Number', 'Boolean', 'Symbol', 'BigInt',
  'JSX', 'Element', 'Node', 'HTMLElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'PointerEvent',
  'DragEvent', 'ReactNode', 'ReactElement', 'CSSProperties', 'SVGProps',
]);

const MAX_TYPE_DEPENDENCIES = 80;
const MAX_REACHABLE_TYPES = 600;

function normalizeSlashes(value) {
  return value.split(path.sep).join('/');
}

/** Every local TS/TSX source file (excluding tests) whose declarations can
 *  satisfy a referenced type name. */
function collectSourceFiles(root) {
  const srcRoot = path.join(root, 'src');
  if (!fs.existsSync(srcRoot)) return [];
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '__tests__' || entry.name === 'dist' || entry.name === 'coverage') continue;
        walk(full);
      } else if (
        /\.(ts|tsx)$/.test(entry.name) &&
        !/\.(test|spec)\.(ts|tsx)$/.test(entry.name) &&
        !/\.d\.ts$/.test(entry.name)
      ) {
        files.push(full);
      }
    }
  };
  walk(srcRoot);
  files.sort((a, b) => {
    const ra = normalizeSlashes(path.relative(root, a));
    const rb = normalizeSlashes(path.relative(root, b));
    return ra < rb ? -1 : ra > rb ? 1 : 0;
  });
  return files;
}

function resolveRelativeModule(fromFile, specifier, fileSet) {
  if (!specifier || !specifier.startsWith('.')) return null;
  const base = path.resolve(path.dirname(fromFile), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    const normalized = path.resolve(candidate);
    if (fileSet.has(normalized)) return normalized;
  }
  return null;
}

function memberFields(members, sourceFile) {
  const fields = [];
  for (const member of members || []) {
    if (!ts.isPropertySignature(member) || !member.name) continue;
    fields.push({
      name: member.name.getText(sourceFile).replace(/^['"]|['"]$/g, ''),
      optional: !!member.questionToken,
      type: member.type ? member.type.getText(sourceFile) : 'unknown',
    });
  }
  return fields;
}

function typeDeclInfo(node, file, sourceFile, displayFile) {
  if (ts.isInterfaceDeclaration(node)) {
    return {
      name: node.name.text,
      kind: 'interface',
      source: displayFile,
      file,
      fields: memberFields(node.members, sourceFile),
      declaration: node.getText(sourceFile),
      node,
      sourceFile,
    };
  }
  if (ts.isTypeAliasDeclaration(node)) {
    return {
      name: node.name.text,
      kind: 'alias',
      source: displayFile,
      file,
      ...(node.type && ts.isTypeLiteralNode(node.type) ? { fields: memberFields(node.type.members, sourceFile) } : {}),
      declaration: node.getText(sourceFile),
      node,
      sourceFile,
    };
  }
  return null;
}

/**
 * Build a symbol table of every local interface / type alias across `src/`
 * and resolve type references across relative imports (including inline
 * `import('./file').Type` nodes). Parse-only; external names stay opaque.
 */
function buildTypeGraph(root) {
  const files = collectSourceFiles(root);
  const fileSet = new Set(files.map((f) => path.resolve(f)));
  const parsed = new Map();
  const importsByFile = new Map();
  const declsByFile = new Map();
  const globalByName = new Map();

  for (const file of files) {
    const abs = path.resolve(file);
    const displayFile = normalizeSlashes(path.relative(root, abs));
    const sourceFile = parseSource(fs.readFileSync(abs, 'utf8'), displayFile);
    const imports = new Map();
    const fileDecls = new Map();
    for (const stmt of sourceFile.statements) {
      if (ts.isImportDeclaration(stmt) && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
        const specifier = stmt.moduleSpecifier.text;
        const clause = stmt.importClause;
        const resolvedFile = resolveRelativeModule(abs, specifier, fileSet);
        const named = clause?.namedBindings && ts.isNamedImports(clause.namedBindings) ? clause.namedBindings.elements : [];
        for (const spec of named) {
          const localName = spec.name.text;
          const importedName = spec.propertyName ? spec.propertyName.text : localName;
          imports.set(localName, { specifier, importedName, resolvedFile });
        }
        if (clause?.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
          imports.set(clause.namedBindings.name.text, { specifier, namespace: true, resolvedFile });
        }
        if (clause?.name) {
          imports.set(clause.name.text, { specifier, importedName: 'default', resolvedFile });
        }
      }
      const info = typeDeclInfo(stmt, abs, sourceFile, displayFile);
      if (info) {
        fileDecls.set(info.name, info);
        if (!globalByName.has(info.name)) globalByName.set(info.name, []);
        globalByName.get(info.name).push(info);
      }
    }
    parsed.set(abs, sourceFile);
    importsByFile.set(abs, imports);
    declsByFile.set(abs, fileDecls);
  }

  const priority = (file) => {
    const rel = normalizeSlashes(path.relative(root, file));
    if (rel === 'src/types.ts') return 0;
    if (EXTRA_ENTITY_FILES.includes(rel)) return 1;
    if (rel.startsWith('src/lib/')) return 2;
    if (rel.startsWith('src/store/')) return 3;
    return 4;
  };
  for (const list of globalByName.values()) {
    list.sort((a, b) => {
      const diff = priority(a.file) - priority(b.file);
      if (diff !== 0) return diff;
      return a.source < b.source ? -1 : a.source > b.source ? 1 : 0;
    });
  }

  const resolveByName = (name, contextFile) => {
    const imports = importsByFile.get(contextFile);
    const imp = imports?.get(name);
    if (imp && !imp.namespace) {
      if (imp.resolvedFile) {
        const target = declsByFile.get(imp.resolvedFile)?.get(imp.importedName);
        if (target) return target;
      } else if (!imp.specifier.startsWith('.')) {
        return { external: true, name: imp.importedName, module: imp.specifier };
      }
    }
    const local = declsByFile.get(contextFile)?.get(name);
    if (local) return local;
    const global = globalByName.get(name);
    if (global?.length) return global[0];
    return null;
  };

  /* `import * as NS from './x'; NS.Type` resolves against the namespace
     import's local module declarations. Anything else qualified stays opaque
     (reported in externalTypes by the caller) rather than silently ignored. */
  const resolveNamespaceMember = (rootName, memberName, contextFile) => {
    const imp = importsByFile.get(contextFile)?.get(rootName);
    if (!imp?.namespace || !imp.resolvedFile || !/^[A-Za-z_$][\w$]*$/.test(memberName)) return null;
    return declsByFile.get(imp.resolvedFile)?.get(memberName) || null;
  };

  const resolveQualifiedName = (typeName, contextFile) => {
    const text = typeName.getText();
    if (ts.isQualifiedName(typeName) && ts.isIdentifier(typeName.left) && ts.isIdentifier(typeName.right)) {
      const target = resolveNamespaceMember(typeName.left.text, typeName.right.text, contextFile);
      if (target) return { name: target.name, resolved: target };
    }
    return { name: text, resolved: null };
  };

  const refsCache = new Map();

  const walkTypeNode = (node, contextFile, refs, seenNodes, scope = null) => {
    if (!node || seenNodes.has(node)) return;
    seenNodes.add(node);
    if (ts.isTypeReferenceNode(node)) {
      const typeName = node.typeName;
      if (ts.isIdentifier(typeName)) {
        if (!scope?.has(typeName.text)) {
          const resolved = resolveByName(typeName.text, contextFile);
          refs.push({ name: typeName.text, resolved });
        }
      } else {
        refs.push(resolveQualifiedName(typeName, contextFile));
      }
      for (const arg of node.typeArguments || []) walkTypeNode(arg, contextFile, refs, seenNodes, scope);
      return;
    }
    if (ts.isImportTypeNode(node)) {
      const literal = node.argument && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)
        ? node.argument.literal.text : null;
      const qualifier = node.qualifier ? node.qualifier.getText() : null;
      if (literal && qualifier) {
        const resolvedFile = resolveRelativeModule(contextFile, literal, fileSet);
        const target = resolvedFile ? declsByFile.get(resolvedFile)?.get(qualifier) : null;
        if (target) refs.push({ name: qualifier, resolved: target });
        else if (!literal.startsWith('.')) refs.push({ name: qualifier, resolved: { external: true, name: qualifier, module: literal } });
        else if (!target) refs.push({ name: qualifier, resolved: null, missingImport: literal });
      }
      for (const arg of node.typeArguments || []) walkTypeNode(arg, contextFile, refs, seenNodes, scope);
      return;
    }
    if (ts.isExpressionWithTypeArguments(node)) {
      const exprText = node.expression.getText();
      if (/^[A-Za-z_$][\w$]*$/.test(exprText)) {
        refs.push({ name: exprText, resolved: resolveByName(exprText, contextFile) });
      } else if (ts.isPropertyAccessExpression(node.expression)
        && ts.isIdentifier(node.expression.expression) && ts.isIdentifier(node.expression.name)) {
        const target = resolveNamespaceMember(node.expression.expression.text, node.expression.name.text, contextFile);
        refs.push(target ? { name: target.name, resolved: target } : { name: exprText, resolved: null, qualified: true });
      } else {
        refs.push({ name: exprText, resolved: null, qualified: true });
      }
      for (const arg of node.typeArguments || []) walkTypeNode(arg, contextFile, refs, seenNodes, scope);
      return;
    }
    let childScope = scope;
    const typeParams = [];
    if (node.typeParameters) typeParams.push(...node.typeParameters);
    if (ts.isMappedTypeNode(node) && node.typeParameter) typeParams.push(node.typeParameter);
    if (typeParams.length > 0) {
      childScope = new Set(scope || []);
      for (const param of typeParams) if (param.name) childScope.add(param.name.getText());
    }
    ts.forEachChild(node, (child) => walkTypeNode(child, contextFile, refs, seenNodes, childScope));
  };

  const refsOfDecl = (decl) => {
    if (refsCache.has(decl)) return refsCache.get(decl);
    const refs = [];
    const seenNodes = new Set();
    const typeParams = decl.node.typeParameters || [];
    const declScope = new Set();
    for (const param of typeParams) if (param.name) declScope.add(param.name.getText());
    const scope = declScope.size ? declScope : null;
    // Walk the whole declaration: the declaration's own type parameters are
    // in scope for every member/type, and their constraints/defaults are
    // themselves type references (e.g. `<T extends Bound = Bound>`).
    for (const param of typeParams) {
      if (param.constraint) walkTypeNode(param.constraint, decl.file, refs, seenNodes, scope);
      if (param.default) walkTypeNode(param.default, decl.file, refs, seenNodes, scope);
    }
    if (decl.kind === 'interface') {
      // Visit each complete member (properties, methods, call/construct and
      // index signatures) so parameter/return/key types and method-level type
      // parameters are walked with the declaration's bindings in scope.
      for (const member of decl.node.members || []) {
        walkTypeNode(member, decl.file, refs, seenNodes, scope);
      }
      for (const clause of decl.node.heritageClauses || []) {
        for (const type of clause.types || []) walkTypeNode(type, decl.file, refs, seenNodes, scope);
      }
    } else if (decl.node.type) {
      walkTypeNode(decl.node.type, decl.file, refs, seenNodes, scope);
    }
    refsCache.set(decl, refs);
    return refs;
  };

  const refsOfText = (typeText, contextFile) => {
    if (!typeText) return [];
    const sourceFile = parseSource(`type __Inline = ${typeText};`, 'inline.ts');
    const alias = sourceFile.statements.find((stmt) => ts.isTypeAliasDeclaration(stmt));
    if (!alias?.type) return [];
    const refs = [];
    walkTypeNode(alias.type, contextFile, refs, new Set());
    return refs;
  };

  return {
    refsOfDecl,
    refsOfText,
    declForEntity: (name) => {
      const list = globalByName.get(name) || [];
      return list.find((d) => d.source === 'src/types.ts' || EXTRA_ENTITY_FILES.includes(d.source)) || null;
    },
    hasFile: (abs) => fileSet.has(abs),
    relativeDisplay: (abs) => normalizeSlashes(path.relative(root, abs)),
  };
}

/**
 * Walk the type graph from the exported roots (action payloads + core entity
 * fields) and publish every reachable local interface/alias not already in
 * `entities`, preserving union declarations and optional fields. References
 * that do not resolve locally are listed as external/opaque rather than
 * silently omitted.
 */
function deriveReachableTypes({ root, reducerFile, graph, actions, entities, entityDecls }) {
  // Null-prototype table: a local type named `toString`/`constructor` must be
  // published as an own entry, never read through Object.prototype.
  const types = Object.create(null);
  const external = new Set();
  const queue = [];
  const visitedDecls = new Set();

  const enqueueRefs = (refs, owner) => {
    for (const ref of refs) {
      const resolved = ref.resolved;
      if (resolved?.external) {
        if (!BUILTIN_TYPE_NAMES.has(resolved.name)) external.add(resolved.name);
        continue;
      }
      if (!resolved) {
        // Filter only bare builtins: a qualified name such as Map.Missing (an
        // external namespace import) is an opaque reference even when its
        // root identifier matches a builtin type name.
        if (!BUILTIN_TYPE_NAMES.has(ref.name)) external.add(ref.name);
        continue;
      }
      if (visitedDecls.has(resolved)) continue;
      queue.push(resolved);
    }
  };

  for (const action of actions) {
    if (!action.payload) continue;
    enqueueRefs(graph.refsOfText(action.payload, reducerFile), action.type);
  }
  for (const entityDecl of entityDecls) {
    if (!entityDecl) continue;
    visitedDecls.add(entityDecl);
    enqueueRefs(graph.refsOfDecl(entityDecl), entityDecl.name);
  }

  while (queue.length > 0 && visitedDecls.size < MAX_REACHABLE_TYPES) {
    const decl = queue.shift();
    if (!decl || visitedDecls.has(decl)) continue;
    visitedDecls.add(decl);
    const refs = graph.refsOfDecl(decl);
    enqueueRefs(refs, decl.name);
    if (Object.hasOwn(entities, decl.name) || Object.hasOwn(types, decl.name)) continue; // already published
    const dependencies = [];
    const seenDeps = new Set();
    for (const ref of refs) {
      if (ref.resolved?.external) {
        if (!BUILTIN_TYPE_NAMES.has(ref.resolved.name)) external.add(ref.resolved.name);
        continue;
      }
      const depName = ref.resolved?.name;
      if (!depName || depName === decl.name || seenDeps.has(depName)) continue;
      seenDeps.add(depName);
      if (dependencies.length < MAX_TYPE_DEPENDENCIES) dependencies.push(depName);
    }
    const entry = {
      name: decl.name,
      kind: decl.kind,
      source: decl.source,
      ...(decl.fields ? { fields: decl.fields } : {}),
      declaration: decl.declaration,
      dependencies,
    };
    types[decl.name] = entry;
  }

  const sortedTypes = Object.fromEntries(Object.keys(types).sort().map((k) => [k, types[k]]));
  return { types: sortedTypes, externalTypes: [...external].sort() };
}

let cache = null;

/** Committed snapshot shipped by the npm package (installed packages have no
 *  `src/` to parse). Regenerate with `npm run mcp:schema`; the unit test keeps
 *  it in sync with the source. */
export const ACTION_SCHEMA_JSON_PATH = path.join(HERE, 'action-schema.json');

/** Full derived schema; cached briefly so tool calls don't re-parse per call.
 *  Parses the repo sources when present, otherwise loads the committed JSON. */
export function buildSchema({ root = REPO_ROOT, force = false } = {}) {
  if (cache && !force && Date.now() - cache.at < CACHE_TTL_MS) return cache.value;
  const reducerPath = path.join(root, 'src/store/reducer.ts');
  const typesPath = path.join(root, 'src/types.ts');
  let value;
  if (fs.existsSync(reducerPath) && fs.existsSync(typesPath)) {
    const reducerSf = parseSource(fs.readFileSync(reducerPath, 'utf8'), 'reducer.ts');
    const typesSf = parseSource(fs.readFileSync(typesPath, 'utf8'), 'types.ts');
    const extraSfs = EXTRA_ENTITY_FILES
      .map((rel) => {
        const full = path.join(root, rel);
        return fs.existsSync(full) ? parseSource(fs.readFileSync(full, 'utf8'), path.basename(rel)) : null;
      })
      .filter(Boolean);
    const actions = parseActionUnion(reducerSf).map((a) => ({
      type: a.type,
      payload: a.payloadType,
    }));
    const entities = {};
    const entityDecls = [];
    for (const name of ENTITY_NAMES) {
      let entity = parseEntity(typesSf, name);
      if (!entity) {
        for (const sourceFile of extraSfs) {
          entity = parseEntity(sourceFile, name);
          if (entity) break;
        }
      }
      if (entity) entities[name] = entity;
    }
    const graph = buildTypeGraph(root);
    for (const name of Object.keys(entities)) {
      const decl = graph.declForEntity(name);
      if (decl) entityDecls.push(decl);
    }
    const { types, externalTypes } = deriveReachableTypes({
      root,
      reducerFile: path.resolve(reducerPath),
      graph,
      actions,
      entities,
      entityDecls,
    });
    value = {
      version: 1,
      actions,
      entities,
      types,
      externalTypes,
      consistency: compareUnionAndMirror(actions.map((a) => a.type), parseActionTypesMirror(reducerSf)),
    };
  } else if (fs.existsSync(ACTION_SCHEMA_JSON_PATH)) {
    value = JSON.parse(fs.readFileSync(ACTION_SCHEMA_JSON_PATH, 'utf8'));
  } else {
    throw new Error('Cannot derive the action schema: no src/ sources and no action-schema.json.');
  }
  cache = { at: Date.now(), value };
  return value;
}
