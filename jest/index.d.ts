import type BackgroundTimerInstance from '../lib/typescript/commonjs/src/index';
export * from '../lib/typescript/commonjs/src/index';

type Mocked<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R ? jest.Mock<R, A> & T[K] : T[K];
};

declare const BackgroundTimer: Mocked<typeof BackgroundTimerInstance> & {
  /** Clears every timer and resets ids/stats. */
  __reset(): void;
  __emitForegroundServiceEvent(
    event: import('../lib/typescript/commonjs/src/index').ForegroundServiceEvent
  ): void;
  __emitBackgroundTaskExpiring(
    event?: import('../lib/typescript/commonjs/src/index').BackgroundTaskExpiringEvent
  ): void;
};
export default BackgroundTimer;
export { BackgroundTimer };
