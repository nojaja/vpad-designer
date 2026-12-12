import { describe, expect, test, vi } from 'vitest';
import { startRuntimeLoop } from '../../src/runtime/runLoop.ts';
import { VPadRuntime } from '../../src/runtime/VPadRuntime.ts';
import { createEmptyProject } from '../../src/schema/presets.ts';

describe('startRuntimeLoop', () => {
  test('requestAnimationFrame 経由で1フレーム更新と停止が行われる', () => {
    let scheduledCb: ((ts: number) => void) | null = null;
    const cancelSpy = vi.fn();
    vi.stubGlobal('requestAnimationFrame', (cb: (ts: number) => void) => {
      scheduledCb = cb;
      return 42;
    });
    vi.stubGlobal('cancelAnimationFrame', cancelSpy);

    const onLog = vi.fn();
    const rt = new VPadRuntime(createEmptyProject());
    const loop = startRuntimeLoop(
      rt,
      () => null,
      () => ({ showGrid: true, showThumbZone: false, showAnnotations: false, showHud: false }),
      onLog,
    );

    if (scheduledCb) {
      (scheduledCb as (ts: number) => void)(performance.now() + 16);
    }
    expect(onLog).toHaveBeenCalledWith('Running');
    loop.stop();
    expect(cancelSpy).toHaveBeenCalledWith(42);
    vi.unstubAllGlobals();
  });
});
