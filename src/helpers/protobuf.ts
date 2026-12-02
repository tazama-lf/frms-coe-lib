// SPDX-License-Identifier: Apache-2.0

import protobuf from 'protobufjs';
import path from 'node:path';
import type { LogMessage as LogMessageType } from './proto/lumberjack/LogMessage';
import type { AccountConditionResponse, EntityConditionResponse } from '../interfaces/event-flow/ConditionDetails';
import type { AccountCondition, EntityCondition } from '../interfaces';
import { isBaseMessageTransaction, isStructuredTransaction } from './transactionTypeGuards';

const root = protobuf.loadSync(path.join(__dirname, '/proto/Full.proto'));
const FRMSMessage = root.lookupType('FRMSMessage');

const log = protobuf.loadSync(path.join(__dirname, '/proto/Lumberjack.proto'));
const LogMessage = log.lookupType('LogMessage');

const conditions = protobuf.loadSync(path.join(__dirname, '/proto/EFRuP.proto'));
const ConditionsMessage = conditions.lookupType('Conditions');
const CacheConditionsMessage = conditions.lookupType('CacheConditions');
const CacheSimpleConditionsMessage = conditions.lookupType('SimpleConditions');

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const normaliseBaseMessagePayload = (data: Record<string, unknown>): Record<string, unknown> => {
  const { transaction } = data;
  if (!isRecord(transaction)) {
    return data;
  }

  if (isStructuredTransaction(transaction)) {
    return data;
  }

  if (isBaseMessageTransaction(transaction)) {
    const payload = transaction.Payload as Record<string, unknown> | string | undefined;
    if (payload === undefined || payload === null) {
      return data;
    }

    if (typeof payload === 'object' && 'Json' in payload) {
      if (typeof payload.Json === 'string') {
        return data;
      }
      throw new Error('Invalid BaseMessage payload: Payload.Json must be a string.');
    }

    const payloadJson = typeof payload === 'string' ? payload : JSON.stringify(payload);

    return {
      ...data,
      transaction: {
        ...transaction,
        Payload: {
          Json: payloadJson,
        },
      },
    };
  }

  throw new Error('Unrecognised transaction: must be a supported structured type or a valid BaseMessage.');
};

const denormaliseBaseMessagePayload = (data: Record<string, unknown>): Record<string, unknown> => {
  const { transaction } = data;
  if (!isRecord(transaction)) {
    return data;
  }

  if (isBaseMessageTransaction(transaction)) {
    const payload = transaction.Payload as Record<string, unknown> | undefined;
    if (!payload) {
      return data;
    }

    const payloadJson = payload.Json;
    if (typeof payloadJson !== 'string') {
      return data;
    }

    try {
      const parsedPayload = JSON.parse(payloadJson) as unknown;
      return {
        ...data,
        transaction: {
          ...transaction,
          Payload: parsedPayload,
        },
      };
    } catch {
      return data;
    }
  }

  return data;
};

/**
 * Create a Message `Buffer` derived from a byte array resulting from the input type
 *
 * @param {Record<string, unknown>} data The object to serialise to a `Buffer`
 * @returns {Buffer | undefined} The resulting `Buffer`, or `undefined` if an error occurred
 */
export const createMessageBuffer = (data: Record<string, unknown>): Buffer | undefined => {
  try {
    const normalisedData = normaliseBaseMessagePayload(data);
    const msg = FRMSMessage.create(normalisedData);
    const enc = FRMSMessage.encode(msg).finish() as Buffer;
    return enc;
  } catch (error) {
    return undefined;
  }
};

/**
 * Decodes a Message `Buffer` and denormalises BaseMessage payload JSON back to plain object when possible.
 *
 * @param {Buffer} buffer The byte array to decode
 * @returns {Record<string, unknown> | undefined} The decoded message object, or `undefined` if an error occurred
 */
export const decodeMessageBuffer = (buffer: Buffer): Record<string, unknown> | undefined => {
  try {
    const decodedMessage = FRMSMessage.decode(buffer);
    const objectMessage = FRMSMessage.toObject(decodedMessage);
    return denormaliseBaseMessagePayload(objectMessage);
  } catch {
    return undefined;
  }
};

/**
 * Create a Log `Buffer` derived from a byte array resulting from the input type
 *
 * @param {Record<string, unknown>} data The object to serialise to a `Buffer`
 * @returns {Buffer | undefined} The resulting `Buffer`, or `undefined` if an error occurred
 */
export const createLogBuffer = (data: Record<string, unknown>): Buffer | undefined => {
  try {
    // fromObject converts the level name ('error') to its enum number; create() would encode it as 0
    const msg = LogMessage.fromObject(data);
    const enc = LogMessage.encode(msg).finish() as Buffer;
    return enc;
  } catch (error) {
    return undefined;
  }
};

/**
 * Create a  AccountConditionResponse | EntityConditionResponse `Buffer` derived from a byte array resulting from the input type
 *
 * @param { AccountConditionResponse | EntityConditionResponse} data The object to serialise to a `Buffer`
 * @returns {Buffer | undefined} The resulting `Buffer`, or `undefined` if an error occurred
 */
export const createConditionsBuffer = (data: AccountConditionResponse | EntityConditionResponse): Buffer | undefined => {
  try {
    const msg = ConditionsMessage.create(data);
    const enc = ConditionsMessage.encode(msg).finish() as Buffer;
    return enc;
  } catch (error) {
    return undefined;
  }
};

/**
 * Create a  Cache `Buffer` for conditions derived from a byte array resulting from the input type
 *
 * @param data The object to serialise to a `Buffer`
 * @returns {Buffer | undefined} The resulting `Buffer`, or `undefined` if an error occurred
 */
export const createCacheConditionsBuffer = (data: {
  account: AccountConditionResponse;
  entity: EntityConditionResponse;
}): Buffer | undefined => {
  try {
    const msg = CacheConditionsMessage.create(data);
    const enc = CacheConditionsMessage.encode(msg).finish() as Buffer;
    return enc;
  } catch (error) {
    return undefined;
  }
};

/**
 * Create a  Cache `Buffer` for conditions derived from a byte array resulting from the input type
 *
 * @param conditions A list of conditions to serialise to a `Buffer`
 * @returns {Buffer | undefined} The resulting `Buffer`, or `undefined` if an error occurred
 */
export const createSimpleConditionsBuffer = (conditions: Array<AccountCondition | EntityCondition>): Buffer | undefined => {
  const data = { conditions };
  try {
    const msg = CacheSimpleConditionsMessage.create(data);
    const enc = CacheSimpleConditionsMessage.encode(msg).finish() as Buffer;
    return enc;
  } catch (error) {
    return undefined;
  }
};

/**
 * Decodes a `Buffer` derived from a byte array resulting from the input type
 *
 * @param {Buffer} buffer The byte array to decode to a `AccountConditionResponse and EntityConditionResponse`
 * @returns (AccountCondition|EntityCondition)[]
 */
export const decodeSimpleConditionsBuffer = (buffer: Buffer): Array<AccountCondition | EntityCondition> => {
  const decodedMessage = CacheSimpleConditionsMessage.decode(buffer);
  const payload = CacheSimpleConditionsMessage.toObject(decodedMessage) as { conditions: Array<AccountCondition | EntityCondition> };
  return payload.conditions;
};

/**
 * Decodes a  AccountConditionResponse | EntityConditionResponse `Buffer` derived from a byte array resulting from the input type
 *
 * @param {Buffer} buffer The byte array to decode to a `AccountConditionResponse and EntityConditionResponse`
 * @returns { AccountConditionResponse | EntityConditionResponse | undefined} The resulting ` AccountConditionResponse | EntityConditionResponse`, or `undefined` if an error occurred
 */
export const decodeCacheConditionsBuffer = (buffer: Buffer): { account: AccountConditionResponse; entity: EntityConditionResponse } => {
  const decodedMessage = CacheConditionsMessage.decode(buffer);
  return CacheConditionsMessage.toObject(decodedMessage) as { account: AccountConditionResponse; entity: EntityConditionResponse };
};

/**
 * Decodes a  AccountConditionResponse | EntityConditionResponse `Buffer` derived from a byte array resulting from the input type
 *
 * @param {Buffer} buffer The byte array to decode to a `AccountConditionResponse | EntityConditionResponse`
 * @returns { AccountConditionResponse | EntityConditionResponse | undefined} The resulting ` AccountConditionResponse | EntityConditionResponse`, or `undefined` if an error occurred
 */
export const decodeConditionsBuffer = (buffer: Buffer): AccountConditionResponse | EntityConditionResponse | undefined => {
  const decodedMessage = ConditionsMessage.decode(buffer);
  return ConditionsMessage.toObject(decodedMessage) as AccountConditionResponse | EntityConditionResponse;
};

/**
 * Decodes a Log `Buffer` derived from a byte array resulting in a concrete `LogMessage` type
 *
 * @param {Buffer} buffer The byte array to decode to a `LogMessage`
 * @returns {LogMessage | undefined} The resulting `LogMessage`, or `undefined` if an error occurred
 */
export const decodeLogBuffer = (buffer: Buffer): LogMessageType | undefined => {
  const decodedMessage = LogMessage.decode(buffer);
  // enums: String returns the level name ('error') instead of its enum number
  return LogMessage.toObject(decodedMessage, { enums: String });
};

export default FRMSMessage;
