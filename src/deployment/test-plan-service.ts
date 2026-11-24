import type { MetadataComponent } from '../types/metadata.js';
import type { Wave } from '../waves/wave-builder.js';
import { TestExecutor, type TestExecutionPlan } from './test-executor.js';

export class TestPlanService {
  public createExecutor(components: MetadataComponent[], testClassPattern?: string): TestExecutor {
    return new TestExecutor({
      availableTestComponents: components,
      availableComponents: components,
      testClassPattern,
    });
  }

  public resolveTestPlan(wave: Wave, skipTests: boolean, testExecutor: TestExecutor): TestExecutionPlan {
    if (skipTests) {
      return {
        testLevel: 'NoTestRun',
        tests: [],
        reason: 'Tests skipped via --skip-tests',
      };
    }

    return testExecutor.determineTestLevel(wave, false);
  }
}
