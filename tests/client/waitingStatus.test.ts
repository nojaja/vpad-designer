import { describe, expect, test } from 'vitest';
import {
  resolveWaitingStatus,
  WAITING_STALL_THRESHOLD_SEC,
  type WaitingDiagnostics,
} from '../../src/client/waitingStatus.ts';
import type { ClientConnectionStatus } from '../../src/sync/trysteroClient.ts';

const STATUS_RELAY_FAILED = 'client.statusRelayFailed';

describe('resolveWaitingStatus', () => {
  test.each<{
    status: ClientConnectionStatus;
    elapsedSec: number;
    diagnostics?: WaitingDiagnostics;
    expectedPhase: string;
    expectedStalled: boolean;
    expectedHasHostPeer: boolean;
    expectedStatusKey: string;
    expectedMinHints: number;
  }>([
    {
      status: 'connecting',
      elapsedSec: 0,
      diagnostics: { totalRelays: 5, openRelays: 3, lastErrorCode: null },
      expectedPhase: 'searching',
      expectedStalled: false,
      expectedHasHostPeer: false,
      expectedStatusKey: 'client.statusSearchingHost',
      expectedMinHints: 0,
    },
    {
      status: 'connecting',
      elapsedSec: WAITING_STALL_THRESHOLD_SEC - 1,
      diagnostics: { totalRelays: 5, openRelays: 3, lastErrorCode: null },
      expectedPhase: 'searching',
      expectedStalled: false,
      expectedHasHostPeer: false,
      expectedStatusKey: 'client.statusSearchingHost',
      expectedMinHints: 0,
    },
    {
      status: 'connecting',
      elapsedSec: WAITING_STALL_THRESHOLD_SEC,
      diagnostics: { totalRelays: 5, openRelays: 3, lastErrorCode: null },
      expectedPhase: 'searching_stalled',
      expectedStalled: true,
      expectedHasHostPeer: false,
      expectedStatusKey: 'client.statusSearchingStalled',
      expectedMinHints: 3,
    },
    {
      status: 'connecting',
      elapsedSec: WAITING_STALL_THRESHOLD_SEC,
      diagnostics: { totalRelays: 5, openRelays: 0, lastErrorCode: null },
      expectedPhase: 'relay_failed',
      expectedStalled: true,
      expectedHasHostPeer: false,
      expectedStatusKey: STATUS_RELAY_FAILED,
      expectedMinHints: 2,
    },
    {
      status: 'connecting',
      elapsedSec: WAITING_STALL_THRESHOLD_SEC,
      diagnostics: { totalRelays: 0, openRelays: 0, lastErrorCode: null },
      expectedPhase: 'relay_failed',
      expectedStalled: true,
      expectedHasHostPeer: false,
      expectedStatusKey: STATUS_RELAY_FAILED,
      expectedMinHints: 2,
    },
    {
      status: 'connecting',
      elapsedSec: 1,
      diagnostics: { totalRelays: 5, openRelays: 0, lastErrorCode: 'relay-failed' },
      expectedPhase: 'relay_failed',
      expectedStalled: true,
      expectedHasHostPeer: false,
      expectedStatusKey: STATUS_RELAY_FAILED,
      expectedMinHints: 2,
    },
    {
      status: 'connecting',
      elapsedSec: 3,
      diagnostics: { totalRelays: 5, openRelays: 4, lastErrorCode: 'peer-connect-failed' },
      expectedPhase: 'p2p_failed',
      expectedStalled: true,
      expectedHasHostPeer: false,
      expectedStatusKey: 'client.statusP2pFailed',
      expectedMinHints: 2,
    },
    {
      status: 'connected',
      elapsedSec: 2,
      expectedPhase: 'connected_waiting',
      expectedStalled: false,
      expectedHasHostPeer: true,
      expectedStatusKey: 'client.statusConnectedWaiting',
      expectedMinHints: 0,
    },
    {
      status: 'connected',
      elapsedSec: WAITING_STALL_THRESHOLD_SEC,
      expectedPhase: 'snapshot_stalled',
      expectedStalled: true,
      expectedHasHostPeer: true,
      expectedStatusKey: 'client.statusSnapshotStalled',
      expectedMinHints: 2,
    },
    {
      status: 'disconnected',
      elapsedSec: 0,
      expectedPhase: 'disconnected',
      expectedStalled: true,
      expectedHasHostPeer: false,
      expectedStatusKey: 'client.statusDisconnected',
      expectedMinHints: 2,
    },
  ])(
    'status=$status, elapsedSec=$elapsedSec -> phase=$expectedPhase',
    ({
      status,
      elapsedSec,
      diagnostics,
      expectedPhase,
      expectedStalled,
      expectedHasHostPeer,
      expectedStatusKey,
      expectedMinHints,
    }) => {
      const result = resolveWaitingStatus(status, elapsedSec, diagnostics);
      expect(result.phase).toBe(expectedPhase);
      expect(result.isStalled).toBe(expectedStalled);
      expect(result.hasHostPeer).toBe(expectedHasHostPeer);
      expect(result.statusMessageKey).toBe(expectedStatusKey);
      expect(result.hintKeys.length).toBeGreaterThanOrEqual(expectedMinHints);
    },
  );
});
