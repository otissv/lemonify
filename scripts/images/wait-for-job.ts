import type { App } from '../../src/server/composition.ts'
import type { Actor } from '../../src/server/domain/actor.ts'
import { RAN_ON_CPU_NOTICE } from '../../src/server/jobs/job-types.ts'
import type { JobView } from '../../src/server/services/job-service.ts'

/** Waits for a Job to end and says on stderr when its AI model ran on the CPU (AI tools decision 49), leaving stdout to the result. */
export async function waitForJob(
  app: App,
  actor: Actor,
  id: string,
  write: (line: string) => void = (line) => process.stderr.write(line),
): Promise<JobView> {
  const done = await app.jobs.waitFor(actor, id)
  if (done.ranOnCpu) write(`${RAN_ON_CPU_NOTICE}\n`)
  return done
}
