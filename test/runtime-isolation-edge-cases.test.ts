import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  defineTemplate,
  DisplayError,
  DisplayErrorCode,
  diffRenders,
  explain,
  hasSlot,
  renderMany,
  renderTemplate,
  RenderError,
  slot,
  traceJsonText,
} from '../src/index';
import type { TraceJson, RenderContext, SlotValue, Template, TemplatePart } from '../src/index';

type Props = { label: string };

function capture(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to throw');
}

function timedTemplate(
  durations: readonly number[],
  failAt: readonly number[] = [],
): Template<Props> {
  let now = 1_000;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  return defineTemplate<Props>({
    id: 'timed',
    parts: durations.map((duration, index) => ({
      id: `p${index}`,
      render: () => {
        now += duration;
        if (failAt.includes(index)) throw new RangeError(`bad ${index}`);
        return `<p>${index}</p>`;
      },
    })),
    compose: (parts) => Object.values(parts).join(''),
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('runtime snapshots and isolation', () => {
  it('detaches a defined template from later edits to the original part objects', () => {
    const original = { id: 'title', render: () => 'original', note: 'caller metadata' };
    const parts = [original];
    const defined = defineTemplate({
      id: 'detached',
      parts,
      compose: (rendered) => JSON.stringify(rendered),
    });
    original.id = 'renamed';
    original.render = () => 'changed';

    expect(defined.parts).toHaveLength(1);
    expect(Object.keys(defined.parts[0] ?? {})).toEqual(['id', 'render']);
    expect(Object.isFrozen(defined.parts[0])).toBe(true);
    expect(Object.isFrozen(original)).toBe(false);
    expect(Object.isFrozen(parts)).toBe(false);
    expect(renderTemplate(defined, {}).html).toBe('{"title":"original"}');
  });

  it('keeps template identity and compose when a defined template is defined again', () => {
    const compose = vi.fn((rendered: Readonly<Record<string, string>>) => rendered['a'] ?? '');
    const first = defineTemplate<Props>({
      id: 'again',
      parts: [{ id: 'a', render: (ctx) => ctx.props.label }],
      compose,
    });
    const second = defineTemplate(first);
    expect(second.id).toBe(first.id);
    expect(second.compose).toBe(compose);
    expect(renderTemplate(second, { label: 'twice' }).html).toBe('twice');
    expect(compose).toHaveBeenCalledTimes(1);
  });

  it('takes a frozen snapshot of slots while the caller mutates them mid-render', () => {
    const slots: Record<string, SlotValue<Props>> = { greeting: 'before' };
    let seen: RenderContext<Props> | undefined;
    let composed: RenderContext<Props> | undefined;
    const template = defineTemplate<Props>({
      id: 'snapshot',
      parts: [
        {
          id: 'edit',
          render: (ctx) => {
            seen = ctx;
            slots['greeting'] = 'after';
            slots['added'] = 'new';
            return slot(ctx, 'greeting');
          },
        },
        {
          id: 'read',
          render: (ctx) => `${slot(ctx, 'greeting')}/${String(hasSlot(ctx, 'added'))}`,
        },
      ],
      compose: (rendered, ctx) => {
        composed = ctx;
        return `${rendered['edit'] ?? ''};${rendered['read'] ?? ''};${slot(ctx, 'greeting')}`;
      },
    });

    const first = renderTemplate(template, { label: '' }, { slots });
    expect(first.html).toBe('before;before/false;before');
    expect(seen).toBe(composed);
    expect(seen?.slots).not.toBe(slots);
    expect(Object.isFrozen(seen?.slots)).toBe(true);
    expect(Object.isFrozen(slots)).toBe(false);

    const later = renderTemplate(template, { label: '' }, { slots });
    expect(later.html).toBe('after;after/true;after');
  });

  it('gives every render its own frozen empty slot record when no slots are passed', () => {
    const contexts: RenderContext<Props>[] = [];
    const template = defineTemplate<Props>({
      id: 'no-slots',
      parts: [],
      compose: (_parts, ctx) => {
        contexts.push(ctx);
        return '';
      },
    });
    renderTemplate(template, { label: 'one' });
    renderTemplate(template, { label: 'two' });

    expect(contexts).toHaveLength(2);
    expect(contexts[0]?.slots).toEqual({});
    expect(Object.isFrozen(contexts[0]?.slots)).toBe(true);
    expect(Object.isFrozen(contexts[1]?.slots)).toBe(true);
    expect(contexts[0]?.slots).not.toBe(contexts[1]?.slots);
  });

  it('ignores slots inherited from the prototype of the slot object', () => {
    const inherited = { legacy: 'inherited value' };
    const slots = Object.create(inherited) as Record<string, SlotValue<Props>>;
    slots['own'] = '';
    const template = defineTemplate<Props>({
      id: 'own-slots',
      parts: [
        {
          id: 'read',
          render: (ctx) =>
            ['legacy', 'own', 'toString', 'constructor', '']
              .map((id) => `${id || '(empty)'}:${String(hasSlot(ctx, id))}:${slot(ctx, id)}`)
              .join(','),
        },
      ],
      compose: (rendered) => rendered['read'] ?? '',
    });

    const result = renderTemplate(template, { label: '' }, { slots });
    expect(result.html).toBe(
      'legacy:false:,own:true:,toString:false:,constructor:false:,(empty):false:',
    );
  });

  it('reads an explicitly supplied empty-string slot name and supports nested function slots', () => {
    const contexts: RenderContext<Props>[] = [];
    const template = defineTemplate<Props>({
      id: 'nested',
      parts: [{ id: 'read', render: (ctx) => slot(ctx, '') }],
      compose: (rendered) => rendered['read'] ?? '',
    });
    const unexpected = vi.fn(() => 'never read');
    const result = renderTemplate(
      template,
      { label: 'AB' },
      {
        slots: {
          '': (ctx) => {
            contexts.push(ctx);
            return `[${slot(ctx, 'inner')}${slot(ctx, 'inner')}]`;
          },
          inner: (ctx) => ctx.props.label,
          unused: unexpected,
        },
      },
    );

    expect(result.html).toBe('[ABAB]');
    expect(contexts).toHaveLength(1);
    expect(unexpected).not.toHaveBeenCalled();
  });
});

describe('runtime validation boundaries', () => {
  it.each([
    {
      name: 'empty template id',
      id: '',
      ids: ['a'],
      message: 'template id is empty',
    },
    {
      name: 'duplicate non-adjacent part ids',
      id: 'broken',
      ids: ['a', 'b', 'a'],
      message: 'duplicate part id "a"',
    },
    {
      name: 'reserved part id at the end',
      id: 'broken',
      ids: ['a', 'compose'],
      message: 'part id "compose" is reserved',
    },
  ])('rejects a hand-built template before rendering: $name', ({ id, ids, message }) => {
    const render = vi.fn(() => 'x');
    const compose = vi.fn(() => 'x');
    const handmade: Template<Props> = {
      id,
      parts: ids.map((partId) => ({ id: partId, render })),
      compose,
    };

    const error = capture(() => renderTemplate(handmade, { label: '' }, { onError: 'collect' }));
    expect(error).toBeInstanceOf(RenderError);
    const failure = error as RenderError;
    expect(failure.message).toContain(message);
    expect(failure.templateId).toBe(id);
    expect(failure.partId).toBe('template');
    expect(failure.trace).toEqual([]);
    expect(render).not.toHaveBeenCalled();
    expect(compose).not.toHaveBeenCalled();
  });

  it('treats ids that differ only by case or surrounding whitespace as distinct', () => {
    const ids = ['a', 'A', ' a', 'a ', 'Compose', 'compose '];
    const template = defineTemplate<Props>({
      id: ' ',
      parts: ids.map((id) => ({ id, render: () => `<${id}>` })),
      compose: (rendered) => ids.map((id) => rendered[id]).join('|'),
    });
    const result = renderTemplate(template, { label: '' });
    expect(result.ok).toBe(true);
    expect(result.templateId).toBe(' ');
    expect(result.parts.map((part) => part.id)).toEqual(ids);
    expect(result.html).toBe(ids.map((id) => `<${id}>`).join('|'));
  });

  it('starts no later batch job after an invalid hand-built template in throw mode', () => {
    const later = vi.fn(() => 'later');
    const invalid: Template<Props> = {
      id: '',
      parts: [],
      compose: () => '',
    };
    const next = defineTemplate<Props>({ id: 'next', parts: [], compose: later });
    expect(() => renderMany([{ template: invalid }, { template: next }])).toThrow(
      'template id is empty',
    );
    expect(later).not.toHaveBeenCalled();
  });
});

describe('runtime null and unusual values', () => {
  it('treats null and empty-string parts as empty while preserving whitespace-only output', () => {
    const parts: TemplatePart<Props>[] = [
      { id: 'nil', render: () => null as unknown as string },
      { id: 'blank', render: () => '' },
      { id: 'space', render: () => ' \r\n\t' },
      { id: 'zero', render: () => '0' },
    ];
    const template = defineTemplate<Props>({
      id: 'empty-values',
      parts,
      compose: (rendered) => Object.values(rendered).join('|'),
    });
    const result = renderTemplate(template, { label: '' });
    expect(result.ok).toBe(true);
    expect(result.parts.map((part) => [part.id, part.status, part.html, part.chars])).toEqual([
      ['nil', 'empty', '', 0],
      ['blank', 'empty', '', 0],
      ['space', 'ok', ' \r\n\t', 4],
      ['zero', 'ok', '0', 1],
    ]);
    expect(result.html).toBe('|| \r\n\t|0');
  });

  it.each([
    { name: 'null', value: null },
    { name: 'undefined', value: undefined },
  ])('rejects a compose result of $name in both error modes', ({ name, value }) => {
    const template = defineTemplate<Props>({
      id: 'null-compose',
      parts: [{ id: 'a', render: () => 'kept' }],
      compose: () => value as unknown as string,
    });
    const kind = name === 'null' ? 'object' : 'undefined';
    const collected = renderTemplate(template, { label: '' }, { onError: 'collect' });
    expect(collected.ok).toBe(false);
    expect(collected.html).toBe('');
    expect(collected.composeError).toEqual({
      name: 'TypeError',
      message: `compose returned ${kind}, expected a string`,
    });
    expect(collected.parts.map((part) => part.html)).toEqual(['kept']);

    const error = capture(() => renderTemplate(template, { label: '' })) as RenderError;
    expect(error).toBeInstanceOf(RenderError);
    expect(error.partId).toBe('compose');
    expect(error.cause).toBeInstanceOf(TypeError);
    expect(error.message).toBe(
      `template "null-compose" failed at part "compose": compose returned ${kind}, expected a string`,
    );
  });

  it.each([
    { kind: 'undefined', value: undefined },
    { kind: 'boolean', value: false },
    { kind: 'object', value: [] },
    { kind: 'symbol', value: Symbol('private-symbol') },
    { kind: 'bigint', value: BigInt(7) },
  ])(
    'reports a $kind slot by its type without copying the value into details',
    ({ kind, value }) => {
      const ctx: RenderContext<Props> = {
        templateId: 'slots',
        props: { label: '' },
        slots: { bad: value as unknown as SlotValue<Props> },
      };
      expect(hasSlot(ctx, 'bad')).toBe(true);
      const error = capture(() => slot(ctx, 'bad'));
      expect(error).toBeInstanceOf(DisplayError);
      const failure = error as DisplayError;
      expect(failure.code).toBe(DisplayErrorCode.slotType);
      expect(failure.message).toBe(`slot "bad" is ${kind}, expected a string or function`);
      expect(failure.details).toEqual({ slotId: 'bad', received: kind });
      expect(Object.isFrozen(failure.details)).toBe(true);
    },
  );

  it('maps a null function slot to empty and records a rejected function slot result', () => {
    const offending = (): SlotValue<Props> => (() => []) as unknown as SlotValue<Props>;
    const template = defineTemplate<Props>({
      id: 'function-slots',
      parts: [
        { id: 'nil', render: (ctx) => slot(ctx, 'nil') },
        { id: 'bad', render: (ctx) => slot(ctx, 'bad') },
      ],
      compose: (rendered) => Object.values(rendered).join(''),
    });
    const options = {
      slots: { nil: () => null as unknown as string, bad: offending() },
    };
    const error = capture(() => renderTemplate(template, { label: '' }, options)) as RenderError;
    expect(error).toBeInstanceOf(RenderError);
    expect(error.partId).toBe('bad');
    expect(error.cause).toBeInstanceOf(DisplayError);
    expect(error.cause).toMatchObject({
      code: DisplayErrorCode.slotReturn,
      details: { slotId: 'bad', received: 'object' },
    });
    expect(error.trace.map((part) => [part.id, part.status, part.error])).toEqual([
      ['nil', 'empty', undefined],
      [
        'bad',
        'error',
        { name: 'DisplayError', message: 'slot "bad" returned object, expected a string' },
      ],
    ]);
  });

  it('copies and freezes DisplayError details and uses an empty record by default', () => {
    const details = { slotId: 'original' };
    const error = new DisplayError(DisplayErrorCode.slotType, 'message', details);
    details.slotId = 'mutated';
    expect(error.details).toEqual({ slotId: 'original' });
    expect(Object.isFrozen(error.details)).toBe(true);
    expect(Object.isFrozen(details)).toBe(false);

    const bare = new DisplayError(DisplayErrorCode.shellPartMissing, 'missing');
    expect(bare.details).toEqual({});
    expect(Object.isFrozen(bare.details)).toBe(true);
    expect(bare).toBeInstanceOf(Error);
  });
});

describe('deterministic timing and diagnostic formatting', () => {
  it('attributes exact durations to successful, failed and skipped parts', () => {
    const template = timedTemplate([3, 7, 11], [1]);
    const error = capture(() => renderTemplate(template, { label: '' })) as RenderError;
    expect(error).toBeInstanceOf(RenderError);
    expect(error.trace.map((part) => [part.id, part.status, part.ms])).toEqual([
      ['p0', 'ok', 3],
      ['p1', 'error', 7],
      ['p2', 'skipped', 0],
    ]);
    expect(explain(error)).toBe(
      [
        'template "timed" failed at part "p1": bad 1',
        '  p0 ok 8 chars 3ms',
        '  p1 error 0 chars 7ms RangeError: bad 1',
        '  p2 skipped 0 chars 0ms',
      ].join('\n'),
    );
  });

  it('reports every collected failure independently with zero and nonzero durations', () => {
    const template = timedTemplate([0, 5, 2], [0, 2]);
    const result = renderTemplate(template, { label: '' }, { onError: 'collect' });
    expect(explain(result)).toBe(
      [
        'timed: failed (3 parts, 8 chars)',
        '  p0 error 0 chars 0ms RangeError: bad 0',
        '  p1 ok 8 chars 5ms',
        '  p2 error 0 chars 2ms RangeError: bad 2',
      ].join('\n'),
    );
    expect(explain(result).endsWith('\n')).toBe(false);
  });

  it('renders identical HTML and reports no diff when only the render timings change', () => {
    const fast = renderTemplate(timedTemplate([1, 2]), { label: '' });
    vi.restoreAllMocks();
    const slow = renderTemplate(timedTemplate([40, 90]), { label: '' });
    expect(fast.parts.map((part) => part.ms)).toEqual([1, 2]);
    expect(slow.parts.map((part) => part.ms)).toEqual([40, 90]);
    expect(slow.html).toBe(fast.html);
    expect(diffRenders(fast, slow).changed).toBe(false);
  });

  it.each([
    { name: 'null', value: null, message: 'null' },
    { name: 'zero', value: 0, message: '0' },
    { name: 'false', value: false, message: 'false' },
    { name: 'a symbol', value: Symbol('failure'), message: 'Symbol(failure)' },
  ])('keeps $name as the original thrown cause and formats it', ({ value, message }) => {
    const template = defineTemplate<Props>({
      id: 'cause',
      parts: [
        {
          id: 'thrower',
          render: () => {
            throw value;
          },
        },
      ],
      compose: () => '',
    });
    vi.spyOn(Date, 'now').mockReturnValue(0);
    const error = capture(() => renderTemplate(template, { label: '' })) as RenderError;
    expect(error).toBeInstanceOf(RenderError);
    expect(Object.hasOwn(error, 'cause')).toBe(true);
    expect(error.cause).toBe(value);
    expect(explain(error)).toBe(
      `template "cause" failed at part "thrower": ${message}\n  thrower error 0 chars 0ms Error: ${message}`,
    );
  });

  it('round-trips quotes, backslashes, control characters and Unicode through trace JSON', () => {
    const id = 'лист "quoted" \\ id';
    const message = 'line 1\nline 2\t\\ "end"\u0000 📨';
    const html = '<p>Привіт 📨</p>\r\n';
    const template = defineTemplate<Props>({
      id,
      parts: [
        { id: 'ok', render: () => html },
        {
          id: 'bad',
          render: () => {
            throw new SyntaxError(message);
          },
        },
      ],
      compose: (parts) => parts['ok'] ?? '',
    });
    vi.spyOn(Date, 'now').mockReturnValue(10);
    const error = capture(() => renderTemplate(template, { label: '' })) as RenderError;
    const text = traceJsonText(error, { html: true });
    const parsed = JSON.parse(text) as TraceJson;

    expect(parsed.templateId).toBe(id);
    expect(parsed.ok).toBe(false);
    expect(parsed.threw).toEqual({
      partId: 'bad',
      message: `template "${id}" failed at part "bad": ${message}`,
    });
    expect(parsed.html).toBe('');
    expect(parsed.parts[0]).toEqual({
      id: 'ok',
      status: 'ok',
      chars: html.length,
      bytes: 26,
      ms: 0,
      html,
    });
    expect(parsed.parts[1]?.error).toEqual({ name: 'SyntaxError', message });
    expect(parsed.parts[1]?.html).toBe('');
    expect(text.endsWith('\n')).toBe(true);
    expect(text.endsWith('\n\n')).toBe(false);
  });
});

describe('batch isolation', () => {
  it('returns a fresh empty list for an empty batch in either error mode', () => {
    const first = renderMany<Props>([]);
    const second = renderMany<Props>([], { onError: 'collect' });
    expect(first).toEqual([]);
    expect(second).toEqual([]);
    expect(first).not.toBe(second);
  });

  it('keeps per-job slots separate across repeated jobs of the same template', () => {
    const props = { label: 'shared' };
    const received: Props[] = [];
    const template = defineTemplate<Props>({
      id: 'batch',
      parts: [
        {
          id: 'read',
          render: (ctx) => {
            received.push(ctx.props);
            return `${ctx.props.label}:${slot(ctx, 'value') || '-'}`;
          },
        },
      ],
      compose: (parts) => parts['read'] ?? '',
    });
    const jobs = [
      { template, props, slots: { value: 'first' } },
      { template, props },
      { template, props, slots: { value: 'third' } },
      { template, props, slots: {} },
    ];
    const results = renderMany(jobs);
    expect(results.map((result) => result.html)).toEqual([
      'shared:first',
      'shared:-',
      'shared:third',
      'shared:-',
    ]);
    expect(received.every((value) => value === props)).toBe(true);
  });
});
