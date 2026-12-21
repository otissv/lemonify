import 'vitest'
import type { TestingLibraryMatchers } from '@testing-library/jest-dom/matchers'

/**
 * Vitest browser mode (decision 18 of the browser preview to-do) brings the
 * jest-dom types of @vitest/browser into every program that imports Vitest,
 * and their toHaveTextContent takes no RegExp. The jsdom tests run
 * @testing-library/jest-dom, so its own signature is restated here.
 */
declare module 'vitest' {
  // biome-ignore lint/suspicious/noExplicitAny: must match Vitest's own declaration of Assertion
  interface Assertion<T = any> {
    toHaveTextContent(
      ...args: Parameters<
        TestingLibraryMatchers<unknown, T>['toHaveTextContent']
      >
    ): void
  }
}
