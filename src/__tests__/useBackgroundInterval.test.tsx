import { act, create } from 'react-test-renderer';
import { setup } from './fakeBridge';

let mockFake: ReturnType<typeof setup>;
jest.mock('../instance', () => ({
  __esModule: true,
  get default() {
    return mockFake.timer;
  },
}));

import { useBackgroundInterval } from '../useBackgroundInterval';

describe('useBackgroundInterval', () => {
  beforeEach(() => {
    mockFake = setup();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  });

  it('schedules on mount, uses the latest callback, pauses with null, clears on unmount', () => {
    const calls: string[] = [];
    let handle: any;
    function C({ label, delay }: { label: string; delay: number | null }) {
      handle = useBackgroundInterval(() => calls.push(label), delay);
      return null;
    }
    let r: any;
    act(() => {
      r = create(<C label="a" delay={100} />);
    });
    expect(handle.id).toBe(1);
    expect(mockFake.bridge.scheduled.get(1)).toMatchObject({ periodMs: 100 });

    act(() => r.update(<C label="b" delay={100} />));
    expect(handle.id).toBe(1); // not restarted on re-render
    mockFake.bridge.fire([1]);
    expect(calls).toEqual(['b']);
    expect(handle.getStats()).toMatchObject({ fires: 1 });

    act(() => r.update(<C label="b" delay={null} />));
    expect(handle.id).toBeNull();
    expect(mockFake.bridge.scheduled.size).toBe(0);

    act(() => r.update(<C label="b" delay={50} />));
    expect(handle.id).toBe(2);
    act(() => r.unmount());
    expect(mockFake.bridge.scheduled.size).toBe(0);
  });
});
