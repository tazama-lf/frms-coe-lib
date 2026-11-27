// SPDX-License-Identifier: Apache-2.0

import { LoggerService } from '../src/services/logger';
import { LumberjackGRPCService } from '../src/services/lumberjackGRPCService';
import type { ProcessorConfig } from '../src/config/processor.config';

jest.mock('../src/services/lumberjackGRPCService');

const MockedClient = LumberjackGRPCService as jest.MockedClass<typeof LumberjackGRPCService>;

const processorConfig: ProcessorConfig = {
  maxCPU: 1,
  functionName: 'test-fn',
  nodeEnv: 'test',
};

type SendCallback = (...args: unknown[]) => unknown;

// Makes every client.log call answer its callback with the given gRPC error (or success).
const sidecarAnswers = (err: Error | null): void => {
  MockedClient.prototype.log.mockImplementation((_message, _level, _serviceOperation, _id, callback?: SendCallback) => {
    callback?.(err, err ? undefined : {});
  });
};

describe('LoggerService - lumberjack sidecar', () => {
  const previousEnv = { SIDECAR_HOST: process.env.SIDECAR_HOST, LOG_LEVEL: process.env.LOG_LEVEL };

  let infoSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    process.env.LOG_LEVEL = 'trace';
    process.env.SIDECAR_HOST = 'event-sidecar:5000';
    MockedClient.mockClear();
    MockedClient.prototype.log.mockReset();
    infoSpy = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    infoSpy.mockRestore();
    warnSpy.mockRestore();
    errorSpy.mockRestore();
  });

  afterAll(() => {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  it('creates the gRPC client from SIDECAR_HOST with the function name as channel', () => {
    const sut = new LoggerService(processorConfig);

    expect(MockedClient).toHaveBeenCalledTimes(1);
    expect(MockedClient).toHaveBeenCalledWith('event-sidecar:5000', 'test-fn');
    expect(sut.lumberjackService).toBeInstanceOf(LumberjackGRPCService);
  });

  it('sends logs to the sidecar and not to the local logger when the send succeeds', () => {
    sidecarAnswers(null);
    const callback = jest.fn();
    const sut = new LoggerService(processorConfig);

    sut.log('processing', 'handleTransaction', 'txn-123', callback);

    expect(MockedClient.prototype.log).toHaveBeenCalledWith('processing', 'info', 'handleTransaction', 'txn-123', expect.any(Function));
    expect(infoSpy).not.toHaveBeenCalled();
    expect(callback).toHaveBeenCalledWith(null, {});
  });

  it('writes the record locally when the sidecar send fails, and still calls the caller callback', () => {
    const sendError = new Error('14 UNAVAILABLE: No connection established');
    sidecarAnswers(sendError);
    const callback = jest.fn();
    const sut = new LoggerService(processorConfig);

    sut.log('processing', 'handleTransaction', 'txn-123', callback);

    expect(infoSpy).toHaveBeenCalledWith({ message: 'processing', serviceOperation: 'handleTransaction', id: 'txn-123' });
    expect(callback).toHaveBeenCalledWith(sendError, undefined);
  });

  it('falls back to the matching local method for warn and error', () => {
    sidecarAnswers(new Error('14 UNAVAILABLE'));
    const sut = new LoggerService(processorConfig);

    sut.warn('careful');
    sut.error('boom', new Error('inner'));

    expect(warnSpy).toHaveBeenCalledWith({ message: 'careful' });
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const record = errorSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(record.message).toContain('boom');
    expect(record.message).toContain('inner');
  });

  it('does not throw when no caller callback is given and the send fails', () => {
    sidecarAnswers(new Error('14 UNAVAILABLE'));
    const sut = new LoggerService(processorConfig);

    expect(() => {
      sut.log('no callback');
    }).not.toThrow();
    expect(infoSpy).toHaveBeenCalledWith({ message: 'no callback' });
  });

  it('does not create a client and logs locally when SIDECAR_HOST is unset', () => {
    delete process.env.SIDECAR_HOST;
    const sut = new LoggerService(processorConfig);

    sut.log('local only');

    expect(MockedClient).not.toHaveBeenCalled();
    expect(sut.lumberjackService).toBeUndefined();
    expect(infoSpy).toHaveBeenCalledWith({ message: 'local only' });
  });
});
