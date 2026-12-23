import type { TestProject } from 'vitest/node'

import { startStandInS3 } from '../server/testing/stand-in-s3.ts'

/** One stand-in for R2 for the run, in memory; each test that stores files has a bucket of its own on it. */
export default async function setup(
  project: TestProject,
): Promise<() => Promise<void>> {
  const storage = await startStandInS3()
  project.provide('objectStorage', storage.config.endpoint)
  return () => storage.close()
}
