import { describe, expect, test } from 'vitest';
import { resolveWaitingStatus, WAITING_STALL_THRESHOLD_SEC } from '../../src/client/waitingStatus.ts';
import type { ClientConnectionStatus } from '../../src/sync/trysteroClient.ts';

describe('resolveWaitingStatus', () => {
  test.each<{
    status: ClientConnectionStatus;
    elapsedSec: number;
    expectedPhase: string;
    expectedStalled: boolean;
    expectedHasHostPeer: boolean;
    expectedStatusKey: string;
    expectedMinHints: number;
  }>([
    {
      status: 'connecting',
      elapsedSec: 0,
      expectedPhase: 'searching',
      expectedStalled: false,
      expectedHasHostPeer: false,
      expectedStatusKey: 'client.statusSearchingHost',
      expectedMinHints: 0,
    },
    {
      status: 'connecting',
      elapsedSec: WAITING_STALL_THRESHOLD_SEC - 1,
      expectedPhase: 'searching',
      expectedStalled: false,
      expectedHasHostPeer: false,
      expectedStatusKey: 'client.statusSearchingHost',
      expectedMinHints: 0,
    },
    {
      status: 'connecting',
      elapsedSec: WAITING_STALL_THRESHOLD_SEC,
      expectedPhase: 'searching_stalled',
      expectedStalled: true,
      expectedHasHostPeer: false,
      expectedStatusKey: 'client.statusSearchingStalled',
      expectedMinHints: 3,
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
      expectedPhase,
      expectedStalled,
      expectedHasHostPeer,
      expectedStatusKey,
      expectedMinHints,
    }) => {
      const result = resolveWaitingStatus(status, elapsedSec);
      expect(result.phase).toBe(expectedPhase);
      expect(result.isStalled).toBe(expectedStalled);
      expect(result.hasHostPeer).toBe(expectedHasHostPeer);
      expect(result.statusMessageKey).toBe(expectedStatusKey);
      expect(result.hintKeys.length).toBeGreaterThanOrEqual(expectedMinHints);
    },
  );
});
