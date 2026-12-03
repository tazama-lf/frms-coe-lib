// SPDX-License-Identifier: Apache-2.0

import { createLogBuffer, decodeLogBuffer } from '../src/helpers/protobuf';

const levels = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const;

describe('Log buffer encode/decode', () => {
  it.each(levels)('keeps level %s through encode and decode', (level) => {
    const buffer = createLogBuffer({ message: 'msg', level, channel: 'test-fn', serviceOperation: 'op', id: 'id-1' });

    expect(buffer).toBeDefined();
    expect(decodeLogBuffer(buffer!)).toEqual({ message: 'msg', level, channel: 'test-fn', serviceOperation: 'op', id: 'id-1' });
  });

  it('accepts the numeric enum value for the level', () => {
    const buffer = createLogBuffer({ message: 'msg', level: 4 });

    expect(decodeLogBuffer(buffer!)?.level).toBe('error');
  });

  it('leaves out fields that are not set', () => {
    const buffer = createLogBuffer({ message: 'msg', serviceOperation: undefined });

    expect(decodeLogBuffer(buffer!)).toEqual({ message: 'msg' });
  });
});
